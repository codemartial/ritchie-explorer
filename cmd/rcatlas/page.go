// This file assembles the pages from the embedded web files and the model or the
// diagnostics of a program.
package main

import (
	"bytes"
	"embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io/fs"
	"path"
	"regexp"
	"strings"

	"ritchie.dev/internal/diagnostics"
)

//go:embed web
var embeddedWeb embed.FS

// web holds the files of the pages.
var web = func() fs.FS {
	files, err := fs.Sub(embeddedWeb, "web")
	if err != nil {
		panic(err)
	}
	return files
}()

const (
	stylesMarker   = "<!-- atlas:styles -->"
	scriptsMarker  = "<!-- atlas:scripts -->"
	markMarker     = "<!-- atlas:mark -->"
	homeMarker     = "<!-- atlas:home -->"
	modelMarker    = "<!-- atlas:model -->"
	programsMarker = "<!-- atlas:programs -->"

	programPage = "index.html"
	homePage    = "home.html"

	assetsPath = "/assets/"
)

var (
	styles      = []string{"theme.css", "app.css", "lenses.css", "modules.css"}
	scripts     = []string{"theme.js", "help.js", "index.js", "analysis.js", "layout.js", "highlight.js", "canvas.js", "body.js", "lenses.js", "kit.js", "weave.js", "trace.js", "loom-layout.js", "loom.js", "picture.js", "modules.js", "call.js", "app.js"}
	homeStyles  = []string{"theme.css", "app.css", "home.css"}
	homeScripts = []string{"theme.js", "help.js"}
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
	var paths []*string
	for i := range out.Diagnostics {
		if d := &out.Diagnostics[i]; d.Path != "" {
			paths = append(paths, &d.Path)
		}
	}
	shorten(paths)
	return out
}

// part is the text that takes the place of a marker in a page.
type part struct{ marker, text string }

// fill returns a page with each marker replaced by its text.
func fill(files fs.FS, name string, parts ...part) ([]byte, error) {
	page, err := fs.ReadFile(files, name)
	if err != nil {
		return nil, err
	}
	for _, p := range parts {
		before, after, found := bytes.Cut(page, []byte(p.marker))
		if !found {
			return nil, fmt.Errorf("the page %s has no marker %s", name, p.marker)
		}
		page = bytes.Join([][]byte{before, after}, []byte(p.text))
	}
	return page, nil
}

// embedded returns the model or the diagnostics of a program as a part of its page.
func embedded(content any) (part, error) {
	model, err := json.Marshal(content)
	return part{modelMarker, `<script type="application/json" id="atlas-model">` + string(model) + "</script>"}, err
}

// logo returns the logo with a link to an address.
func logo(files fs.FS, href, label string) (part, error) {
	svg, err := fs.ReadFile(files, "mark.svg")
	return part{markMarker, fmt.Sprintf(`<a class="mark" href="%s" aria-label="%s">%s</a>`, href, label, bytes.TrimSpace(svg))}, err
}

// assemble returns the page of a program with its styles, scripts, and assets inline and with the content as JSON.
func assemble(files fs.FS, content any) ([]byte, error) {
	var style, script bytes.Buffer
	for _, name := range styles {
		css, err := fs.ReadFile(files, name)
		if err != nil {
			return nil, err
		}
		if css, err = inlined(files, css); err != nil {
			return nil, err
		}
		style.Write(append(css, '\n'))
	}
	for _, name := range scripts {
		js, err := fs.ReadFile(files, name)
		if err != nil {
			return nil, err
		}
		fmt.Fprintf(&script, "<script>\n%s\n</script>\n", js)
	}
	mark, err := logo(files, "#/context", "Whole program")
	if err != nil {
		return nil, err
	}
	model, err := embedded(content)
	if err != nil {
		return nil, err
	}
	text, err := help()
	if err != nil {
		return nil, err
	}
	return fill(files, programPage, part{stylesMarker, "<style>\n" + style.String() + "</style>"}, mark, part{homeMarker, ""}, text, model, part{scriptsMarker, script.String()})
}

// linked returns the parts of a page that refer to its styles and scripts on the server.
func linked(styles, scripts []string) (style, script part) {
	var links, tags strings.Builder
	for _, name := range styles {
		fmt.Fprintf(&links, `<link rel="stylesheet" href="%s%s">`+"\n", assetsPath, name)
	}
	for _, name := range scripts {
		fmt.Fprintf(&tags, `<script src="%s%s"></script>`+"\n", assetsPath, name)
	}
	return part{stylesMarker, links.String()}, part{scriptsMarker, tags.String()}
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
