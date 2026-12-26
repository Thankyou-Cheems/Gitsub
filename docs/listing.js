import {archiveName, commitId, IndexUnavailable, limits, resolveCommit} from "./selection.js?v=ref-v1";

const unsupported = "Cannot safely read this directory listing. Try GitHub again later.";
const tooLarge = "Choose a smaller folder. The backup supports 64 directory pages and 500 files.";
const encodePath = value => value.split("/").map(encodeURIComponent).join("/");

function unescapeLink(href) {
  const entities = {amp:"&",quot:'"',apos:"'",lt:"<",gt:">","#39":"'"};
  return href.replace(/&(amp|quot|apos|lt|gt|#39);/g, (_, key) => entities[key]);
}

// Treat CDN listings as text. Accept only direct children of the requested folder.
export function parseListing(html, prefix) {
  const table = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1];
  if (!table) throw new Error(unsupported);
  const entries = new Map();
  const rows = [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)];
  if (rows.length !== (table.match(/<tr\b/g) || []).length) throw new Error(unsupported);
  for (const [, row] of rows) {
    if (row.includes('<a href="../">')) continue;
    const href = row.match(/<a rel="nofollow" href="([^"]+)">/)?.[1];
    if (!href) throw new Error(unsupported);
    const path = decodeURIComponent(unescapeLink(href));
    if (!path.startsWith(prefix)) throw new Error(unsupported);
    const name = path.slice(prefix.length).replace(/\/$/, "");
    if (!name || name === "." || name === ".." || /[\/\\\x00-\x1f]/.test(name) || entries.has(name)) {
      throw new Error(unsupported);
    }
    entries.set(name, path.endsWith("/"));
  }
  if (!entries.size) throw new Error(unsupported);
  return entries;
}

function manifest(s, source) {
  const names = new Set(), seen = new Set();
  const files = [];
  function add(path) {
    if (seen.has(path)) return;
    names.add(archiveName(path, names));
    seen.add(path);
    if (files.length >= limits.files) throw new Error(tooLarge);
    files.push({path, mode:"100644", size:null});
  }
  return {add, result: {slug:s.slug, ref:s.ref || "HEAD", sha:commitId(s.ref), source, files, bytes:null}};
}

export function direct(s) {
  const {add, result} = manifest(s, "raw");
  for (const path of s.paths) add(path);
  return result;
}

export async function resolveFiles(s, signal) {
  signal.throwIfAborted();
  if (!AbortSignal.any || !AbortSignal.timeout) return direct(s);
  try {
    const {sha} = await resolveCommit(s, AbortSignal.any([signal, AbortSignal.timeout(5000)]));
    return direct({...s, ref:sha});
  } catch (e) {
    signal.throwIfAborted();
    if (!(e instanceof IndexUnavailable) && e.name !== "TimeoutError") throw e;
    return direct(s);
  }
}

export async function publicListing(s, signal) {
  const {add, result} = manifest(s, "jsDelivr");
  if (!/^[A-Za-z0-9._-]+$/.test(result.ref)) {
    throw new Error("For this branch name, paste a full commit ID in the branch field to use jsDelivr.");
  }
  const base = "/gh/" + s.slug + "@" + (result.sha || result.ref) + "/";
  const cache = new Map();
  const queue = new Set();
  async function list(dir) {
    if (cache.has(dir)) return cache.get(dir);
    if (cache.size >= 64) throw new Error(tooLarge);
    const response = await fetch("https://cdn.jsdelivr.net" + base + encodePath(dir), {
      signal, cache:result.sha ? "default" : "no-store", credentials:"omit", referrerPolicy:"no-referrer", redirect:"error"
    });
    if (!response.ok) throw new Error("jsDelivr could not list this public folder. Check the ref or retry GitHub later.");
    if (!response.headers.get("content-type")?.includes("text/html")) throw new Error(unsupported);
    const reader = response.body.getReader();
    let count = 0;
    const parts = [];
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > 4 * 1024 * 1024) {
        await reader.cancel();
        throw new Error(tooLarge);
      }
      parts.push(value);
    }
    const entries = parseListing(await new Blob(parts).text(), base + dir);
    cache.set(dir, entries);
    return entries;
  }

  for (const path of s.paths) {
    if (s.kind === "tree") {
      queue.add(path + "/");
      continue;
    }
    const parent = path.slice(0, path.lastIndexOf("/") + 1);
    const entries = await list(parent);
    const name = path.slice(parent.length);
    if (!entries.has(name)) throw new Error("Not found in the cached listing: " + path);
    if (entries.get(name)) queue.add(path + "/");
    else add(path);
  }
  for (const dir of queue) {
    for (const [name, folder] of await list(dir)) {
      if (folder) queue.add(dir + name + "/");
      else add(dir + name);
      if (queue.size > 64) throw new Error(tooLarge);
    }
  }
  if (!result.files.length) throw new Error(unsupported);
  return result;
}
