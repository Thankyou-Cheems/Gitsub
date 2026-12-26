package gitsub

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSelection(t *testing.T) {
	for _, tt := range []struct {
		args                 []string
		override, ref, paths string
		file                 bool
	}{
		{[]string{"a/b", "./docs/", "pkg\\sub", "docs"}, "", "", "docs,pkg/sub", false},
		{[]string{"https://github.com/a/b.git", "text file.md"}, "v1", "v1", "text file.md", false},
		{[]string{"https://github.com/a/b/blob/master/README.md#L1"}, "", "master", "README.md", true},
		{[]string{"https://github.com/a/b/tree/feat/new/a%20b"}, "feat/new", "feat/new", "a b", false},
		{[]string{"https://github.com/a/b/tree/feat%2Fnew/a%20b"}, "", "feat/new", "a b", false},
	} {
		s, err := Parse(tt.args, tt.override)
		if err != nil || s.Repo != "https://github.com/a/b" || s.Ref != tt.ref || strings.Join(s.Paths, ",") != tt.paths || s.File != tt.file {
			t.Fatalf("%v got %+v %v", tt.args, s, err)
		}
	}
	s, err := Parse([]string{"git@github.com:a/b.git", "src"}, "")
	if err != nil || s.Repo != "git@github.com:a/b.git" {
		t.Fatal(s, err)
	}
}

func TestReject(t *testing.T) {
	for _, args := range [][]string{
		{}, {"a/b"}, {"a/b", "../etc"}, {"a/b", "a/.GIT/HEAD"}, {"a/b", "C:\\a"}, {"a/b", "/root"}, {"a/b", "a\nb"},
		{"https://github.com/a/b/tree/main/%2e%2e/other"}, {"https://github.com/a/b/tree/main/dir", "more"},
		{"https://github.com@evil.example/a/b", "src"}, {"https://user@github.com/a/b", "x"}, {"git@other:a/b", "src"},
		{"https://github.com/a/b/pull/12/foo"}, {"a/..", "x"},
	} {
		if _, err := Parse(args, ""); err == nil {
			t.Fatal(args)
		}
	}
	for _, r := range []string{"-bad", "x..y", "foo.lock", "a/../b", "a\nb"} {
		if _, err := Parse([]string{"a/b", "src"}, r); err == nil {
			t.Fatal(r)
		}
	}
}

func TestDefaultAndPinnedRef(t *testing.T) {
	s := Selection{Repo: "https://github.com/a/b"}
	cmd := strings.Join(s.cloneArgs("dir"), " ")
	if strings.Contains(cmd, "--branch") || !strings.Contains(cmd, "--no-checkout") {
		t.Fatal(cmd)
	}
	s.Ref = strings.Repeat("a", 40)
	if !strings.Contains(strings.Join(s.cloneArgs("dir"), " "), "--revision="+s.Ref) {
		t.Fatal("commit ID treated as branch")
	}
}

func TestPreserveExisting(t *testing.T) {
	target := filepath.Join(t.TempDir(), "original")
	if err := os.WriteFile(target, []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := Clone("a/b", []string{"src"}, "", target); err == nil {
		t.Fatal("expected refusal")
	}
	if b, err := os.ReadFile(target); err != nil || string(b) != "keep" {
		t.Fatal("changed output")
	}
}

func TestOverlappingPaths(t *testing.T) {
	s := Selection{Paths: []string{"pkg", "pkg/file"}}
	data := []byte("040000 tree abc\tpkg\x00100644 blob def\tpkg/file\x00")
	if err := s.validateTree(data, false); err != nil {
		t.Fatal(err)
	}
	if err := s.validateTree(data, true); err == nil {
		t.Fatal("file requested as directory")
	}
	s.Paths = append(s.Paths, "pkg/missing")
	if err := s.validateTree(data, false); err == nil {
		t.Fatal("missing nested selection")
	}
}
