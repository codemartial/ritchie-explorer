// Command rcmodel writes the part of the model of one Ritchie program that the map of the
// modules reads. It links neither the web server nor the pages of rcatlas.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"ritchie.dev/explorer/internal/atlas"
	"ritchie.dev/explorer/internal/version"
	"ritchie.dev/internal/diagnostics"
	"ritchie.dev/internal/driver"
)

const (
	command = "rcmodel"

	standardInput = "-"

	// inputFile is the name of standard input in diagnostics.
	inputFile = "stdin.ri"
)

const usage = `usage: rcmodel [input]

Writes the model of one Ritchie program to standard output as compact JSON, for
Atlas.embed. The model holds only what the map of the modules reads.

Input:
  (none), -                  the source text on standard input
  <source.ri>                that source file
  <project>.ritchie.toml     that project

Options:
  --version                  print the versions of the command and of its compiler and exit
  -h, --help                 print this usage text and exit

The exit status is 0 for a model, 1 for a program that the compiler rejects, and
2 for any other failure. Diagnostics and errors go to standard error, and
standard output is then empty.
`

func main() {
	h := driver.OSHost(command, os.Stdout, os.Stderr)
	h.Stdin = os.Stdin
	os.Exit(run(os.Args[1:], h))
}

// run executes one command line and returns the exit status.
func run(args []string, h driver.Host) int {
	input := standardInput
	switch {
	case len(args) > 1:
		return failure(h, fmt.Errorf("the command accepts one input, not %d", len(args)))
	case len(args) == 1 && (args[0] == "-h" || args[0] == "--help"):
		io.WriteString(h.Stdout, usage)
		return driver.ExitOK
	case len(args) == 1 && args[0] == version.Option:
		io.WriteString(h.Stdout, version.Line(command))
		return driver.ExitOK
	case len(args) == 1 && args[0] != standardInput && strings.HasPrefix(args[0], "-"):
		return failure(h, fmt.Errorf("unknown option %q", args[0]))
	case len(args) == 1:
		input = args[0]
	}
	if input == standardInput {
		dir, err := stored(h.Stdin)
		if err != nil {
			return failure(h, err)
		}
		defer os.RemoveAll(dir)
		h.Dir = dir
		input = inputFile
	}
	p, diags, err := driver.Load([]string{input}, h)
	if err != nil {
		return failure(h, err)
	}
	if len(diags) > 0 {
		diagnostics.WriteHuman(h.Stderr, diags)
		return driver.ExitRejected
	}
	if err := json.NewEncoder(h.Stdout).Encode(atlas.Build(p.Name, p.Source, p.Kernel).Outline()); err != nil {
		return failure(h, err)
	}
	return driver.ExitOK
}

// stored writes a source text to a file in a new directory and returns the directory, because
// driver.Load reads its input from files.
func stored(text io.Reader) (string, error) {
	data, err := io.ReadAll(text)
	if err != nil {
		return "", err
	}
	dir, err := os.MkdirTemp("", command+"-")
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(dir, inputFile), data, 0o600); err != nil {
		os.RemoveAll(dir)
		return "", err
	}
	return dir, nil
}

// failure reports an error that is no rejection of the program.
func failure(h driver.Host, err error) int {
	fmt.Fprintf(h.Stderr, "%s: %v\n", h.Name, err)
	return driver.ExitFailure
}
