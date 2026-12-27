// This file tests that the style sheet of the embedded map agrees with those of the website.
package main

import (
	"io/fs"
	"regexp"
	"testing"
)

var (
	propertyUse   = regexp.MustCompile(`var\((--[\w-]+)`)
	propertyValue = regexp.MustCompile(`(?m)(--[\w-]+):\s*([^;]+);`)
)

// properties returns the first value of each custom property that a style sheet sets, and the text of the sheet.
func properties(t *testing.T, name string) (map[string]string, string) {
	t.Helper()
	css, err := fs.ReadFile(web, name)
	if err != nil {
		t.Fatal(err)
	}
	set := map[string]string{}
	for _, m := range propertyValue.FindAllStringSubmatch(string(css), -1) {
		if _, met := set[m[1]]; !met {
			set[m[1]] = m[2]
		}
	}
	return set, string(css)
}

func TestEmbeddedMapHasEveryProperty(t *testing.T) {
	theme, _ := properties(t, "theme.css")
	own, ownText := properties(t, "embed.css")
	modules, modulesText := properties(t, "modules.css")
	for _, m := range propertyUse.FindAllStringSubmatch(modulesText+ownText, -1) {
		if own[m[1]] == "" && modules[m[1]] == "" {
			t.Errorf("no style sheet of the embedded map sets %s", m[1])
		}
	}
	for name, value := range own {
		if theme[name] != value {
			t.Errorf("%s is %q in embed.css and %q in theme.css", name, value, theme[name])
		}
	}
}
