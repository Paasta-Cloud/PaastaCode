import test from "node:test";
import assert from "node:assert/strict";
import {PassThrough} from "node:stream";
import {setImmediate as flush} from "node:timers/promises";
import {createServer} from "node:http";
import {bindRuneNativePanelStdio,readRuneSidebarAccount} from "../src/rune-native-panel-stdio.mjs";
const prefix="PAASTA-RUNE-PANEL/1 ";
const cap="private-only-paasta-capability-123456";
test("owned child pipes accept only versioned in-order messages, with one-click browser and minimized footer state",async()=>{
 const fromChild=new PassThrough(),toChild=new PassThrough(),rows=[],calls=[];
 toChild.on("data",c=>rows.push(JSON.parse(c.toString().slice(prefix.length))));
 const broker={
  async begin(input){calls.push(["begin",input]);return {state:"browser-approval-required",url:"private-url"};},
  async openAuthorization(input){calls.push(["open",input]);return {state:"waiting",pollAfterMs:3500,url:"private-url"};},
  async poll(){calls.push(["poll"]);return {state:"subscription-enable-required",token:"private"};},
  async enableSubscription(input){calls.push(["enable",input]);return{state:"subscription-configured",key:"private"};},
  close(){calls.push(["close"]);},
 };
 const bound=bindRuneNativePanelStdio({fromChild,toChild,broker,isCurrent:()=>true,
  readAccount:async()=>({name:" آزمایش ",balanceToman:0,token:"private",avatarUrl:"private"})});
 const token=rows.shift().token;
 const send=(seq,command,extra={})=>fromChild.write(prefix+JSON.stringify({seq,token,command,...extra})+"\n");
 send(1,"login",{token:"z".repeat(43)});send(2,"enable-subscription");send(1,"shell");
 fromChild.write("diagnostic "+prefix+"{}\n");fromChild.write("x".repeat(400)+"\n");
 assert.deepEqual(calls,[]);
 const frame=prefix+JSON.stringify({seq:1,token,command:"login"})+"\n";
 fromChild.write(frame.slice(0,20));fromChild.write(frame.slice(20));await flush();
 assert.deepEqual(rows.shift(),{seq:1,state:"waiting",pollAfterMs:3500});
 send(1,"login");send(2,"poll");await flush();
 assert.deepEqual(rows.shift(),{seq:2,state:"subscription-enable-required"});
 send(3,"snapshot");await flush();
 assert.deepEqual(rows.shift(),{seq:3,state:"account-ready",account:{name:"آزمایش",balanceToman:0}});
 send(4,"enable-subscription");await flush();
 assert.deepEqual(rows.shift(),{seq:4,state:"subscription-configured"});
 send(5,"cancel");await flush();assert.deepEqual(rows.shift(),{seq:5,state:"closed"});
 bound.close();
 assert.deepEqual(calls,[["begin",{confirmed:true}],["open",{confirmed:true}],["poll"],["enable",{confirmed:true}],["close"]]);
});
test("stale native window never opens the browser or publishes a queued account snapshot",async()=>{
 const fromChild=new PassThrough(),toChild=new PassThrough();
 let token,current=true,open=0,close=0,release;
 toChild.once("data",c=>{token=JSON.parse(c.toString().slice(prefix.length)).token;});
 const broker={async begin(){await new Promise(ok=>release=ok);return{state:"browser-approval-required"};},
  async openAuthorization(){open++;},poll(){},enableSubscription(){},close(){close++;}};
 bindRuneNativePanelStdio({fromChild,toChild,broker,isCurrent:()=>current,readAccount:async()=>null});
 fromChild.write(prefix+JSON.stringify({seq:1,token,command:"login"})+"\n");
 current=false;release();await flush();
 assert.equal(open,0);assert.equal(close,1);
});
test("calls existing authenticated account overview, preserves zero, and suppresses owner changes",async t=>{
 let stateReads=0,changed=false,balance=0;
 const paths=[];
 const host=createServer((req,res)=>{
  assert.equal(req.method,"GET");assert.equal(req.headers.authorization,"Bearer "+cap);paths.push(req.url);
  let body;
  if(req.url==="/api/state"){
   const rev=changed&&stateReads++%2===1?2:1;
   body={connected:true,accountRevision:rev,account:{id:"private-account",tenantId:"private-tenant"}};
  }else if(req.url==="/api/account/overview"){
   assert.equal(req.headers["x-paastacode-account"],"1");
   body={name:"Fixture User",balanceToman:balance,wallet:{payment:"private"},plan:"private",avatarUrl:"private"};
  }else throw Error("Unexpected native panel route");
  res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(body));
 });
 await new Promise(ok=>host.listen(0,"127.0.0.1",ok));
 t.after(()=>{host.closeAllConnections();return new Promise(ok=>host.close(ok));});
 const app={url:"http://127.0.0.1:"+host.address().port,capability:cap};
 assert.deepEqual(await readRuneSidebarAccount({app,isCurrent:()=>true}),{name:"Fixture User",balanceToman:0});
 assert.deepEqual(paths,["/api/state","/api/account/overview","/api/state"]);
 balance=-9;
 assert.deepEqual(await readRuneSidebarAccount({app,isCurrent:()=>true}),{name:"Fixture User",balanceToman:null});
 changed=true;
 assert.equal(await readRuneSidebarAccount({app,isCurrent:()=>true}),null);
});

