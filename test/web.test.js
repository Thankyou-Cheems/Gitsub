import test from "node:test";
import assert from "node:assert/strict";
import {selection, command, plan, download} from "../docs/selection.js";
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
