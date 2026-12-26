package gitsub

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
)

type Selection struct {
	Repo, Ref string
	Paths     []string
	File      bool
}

var repoPattern = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_.-]+$")
var commitPattern = regexp.MustCompile("^[a-fA-F0-9]{40}$")

func validRef(s string) bool {
	if strings.HasPrefix(s, "-") || s == "@" || strings.ContainsAny(s, " ~^:?*[\\") || strings.Contains(s, "..") || strings.Contains(s, "@{") || strings.HasSuffix(s, ".") || controls(s) {
		return false
	}
	for _, p := range strings.Split(s, "/") {
		if p == "" || strings.HasPrefix(p, ".") || strings.HasSuffix(p, ".lock") {
			return false
		}
	}
	return true
}

func controls(s string) bool {
	return strings.IndexFunc(s, func(r rune) bool { return r < 32 || r == 127 }) >= 0
}

func NormalizePath(s string) string {
	if strings.HasPrefix(s, "./") {
		s = s[2:]
	}
	s = strings.TrimSuffix(strings.ReplaceAll(s, "\\", "/"), "/")
	if controls(s) || strings.Contains(s, ":") {
		return ""
	}
	for _, part := range strings.Split(s, "/") {
		if part == "" || part == "." || part == ".." || strings.EqualFold(part, ".git") || strings.TrimRight(part, ". ") != part {
			return ""
		}
	}
	return s
}

func Parse(args []string, ref string) (Selection, error) {
	var s Selection
	if len(args) == 0 {
		return s, fmt.Errorf("provide a GitHub link or owner/repository and paths")
	}
	raw := strings.TrimSpace(args[0])
	ssh := strings.HasPrefix(raw, "git@github.com:")
	slug := strings.TrimPrefix(raw, "git@github.com:")
	paths := args[1:]
	if strings.HasPrefix(raw, "https://") {
		u, err := url.Parse(raw)
		if err != nil || u.Host != "github.com" || u.User != nil || strings.Contains(raw, "\\") {
			return s, fmt.Errorf("expected an HTTPS github.com URL without credentials")
		}
		parts := strings.Split(strings.TrimSuffix(strings.TrimPrefix(u.EscapedPath(), "/"), "/"), "/")
		if len(parts) < 2 {
			return s, fmt.Errorf("missing repository name")
		}
		slug = parts[0] + "/" + parts[1]
		if len(parts) > 2 {
			if len(paths) > 0 || len(parts) < 5 || (parts[2] != "tree" && parts[2] != "blob") {
				return s, fmt.Errorf("provide one tree or blob URL, or a repository and separate paths")
			}
			s.File = parts[2] == "blob"
			linkRef, e := url.PathUnescape(parts[3])
			path, e2 := url.PathUnescape(strings.Join(parts[4:], "/"))
			if e != nil || e2 != nil || !validRef(linkRef) || strings.Contains(path, "\\") {
				return s, fmt.Errorf("invalid GitHub path or ref")
			}
			if ref == "" {
				ref = linkRef
			} else if strings.HasPrefix(ref, linkRef+"/") {
				prefix := strings.TrimPrefix(ref, linkRef+"/") + "/"
				if !strings.HasPrefix(path, prefix) {
					return s, fmt.Errorf("branch does not match the URL, use owner/repository and explicit paths")
				}
				path = strings.TrimPrefix(path, prefix)
			}
			paths = []string{path}
		}
	}
	slug = strings.TrimSuffix(strings.TrimSuffix(slug, "/"), ".git")
	if !repoPattern.MatchString(slug) || NormalizePath(slug) == "" {
		return s, fmt.Errorf("expected github.com/owner/repository or owner/repository")
	}
	if ref != "" && !validRef(ref) {
		return s, fmt.Errorf("invalid branch, tag or commit")
	}
	s.Ref = ref
	s.Repo = "https://github.com/" + slug
	if ssh {
		s.Repo = "git@github.com:" + slug + ".git"
	}
	if len(paths) == 0 {
		return s, fmt.Errorf("specify at least one file or directory")
	}
	seen := map[string]bool{}
	for _, p := range paths {
		clean := NormalizePath(p)
		if clean == "" {
			return s, fmt.Errorf("invalid repository path %q", p)
		}
		if !seen[clean] {
			seen[clean] = true
			s.Paths = append(s.Paths, clean)
		}
	}
	return s, nil
}

func ValidateRepoURL(raw string) error {
	_, err := Parse([]string{raw, "check"}, "")
	return err
}

func ParseGitHubDirURL(args []string) (string, []string, string, bool) {
	s, err := Parse(args, "")
	if len(args) != 1 || err != nil {
		return "", nil, "", false
	}
	return s.Repo, s.Paths, s.Ref, true
}
