// This file assembles the self-contained page from the embedded web files and the model
// or the diagnostics of a program.
package main

import (
	"bytes"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"path"
	"regexp"

	"ritchie.dev/internal/diagnostics"
)

//go:embed all:web
var web embed.FS

const (
	stylesMarker  = "<!-- atlas:styles -->"
	scriptsMarker = "<!-- atlas:scripts -->"
	modelMarker   = "<!-- atlas:model -->"
)

var (
	styles  = []string{"theme.css", "app.css", "lenses.css"}
	scripts = []string{"index.js", "analysis.js", "layout.js", "highlight.js", "canvas.js", "body.js", "lenses.js", "kit.js", "weave.js", "trace.js", "loom-layout.js", "loom.js", "call.js", "app.js"}
)

var mediaTypes = map[string]string{
	".woff2": "font/woff2",
	".woff":  "font/woff",
	".ttf":   "font/ttf",
	".svg":   "image/svg+xml",
	".png":   "image/png",
	".jpg":   "image/jpeg",
	".webp":  "image/webp",
}

var asset = regexp.MustCompile(`url\(\s*['"]?((?:fonts|images)/[\w./-]+)['"]?\s*\)`)

// rejection is what the page shows in place of a model for a program that the compiler rejects.
type rejection struct {
	Diagnostics []diagnostic `json:"diagnostics"`
}

// diagnostic is one diagnostic of a rejected program.
type diagnostic struct {
	Path    string `json:"path"`
	Line    int    `json:"line"`
	Column  int    `json:"column"`
	Reason  string `json:"reason"`
	Message string `json:"message"`
}

// rejected returns the content of the page for a rejected program.
func rejected(diags []diagnostics.Record) rejection {
	out := rejection{Diagnostics: []diagnostic{}}
	for _, d := range diags {
		out.Diagnostics = append(out.Diagnostics, diagnostic{d.Path, d.Span.Start.Line, d.Span.Start.Column, d.Reason, d.Message})
	}
	return out
}

// assemble returns the page with its styles, scripts, and assets inline and with the content as JSON.
func assemble(files fs.FS, content any) ([]byte, error) {
	files, err := fs.Sub(files, "web")
	if err != nil {
		return nil, err
	}
	page, err := fs.ReadFile(files, "index.html")
	if err != nil {
		return nil, err
	}
	var style, script bytes.Buffer
	for _, name := range styles {
		css, err := fs.ReadFile(files, name)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		} else if err != nil {
			return nil, err
		}
		if css, err = inlined(files, css); err != nil {
			return nil, err
		}
		style.Write(append(css, '\n'))
	}
	for _, name := range scripts {
		js, err := fs.ReadFile(files, name)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		} else if err != nil {
			return nil, err
		}
		fmt.Fprintf(&script, "<script>\n%s\n</script>\n", js)
	}
	model, err := json.Marshal(content)
	if err != nil {
		return nil, err
	}
	for _, part := range []struct{ marker, text string }{
		{stylesMarker, "<style>\n" + style.String() + "</style>"},
		{modelMarker, `<script type="application/json" id="atlas-model">` + string(model) + "</script>"},
		{scriptsMarker, script.String()},
	} {
		before, after, found := bytes.Cut(page, []byte(part.marker))
		if !found {
			return nil, fmt.Errorf("the page has no marker %s", part.marker)
		}
		page = bytes.Join([][]byte{before, after}, []byte(part.text))
	}
	return page, nil
}

// inlined returns a style sheet with each reference to a font or an image as a data URI.
func inlined(files fs.FS, css []byte) ([]byte, error) {
	var failed error
	out := asset.ReplaceAllFunc(css, func(ref []byte) []byte {
		name := string(asset.FindSubmatch(ref)[1])
		data, err := fs.ReadFile(files, name)
		media := mediaTypes[path.Ext(name)]
		switch {
		case err != nil:
			failed = err
		case media == "":
			failed = fmt.Errorf("the asset %s has no known media type", name)
		}
		return fmt.Appendf(nil, "url(data:%s;base64,%s)", media, base64.StdEncoding.EncodeToString(data))
	})
	return out, failed
}
