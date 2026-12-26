import test from "node:test";
import assert from "node:assert/strict";
import {direct, parseListing, publicListing, resolveFiles} from "../docs/listing.js";
import {selection, command, plan, download, pinnedRef, limits, IndexUnavailable} from "../docs/selection.js";
import {zip} from "../docs/zip.js";
import {createHash} from "node:crypto";

const base = "https://github.com/o/r";
const commit = "a".repeat(40);
const body = "example\n";
const sha = createHash("sha1").update("blob 8\0" + body).digest("hex");
const file = {path:"file name", mode:"100644", type:"blob", size:8, sha};
const dir = {path:"src",mode:"040000",type:"tree",sha:"bbb"};
const responses = {
  "/commits?per_page=1&sha=dev": [{sha:commit, commit:{tree:{sha:"aaa"}}}],
  "/git/trees/aaa": {tree:[dir,file]},
  "/git/trees/bbb?recursive=1": {tree:[file]},
  "/git/trees/bbb": {tree:[file]},
};

function mock(t, changes={}, raw=body) {
  const requests = [];
  t.mock.method(globalThis,"fetch", async (url, options) => {
    assert.equal(options.credentials, "omit");
    requests.push(url);
    if (url.startsWith("https://raw.githubusercontent.com/o/r/" + commit + "/")) return new Response(raw);
    const key = url.replace("https://api.github.com/repos/o/r","");
    const value = changes[key] ?? responses[key];
    if (!value) throw new Error("Unexpected URL " + url);
    return typeof value === "number" ? new Response("",{status:value}) : Response.json(value);
  });
  return requests;
}

test("decodes paths once, keeps root files and accepts slash refs", () => {
  assert.deepEqual(selection(base + "/blob/dev/file%20name#L1"),{slug:"o/r",ref:"dev",paths:["file name"],kind:"blob"});
  assert.equal(selection(base + "/tree/f%2Fnew/abc").ref,"f/new");
  assert.deepEqual(selection(base + "/tree/f/new/abc","","f/new").paths,["abc"]);
  assert.deepEqual(selection("o/r","dir one\nsrc\ndir one").paths,["dir one","src"]);
  for (const bad of ["https://github.com.evil.org/o/r/tree/dev/x","https://a@github.com/o/r/tree/dev/x",base+"/tree/a/%2e%2e/p",base+"/tree/dev/%2Ftest",base+"/tree/dev/a%00b",base+"/tree/dev/%5Ctest"]) {
    assert.throws(()=>selection(bad));
  }
});

test("quotes shell arguments and stops option parsing", () => {
  const s=selection("o/r","-bad\na'b\nx;y","dev");
  assert.equal(command(s,"get","local dir","pwsh"),"gitsub get -b dev -o 'local dir' -- o/r -bad 'a''b' 'x;y'");
  assert.equal(command(s,"get","","sh"),"gitsub get -b dev -- o/r -bad 'a'\\''b' 'x;y'");
  assert.throws(()=>command(selection("o/r","a’b"),"get","","pwsh"));
  assert.throws(()=>command(selection(base+"/blob/dev/a"),"clone","","sh"));
});

test("one revision, no unrelated downloads and no duplicates", async t => {
  const requests=mock(t);
  const result=await plan(selection("o/r","src\nsrc/file name","dev"));
  assert.equal(result.bytes,8);
  assert.equal(result.files.length,1);
  assert.equal(requests.length,4);
  const files=await download(result,t.signal,()=>{});
  assert.equal(requests.at(-1),"https://raw.githubusercontent.com/o/r/"+commit+"/src/file%20name");
  const data=Buffer.from(await (await zip(files,t.signal)).arrayBuffer());
  assert.equal(data.readUInt32LE(0),0x04034b50);
  assert.equal(data.readUInt16LE(data.length-12),1);
  assert.ok(data.includes(Buffer.from("src/file name")));
});

