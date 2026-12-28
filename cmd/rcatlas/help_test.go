// This file tests that the help text needs nothing that a reader of the website lacks.
package main

import (
	"regexp"
	"strings"
	"testing"
)

// A page has no other document of the repository, so a link or an image needs a full address or a heading.
func TestHelpRefersToNoFileOfTheRepository(t *testing.T) {
	text, err := help()
	if err != nil {
		t.Fatal(err)
	}
	refs := regexp.MustCompile(`(?:href|src)="([^"]*)"`).FindAllStringSubmatch(text.text, -1)
	if len(refs) == 0 {
		t.Fatal("the help text has no link")
	}
	for _, ref := range refs {
		to := ref[1]
		if heading, found := strings.CutPrefix(to, "#"); found && strings.Contains(text.text, `id="`+heading+`"`) {
			continue
		}
		if !strings.HasPrefix(to, "https://") {
			t.Errorf("the help text refers to %s", to)
		}
	}
}
