// This file derives the model of a checked program: its modules, units, types, and
// routines from the declarations, and its edges from the bodies.
package atlas

import (
	"cmp"
	"slices"
	"strings"

	"ritchie.dev/internal/check"
	"ritchie.dev/internal/resolve"
	"ritchie.dev/internal/source"
	"ritchie.dev/internal/syntax"
	"ritchie.dev/rlr"
)

const (
	anonymous = "main"
	outside   = " "

	queriesSuffix   = "::%"
	functionsSuffix = "::()"

	routePrefix = "/"
)

// extraction is the state of the derivation of one model.
type extraction struct {
	m        *Model
	p        *check.Program
	facts    *facts
	texts    map[*source.File]*text
	modules  map[string]int
	units    map[string]int
	routines map[string]int
	changes  map[*resolve.Entry]bool
	bodies   []func()
	gated    bool
	stated   map[string]bool
	services []*resolve.Entry
}

// Build derives the model of a program from its checked source program and from the kernel program that it lowers to.
func Build(name string, checked, kernel *check.Program) *Model {
	x := &extraction{
		m: &Model{Version: Version, Program: Program{Name: name}, Modules: []Module{}, Units: []Unit{}, Routines: []Routine{}, Edges: []Edge{},
			Declarations: []Declaration{}, References: []Reference{}, Routes: []Route{}, Errors: []Error{}, Files: []File{}, Measurements: []Measurement{}},
		p: checked, facts: newFacts(kernel), texts: map[*source.File]*text{}, modules: map[string]int{}, units: map[string]int{},
		routines: map[string]int{}, changes: map[*resolve.Entry]bool{}, stated: map[string]bool{},
	}
	for _, f := range checked.Files {
		x.file(f)
	}
	for _, f := range checked.Files {
		syntax.Inspect(f, x.observe)
	}
	for _, f := range checked.Files {
		for _, d := range f.Decls {
			x.declare(d)
		}
	}
	for _, body := range x.bodies {
		body()
	}
	x.implicitRoutes()
	x.builtins()
	x.m.Settings = settings(x.m)
	x.m.Profiles = profiles(x.m)
	x.access()
	return x.m
}

// file adds a source file to the model and to its module.
func (x *extraction) file(f *syntax.File) {
	index := len(x.m.Files)
	module := moduleID(f.File.Module)
	x.texts[f.File] = newText(f.File, index)
	x.m.Files = append(x.m.Files, File{Path: f.File.Path, Module: module, Text: f.File.Text})
	i, met := x.modules[module]
	if !met {
		i = len(x.m.Modules)
		x.modules[module] = i
		m := Module{ID: module, Label: module, Files: []int{}, DependsOn: []string{}, Types: []Type{}}
		for _, d := range x.p.Table.Dependencies(f.File.Module) {
			m.DependsOn = append(m.DependsOn, moduleID(d))
		}
		x.m.Modules = append(x.m.Modules, m)
	}
	x.m.Modules[i].Files = append(x.m.Modules[i].Files, index)
}

// observe records the change streams that the program consumes or inspects and its registrations with the Gateway.
func (x *extraction) observe(n syntax.Node) bool {
	switch n := n.(type) {
	case *syntax.Func:
		if n.Consumes != nil {
			x.consumed(x.entry(n.Consumes))
		}
	case *syntax.Call:
		if op := x.p.StreamOperation(n); op != nil {
			x.consumed(op.Stream)
		}
		if registration(n) != "" {
			x.route(n)
		}
	}
	return true
}

// consumed records that a program uses a change stream.
func (x *extraction) consumed(e *resolve.Entry) {
	if e != nil && e.Changes() {
		x.changes[e] = true
	}
}

// entry returns the declaration that a written type denotes, or nil.
func (x *extraction) entry(t syntax.Type) *resolve.Entry { return x.lookup(x.p.Table.Type(t)) }

// lookup returns the declaration of a canonical type, or nil.
func (x *extraction) lookup(t syntax.Type) *resolve.Entry {
	n, ok := t.(*syntax.Named)
	if !ok {
		return nil
	}
	return x.p.Table.Lookup(n.Module, n.Name)
}

