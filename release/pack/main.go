// Command pack writes each directory of a tree as an archive, and the checksums of the archives.
// The archives state neither the user nor the times of the build, so equal files give equal
// archives.
//
//	pack TREES OUT SECONDS SUMS
//
// A directory for Windows becomes a zip file, and every other one a tar.gz file. SECONDS is the
// Unix time of each entry.
package main

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"crypto/sha256"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "pack:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) != 4 {
		return fmt.Errorf("usage: pack TREES OUT SECONDS SUMS")
	}
	seconds, err := strconv.ParseInt(args[2], 10, 64)
	if err != nil {
		return err
	}
	at := time.Unix(seconds, 0).UTC()
	dirs, err := os.ReadDir(args[0])
	if err != nil {
		return err
	}
	var sums strings.Builder
	for _, dir := range dirs {
		name, write := dir.Name()+".tar.gz", writeTar
		if strings.Contains(dir.Name(), "-windows-") {
			name, write = dir.Name()+".zip", writeZip
		}
		file := filepath.Join(args[1], name)
		if err := write(file, args[0], dir.Name(), at); err != nil {
			return err
		}
		data, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		fmt.Fprintf(&sums, "%x  %s\n", sha256.Sum256(data), name)
	}
	return os.WriteFile(filepath.Join(args[1], args[3]), []byte(sums.String()), 0o644)
}

// each calls add for every directory and file below root/dir in lexical order. Only the files in
// bin/ are executable.
func each(root, dir string, add func(name string, mode fs.FileMode, data []byte) error) error {
	return filepath.WalkDir(filepath.Join(root, dir), func(at string, e fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		name, err := filepath.Rel(root, at)
		if err != nil {
			return err
		}
		name = filepath.ToSlash(name)
		if e.IsDir() {
			return add(name+"/", fs.ModeDir|0o755, nil)
		}
		data, err := os.ReadFile(at)
		if err != nil {
			return err
		}
		mode := fs.FileMode(0o644)
		if strings.HasPrefix(name, dir+"/bin/") {
			mode = 0o755
		}
		return add(name, mode, data)
	})
}

func writeTar(file, root, dir string, at time.Time) error {
	f, err := os.Create(file)
	if err != nil {
		return err
	}
	defer f.Close()
	z := gzip.NewWriter(f)
	t := tar.NewWriter(z)
	err = each(root, dir, func(name string, mode fs.FileMode, data []byte) error {
		h := &tar.Header{Name: name, Typeflag: tar.TypeReg, Mode: int64(mode.Perm()), Size: int64(len(data)), ModTime: at}
		if mode.IsDir() {
			h.Typeflag = tar.TypeDir
		}
		if err := t.WriteHeader(h); err != nil {
			return err
		}
		_, err := t.Write(data)
		return err
	})
	if err != nil {
		return err
	}
	if err := t.Close(); err != nil {
		return err
	}
	if err := z.Close(); err != nil {
		return err
	}
	return f.Close()
}

func writeZip(file, root, dir string, at time.Time) error {
	f, err := os.Create(file)
	if err != nil {
		return err
	}
	defer f.Close()
	z := zip.NewWriter(f)
	err = each(root, dir, func(name string, mode fs.FileMode, data []byte) error {
		h := &zip.FileHeader{Name: name, Method: zip.Deflate, Modified: at}
		if mode.IsDir() {
			h.Method = zip.Store
		}
		h.SetMode(mode)
		w, err := z.CreateHeader(h)
		if err != nil {
			return err
		}
		_, err = w.Write(data)
		return err
	})
	if err != nil {
		return err
	}
	if err := z.Close(); err != nil {
		return err
	}
	return f.Close()
}