for(const [name,root,re] of [
  ["truncated",{truncated:true},/truncated/],
  ["wrong path",{tree:[]},/Path not found/],
  ["submodule",{tree:[{...dir,type:"commit",mode:"160000"}]},/submodule/],
  ["oversize",{tree:[{...file,path:"src",size:67108865}]},/64 MiB/],
  ["rate limit",403,/rate limit/]
]) test(name,async t=>{
  mock(t,{"/git/trees/aaa":root});
  await assert.rejects(plan(selection("o/r","src","dev")),re);
});

test("content mismatch prevents saving",async t=>{
  mock(t,{},"Example\n");
  const spec=await plan(selection(base+"/blob/dev/file%20name"));
  await assert.rejects(download(spec,t.signal,()=>{}),/mismatch/);
});

function listing(...paths) {
  return "<table><tbody>" + paths.map(path =>
    '<tr><td><a rel="nofollow" href="' + path + '">entry</a></td></tr>'
  ).join("") + "</tbody></table>";
}

test("a blob URL or a file list goes only to GitHub raw", async t => {
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    urls.push(url);
    assert.equal(opts.credentials,"omit");
    return new Response(body);
  });
  const one = direct(selection(base + "/blob/dev/a%20b#L2"));
  const many = direct(selection("o/r", "file.md\npkg/x"));
  const results = await download(one, t.signal, () => {});
  assert.equal(new TextDecoder().decode(results[0].data), body);
  await download(many, t.signal, () => {});
  assert.deepEqual(urls, ["dev/a%20b","HEAD/file.md","HEAD/pkg/x"].map(p =>
    "https://raw.githubusercontent.com/o/r/" + p));
});

test("rate limit stops at GitHub until the separate directory action", async t => {
  const calls = [];
  const prefix = "/gh/o/r@dev/";
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push(url);
    const {hostname, pathname} = new URL(url);
    if (hostname === "api.github.com") return new Response("",{status:429});
    if (hostname === "raw.githubusercontent.com") return new Response(body);
    assert.equal(hostname,"cdn.jsdelivr.net");
    assert.equal(opts.credentials,"omit");
    assert.equal(opts.referrerPolicy,"no-referrer");
    const contents = {
      "": ["src/","file.md","src-old/"],
      "src/": ["src/a%20b","src/nested/"],
      "src/nested/": ["src/nested/readme"],
    }[pathname.slice(prefix.length)];
    return new Response(listing(...contents.map(x => prefix+x)), {headers:{"content-type":"text/html"}});
  });
  const s = selection("o/r","src\nfile.md\nsrc/a b","dev");
  await assert.rejects(plan(s,t.signal),IndexUnavailable);
  assert.equal(calls.length,1);
  const manifest = await publicListing(s,t.signal);
  assert.equal(calls.length,4);
  assert.deepEqual(manifest.files.map(f => f.path).sort(),["file.md","src/a b","src/nested/readme"]);
  const files = await download(manifest,t.signal,()=>{});
  assert.equal(files.length,3);
  assert.ok(calls.slice(4).every(url=>url.startsWith("https://raw.githubusercontent.com/o/r/dev/")));
});

test("rejects changed markup, duplicate, external and escaped directory links", () => {
  const prefix = "/gh/o/r@main/src/";
  for (const child of ["../etc","%2e%2e","%2fhidden","foo/bar","a%5Cb"]) {
    assert.throws(()=>parseListing(listing(prefix+child), prefix));
  }
  for (const html of ["<b>404</b>",listing("https://other.example/x"),listing(prefix+"a",prefix+"a"),listing(prefix+"a").replace('href','x')]) {
    assert.throws(()=>parseListing(html,prefix));
  }
  assert.throws(()=>direct(selection("o/r","README\nReadme")));
});

test("unknown sizes still share the byte limit", async t => {
  const before = limits.bytes;
  t.after(()=>{limits.bytes=before;});
  limits.bytes = 10;
  t.mock.method(globalThis,"fetch",async()=>new Response(body));
  await assert.rejects(download(direct(selection("o/r","a\nb")),t.signal,()=>{}),/64 MiB/);
});

