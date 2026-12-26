package main

import (
	"reflect"
	"testing"
)

func TestOptions(t *testing.T) {
	for _, args := range [][]string{
		{"-b", "feat/a", "--output=Local folder", "o/r", "dir one"},
		{"o/r", "dir one", "--branch", "feat/a", "-o", "Local folder"},
	} {
		rest, b, o, err := parse(args)
		if err != nil || !reflect.DeepEqual(rest, []string{"o/r", "dir one"}) || b != "feat/a" || o != "Local folder" {
			t.Fatal(rest, b, o, err)
		}
	}
	rest, _, _, err := parse([]string{"o/r", "--", "-v"})
	if err != nil || rest[1] != "-v" {
		t.Fatal(rest, err)
	}
	for _, args := range [][]string{{"-o"}, {"-x"}, {"-b", "a", "-b", "b"}} {
		if _, _, _, err := parse(args); err == nil {
			t.Fatal(args)
		}
	}
}
