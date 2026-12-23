// This file derives the steps of a routine body and the edges, effects, and handlers of
// each step.
package atlas

import (
	"cmp"
	"slices"
	"strings"

	"ritchie.dev/internal/builtin"
	"ritchie.dev/internal/check"
	"ritchie.dev/internal/resolve"
	"ritchie.dev/internal/syntax"
)

const (
	callStep     = "call"
	publishStep  = "publish"
	createStep   = "create"
	lookupStep   = "lookup"
	obtainStep   = "get-or-create"
	queryStep    = "query"
	assignStep   = "assign"
	ifStep       = "if"
	matchStep    = "match"
	loopStep     = "loop"
	handleStep   = "handle"
	returnStep   = "return"
	breakStep    = "break"
	continueStep = "continue"
	otherStep    = "other"

	tryArm  = "try"
	bodyArm = "body"
	elseArm = "else"
	thenArm = "then"
)

// handler is the set of errors that the arms of one handler select.
type handler struct {
	errors []string
	any    bool
}

// body is the derivation of the steps of one routine.
type body struct {
	*extraction
	routine  *Routine
	module   string
	handlers []handler
	loop     bool
	branch   bool
	pending  []Edge
}

// steps returns the steps of a statement list, where a nested block adds its own statements.
func (b *body) steps(list []syntax.Stmt) []Step {
	out := []Step{}
	for _, s := range list {
		switch s := s.(type) {
		case *syntax.Block:
			out = append(out, b.steps(s.Stmts)...)
			continue
		case *syntax.VarDecl:
			if q := cursor(s); q != nil {
				b.exprs(q)
				continue
			}
		case *syntax.If:
			if implied(s) && len(out) > 0 {
				last := &out[len(out)-1]
				last.Arms = append(last.Arms, b.arm(thenArm, s.Then, true))
				continue
			}
		}
		out = append(out, b.step(s))
	}
	return out
}

// cursor returns the cursor step of a declaration that the parser writes for a loop over a query, or nil.
func cursor(s *syntax.VarDecl) *syntax.QueryCall {
	if len(s.Values) != 1 || len(s.Targets) != 1 || !s.Targets[0].Implied {
		return nil
	}
	q, ok := s.Values[0].(*syntax.QueryCall)
	if !ok || q.Step == "" {
		return nil
	}
	return q
}

// implied reports whether a conditional statement is the then block of a get-or-create.
func implied(s *syntax.If) bool {
	cond := s.Cond.Where()
	return cond.Start == cond.End
}

// arm returns an arm with the steps of a statement.
func (b *body) arm(label string, s syntax.Stmt, branch bool) Arm {
	outer := b.branch
	b.branch = b.branch || branch
	defer func() { b.branch = outer }()
	return Arm{Label: label, Steps: b.steps([]syntax.Stmt{s}), Span: b.span(s.Where())}
}

// header returns the source of a statement up to the start of its body.
func (b *body) header(s, body syntax.Node) string {
	return b.text(s.Where()).label(s.Where().Start, body.Where().Start)
}

// step returns the step of one statement with its edges.
func (b *body) step(s syntax.Stmt) Step {
	o := s.Where()
	st := Step{Kind: otherStep, Label: b.text(o).label(o.Start, o.End), Edges: []int{}, Arms: []Arm{}, Span: b.span(o)}
	switch s := s.(type) {
	case *syntax.VarDecl:
		b.values(&st, s.Values)
	case *syntax.ConstDecl:
		b.values(&st, []syntax.Expr{s.Value})
	case *syntax.Store:
		b.exprs(s.Targets...)
		b.values(&st, s.Values)
	case *syntax.CompoundStore:
		st.Kind = assignStep
		b.exprs(s.Target, s.Value)
	case *syntax.ExprStmt:
		b.values(&st, []syntax.Expr{s.X})
		if st.Kind == assignStep {
			st.Kind = callStep
		}
	case *syntax.Return:
		st.Kind = returnStep
		b.exprs(s.Values...)
	case *syntax.Resume:
		b.exprs(s.Values...)
	case *syntax.Break:
		st.Kind = breakStep
	case *syntax.Continue:
		st.Kind = continueStep
	case *syntax.For, *syntax.CondFor, *syntax.IterFor, *syntax.If, *syntax.Match:
		b.compound(&st, s, nil)
		return st
	case *syntax.Handled:
		b.handled(&st, s)
		return st
	}
	b.flush(&st)
	return st
}

