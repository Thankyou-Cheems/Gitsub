package main

import (
	"fmt"
	"os"
	"strings"

	"github.com/Thankyou-Cheems/Gitsub/pkg/gitsub"
)

const usage = `Usage: gitsub get|clone [-b REF] [-o NEW_DIRECTORY] SOURCE [PATH...]

  get     Save selected files and folders at their repository paths, without .git
  clone   Keep a sparse Git working copy of selected directories
  SOURCE  owner/repo, GitHub repository URL or a single tree/blob URL
  -b, --branch  Branch, tag or full commit ID (default: URL ref or remote HEAD)
  -o, --output  New output directory (default: repository name)
  --            Treat all following arguments as paths, including leading dashes

Examples:
  gitsub get Thankyou-Cheems/Gitsub README.md pkg/gitsub
  gitsub clone https://github.com/Thankyou-Cheems/Gitsub/tree/main/pkg
`

func parse(args []string) ([]string, string, string, error) {
	var rest []string
	var ref, out string
	for i := 0; i < len(args); i++ {
		a := args[i]
		if a == "--" {
			rest = append(rest, args[i+1:]...)
			break
		}
		if !strings.HasPrefix(a, "-") {
			rest = append(rest, a)
			continue
		}
		k, v, has := strings.Cut(a, "=")
		var dst *string
		switch k {
		case "-b", "--branch":
			dst = &ref
		case "-o", "--output":
			dst = &out
		default:
			return nil, "", "", fmt.Errorf("unknown option %q, use -- before paths starting with a dash", k)
		}
		if !has && i+1 < len(args) {
			i++
			v = args[i]
		}
		if v == "" || *dst != "" {
			return nil, "", "", fmt.Errorf("provide one value for %s", k)
		}
		*dst = v
	}
	return rest, ref, out, nil
}

func run(args []string) error {
	if len(args) == 0 || args[0] == "help" || args[0] == "-h" || args[0] == "--help" || (len(args) == 2 && (args[1] == "-h" || args[1] == "--help")) {
		fmt.Print(usage)
		return nil
	}
	mode := args[0]
	if mode != "get" && mode != "clone" {
		return fmt.Errorf("expected get or clone, see gitsub --help")
	}
	rest, ref, out, err := parse(args[1:])
	if err != nil {
		return err
	}
	s, err := gitsub.Parse(rest, ref)
	if err != nil {
		return err
	}
	return s.Save(out, mode == "clone")
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "gitsub:", err)
		os.Exit(1)
	}
}
