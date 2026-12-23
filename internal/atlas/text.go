// This file reads the text of a source file for the model: one-line renderings of its
// constructs, the comments above its declarations, and its spans.
package atlas

import (
	"cmp"
	"slices"
	"strings"

	"ritchie.dev/internal/source"
	"ritchie.dev/internal/syntax"
)

const (
	labelWidth = 100
	ellipsis   = "..."
)

// text is a source file with its tokens and its index in the model.
type text struct {
	file   *source.File
	index  int
	tokens []syntax.Token
}

func newText(f *source.File, index int) *text {
	tokens, _ := syntax.Lex(f)
	return &text{file: f, index: index, tokens: tokens}
}

// line returns the tokens of a byte range on one line without comments and line continuations.
func (t *text) line(start, end int) string {
	i, _ := slices.BinarySearchFunc(t.tokens, start, func(tok syntax.Token, at int) int { return cmp.Compare(tok.Start, at) })
	var b strings.Builder
	last := syntax.Token{Kind: syntax.EOF}
	for _, tok := range t.tokens[i:] {
		if tok.Start >= end {
			break
		}
		switch {
		case tok.Kind == syntax.Newline, tok.Kind == syntax.EOF:
			continue
		case last.Kind == syntax.EOF:
		case last.Kind == syntax.LParen, last.Kind == syntax.LBracket, last.Kind == syntax.Dot:
		case tok.Kind == syntax.RParen, tok.Kind == syntax.RBracket, tok.Kind == syntax.Comma, tok.Kind == syntax.Dot:
		case separates(last, tok, t.file.Text):
			b.WriteString(", ")
		case last.End < tok.Start:
			b.WriteByte(' ')
		}
		b.WriteString(t.file.Text[tok.Start:tok.End])
		last = tok
	}
	return b.String()
}

// separates reports whether a line break between two tokens stands for a comma.
func separates(a, b syntax.Token, text string) bool {
	if a.Kind == syntax.LBrace || a.Kind == syntax.Comma || b.Kind == syntax.RBrace {
		return false
	}
	gap, _, _ := strings.Cut(text[a.End:b.Start], "//")
	return strings.Contains(gap, "\n") && !strings.Contains(gap, "\\") && b.Kind == syntax.Variable
}

// label returns a one-line rendering of a byte range in at most labelWidth bytes.
func (t *text) label(start, end int) string { return shortened(t.line(start, end)) }

// shortened returns a text whose end is cut when it is longer than a label.
func shortened(s string) string {
	if len(s) <= labelWidth {
		return s
	}
	return strings.ToValidUTF8(s[:labelWidth-len(ellipsis)], "") + ellipsis
}

// before returns the offset of the first token of a kind outside brackets in a byte range, or the end of the range.
func (t *text) before(kind syntax.Kind, start, end int) int {
	depth := 0
	for _, tok := range t.tokens {
		switch {
		case tok.Start < start:
			continue
		case tok.Start >= end:
			return end
		case tok.Kind == kind && depth == 0:
			return tok.Start
		}
		switch tok.Kind {
		case syntax.LParen, syntax.LBracket, syntax.LBrace:
			depth++
		case syntax.RParen, syntax.RBracket, syntax.RBrace:
			depth--
		}
	}
	return end
}

// comment returns the text of the line comments directly above an offset.
func (t *text) comment(at int) string {
	above := strings.Split(t.file.Text[t.file.ContentStart():at], "\n")
	above = above[:len(above)-1]
	first := len(above)
	for first > 0 && strings.HasPrefix(strings.TrimSpace(above[first-1]), "//") {
		first--
	}
	lines := above[first:]
	for i, l := range lines {
		l = strings.TrimPrefix(strings.TrimSpace(l), "//")
		lines[i] = strings.TrimPrefix(l, " ")
	}
	return strings.Join(lines, "\n")
}

// span returns the span of a byte range.
func (t *text) span(start, end int) Span {
	return Span{File: t.index, Start: start, End: end, Line: t.file.Pos(start).Line, EndLine: t.file.Pos(max(start, end-1)).Line}
}
