// This file tests the relations, the routes, the declarations, and the profiles that
// the model of a program states.
package atlas

import (
	"bytes"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"

	"ritchie.dev/internal/check"
	"ritchie.dev/internal/lower"
	"ritchie.dev/internal/testsrc"
)

// built derives the model of a program from its files.
func built(t *testing.T, files []testsrc.File) *Model {
	t.Helper()
	trees, diags := testsrc.Parse(files)
	if len(diags) > 0 {
		t.Fatal(testsrc.Describe(diags))
	}
	p, diags, err := check.Check(trees, check.Options{})
	if err != nil || len(diags) > 0 {
		t.Fatal(err, testsrc.Describe(diags))
	}
	kernel, diags, err := lower.Lower(p, false)
	if err != nil || len(diags) > 0 {
		t.Fatal(err, testsrc.Describe(diags))
	}
	return Build("shop", p, kernel)
}

// one returns the source set of one anonymous module.
func one(text string) []testsrc.File { return []testsrc.File{{Path: "main.ri", Text: text}} }

// relations describes the edges of a model, with the errors that are not failures of the runtime.
func relations(m *Model) []string {
	var out []string
	for _, e := range m.Edges {
		to := e.To
		if e.Event != "" {
			to += "!" + e.Event
		}
		parts := []string{string(e.Kind), e.From, to}
		for _, mark := range []struct {
			set  bool
			text string
		}{{e.Remote, "remote"}, {e.Loop, "loop"}, {e.Branch, "branch"}, {e.Concurrent, "concurrent"}, {e.Recurs, "recurs"}, {e.HandlesAny, "handles any"}} {
			if mark.set {
				parts = append(parts, mark.text)
			}
		}
		if e.WaitedAt > 0 {
			parts = append(parts, fmt.Sprintf("waited on line %d", 1+strings.Count(m.Files[e.Span.File].Text[:e.WaitedAt], "\n")))
		}
		if e.Delay != "" {
			parts = append(parts, "after "+e.Delay)
		}
		if own := slices.DeleteFunc(slices.Clone(e.Raises), func(id string) bool { return runtimeTier[id] }); len(own) > 0 {
			parts = append(parts, "raises "+strings.Join(own, " "))
		}
		if len(e.Handles) > 0 {
			parts = append(parts, "handles "+strings.Join(e.Handles, " "))
		}
		out = append(out, strings.Join(parts, ", "))
	}
	return out
}

// served describes the routes of a model.
func served(m *Model) []string {
	var out []string
	for _, r := range m.Routes {
		out = append(out, strings.TrimSpace(fmt.Sprintf("%s %s external=%t explicit=%t %s", r.Path, r.Routine, r.External, r.Explicit, r.Budget)))
	}
	return out
}

// outline describes the steps of the last routine of a model with the edges that each one has.
func outline(m *Model) []string {
	var out []string
	var walk func(steps []Step, indent string)
	walk = func(steps []Step, indent string) {
		for _, s := range steps {
			line := indent + s.Kind + ": " + s.Label
			for _, id := range s.Edges {
				line += " -> " + m.Edges[id].To
			}
			out = append(out, line)
			for _, a := range s.Arms {
				out = append(out, indent+"| "+a.Label)
				walk(a.Steps, indent+"  ")
			}
		}
	}
	walk(m.Routines[len(m.Routines)-1].Steps, "")
	return out
}

// crossings describes the uses that cross a module and the dependencies of each module.
func crossings(m *Model) []string {
	var out []string
	for _, r := range m.References {
		if !strings.HasPrefix(r.To, r.Module+"::") {
			out = append(out, r.From+" "+r.Role+" "+r.To)
		}
	}
	for _, d := range m.Modules {
		out = append(out, d.ID+" depends on "+strings.Join(d.DependsOn, " "))
	}
	return out
}

// reaches describes the declarations of a model with their reach.
func reaches(m *Model) []string {
	var out []string
	for _, d := range m.Declarations {
		out = append(out, string(d.Reach)+" "+d.Kind+" "+d.ID)
	}
	return out
}

// placed describes the containers of the planned cluster profile.
func placed(m *Model) []string {
	var out []string
	for _, c := range m.Profiles[2].Containers {
		out = append(out, fmt.Sprintf("%s %s %v uses %v", c.Kind, c.ID, c.Units, c.Uses))
	}
	return out
}

const reads = `Down!

@Feed {}
@Feed.get(Int n) -> Int | Down! {
    if n == 0 { return Down! }
    return n
}

main() {
    Int a = @Feed.get(1)
    Int b = @Feed.get(2)
    print("started")
    print(a + b)
    Int c = @Feed.get(3) handle {
        Down! => 0
    }
    print(c)
}
`

