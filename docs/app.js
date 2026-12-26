import {direct, publicListing, resolveFiles} from "./listing.js?v=ref-v1";
import {selection, command, plan, download, commitId, pinnedRef, IndexUnavailable} from "./selection.js?v=ref-v1";
import {zip} from "./zip.js";

if (location.protocol === "http:" && location.hostname === "gitsub.ruikang.wang") {
  location.replace("https://gitsub.ruikang.wang/");
}

const $ = id => document.getElementById(id);
const selected = () => selection($("source").value, $("paths").value, $("ref").value);
const size = bytes => bytes < 1024 ? bytes + " B" : bytes < 1048576
  ? (bytes / 1024).toFixed(1) + " KiB" : (bytes / 1048576).toFixed(1) + " MiB";
let current, job, backupSha, retryAt, retryTimer;

function showBackup(e) {
  const s = selected();
  backupSha = e.sha || commitId(s.ref);
  $("backup").hidden = false;
  $("backupRepo").textContent = s.slug;
  $("backupVersion").textContent = backupSha
    ? "Using commit " + backupSha.slice(0, 9) + " for the listing and files."
    : "The cached listing may miss recent changes.";
  $("pin").hidden = !!backupSha;
  $("history").href = "https://github.com/" + s.slug + "/commits/" + encodeURIComponent(s.ref || "HEAD") + "/";
  retryAt = e.reset;
  $("retry").hidden = !retryAt || !!backupSha;
  if (retryAt) $("retry").textContent = "Retry GitHub at " + new Date(retryAt).toLocaleTimeString();
}

function message(text, error = false) {
  $("status").textContent = text;
  $("status").dataset.error = String(error);
}

function refreshCommand() {
  $("copy").textContent = "Copy";
  try {
    $("command").textContent = command(selected(), $("mode").value, $("output").value, $("shell").value);
    $("copy").disabled = false;
  } catch (e) {
    $("command").textContent = e.message;
    $("copy").disabled = true;
  }
}

function busy(active) {
  $("go").disabled = $("save").disabled = active;
  $("cancel").hidden = !active;
}

function stop() {
  clearTimeout(retryTimer);
  job?.abort();
  job = undefined;
  busy(false);
}

function reset() {
  stop();
  current = backupSha = retryAt = undefined;
  $("permalink").value = "";
  $("pin").open = false;
  $("preview").hidden = true;
  $("backup").hidden = true;
  $("provenance").textContent = "";
  $("go").textContent = /\/blob\//.test($("source").value) ? "Download file" : "Preview files";
  $("files").replaceChildren();
  message("");
  refreshCommand();
}

async function task(work) {
  if (job) return;
  const controller = new AbortController();
  job = controller;
  busy(true);
  const timer = setTimeout(() => {
    if (job === controller) {
      stop();
      message("Timed out. Try again or use the local command.", true);
    }
  }, 120000);
  try {
    await work(controller.signal);
  } catch (e) {
    if (job === controller) {
      controller.abort();
      message(e instanceof TypeError ? "Could not reach the file source. Check your connection or try later." : e.message, true);
      if (e instanceof IndexUnavailable) {
        showBackup(e);
      }
    }
  } finally {
    clearTimeout(timer);
    if (job === controller) {
      job = undefined;
      busy(false);
    }
  }
}

function render(snapshot) {
  const {files, bytes, slug, sha} = snapshot;
  $("stats").textContent = files.length + (files.length === 1 ? " file" : " files") + (bytes == null ? "" : ", " + size(bytes));
  const origin = snapshot.source === "jsDelivr" ? "Directory listing from jsDelivr." : "Direct from GitHub.";
  $("provenance").textContent = !snapshot.source ? "Files will be verified against this commit on download."
    : origin + (sha ? " Pinned to this commit." : " The latest commit could not be confirmed. Files may be cached or change between requests.")
      + " No file ID checks.";
  $("revision").textContent = slug + " @ " + (sha ? sha.slice(0, 9) : snapshot.ref);
  $("revision").href = "https://github.com/" + slug + (sha ? "/commit/" + sha : "");
  $("files").replaceChildren(...files.map(file => {
    const li = document.createElement("li");
    li.textContent = file.path;
    const count = document.createElement("span");
    count.textContent = file.size == null ? "" : size(file.size);
    li.append(count);
    return li;
  }));
  $("save").textContent = snapshot.single ? "Download file" : "Download ZIP";
  $("preview").hidden = false;
}

