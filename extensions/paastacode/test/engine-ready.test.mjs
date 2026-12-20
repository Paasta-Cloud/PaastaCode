import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import {engineReadyUrl,waitForEngineReady} from "../src/engine-ready.mjs";

const child=()=>Object.assign(new EventEmitter(),{stdout:new PassThrough(),exitCode:null,signalCode:null});
test("readiness accepts current and next engine loopback banners only",()=>{
 for(const line of ["opencode server listening on http://127.0.0.1:5789","server listening on http://127.0.0.1:5789/\r"])assert.equal(engineReadyUrl(line),"http://127.0.0.1:5789");
 for(const bad of ["tool returned http://127.0.0.1:5789","log: opencode server listening on http://127.0.0.1:5789","server listening on https://127.0.0.1:5789","server listening on http://0.0.0.0:5789","server listening on http://127.0.0.1:0","server listening on http://127.0.0.1:65536","server listening on http://127.0.0.1:5789/path"])assert.equal(engineReadyUrl(bad),null);
});
test("fragments, long noisy lines and later log URLs cannot alter the accepted port",async()=>{
 const p=child(),pending=waitForEngineReady(p,{timeout:100});
 p.stdout.write("noise http://127.0.0.1:4321\n"+"x".repeat(9000));
 p.stdout.write("server listening on http://127.0.0.1:4444\n");
 p.stdout.write("opencode server listening on http://127.0.0.1:61");
 p.stdout.write("23/\r\nserver listening on http://127.0.0.1:7000\n");
 assert.equal(await pending,"http://127.0.0.1:6123");
 assert.equal(p.stdout.listenerCount("data"),0);
});
test("exit and timeout fail closed with bounded, non-sensitive errors",async()=>{
 const p=child(),exited=waitForEngineReady(p);
 p.emit("exit",1);
 await assert.rejects(exited,{code:"engine-exited"});
 const t=child();
 await assert.rejects(waitForEngineReady(t,{timeout:5}),{code:"engine-timeout"});
 assert.equal(t.stdout.listenerCount("data"),0);
});