// text returns the text of the file of a construct.
func (x *extraction) text(o syntax.Origin) *text { return x.texts[o.File] }

func (x *extraction) span(o syntax.Origin) Span { return x.text(o).span(o.Start, o.End) }

// comment returns the comment above a declaration.
func (x *extraction) comment(o syntax.Origin) string { return x.text(o).comment(o.Start) }

// written returns a construct as its source writes it on one line.
func (x *extraction) written(n syntax.Node) string {
	o := n.Where()
	return x.text(o).line(o.Start, o.End)
}

// value returns the text of an optional expression.
func (x *extraction) value(e syntax.Expr) string {
	if e == nil {
		return ""
	}
	return x.written(e)
}

// fields returns the fields of a declaration, where key is the field that orders an event.
func (x *extraction) fields(list []*syntax.Field, key *syntax.Field) []Field {
	out := []Field{}
	for _, f := range list {
		out = append(out, Field{Label: f.Name, Type: syntax.Print(f.Type), Unique: f.Unique, Key: f.Key || f == key, Default: x.value(f.Default)})
	}
	return out
}

// params returns the parameters of a routine.
func (x *extraction) params(list []*syntax.Param) []Field {
	out := []Field{}
	for _, p := range list {
		out = append(out, Field{Label: p.Name, Type: syntax.Print(p.Type), Default: x.value(p.Default)})
	}
	return out
}

// unit adds a unit to the model once and returns its identifier.
func (x *extraction) unit(u Unit) string {
	if _, met := x.units[u.ID]; met {
		return u.ID
	}
	if u.Fields == nil {
		u.Fields = []Field{}
	}
	if u.Events == nil {
		u.Events = []Event{}
	}
	x.units[u.ID] = len(x.m.Units)
	x.m.Units = append(x.m.Units, u)
	return u.ID
}

// shared returns the unit that holds the queries or the local functions of the module of a declaration.
func (x *extraction) shared(d syntax.Node, kind UnitKind, suffix string) string {
	module := moduleID(d.Where().File.Module)
	return x.unit(Unit{ID: module + suffix, Kind: kind, Module: module, Label: string(kind), Span: x.span(d.Where())})
}

// typ adds a type that is no unit to its module.
func (x *extraction) typ(kind, label string, d syntax.Decl, fields []*syntax.Field, members []string) {
	m := &x.m.Modules[x.modules[moduleID(d.Where().File.Module)]]
	m.Types = append(m.Types, Type{Kind: kind, Label: label, Comment: x.comment(d.Where()), Fields: x.fields(fields, nil), Members: append([]string{}, members...), Span: x.span(d.Where())})
}

// printed returns the texts of nodes.
func printed[N syntax.Node](list []N) []string {
	out := []string{}
	for _, n := range list {
		out = append(out, syntax.Print(n))
	}
	return out
}

// declare adds a declaration to the model.
func (x *extraction) declare(d syntax.Decl) {
	e := x.p.Table.Of(d)
	o := d.Where()
	switch d := d.(type) {
	case *syntax.Struct:
		x.typ("struct", d.Name, d, d.Fields, nil)
	case *syntax.Enum:
		x.typ("enum", d.Name, d, nil, printed(d.Members))
	case *syntax.Alias:
		x.typ("alias", d.Name, d, nil, []string{syntax.Print(d.Target)})
	case *syntax.Sum:
		x.typ("sum", d.Name, d, nil, printed(d.Members))
	case *syntax.Distinct:
		x.typ("distinct", d.Name, d, nil, []string{syntax.Print(d.Repr)})
	case *syntax.Contract:
		x.typ("contract", d.Name, d, nil, printed(d.Methods))
	case *syntax.Error:
		id := errorID(syntax.Print(&syntax.Named{Module: e.Module, Name: e.Name}))
		x.m.Errors = append(x.m.Errors, Error{ID: id, Label: d.Name, Module: moduleID(e.Module), Declared: true, Status: rlr.StatusOf(d.Name), Fields: x.fields(d.Fields, nil), Span: x.span(o)})
	case *syntax.Service:
		x.unit(Unit{ID: unitID(e), Kind: ServiceUnit, Module: moduleID(e.Module), Label: d.Name, Comment: x.comment(o), Span: x.span(o)})
	case *syntax.Entity:
		id := x.unit(Unit{ID: unitID(e), Kind: EntityUnit, Module: moduleID(e.Module), Label: d.Name, Comment: x.comment(o), Fields: x.fields(d.Fields, nil), Span: x.span(o)})
		if s := x.p.Table.Lookup(e.Module, syntax.ChangeStream(d.Name)); s != nil && x.changes[s] {
			x.unit(Unit{ID: unitID(s), Kind: ChangesUnit, Module: moduleID(s.Module), Label: s.Name, Entity: id, Events: x.events(s.Decl.(*syntax.Stream)), Span: x.span(o)})
		}
	case *syntax.Stream:
		x.unit(Unit{ID: unitID(e), Kind: StreamUnit, Module: moduleID(e.Module), Label: d.Name, Comment: x.comment(o), Events: x.events(d), Span: x.span(o)})
	case *syntax.View:
		x.typ("view", d.Name, d, x.p.Columns(e), nil)
		if len(d.From) > 0 {
			x.view(d)
		}
	case *syntax.Query:
		x.query(d)
	case *syntax.Func:
		x.function(d)
	}
}