// values classifies a step by its value and records the uses of its values.
func (b *body) values(st *Step, values []syntax.Expr) {
	st.Kind = assignStep
	if len(values) == 1 {
		st.Kind = b.kindOf(values[0])
	}
	b.exprs(values...)
}

// kindOf returns the kind of a step whose value is an expression.
func (b *body) kindOf(x syntax.Expr) string {
	switch x := x.(type) {
	case *syntax.Publish:
		return publishStep
	case *syntax.Create:
		return createStep
	case *syntax.Lookup:
		return lookupStep
	case *syntax.GetOrCreate:
		return obtainStep
	case *syntax.QueryCall:
		return queryStep
	case *syntax.Call, *syntax.MethodCall, *syntax.ServiceCall:
		if k := b.p.CalleeOf(x); k != nil && k.Row() == nil {
			return callStep
		}
	}
	return assignStep
}

// guarded runs f under the handler of a statement, which does not protect the header of a compound statement.
func (b *body) guarded(h *handler, f func()) {
	if h != nil {
		b.handlers = append(b.handlers, *h)
		defer func() { b.handlers = b.handlers[:len(b.handlers)-1] }()
	}
	f()
}

// compound fills the step of a loop, a conditional statement, or a match under an optional handler of its bodies.
func (b *body) compound(st *Step, s syntax.Stmt, h *handler) {
	add := func(label string, body syntax.Stmt, branch bool) {
		b.guarded(h, func() { st.Arms = append(st.Arms, b.arm(label, body, branch)) })
	}
	repeat := func(cond syntax.Expr, body *syntax.Block) {
		st.Kind, st.Label = loopStep, b.header(s, body)
		outer := b.loop
		b.loop = true
		b.exprs(cond)
		b.flush(st)
		add(bodyArm, body, false)
		b.loop = outer
	}
	switch s := s.(type) {
	case *syntax.For:
		repeat(nil, s.Body)
	case *syntax.CondFor:
		repeat(s.Cond, s.Body)
	case *syntax.IterFor:
		b.exprs(s.Source)
		b.flush(st)
		repeat(nil, s.Body)
	case *syntax.If:
		st.Kind, st.Label = ifStep, b.header(s, s.Then)
		b.exprs(s.Cond)
		b.flush(st)
		add(shortened(b.written(s.Cond)), s.Then, true)
		for rest := s.Else; rest != nil; {
			next, chained := rest.(*syntax.If)
			if !chained {
				add(elseArm, rest, true)
				break
			}
			b.conditional(next.Cond)
			b.flush(st)
			add(shortened(b.written(next.Cond)), next.Then, true)
			rest = next.Else
		}
	case *syntax.Match:
		st.Kind = matchStep
		b.exprs(s.Subject)
		st.Label = "match"
		if s.Subject != nil {
			st.Label = b.text(s.Where()).label(s.Where().Start, s.Subject.Where().End)
		}
		for i, arm := range s.Arms {
			if i == 0 {
				b.exprs(arm.Patterns...)
			} else {
				b.conditional(arm.Patterns...)
			}
			b.flush(st)
			b.guarded(h, func() { st.Arms = append(st.Arms, b.selected(arm)) })
		}
		b.flush(st)
	}
}

// selected returns the arm of a match or of a handler.
func (b *body) selected(arm *syntax.Arm) Arm {
	o := arm.Where()
	at := b.text(o).before(syntax.FatArrow, o.Start, o.End)
	label := strings.TrimPrefix(b.text(o).label(o.Start, at), "case ")
	if arm.Body != nil {
		return b.arm(label, arm.Body, true)
	}
	out := Arm{Label: label, Steps: []Step{}, Span: b.span(o)}
	if len(arm.Values) > 0 {
		first, last := arm.Values[0].Where(), arm.Values[len(arm.Values)-1].Where()
		st := Step{Label: b.text(o).label(first.Start, last.End), Edges: []int{}, Arms: []Arm{}, Span: b.text(o).span(first.Start, last.End)}
		st.Kind = otherStep
		if kind := b.kindOf(arm.Values[0]); len(arm.Values) == 1 && kind != assignStep {
			st.Kind = kind
		} else if len(b.p.Results(arm.Values[0])) == 0 && b.p.CalleeOf(arm.Values[0]) != nil {
			st.Kind = callStep
		}
		b.conditional(arm.Values...)
		b.flush(&st)
		out.Steps = append(out.Steps, st)
	}
	return out
}

