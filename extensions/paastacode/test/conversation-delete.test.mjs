import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm,realpath} from "node:fs/promises";
import {join,dirname,basename} from "node:path";
import {tmpdir} from "node:os";
import {confirmedRemoval,leafFirst} from "../src/conversation-delete.mjs";

test("ambiguous delete probes absence once, and never replays a mutation",async()=>{
 const missing=Object.assign(new Error("not found"),{status:404});
 let calls=0;
 const remove=async()=>{calls++;throw Error("transport timeout");},isSuccess=v=>v===true;
 assert.equal((await confirmedRemoval({remove,isSuccess,read:async()=>{throw missing;}})).state,"removed");
 assert.equal((await confirmedRemoval({remove,isSuccess,read:async()=>({id:"still-here"})})).state,"uncertain");
 assert.equal((await confirmedRemoval({remove,isSuccess,read:async()=>{throw Error("not readable");}})).state,"uncertain");
 assert.equal(calls,3);
 assert.deepEqual(leafFirst([{id:"a"},{id:"b",parentID:"a"},{id:"c",parentID:"b"}]).map(x=>x.id),["c","b","a"]);
});

test("scoped management independently confirms successful, blocked, and missing conversations",async()=>{
 const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-delete-test-")));
 const workspace=join(root,"project");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"state");
 const {startServer}=await import("../src/server.mjs");
 const make=(id,title,more={})=>({id,title,directory:workspace,time:{updated:123},...more});
 const parent=make("ses_parent","parent");
 const child=make("ses_child","child",{parentID:parent.id});
 const lost=make("ses_lost","lost response"),still=make("ses_still","network remains");
 const busy=make("ses_busy","busy chat"),permission=make("ses_pending","pending permission"), changed=make("ses_changed","changed chat");
 const foreign=make("ses_foreign","foreign project",{directory:join(root,"other")});
 const rows=new Map([parent,child,lost,still,busy,permission,changed,foreign].map(row=>[row.id,row]));
 const deletes=[];
 const missing=()=>Object.assign(Error("not found"),{status:404});
 const runtime={url:"http://127.0.0.1:1",async stop(){},async call(path,opts={}){
  if(path==="/session/status")return {[busy.id]:{type:"busy"}};
  if(path==="/permission")return [{sessionID:permission.id}];
  if(path==="/session")return [...rows.values()];
  const match=/^\/session\/(ses_[a-z0-9]+)(\/children)?$/.exec(path);
  if(!match)throw Error("Unexpected native path "+path);
  const row=rows.get(match[1]);
  if(!row)throw missing();
  if(match[2])return [...rows.values()].filter(item=>item.parentID===row.id);
  if(opts.method==="DELETE"){
   deletes.push(row.id);
   if(row.id===still.id)throw Error("Timed out without mutation");
   // Model native cascade behavior; the backend must never dispatch it
   // while this independent, unconfirmed child still exists.
   for(const item of rows.values())if(item.parentID===row.id)rows.delete(item.id);
   rows.delete(row.id);if(row.id===lost.id)throw Error("Response lost after native commit");
   return true;
  }
  return structuredClone(row);
 }};
 const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId:"test-fixture"},coding:{mode:"payg"},features:{},
    models:[{id:"fixture",supported_parameters:["tools"],input_toman_per_million:1,output_toman_per_million:1}]};},
  async request(){throw Error("Unexpected account call");}};
 let app;
 try{
  app=await startServer({workspace,account,runtime});
  const auth={Authorization:"Bearer "+app.capability,"Content-Type":"application/json"};
  const request=async(path,input)=>{const r=await fetch(app.url+"/api/"+path,{headers:auth,...(input?{method:"POST",body:JSON.stringify(input)}:{})});
    const result=await r.json();assert.equal(r.status,200,JSON.stringify(result));return result;};
  await request("state");
  const targets=items=>request("conversations/manage",{action:"delete",scope:"local",items:items.map(x=>({id:x.id,title:x.title,updated:x.time.updated}))});
  assert.equal((await targets([parent])).results[0].ok,false);
  assert.deepEqual(deletes,[]);
  const wrongRevision={...changed,time:{updated:122}};
  const result=(await targets([parent,child,lost,busy,still,permission,wrongRevision,foreign])).results;
  assert.deepEqual(result.map(x=>[x.id,x.ok,x.state]),[
    [parent.id,true,"removed"],[child.id,true,"removed"],[lost.id,true,"removed"],[busy.id,false,"blocked"],
    [still.id,false,"uncertain"],[permission.id,false,"blocked"],[changed.id,false,"blocked"],[foreign.id,false,"blocked"]]);
  assert.deepEqual(deletes,[child.id,parent.id,lost.id,still.id]);
  assert.equal((await targets([lost])).results[0].state,"already-absent");
  assert.deepEqual(deletes,[child.id,parent.id,lost.id,still.id]);
  assert.deepEqual([...rows.keys()],[still.id,busy.id,permission.id,changed.id,foreign.id]);
 }finally{await app?.close();assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-delete-test-/);await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});}
});

