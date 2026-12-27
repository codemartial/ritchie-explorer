// This file tests what the reduced model keeps.
package atlas

import (
	"encoding/json"
	"testing"
)

func TestOutlineKeepsWhatTheMapReads(t *testing.T) {
	m := built(t, one(`// A comment.
Money { Int cents }
Money.double() -> Money { return Money { self.cents * 2 } }
Plain { Int x }
@Till {}
@Till.pay(Money sum) -> Money { return sum.double() }
main() { @Till.pay(Money { 1 }) }
`))
	got, err := json.Marshal(m.Outline())
	if err != nil {
		t.Fatal(err)
	}
	want := `{"version":1,"program":{"name":"shop","entry":"main::main"},"modules":[{"id":"main","label":"main"}],` +
		`"units":[{"id":"main::()","kind":"functions","module":"main","label":"functions"},{"id":"main::@Till","kind":"service","module":"main","label":"@Till"},{"id":"main::main","kind":"entry","module":"main","label":"main"}],` +
		`"routines":[{"id":"main::Money.double","unit":"main::()","kind":"struct","label":"Money.double","published":true},` +
		`{"id":"main::@Till.pay","unit":"main::@Till","kind":"service","label":"pay","signature":"@Till.pay(Money sum) -\u003e Money","params":[{"label":"sum"}],"published":true},` +
		`{"id":"main::main","unit":"main::main","kind":"main","label":"main"}],` +
		`"edges":[{"id":0,"kind":"call","from":"main::@Till.pay","to":"main::Money.double"},{"id":1,"kind":"call","from":"main::main","to":"main::@Till.pay"}],` +
		`"routes":[{"routine":"main::@Till.pay"}],"declarations":[{"id":"main::Money","module":"main","kind":"struct","label":"Money"}]}`
	if string(got) != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}