// events returns the events of a stream.
func (x *extraction) events(d *syntax.Stream) []Event {
	out := []Event{}
	for _, ev := range d.Events {
		out = append(out, Event{Label: ev.Name, Fields: x.fields(ev.Fields, x.p.Table.OrderingKey(ev)), Span: x.span(ev.Where())})
	}
	return out
}

// routine adds a routine to the model and derives its body after every declaration is known.
func (x *extraction) routine(r Routine, body func(r *Routine)) {
	if _, met := x.routines[r.ID]; met {
		return
	}
	r.Effects, r.Steps = []Effect{}, []Step{}
	for _, list := range []*[]string{&r.Results, &r.Declares, &r.Raises} {
		if *list == nil {
			*list = []string{}
		}
	}
	i := len(x.m.Routines)
	x.routines[r.ID] = i
	x.m.Routines = append(x.m.Routines, r)
	x.bodies = append(x.bodies, func() { body(&x.m.Routines[i]) })
}

// queryID returns the identifier of a query, which is that of the receiver and the method for a query of a view.
func queryID(q *syntax.Query) string {
	name := q.Name
	if q.Receiver != nil {
		name = strings.TrimPrefix(syntax.Print(q.Receiver), q.Where().File.Module+"::") + "." + name
	}
	return moduleID(q.Where().File.Module) + "::" + name
}

// view adds the routine of a view that reads a source.
func (x *extraction) view(d *syntax.View) {
	o := d.Where()
	r := Routine{ID: moduleID(o.File.Module) + "::" + d.Name, Unit: x.shared(d, QueriesUnit, queriesSuffix), Kind: ViewRoutine, Label: d.Name, Signature: d.Name,
		Comment: x.comment(o), Params: []Field{}, Results: []string{d.Name}, Published: x.p.Table.Visible(x.p.Table.Of(d), outside), Span: x.span(o)}
	x.routine(r, func(r *Routine) { x.reads(r.ID, d) })
}

// query adds the routine of a query.
func (x *extraction) query(d *syntax.Query) {
	o := d.Where()
	r := Routine{ID: queryID(d), Unit: x.shared(d, QueriesUnit, queriesSuffix), Kind: QueryRoutine, Label: d.Name, Comment: x.comment(o),
		Params: x.params(d.Params), Raises: x.facts.queries[placeOf(o)], Published: x.p.Table.Visible(x.p.Table.Of(d), outside), Span: x.span(o)}
	end := o.End
	if d.Clauses != nil {
		end = x.text(o).before(syntax.LBrace, o.Start, o.End)
	}
	r.Signature = x.text(o).line(o.Start, end)
	switch {
	case d.Receiver != nil:
		r.Label = syntax.Print(d.Receiver) + "." + d.Name
		r.Results = []string{syntax.Print(d.Receiver)}
	case d.Result != nil:
		r.Results = []string{syntax.Print(d.Result)}
	}
	x.routine(r, func(r *Routine) { x.reads(r.ID, d) })
}

