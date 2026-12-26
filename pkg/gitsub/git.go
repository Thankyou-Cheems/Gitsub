package gitsub

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"strings"
)

func git(dir string, capture bool, args ...string) ([]byte, error) {
	return invoke(dir, capture, "", args...)
}

func gitCommand(dir, input string, args ...string) *exec.Cmd {
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	if input != "" {
		cmd.Stdin = strings.NewReader(input)
	}
	cmd.Stderr = os.Stderr
	for _, pair := range os.Environ() {
		k, _, _ := strings.Cut(pair, "=")
		switch strings.ToUpper(k) {
		case "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_PREFIX", "GIT_NAMESPACE", "GIT_SHALLOW_FILE":
			continue
		}
		cmd.Env = append(cmd.Env, pair)
	}
	return cmd
}

func invoke(dir string, capture bool, input string, args ...string) ([]byte, error) {
	cmd := gitCommand(dir, input, args...)
	var out bytes.Buffer
	if capture {
		cmd.Stdout = &out
	} else {
		cmd.Stdout = os.Stdout
	}
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("git %s failed: %w", args[0], err)
	}
	return out.Bytes(), nil
}

func RunGitInDir(dir string, args ...string) error {
	_, err := git(dir, false, args...)
	return err
}

func RunGit(args ...string) error { return RunGitInDir("", args...) }

func CheckGitVersion() error {
	b, err := git("", true, "--version")
	if err != nil {
		return err
	}
	var major, minor int
	if _, err := fmt.Sscanf(string(b), "git version %d.%d", &major, &minor); err != nil || major < 2 || major == 2 && minor < 25 {
		return fmt.Errorf("Git 2.25 or later is required")
	}
	return nil
}
