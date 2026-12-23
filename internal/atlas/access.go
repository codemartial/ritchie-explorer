// This file derives the declarations of a program with their reach, and the uses of
// each declaration in source.
package atlas

import (
	"cmp"
	"slices"
	"strings"

	"ritchie.dev/internal/check"
	"ritchie.dev/internal/resolve"
	"ritchie.dev/internal/syntax"
)

const (
	callRole      = "call"
	typeRole      = "type"
	errorRole     = "error"
	identityRole  = "identity"
	viewRole      = "view"
	streamRole    = "stream"
	constantRole  = "constant"
	contractRole  = "contract"
	constructRole = "construct"
	handleRole    = "handle"
	routeRole     = "route"

	publicationSuffix = ".publish"
	fieldsSuffix      = ".*"
)

// access is the derivation of the uses of declarations, with the roles of parts and the parts that repeat a use.
type access struct {
	*extraction
	from    string
	module  string
	role    map[syntax.Node]string
	covered map[syntax.Node]bool
	met     map[Reference]bool
	used    map[*resolve.Entry]bool
	owner   map[string]string
}

// access adds the declarations of the program and the uses of them to the model.
func (x *extraction) access() {
	a := &access{extraction: x, met: map[Reference]bool{}, used: map[*resolve.Entry]bool{}, owner: map[string]string{}}
	for _, f := range x.p.Files {
		a.module = f.File.Module
		for _, d := range f.Decls {
			a.uses(d)
		}
	}
	for _, f := range x.p.Files {
		for _, d := range f.Decls {
			a.declarations(d)
		}
	}
	for _, r := range x.m.References {
		m := &x.m.Modules[x.modules[r.Module]]
		if to := a.owner[r.To]; to != r.Module && !slices.Contains(m.DependsOn, to) {
			m.DependsOn = append(m.DependsOn, to)
			slices.Sort(m.DependsOn)
		}
	}
}

// declarationID returns the identifier of a declaration, or the empty name for one of the language.
func (x *extraction) declarationID(e *resolve.Entry) string {
	if e == nil || e.Decl == nil || e.Decl.Where().File == nil {
		return ""
	}
	switch d := e.Decl.(type) {
	case *syntax.Func:
		return x.functionID(d)
	case *syntax.Query:
		return queryID(d)
	case *syntax.Event:
		return unitID(e.Owner) + "." + d.Name
	}
	return unitID(e)
}

// add adds a declaration with the reach that the visibility rule of its entry gives.
func (a *access) add(e *resolve.Entry, kind, label, owner string, at syntax.Node) {
	reach := OwnModule
	if a.p.Table.Visible(e, outside) {
		reach = AnyModule
	}
	a.reached(e, a.declarationID(e), kind, label, owner, reach, at)
}

// reached adds a declaration with a reach.
func (a *access) reached(e *resolve.Entry, id, kind, label, owner string, reach Reach, at syntax.Node) {
	a.m.Declarations = append(a.m.Declarations, Declaration{ID: id, Module: moduleID(e.Module), Kind: kind, Label: label, Owner: owner,
		Reach: reach, Rule: rule(kind, reach, strings.HasPrefix(e.Name, "_")), Span: a.span(at.Where())})
}

// declarations adds a declaration and its components.
func (a *access) declarations(d syntax.Decl) {
	e := a.p.Table.Of(d)
	if e == nil {
		return
	}
	id := a.declarationID(e)
	switch d := d.(type) {
	case *syntax.Entity:
		a.add(e, "entity", d.Name, "", d)
		if len(d.Fields) > 0 {
			a.reached(e, id+fieldsSuffix, "fields", "fields", id, OwnMethods, d)
		}
		if identity := a.p.Table.Lookup(e.Module, d.Name+"#"); identity != nil {
			a.add(identity, "identity", identity.Name, id, d)
		}
		if view := a.p.Table.Lookup(e.Module, resolve.ViewName(e)); a.used[view] && view.Implicit() {
			a.add(view, "implicit view", view.Name, id, d)
		}
		if changes := a.p.Table.Lookup(e.Module, syntax.ChangeStream(d.Name)); a.used[changes] {
			a.reached(changes, a.declarationID(changes), "stream consumption", changes.Name, id, OwnModule, d)
		}
	case *syntax.Stream:
		a.add(e, "stream consumption", d.Name, "", d)
		a.reached(e, id+publicationSuffix, "stream publication", d.Name, "", OwnModule, d)
		for _, ev := range d.Events {
			if entry := a.p.Table.Of(ev); entry != nil {
				a.add(entry, "event", ev.Name, id, ev)
			}
		}
	case *syntax.Func:
		switch {
		case d.Receiver == nil:
			a.add(e, "function", d.Name, "", d)
		case check.Consumer(d):
			a.reached(e, id, "consumer", d.Name, a.declarationID(e.Owner), RuntimeOnly, d)
		default:
			a.add(e, methodKinds[e.Routine], d.Name, a.declarationID(e.Owner), d)
		}
	case *syntax.Query:
		if d.Receiver == nil {
			a.add(e, "query", d.Name, "", d)
			return
		}
		a.add(e, "query method", d.Name, a.declarationID(e.Owner), d)
	default:
		if kind := declarationKinds[e.Kind]; kind != "" {
			a.add(e, kind, e.Name, "", d)
		}
	}
}

