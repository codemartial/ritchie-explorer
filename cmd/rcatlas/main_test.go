// This file tests the assembly of the page, the requests that the server accepts, and
// the exit status of the command.
package main

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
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
		"index.html":    {Data: []byte("<head><!-- atlas:styles --></head><!-- atlas:mark --><!-- atlas:home --><!-- atlas:help --><!-- atlas:model --><!-- atlas:scripts -->")},
		"mark.svg":      {Data: []byte("<svg></svg>\n")},
		"fonts/a.woff2": {Data: []byte("abc")},
	}
	for _, name := range append(slices.Clone(styles), scripts...) {
		files[name] = &fstest.MapFile{Data: []byte("/* " + name + " */")}
	}
	files["theme.css"].Data = []byte("@font-face { src: url('fonts/a.woff2') }")
	page, err := assemble(files, map[string]string{"text": "</script><!-- atlas:scripts -->"})
	if err != nil {
		t.Fatal(err)
	}
	last := -1
	for _, part := range []string{
		"<head><style>\n@font-face { src: url(data:font/woff2;base64,YWJj) }\n/* app.css */\n/* lenses.css */\n/* modules.css */\n</style></head>",
		`<a class="mark" href="#/context" aria-label="Whole program"><svg></svg></a>`,
		`<template id="help-text"><h1 id="ritchie-explorer">Ritchie Explorer</h1>`,
		`<script type="application/json" id="atlas-model">{"text":"\u003c/script\u003e\u003c!-- atlas:scripts --\u003e"}</script>`,
		"<script>\n/* theme.js */\n</script>\n",
		"<script>\n/* app.js */\n</script>\n",
	} {
		at := strings.Index(string(page), part)
		if at <= last {
			t.Errorf("%s is absent or out of order in:\n%s", part, page)
		}
		last = at
	}
}

// tree writes files into a new directory and returns a host in it.
func tree(t *testing.T, files map[string]string) driver.Host {
	t.Helper()
	dir := t.TempDir()
	for name, text := range files {
		at := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(at), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(at, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return driver.Host{Name: command, Stdout: io.Discard, Stderr: io.Discard, Dir: dir}
}

func TestLibraryHoldsProjectsAndLooseSources(t *testing.T) {
	h := tree(t, map[string]string{
		"shop/shop.ritchie.toml":    "",
		"shop/src/main.ri":          "",
		"tour/01 values.ri":         "",
		"tour/02.ri":                "",
		"tour/README.md":            "",
		".cache/old.ri":             "",
		"deep/a/other.ritchie.toml": "",
		"02.ri":                     "",
	})
	tests := []struct {
		name   string
		inputs []string
		want   []string
	}{
		{"current directory", nil, []string{"/programs/02", "/programs/deep/a/other", "/programs/shop", "/programs/tour/01%20values", "/programs/tour/02"}},
		{"source set", []string{"tour/02.ri", "02.ri"}, []string{"/programs/02"}},
		{"project", []string{"shop/shop.ritchie.toml"}, []string{"/programs/shop"}},
		{"equal addresses", []string{"tour", "02.ri"}, []string{"/programs/01%20values", "/programs/02", "/programs/02-2"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			found, err := library(tt.inputs, h.Dir)
			if err != nil {
				t.Fatal(err)
			}
			var got []string
			for _, p := range found {
				got = append(got, p.Href())
			}
			if !slices.Equal(got, tt.want) {
				t.Errorf("got %q, want %q", got, tt.want)
			}
		})
	}
	for _, in := range []string{"absent", "tour/README.md"} {
		if _, err := library([]string{in}, h.Dir); err == nil {
			t.Errorf("the input %s is accepted", in)
		}
	}
}

func TestWebsiteAnswersRequests(t *testing.T) {
	h := tree(t, map[string]string{"good.ri": accepted, "tour/bad.ri": "main() { x }\n", "secret.txt": "secret"})
	tests := []struct {
		name, method, path string
		status             int
		holds              string
	}{
		{"home", "GET", "/", 200, `<a href="/programs/tour/bad"><span class="title">bad</span>`},
		{"help on the home page", "GET", "/", 200, `<template id="help-text"><h1`},
		{"help of a program", "GET", "/programs/good", 200, `<template id="help-text"><h1`},
		{"help of a rejected program", "GET", "/programs/tour/bad", 200, `<template id="help-text"><h1`},
		{"accepted program", "GET", "/programs/good", 200, `"entry":"main::main"`},
		{"way back", "GET", "/programs/good", 200, `<a class="home" href="/">Programs</a>`},
		{"rejected program", "GET", "/programs/tour/bad", 200, `"diagnostics":[{"path":"bad.ri","line":1,"column":10,`},
		{"head", "HEAD", "/programs/good", 200, ""},
		{"script", "GET", "/assets/app.js", 200, "Atlas"},
		{"font", "GET", "/assets/fonts/IosevkaTerm-Latin.woff2", 200, "wOF2"},
		{"page as asset", "GET", "/assets/index.html", 404, ""},
		{"directory as asset", "GET", "/assets/fonts", 404, ""},
		{"absent program", "GET", "/programs/secret.txt", 404, ""},
		{"parent directory", "GET", "/programs/..%2f..%2fetc%2fpasswd", 404, ""},
		{"other path", "GET", "/good.ri", 404, ""},
		{"other method", "POST", "/", 405, ""},
	}
	s, err := newSite(nil, h, true)
	if err != nil {
		t.Fatal(err)
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(tt.method, tt.path, nil)
			req.Host = "localhost:7826"
			w := httptest.NewRecorder()
			s.handler().ServeHTTP(w, req)
			if w.Code != tt.status {
				t.Fatalf("status %d, want %d: %s", w.Code, tt.status, w.Body)
			}
			if !strings.Contains(w.Body.String(), tt.holds) {
				t.Errorf("the response does not hold %s", tt.holds)
			}
			if policy := w.Header().Get("Content-Security-Policy"); !strings.HasPrefix(policy, "default-src 'none';") {
				t.Errorf("content policy %q", policy)
			}
			if strings.Contains(w.Body.String(), h.Dir) {
				t.Errorf("the response holds the directory %s", h.Dir)
			}
		})
	}
}

