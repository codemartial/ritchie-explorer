// This file reduces a model to the parts that the map of the modules reads.
package atlas

import "strings"

// Outline is the part of a model that the map of the modules reads. Its JSON has the names
// of Model and leaves out each empty value, so that Atlas.index accepts both.
type Outline struct {
	Version      int                  `json:"version"`
	Program      OutlineProgram       `json:"program"`
	Modules      []OutlineModule      `json:"modules,omitempty"`
	Units        []OutlineUnit        `json:"units,omitempty"`
	Routines     []OutlineRoutine     `json:"routines,omitempty"`
	Edges        []OutlineEdge        `json:"edges,omitempty"`
	Routes       []OutlineRoute       `json:"routes,omitempty"`
	Declarations []OutlineDeclaration `json:"declarations,omitempty"`
}

// OutlineProgram identifies the program and its entry routine.
type OutlineProgram struct {
	Name  string `json:"name"`
	Entry string `json:"entry,omitempty"`
}

// OutlineModule is one module.
type OutlineModule struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// OutlineLabel is a field, a parameter, or an event without its type.
type OutlineLabel struct {
	Label string `json:"label"`
}

// OutlineUnit is one unit with the names of its fields and events.
type OutlineUnit struct {
	ID     string         `json:"id"`
	Kind   UnitKind       `json:"kind"`
	Module string         `json:"module"`
	Label  string         `json:"label"`
	Entity string         `json:"entity,omitempty"`
	Fields []OutlineLabel `json:"fields,omitempty"`
	Events []OutlineLabel `json:"events,omitempty"`
}

// OutlineRoutine is one routine without its body. Only a method of a service has a signature.
type OutlineRoutine struct {
	ID        string         `json:"id"`
	Unit      string         `json:"unit"`
	Kind      RoutineKind    `json:"kind"`
	Label     string         `json:"label"`
	Signature string         `json:"signature,omitempty"`
	Params    []OutlineLabel `json:"params,omitempty"`
	Mutates   bool           `json:"mutates,omitempty"`
	Published bool           `json:"published,omitempty"`
}

// OutlineEdge is one use of a routine or a unit.
type OutlineEdge struct {
	ID     int      `json:"id"`
	Kind   EdgeKind `json:"kind"`
	From   string   `json:"from"`
	To     string   `json:"to"`
	Event  string   `json:"event,omitempty"`
	Delay  string   `json:"delay,omitempty"`
	Recurs bool     `json:"recurs,omitempty"`
}

// OutlineRoute is one service method that the program serves over HTTP.
type OutlineRoute struct {
	Routine  string `json:"routine"`
	External bool   `json:"external,omitempty"`
}

// OutlineDeclaration is one type that has methods.
type OutlineDeclaration struct {
	ID     string `json:"id"`
	Module string `json:"module"`
	Kind   string `json:"kind"`
	Label  string `json:"label"`
}

// Outline returns the part of the model that the map of the modules reads.
func (m *Model) Outline() *Outline {
	out := &Outline{Version: m.Version, Program: OutlineProgram(m.Program)}
	for _, x := range m.Modules {
		out.Modules = append(out.Modules, OutlineModule{ID: x.ID, Label: x.Label})
	}
	for _, u := range m.Units {
		o := OutlineUnit{ID: u.ID, Kind: u.Kind, Module: u.Module, Label: u.Label, Entity: u.Entity, Fields: labels(u.Fields)}
		for _, e := range u.Events {
			o.Events = append(o.Events, OutlineLabel{e.Label})
		}
		out.Units = append(out.Units, o)
	}
	owners := map[string]bool{}
	for _, r := range m.Routines {
		o := OutlineRoutine{ID: r.ID, Unit: r.Unit, Kind: r.Kind, Label: r.Label, Params: labels(r.Params), Mutates: r.Mutates, Published: r.Published}
		switch r.Kind {
		case ServiceRoutine, ConsumerRoutine:
			o.Signature = r.Signature
		case StructRoutine:
			owners[r.ID[:strings.LastIndexByte(r.ID, '.')]] = true
		}
		out.Routines = append(out.Routines, o)
	}
	for _, e := range m.Edges {
		out.Edges = append(out.Edges, OutlineEdge{ID: e.ID, Kind: e.Kind, From: e.From, To: e.To, Event: e.Event, Delay: e.Delay, Recurs: e.Recurs})
	}
	for _, r := range m.Routes {
		out.Routes = append(out.Routes, OutlineRoute{Routine: r.Routine, External: r.External})
	}
	for _, d := range m.Declarations {
		if owners[d.ID] {
			out.Declarations = append(out.Declarations, OutlineDeclaration{ID: d.ID, Module: d.Module, Kind: d.Kind, Label: d.Label})
		}
	}
	return out
}

// labels returns the names of fields or parameters.
func labels(list []Field) []OutlineLabel {
	var out []OutlineLabel
	for _, f := range list {
		out = append(out, OutlineLabel{f.Label})
	}
	return out
}