function preview(source) {
  let pin = source === "files" ? backupSha : undefined;
  if (source === "backup") {
    try { pin = backupSha || pinnedRef(selected().slug, $("permalink").value); }
    catch (e) { message(e.message, true); return; }
  }
  reset();
  task(async signal => {
    const s = selected();
    let result;
    if (s.kind === "blob" || source === "files") {
      if (source === "files") result = direct(pin ? {...s, ref:pin} : s);
      else {
        message("Checking the latest commit on GitHub…");
        result = await resolveFiles(s, signal);
      }
    } else {
      message(source === "backup" ? "Reading public directories from jsDelivr…" : "Reading the file list from GitHub…");
      if (source === "backup") {
        try { result = await publicListing(pin ? {...s, ref:pin} : s, signal); }
        catch (e) {
          if (!signal.aborted) showBackup({sha:pin});
          throw e;
        }
      } else result = await plan(s, signal);
    }
    signal.throwIfAborted();
    result.single = result.files.length === 1 && result.files[0].path === s.paths[0] && s.paths.length === 1;
    current = result;
    render(result);
    message("");
    if (result.source === "raw") await save(result, signal);
  });
}

$("tool").addEventListener("submit", event => {
  event.preventDefault();
  if (document.activeElement === $("permalink")) return preview("backup");
  if (!/\/(tree|blob)\//.test($("source").value)) $("options").open = true;
  preview("github");
});
$("tryBackup").addEventListener("click", () => preview("backup"));
$("retry").addEventListener("click", () => {
  const delay = Math.max(0, retryAt - Date.now() + 1000);
  $("backup").hidden = true;
  busy(true);
  message("Waiting to retry GitHub once at " + new Date(retryAt).toLocaleTimeString() + ". Keep this tab open.");
  retryTimer = setTimeout(() => preview("github"), delay);
});
$("onlyFiles").addEventListener("click", () => preview("files"));
$("save").addEventListener("click", () => task(signal => save(current, signal)));

async function save(snapshot, signal) {
  if (!snapshot) return;
  const progress = done => message((snapshot.source ? "Fetched " : "Verified ") + done + " of " + snapshot.files.length + " files");
  progress(0);
  const files = await download(snapshot, signal, progress);
  signal.throwIfAborted();
  message("Preparing download…");
  const blob = snapshot.single ? new Blob([files[0].data], {type:"application/octet-stream"}) : await zip(files, signal);
  signal.throwIfAborted();
  const name = snapshot.single ? files[0].path.split("/").pop() : snapshot.slug.split("/")[1] + (snapshot.sha ? "-" + snapshot.sha.slice(0, 9) : "-files") + ".zip";
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  message("Sent " + name + " to your browser.");
}

$("cancel").addEventListener("click", () => { stop(); message("Cancelled."); });
for (const id of ["source", "paths", "ref"]) $(id).addEventListener("input", reset);
for (const id of ["mode", "shell", "output"]) $(id).addEventListener("input", refreshCommand);
$("copy").addEventListener("click", async () => {
  const text = $("command").textContent;
  try {
    await navigator.clipboard.writeText(text);
    if (text === $("command").textContent) $("copy").textContent = "Copied";
  } catch {
    window.getSelection().selectAllChildren($("command"));
    $("copy").textContent = "Copy manually";
  }
});

for (const id of ["folder", "file", "multi"]) {
  $(id).addEventListener("click", () => {
    const base = "https://github.com/Thankyou-Cheems/Gitsub";
    $("source").value = base + ({folder:"/tree/main/pkg/gitsub", file:"/blob/main/README.md", multi:""})[id];
    $("paths").value = id === "multi" ? "README.md\npkg/gitsub" : "";
    $("ref").value = "";
    $("options").open = id === "multi";
    $("mode").value = "get";
    reset();
    $("source").focus();
  });
}
refreshCommand();