var declarationKinds = map[resolve.Kind]string{
	resolve.StructKind:   "struct",
	resolve.EnumKind:     "enum",
	resolve.ErrorKind:    "error",
	resolve.AliasKind:    "alias",
	resolve.SumKind:      "sum",
	resolve.DistinctKind: "distinct",
	resolve.ConstantKind: "constant",
	resolve.ServiceKind:  "service",
	resolve.ViewKind:     "view",
	resolve.ContractKind: "contract",
}

var methodKinds = map[resolve.Routine]string{
	resolve.StructMethod:  "method",
	resolve.EntityMethod:  "entity method",
	resolve.ServiceMethod: "service method",
}

var typeRules = map[Reach]string{
	AnyModule: "A type with a published method is visible in every module.",
	OwnModule: "A type without a published method is visible only in its module.",
}

var rules = map[string]map[Reach]string{
	"struct":             typeRules,
	"enum":               typeRules,
	"sum":                typeRules,
	"distinct":           {AnyModule: "A distinct type is visible in every module."},
	"error":              {AnyModule: "An error type is visible in every module."},
	"alias":              {OwnModule: "An alias is visible only in its module."},
	"constant":           {OwnModule: "A constant is visible only in its module."},
	"function":           {OwnModule: "A function is callable only in its module."},
	"service":            {AnyModule: "A service is visible in every module."},
	"service method":     {AnyModule: "A published method of a service is callable from every module."},
	"consumer":           {RuntimeOnly: "Only the runtime calls a consumer, with the events of its stream."},
	"method":             {AnyModule: "A published method of a type is callable from every module.", OwnModule: "A method that an alias declares does not publish its type, so it is callable only in the module."},
	"entity":             {OwnModule: "An entity type is visible only in its module."},
	"entity method":      {OwnModule: "A method of an entity type is callable only in its module."},
	"fields":             {OwnMethods: "The fields of an entity are accessible only in its own methods."},
	"identity":           {AnyModule: "The identity of an entity is visible in every module."},
	"view":               {AnyModule: "An explicit view and its columns are visible in every module."},
	"implicit view":      {OwnModule: "The implicit view of an entity is visible only in its module."},
	"query":              {OwnModule: "A free query is callable only in its module."},
	"query method":       {AnyModule: "A query method of an explicit view is callable from every module.", OwnModule: "A query method of an implicit view is callable only in its module."},
	"contract":           {AnyModule: "A contract is visible in every module."},
	"event":              {AnyModule: "An event of a stream is visible in every module."},
	"stream publication": {OwnModule: "Only the module that declares a stream publishes to it."},
	"stream consumption": {AnyModule: "Every module can consume a declared stream.", OwnModule: "Only the module that declares an entity consumes its change stream."},
}

// rule returns the rule that gives a declaration its reach.
func rule(kind string, reach Reach, private bool) string {
	if private && reach == OwnModule && kind != "entity method" {
		return "A method whose name starts with _ is callable only in its module."
	}
	return rules[kind][reach]
}

// uses adds the uses of other declarations in a declaration.
func (a *access) uses(d syntax.Decl) {
	a.role, a.covered = map[syntax.Node]string{}, map[syntax.Node]bool{}
	a.from = a.declarationID(a.p.Table.Of(d))
	switch d := d.(type) {
	case *syntax.Stream:
		for _, ev := range d.Events {
			a.from = a.declarationID(a.p.Table.Of(ev))
			syntax.Inspect(ev, a.visit)
		}
		return
	case *syntax.Func:
		a.cover(d.Receiver)
		if d.Consumes != nil && placeOf(d.Params[0].Type.Where()) == placeOf(d.Params[0].Origin) {
			a.cover(d.Params[0].Type)
		}
	case *syntax.Query:
		a.cover(d.Receiver)
		a.used[a.p.Table.Of(d).Owner] = true
	case *syntax.Conformance:
		a.from = a.declarationID(a.scope(d.Provider))
	}
	syntax.Inspect(d, a.visit)
}

// cover leaves out a part that repeats what its construct states.
func (a *access) cover(n syntax.Node) { a.covered[n] = true }

// scope returns the declaration that a written type states, where an alias is a declaration of its own.
func (a *access) scope(t syntax.Type) *resolve.Entry {
	n, ok := t.(*syntax.Named)
	if !ok {
		return nil
	}
	return a.declared(n.Module, n.Name)
}

