package gitsub

import (
	"bufio"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestExportBytes(t *testing.T) {
	f := item{"abc", "pkg/hello", 0644}
	dir := t.TempDir()
	raw := "a\r\n\x00\n"
	read := func(s string) error { return f.write(dir, bufio.NewReader(strings.NewReader(s))) }
	if read("wrong blob 1\na\n") == nil {
		t.Fatal("accepted mismatched ID")
	}
	if err := read("abc blob 5\n" + raw + "\n"); err != nil {
		t.Fatal(err)
	}
	if read("abc blob 0\n\n") == nil {
		t.Fatal("overwrote a file")
	}
	b, err := os.ReadFile(filepath.Join(dir, f.name))
	if err != nil || string(b) != raw {
		t.Fatal(b, err)
	}
}
