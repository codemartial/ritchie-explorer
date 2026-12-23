// Command rcatlas shows the design and topology of a Ritchie program in a page that
// descends from the whole system to one method body.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"

	"ritchie.dev/explorer/internal/atlas"
	"ritchie.dev/internal/diagnostics"
	"ritchie.dev/internal/driver"
)

const (
	command = "rcatlas"

	helpOption   = "--help"
	jsonOption   = "--json"
	htmlOption   = "--html="
	listenOption = "--listen="
	noOpenOption = "--no-open"
)

const usage = `usage: rcatlas [options] [input]

Input:
  (none)                     the project of the nearest enclosing directory that holds exactly one *.ritchie.toml file
  <project>.ritchie.toml     that project
  <source.ri>...             an ad-hoc source set of one anonymous module

Options:
  --listen=HOST:PORT         serve the page on HOST:PORT, 127.0.0.1:7826 by default, or a free port when that port is in use
  --no-open                  do not open the page in the browser
  --html=FILE                write one self-contained page to FILE and exit
  --json                     write the model of the program to standard output and exit
  -h, --help                 print this usage text and exit
`

// request is a parsed command line.
type request struct {
	inputs []string
	listen string
	html   string
	json   bool
	open   bool
	help   bool
}

func main() { os.Exit(run(os.Args[1:], driver.OSHost(command, os.Stdout, os.Stderr))) }

// parse reads the options and the inputs of a command line in any order.
func parse(args []string) (request, error) {
	r := request{open: true}
	for _, a := range args {
		switch {
		case a == helpOption || a == "-h":
			r.help = true
		case a == jsonOption:
			r.json = true
		case a == noOpenOption:
			r.open = false
		case strings.HasPrefix(a, htmlOption) && a != htmlOption:
			r.html = strings.TrimPrefix(a, htmlOption)
		case strings.HasPrefix(a, listenOption) && a != listenOption:
			r.listen = strings.TrimPrefix(a, listenOption)
		case strings.HasPrefix(a, "-"):
			return r, fmt.Errorf("unknown option %q", a)
		default:
			r.inputs = append(r.inputs, a)
		}
	}
	if r.json && r.html != "" {
		return r, fmt.Errorf("the options %s and %sFILE cannot be combined", jsonOption, htmlOption)
	}
	return r, nil
}

// run executes one command line and returns the exit status.
func run(args []string, h driver.Host) int {
	r, err := parse(args)
	switch {
	case err != nil:
		return failure(h, err)
	case r.help:
		io.WriteString(h.Stdout, usage)
		return driver.ExitOK
	case !r.json && r.html == "":
		if err := serve(r, h); err != nil {
			return failure(h, err)
		}
		return driver.ExitOK
	}
	m, diags, err := inspect(r.inputs, h)
	if err != nil {
		return failure(h, err)
	}
	if len(diags) > 0 {
		diagnostics.WriteHuman(h.Stderr, diags)
		return driver.ExitRejected
	}
	if r.json {
		out := json.NewEncoder(h.Stdout)
		out.SetEscapeHTML(false)
		out.SetIndent("", "  ")
		err = out.Encode(m)
	} else {
		var page []byte
		if page, err = assemble(web, m); err == nil {
			err = os.WriteFile(r.html, page, 0o644)
		}
	}
	if err != nil {
		return failure(h, err)
	}
	return driver.ExitOK
}

// failure reports an error that is no rejection of the program.
func failure(h driver.Host, err error) int {
	fmt.Fprintf(h.Stderr, "%s: %v\n", h.Name, err)
	return driver.ExitFailure
}

// inspect derives the model of the selected program or returns the diagnostics that reject it.
func inspect(inputs []string, h driver.Host) (*atlas.Model, []diagnostics.Record, error) {
	p, diags, err := driver.Load(inputs, h)
	if err != nil || len(diags) > 0 {
		return nil, diags, err
	}
	m := atlas.Build(p.Name, p.Source, p.Kernel)
	shortenPaths(m.Files)
	return m, nil, nil
}

// shortenPaths states each path relative to the deepest directory that holds every file,
// so that an exported page does not contain the directories of its author.
func shortenPaths(files []atlas.File) {
	if len(files) == 0 {
		return
	}
	paths := make([]string, len(files))
	for i, f := range files {
		paths[i] = filepath.ToSlash(filepath.Clean(f.Path))
	}
	dir := path.Dir(paths[0])
	for _, p := range paths {
		for dir != "." && dir != "/" && !strings.HasPrefix(p, dir+"/") {
			dir = path.Dir(dir)
		}
	}
	if dir == "." {
		dir = ""
	}
	for i, p := range paths {
		files[i].Path = strings.TrimPrefix(strings.TrimPrefix(p, dir), "/")
	}
}
