const invalid = /[\x00-\x1f\x7f]/;
const error = message => { throw new Error(message); };

function clean(path) {
  const parts = path.split("/");
  if (invalid.test(path) || path.includes("\\") || path.includes(":") ||
      parts.some(p => !p || p === "." || /[. ]$/.test(p) || /^\.git$/i.test(p))) {
    error("Use a repository-relative path without dot segments or backslashes.");
  }
  return path;
}

export function selection(source, paths = "", branch = "") {
  const input = source.trim();
  if (!input) error("Paste a GitHub link or enter owner/repository.");
  const raw = input.replace(/^https:\/\/github\.com\//i, "").split(/[?#]/)[0].replace(/\/$/, "");
  const [owner, name, kind, rev, ...tail] = raw.split("/");
  const repo = name?.replace(/\.git$/, "");
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(owner) || !/^[\w.-]+$/.test(repo ?? "") || repo.endsWith(".") || /^\.git$/i.test(repo)) {
    error("Use github.com/owner/repository or owner/repository.");
  }
  let ref = branch.trim();
  let items = paths.split(/\r?\n/).map(p => p.trim()).filter(Boolean);
  if (kind !== undefined) {
    if (!["tree","blob"].includes(kind) || !rev || !tail.length) error("Choose a GitHub folder or file link.");
    if (items.length) error("For several paths, start with the repository URL.");
    const first = decodeURIComponent(rev);
    let path = decodeURIComponent(tail.join("/"));
    if (!ref) ref = first;
    else if (ref.startsWith(first + "/")) {
      const prefix = ref.slice(first.length + 1) + "/";
      if (!path.startsWith(prefix)) error("Enter the repository and paths separately for this ref.");
      path = path.slice(prefix.length);
    }
    items = [path];
  }
  if (!items.length) error("Enter at least one path below, one per line.");
  if (ref && (invalid.test(ref) || /[\s~^:?*\\\[]/.test(ref) || /^-|^@$|\.{2}|@\{|[.]$/.test(ref)
      || ref.split("/").some(v => !v || v.startsWith(".") || v.endsWith(".lock")))) {
    error("Check the branch, tag or commit ID.");
  }
  if (items.length > 64) error("Use the local command for more than 64 paths.");
  const chosen = [...new Set(items.map(p => clean(p.replace(/\/$/, ""))))];
  return {slug: owner + "/" + repo, ref, paths: chosen, kind};
}

export function command(s, mode, output, shell) {
  const quote = value => {
    if (shell === "pwsh" && /[\u2018-\u201b]/.test(value)) error("Use Bash for paths with typographic quotes.");
    if (invalid.test(value)) error("Remove control characters from the output folder.");
    if (/^[\w./-]+$/.test(value)) return value;
    return "'" + value.replaceAll("'", shell === "pwsh" ? "''" : "'\\''") + "'";
  };
  if (mode === "clone" && s.kind === "blob") error("Use get for one file, or paste a directory link to clone.");
  return ["gitsub",mode,...(s.ref ? ["-b",s.ref] : []),...(output.trim() ? ["-o",output.trim()] : []),
    "--",s.slug,...s.paths].map(quote).join(" ");
}

export const limits = {files: 500, bytes: 64 * 1024 * 1024};
const encodePath = p => p.split("/").map(encodeURIComponent).join("/");
const limitError = "This selection exceeds 500 files or 64 MiB. Use the local command or choose a smaller folder.";

export function archiveName(path, names) {
  clean(path);
  const key = path.normalize("NFC").toLowerCase();
  if (names.has(key) || /[<>"|?*]/.test(path) || /(^|\/)(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|\/|$)/i.test(path)) {
    error("Cannot safely extract " + path + " on all systems. Use Git on a compatible filesystem.");
  }
  return key;
}

export class IndexUnavailable extends Error {}

async function request(url, signal) {
  const r = await fetch(url, {signal, credentials:"omit", referrerPolicy:"no-referrer"});
  if (r.status === 403 || r.status === 429) {
    if (url.startsWith("https://api.github.com/")) {
      throw new IndexUnavailable("GitHub's API is unavailable or rate limited.");
    }
    error("GitHub refused this file download. Try again later.");
  }
  if (r.status === 404 || r.status === 409 || r.status === 422) error("Repository or ref unavailable. For private repos use the local command. For a branch with slashes, enter its full name.");
  if (!r.ok) error("GitHub returned HTTP " + r.status + ". Try again or use the local command.");
  return r;
}

export async function plan(s, signal) {
  const api = "https://api.github.com/repos/" + s.slug;
  const json = async path => {
    try { return await (await request(api + path, signal)).json(); }
    catch (e) {
      if (e instanceof TypeError) throw new IndexUnavailable("Cannot reach the GitHub API.");
      throw e;
    }
  };
  const [commit] = await json("/commits?per_page=1" + (s.ref ? "&sha=" + encodeURIComponent(s.ref) : ""));
  if (!commit || !/^[a-f0-9]{40}$/.test(commit.sha)) error("No commit found.");
  const cache = new Map();
  async function tree(id, recursive = false) {
    const path = "/git/trees/" + id + (recursive ? "?recursive=1" : "");
    if (!cache.has(path)) cache.set(path, json(path));
    const data = await cache.get(path);
    if (data.truncated) throw new IndexUnavailable("GitHub truncated the file list.");
    return data.tree;
  }

  const files = new Map();
  const names = new Set();
  let bytes = 0;
  function add(entry, path) {
    if (files.has(path)) return;
    if (!["100644","100755"].includes(entry.mode)) error("Link or submodule at " + path + ". Use a Git clone.");
    const key = archiveName(path, names);
    if (!Number.isSafeInteger(entry.size) || entry.size < 0) error("Unknown file size. Use the local command.");
    names.add(key);
    bytes += entry.size;
    if (bytes > limits.bytes || names.size > limits.files) error(limitError);
    files.set(path, {...entry, path});
  }

  for (const path of s.paths) {
    let entry = {type:"tree", sha:commit.commit.tree.sha};
    for (const part of path.split("/")) {
      const list = entry.type === "tree" ? await tree(entry.sha) : [];
      entry = list.find(item => item.path === part);
      if (!entry) error("Path not found: " + path + ". Check capitalization and branches with slashes.");
    }
    if (s.kind && entry.type !== s.kind) error("The link type does not match this path.");
    if (entry.type === "tree") {
      for (const child of await tree(entry.sha, true)) {
        if (child.type !== "tree") add(child, path + "/" + child.path);
      }
    } else add(entry, path);
  }
  if (!files.size) error("No files found in this selection.");
  return {slug:s.slug, sha:commit.sha, files:[...files.values()], bytes};
}

async function readFile(snapshot, file, signal, budget) {
  const url = "https://raw.githubusercontent.com/" + snapshot.slug + "/" + encodePath(snapshot.sha || snapshot.ref) + "/" + encodePath(file.path);
  const response = await request(url, signal);
  const reader = response.body.getReader();
  const chunks = [];
  let offset = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    budget.left -= value.length;
    if (budget.left < 0 || (file.size != null && offset + value.length > file.size)) {
      await reader.cancel();
      if (budget.left < 0) error(limitError);
      error("File size changed or LFS content returned for " + file.path + ". Use Git.");
    }
    chunks.push(value);
    offset += value.length;
  }
  if (file.size != null && offset !== file.size) error("Incomplete download: " + file.path);
  const data = new Uint8Array(await new Blob(chunks).arrayBuffer());
  if (offset < 1024 && new TextDecoder().decode(data).startsWith("version https://git-lfs.github.com/spec/")) {
    error("Git LFS pointer found. Use a Git clone with LFS installed.");
  }
  if (snapshot.source === "raw" || snapshot.source === "jsDelivr") return data;
  if (!globalThis.crypto?.subtle) error("Open Gitsub over HTTPS to verify files.");
  const blob = new Blob(["blob " + data.length + "\0", data]);
  const hash = await crypto.subtle.digest("SHA-1", await blob.arrayBuffer());
  const id = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,"0")).join("");
  if (id !== file.sha) error("Git object mismatch: " + file.path + ". No download saved.");
  return data;
}

export async function download(snapshot, signal, progress) {
  const result = [];
  const budget = {left: limits.bytes};
  let next = 0, done = 0;
  async function worker() {
    while (next < snapshot.files.length) {
      const index = next++;
      const file = snapshot.files[index];
      const data = await readFile(snapshot, file, signal, budget);
      result[index] = {...file, data};
      progress(++done);
    }
  }
  await Promise.all(Array.from({length: Math.min(4, snapshot.files.length)}, worker));
  return result;
}
