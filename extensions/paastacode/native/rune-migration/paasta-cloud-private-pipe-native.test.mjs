import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PassThrough} from "node:stream";
import {spawnSync} from "node:child_process";
import {attachOptionalCloudProjectsPipe} from "./inspect-paasta-cloud-private-pipe.mjs";
import {inspectPaastaCloudProjects} from "./inspect-paasta-native-cloud-projects.mjs";

const root=new URL("../../",import.meta.url);
const stage=process.env.PAASTA_CLOUD_NATIVE_PIPE_STAGE;
const fmt=process.env.PAASTA_NATIVE_PAGES_RUSTFMT;
const prefix="PAASTA-RUNE-PANEL/1 ";
const source=await readFile(new URL("src/rune-native-panel-stdio.mjs",root),"utf8");
const scratch=attachOptionalCloudProjectsPipe(source).replace('"./rune-cloud-panel-reader.mjs"',
 JSON.stringify(new URL("src/rune-cloud-panel-reader.mjs",root).href));
const {bindRuneNativePanelStdio}=await import("data:text/javascript;base64,"+Buffer.from(scratch).toString("base64"));
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function pipes(opts={}){
 const fromChild=new PassThrough(),toChild=new PassThrough(),received=[];
 let setup=0;
 const broker={begin:async()=>{setup++;return{};},openAuthorization:async()=>{setup++;return{};},
   poll:async()=>{setup++;return{};},enableSubscription:async()=>{setup++;return{};},close(){}};
 toChild.on("data",chunk=>received.push(JSON.parse(chunk.toString("utf8").slice(prefix.length))));
 const host=bindRuneNativePanelStdio({fromChild,toChild,broker,isCurrent:()=>true,readAccount:async()=>null,...opts});
 const send=(seq,fields={})=>fromChild.write(prefix+JSON.stringify({seq,token:received[0].token,command:"cloud-snapshot",...fields})+"\n");
 return {received,send,actions:()=>setup,close:host.close};
}
test("Cloud is absent unless both explicit fixture approval and private verified-reader callback are present; no dispatch side effects",async()=>{
 let calls=0;
 for(const options of [{},{approvedCloudProjects:true},{readCloudProjects:async()=>{calls++;}}]){
  const p=pipes(options);
  try{
   assert.equal(p.received[0].cloudProjectsRead,undefined);
   p.send(1);await flush();
   assert.equal(p.received.length,1);assert.equal(calls,0);assert.equal(p.actions(),0);
   p.send(1,{command:"snapshot"});await flush();
   assert.equal(p.received[1].state,"account-unavailable");
  }finally{p.close();}
 }
});
test("private enabled Cloud command is one-shot per sequence and returns only bounded project count, including zero",async()=>{
 let calls=0;
 const p=pipes({approvedCloudProjects:true,readCloudProjects:async ({confirmed,signal})=>{
  assert.equal(confirmed,true);assert.equal(signal.aborted,false);calls++;
  return {state:"ready",cloud:{access:"ready",projectCount:0,deploymentCount:47,names:["hidden"]}};
 }});
 try{
  assert.equal(p.received[0].cloudProjectsRead,true);
  for(const invalid of [{project:"other"},{token:"Q".repeat(43)},{command:"cloud-deploy"},{command:"cloud-open"}])p.send(1,invalid);
  await flush();assert.equal(calls,0);
  p.send(1);await flush();p.send(1);await flush();
  assert.deepEqual(p.received[1],{seq:1,state:"cloud-ready",cloud:{access:"ready",projectCount:0}});
  assert.equal(calls,1);assert.equal(p.actions(),0);
 }finally{p.close();}
});
test("stale owning window and close during read prevent a count or later actions",async()=>{
 for(const close of [false,true]){
  let allowed=true,resolve,started,signal;
  const reading=new Promise(done=>{resolve=done;});
  const begun=new Promise(done=>{started=done;});
  const p=pipes({approvedCloudProjects:true,isCurrent:()=>allowed,readCloudProjects:async ctx=>{
    signal=ctx.signal;started();return reading;
  }});
  p.send(1);await begun;
  if(close)p.close();else allowed=false;
  resolve({state:"ready",cloud:{access:"ready",projectCount:3}});await flush();
  assert.equal(p.received.length,1);assert.equal(signal.aborted,true);assert.equal(p.actions(),0);
  p.close();
 }
});
test("native exact-source dry run keeps Cloud refresh explicit, expires and discards stale counts, Rust parses", {skip:!stage||!fmt}, async()=>{
 const p=await inspectPaastaCloudProjects(stage);
 assert.equal(p.result.applied,false);
 const {source:s}=p;
 assert.match(s.worker,/if matches!\(action,Action::RefreshCloudProjects\)/);
 assert.match(s.worker,/data.len\(\)!=2/);
 assert.match(s.worker,/n>100/);
 assert.match(s.control,/paasta_page\(s\)!=regions::PaastaPage::Cloud/);
 assert.match(s.control,/std::mem::take\(&mut p.cloud_waiting\) && viewing_cloud/);
 assert.match(s.control,/p.cloud_until.is_some_and\(\|at\| at<=now\)/);
 assert.match(s.control,/deployment_count:None/);
 assert.match(s.regions,/\.on_press\(crate::paasta_panel::request_cloud_projects\)/);
 for(const [key,input] of Object.entries(s)){
    const r=spawnSync(fmt,["--edition","2024","--emit","stdout","--config","skip_children=true"],{input,encoding:"utf8",maxBuffer:2**21});
    assert.equal(r.status,0,key+": "+(r.error||r.stderr||""));
 }
});