// reads adds an edge to each entity and each view that the clauses of a query or a view read.
func (x *extraction) reads(from string, d syntax.Node) {
	syntax.Inspect(d, func(n syntax.Node) bool {
		s := x.p.QuerySourceOf(n)
		switch {
		case s == nil:
		case s.Entity != nil:
			x.edge(Edge{Kind: ReadEdge, From: from, To: unitID(s.Entity), Span: x.span(n.Where())})
		case s.View != nil:
			x.edge(Edge{Kind: ReadEdge, From: from, To: unitID(s.View), Span: x.span(n.Where())})
		}
		return true
	})
}

// edge adds an edge to the model and returns its identifier.
func (x *extraction) edge(e Edge) int {
	e.ID = len(x.m.Edges)
	if e.Raises == nil {
		e.Raises = []string{}
	}
	if e.Handles == nil {
		e.Handles = []string{}
	}
	x.m.Edges = append(x.m.Edges, e)
	return e.ID
}

// functionID returns the identifier of a function or a method.
func (x *extraction) functionID(fn *syntax.Func) string {
	module := fn.Where().File.Module
	if fn.Receiver == nil {
		return moduleID(module) + "::" + fn.Name
	}
	return moduleID(module) + "::" + strings.TrimPrefix(syntax.Print(fn.Receiver), module+"::") + "." + fn.Name
}

// function adds the routine of a function or a method.
func (x *extraction) function(d *syntax.Func) {
	e := x.p.Table.Of(d)
	if e == nil || d.Body == nil {
		return
	}
	o := d.Where()
	k := x.facts.routines[placeOf(o)]
	r := Routine{ID: x.functionID(d), Label: d.Name, Signature: x.text(o).line(o.Start, d.Body.Start), Comment: x.comment(o), Params: x.params(d.Params),
		Results: printed(d.Results), Declares: x.errors(d.Raises), Raises: k.raises, Opaque: k.opaque, Mutates: k.mutates, Published: x.p.Table.Visible(e, outside), Span: x.span(o)}
	switch {
	case d.Receiver == nil && d.Name == "main":
		module := moduleID(o.File.Module)
		r.Kind = MainRoutine
		r.Unit = x.unit(Unit{ID: r.ID, Kind: EntryUnit, Module: module, Label: d.Name, Comment: r.Comment, Span: r.Span})
		x.m.Program.Entry = r.ID
	case check.Consumer(d):
		r.Kind, r.Unit, r.Published = ConsumerRoutine, unitID(e.Owner), false
	case e.Routine == resolve.ServiceMethod:
		r.Kind, r.Unit = ServiceRoutine, unitID(e.Owner)
		x.services = append(x.services, e)
	case e.Routine == resolve.EntityMethod:
		r.Kind, r.Unit = EntityRoutine, unitID(e.Owner)
		if d.Name == resolve.InvariantMethod {
			r.Kind = InvariantRoutine
		}
	default:
		r.Kind, r.Unit = FunctionRoutine, x.shared(d, FunctionsUnit, functionsSuffix)
		if d.Receiver != nil {
			r.Kind, r.Label = StructRoutine, syntax.Print(d.Receiver)+"."+d.Name
		}
	}
	x.routine(r, func(r *Routine) {
		if d.Consumes != nil {
			if s := x.entry(d.Consumes); s != nil {
				x.edge(Edge{Kind: ConsumeEdge, From: unitID(s), To: r.ID, Event: d.Event(), Remote: true, Span: x.span(d.Consumes.Where())})
			}
		}
		b := &body{extraction: x, routine: r, module: o.File.Module}
		first := len(x.m.Edges)
		r.Steps = b.steps(d.Body.Stmts)
		for i := first; i < len(x.m.Edges); i++ {
			if e := &x.m.Edges[i]; e.WaitedAt > 0 {
				e.WaitedAt = statement(r.Steps, e.WaitedAt)
			}
		}
	})
}

