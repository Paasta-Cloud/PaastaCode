import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {attachDesktop,routinePreviewTask,runRoutinePreview} from "../desktop/agent-control.cjs";
const url="http://127.0.0.1:8081/approved",snapshot={url,origin:new URL(url).origin,tab:"fixture",revision:1,selectionRevision:1};
const base={previewScope:"ses_fixture",target:"",id:"id"};
const task=(action,target="")=>({...base,action,target});

test("routine scope excludes fresh navigation, secrets, content inspection and system actions",()=>{
 assert.equal(routinePreviewTask(task("open",url),snapshot),"reveal");
 assert.equal(routinePreviewTask(task("layout"),snapshot),"layout");
 assert.equal(routinePreviewTask(task("outline"),snapshot),"outline-summary");
 assert.equal(routinePreviewTask(task("scroll","down"),snapshot),"scroll");
 for(const item of [task("open",url+"/delete"),task("open",url+"?token=1"),task("open",url+"#next"),
   task("open","http://127.0.0.1:8082/"),task("layout","selector"),task("outline","content"),task("scroll","left"),
   task("screenshot"),task("html"),task("click","Submit"),task("login"),task("minimize"),
   {...task("layout"),previewScope:"not-a-session"}])assert.equal(routinePreviewTask(item,snapshot),null);
 assert.equal(routinePreviewTask(task("outline"),{...snapshot,url:"https://preview.example:8443/path",origin:"https://preview.example:8443"}),null);
 assert.equal(routinePreviewTask(task("layout"),null),null);
});

test("automatic local operations recheck scope before handling, and never navigate on exact reveal",async()=>{
 function fixture(operation,extra={}){
  const events=[];
  const request=task(operation==="reveal"?"open":operation,operation==="reveal"?url:"");
  const pending=runRoutinePreview({task:request,operation,preview:snapshot,stopped:()=>false,window:{
    isMinimized:()=>false,isVisible:()=>true,focus:()=>events.push("focus"),webContents:{send:()=>events.push("reveal")}},
    workspaceBrowser:{
     reviewCurrent:(p,opts)=>{assert.equal(p,snapshot);events.push(opts?.visible===false?"initial-match":"match");return extra.stale!==events.length;},
     waitForReveal:async (id,{reviewPage})=>{assert.equal(id,snapshot.tab);assert.equal(reviewPage,url);events.push("ready");return true;},
     agent:async(op,target,page,id,p)=>{events.push(op);assert.equal(page,url);assert.equal(p,snapshot);assert.equal(id,snapshot.tab);return {checked:true};},
    },
    authorize:async scope=>{assert.equal(scope,base.previewScope);events.push("scope");if(extra.deny===events.length)throw Error("scope revoked")},
  });
  return {events,pending};
 }
 const refresh=fixture("reveal");assert.match((await refresh.pending).status,/No new navigation/);
 assert.deepEqual(refresh.events,["scope","initial-match","focus","reveal","ready","scope","match"]);
 const layout=fixture("layout");assert.deepEqual(await layout.pending,{checked:true});
 assert.deepEqual(layout.events,["scope","initial-match","focus","reveal","ready","scope","match","layout","scope","match"]);
 const revoked=fixture("layout",{deny:6});assert.match((await revoked.pending).error,/no longer authorized/);
 assert.ok(!revoked.events.includes("layout"));
 const after=fixture("layout",{deny:9});assert.match((await after.pending).error,/no longer authorized/);
 const stale=fixture("layout",{stale:7});assert.match((await stale.pending).error,/changed/);
 assert.ok(!stale.events.includes("layout"));
});

test("stale routine grants do not fall through to consent; fresh targets still ask",{timeout:3000},async()=>{
 const original=globalThis.fetch;
 try{
  for(const [operation,target,expected,current=url] of [["layout","",0],["open","https://fresh.invalid/",1],["outline","",1,"https://fresh.invalid/"]]){
   let called=0,observed;
   const pending=new Promise(resolve=>{observed=resolve;});
   globalThis.fetch=async (address,init)=>{
    if(address.endsWith("/next"))return Response.json({...task(operation,target)});
    const data=JSON.parse(init.body);
    assert.equal(data.check,undefined);observed(data.result);return Response.json({});
   };
   const window=new EventEmitter();
   const workspaceBrowser={action:()=>({manual:false}),current:()=>current,reviewSnapshot:()=>null};
   const detach=attachDesktop({window,workspace:"D:/fixture",service:{url:"http://127.0.0.1:8081",capability:"fixture"},
    workspaceBrowser,confirm:async()=>{called++;return {response:0};}});
   try{const actual=await pending;assert.match(actual.error,expected?/declined/:/preview changed/);assert.equal(called,expected);}
   finally{detach();}
  }
 }finally{globalThis.fetch=original;}
});