const stored = `$Item { unique String label, Int count }
$Item.add(Int n) { self.count += n }

%Low { String label, Int count }
%low(Int most) -> %Low {
    from $Item i
    where i.count < most
    select { i.label, i.count }
}

@Stock {}
@Stock.add(String label, Int n) {
    $Item i = $Item[label: label] else create $Item { count: 0 }
    i->add(n)
}

main() {
    for row in %low(3) {
        @Stock.add(row.label, 1)
    }
    if has($Item, label: "x") { print("found") }
}
`

const events = `Orders~> {
    Placed { Int #number }
    Expired { Int #number }
}

$Order { unique Int number, Bool paid }
$Order.place() {
    Orders~>Placed { number: self.number }
    Orders~>Expired { number: self.number } after 5s
}
$Order.pay() {
    self.paid = true
    Orders~>Expired.cancel(self.number)
}

@Desk {}
@Desk.expire(Expired e) <~ Orders {
    $Order[number: e.number].pay() handle any => return
}
@Desk.watch(c) <~ $Order~> { print(c.version) }
@Desk.behind() -> Int { return Orders~>.lag(@Desk.expire) }

main() { print(@Desk.behind()) }
`

const gated = `@Shop {}
@Shop.buy() { print("buy") }
@Shop.audit() { print("audit") }

main() {
    r::@Gateway.external(method: @Shop.buy, budget: 1500ms)
}
`

const steps = `Down!

@Feed {}
@Feed.get(Int n) -> Int | Down! {
    if n == 0 { return Down! }
    return n
}

double(Int n) -> Int { return n * 2 }

main() {
    for n in [1, 2] {
        Int v = @Feed.get(n) handle {
            Down! => { break }
        }
        if v > 1 { print(double(v)) } else { continue }
    }
    match @Feed.get(4) {
        case 4 => print("four")
        any => return
    }
}
`

var modules = []testsrc.File{
	{Module: "bank", Path: "bank.ri", Text: `Int LIMIT = 9

Short!

Tier { LOW, HIGH }
Tier.rank() -> Int { return self == Tier.LOW ? 0 : 1 }

Note { String text }

Moves~> { Moved { $Account# account, Int amount } }

$Account { unique String owner, Int balance }
$Account.move(Int amount) {
    self.balance += amount
    Moves~>Moved { account: self.id, amount: amount }
}

%Line { from $Account a select { id: a.id, balance: a.balance } }
%rich() -> %Account { from $Account a where a.balance > LIMIT }

@Bank {}
@Bank._check(Int amount) -> none | Short! {
    if amount > LIMIT { return Short! }
}
@Bank.move(String owner, Int amount) -> Tier | Short! {
    @Bank._check(amount)
    $Account a = $Account[owner: owner] else create $Account { balance: 0 }
    a.move(amount)
    return Tier.LOW
}
`},
	{Module: "app", Path: "app.ri", Text: `@Watch {}
@Watch.moved(Moved e) <~ bank::Moves {
    print(e.amount)
}

%all() -> bank::%Line { from bank::%Line l }

main() {
    bank::Tier t = bank::@Bank.move("ada", 3) handle {
        bank::Short! => return
    }
    print(t.rank())
}
`},
}