// statement returns the start of the innermost step that holds an offset, or the offset outside every step.
func statement(steps []Step, at int) int {
	for _, s := range steps {
		if at < s.Span.Start || at >= s.Span.End {
			continue
		}
		start := s.Span.Start
		for _, arm := range s.Arms {
			if arm.Span.Start <= at && at < arm.Span.End {
				if inner := statement(arm.Steps, at); inner != at || arm.Label == tryArm {
					start = inner
				}
			}
		}
		return start
	}
	return at
}

// errors returns the identifiers of the errors that written types select, where a sum type stands for its members.
func (x *extraction) errors(list []syntax.Type) []string {
	out := []string{}
	for _, t := range list {
		x.errorsOf(x.p.Table.Type(t), &out)
	}
	return out
}

// errorsOf appends the identifiers of the errors of a canonical type.
func (x *extraction) errorsOf(t syntax.Type, out *[]string) {
	n, ok := t.(*syntax.Named)
	if !ok {
		return
	}
	if e := x.lookup(n); e != nil {
		if sum, ok := e.Decl.(*syntax.Sum); ok {
			for _, m := range sum.Members {
				x.errorsOf(x.p.Table.Type(m), out)
			}
			return
		}
	}
	if id := errorID(syntax.Print(n)); strings.HasSuffix(id, "!") && !slices.Contains(*out, id) {
		*out = append(*out, id)
	}
}

// builtins adds the built-in errors that the program raises, handles, or declares.
func (x *extraction) builtins() {
	used := map[string]bool{}
	mark := func(lists ...[]string) {
		for _, id := range slices.Concat(lists...) {
			used[id] = used[id] || builtinErrors[id]
		}
	}
	for _, r := range x.m.Routines {
		mark(r.Raises, r.Declares)
	}
	for _, e := range x.m.Edges {
		mark(e.Raises, e.Handles)
	}
	for _, id := range union(nil, keys(used)) {
		x.m.Errors = append(x.m.Errors, Error{ID: id, Label: id, Status: rlr.StatusOf(id), Fields: []Field{}})
	}
}

// keys returns the true members of a set.
func keys(set map[string]bool) []string {
	var out []string
	for k, in := range set {
		if in {
			out = append(out, k)
		}
	}
	return out
}

const (
	externalRoute = "external"
	internalRoute = "internal"
)

// registration returns the method of the Gateway that a call calls, or the empty name for any other call.
func registration(call *syntax.Call) string {
	callee, ok := call.Callee.(*syntax.Name)
	if !ok {
		return ""
	}
	owner, ok := callee.Owner.(*syntax.Named)
	if !ok || owner.Module != syntax.StandardModule || strings.TrimPrefix(owner.Name, "@") != "Gateway" {
		return ""
	}
	return callee.Name
}

// path returns the path of the route of a service method.
func (x *extraction) path(m *resolve.Entry) string {
	return routePrefix + cmp.Or(m.Module, x.m.Program.Name) + "/" + strings.TrimPrefix(m.Owner.Name, "@") + "/" + m.Name
}

// route adds the route that a registration with the Gateway states.
func (x *extraction) route(call *syntax.Call) {
	r := Route{External: registration(call) == externalRoute, Explicit: true, Span: x.span(call.Where())}
	for i, a := range call.Args {
		if ep, ok := a.Value.(*syntax.Endpoint); ok {
			if e := x.p.Endpoint(ep); e != nil {
				r.Routine = unitID(e.Owner) + "." + e.Name
				r.Path = x.path(e)
			}
		} else if a.Name == "budget" || i == 1 {
			r.Budget = x.written(a.Value)
		}
	}
	if r.Routine == "" {
		return
	}
	x.gated = x.gated || r.External
	x.stated[r.Routine] = true
	x.m.Routes = append(x.m.Routes, r)
}

// implicitRoutes adds the routes of a program that registers no external route, which serves every service method.
func (x *extraction) implicitRoutes() {
	if x.gated {
		return
	}
	for _, e := range x.services {
		if id := unitID(e.Owner) + "." + e.Name; !x.stated[id] {
			x.m.Routes = append(x.m.Routes, Route{Routine: id, Path: x.path(e), Span: x.span(e.Decl.Where())})
		}
	}
}
