import {openAgents,closeAgents} from "./open-agent-page.mjs";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";

const work=await realpath(await mkdtemp(join(tmpdir(),"paasta-teams-")));
process.env.PAASTACODE_HOME=join(work,"fixture-state");
const {startServer}=await import("../src/server.mjs");
let arrivals=0, peak=0, inFlight=0, buildTools=[], teamTools=[], teamInputs=[], planInputs=[], release, webResult;
const checkWeb=process.env.PAASTACODE_TEST_WEB==="1";
const together=new Promise(resolve=>{release=resolve;});
const provider=createServer(async(req,res)=>{
  let body="";for await(const chunk of req)body+=chunk;
  const input=JSON.parse(body), role=input.messages.find(message=>message.role==="user")?.content;
  const names=(input.tools||[]).map(tool=>tool.function?.name);
  if(JSON.stringify(role).includes("marker-team")){
    teamInputs.push(JSON.stringify(role));teamTools.push(names);arrivals++;inFlight++;peak=Math.max(peak,inFlight);
    if(arrivals>=2)release();
    await Promise.race([together,new Promise(resolve=>setTimeout(resolve,4500))]);
    inFlight--;
  }else if(JSON.stringify(role).includes("marker-plan-ui"))planInputs.push(names);else buildTools=names;
  const web=checkWeb&&JSON.stringify(role).includes("marker-web"), tool=input.messages.find(message=>message.role==="tool");
  if(web&&tool)webResult=JSON.stringify(tool.content);
  const text=JSON.stringify(role).includes("marker-team")?"worker-result":"build-result";
  const chunk=web&&!tool?{role:"assistant",tool_calls:[{index:0,id:"call_public_search",type:"function",function:{name:"websearch",arguments:JSON.stringify({query:"site:nodejs.org Node.js official documentation",numResults:3})}}]}:{role:"assistant",content:text};
  res.setHeader("Content-Type","text/event-stream");
  for(const [delta,reason] of [[chunk,null],[{},web&&!tool?"tool_calls":"stop"]])res.write("data: "+JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:"synthetic",choices:[{index:0,delta,finish_reason:reason}],usage:{prompt_tokens:10,completion_tokens:10,total_tokens:20}})+"\n\n");
  res.end("data: [DONE]\n\n");
});
await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
const account={origin:"http://127.0.0.1:"+provider.address().port,credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"synthetic",tenantId:"test",name:"حساب تست"},models:[{id:"synthetic",name:"مدل آزمایشی",supported_parameters:["tools"],input_toman_per_million:1,output_toman_per_million:1}]};},
  async request(){return {sessions:[]};}
};
let app,browser;
try{
  const outbound=[];
  app=await startServer({workspace:work,account,deployment:{async state(){return {connected:false}}},async messengerFetch(url,options){
    const params=JSON.parse(options.body);
    outbound.push({url,params,method:options.method});
    if(params.text==="unknown-result")throw new Error("fixture transport failure");
    if(url.endsWith('/sendMessage')||url.endsWith('/editMessageText'))return new Response(JSON.stringify({ok:true,result:{message_id:params.message_id||71}}));
    return new Response(JSON.stringify({ok:true,result:{id:123,type:'channel',username:'fixture_bot',title:'Not exposed'}}));
  }});
  const headers={Authorization:"Bearer "+app.capability,"Content-Type":"application/json"};
  const request=async(route,body)=>{const response=await fetch(app.url+"/api/"+route,{headers,...(body?{method:"POST",body:JSON.stringify(body)}:{})});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
  await request("state");await request("ready",{});
  assert.equal((await fetch(app.url+"/api/teams?id=ses_x")).status,401);
  const malformed=await fetch(app.url+"/api/teams",{method:"POST",headers,body:JSON.stringify({id:"../bad"})});assert.equal(malformed.status,400);
  const parent=await request("sessions",{});
  await request("prompt",{id:parent.id,model:"synthetic",text:"marker-build",phase:"build"});
  browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
  const page=await browser.newPage({viewport:{width:1280,height:950}}), errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.goto(app.launchUrl);
  await page.locator("[data-session="+parent.id+"]").click();
  await page.locator("#prompt").fill("marker-shared-context");
  await openAgents(page);
  assert(await page.locator('#agent-go-chat').isVisible());
  assert.equal(await page.locator('#agent-team-templates button').count(),6);
  assert.equal(await page.locator('#model-settings').evaluate(el=>el.open),false);
  for(const width of [1280,390,320]){
    await page.setViewportSize({width,height:900});
    assert(await page.locator('#agent-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.PAASTACODE_TEAM_SHOTS)await page.screenshot({path:".artifacts/agent-desk-"+width+".png",animations:"disabled"});
  }
  await page.setViewportSize({width:1280,height:950});
  if(await page.locator("#agent-plan-once").isVisible()){
    await page.locator("#agent-plan-once").click();
    assert.equal(await page.locator("#prompt").inputValue(),"/plan marker-shared-context");
    assert.equal(planInputs.length,0,"Selecting plan in the menu does not send anything");
    await page.locator("#prompt").fill("marker-shared-context");
    await openAgents(page);
  }
  await page.locator(".agent-team-open").click();
 await page.locator("[data-team-advanced] > summary").click();
  const members=page.locator("[data-team-members] fieldset");
  const mode=page.locator("[data-team-mode]");
  async function expandRole(row){
    const button=row.locator(".team-member-toggle");
    if(await button.getAttribute("aria-expanded")!=="true")await button.click();
  }

  await page.locator("[data-team-react-mode] [data-react-control]").getByRole("button",{name:"پشت‌سرهم"}).click();
  assert.equal(await mode.inputValue(),"sequence");
  const first=await members.first().locator("[data-role-name]").inputValue();
  await expandRole(members.first());
  await members.first().locator("[data-team-down]").click();
  assert.equal(await members.nth(1).locator("[data-role-name]").inputValue(),first);
  await members.nth(1).locator("[data-team-up]").click();
  for(let i=0;i<4;i++)await page.locator("[data-team-add]").click();
  assert.equal(await members.count(),6);assert(await page.locator("[data-team-add]").isDisabled());
  for(let i=0;i<4;i++){await expandRole(members.last());await members.last().locator("[data-team-remove]").click();}
  assert.equal(await members.count(),2);assert(await members.last().locator("[data-team-remove]").isDisabled());
  await page.locator("[data-team-react-mode] [data-react-control]").getByRole("button",{name:"هم‌زمان"}).click();
  for(const width of [320,1280]){
    await page.setViewportSize({width,height:900});
    assert.equal(await page.locator(".agent-team-body").evaluate(x=>x.scrollWidth>x.clientWidth+1),false);
    if(process.env.PAASTACODE_TEAM_SHOTS)await page.screenshot({path:".artifacts/team-builder-"+width+".png",animations:"disabled"});
  }
  console.log("Team workflow builder: modes, reorder, 2–6 members, 320px and desktop");
  await page.locator("[data-team-context]").check();
  await page.locator("[data-team-preset]").selectOption("review");
  assert.equal(await page.locator("[data-team-members] [data-role-name]").first().inputValue(),"درستی");
  assert.match(await page.locator("[data-team-price]").textContent(),/تومان/);
  await page.locator("[data-team-name]").fill("تیم بررسی");
  await expandRole(members.nth(0));
  await page.locator("[data-team-members] [data-role-task]").nth(0).fill("marker-team-one");
  await expandRole(members.nth(1));
  await page.locator("[data-team-members] [data-role-task]").nth(1).fill("marker-team-two");
  await page.waitForFunction(()=>!document.querySelector("#send").disabled);
  const started=page.waitForResponse(response=>new URL(response.url()).pathname==="/api/teams"&&response.request().method()==="POST");
  await page.locator("[data-team-run]").click();
  const response=await started;
  assert.equal(response.status(),200,await response.text());
  await page.locator("[data-team-results] details summary").first().waitFor({timeout:25000}).catch(async error=>{
    console.error(await page.locator("#agent-team-panel").innerText(),errors);throw error;
  });
  await page.waitForFunction(()=>document.querySelectorAll("[data-team-results] details summary").length===2&&[...document.querySelectorAll("[data-team-results] details summary")].every(node=>node.textContent.includes("تمام شد")),null,{timeout:35000});
  assert.equal(arrivals,2);assert(teamInputs.every(input=>input.includes("marker-shared-context")));assert.equal(peak,2,"both initial model calls must overlap");
  assert(buildTools.includes("websearch"),JSON.stringify(buildTools));
  for(const names of teamTools)assert(names.every(name=>["read","glob","grep","skill","invalid"].includes(name)),JSON.stringify(names));
  const result=await request("teams?id="+parent.id);
  for(const member of result.teams[0].members){assert.equal(member.phase,"complete");assert.match(member.output,/worker-result/);
    const attempt=await fetch(app.url+"/api/prompt",{method:"POST",headers,body:JSON.stringify({id:member.id,model:"synthetic",text:"unexpected"})});assert.equal(attempt.status,400);}
  assert.deepEqual((await request("sessions")).map(item=>item.id),[parent.id]);
  for(const width of [1280,390,320]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await page.locator(".agent-team-body").evaluate(node=>node.scrollWidth>node.clientWidth+1),false);assert(await page.locator("#agent-team-title").evaluate(node=>node.getBoundingClientRect().top>=0&&node.getBoundingClientRect().bottom<innerHeight));if(process.env.PAASTACODE_TEAM_SHOTS)await page.screenshot({path:".artifacts/teams-after-"+width+".png"});}
  await page.getByRole("button",{name:"افزودن همهٔ نتیجه‌ها به پیش‌نویس"}).click();
  assert.match(await page.locator("#prompt").inputValue(),/marker-shared-context[\s\S]*worker-result/);
  assert.equal(arrivals,2,"draft action must not call the model");
  if(checkWeb){
    const target=await request("sessions",{});
    await request("prompt",{id:target.id,model:"synthetic",text:"marker-web",phase:"build"});
    for(let i=0;i<60&&!webResult;i++)await new Promise(resolve=>setTimeout(resolve,500));
    assert.match(webResult||"",/https?:\\?\/\\?\/nodejs\.org/i,"real OpenCode websearch did not return sourced public results");
    console.log("Public websearch returned nodejs.org sources through the actual engine.");
  }
  const fresh=await browser.newPage({viewport:{width:390,height:900}});
  await fresh.goto(app.launchUrl);
  await fresh.locator("#launch-team").click();
  await fresh.locator("[data-team-preset]").selectOption("build");
  assert.equal(await fresh.locator("[data-team-mode]").inputValue(),"review");
  assert.equal(await fresh.locator(".team-flow-stages button").count(),4);
  assert.match(await fresh.locator("[data-team-roster]").textContent(),/هماهنگ‌کننده/);
  assert.equal(arrivals,2,"Choosing roles never invokes a model");
  await fresh.locator("[data-team-close]").click();
  await openAgents(fresh);
  await fresh.locator("[data-agent-template=debug]").click();
  await fresh.locator("#agent-team-panel").waitFor();
  assert.equal(await fresh.locator("#agent-team-panel").evaluate(node=>node.closest("#conversation")!==null),true);
  assert.equal(await fresh.locator(".agent-team-open").getAttribute("aria-expanded"),"true");
  assert.equal(await fresh.locator("[data-team-advanced]").evaluate(el=>el.open),false);
  assert.match(await fresh.locator("[data-team-roster]").textContent(),/مسیر اجرا، بازتولید/);
  await fresh.locator("[data-team-run]").click();
  assert.match(await fresh.locator("[data-team-notice]").textContent(),/اول بنویس/);
  assert.equal(arrivals,2,"A template must not run without the user's brief");
  await fresh.locator("[data-team-brief]").fill("marker-team-fresh: بررسی خطای آزمایشی");
  if(process.env.PAASTACODE_TEAM_SHOTS)await fresh.screenshot({path:".artifacts/teams-setup-390.png"});
  await fresh.locator("[data-team-run]").click();
  await fresh.waitForFunction(()=>[...document.querySelectorAll("[data-team-results] details summary")].length===2&&[...document.querySelectorAll("[data-team-results] details summary")].every(node=>node.textContent.includes("تمام شد")),null,{timeout:35000});
  assert.equal((await request("sessions")).length,checkWeb?3:2);
  assert.equal(arrivals,4);assert(teamInputs.slice(2).every(input=>input.includes("marker-team-fresh")));
  await fresh.locator("[data-team-close]").click();
  assert.equal(await fresh.locator("#agent-team-panel").isVisible(),false);
  assert.equal(await fresh.locator(".agent-team-open").getAttribute("aria-expanded"),"false");
  const flowParent=await request("sessions",{});
  const template={name:"گردش‌کار تست",mode:"sequence",members:[
    {role:"خواندن",task:"marker-team-sequence-first"},
    {role:"مرور",task:"marker-team-sequence-second"},
  ]};
  const {id:templateId}=await request("team-templates",template);
  assert.equal((await request("team-templates")).templates[0].id,templateId);
  async function completeFlow(flow,session=flowParent.id){
    const {id}=await request("teams",{id:session,model:"synthetic",...flow});
    for(let i=0;i<60;i++){
      const team=(await request("teams?id="+session+"&team="+id)).teams.find(t=>t.id===id);
      if(team.members.every(x=>!["queued","submitted","running"].includes(x.phase))){
        assert(team.members.every(m=>m.phase==="complete"),JSON.stringify(team));return team;
      }
      await new Promise(resolve=>setTimeout(resolve,300));
    }
    assert.fail("workflow did not finish");
  }
  const sequential=await completeFlow(template);
  assert.equal(sequential.mode,"sequence");
  assert.match(teamInputs.find(input=>input.includes("marker-team-sequence-second")),/worker-result/);
  const reviewMode=await completeFlow({name:"تحریریه",mode:"review",members:[
    {role:"شواهد",task:"marker-team-peer-a"},
    {role:"زاویه",task:"marker-team-peer-b"},
    {role:"ویراستار",task:"marker-team-review-final"},
  ]});
  assert.equal(reviewMode.mode,"review");
  const reviewer=teamInputs.find(input=>input.includes("marker-team-review-final"));
  assert.match(reviewer,/شواهد/);assert.match(reviewer,/زاویه/);assert.match(reviewer,/worker-result/);
  const token="12345:fixture_no_real_secret";
  await request("integrations/messenger",{provider:"telegram",action:"save",token,destinations:["@fixture_channel"]});
  await request("integrations/messenger",{provider:"eitaa",action:"save",token,destinations:["fixture_channel"]});
  assert.equal(outbound.length,0);
  assert.equal((await request("integrations/messenger",{provider:"eitaa",action:"test"})).verified,false);
  const visible=await request("integrations");
  assert(!JSON.stringify(visible).includes(token));
  assert.deepEqual(visible.servers.find(s=>s.name==="telegram").capabilities,["identity","destination","send","edit"]);
  assert.deepEqual(visible.servers.find(s=>s.name==="eitaa").capabilities,[]);
  const wrong=await fetch(app.url+"/api/teams",{method:"POST",headers,body:JSON.stringify({id:flowParent.id,model:"synthetic",name:"رد مقصد",mode:"sequence",members:[
    {role:"مقصد",kind:"mcp",connector:"telegram",action:"destination",args:{destination:"@not_allowlisted"}},
    {role:"نویسنده",task:"marker-team-unsafe-do-not-run"},
  ]})});
  assert.equal(wrong.status,400);assert.equal(outbound.length,0);
  const mixed=await completeFlow({name:"ترکیب بات و نویسنده",mode:"sequence",members:[
    {role:"مقصد",kind:"mcp",connector:"telegram",action:"destination",args:{destination:"@fixture_channel"}},
    {role:"نویسنده",task:"marker-team-mixed-result"},
  ]});
  assert.equal(outbound.length,1);assert.equal(outbound[0].params.chat_id,"@fixture_channel");
  assert.match(outbound[0].url,/^https:\/\/api\.telegram\.org\/bot.+\/getChat$/);
  assert.match(mixed.members[0].output,/"type": "channel"/);
  assert(!mixed.members[0].output.includes("Not exposed"));
  const mixInput=teamInputs.find(input=>input.includes("marker-team-mixed-result"));
  assert(mixInput.includes("@fixture_channel"));assert(!mixInput.includes(token));
  assert(!teamInputs.some(input=>input.includes("marker-team-unsafe-do-not-run")));
  const exactText="  سلامِ تست\nمتن با فاصله  ";
  const makeOutbound=({text=exactText,action="send"}={})=>({id:flowParent.id,model:"synthetic",name:"ارسال بازبینی‌شده",mode:"sequence",members:[
    {role:"پیام",kind:"mcp",connector:"telegram",action,args:{destination:"@fixture_channel",text,...(action==="edit"?{messageId:"71"}:{})}},
    {role:"ثبت نتیجه",task:"marker-team-after-send "+text},
  ]});
  const readTeam=async id=>(await request("teams?id="+flowParent.id+"&team="+id)).teams.find(t=>t.id===id);
  const waitFinished=async id=>{
    for(let i=0;i<60;i++){
      const team=await readTeam(id);
      if(team.members.every(x=>!["queued","submitted","running","approval"].includes(x.phase)))return team;
      await new Promise(resolve=>setTimeout(resolve,300));
    }
    assert.fail("approved workflow did not finish");
  };
  const writes=()=>outbound.filter(x=>/\/(?:sendMessage|editMessageText)$/.test(x.url));
  const queued=await request("teams",makeOutbound()),reviewed=(await readTeam(queued.id)).members[0];
  assert.equal(reviewed.phase,"approval");assert.equal(reviewed.args.text,exactText);
  assert.equal(writes().length,0,"Start is not authorization to send");
  const approve={id:flowParent.id,teamId:queued.id,stepId:reviewed.stepId,reviewKey:reviewed.reviewKey};
  const approveRequest=body=>fetch(app.url+"/api/teams/approve",{method:"POST",headers,body:JSON.stringify(body)});
  assert.equal((await approveRequest({...approve,reviewKey:"wrong"})).status,400);
  assert.equal(writes().length,0);
  assert.deepEqual(await request("teams/approve",{...approve,text:"attempt to change reviewed text"}),{ok:true,phase:"complete"});
  assert.equal((await approveRequest(approve)).status,400);
  assert.equal(writes().length,1);assert.deepEqual(writes()[0].params,{chat_id:"@fixture_channel",text:exactText});
  assert.equal((await waitFinished(queued.id)).members[1].phase,"complete");
  const edited=await request("teams",makeOutbound({action:"edit"})),editReview=(await readTeam(edited.id)).members[0];
  assert.equal(editReview.phase,"approval");assert.equal(writes().length,1);
  assert.deepEqual(await request("teams/approve",{id:flowParent.id,teamId:edited.id,stepId:editReview.stepId,reviewKey:editReview.reviewKey}),{ok:true,phase:"complete"});
  assert.equal(writes().length,2);assert.equal(writes()[1].params.message_id,71);
  await waitFinished(edited.id);
  const failure=await request("teams",makeOutbound({text:"unknown-result"})),failureReview=(await readTeam(failure.id)).members[0];
  assert.deepEqual(await request("teams/approve",{id:flowParent.id,teamId:failure.id,stepId:failureReview.stepId,reviewKey:failureReview.reviewKey}),{ok:false,phase:"unknown"});
  assert.equal((await waitFinished(failure.id)).members[1].phase,"interrupted");
  assert.equal(writes().length,3);assert(!teamInputs.some(input=>input.includes("marker-team-after-send unknown-result")));
  const cancelled=await request("teams",makeOutbound()),cancelReview=(await readTeam(cancelled.id)).members[0];
  await request("teams/stop",{id:flowParent.id,teamId:cancelled.id});
  assert.equal((await approveRequest({id:flowParent.id,teamId:cancelled.id,stepId:cancelReview.stepId,reviewKey:cancelReview.reviewKey})).status,400);
  assert.equal(writes().length,3);
  await request("team-templates",{action:"remove",templateId});
  assert.deepEqual((await request("team-templates")).templates,[]);
  assert.deepEqual(errors,[]);
  console.log("Sequence, review and MCP output handoff verified; a non-allowlisted destination makes no outbound call.");
  console.log("Pinned OpenCode + real Edge: parallel arrivals, read-only tools, persisted results, unauthenticated blocked, responsive at 1280/390/320; websearch advertised in chat.");
}finally{
  await browser?.close();await app?.close();provider.closeAllConnections();await new Promise(resolve=>provider.close(resolve));
}