func TestSingleProgramIsTheHomePage(t *testing.T) {
	s, err := newSite([]string{"good.ri"}, tree(t, map[string]string{"good.ri": accepted}), true)
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/", nil)
	req.Host = "localhost"
	s.handler().ServeHTTP(w, req)
	if at := w.Header().Get("Location"); w.Code != http.StatusFound || at != "/programs/good" {
		t.Errorf("status %d with location %q", w.Code, at)
	}
}

func TestBrowserKeepsCurrentAssets(t *testing.T) {
	s, err := newSite(nil, tree(t, nil), true)
	if err != nil {
		t.Fatal(err)
	}
	get := func(tag string) *httptest.ResponseRecorder {
		w, req := httptest.NewRecorder(), httptest.NewRequest("GET", "/assets/theme.css", nil)
		req.Host = "localhost"
		req.Header.Set("If-None-Match", tag)
		s.handler().ServeHTTP(w, req)
		return w
	}
	first := get("")
	if again := get(first.Header().Get("ETag")); first.Code != http.StatusOK || again.Code != http.StatusNotModified {
		t.Errorf("status %d and then %d", first.Code, again.Code)
	}
}

func TestTextIsCompressed(t *testing.T) {
	s, err := newSite(nil, tree(t, map[string]string{"good.ri": accepted, "other.ri": accepted}), true)
	if err != nil {
		t.Fatal(err)
	}
	get := func(path, coding string) *httptest.ResponseRecorder {
		w, req := httptest.NewRecorder(), httptest.NewRequest("GET", path, nil)
		req.Host = "localhost"
		req.Header.Set("Accept-Encoding", coding)
		req.Header.Set("Range", "bytes=0-9")
		s.handler().ServeHTTP(w, req)
		return w
	}
	for _, path := range []string{"/", "/programs/good", "/assets/app.js"} {
		sent := get(path, "br;q=1.0, gzip;q=0.8")
		if coding := sent.Header().Get("Content-Encoding"); coding != "gzip" || sent.Code != http.StatusOK {
			t.Fatalf("%s: status %d with the encoding %q", path, sent.Code, coding)
		}
		r, err := gzip.NewReader(sent.Body)
		if err != nil {
			t.Fatal(err)
		}
		text, err := io.ReadAll(r)
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		req := httptest.NewRequest("GET", path, nil)
		req.Host = "localhost"
		plain := httptest.NewRecorder()
		s.handler().ServeHTTP(plain, req)
		if plain.Header().Get("Content-Encoding") != "" || !bytes.Equal(text, plain.Body.Bytes()) {
			t.Errorf("%s: the compressed text differs from the plain text", path)
		}
	}
	for _, tt := range []struct{ path, coding string }{
		{"/programs/good", ""},
		{"/programs/good", "gzip;q=0"},
		{"/programs/good", "br"},
		{"/assets/fonts/IosevkaTerm-Latin.woff2", "gzip"},
		{"/programs/absent", "gzip"},
	} {
		if coding := get(tt.path, tt.coding).Header().Get("Content-Encoding"); coding != "" {
			t.Errorf("%s with %q: the encoding is %q", tt.path, tt.coding, coding)
		}
	}
}

func TestWebsiteAdmitsItsOwnHosts(t *testing.T) {
	own, err := os.Hostname()
	if err != nil {
		t.Skip(err)
	}
	for _, c := range []struct {
		host             string
		loopback, listed bool
	}{
		{"127.0.0.1:7826", true, true},
		{"localhost", true, true},
		{"[::1]:7826", true, true},
		{"192.168.1.20:7826", false, true},
		{own + ":7826", false, true},
		{"example.com", false, false},
		{"localhost.example.com", false, false},
		{"", false, false},
	} {
		for _, loopback := range []bool{true, false} {
			want := c.listed
			if loopback {
				want = c.loopback
			}
			if got := (&site{loopback: loopback}).admits(c.host); got != want {
				t.Errorf("host %q with loopback %t: %t, want %t", c.host, loopback, got, want)
			}
		}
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
		{"version", accepted, []string{"--version"}, 0, "rcatlas development (Ritchie compiler unknown)\n", ""},
		{"rejected program", "main() { x }\n", []string{"--json", "main.ri"}, 1, "", "main.ri:1:10: error:"},
		{"unknown option", accepted, []string{"--port=1"}, 2, "", `unknown option "--port=1"`},
		{"two outputs", accepted, []string{"--json", "--html=a.html"}, 2, "", "cannot be combined"},
		{"address in error", accepted, []string{"--listen=nowhere", "main.ri"}, 2, "", "nowhere"},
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
