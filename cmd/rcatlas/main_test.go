// This file tests the assembly of the page, the requests that the server accepts, and
// the exit status of the command.
package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"ritchie.dev/explorer/internal/atlas"
	"ritchie.dev/internal/driver"
)

const accepted = "main() { print(\"</script><!--\") }\n"

// project writes a source file and returns a host in its directory with the buffers of the output streams.
func project(t *testing.T, text string) (h driver.Host, stdout, stderr *bytes.Buffer) {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "main.ri"), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	stdout, stderr = &bytes.Buffer{}, &bytes.Buffer{}
	return driver.Host{Name: command, Stdout: stdout, Stderr: stderr, Dir: dir}, stdout, stderr
}

func TestPageHoldsEveryPart(t *testing.T) {
	files := fstest.MapFS{
		"web/index.html":    {Data: []byte("<head><!-- atlas:styles --></head><!-- atlas:model --><!-- atlas:scripts -->")},
		"web/theme.css":     {Data: []byte("@font-face { src: url('fonts/a.woff2') }")},
		"web/fonts/a.woff2": {Data: []byte("abc")},
		"web/app.js":        {Data: []byte("last()")},
		"web/index.js":      {Data: []byte("first()")},
	}
	page, err := assemble(files, map[string]string{"text": "</script><!-- atlas:scripts -->"})
	if err != nil {
		t.Fatal(err)
	}
	const want = "<head><style>\n@font-face { src: url(data:font/woff2;base64,YWJj) }\n</style></head>" +
		`<script type="application/json" id="atlas-model">{"text":"\u003c/script\u003e\u003c!-- atlas:scripts --\u003e"}</script>` +
		"<script>\nfirst()\n</script>\n<script>\nlast()\n</script>\n"
	if string(page) != want {
		t.Errorf("got:\n%s\nwant:\n%s", page, want)
	}
}

func TestServerAnswersLocalRequests(t *testing.T) {
	tests := []struct {
		name, text, method, host, path string
		status                         int
		holds                          string
	}{
		{"accepted program", accepted, "GET", "127.0.0.1:7826", "/", 200, `"entry":"main::main"`},
		{"rejected program", "main() { x }\n", "GET", "localhost:7826", "/", 200, `"diagnostics":[{"path":"main.ri","line":1,"column":10,`},
		{"loopback of version 6", accepted, "GET", "[::1]:7826", "/", 200, `"entry":"main::main"`},
		{"foreign host", accepted, "GET", "example.com", "/", 403, ""},
		{"other path", accepted, "GET", "localhost", "/main.ri", 404, ""},
		{"other method", accepted, "POST", "localhost", "/", 405, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			h, _, _ := project(t, tt.text)
			req := httptest.NewRequest(tt.method, tt.path, nil)
			req.Host = tt.host
			w := httptest.NewRecorder()
			site{inputs: []string{"main.ri"}, host: h, loopback: true}.ServeHTTP(w, req)
			if w.Code != tt.status {
				t.Fatalf("status %d, want %d: %s", w.Code, tt.status, w.Body)
			}
			if !strings.Contains(w.Body.String(), tt.holds) {
				t.Errorf("the page does not hold %s", tt.holds)
			}
			if tt.status == http.StatusOK && !strings.HasPrefix(w.Header().Get("Content-Security-Policy"), "default-src 'none';") {
				t.Errorf("content policy %q", w.Header().Get("Content-Security-Policy"))
			}
		})
	}
}

func TestExitStatusStatesTheOutcome(t *testing.T) {
	tests := []struct {
		name, text string
		args       []string
		status     int
		stdout     string
		stderr     string
	}{
		{"model", accepted, []string{"--json", "main.ri"}, 0, `"entry": "main::main"`, ""},
		{"page", accepted, []string{"--html=" + os.DevNull, "main.ri"}, 0, "", ""},
		{"help", accepted, []string{"--help"}, 0, "usage: rcatlas", ""},
		{"rejected program", "main() { x }\n", []string{"--json", "main.ri"}, 1, "", "main.ri:1:10: error:"},
		{"unknown option", accepted, []string{"--port=1"}, 2, "", `unknown option "--port=1"`},
		{"two outputs", accepted, []string{"--json", "--html=a.html"}, 2, "", "cannot be combined"},
		{"address in error", accepted, []string{"--no-open", "--listen=nowhere", "main.ri"}, 2, "", "nowhere"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			h, stdout, stderr := project(t, tt.text)
			if status := run(tt.args, h); status != tt.status {
				t.Errorf("status %d, want %d", status, tt.status)
			}
			if !strings.Contains(stdout.String(), tt.stdout) || !strings.Contains(stderr.String(), tt.stderr) {
				t.Errorf("standard output %q and standard error %q", stdout, stderr)
			}
		})
	}
}

func TestPathsOmitTheDirectoriesOfTheAuthor(t *testing.T) {
	for _, c := range []struct{ given, want []string }{
		{[]string{"/home/ada/work/hello.ri"}, []string{"hello.ri"}},
		{[]string{"/home/ada/work/src/a/a.ri", "/home/ada/work/src/b/b.ri"}, []string{"a/a.ri", "b/b.ri"}},
		{[]string{"../work/src/a/a.ri", "../work/src/ab/b.ri"}, []string{"a/a.ri", "ab/b.ri"}},
		{[]string{"hello.ri"}, []string{"hello.ri"}},
		{[]string{"/a.ri", "/b/b.ri"}, []string{"a.ri", "b/b.ri"}},
	} {
		files := make([]atlas.File, len(c.given))
		for i, p := range c.given {
			files[i].Path = p
		}
		shortenPaths(files)
		for i, f := range files {
			if f.Path != c.want[i] {
				t.Errorf("shortenPaths(%q)[%d] = %q, want %q", c.given, i, f.Path, c.want[i])
			}
		}
	}
}
