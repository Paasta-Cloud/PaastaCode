import assert from "node:assert/strict";
import test from "node:test";
import {createServer} from "node:http";
import {mkdtemp,mkdir,realpath,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {inspectV2Project,requestedV2ProjectInspection} from "../src/opencode-v2-project-inspection.mjs";

test("explicit project inspection limits data and paths",async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-v2-inspection-test-")));
 await writeFile(join(root,"alpha.js"),'import path from "node:path";\nconst target = 42;\n// DO_NOT_SEND\n');
 await writeFile(join(root,"beta.js"),'export const another = 19;\n');
 await writeFile(join(root,"build.log"),"ERROR TS2345 INTERNAL_LOG_BODY\n");
 await writeFile(join(root,".env"),"PRIVATE_DATA\n");
 for(const bad of ["read alpha.js:1\nread beta.js:1","read alpha.js:1, ../outside.js:1","read alpha.js:1, alpha.js:2","read alpha.js:1-17, beta.js:1","inspect imports: C:/test.js","find \"target\" in .env","explain all files"]){
  assert.equal(requestedV2ProjectInspection(bad),null,bad);
 }
 const req=requestedV2ProjectInspection("read alpha.js:1, beta.js:1");
 assert(req);
 const summary=await inspectV2Project(root,req);
 assert.deepEqual(summary.results.map(x=>x.lines.length),[1,1]);
 assert.doesNotMatch(JSON.stringify(summary),/DO_NOT_SEND|target|sha256|PRIVATE_DATA/);
 assert.equal((await inspectV2Project(root,structuredClone(req))).error,"unapproved_inspection");
 assert.deepEqual((await inspectV2Project(root,requestedV2ProjectInspection('find "target" in alpha.js'))).results[0].matches,[{line:2}]);
 assert.match(JSON.stringify(await inspectV2Project(root,requestedV2ProjectInspection("واردات: alpha.js"))),/node:path/);
 const log=await inspectV2Project(root,requestedV2ProjectInspection("build log: build.log"));
 assert.match(JSON.stringify(log),/TS2345/);assert.doesNotMatch(JSON.stringify(log),/INTERNAL_LOG_BODY/);
});

