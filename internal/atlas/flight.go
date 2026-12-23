// This file finds the reads of a kernel routine that are in flight together with other
// work, and the place where the routine waits for each of them.
package atlas

import (
	"slices"

	"ritchie.dev/internal/check"
	"ritchie.dev/internal/syntax"
)

// flight is the schedule of one sent call, where wait is the offset of the wait or negative for a wait at the send.
type flight struct {
	concurrent bool
	wait       int
}

// eventKind is what a routine does at one point of its evaluation order.
type eventKind uint8

const (
	sendEvent eventKind = iota
	waitEvent
	joinEvent
	workEvent
)

// branch is one arm of a match that encloses an event, where leaves marks an arm that ends the enclosing list.
type branch struct {
	match  *syntax.Match
	arm    int
	leaves bool
}

// event is one point of the evaluation order of a routine with the arms and the loops that enclose it.
type event struct {
	kind  eventKind
	at    syntax.Origin
	held  syntax.Node
	now   bool
	under []branch
	loops []int
}

// schedule is the evaluation order of one kernel routine and the locals that share a future.
type schedule struct {
	p      *check.Program
	events []event
	ends   []int
	starts []int
	under  []branch
	loops  []int
	same   map[syntax.Node]syntax.Node
	target syntax.Node
}

// root returns the representative of the locals that share the future of a local.
func (s *schedule) root(n syntax.Node) syntax.Node {
	for s.same[n] != nil {
		n = s.same[n]
	}
	return n
}

// join records that two locals share a future.
func (s *schedule) join(a, b syntax.Node) {
	if a, b = s.root(a), s.root(b); a != nil && b != nil && a != b {
		s.same[a] = b
	}
}

// add appends an event at the current place.
func (s *schedule) add(e event) {
	e.under, e.loops = slices.Clone(s.under), slices.Clone(s.loops)
	s.events = append(s.events, e)
}

// local returns the declaration of the local at the root of a place, or nil.
func (s *schedule) local(x syntax.Expr) syntax.Node {
	for {
		switch y := x.(type) {
		case *syntax.IndexRead:
			x = y.X
		case *syntax.Name:
			return s.p.Local(y)
		default:
			return nil
		}
	}
}

// holds reports whether a declared local holds a future or a collection of futures.
func (s *schedule) holds(d syntax.Node) bool {
	t := s.p.LocalType(d)
	if loop, ok := d.(*syntax.IterFor); ok {
		if types := s.p.LoopVarTypes(loop); len(types) > 0 {
			t = types[len(types)-1]
		}
	}
	_, one := t.(*syntax.Future)
	return one || check.Futures(t)
}

// exprs records the events of expressions whose futures the target holds.
func (s *schedule) exprs(target syntax.Node, xs ...syntax.Expr) {
	for _, x := range xs {
		if x != nil {
			s.expr(target, x)
		}
	}
}

// expr records the events of one expression.
func (s *schedule) expr(target syntax.Node, x syntax.Expr) {
	syntax.Inspect(x, func(n syntax.Node) bool {
		switch n := n.(type) {
		case *syntax.Closure:
			return false
		case *syntax.Wait:
			if sent, ok := n.X.(*syntax.Send); ok {
				s.sent(sent, nil, true)
				return false
			}
			s.exprs(nil, n.X)
			s.add(event{kind: waitEvent, at: n.Origin, held: s.local(n.X)})
			return false
		case *syntax.Send:
			s.sent(n, target, false)
			return false
		case *syntax.Name:
			if d := s.p.Local(n); d != nil && target != nil && s.holds(d) && s.holds(target) {
				s.join(d, target)
			}
		case syntax.Expr:
			if k := s.p.CalleeOf(n); k != nil && (k.Remote() || k.Func() != nil) {
				s.add(event{kind: workEvent, at: n.Where()})
			}
		}
		return true
	})
}

// sent records a send after its arguments.
func (s *schedule) sent(x *syntax.Send, held syntax.Node, now bool) {
	switch c := x.X.(type) {
	case *syntax.ServiceCall:
		for _, a := range c.Args {
			s.exprs(nil, a.Value)
		}
	case *syntax.Call:
		for _, a := range c.Args {
			s.exprs(nil, a.Value)
		}
	}
	s.add(event{kind: sendEvent, at: x.X.Where(), held: held, now: now})
}