// declared returns the declaration of a possibly qualified name in the module of the use.
func (a *access) declared(module, name string) *resolve.Entry {
	if module != "" {
		return a.p.Table.Lookup(module, name)
	}
	return a.p.Table.Scope(a.module, name)
}

// use adds one use of a declaration.
func (a *access) use(e *resolve.Entry, role string, at syntax.Node) {
	to := a.declarationID(e)
	if to == "" {
		return
	}
	a.used[e] = true
	a.refer(to, moduleID(e.Module), role, at)
}

// refer adds one use of an identifier of a module once, and leaves out a declaration that states itself.
func (a *access) refer(to, module, role string, at syntax.Node) {
	r := Reference{From: a.from, Module: moduleID(a.module), To: to, Role: role, Span: a.span(at.Where())}
	if a.met[r] || to == a.from && role != callRole {
		return
	}
	a.met[r] = true
	a.owner[to] = module
	a.m.References = append(a.m.References, r)
}

// visit adds the use that one construct states.
func (a *access) visit(n syntax.Node) bool {
	switch n := n.(type) {
	case *syntax.Named:
		a.typed(n)
	case *syntax.Name:
		a.value(n)
	case *syntax.Handled:
		for _, arm := range n.Arms {
			a.role[arm.Type] = handleRole
		}
	case *syntax.Construct:
		a.role[n.Type] = constructRole
	case *syntax.Create:
		a.role[n.Type] = constructRole
	case *syntax.Publish:
		if pub := a.p.Publication(n); pub != nil {
			a.cover(n.Stream)
			a.refer(a.declarationID(pub.Stream)+publicationSuffix, moduleID(pub.Stream.Module), streamRole, n.Stream)
		}
	case *syntax.QueryCall:
		if n.Step != "" && n.Step != syntax.CursorOpen {
			return false
		}
		if q := a.p.QueryOf(n); q != nil {
			a.cover(n.View)
			a.use(a.p.Table.Of(q), callRole, n)
		}
	case *syntax.Call:
		a.call(n)
	case *syntax.MethodCall:
		a.routine(n)
	case *syntax.ServiceCall:
		if a.routine(n) {
			a.cover(n.Service)
		}
	case *syntax.DotMember:
		if !a.routine(n) {
			a.use(a.lookup(a.p.TypeOf(n)), typeRole, n)
		}
	case *syntax.Endpoint:
		if m := a.p.Endpoint(n); m != nil {
			a.cover(n.Service)
			a.use(m, a.role[n], n)
		}
	}
	return true
}

// routine adds the use of the function or the method that a call calls and reports whether the program declares it.
func (a *access) routine(x syntax.Expr) bool {
	k := a.p.CalleeOf(x)
	if k == nil || k.Func() == nil {
		return false
	}
	a.use(a.p.Table.Of(k.Func()), callRole, x)
	return true
}

// call adds the use of the function that a call calls and gives the endpoints among its arguments their role.
func (a *access) call(n *syntax.Call) {
	role := streamRole
	if registration(n) != "" {
		role = routeRole
	}
	for _, arg := range n.Args {
		if ep, ok := arg.Value.(*syntax.Endpoint); ok {
			a.role[ep] = role
		}
	}
	if callee, ok := n.Callee.(*syntax.Name); ok && a.routine(n) {
		a.cover(callee)
		a.cover(callee.Owner)
	}
}

// value adds the use of a constant, or of a function or a method as a value.
func (a *access) value(n *syntax.Name) {
	if a.covered[n] || a.p.Local(n) != nil {
		return
	}
	if n.Owner != nil {
		if t := a.p.Table.Type(n.Owner); t != nil {
			if m := a.p.Table.Method(t, n.Name); m != nil && a.declarationID(m) != "" {
				a.cover(n.Owner)
				a.use(m, callRole, n)
			}
		}
		return
	}
	e := a.declared(n.Module, n.Name)
	if e == nil {
		return
	}
	_, function := a.p.TypeOf(n).(*syntax.FuncType)
	switch {
	case e.Kind == resolve.ConstantKind:
		a.use(e, constantRole, n)
	case e.Kind == resolve.FunctionKind && function:
		a.use(e, callRole, n)
	}
}

var typeRoles = map[resolve.Kind]string{
	resolve.ErrorKind:    errorRole,
	resolve.ViewKind:     viewRole,
	resolve.StreamKind:   streamRole,
	resolve.EventKind:    streamRole,
	resolve.ContractKind: contractRole,
}

// typed adds the use of a declared type under the role of its construct or of its kind.
func (a *access) typed(n *syntax.Named) {
	o := n.Where()
	e := a.scope(n)
	if e == nil || a.covered[n] || o.Start == o.End {
		return
	}
	role := cmp.Or(a.role[n], typeRoles[e.Kind], typeRole)
	if e.Identity {
		role = identityRole
	}
	a.use(e, role, n)
}