// handled fills the step of a statement with a handler, whose first arm holds the statement.
func (b *body) handled(st *Step, s *syntax.Handled) {
	h := &handler{}
	for _, arm := range s.Arms {
		if arm.Kind == syntax.TypedArm {
			for _, id := range b.errors([]syntax.Type{arm.Type}) {
				if id == rootError {
					h.any = true
				} else {
					h.errors = append(h.errors, id)
				}
			}
			continue
		}
		h.any = h.any || arm.Kind == syntax.AnyArm || arm.Kind == syntax.AnyErrorArm
	}
	o := s.Stmt.Where()
	try := Arm{Label: tryArm, Steps: []Step{}, Span: b.span(o)}
	switch inner := s.Stmt.(type) {
	case *syntax.For, *syntax.CondFor, *syntax.IterFor, *syntax.If, *syntax.Match:
		step := Step{Edges: []int{}, Arms: []Arm{}, Span: b.span(o)}
		b.compound(&step, inner, h)
		try.Steps = append(try.Steps, step)
	default:
		b.guarded(h, func() { try.Steps = b.steps([]syntax.Stmt{inner}) })
	}
	st.Kind, st.Label = handleStep, "handle"
	if len(try.Steps) > 0 && try.Steps[0].Label != "" {
		st.Label = shortened(try.Steps[0].Label + " handle")
	}
	st.Arms = append(st.Arms, try)
	for _, arm := range s.Arms {
		st.Arms = append(st.Arms, b.selected(arm))
	}
}

const rootError = "Error!"

// conditional records the uses of expressions that do not always execute.
func (b *body) conditional(xs ...syntax.Expr) {
	outer := b.branch
	b.branch = true
	b.exprs(xs...)
	b.branch = outer
}

// exprs records the uses of expressions.
func (b *body) exprs(xs ...syntax.Expr) {
	for _, x := range xs {
		if x != nil {
			syntax.Inspect(x, b.visit)
		}
	}
}

// visit records the use of one expression and visits the operands that do not always execute as conditional.
func (b *body) visit(n syntax.Node) bool {
	x, ok := n.(syntax.Expr)
	if !ok {
		return true
	}
	switch x := x.(type) {
	case *syntax.Logical:
		b.exprs(x.Left)
		b.conditional(x.Right)
		return false
	case *syntax.Coalesce:
		b.exprs(x.Left)
		b.conditional(x.Right)
		return false
	case *syntax.Ternary:
		b.exprs(x.Cond)
		b.conditional(x.Then, x.Else)
		return false
	case *syntax.Closure:
		outer := b.loop
		b.loop = true
		if x.Body != nil {
			for _, s := range x.Body.Stmts {
				syntax.Inspect(s, b.closure)
			}
		}
		b.conditional(x.Expr)
		b.loop = outer
		return false
	case *syntax.GetOrCreate:
		e := b.entry(x.Lookup.Type)
		b.use(x.Lookup, Edge{Kind: LookupEdge, To: unitID(e), Remote: b.p.CalleeOf(x).Remote(), Raises: b.facts.sites[placeOf(x.Origin)]})
		outer := b.branch
		b.branch = true
		b.use(x.Create, Edge{Kind: CreateEdge, To: unitID(e)})
		b.branch = outer
		b.exprs(x.Lookup.Value)
		for _, a := range x.Create.Args {
			b.exprs(a.Value)
		}
		return false
	case *syntax.Publish:
		b.publication(x)
	case *syntax.Create:
		b.use(x, Edge{Kind: CreateEdge, To: unitID(b.entry(x.Type)), Remote: b.p.CalleeOf(x).Remote()})
	case *syntax.Lookup:
		b.use(x, Edge{Kind: LookupEdge, To: unitID(b.entry(x.Type)), Remote: b.p.CalleeOf(x).Remote()})
	case *syntax.QueryCall:
		if q := b.p.QueryOf(x); q != nil && (x.Step == "" || x.Step == syntax.CursorOpen) {
			b.use(x, Edge{Kind: QueryEdge, To: queryID(q), Remote: true})
		}
	case *syntax.Name:
		b.reference(x)
	default:
		return b.call(x)
	}
	return true
}

// closure records the uses of a statement of a closure, which belongs to the step of the closure.
func (b *body) closure(n syntax.Node) bool {
	if x, ok := n.(syntax.Expr); ok {
		b.conditional(x)
		return false
	}
	return true
}

// publication records the publication of an event.
func (b *body) publication(x *syntax.Publish) {
	pub := b.p.Publication(x)
	if pub == nil {
		return
	}
	b.use(x, Edge{Kind: PublishEdge, To: unitID(pub.Stream), Event: eventOf(b.p.TypeOf(x.Value)), Remote: !pub.Entity, Delay: b.value(x.Delay), Recurs: x.Recurs})
}

