import test from "node:test";
import assert from "node:assert/strict";
import {realpath,mkdir,mkdtemp,rm} from "node:fs/promises";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {createRuneLegacySessionPreview} from "../src/rune-legacy-session-preview.mjs";
const sid="ses_fixture",another="ses_another",foreign="ses_foreign";
const make=(path,method="GET")=>({method,url:new URL(path,"http://127.0.0.1:99")});
const detail=id=>"/api/session/"+id;
const history=(id,qs="limit=80&order=desc")=>detail(id)+"/message?"+qs;
test("genuine Paasta legacy list/tail yields local Rune detail, typed wire text and bounded stable pages only",async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-rune-preview-test-")));
 let app,peek;
 try{
  const workspace=join(root,"workspace"); await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"home");
  const {startServer}=await import("../src/server.mjs");
  const display=id=>({id,title:"Fixture conversation",directory:workspace,time:{created:10,updated:20}});
  const existing=display(sid),second=display(another),external={...display(foreign),directory:join(root,"different")};
  const calls=[];
  const message=(id,type,parts)=>({info:{id,sessionID:sid,role:type,time:{created:18,...(type==="assistant"?{completed:20}:{})}},parts});
  const rows=[
   message("msg_user","user",[{type:"text",text:"Safe local synthetic question"}]),
   message("msg_assistant","assistant",[{type:"text",text:"Safe local synthetic answer"},
    {type:"reasoning",text:"private reasoning"}, {type:"file",url:"data:private"},{type:"tool",output:"private tool"}]),
   message("msg_hidden","assistant",[{type:"text",text:"paasta_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456"}]),
  ];
  const runtime={restricted:true,url:"http://127.0.0.1:1",async stop(){},async call(path,opts={}){
   if(opts.method&&opts.method!=="GET")throw Error("write must not execute");
   calls.push(path);
   if(path==="/session")return [existing,second,external];
   if(path==="/session/"+sid)return existing;
   if(path==="/session/"+sid+"/message")return rows;
   throw Error("not an approved runtime read");
  }};
  let mode="subscription",accountId="fixture-owner",time=0,live=true;
  const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
   async context(){return {account:{id:accountId,tenantId:"fixture-tenant"},coding:{mode,active:true},features:{},models:[]};},
   async request(){throw Error("No outbound requests");}};
  app=await startServer({workspace,runtime,account,runeReadIndexEnabled:true,auraCanary:false});
  peek=createRuneLegacySessionPreview({app,workspace,approvedSessions:[sid,another,foreign],isCurrent:()=>live,clock:()=>time});
  assert.equal(await peek.request(make("/api/session","POST")),null);
  assert.equal(await peek.request(make(detail(sid),"POST")),null);
  assert.equal(await peek.request(make(history(sid,"limit=900&order=desc"))),null);
  assert.equal(await peek.request(make(history(sid,"limit=5&limit=5&order=desc"))),null);
  assert.equal((await peek.request(make(detail("ses_unapproved")))).status,404);
  assert.equal(calls.length,0);
  const own=await peek.request(make(detail(sid)));
  assert.equal(own.status,200);assert.deepEqual(own.body.data,{id:sid,title:existing.title,location:{directory:workspace},time:existing.time});
  assert.equal((await peek.request(make(detail(foreign)))).status,404);
  const page=await peek.request(make(history(sid,"limit=1&order=desc")));
  const cursor=page.body.cursor.next;
  assert.equal(page.status,200);assert.match(cursor,/^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(page.body.data,[{id:"msg_assistant",sessionID:sid,type:"assistant",time:{created:18,completed:20},
    content:[{type:"text",text:"Safe local synthetic answer"}]}]);
  assert.deepEqual(page.body.preview,{complete:false});
  assert.doesNotMatch(JSON.stringify(page),/reasoning|tool|private|paasta_/);
  assert.equal((await peek.request(make(history(another,"limit=1&cursor="+cursor)))).status,409);
  const previous=await peek.request(make(history(sid,"limit=1&cursor="+cursor)));
  assert.deepEqual(previous.body.data,[{id:"msg_user",sessionID:sid,type:"user",time:{created:18},text:"Safe local synthetic question"}]);
  assert.equal(previous.body.cursor.next,null);
  assert.deepEqual((await peek.request(make(detail(sid)+"/message/msg_user"))).body.data,previous.body.data[0]);
  assert.equal((await peek.request(make(detail(sid)+"/message/msg_hidden"))).status,404);
  assert.equal(calls.filter(x=>x==="/session/"+sid+"/message").length,1);
  existing.time.updated=21;
  assert.equal((await peek.request(make(history(sid,"limit=1&cursor="+cursor)))).status,409);
  const newPage=await peek.request(make(history(sid,"limit=1&order=desc")));
  assert.equal(newPage.status,200);assert.notEqual(newPage.body.cursor.next,cursor);
  time=65000;
  assert.equal((await peek.request(make(history(sid,"limit=1&cursor="+newPage.body.cursor.next)))).status,409);
  accountId="fixture-other-owner";
  assert.equal((await peek.request(make(detail(sid)))).status,409);
  live=false;
  assert.equal((await peek.request(make(detail(sid)))).status,404);
 }finally{
  peek?.close();await app?.close();
  if(dirname(root)===base&&root===await realpath(root).catch(()=>null))await rm(root,{force:true,recursive:true});
 }
});
test("non-loopback, malformed IDs and unattested scope never resolve a legacy source",()=>{
 const workspace=process.cwd();
 assert.throws(()=>createRuneLegacySessionPreview({app:{url:"http://localhost.invalid:8",capability:"x".repeat(32)},workspace,
  approvedSessions:[sid],isCurrent:()=>true}),TypeError);
 assert.throws(()=>createRuneLegacySessionPreview({app:{url:"http://127.0.0.1:8",capability:"x".repeat(32)},workspace,
  approvedSessions:["ses_fixture/shared"],isCurrent:()=>true}),TypeError);
});

