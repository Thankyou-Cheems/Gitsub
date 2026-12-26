# Gitsub

[Open Gitsub](https://gitsub.ruikang.wang/) to download a file or a folder from a public GitHub repository. Paste a GitHub link, preview the paths and sizes, then save the file or ZIP. No account or installation is needed.

For multiple selections, enter `owner/repository`, open **Paths and branch**, and enter one repository-relative path per line. A ZIP keeps those paths. A single file downloads under its original name.

The preview resolves one commit. Downloads use that commit even when the branch moves. The browser checks each file against its Git blob ID before saving. Requests go directly to GitHub. Gitsub has no token field, server-side proxy or third-party scripts.

## Command line

Use the CLI for large selections, private repositories, automation or a working copy. It uses your Git credentials. Install with Go 1.21 or later and use a current version of Git.

```sh
go install github.com/Thankyou-Cheems/Gitsub/cmd/gitsub@main
```

Make sure your Go binary directory is on PATH. Alternatively, build from this repository with `go build -o gitsub ./cmd/gitsub` (use `gitsub.exe` on Windows).

### Save only the selected files

```sh
gitsub get -o sample Thankyou-Cheems/Gitsub README.md pkg/gitsub
gitsub get -o one https://github.com/Thankyou-Cheems/Gitsub/blob/main/README.md
```

The first command writes `sample/README.md` and `sample/pkg/gitsub/`. The second writes `one/README.md`. Files keep their original bytes, including line endings. Gitsub downloads a temporary shallow, filtered repository and requests the selected Git objects together. It removes the temporary repository after the export.

### Keep an editable checkout

```sh
gitsub clone -o work https://github.com/Thankyou-Cheems/Gitsub/tree/main/pkg/gitsub
gitsub clone -b main -o two git@github.com:Thankyou-Cheems/Gitsub.git cmd pkg
```

`clone` creates a shallow [sparse checkout](https://git-scm.com/docs/git-sparse-checkout) for directories. Git also checks out files at the root and in ancestor directories. Use `get` for individual files or an exact export. Submodules stay uninitialized.

Both commands accept a GitHub HTTPS URL, an SSH repository URL or `owner/repository`. They follow the remote default branch unless the URL or `-b` specifies a ref. Use `-o` to choose a new destination. The default is the repository name. Existing paths are refused. Put `--` before positional arguments when paths start with a dash.

- For a branch containing slashes, specify it explicitly, e.g. `gitsub get -b feature/new owner/repo src`. An unescaped slash in a GitHub link is otherwise treated as the start of the path.
- Full 40-character commit IDs require [Git 2.49 or newer](https://git-scm.com/docs/git-clone/2.49.0) in the CLI. A checkout at a tag or commit has a detached HEAD.
- Browser previews support up to 64 requested paths, 500 files and 64 MiB total. Truncated GitHub trees, API limits and unavailable files stop the download. The loaded page can still generate a local command without network access.
- Use `clone` for symbolic links, Git LFS and submodules. Exact exports reject these entries. For LFS content, install Git LFS before cloning. Use an appropriate filesystem for names that differ only by case.

## Development

Run `go test ./...`, `go vet ./...` and `node --test test/web.test.js` (Node 22+). No npm packages are required. Serve the static site with `python -m http.server 8000 --bind 127.0.0.1 --directory docs`. See [design notes](docs/Gitsub.md) for the transfer strategy and smoke tests.

[MIT license](LICENSE)
