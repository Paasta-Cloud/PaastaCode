import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join} from "node:path";
import {createManagedProjectPreview} from "../src/managed-project-preview.mjs";

async function fixture(t,opts){
 const base=await realpath(tmpdir()),workspace=await mkdtemp(join(base,"paasta-managed-preview-"));
 const manager=createManagedProjectPreview(opts);
 t.after(async()=>{
   manager.close();
   assert.equal(dirname(workspace),base);assert.match(basename(workspace),/^paasta-managed-preview-/);
   await rm(workspace,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 });
 const make=async(parent="")=>{
   const dist=join(workspace,parent,"dist");
   await mkdir(join(dist,"assets"),{recursive:true});
   await writeFile(join(dist,"index.html"),'<script src="./assets/app.js"></script><h1>Preview</h1>');
   await writeFile(join(dist,"assets","app.js"),"console.log('owned fixture')");
   await writeFile(join(dist,"assets","app.js.map"),"source-map");
   await writeFile(join(dist,"assets",".private.js"),"private-fixture");
   await writeFile(join(dist,"design.json"),"config");
   await writeFile(join(workspace,"secret.txt"),"workspace-only");
 };
 return {make,manager,workspace,request:{workspace,sessionId:"ses_fixture",scopeCurrent:()=>true,signal:new AbortController().signal}};
}
test("a real fixed loopback preview requires consent, then serves bounded build assets only",async(t)=>{
 const {make,manager,request}=await fixture(t);await make();
 let respond,show;const seen=new Promise(resolve=>show=resolve),choice=new Promise(resolve=>respond=resolve);
 const pending=manager.prepare({...request,approve:opts=>{assert.equal(opts.recipe,"static-dist");assert.equal(opts.sessionId,"ses_fixture");show();return choice;}});
 await seen;
 assert.equal((await manager.prepare({...request,approve:()=>assert.fail()})).code,"project-preview-busy");
 respond(false);assert.deepEqual(await pending,{code:"project-preview-denied"});
 const ready=await manager.prepare({...request,approve:()=>true});
 assert.equal(ready.code,"project-preview-ready");
 const addr=new URL(ready.url);assert.equal(addr.hostname,"127.0.0.1");assert.ok(Number(addr.port)>0);
 const open=await fetch(addr);
 assert.match(open.headers.get("content-security-policy"),/connect-src 'none'/);
 assert.match(await open.text(),/<h1>Preview<\/h1>/);
 const cookie=open.headers.get("set-cookie").split(";")[0];
 const relative=new URL("./assets/app.js",addr);
 assert.equal((await fetch(relative)).status,404);
 assert.match(await (await fetch(relative,{headers:{cookie}})).text(),/owned fixture/);
 const asset=new URL("/assets/app.js",addr);
 assert.equal((await fetch(asset)).status,404);
 assert.match(await (await fetch(asset,{headers:{cookie}})).text(),/owned fixture/);
 assert.equal((await fetch(asset,{headers:{cookie,"sec-fetch-site":"cross-site"}})).status,404);
 for(const path of ["/assets/app.js.map","/assets/.private.js","/design.json","/secret.txt"]){
   assert.equal((await fetch(new URL(path,addr),{headers:{cookie}})).status,404);
 }
 manager.close();
 await assert.rejects(fetch(addr));
});

test("unknown recipes, revoked scope and expired preview never leave a service",async(t)=>{
 const {make,manager,request}=await fixture(t,{ttlMs:100});
 assert.equal((await manager.prepare({...request,approve:()=>assert.fail("no preview recipe")})).code,"project-preview-unavailable");
 await make();
 let fresh=true;
 assert.equal((await manager.prepare({...request,scopeCurrent:()=>fresh,approve:()=>{fresh=false;return true;}})).code,"project-preview-cancelled");
 const ready=await manager.prepare({...request,approve:()=>true});
 assert.equal(ready.code,"project-preview-ready");
 await new Promise(resolve=>setTimeout(resolve,200));
 await assert.rejects(fetch(ready.url));
});

test("nested built frontends are detected, conflicting builds require an explicit choice",async(t)=>{
 for(const parent of ["web","frontend"]){
   await t.test(parent,async(t)=>{
     const {make,manager,request}=await fixture(t);await make(parent);
     const ready=await manager.prepare({...request,approve:()=>true});
     assert.equal(ready.code,"project-preview-ready");
     assert.equal((await fetch(ready.url)).status,200);
     await make();
     assert.deepEqual(await manager.prepare({...request,approve:()=>assert.fail("ambiguous projects must not launch")}),{code:"project-preview-ambiguous"});
   });
 }
});

test("reuse is limited to the exact build and owned session",async(t)=>{
 const {make,manager,request,workspace}=await fixture(t);await make();
 const ready=options=>manager.prepare({...request,approve:()=>true,...options});
 const a=await ready();assert.equal(a.code,"project-preview-ready");
 assert.equal((await ready()).url,a.url);
 await writeFile(join(workspace,"dist","assets","app.js"),"console.log('changed build')");
 const b=await ready();assert.notEqual(b.url,a.url);await assert.rejects(fetch(a.url));
 const c=await ready({sessionId:"ses_other"});assert.notEqual(c.url,b.url);await assert.rejects(fetch(b.url));
});