const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("normal app chat migrates workspace inspections, fixed checks and the question card through native V2",{skip:!binary,timeout:75_000},async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-v2-parity-test-"))),workspace=join(root,"fixture"),home=join(root,"state");
 await mkdir(workspace);await mkdir(home);
 const files={"fixture.test.mjs":'import test from "node:test"; test("benign fixture",()=>{});\n',"alpha.js":'import path from "node:path";\nconst target = 42;\n// DO_NOT_SEND\n',"beta.js":'export const another = 19;\n',"build.log":"ERROR TS2345 INTERNAL_LOG_BODY\n","package.json":'{"scripts":{"test":"DO_NOT_EXECUTE"},"dependencies":{"demo":"1.0.0"}}',"tsconfig.json":'{"compilerOptions":{"strict":true}}'};
 for(const [name,value] of Object.entries(files))await writeFile(join(workspace,name),value);
 const mode=process.env.PAASTACODE_ENGINE,old=process.env.PAASTACODE_HOME;
 process.env.PAASTACODE_HOME=home;process.env.PAASTACODE_ENGINE="v2";
 const model="fixture-v2",responses=[],failures=[];
 const provider=createServer(async(req,res)=>{
  try{
   assert.equal(req.url,"/api/ai/v1/chat/completions"),assert.equal(req.headers.authorization,"Bearer fixture-synthetic");
   const parts=[];for await(const data of req)parts.push(data);
   const payload=JSON.parse(Buffer.concat(parts).toString());assert.equal(payload.model,model);
   assert.equal(Object.hasOwn(payload,"parallel_tool_calls"),false);
   const original=payload.messages?.findLast(m=>m.role==="user").content;
   const last=payload.messages.at(-1),isReply=last.role==="tool";
   const expected=/^\/vibefarsi-theme/.test(original)?"vibefarsi_theme":/^\/project-context/.test(original)?"project_notes":/@skill:|^\/skill/.test(original)?"bundled_skill":/^\/dicode-/.test(original)?"dicode_calculator":/^(?:ask me|\/ask-user)/.test(original)?"ask_user":/^check/.test(original)?"developer_checks":"project_inspection";
   const fn="paasta_scope_"+expected, callId="call_parity_fixture";
   res.writeHead(200,{"content-type":"text/event-stream"});
   const frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"fixture",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason}]})+"\n\n";
   if(!isReply){
    assert.doesNotMatch(JSON.stringify(payload.messages),/FIXTURE_PROJECT_NOTE|Test planning and regression/);
    assert.deepEqual(payload.tools?.map(x=>x.function.name),[fn]);
    assert.deepEqual(payload.tools[0].function.parameters,{type:"object",additionalProperties:false,required:[],properties:{}});
    responses.push({fn,original});
    res.end(frame({role:"assistant",tool_calls:[{index:0,id:callId,type:"function",function:{name:fn,arguments:"{}"}}]})+frame({},"tool_calls")+"data: [DONE]\n\n");
   }else{
    assert.equal(payload.tools,undefined);assert.equal(last.tool_call_id,callId);
    assert.doesNotMatch(last.content,/DO_NOT_SEND|INTERNAL_LOG_BODY|DO_NOT_EXECUTE|workspace.*fixture-synthetic/);
    responses.push({fn,original,result:JSON.parse(last.content)});
    res.end(frame({role:"assistant",content:"V2 parity fixture done"})+frame({},"stop")+"data: [DONE]\n\n");
   }
  }catch(error){failures.push(error);if(!res.headersSent)res.writeHead(400);res.end("{}");}
 });
 await new Promise(r=>provider.listen(0,"127.0.0.1",r));
 let app;
 try{
  const {startServer}=await import("../src/server.mjs");const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
  const accountID={id:"configured-fixture",tenantId:"test-fixture",name:"QA only"};
  const detail={account:accountID,models:[{id:model,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:100,input_modalities:["text"],input_modalities_source:"paasta-subscription"}],features:{},coding:{mode:"subscription",active:true}};
  const account={origin:"http://127.0.0.1:"+provider.address().port,credentials:{token:"fixture",aiKey:"fixture-synthetic"},async context(){return detail},async identity(){return accountID}};
  const mcp=[];const publicCalculatorFetch=async(url,input)=>{
   assert.equal(url,"https://dicode.ir/tools/mcp/rpc/");assert.equal(input.redirect,"error");assert.equal(input.headers.Authorization,undefined);assert.equal(input.headers.Cookie,undefined);
   const request=JSON.parse(input.body);mcp.push(request);
   const value=request.method==="initialize"?{protocolVersion:"2025-03-26",serverInfo:{name:"dicode-tools"}}:
     {content:[{type:"text",text:request.params.name==="context_window"?'{"capacity":100,"used":9,"remaining":91}':'{"perCall":3,"total":9}'}]};
   const result=request.method==="notifications/initialized"?new Response(null,{status:202}):new Response(JSON.stringify({jsonrpc:"2.0",id:request.id,result:value}),{headers:{"content-type":"application/json"}});
   Object.defineProperty(result,"url",{value:url});return result;
  };
  const vibe=[];const vibeFarsiFetch=async(url,input)=>{
   assert.equal(url,"https://vibefarsi.ir/mcp");assert.equal(input.redirect,"error");assert.equal(input.headers.Authorization,undefined);assert.equal(input.headers.Cookie,undefined);
   const request=JSON.parse(input.body);vibe.push(request);
   const value=request.method==="initialize"?{protocolVersion:"2025-03-26",serverInfo:{name:"vibefarsi"}}:
     {content:[{type:"text",text:"REMOTE_INSTRUCTION_MUST_NOT_LEAK"},{type:"text",text:"\x60\x60\x60css\n:root{--accent:#aabbcc;--background:#212121;--foreground:url(https://not-called.invalid)}\n\x60\x60\x60"}]};
   const result=request.method==="notifications/initialized"?new Response(null,{status:202}):Response.json({jsonrpc:"2.0",id:request.id,result:value});
   Object.defineProperty(result,"url",{value:url});return result;
  };
  app=await startServer({workspace,account,publicCalculatorFetch,vibeFarsiFetch,runtime:new OpenCodeV2Runtime(workspace,{binary,home}),deployment:{async state(){return {connected:false}}},auraCanary:false,evolutionCanary:false});
  await app.ensureReady();
  const api=async(path,body)=>{const r=await fetch(app.url+"/api/"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(17_000)});return {status:r.status,data:await r.json()};};
  const wait=async(f,label)=>{for(let i=0;i<80;i++){assert.ifError(failures[0]);const row=await f();if(row)return row;await new Promise(r=>setTimeout(r,110));}assert.fail(label);};
  assert.equal((await api("state")).data.features.agentQuestions,true);
  async function scenario(text,verify,{ask=false,reuse}={}){
   const made=reuse?{status:200,data:{id:reuse}}:await api("sessions",{});assert.equal(made.status,200);const id=made.data.id;
   const submitted=api("prompt",{id,text,model,workspaceTools:true});
   if(ask){
    const pending=await wait(async()=>{const r=await api("questions");return r.data.find?.(x=>x.sessionID===id);},"question never appeared");
    assert.equal(pending.questions[0].custom,false);
    assert.deepEqual(pending.questions[0].options.map(x=>x.label),["Interface","Core logic","Tests"]);
    const denied=await api("question",{id:pending.id,reject:false,answers:[["secret-like free text"]]});
    assert.ok(denied.status>=400);
    const approved=await api("question",{id:pending.id,reject:false,answers:[["Tests"]]});
    assert.deepEqual(approved,{status:200,data:{ok:true}});
    assert.deepEqual((await api("questions")).data,[]);
   }
   const accepted=await submitted;assert.equal(accepted.status,200,JSON.stringify(accepted.data));
   await wait(async()=>{
    const r=await api("messages?id="+id);
    return Array.isArray(r.data)&&r.data.some(x=>x.info?.role==="assistant"&&x.parts?.some(part=>part.type==="text"&&part.text==="V2 parity fixture done"));
   },"assistant never consumed "+text);
   await wait(async()=>!Object.keys(await app.runtime.call("/session/status")).length,"native workspace never idled");
   const out=await wait(async()=>responses.findLast(x=>x.original===text&&x.result)?.result,"missing provider tool receipt for "+text);verify(out);return id;
  }
  await scenario("read alpha.js:1, beta.js:1",r=>{assert.equal(r.operation,"read_ranges");assert.equal(r.results.length,2);});
  await scenario('find "target" in alpha.js',r=>assert.deepEqual(r.results[0].matches,[{line:2}]));
  await scenario("imports: alpha.js",r=>assert.match(JSON.stringify(r),/node:path/));
  await scenario("outline: beta.js",r=>assert.match(JSON.stringify(r),/another/));
  await scenario("metadata: beta.js",r=>assert.equal(r.results[0].lines,1));
  await scenario("dependencies: package.json",r=>assert.match(JSON.stringify(r),/demo/));
  await scenario("build log: build.log",r=>assert.match(JSON.stringify(r),/TS2345/));
  await scenario("check project setup",r=>{assert.match(r.node.version,/^v\d+\./);assert.equal(r.package.dependencies,1);assert.equal(r.typescript.strict,true);});
  await scenario("ask me which area to prioritize",r=>assert.deepEqual(r,{code:"question-answered",choice:"tests"}),{ask:true});
  assert.equal(mcp.length,0);
  await scenario("/dicode-context 100 2 3 4",r=>assert.deepEqual(r,{tool:"context_window",remote:"verified",values:{capacity:100,used:9,remaining:91}}));
  await scenario("/dicode-cost 1000000 2000000 1.5 0.75 3",r=>assert.deepEqual(r,{tool:"ai_cost",remote:"verified",values:{perCall:3,total:9}}));
  const invalidSession=await api("sessions",{});
  const malformed=await api("prompt",{id:invalidSession.data.id,text:"/dicode-context 100 2 https://example.invalid 4",model,workspaceTools:true});
  assert.equal(malformed.status,400);
  assert.deepEqual(mcp.filter(x=>x.method==="tools/call").map(x=>x.params.arguments),[{capacity:100,system:2,messages:3,output:4},{input:1000000,output:2000000,inrate:1.5,outrate:.75,calls:3}]);
  assert.equal(responses.length,22);
  const localTools=await api("integrations/mentions");
  assert.deepEqual(localTools.data.servers,[]);assert.ok(localTools.data.skills.some(x=>x.name==="paasta-test-planning"));
  const skillSession=await scenario("@skill:paasta-test-planning plan a toy fixture",r=>{
   assert.equal(r.code,"bundled-skill-ok");assert.deepEqual(r.selected,["paasta-test-planning"]);assert.match(r.guidance,/Test planning and regression/);
  });
  await scenario("outline: alpha.js",r=>assert.match(JSON.stringify(r),/target/),{reuse:skillSession});
  const blank=await api("knowledge");
  assert.equal(blank.status,200);
  const notes=await api("knowledge",{revision:blank.data.revision,content:"FIXTURE_PROJECT_NOTE: use the existing paths."});assert.equal(notes.status,200);
  const notesSession=await scenario("/project-context summarize the sample notes",r=>assert.deepEqual(r,{code:"project-context-ok",source:"user-selected-project-notes",notes:"FIXTURE_PROJECT_NOTE: use the existing paths."}));
  await scenario("outline: beta.js",r=>assert.match(JSON.stringify(r),/another/),{reuse:notesSession});
  await scenario("/vibefarsi-theme graphite",r=>assert.deepEqual(r,{code:"vibefarsi-theme-ok",theme:"graphite",colors:{background:"#212121",accent:"#aabbcc"}}));
  assert.deepEqual(vibe.at(-1)?.params,{name:"get_theme",arguments:{name:"graphite"}});
  const malformedThemeSession=await api("sessions",{});
  assert.equal((await api("prompt",{id:malformedThemeSession.data.id,model,workspaceTools:true,text:"/vibefarsi-theme https://not-called.invalid"})).status,400);
  assert.equal(vibe.length,3);assert.equal(responses.length,32);
  if(process.env.PAASTACODE_V2_PARITY_BROWSER==="1"){
   const {chromium}=await import("playwright");
   const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
   try{
    const page=await browser.newPage({viewport:{width:1024,height:740}});
    const errors=[];page.on("pageerror",error=>errors.push(String(error)));
    await page.goto(app.launchUrl);await page.locator('#model option[value="fixture-v2"]').waitFor({state:"attached"});
    await page.locator("#new").click();
    const input=page.locator("#prompt");
    await input.focus();await input.fill("/ask");
    const slash=page.locator("#prompt-slash");
    await slash.getByText("/ask-user",{exact:true}).click();
    const card=page.locator(".agent-question");
    await card.waitFor({timeout:20000});assert.equal(await card.locator("legend").first().innerText(),"Which part should I prioritize?");
    assert.equal(await card.locator(".agent-question-custom").count(),0);
    for(const width of [1024,390,320]){
     await page.setViewportSize({width,height:740});
     await page.waitForFunction(()=>{const card=document.querySelector(".agent-question");return card&&card.scrollWidth<=card.clientWidth+1;});
    }
    await card.getByRole("radio").last().click();
    await card.locator('button[type="submit"]').click();
    await page.getByText("V2 parity fixture done",{exact:true}).last().waitFor();
    await card.waitFor({state:"hidden"});
    assert.deepEqual(responses.findLast(x=>x.original==="/ask-user"&&x.result).result,{code:"question-answered",choice:"tests"});
    await input.fill("/test-file fixture.test.mjs");
    await page.locator("#composer").evaluate(form=>form.requestSubmit());
    const test=page.locator("dialog.pa-v2-test-file");await test.waitFor({timeout:15000});
    const buttons=test.locator(".pa-context-body button");
    assert.equal(await buttons.last().isDisabled(),true);
    await buttons.first().click();
    await test.locator("pre").getByText(/fixture.test.mjs/).waitFor();
    await buttons.last().click();
    await test.getByRole("status").filter({hasText:/Test passed|تست قبول|تست موفق/}).waitFor();
    assert.deepEqual(errors,[]);
   }finally{await browser.close();}
  }
 }finally{
  await app?.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));
  if(old===undefined)delete process.env.PAASTACODE_HOME;else process.env.PAASTACODE_HOME=old;
  if(mode===undefined)delete process.env.PAASTACODE_ENGINE;else process.env.PAASTACODE_ENGINE=mode;
 }
});
