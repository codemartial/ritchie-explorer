// This file collects the facts of the kernel program that the model joins to source
// constructs by their places: raise sets, mutation marks, and the schedule of reads.
package atlas

import (
	"maps"
	"slices"

	"ritchie.dev/internal/builtin"
	"ritchie.dev/internal/check"
	"ritchie.dev/internal/resolve"
	"ritchie.dev/internal/syntax"
)

// place is the range of a source construct.
type place struct {
	file       string
	start, end int
}

func placeOf(o syntax.Origin) place { return place{o.File.Path, o.Start, o.End} }

// contract is what a routine can raise and whether it can mutate.
type contract struct {
	raises  []string
	opaque  bool
	mutates bool
}

// facts are the facts of a kernel program by the places of their source constructs.
type facts struct {
	routines map[place]contract
	sites    map[place][]string
	flights  map[place]flight
	queries  map[place][]string
}

func newFacts(p *check.Program) *facts {
	f := &facts{routines: map[place]contract{}, sites: map[place][]string{}, flights: map[place]flight{}, queries: map[place][]string{}}
	ahead := map[place]bool{}
	for _, a := range p.Ahead {
		for sent := range a.Sends {
			ahead[placeOf(sent.X.Where())] = true
		}
	}
	add := func(at syntax.Origin, fl flight) {
		k := placeOf(at)
		old, met := f.flights[k]
		if met && old.wait >= 0 {
			fl.wait = old.wait
		}
		fl.concurrent = fl.concurrent || old.concurrent || ahead[k]
		f.flights[k] = fl
	}
	for _, n := range p.Graph.Nodes {
		var body *syntax.Block
		switch {
		case n.Closure != nil:
			body = n.Closure.Body
		case n.Func != nil:
			body = n.Func.Body
			k := placeOf(n.Func.Where())
			c, set := f.routines[k], p.Raises(n)
			c.raises = union(c.raises, canonical(set.Names()))
			c.opaque = c.opaque || set.Opaque
			c.mutates = c.mutates || p.Marks.Mutates(n.Func)
			f.routines[k] = c
		}
		if body != nil {
			s := &schedule{p: p, same: map[syntax.Node]syntax.Node{}}
			s.stmt(body)
			s.flights(add)
		}
	}
	for _, file := range p.Files {
		syntax.Inspect(file, func(n syntax.Node) bool {
			if x, ok := n.(syntax.Expr); ok {
				f.site(p, x)
			}
			return true
		})
	}
	return f
}

// site records the errors that a call of the kernel program can raise.
func (f *facts) site(p *check.Program, x syntax.Expr) {
	k := p.CalleeOf(x)
	if k == nil || k.Row() != nil {
		return
	}
	names := canonical(p.Site(x).Names())
	if _, lookup := x.(*syntax.Lookup); len(names) == 0 && k.Remote() && !k.Message() && (lookup || k.Func() != nil) {
		names = f.supplied(p, k)
	}
	at := placeOf(x.Where())
	f.sites[at] = union(f.sites[at], names)
	if call, ok := x.(*syntax.QueryCall); ok {
		if q := p.QueryOf(call); q != nil {
			own := slices.DeleteFunc(slices.Clone(names), func(name string) bool { return runtimeTier[name] })
			f.queries[placeOf(q.Where())] = union(f.queries[placeOf(q.Where())], own)
		}
	}
}

// supplied returns the errors of a remote call whose arms all supply a value, for which the check records no raise set.
func (f *facts) supplied(p *check.Program, k *check.Callee) []string {
	names := keys(runtimeTier)
	fn := k.Func()
	if fn == nil {
		return append(names, missingError)
	}
	names = append(names, f.routines[placeOf(fn.Where())].raises...)
	if e := p.Table.Of(fn); e.Routine == resolve.EntityMethod && e.Level == resolve.InstanceLevel {
		names = append(names, missingError)
	}
	return names
}

const missingError = "NotFound!"

// union returns the sorted union of two lists.
func union(a, b []string) []string {
	set := map[string]bool{}
	for _, s := range slices.Concat(a, b) {
		set[s] = true
	}
	return append([]string{}, slices.Sorted(maps.Keys(set))...)
}

var builtinErrors, runtimeTier = func() (all, tier map[string]bool) {
	all, tier = map[string]bool{}, map[string]bool{}
	for _, r := range builtin.Rows {
		if r.Form == builtin.ErrorRow {
			all[r.Name], tier[r.Name] = true, r.Tier == builtin.Runtime
		}
	}
	return all, tier
}()

// canonical returns the identifiers of errors from their names in a raise set.
func canonical(names []string) []string {
	out := make([]string, len(names))
	for i, name := range names {
		out[i] = errorID(name)
	}
	return out
}

// errorID returns the identifier of an error from its name in a raise set, which has no module in an anonymous module.
func errorID(name string) string {
	if builtinErrors[name] || slices.Contains([]byte(name), ':') {
		return name
	}
	return anonymous + "::" + name
}

// moduleID returns the identifier of a module.
func moduleID(module string) string {
	if module == "" {
		return anonymous
	}
	return module
}

// unitID returns the identifier of the unit that a declaration of a service, an entity, or a stream is.
func unitID(e *resolve.Entry) string { return moduleID(e.Module) + "::" + e.Name }
