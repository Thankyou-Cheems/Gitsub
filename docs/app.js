import {selection, command, plan, download} from "./selection.js";
import {zip} from "./zip.js";

if (location.protocol === "http:" && location.hostname === "gitsub.ruikang.wang") {
  location.replace("https://gitsub.ruikang.wang/");
}

const $ = id => document.getElementById(id);
const selected = () => selection($("source").value, $("paths").value, $("ref").value);
const size = bytes => bytes < 1024 ? bytes + " B" : bytes < 1048576
  ? (bytes / 1024).toFixed(1) + " KiB" : (bytes / 1048576).toFixed(1) + " MiB";
let current, job;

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
  job?.abort();
  job = undefined;
  busy(false);
}

function reset() {
  stop();
  current = undefined;
  $("preview").hidden = true;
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
      message(e instanceof TypeError ? "Could not reach GitHub. Check your connection or use the local command." : e.message, true);
      if (!$("copy").disabled) $("local").open = true;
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
  $("stats").textContent = files.length + (files.length === 1 ? " file, " : " files, ") + size(bytes);
  $("revision").textContent = slug + " @ " + sha.slice(0, 9);
  $("revision").href = "https://github.com/" + slug + "/commit/" + sha;
  $("files").replaceChildren(...files.map(file => {
    const li = document.createElement("li");
    li.textContent = file.path;
    const count = document.createElement("span");
    count.textContent = size(file.size);
    li.append(count);
    return li;
  }));
  $("save").textContent = snapshot.single ? "Download file" : "Download ZIP";
  $("preview").hidden = false;
}

$("tool").addEventListener("submit", event => {
  event.preventDefault();
  reset();
  task(async signal => {
    $("source").value = $("source").value.trim();
    if (!/\/(tree|blob)\//.test($("source").value)) $("options").open = true;
    const s = selected();
    message("Reading the file list from GitHub…");
    const result = await plan(s, signal);
    signal.throwIfAborted();
    result.single = result.files.length === 1 && result.files[0].path === s.paths[0] && s.paths.length === 1;
    current = result;
    render(result);
    message("");
  });
});

$("save").addEventListener("click", () => task(async signal => {
  const snapshot = current;
  if (!snapshot) return;
  const progress = done => message("Verified " + done + " of " + snapshot.files.length + " files");
  progress(0);
  const files = await download(snapshot, signal, progress);
  signal.throwIfAborted();
  message("Preparing download…");
  const blob = snapshot.single ? new Blob([files[0].data], {type:"application/octet-stream"}) : await zip(files, signal);
  signal.throwIfAborted();
  const name = snapshot.single ? files[0].path.split("/").pop() : snapshot.slug.split("/")[1] + "-" + snapshot.sha.slice(0, 9) + ".zip";
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  message("Sent " + name + " to your browser.");
}));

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
