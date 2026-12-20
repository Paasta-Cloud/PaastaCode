import assert from "node:assert/strict";
import test from "node:test";
import {createServer} from "node:http";
import {mkdtemp,mkdir,rm,writeFile,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";

const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("primary V2 routes new text through the Paasta app, preserves model boundary, and opens history",{skip:!binary,timeout:45000},async()=>{
 const root=await mkdtemp(join(tmpdir(),"paasta-active-v2-"));
 const workspace=join(root,"real-project"),home=join(root,"state");
 await mkdir(workspace);await mkdir(home);await writeFile(join(workspace,"helper.js"),"// auxiliary fixture\n");await writeFile(join(workspace,"fixture.js"),"// selected-line-fixture\n// adjacent-line-must-not-leak\n");
 const previous=process.env.PAASTACODE_HOME;process.env.PAASTACODE_HOME=home;
 const previousMode=process.env.PAASTACODE_ENGINE;process.env.PAASTACODE_ENGINE="v2";
 const {startServer}=await import("../src/server.mjs");
 const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
 const model="fixture-v2",text="Reply with the exact fixture response",answer="V2 primary path confirmed";
 const requests=[],failures=[];
 const png="iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAhSURBVFhH7cihDQAACAOw/f/08Bg8aWUTgFO7BwAAeGUA4pAB/71Qgw4AAAAASUVORK5CYII=";
 const provider=createServer(async(req,res)=>{
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const payload=JSON.parse(Buffer.concat(chunks).toString());
   assert.equal(req.url,"/api/ai/v1/chat/completions");assert.equal(req.headers.authorization,"Bearer synthetic-upstream-key");
   assert.equal(payload.model,model);assert.equal(payload.stream,true);
   assert.equal(Object.hasOwn(payload,"parallel_tool_calls"),false,"subscription-incompatible routing hint must not be sent");
   const natural=requests.length===15,naturalFollow=requests.length===16;
   const scoped=requests.length===3||natural,followUp=requests.length===4||naturalFollow;
   const denied=requests.length===17,unusedTool=requests.length===19;
   const inventory=requests.length===13,inventoryFollow=requests.length===14;
   if(scoped||inventory||denied||unusedTool)assert.deepEqual(payload.tools.map(t=>t.function.name),[scoped?"paasta_scope_workspace_read":"paasta_scope_workspace_inventory"]);else assert.equal(payload.tools,undefined);
   assert.deepEqual(payload.messages.map(row=>row.role),followUp||inventoryFollow?["system","user","assistant","tool"]:["system","user"]);
   const content=payload.messages.at(-1).content;
   if(requests.length===0)assert.equal(content,text);
   else if(requests.length===1){assert.match(content,/standalone fixture note/);assert.ok(content.startsWith(text));
     assert.match(content,/Extracted PDF attachment: invoice\.pdf\.txt/);assert.match(content,/SYNTHETIC PDF TEXT/);
     assert.doesNotMatch(content,/JVBERi0|data:application\/pdf/);
   }
   else if(requests.length===2){
     assert.equal(content[0].text,text);
     assert.equal(content[1].image_url.url,"data:image/png;base64,"+png);
   }
   if(followUp){assert.match(content,naturalFollow?/natural-range-only/:/selected-line-fixture/);assert.doesNotMatch(content,/adjacent-line-must-not-leak/); }
   if(requests.length===5||requests.length===6)assert.match(content,/Read-only planning specialist/);
   if(inventoryFollow){const result=JSON.parse(content);assert.ok(result.entries.some(item=>item.path==="fixture.js"));assert.doesNotMatch(content,/hidden-source|selected-line-fixture|private-fixture|\.env/);}
   let reply=answer;
   if(requests.length===7){assert.match(content,/Propose a benign software edit/);reply=JSON.stringify({replacement:"// edited with review"});}
   if(requests.length===8){assert.match(content,/Role: planner/);reply=JSON.stringify({plan:"Update the selected comment only."});}
   if(requests.length===9){assert.match(content,/Role: writer/);reply=JSON.stringify({replacement:"// edited by team after approval",reason:"Makes the comment clearer."});}
   if(requests.length===10){assert.match(content,/Planner role:/);assert.doesNotMatch(content,/auxiliary fixture|edited with review/);reply=JSON.stringify({file1:"Clarify first comment.",file2:"Clarify second comment."});}
   if(requests.length===11){assert.match(content,/Writer role:/);assert.match(content,/edited with review/);assert.doesNotMatch(content,/auxiliary fixture/);reply=JSON.stringify({replacement:"// batch primary applied",reason:"Clarify approved first file."});}
   if(requests.length===12){assert.match(content,/Writer role:/);assert.match(content,/auxiliary fixture/);assert.doesNotMatch(content,/edited with review/);reply=JSON.stringify({replacement:"// batch auxiliary applied",reason:"Clarify approved second file."});}
   assert.ok(!JSON.stringify(payload).includes("real-project"));
   if(requests.length>=21){
     assert.match(content,/Propose a benign software edit/);
     assert.doesNotMatch(content,/untouched sentinel/);
     assert.match(content,/original edit fixture/);
     if(requests.length===22)await writeFile(join(workspace,"single-edit.js"),"// changed externally\n// untouched sentinel\n");
     reply=JSON.stringify({replacement:"// replacement fixture\n// added fixture"});
   }
   requests.push(true);
   if(denied){res.writeHead(404,{"Content-Type":"application/json"});res.end('{"error":{"code":"provider_rejected"}}');return;}
   res.writeHead(200,{"Content-Type":"text/event-stream"});
   const frame=(delta,reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-fixture",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason:reason}]})+"\n\n";
   if(inventory)res.end(frame({role:"assistant",tool_calls:[{index:0,id:"call_inventory_fixture",type:"function",function:{name:"paasta_scope_workspace_inventory",arguments:"{}"}}]})+frame({},"tool_calls")+"data: [DONE]\n\n");
   else if(scoped)res.end(frame({role:"assistant",tool_calls:[{index:0,id:"call_workspace_fixture",type:"function",function:{name:"paasta_scope_workspace_read",arguments:JSON.stringify({path:natural?"natural.js":"fixture.js",start:1,end:1})}}]})+frame({},"tool_calls")+"data: [DONE]\n\n");
   else res.end(frame({role:"assistant",content:reply})+frame({},"stop")+"data: [DONE]\n\n");
  }catch(error){failures.push(error);if(!res.headersSent)res.writeHead(400,{"Content-Type":"application/json"});res.end("{}");}
 });
 await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+provider.address().port;
 const identity={id:"synthetic-v2-owner",tenantId:"synthetic-v2-tenant",name:"Fixture"};
 const details={account:identity,models:[{id:model,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:200,input_modalities:["text","image"],input_modalities_source:"paasta-subscription"}],features:{},coding:{mode:"subscription",active:true}};
 const account={origin,credentials:{token:"fixture",aiKey:"synthetic-upstream-key"},async context(){return details;},async identity(){return identity;}};
 
 let app;
 try{
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{binary,home}),deployment:{async state(){return {connected:false};}},auraCanary:false,evolutionCanary:false});
  await app.ensureReady();
  assert.equal(app.runtime.engineVersion,"2.6.4");
  async function api(path,body){
   const response=await fetch(app.url+"/api/"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},
     ...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,data:await response.json()};
  }
  const selected=await api("runtime");assert.equal(selected.data.engineVersion,"2.6.4");
  for(const attachments of [undefined,[{name:"fixture.txt",data:Buffer.from("standalone fixture note").toString("base64")},{name:"invoice.pdf.txt",data:Buffer.from("SYNTHETIC PDF TEXT").toString("base64")}],[{name:"fixture.png",data:png}]]){
    const created=await api("sessions",{});assert.equal(created.status,200,JSON.stringify(created.data));
    const id=created.data.id;assert.match(id,/^ses_/);
    const started=await api("prompt",{id,text,model,attachments});assert.equal(started.status,200,JSON.stringify({result:started.data,kind:attachments?.[0]?.name||"text",requests:requests.length}));
    let response;
    for(let i=0;i<45&&!response&&!failures.length;i++){
      const result=await api("messages?id="+id);
      if(result.status===200)response=result.data?.find(row=>row.info.role==="assistant"&&row.parts.some(part=>part.text===answer));
      if(!response)await new Promise(r=>setTimeout(r,150));
    }
    assert.ifError(failures[0]);assert.ok(response,"assistant message did not reach the application");
  }
  const scope=await api("sessions",{});
  assert.equal(scope.status,200);
  const started=await api("prompt",{id:scope.data.id,text,model,v2Read:{path:"fixture.js",start:1,end:1,confirmed:true}});
  assert.equal(started.status,200,JSON.stringify(started.data));
  for(let i=0;i<60&&!failures.length&&requests.length<5;i++)await new Promise(r=>setTimeout(r,150));
  assert.ifError(failures[0]);assert.deepEqual(requests,[true,true,true,true,true]);
  const preview=await api("v2/terminal/preview",{sessionID:scope.data.id,action:"node.version"});
  assert.equal(preview.status,200,JSON.stringify(preview.data));
  const checked=await api("v2/terminal/run",{sessionID:scope.data.id,action:"node.version",ticket:preview.data.ticket,consent:"approve-exact-action-once"});
  assert.equal(checked.status,200,JSON.stringify(checked.data));assert.match(checked.data.result.stdout,/^v\d+\./);
  const replay=await api("v2/terminal/run",{sessionID:scope.data.id,action:"node.version",ticket:preview.data.ticket,consent:"approve-exact-action-once"});
  assert.equal(replay.status,403);
  const mapPreview=await api("v2/terminal/preview",{sessionID:scope.data.id,action:"project.tree"});
  assert.equal(mapPreview.status,200,JSON.stringify(mapPreview.data));
  const map=await api("v2/terminal/run",{sessionID:scope.data.id,action:"project.tree",ticket:mapPreview.data.ticket,consent:"approve-exact-action-once"});
  assert.equal(map.status,200,JSON.stringify(map.data));
  assert(map.data.result.entries.some(item=>item.path==="fixture.js"));
  assert.doesNotMatch(JSON.stringify(map.data),/selected-line-fixture|real-project/);
  assert.equal(requests.length,5,"local inspection must not request the model");
  const testName="migration.test.mjs";
  await writeFile(join(workspace,testName),'import test from "node:test"; test("benign fixture",()=>{console.log("DO_NOT_RETURN_TEST_OUTPUT")});');
  const previewTest=async()=>await api("v2/terminal/preview",{sessionID:scope.data.id,action:"node.test-file",source:testName});
  const runTest=(preview,consent)=>api("v2/terminal/run",{sessionID:scope.data.id,action:"node.test-file",source:testName,ticket:preview.data.ticket,consent});
  const refusedTest=await previewTest();assert.equal(refusedTest.status,200,JSON.stringify(refusedTest.data));
  assert.equal((await runTest(refusedTest,"approve-exact-action-once")).status,403);
  const approvedTest=await previewTest();assert.equal(approvedTest.data.executesProjectCode,true);
  const testExecution=await runTest(approvedTest,"approve-node-test-once");
  assert.equal(testExecution.status,200,JSON.stringify(testExecution.data));
  assert.deepEqual(testExecution.data.result,{exitCode:0,passed:true});
  assert.equal((await runTest(approvedTest,"approve-node-test-once")).status,403);
  assert.equal(requests.length,5,"local project tests must not request the model");
  const terminalCatalog=await api("v2/terminal");
  assert.equal(terminalCatalog.status,200);
  const terminalCases={
    "node.version":[null,row=>assert.match(row.stdout,/^v\d+\./)],
    "node.help":[null,row=>assert.match(row.stdout,/Usage: node/)],
    "node.test-file":[testName,row=>assert.deepEqual(row,{exitCode:0,passed:true})],
    "node.check-module":["fixture.js",row=>assert.deepEqual(row,{exitCode:0,valid:true})],
    "node.check-commonjs":["fixture.cjs",row=>assert.deepEqual(row,{exitCode:0,valid:true})],
    "project.package-info":[null,row=>{assert.equal(row.available,true);assert.equal(row.dependencies,1);}],
    "project.tsconfig-info":[null,row=>{assert.equal(row.available,true);assert.equal(row.strict,true);}],
    "project.tree":[null,row=>assert.ok(row.entries.some(item=>item.path==="fixture.cjs"))],
    "source.outline":["fixture.cjs",row=>assert.match(JSON.stringify(row),/fixtureDeclaration/)],
    "source.imports":["fixture.cjs",row=>assert.match(JSON.stringify(row),/node:path/)],
  };
  await writeFile(join(workspace,"fixture.cjs"),'const fixtureDeclaration = require("node:path");\n');
  await writeFile(join(workspace,"package.json"),JSON.stringify({dependencies:{fixture:"1.0.0"}}));
  await writeFile(join(workspace,"tsconfig.json"),JSON.stringify({compilerOptions:{strict:true}}));
  assert.deepEqual(terminalCatalog.data.actions.map(item=>item.action).sort(),Object.keys(terminalCases).sort());
  // Every visible catalog entry must execute, not merely appear in the catalog.
  for(const [action,[source,verify]] of Object.entries(terminalCases)){
    const selection={sessionID:scope.data.id,action,...(source?{source}:{})};
    const inspection=await api("v2/terminal/preview",selection);
    assert.equal(inspection.status,200,action+": "+JSON.stringify(inspection.data));
    const outcome=await api("v2/terminal/run",{...selection,ticket:inspection.data.ticket,consent:action==="node.test-file"?"approve-node-test-once":"approve-exact-action-once"});
    assert.equal(outcome.status,200,action+": "+JSON.stringify(outcome.data));
    verify(outcome.data.result);
  }
  assert.equal(requests.length,5,"all ten terminal actions run without requesting the model");


  const plan=await api("v2/plan-team",{id:scope.data.id,model,brief:"Plan a simple local notepad feature.",intent:"test-plan",confirmed:true,approvedCount:2});
  assert.equal(plan.status,200,JSON.stringify(plan.data));
  assert.deepEqual(plan.data.run.members.map(m=>m.output),[answer,answer]);
  assert.ifError(failures[0]);assert.equal(requests.length,7);
  const syntax=await api("v2/terminal/preview",{sessionID:scope.data.id,action:"node.check-module",source:"fixture.js"});
  assert.equal(syntax.status,200,JSON.stringify(syntax.data));
  const parsed=await api("v2/terminal/run",{sessionID:scope.data.id,action:syntax.data.action,source:syntax.data.source,ticket:syntax.data.ticket,consent:"approve-exact-action-once"});
  assert.equal(parsed.status,200,JSON.stringify(parsed.data));assert.equal(parsed.data.result.valid,true);
  const file=join(workspace,"fixture.js");
  for(const team of [false,true]){
    const before=await readFile(file,"utf8");
    const result=await api("v2/edit/propose",{id:scope.data.id,model,path:"fixture.js",line:team?2:1,brief:"Improve the selected comment.",team,confirmed:true,approvedCount:team?2:1});
    assert.equal(result.status,200,JSON.stringify(result.data));
    assert.equal(await readFile(file,"utf8"),before);
    const review=result.data.review;
    assert.ok(review.reviewId&&review.patchHash&&review.edit?.after);
    const apply=await api("v2/edit/apply",{sessionID:scope.data.id,reviewId:review.reviewId,patchHash:review.patchHash,consent:"approve-exact-edit-once"});
    assert.equal(apply.status,200,JSON.stringify(apply.data));
    assert.match(await readFile(file,"utf8"),team?/^\/\/ edited with review\n\/\/ edited by team after approval/m:/^\/\/ edited with review/m);
    const replay=await api("v2/edit/apply",{sessionID:scope.data.id,reviewId:review.reviewId,patchHash:review.patchHash,consent:"approve-exact-edit-once"});
    assert.ok(replay.status>=400);
  }
  assert.ifError(failures[0]);assert.equal(requests.length,10);
  const auxiliary=join(workspace,"helper.js"),beforePrimary=await readFile(file,"utf8"),beforeAuxiliary=await readFile(auxiliary,"utf8");
  const batch=await api("v2/edit/batch/propose",{id:scope.data.id,model,brief:"Clarify each selected local comment.",files:[{path:"fixture.js",line:1},{path:"helper.js",line:1}],confirmed:true,approvedCount:3});
  assert.equal(batch.status,200,JSON.stringify(batch.data));
  assert.equal(batch.data.modelCalls,3);assert.equal(batch.data.review.edits.length,2);
  assert.equal(await readFile(file,"utf8"),beforePrimary);assert.equal(await readFile(auxiliary,"utf8"),beforeAuxiliary);
  const batchInput={sessionID:scope.data.id,reviewId:batch.data.review.reviewId,patchHash:batch.data.review.patchHash,consent:"approve-exact-edit-once"};
  const result=await api("v2/edit/batch/apply",batchInput);
  assert.equal(result.status,200,JSON.stringify(result.data));assert.equal(result.data.ok,true,JSON.stringify(result.data));
  assert.match(await readFile(file,"utf8"),/^\/\/ batch primary applied/m);
  assert.equal(await readFile(auxiliary,"utf8"),"// batch auxiliary applied\n");
  assert.ok((await api("v2/edit/batch/apply",batchInput)).status>=400);
  assert.ifError(failures[0]);assert.equal(requests.length,13);
  await writeFile(join(workspace,".env"),"PRIVATE=hidden-source");
  await writeFile(join(workspace,"private-fixture.env.js"),"// hidden-source");
  const inventorySession=await api("sessions",{});
  assert.equal(inventorySession.status,200,JSON.stringify(inventorySession.data));
  const inventoryTurn=await api("prompt",{id:inventorySession.data.id,model,text:"Find the relative source filenames in this project.",workspaceTools:true});
  assert.equal(inventoryTurn.status,200,JSON.stringify(inventoryTurn.data));
  for(let i=0;i<60&&!failures.length&&requests.length<15;i++)await new Promise(r=>setTimeout(r,150));
  assert.ifError(failures[0]);assert.equal(requests.length,15);
  for(let i=0;i<40;i++){
    const transcript=await api("messages?id="+inventorySession.data.id);
    if(transcript.status===200&&transcript.data.some(m=>m.info?.role==="assistant"&&m.parts?.some(part=>part.text===answer)))break;
    if(i===39)assert.fail("The inventory turn did not finish in the application.");
    await new Promise(r=>setTimeout(r,150));
  }
  await writeFile(join(workspace,"natural.js"),"// natural-range-only\n// adjacent-line-must-not-leak\n");
  const readSession=await api("sessions",{});
  assert.equal(readSession.status,200,JSON.stringify(readSession.data));
  const readTurn=await api("prompt",{id:readSession.data.id,model,text:"Read natural.js:1",workspaceTools:true});
  assert.equal(readTurn.status,200,JSON.stringify(readTurn.data));
  for(let i=0;i<60&&!failures.length&&requests.length<17;i++)await new Promise(r=>setTimeout(r,150));
  assert.ifError(failures[0]);assert.equal(requests.length,17);
  for(const [fixture,workspaceTools,count] of [["provider rejects scoped tool",true,18],["ordinary chat after failed tool",false,19],["provider chooses no tool",true,20],["ordinary chat after unused tool",false,21]]){
    const s=await api("sessions",{});assert.equal(s.status,200);
    const submit=await api("prompt",{id:s.data.id,text:fixture,model,workspaceTools});
    assert.equal(submit.status,200,fixture+": "+JSON.stringify(submit.data));
    for(let i=0;i<60&&requests.length<count&&!failures.length;i++)await new Promise(r=>setTimeout(r,100));
    assert.ifError(failures[0]);assert.equal(requests.length,count);
    for(let i=0;i<60;i++){
      const transcript=await api("messages?id="+s.data.id);
      if(Array.isArray(transcript.data)&&transcript.data.some(m=>m.info?.role==="assistant"&&m.info?.time?.completed))break;
      if(i===59)assert.fail(fixture+" never settled");
      await new Promise(r=>setTimeout(r,100));
    }
  }
  const one=join(workspace,"single-edit.js"),original="// original edit fixture\n// untouched sentinel\n";
  await writeFile(one,original);
  const selectedEdit=await api("sessions",{});
  const edit={id:selectedEdit.data.id,model,path:"single-edit.js",line:1,brief:"Update exact fixture line",team:false,confirmed:true,approvedCount:1,applyWithFullAccess:true};
  assert.equal((await api("v2/edit/propose",edit)).status,403);
  assert.equal(requests.length,21);
  assert.equal((await api("access",{mode:"full"})).status,200);
  assert.equal((await api("v2/edit/propose",{...edit,confirmed:false})).status,400);
  assert.equal((await api("v2/edit/propose",{...edit,team:true,approvedCount:2})).status,403);
  assert.ok((await api("v2/edit/propose",{...edit,path:".env"})).status>=400);
  assert.equal(await readFile(one,"utf8"),original);
  const applied=await api("v2/edit/propose",edit);
  assert.equal(applied.status,200,JSON.stringify(applied.data));
  assert.equal(applied.data.applied.ok,true);
  assert.deepEqual(applied.data.applied.lineChanges,{added:2,removed:1,exact:true});
  assert.equal(applied.data.review,undefined);
  assert.equal(await readFile(one,"utf8"),"// replacement fixture\n// added fixture\n// untouched sentinel\n");
  assert.ok((await api("v2/edit/apply",{sessionID:edit.id,reviewId:applied.data.applied.reviewId,patchHash:applied.data.applied.patchHash,consent:"approve-exact-edit-once"})).status>=400);
  await writeFile(one,original);
  const stale=await api("v2/edit/propose",edit);
  assert.ok(stale.status>=400,JSON.stringify(stale.data));
  assert.equal(stale.data.applied,undefined);
  assert.equal(await readFile(one,"utf8"),"// changed externally\n// untouched sentinel\n");
  assert.ifError(failures[0]);assert.equal(requests.length,23);
 }finally{
  if(app)await app.close();
  if(previousMode===undefined)delete process.env.PAASTACODE_ENGINE;else process.env.PAASTACODE_ENGINE=previousMode;
  provider.closeAllConnections();await new Promise(resolve=>provider.close(resolve));
  if(previous===undefined)delete process.env.PAASTACODE_HOME;else process.env.PAASTACODE_HOME=previous;
  await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:200});
 }
});
