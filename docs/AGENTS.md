# Working on Gitsub

Read [the user guide](../README.md) and [transfer design](Gitsub.md) before changing behavior.

- Keep the page static. Serve this directory from localhost during development. Do not embed tokens or add a proxy. Pages publishes this directory on pushes to main.
- Keep GitHub path and ref handling consistent in `selection.js` and `pkg/gitsub`. Add matching examples to the Node and Go tests. Preserve the distinction between exact bytes and Git working trees.
- Use standard library Go and browser APIs. Format Go with gofmt. Run `go test ./...`, `go vet ./...` and `node --test test/web.test.js` at the repository root.
- For changes to the transfer path, compare downloaded files against the same pinned revision. Test existing destinations, incomplete downloads and special characters. Keep a successful preview separate from a successful download.
- Keep commits focused. Check the deployment and the live custom domain after a release.
