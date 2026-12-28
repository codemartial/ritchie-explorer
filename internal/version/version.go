// Package version states what a command was built from.
package version

import "fmt"

// Option is the option that prints the version of a command.
const Option = "--version"

// The Makefile and release/release.sh set these variables with the linker.
var (
	Explorer = "development"
	Compiler = "unknown"
)

// Line returns the version of a command and of the compiler that it contains.
func Line(command string) string {
	return fmt.Sprintf("%s %s (Ritchie compiler %s)\n", command, Explorer, Compiler)
}
