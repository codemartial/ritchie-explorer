// This file renders the help text of the pages.
package main

import (
	"bytes"
	"sync"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/parser"

	explorer "ritchie.dev/explorer"
)

const helpMarker = "<!-- atlas:help -->"

// help returns the help text as a part of every page. help.js shows it in a dialog.
var help = sync.OnceValues(func() (part, error) {
	var out bytes.Buffer
	out.WriteString(`<template id="help-text">`)
	md := goldmark.New(goldmark.WithExtensions(extension.GFM), goldmark.WithParserOptions(parser.WithAutoHeadingID()))
	err := md.Convert(explorer.Help, &out)
	out.WriteString("</template>")
	return part{helpMarker, out.String()}, err
})
