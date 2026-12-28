// This file tests the inputs, the output, and the exit status of the command, and the
// packages that it links.
package main

import (
	"bytes"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"ritchie.dev/explorer/internal/atlas"
	"ritchie.dev/internal/driver"
)

const accepted = "@Clock {}\n@Clock.now() -> Int { return 1 }\ntell() { print(@Clock.now()) }\nmain() { tell() }\n"

func TestExitStatusStatesTheOutcome(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "clock.ri"), []byte(accepted), 0o644); err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name, stdin string
		args        []string
		status      int
		program     string
		stderr      string
	}{
		{"standard input", accepted, nil, 0, "stdin", ""},
		{"dash", accepted, []string{"-"}, 0, "stdin", ""},
		{"file", "", []string{"clock.ri"}, 0, "clock", ""},
		{"rejected program", "main() { x }\n", nil, 1, "", "stdin.ri:1:10: error:"},
		{"absent file", "", []string{"absent.ri"}, 2, "", "absent.ri"},
		{"unknown option", accepted, []string{"--port=1"}, 2, "", `unknown option "--port=1"`},
		{"two inputs", accepted, []string{"a.ri", "b.ri"}, 2, "", "one input, not 2"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("TMPDIR", t.TempDir())
			var stdout, stderr bytes.Buffer
			h := driver.Host{Name: command, Stdin: strings.NewReader(tt.stdin), Stdout: &stdout, Stderr: &stderr, Dir: dir}
			if status := run(tt.args, h); status != tt.status {
				t.Errorf("status %d, want %d", status, tt.status)
			}
			if !strings.Contains(stderr.String(), tt.stderr) {
				t.Errorf("standard error %q", &stderr)
			}
			if left, _ := os.ReadDir(os.TempDir()); len(left) > 0 {
				t.Errorf("the command leaves %s", left[0].Name())
			}
			if tt.status != 0 {
				if stdout.Len() > 0 {
					t.Errorf("standard output %q", &stdout)
				}
				return
			}
			var m atlas.Outline
			if err := json.Unmarshal(stdout.Bytes(), &m); err != nil {
				t.Fatal(err)
			}
			if m.Program.Name != tt.program || m.Program.Entry != "main::main" || bytes.Count(stdout.Bytes(), []byte("\n")) != 1 {
				t.Errorf("standard output %q", &stdout)
			}
		})
	}
}

func TestVersionStatesTheCompiler(t *testing.T) {
	var stdout, stderr bytes.Buffer
	status := run([]string{"--version"}, driver.Host{Name: command, Stdout: &stdout, Stderr: &stderr, Dir: t.TempDir()})
	if want := "rcmodel development (Ritchie compiler unknown)\n"; status != driver.ExitOK || stdout.String() != want || stderr.Len() > 0 {
		t.Errorf("status %d, standard output %q, and standard error %q", status, &stdout, &stderr)
	}
}

func TestCommandLinksNoWebServer(t *testing.T) {
	list, err := exec.Command("go", "list", "-deps", ".").Output()
	if err != nil {
		t.Skip(err)
	}
	for _, name := range strings.Fields(string(list)) {
		if slices.Contains([]string{"net/http", "crypto/tls", "embed"}, name) {
			t.Errorf("the command links %s", name)
		}
	}
}
