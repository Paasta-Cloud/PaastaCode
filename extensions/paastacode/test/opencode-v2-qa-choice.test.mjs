import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,rm,realpath} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {authorizeOpenCodeV2Wire} from "../src/opencode-v2-runtime.mjs";
import {startOpenCodeV2WorkspaceToolBroker,openCodeV2WorkspaceQaToolName as visual,openCodeV2WorkspacePreviewCheckToolName as structural,openCodeV2WorkspaceToolTokenEnv,selectOpenCodeV2WorkspaceWireTools} from "../src/opencode-v2-workspace-tools.mjs";
const result={code:"preview-check-ok",viewport:{width:840,height:600},horizontalOverflowPx:12,visibleElements:6,visibleControls:2,titled:true};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test("one paired lease executes one choice and only its exact receipt can continue the native turn",async()=>{
 const base=await realpath(tmpdir()),workspace=await realpath(await mkdtemp(join(base,"paasta-choice-broker-")));
 const sessionId="ses_ChoiceFixture";
 let lease,broker,visualCount=0,structuralCount=0;
 try{
  broker=await startOpenCodeV2WorkspaceToolBroker({workspace,ownsWorkspace:id=>id===sessionId,qaEnabled:true,previewCheckEnabled:true});
  const url=broker.configFragment.mcp.servers.paasta_scope.url;
  const rpc=async(method,params)=>{const response=await fetch(url,{method:"POST",headers:{authorization:"Bearer "+broker.engineEnv[openCodeV2WorkspaceToolTokenEnv],"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:9,method,params})});return (await response.json()).result;};
  const {tools:rows}=await rpc("tools/list");
  const tools=rows.map(({name,description,inputSchema})=>({type:"function",function:{name:"paasta_scope_"+name,description,parameters:inputSchema,strict:false}}));
  assert.deepEqual(selectOpenCodeV2WorkspaceWireTools("/chat/completions",tools,"qaChoice").map(t=>t.function.name),[visual,structural]);
  assert.equal(selectOpenCodeV2WorkspaceWireTools("/chat/completions",tools.filter(t=>t.function.name!==structural),"qaChoice"),null);
  const call=(name,args={})=>rpc("tools/call",{name,arguments:args});
  for(const name of ["preview_check","qa_visual_review"]){
   const expiry=Date.now()+15000;
   lease=await broker.begin({sessionID:sessionId,expires:expiry,
    qa:async()=>{visualCount++;return {code:"qa-vision-denied"};},
    previewCheck:async()=>{structuralCount++;return {...result,text:"raw page"};}});
   const pending=new Map([[sessionId,{modelID:"fixture",path:"/chat/completions",expires:expiry,text:"QA fixture",history:[],lease,qa:true,qaChoice:true,stage:0}]]);
   const payload={model:"fixture",messages:[{role:"user",content:"QA fixture"}],tools,tool_choice:"required",stream:true};
   assert.equal(authorizeOpenCodeV2Wire({sessionId,path:"/chat/completions",payload},pending),true);
   assert.equal(payload.tool_choice,undefined);
   assert.equal((await call(name,{url:"http://example.test"})).isError,true);
   const other=name==="preview_check"?"qa_visual_review":"preview_check";
   const first=await call(name);
   assert.ok(!first.isError);
   const skip=await call(other);assert.deepEqual(JSON.parse(skip.content[0].text),{code:"workspace-action-skipped"});
   const proof=lease.result();
   assert.equal(proof.toolName,"paasta_scope_"+name);
   assert.equal(lease.acceptsResult({},proof.result,"paasta_scope_"+other),false);
   assert.equal(lease.acceptsResult({},proof.result),false);
   assert.equal(lease.acceptsResult({},proof.result,proof.toolName),true);
   assert.doesNotMatch(proof.result,/raw page/);
   const continuation=(toolName,multi=false)=>({model:"fixture",messages:[{role:"user",content:"QA fixture"},{role:"assistant",tool_calls:[
      {id:"call_test",type:"function",function:{name:toolName,arguments:"{}"}},
      ...(multi?[{id:"sibling",type:"function",function:{name:"paasta_scope_"+other,arguments:"{}"}}]:[])
    ]},{role:"tool",tool_call_id:"call_test",content:proof.result}],tools,stream:true});
   const authorize=value=>authorizeOpenCodeV2Wire({sessionId,path:"/chat/completions",payload:value},pending);
   assert.equal(authorize(continuation("paasta_scope_"+other)),false);
   assert.equal(authorize(continuation(proof.toolName,true)),false);
   const correct=continuation(proof.toolName,true);
   correct.messages.push({role:"tool",tool_call_id:"sibling",content:skip.content[0].text});
   assert.equal(authorize(correct),true);assert.equal(correct.tools,undefined);
   assert.equal(correct.messages.at(-2).tool_calls[0].function.name,proof.toolName);
   assert.equal(authorize(continuation(proof.toolName)),false);
  }
  assert.equal(visualCount,1);assert.equal(structuralCount,1);
 }finally{lease?.end();await broker?.close();if(await realpath(workspace).catch(()=>null)===workspace&&dirname(workspace)===base)await rm(workspace,{recursive:true,force:true});}
});