func TestModelStatesTheProgram(t *testing.T) {
	tests := []struct {
		name  string
		files []testsrc.File
		view  func(*Model) []string
		want  []string
	}{
		{"overlapping calls", one(reads), relations, []string{
			"call, main::main, main::@Feed.get, remote, concurrent, waited on line 12, raises main::Down!",
			"call, main::main, main::@Feed.get, remote, concurrent, waited on line 12, raises main::Down!",
			"call, main::main, main::@Feed.get, remote, raises main::Down!, handles main::Down!",
		}},
		{"entities and queries", one(stored), relations, []string{
			"read, main::%low, main::$Item",
			"lookup, main::@Stock.add, main::$Item, remote, raises Duplicate!",
			"create, main::@Stock.add, main::$Item, branch",
			"message, main::@Stock.add, main::$Item.add, remote",
			"query, main::main, main::%low, remote",
			"call, main::main, main::@Stock.add, remote, loop, raises Duplicate!",
			"lookup, main::main, main::$Item, remote",
		}},
		{"streams", one(events), relations, []string{
			"publish, main::$Order.place, main::Orders~>!Placed",
			"publish, main::$Order.place, main::Orders~>!Expired, after 5s",
			"cancel, main::$Order.pay, main::Orders~>!Expired",
			"consume, main::Orders~>, main::@Desk.expire!Expired, remote",
			"lookup, main::@Desk.expire, main::$Order, remote, handles any, raises NotFound!",
			"call, main::@Desk.expire, main::$Order.pay, remote, handles any, raises Duplicate! Frozen! NotFound!",
			"consume, main::$Order~>, main::@Desk.watch, remote",
			"lag, main::@Desk.behind, main::Orders~>, remote",
			"call, main::main, main::@Desk.behind, remote",
		}},
		{"registered routes", one(gated), served, []string{
			"/shop/Shop/buy main::@Shop.buy external=true explicit=true 1500ms",
		}},
		{"routes without registration", one(stored), served, []string{
			"/shop/Stock/add main::@Stock.add external=false explicit=false",
		}},
		{"steps", one(steps), outline, []string{
			"loop: for n in [1, 2]",
			"| body",
			"  handle: Int v = @Feed.get(n) handle",
			"  | try",
			"    call: Int v = @Feed.get(n) -> main::@Feed.get",
			"  | Down!",
			"    break: break",
			"  if: if v > 1",
			"  | v > 1",
			"    call: print(double(v)) -> main::double",
			"  | else",
			"    continue: continue",
			"match: match @Feed.get(4) -> main::@Feed.get",
			"| 4",
			`  call: print("four")`,
			"| any",
			"  return: return",
		}},
		{"uses across modules", modules, crossings, []string{
			"app::@Watch.moved stream bank::Moves~>",
			"app::@Watch.moved stream bank::Moves~>.Moved",
			"app::%all view bank::%Line",
			"app::%all view bank::%Line",
			"app::main type bank::Tier",
			"app::main call bank::@Bank.move",
			"app::main handle bank::Short!",
			"app::main call bank::Tier.rank",
			"bank depends on ",
			"app depends on bank",
		}},
		{"reach of declarations", modules, reaches, []string{
			"module constant bank::LIMIT",
			"any error bank::Short!",
			"any enum bank::Tier",
			"any method bank::Tier.rank",
			"module struct bank::Note",
			"any stream consumption bank::Moves~>",
			"module stream publication bank::Moves~>.publish",
			"any event bank::Moves~>.Moved",
			"module entity bank::$Account",
			"methods fields bank::$Account.*",
			"any identity bank::$Account#",
			"module implicit view bank::%Account",
			"module entity method bank::$Account.move",
			"any view bank::%Line",
			"module query bank::%rich",
			"any service bank::@Bank",
			"module service method bank::@Bank._check",
			"any service method bank::@Bank.move",
			"any service app::@Watch",
			"runtime consumer app::@Watch.moved",
			"module query app::%all",
			"module function app::main",
		}},
		{"containers of a cluster", one(events), placed, []string{
			"gateway cluster/gateway [] uses []",
			"run cluster/main::main [main::main] uses []",
			"process cluster/main::$Order [main::$Order main::$Order~>] uses [cluster/store cluster/log]",
			"process cluster/main::@Desk [main::@Desk] uses [cluster/log]",
			"store cluster/store [] uses []",
			"log cluster/log [main::Orders~>] uses []",
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := tt.view(built(t, tt.files)); !slices.Equal(got, tt.want) {
				t.Errorf("got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(tt.want, "\n"))
			}
		})
	}
}

func TestModelIsDeterministic(t *testing.T) {
	for _, files := range [][]testsrc.File{one(reads), one(stored), one(events), modules} {
		var texts [2][]byte
		for i := range texts {
			var err error
			if texts[i], err = json.Marshal(built(t, files)); err != nil {
				t.Fatal(err)
			}
		}
		if !bytes.Equal(texts[0], texts[1]) {
			t.Errorf("two models of one program differ:\n%s\n%s", texts[0], texts[1])
		}
		if bytes.Contains(texts[0], []byte(":null")) {
			t.Errorf("the model has a list without a value: %s", texts[0])
		}
	}
}

func TestProfileHoldsEachUnitOnce(t *testing.T) {
	for _, files := range [][]testsrc.File{one(reads), one(stored), one(events), modules} {
		m := built(t, files)
		var units []string
		for _, u := range m.Units {
			if u.Kind != FunctionsUnit {
				units = append(units, u.ID)
			}
		}
		slices.Sort(units)
		for _, p := range m.Profiles {
			var held []string
			for _, c := range p.Containers {
				held = append(held, c.Units...)
			}
			slices.Sort(held)
			if !slices.Equal(held, units) {
				t.Errorf("the profile %s holds %v, and the program has the units %v", p.ID, held, units)
			}
		}
	}
}

func TestReferenceExplainsDependency(t *testing.T) {
	m := built(t, modules)
	module := map[string]string{}
	for _, d := range m.Declarations {
		module[d.ID] = d.Module
	}
	used := map[string][]string{}
	for _, r := range m.References {
		to := module[r.To]
		if to == "" {
			t.Errorf("the reference to %s has no declaration", r.To)
		}
		if to != r.Module && !slices.Contains(used[r.Module], to) {
			used[r.Module] = append(used[r.Module], to)
		}
	}
	for _, d := range m.Modules {
		slices.Sort(used[d.ID])
		if !slices.Equal(used[d.ID], d.DependsOn) {
			t.Errorf("the module %s uses %v and depends on %v", d.ID, used[d.ID], d.DependsOn)
		}
	}
}