// eventOf returns the event that a type of one event states, or the empty name.
func eventOf(t syntax.Type) string {
	n, ok := t.(*syntax.Named)
	if !ok {
		return ""
	}
	_, event, _ := strings.Cut(n.Name, syntax.Emits.String())
	return event
}

// call records a call of a routine, an operation of a stream, or a use of the platform, and returns whether to go on.
func (b *body) call(x syntax.Expr) bool {
	if call, ok := x.(*syntax.Call); ok {
		if registration(call) != "" {
			return false
		}
		if op := b.p.StreamOperation(call); op != nil {
			kind := LagEdge
			if op.Name == check.RewindOperation {
				kind = RewindEdge
			}
			b.use(call, Edge{Kind: kind, To: unitID(op.Stream), Remote: true})
			return false
		}
		if c := b.p.Cancellation(call); c != nil {
			_, event, _ := strings.Cut(c.Event.Name, syntax.Emits.String())
			b.use(call, Edge{Kind: CancelEdge, To: unitID(c.Stream), Event: event, Remote: !c.Entity})
			return true
		}
	}
	k := b.p.CalleeOf(x)
	switch {
	case k == nil:
	case k.Row() != nil:
		b.effect(x, k.Row())
	case k.Func() != nil:
		kind := CallEdge
		if k.Message() {
			kind = MessageEdge
		}
		b.use(x, Edge{Kind: kind, To: b.functionID(k.Func()), Remote: k.Remote()})
	}
	return true
}

// reference records a use of a local function as a value, whose callee can call it any number of times.
func (b *body) reference(x *syntax.Name) {
	if x.Owner != nil || b.p.Local(x) != nil {
		return
	}
	if _, function := b.p.TypeOf(x).(*syntax.FuncType); !function {
		return
	}
	module := x.Module
	if module == "" {
		module = b.module
	}
	if e := b.p.Table.Lookup(module, x.Name); e != nil && e.Kind == resolve.FunctionKind {
		loop, branch := b.loop, b.branch
		b.loop, b.branch = true, true
		b.use(x, Edge{Kind: CallEdge, To: moduleID(e.Module) + "::" + e.Name})
		b.loop, b.branch = loop, branch
	}
}

var effects = []struct{ prefix, kind string }{
	{"print", "output"},
	{"log", "output"},
	{"r::report", "output"},
	{"r::Clock.sleep", "sleep"},
	{"r::Clock.", "clock"},
	{"r::Random.", "random"},
}

// effect records a use of the platform.
func (b *body) effect(x syntax.Expr, row *builtin.Row) {
	if !row.Effect && !row.Standalone && row.Name != "log" && row.Name != "r::report" {
		return
	}
	for _, e := range effects {
		if strings.HasPrefix(row.Name, e.prefix) {
			o := x.Where()
			b.routine.Effects = append(b.routine.Effects, Effect{Kind: e.kind, Label: b.text(o).label(o.Start, o.End), Span: b.span(o)})
			return
		}
	}
}

// use adds a pending edge of an expression with its place, its schedule, its errors, and its handlers.
func (b *body) use(x syntax.Expr, e Edge) {
	at := placeOf(x.Where())
	e.From, e.Span, e.Loop, e.Branch = b.routine.ID, b.span(x.Where()), b.loop, b.branch
	if e.Raises == nil {
		e.Raises = b.facts.sites[at]
	}
	if f, sent := b.facts.flights[at]; sent {
		e.Concurrent = f.concurrent
		if f.concurrent && f.wait >= 0 {
			e.WaitedAt = f.wait
		}
	}
	for _, h := range slices.Backward(b.handlers) {
		for _, id := range h.errors {
			if !slices.Contains(e.Handles, id) {
				e.Handles = append(e.Handles, id)
			}
		}
		e.HandlesAny = e.HandlesAny || h.any
	}
	b.pending = append(b.pending, e)
}

// flush adds the pending edges to a step in the order in which their expressions end.
func (b *body) flush(st *Step) {
	slices.SortStableFunc(b.pending, func(a, c Edge) int {
		return cmp.Or(cmp.Compare(a.Span.End, c.Span.End), cmp.Compare(c.Span.Start, a.Span.Start))
	})
	for _, e := range b.pending {
		st.Edges = append(st.Edges, b.edge(e))
	}
	b.pending = b.pending[:0]
}