// loop records the events of a loop body.
func (s *schedule) loop(body *syntax.Block) {
	id := len(s.starts)
	s.starts, s.ends = append(s.starts, len(s.events)), append(s.ends, 0)
	s.loops = append(s.loops, id)
	s.stmt(body)
	s.loops = s.loops[:len(s.loops)-1]
	s.ends[id] = len(s.events)
}

// stmt records the events of one statement.
func (s *schedule) stmt(st syntax.Stmt) {
	switch st := st.(type) {
	case *syntax.VarDecl:
		var target syntax.Node
		if len(st.Targets) > 0 {
			target = st.Targets[0]
		}
		s.exprs(target, st.Values...)
		for _, t := range st.Targets {
			if s.holds(t) && len(st.Values) == 1 {
				s.join(t, target)
			}
		}
	case *syntax.Store:
		var target syntax.Node
		for i, t := range st.Targets {
			s.exprs(nil, t)
			if d := s.local(t); i == 0 {
				target = d
			} else if d != nil && target != nil && s.holds(d) {
				s.join(d, target)
			}
		}
		s.exprs(target, st.Values...)
	case *syntax.ExprStmt:
		s.exprs(nil, st.X)
	case *syntax.Return:
		s.exprs(nil, st.Values...)
	case *syntax.Join:
		s.add(event{kind: joinEvent, at: st.Origin})
	case *syntax.Block:
		for _, inner := range st.Stmts {
			s.stmt(inner)
		}
	case *syntax.For:
		s.loop(st.Body)
	case *syntax.IterFor:
		s.exprs(st, st.Source)
		s.loop(st.Body)
	case *syntax.Match:
		s.exprs(nil, st.Subject)
		for i, arm := range st.Arms {
			s.exprs(nil, arm.Patterns...)
			if arm.Body != nil {
				s.under = append(s.under, branch{match: st, arm: i, leaves: leaves(arm.Body)})
				s.stmt(arm.Body)
				s.under = s.under[:len(s.under)-1]
			}
		}
	}
}

// leaves reports whether a statement ends with a statement that leaves the enclosing list.
func leaves(s syntax.Stmt) bool {
	switch s := s.(type) {
	case *syntax.Return, *syntax.Break, *syntax.Continue:
		return true
	case *syntax.Block:
		return len(s.Stmts) > 0 && leaves(s.Stmts[len(s.Stmts)-1])
	}
	return false
}

// follows reports whether an event can follow a send, and whether it does so only where the routine leaves early.
func follows(sent, e event) (follows, early bool) {
	for i, b := range e.under {
		if i < len(sent.under) && sent.under[i].match == b.match {
			if sent.under[i].arm != b.arm {
				return false, false
			}
			continue
		}
		early = early || b.leaves
	}
	return true, early
}

// after returns the indexes of the events after a send in evaluation order, where each enclosing loop starts again.
func (s *schedule) after(i int) []int {
	var out []int
	from := i + 1
	for _, id := range slices.Backward(s.events[i].loops) {
		for j := from; j < s.ends[id]; j++ {
			out = append(out, j)
		}
		for j := s.starts[id]; j <= i; j++ {
			out = append(out, j)
		}
		from = max(from, s.ends[id])
	}
	for j := from; j < len(s.events); j++ {
		out = append(out, j)
	}
	return out
}

// flights returns the schedule of each send of a routine by its place.
func (s *schedule) flights(add func(at syntax.Origin, f flight)) {
	concurrent := make([]bool, len(s.events))
	waits := make([]int, len(s.events))
	for i, e := range s.events {
		waits[i] = -1
		if e.kind != sendEvent || e.now {
			continue
		}
		var between []int
		for _, j := range s.after(i) {
			o := s.events[j]
			possible, early := follows(e, o)
			if !possible {
				continue
			}
			if o.kind == joinEvent && !early || o.kind == waitEvent && e.held != nil && s.root(o.held) == s.root(e.held) {
				waits[i] = o.at.Start
				break
			}
			if o.kind == sendEvent || o.kind == workEvent {
				between = append(between, j)
			}
		}
		concurrent[i] = concurrent[i] || len(between) > 0
		for _, j := range between {
			concurrent[j] = concurrent[j] || s.events[j].kind == sendEvent
		}
	}
	for i, e := range s.events {
		if e.kind == sendEvent {
			add(e.at, flight{concurrent: concurrent[i], wait: waits[i]})
		}
	}
}
