// This file finds the programs that the website shows.
package main

import (
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
)

const (
	projectSuffix = ".ritchie.toml"
	sourceSuffix  = ".ri"

	programsPath = "/programs/"
)

// program is one program of the website.
type program struct {
	slug   string
	file   string
	inputs []string
}

// Title returns the last segment of the address of the program.
func (p program) Title() string { return path.Base(p.slug) }

// File returns the path of the program within its input.
func (p program) File() string { return p.file }

// Href returns the address of the page of the program.
func (p program) Href() string { return (&url.URL{Path: programsPath + p.slug}).EscapedPath() }

// group returns the directory of the program within its input.
func (p program) group() string {
	if dir := path.Dir(p.slug); dir != "." {
		return dir
	}
	return ""
}

// library returns the programs of the inputs of a command line in the order of the inputs.
// Relative inputs refer to dir.
func library(inputs []string, dir string) ([]program, error) {
	if len(inputs) == 0 {
		inputs = []string{"."}
	}
	var found []program
	var sources []string
	for _, in := range inputs {
		at := in
		if !filepath.IsAbs(at) {
			at = filepath.Join(dir, at)
		}
		info, err := os.Stat(at)
		switch {
		case err != nil:
			return nil, err
		case info.IsDir():
			below, err := scan(at)
			if err != nil {
				return nil, err
			}
			found = append(found, below...)
		case strings.HasSuffix(at, projectSuffix):
			found = append(found, single(filepath.Base(at), at))
		case strings.HasSuffix(at, sourceSuffix):
			sources = append(sources, at)
		default:
			return nil, fmt.Errorf("%s is no directory, project file, or source file", in)
		}
	}
	if len(sources) > 0 {
		found = append(found, single(filepath.Base(sources[0]), sources...))
	}
	used := map[string]bool{}
	for i := range found {
		slug := found[i].slug
		for n := 2; used[found[i].slug]; n++ {
			found[i].slug = fmt.Sprintf("%s-%d", slug, n)
		}
		used[found[i].slug] = true
	}
	return found, nil
}

// single returns the program of a file with a path relative to its input. A project in a
// directory of the same name has the address of the directory.
func single(file string, inputs ...string) program {
	file = filepath.ToSlash(file)
	slug := strings.TrimSuffix(strings.TrimSuffix(file, projectSuffix), sourceSuffix)
	if dir := path.Dir(slug); path.Base(dir) == path.Base(slug) {
		slug = dir
	}
	return program{slug: slug, file: file, inputs: inputs}
}

// scan returns the projects below a directory and the source files outside the directories
// of these projects. It omits hidden directories and directories that it cannot read.
func scan(root string) ([]program, error) {
	var files []string
	projects := map[string]bool{}
	err := filepath.WalkDir(root, func(at string, e fs.DirEntry, err error) error {
		switch {
		case err != nil && at == root:
			return err
		case err != nil:
			return nil
		case e.IsDir() && at != root && strings.HasPrefix(e.Name(), "."):
			return filepath.SkipDir
		case e.IsDir() || !e.Type().IsRegular():
			return nil
		case strings.HasSuffix(at, projectSuffix):
			projects[filepath.Dir(at)] = true
			files = append(files, at)
		case strings.HasSuffix(at, sourceSuffix):
			files = append(files, at)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	var found []program
	for _, at := range files {
		if strings.HasSuffix(at, sourceSuffix) && within(filepath.Dir(at), root, projects) {
			continue
		}
		file, err := filepath.Rel(root, at)
		if err != nil {
			return nil, err
		}
		found = append(found, single(file, at))
	}
	return found, nil
}

// within reports whether a directory or one of its parents up to root is in dirs.
func within(dir, root string, dirs map[string]bool) bool {
	for {
		if dirs[dir] {
			return true
		}
		parent := filepath.Dir(dir)
		if dir == root || parent == dir {
			return false
		}
		dir = parent
	}
}
