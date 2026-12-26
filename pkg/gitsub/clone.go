package gitsub

import (
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"
)

func Clone(repoURL string, directories []string, branch, output string) error {
	s, err := Parse(append([]string{repoURL}, directories...), branch)
	if err != nil {
		return err
	}
	return s.Save(output, true)
}

func (s Selection) cloneArgs(dir string) []string {
	args := []string{"clone", "--filter=blob:none", "--no-checkout", "--depth=1"}
	if commitPattern.MatchString(s.Ref) {
		args = append(args, "--revision="+s.Ref)
	} else if s.Ref != "" {
		args = append(args, "--branch="+s.Ref)
	}
	return append(args, "--", s.Repo, dir)
}

func (s Selection) validateTree(data []byte, keepGit bool) error {
	kinds := map[string]string{}
	for _, line := range strings.Split(string(data), "\x00") {
		meta, p, ok := strings.Cut(line, "\t")
		if ok {
			kinds[p] = strings.Split(meta, " ")[0]
		}
	}
	for _, p := range s.Paths {
		switch kinds[p] {
		case "040000":
			if s.File {
				return fmt.Errorf("%q is a directory, use its tree link", p)
			}
		case "100644", "100755":
			if keepGit {
				return fmt.Errorf("%q is a file, use gitsub get or clone its parent directory", p)
			}
		case "":
			return fmt.Errorf("path %q not found at HEAD, check the ref and use -b for branches containing slashes", p)
		default:
			return fmt.Errorf("%q is not a regular file or directory", p)
		}
	}

	return nil
}

func fresh(p string) error {
	if _, err := os.Lstat(p); !os.IsNotExist(err) {
		if err != nil {
			return err
		}
		return fmt.Errorf("output already exists: %s", p)
	}
	return nil
}

func (s Selection) Save(output string, keepGit bool) error {
	checked, err := Parse(append([]string{s.Repo}, s.Paths...), s.Ref)
	if err != nil {
		return err
	}
	checked.File = s.File
	s = checked
	if keepGit && s.File {
		return fmt.Errorf("use gitsub get for a file URL, or clone a directory")
	}
	if output == "" {
		output = strings.TrimSuffix(path.Base(s.Repo), ".git")
	}
	output, err = filepath.Abs(output)
	if err != nil {
		return err
	}
	if err = fresh(output); err != nil {
		return err
	}
	if err = CheckGitVersion(); err != nil {
		return err
	}
	parent := filepath.Dir(output)
	if err = os.MkdirAll(parent, 0755); err != nil {
		return err
	}
	tmp, err := os.MkdirTemp(parent, ".gitsub-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	dir := filepath.Join(tmp, "repo")
	if err = RunGit(s.cloneArgs(dir)...); err != nil {
		return err
	}
	args := append([]string{"--literal-pathspecs", "ls-tree", "-rtz", "--full-tree", "HEAD", "--"}, s.Paths...)
	data, err := git(dir, true, args...)
	if err != nil {
		return err
	}
	if err = s.validateTree(data, keepGit); err != nil {
		return err
	}
	if keepGit {
		args := append([]string{"sparse-checkout", "set", "--cone", "--"}, s.Paths...)
		if err = RunGitInDir(dir, args...); err != nil {
			return err
		}
		if err = RunGitInDir(dir, "checkout", "HEAD"); err != nil {
			return err
		}
	} else {
		stage := filepath.Join(tmp, "files")
		if err = export(dir, stage, data); err != nil {
			return err
		}
		dir = stage
	}
	if err = fresh(output); err != nil {
		return err
	}
	if err = os.Rename(dir, output); err != nil {
		return err
	}
	fmt.Println("Saved", output)
	return nil
}
