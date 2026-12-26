package gitsub

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type item struct {
	oid, name string
	mode      os.FileMode
}

func export(dir, dest string, data []byte) error {
	var files []item
	var fetch, batch strings.Builder
	seen := map[string]bool{}
	for _, line := range strings.Split(string(data), "\x00") {
		if line == "" {
			continue
		}
		meta, name, _ := strings.Cut(line, "\t")
		fields := strings.Fields(meta)
		if len(fields) != 3 || NormalizePath(name) != name || !filepath.IsLocal(name) {
			return fmt.Errorf("unportable path %q", name)
		}
		f := item{fields[2], name, 0644}
		switch fields[0] {
		case "040000":
			continue
		case "100644":
		case "100755":
			f.mode = 0755
		default:
			return fmt.Errorf("cannot export link or submodule %q, use clone", name)
		}
		files = append(files, f)
		batch.WriteString(f.oid + "\n")
		if !seen[f.oid] {
			fetch.WriteString(f.oid + "\n")
			seen[f.oid] = true
		}
	}
	if len(files) == 0 {
		return fmt.Errorf("no files selected")
	}
	// Fetch selected blobs together so cat-file doesn't start a network request per object.
	if _, err := invoke(dir, false, fetch.String(), "-c", "fetch.negotiationAlgorithm=noop", "fetch", "--quiet", "--no-tags", "--recurse-submodules=no", "--stdin", "origin"); err != nil {
		return err
	}
	cmd := gitCommand(dir, batch.String(), "cat-file", "--batch")
	pipe, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		return err
	}
	r := bufio.NewReader(pipe)
	for _, f := range files {
		if err = f.write(dest, r); err != nil {
			pipe.Close()
			cmd.Wait()
			return fmt.Errorf("export %q: %w", f.name, err)
		}
	}
	return cmd.Wait()
}

func (f item) write(dest string, r *bufio.Reader) error {
	header, err := r.ReadString('\n')
	if err != nil {
		return err
	}
	fields := strings.Fields(header)
	if len(fields) != 3 || fields[0] != f.oid || fields[1] != "blob" {
		return fmt.Errorf("unexpected Git object")
	}
	size, err := strconv.ParseInt(fields[2], 10, 64)
	if err != nil || size < 0 {
		return fmt.Errorf("invalid object size")
	}
	if size < 1024 {
		prefix, _ := r.Peek(int(size))
		if strings.HasPrefix(string(prefix), "version https://git-lfs.github.com/spec/") {
			return fmt.Errorf("Git LFS pointer, use clone with Git LFS")
		}
	}
	path := filepath.Join(dest, filepath.FromSlash(f.name))
	if err = os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return err
	}
	out, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, f.mode)
	if err != nil {
		return err
	}
	_, copyErr := io.CopyN(out, r, size)
	closeErr := out.Close()
	if copyErr != nil {
		return copyErr
	}
	if closeErr != nil {
		return closeErr
	}
	if b, err := r.ReadByte(); err != nil || b != '\n' {
		return fmt.Errorf("incomplete object")
	}
	return nil
}
