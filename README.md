# Gitsub

[Open Gitsub](https://gitsub.ruikang.wang/) to download public GitHub files without installing anything. No account or API token is required.

- **One file.** Paste a GitHub file link and choose **Download file**. Gitsub checks the ref first. If the API is busy or takes over five seconds, the browser can still fetch the file directly.
- **Folders or multiple paths.** Paste a folder link, or enter `owner/repository`, open **Paths and branch** and list one path per line. Choose **Preview files**. GitHub resolves the branch or tag to a commit. The preview and download use that same commit even if the branch moves. Preview again to check for new commits.
- **Skip the API.** For known files, use **All paths are files? Download directly**. This skips directory lookups and uses the specified ref or the default branch.

### If GitHub limits your requests

When [GitHub's API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) returns a reset time before resolving the branch, choose **Retry GitHub at …** and leave the tab open. Gitsub tries once after that time. Editing the selection cancels the retry.

To continue immediately, choose **List folders with jsDelivr**. Gitsub keeps any commit it already resolved. If you see **Need the newest files now?**, open the linked GitHub history and paste the first commit's link before listing. Gitsub extracts the ID from the link. Without a commit, cached listings may omit new files and the branch can move during a download.

Only the listing button sends the public repository, revision and directory paths to [jsDelivr](https://github.com/jsdelivr/jsdelivr). The browser reads file names from the listing and downloads file contents from GitHub. No shared API key or Gitsub server handles requests.

GitHub tree previews verify each downloaded file against its Git object ID. Direct downloads and jsDelivr listings lack those checks, even when pinned. The fallback supports up to 64 directory pages and treats entries as regular files. It cannot preserve executable bits or resolve submodules. For branches with slashes, use a pinned revision with the fallback.

A ZIP keeps repository-relative paths. A single file downloads under its original name. Partial downloads never produce a ZIP.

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
- Browser previews support up to 64 requested paths, 500 files and 64 MiB total. The fallback may be unavailable for very large repositories or uncached revisions. The loaded page can still generate a local command without network access.
- Use `clone` for symbolic links, Git LFS and submodules. The CLI export and GitHub tree preview reject these entries. For LFS content, install Git LFS before cloning. Use an appropriate filesystem for names that differ only by case.

## Development

Run `go test ./...`, `go vet ./...` and `node --test test/web.test.js` (Node 22+). No npm packages are required. Serve the static site with `python -m http.server 8000 --bind 127.0.0.1 --directory docs`. See [design notes](docs/Gitsub.md) for the transfer strategy and smoke tests.

[MIT license](LICENSE)
