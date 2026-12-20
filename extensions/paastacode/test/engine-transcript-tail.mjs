
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
process.env.PAASTACODE_HOME=resolve(".artifacts/chat-tail-engine-"+process.pid);
const workspace=resolve(".artifacts/chat-tail-engine-project-"+process.pid);
await mkdir(workspace,{recursive:true});
const {CodeRuntime,providerConfig}=await import("../src/runtime.mjs");
const runtime=new CodeRuntime(workspace);
try{
  await runtime.start(providerConfig([{id:"fixture",input_toman_per_million:1,output_toman_per_million:2,supported_parameters:["tools"]}],"fixture","http://127.0.0.1:1"));
  const session=await runtime.call("/session",{method:"POST",body:{title:"Tail paging engine fixture"}});
  const route="/session/"+session.id+"/message";
  for(let i=0;i<30;i++)await runtime.call(route,{method:"POST",body:{noReply:true,model:{providerID:"paasta",modelID:"fixture"},parts:[{type:"text",text:"Fixture message "+i}]}});
  const [whole,tail]=await Promise.all([runtime.call(route),runtime.call(route+"?limit=25")]);
  assert.equal(whole.length,30);
  assert.equal(tail.length,25);
  assert.deepEqual(tail.map(m=>m.info.id),whole.slice(-25).map(m=>m.info.id));
  console.log("Pinned OpenCode ?limit=25 returns newest 25 of 30 in chronological order without provider calls");
} finally{await runtime.stop();}