test("an interrupted response or unavailable file rejects the selection",async t=>{
  const spec = direct(selection("o/r","a\nb"));
  t.mock.method(globalThis,"fetch", async url => url.endsWith("/a") ? new Response(body) :
    new Response(new ReadableStream({start(c){c.error(new Error("interrupted"));}})));
  await assert.rejects(download(spec,t.signal,()=>{}),/interrupted/);
});

test("a new selection refreshes the ref, an existing selection keeps its revision", async t => {
  const next = "b".repeat(40);
  const tips = [commit,next];
  const raw = [];
  t.mock.method(globalThis,"fetch",async (url,opts) => {
    if (url.startsWith("https://api.github.com/")) {
      assert.equal(opts.cache,"no-store");
      assert.equal(new URL(url).searchParams.get("sha"),"feature/x");
      return Response.json([{sha:tips.shift(),commit:{tree:{sha:"aaa"}}}]);
    }
    raw.push(url);
    return new Response(body);
  });
  const s = selection("o/r","a\nb","feature/x");
  const first = await resolveFiles(s,t.signal);
  assert.equal((await resolveFiles(s,t.signal)).sha,next);
  await download(first,t.signal,()=>{});
  assert.deepEqual(raw, ["a","b"].map(name=>"https://raw.githubusercontent.com/o/r/"+commit+"/"+name));
});

test("GitHub tree rate limit keeps the commit for jsDelivr and raw files", async t => {
  const prefix = "/gh/o/r@" + commit + "/";
  const reset = Math.floor(Date.now()/1000)+120;
  t.mock.method(globalThis,"fetch",async url=>{
    if (url.endsWith("/commits?per_page=1")) return Response.json(responses["/commits?per_page=1&sha=dev"]);
    if (url.endsWith("/git/trees/aaa")) return new Response("",{status:403,
      headers:{"x-ratelimit-remaining":"0","x-ratelimit-reset":String(reset)}});
    if (url === "https://cdn.jsdelivr.net"+prefix+"src/") {
      return new Response(listing(prefix+"src/a"),{headers:{"content-type":"text/html"}});
    }
    assert.equal(url,"https://raw.githubusercontent.com/o/r/"+commit+"/src/a");
    return new Response(body);
  });
  const s = selection("o/r","src");
  const failure = await plan(s,t.signal).catch(e=>e);
  assert.equal(failure.sha,commit);
  assert.equal(failure.reset,reset*1000);
  const result = await publicListing({...s,kind:"tree",ref:failure.sha},t.signal);
  assert.equal(result.sha,commit);
  await download(result,t.signal,()=>{});
});

test("existing commit links skip the lookup and cannot switch repositories",async t=>{
  const id = pinnedRef("o/r",base+"/commit/"+commit+"?x");
  assert.equal(id,commit);
  assert.equal(pinnedRef("o/r",base+"/blob/"+commit+"/a#L3"),commit);
  for (const value of [base+"/commit/"+commit+"0",base+"/commit/main","https://github.com/o/q/commit/"+commit,
    base.replace("github.com","github.com.example")+"/commit/"+commit]) {
    assert.throws(()=>pinnedRef("o/r",value));
  }
  const requests=mock(t,{["/git/trees/"+commit]:responses["/git/trees/aaa"]});
  assert.equal((await resolveFiles(selection("o/r","a",id),t.signal)).sha,commit);
  assert.equal(requests.length,0);
  const result=await plan(selection("o/r","src",id),t.signal);
  assert.equal(result.sha,commit);
  assert.equal(requests.length,2);
});

test("rate limits leave direct file downloads available, cancellation stops them", async t => {
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    assert.equal(opts.cache,"no-store");
    if (url.includes("api.github.com")) return new Response("",{status:429});
    assert.equal(url,"https://raw.githubusercontent.com/o/r/HEAD/a");
    return new Response(body);
  });
  const s=selection("o/r","a");
  const result=await resolveFiles(s,t.signal);
  assert.equal(result.sha,undefined);
  await download(result,t.signal,()=>{});
  await assert.rejects(resolveFiles(s,AbortSignal.abort()),{name:"AbortError"});
});
