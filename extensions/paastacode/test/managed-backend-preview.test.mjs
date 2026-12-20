import test from "node:test";
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mkdtemp,realpath,mkdir,writeFile,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname,basename} from "node:path";
import {createManagedBackendPreview} from "../src/managed-backend-preview.mjs";

const python=process.env.PAASTA_TEST_PYTHON;
const shim=String.raw`
import asyncio,http.server
class Config:
    def __init__(self,app,**kw):
        assert kw["host"]=="127.0.0.1" and kw["workers"]==1 and not kw["reload"]
        self.app=app
class Server:
    def __init__(self,config): self.config=config
    def run(self,sockets):
        assert len(sockets)==1 and sockets[0].getsockname()[0]=="127.0.0.1"
        app=self.config.app
        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self,*a): pass
            def do_GET(self):
                async def receive():return {"type":"http.request","body":b""}
                async def send(ev):
                    if ev["type"]=="http.response.start":
                        self.send_response(ev["status"])
                        for k,v in ev["headers"]:self.send_header(k.decode(),v.decode())
                        self.end_headers()
                    if ev["type"]=="http.response.body":self.wfile.write(ev.get("body",b""))
                asyncio.run(app({"type":"http","path":self.path},receive,send))
        web=http.server.HTTPServer(sockets[0].getsockname(),Handler,bind_and_activate=False)
        web.socket.close();web.socket=sockets[0]
        web.serve_forever()
`;
const valid=String.raw`
import os
assert "PASTA_SYNTHETIC_SECRET" not in os.environ
async def app(scope,receive,send):
    path=scope["path"]
    if path=="/":
        await send({"type":"http.response.start","status":200,"headers":[(b"content-type",b"text/html")]})
        await send({"type":"http.response.body","body":b"<h1>Owned backend fixture</h1>"})
        return
    await send({"type":"http.response.start","status":200,"headers":[(b"content-type",b"application/json")]})
    await send({"type":"http.response.body","body":b'{"ok":true,"private":"not exported"}'})
`;
test("Windows approved ASGI recipe starts one owned child, proves actual HTTP, sanitizes env and stops only the match",{skip:!python||process.platform!=="win32",timeout:35000},async t=>{
 const base=await realpath(tmpdir()),workspace=await realpath(await mkdtemp(join(base,"paasta-asgi-fixture-")));
 const manager=createManagedBackendPreview({startTimeoutMs:4000});
 t.after(async()=>{
   await manager.close();
   assert.equal(dirname(workspace),base);assert.match(basename(workspace),/^paasta-asgi-fixture-/);
   await rm(workspace,{recursive:true,force:true,maxRetries:5,retryDelay:120});
 });
 const root=join(workspace,".venv");
 await promisify(execFile)(python,["-I","-m","venv","--without-pip",root],{windowsHide:true,timeout:14000});
 await mkdir(join(root,"Lib","site-packages"),{recursive:true});
 await writeFile(join(root,"Lib","site-packages","uvicorn.py"),shim);
 const source=join(workspace,"server.py");await writeFile(source,valid);
 const scope={workspace,owner:"fixture",revision:1,session:"ses_Scoped",current:()=>true};
 const wrong={...scope,session:"ses_Other"};
 let review=await manager.preview(scope);
 assert.equal(review.code,"backend-preview-review");
 assert.match(review.command,/python\.exe.* -I -B -c/);assert.equal(review.entry,"server.py:app");
 assert.equal(manager.status(scope).code,"backend-preview-no-active");
 assert.equal((await manager.start(wrong,{ticket:review.ticket,confirmed:true})).code,"backend-preview-review-unavailable");
 assert.equal((await manager.start(scope,{ticket:review.ticket,confirmed:false})).code,"backend-preview-approval-required");
 await writeFile(source,valid+"\n");
 assert.equal((await manager.start(scope,{ticket:review.ticket,confirmed:true})).code,"backend-preview-recipe-changed");
 await writeFile(source,valid);
 review=await manager.preview(scope);
 process.env.PASTA_SYNTHETIC_SECRET="never-pass-this";
 let ready;
 try{ready=await manager.start(scope,{ticket:review.ticket,confirmed:true});}
 finally{delete process.env.PASTA_SYNTHETIC_SECRET;}
 assert.equal(ready.code,"backend-preview-ready",JSON.stringify(ready));
 assert.match(ready.url,/^http:\/\/127\.0\.0\.1:[0-9]{4,5}\/$/);
 assert.equal(await (await fetch(ready.url)).text(),"<h1>Owned backend fixture</h1>");
 assert.deepEqual(manager.status(wrong),{code:"backend-preview-no-active"});
 assert.deepEqual(await manager.health(scope),{code:"backend-preview-healthy",owned:true,httpReady:true});
 assert.deepEqual(await manager.health(wrong),{code:"backend-preview-no-active",owned:false});
 assert.equal((await manager.stop(wrong)).code,"backend-preview-no-active");
 assert.equal((await manager.stop(scope)).code,"backend-preview-stopped");
 await assert.rejects(fetch(ready.url));
 assert.equal((await manager.start(scope,{ticket:review.ticket,confirmed:true})).code,"backend-preview-review-unavailable");
 await writeFile(source,valid.replace('"ok":true','"ok":false'));
 review=await manager.preview(scope);
 assert.equal((await manager.start(scope,{ticket:review.ticket,confirmed:true})).code,"backend-preview-not-ready");
 assert.equal(manager.status(scope).code,"backend-preview-no-active");
});