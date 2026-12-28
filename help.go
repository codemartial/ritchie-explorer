// Package explorer holds the help text of the website.
package explorer

import _ "embed"

// Help is the help text in Markdown.
//
//go:embed HELP.md
var Help []byte
