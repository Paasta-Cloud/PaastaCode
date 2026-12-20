import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdir,mkdtemp,realpath,readFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";

const root=await mkdtemp(join(tmpdir(),"paasta-chat-code-"));
const dir=join(root,"workspace"); await mkdir(dir);
const workspace=await realpath(dir);
process.env.PAASTACODE_HOME=join(root,"state");
const git=(...args)=>execFileSync("git",args,{cwd:workspace,windowsHide:true}).toString().trim();
git("init","-q");
await writeFile(join(workspace,"fixture.txt"),"original\n");
git("add","fixture.txt");
git("-c","user.name=Fixture","-c","user.email=fixture@example.test","commit","-qm","Fixture");
const session={id:"ses_fixture",title:"تست تیم",directory:workspace};
const otherSession={id:"ses_second",title:"گفتگوی دیگر",directory:workspace};
const background=process.env.PAASTACODE_TEAM_BACKGROUND==="1";
const model={id:"fixture-model",name:"Fixture model",supported_parameters:["tools"],input_toman_per_million:1,output_toman_per_million:2};
const account={origin:"https://example.test",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test"},models:[model],features:{taskBudgets:true},coding:{mode:"payg"}};}};
const runtime={url:"http://127.0.0.1:1",async start(){},async stop(){},async call(route){
  if(route==="/session")return [session,otherSession];
  if(route==="/session/"+session.id)return session;
  if(route==="/session/"+otherSession.id)return otherSession;
  if(route==="/session/status")return {};
  return [];
}};
let planned=0, reports=0, draftBudget, stopGate=false, active=0, peak=0;
const paths=[];
const {startServer}=await import("../src/server.mjs");
const app=await startServer({workspace,account,runtime,deployment:{async state(){return {connected:false}}},teamDraftFetch:async(_url,options)=>{
  const request=JSON.parse(options.body),budgetId=options.headers["x-paasta-task-id"];
  if(request.max_tokens===240){
    reports++;
    assert.equal(budgetId,draftBudget,"leader shares the originally approved budget");
    assert.equal(request.tools,undefined);
    assert.deepEqual(Object.keys(JSON.parse(request.messages[1].content)).sort(),["active","cancelled","changes","complete","failed","total"]);
    return Response.json({choices:[{message:{content:"نتیجهٔ کارکنان را جداگانه بررسی کن."}}]});
  }
  draftBudget=budgetId;
  planned++;
  return Response.json({choices:[{message:{content:JSON.stringify({name:"تیم نمونه",mode:"parallel",members:[{role:"عضو اول",task:"Edit file A."},{role:"عضو دوم",task:"Edit file B."}]})}}]});
},codingRuntimeFactory:tree=>{
  paths.push(tree);
  const number=paths.length,id="ses_member"+number;
  let changed=false, started=false;
  return {async start(config){assert.equal(config.permission.bash,"deny");assert.deepEqual(config.mcp,{});},async stop(){if(started){active--;started=false;}},async call(route){
    if(route==="/session")return {id};
    if(route.endsWith("/prompt_async")){
      started=true;
      peak=Math.max(peak,++active);
      await writeFile(join(tree,"fixture.txt"),"Member "+number+" changed this.\n");
      await writeFile(join(tree,"member-"+number+".txt"),"New file "+number);
      changed=true;
    }
    if(route.includes("/message"))return changed?[{info:{role:"assistant",finish:stopGate?"stop":"tool-calls",time:{completed:stopGate?Date.now():undefined}},parts:[{type:"text",text:"Fixture changes, member "+number},{type:"tool",tool:"edit",state:{status:"completed"}}]}]:[];
  }};
}});
let browser;
try{
  browser=await chromium.launch({channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:840}});
  page.setDefaultTimeout(18000);
  if(background)await page.addInitScript(()=>{
    window.nativeTeamNotices=[];
    window.paastacodeDesktop={notifyTeam:async(event,id)=>{window.nativeTeamNotices.push({event,id});return {shown:true};}};
  });
  await page.goto(app.launchUrl);
  await page.locator('[data-session="ses_fixture"]').click();
  await page.locator("#prompt").fill("/team ساخت دکمهٔ آزمایشی");
  await page.locator("#send").click();
  const review=page.locator(".team-coding-review[open]");
  await review.getByRole("button",{name:"انصراف"}).click();
  assert.equal(planned,0);assert.equal(reports,0);
  await page.locator("#send").click();
  await review.getByRole("button",{name:"تأیید و شروع تیم"}).click();
  const card=page.locator(".team-chat-card");
  await card.getByText("عضو اول",{exact:true}).waitFor();
  await card.getByText("عضو دوم",{exact:true}).waitFor();
  await card.getByRole("button",{name:"بازبینی تغییرات"}).click();
  await review.locator("summary").filter({hasText:"عضو اول"}).click();
  await review.getByText("fixture.txt",{exact:false}).first().waitFor();
  assert.equal(active,2,"live change shown while both workers are still running");
  assert.equal(peak,2,"workers actually overlapped in isolated worktrees");
  assert.equal(new Set(paths).size,2);
  if(process.env.PAASTACODE_TEAM_SHOTS)await page.screenshot({path:".artifacts/team-coding-live-windows.png"});
  if(background){
    await review.getByRole("button",{name:"بستن",exact:true}).click();
    await page.locator('[data-session="ses_second"]').click();
    stopGate=true;
    await page.waitForFunction(()=>window.nativeTeamNotices.some(item=>item.event==="review"));
    assert.deepEqual(await page.evaluate(()=>window.nativeTeamNotices.map(item=>item.event)),["review"]);
    assert(await card.isHidden(),"No other chat's leader report/card is shown in current conversation");
    await page.locator('[data-session="ses_fixture"]').click();
    await card.getByRole("button",{name:"بازبینی تغییرات"}).click();
  }else stopGate=true;
  await review.getByText("آمادهٔ بازبینی",{exact:false}).first().waitFor();
  await review.locator(".team-leader-report").getByText(/نتیجهٔ کارکنان/).waitFor();
  if(!background)await page.locator("#transient-toast").getByText("گزارش تیم آمادهٔ بازبینی است.").waitFor();
  assert.equal(reports,1);
  if(!await review.locator("details").first().evaluate(details=>details.open))await review.locator("summary").first().click();
  assert.match(await review.locator("pre").first().innerText(),/Member [12] changed this/);
  if(process.env.PAASTACODE_TEAM_SHOTS)await page.screenshot({path:".artifacts/team-coding-review-windows.png"});
  assert.equal(await readFile(join(workspace,"fixture.txt"),"utf8"),"original\n");
  assert.equal(git("status","--porcelain"),"");
  assert.equal(planned,1,"review and cancel do not send extra planner calls");
  console.log("Browser, actual server and Git worktrees: consent, overlapping isolated workers, live change, final review, unchanged base checkout.");
}finally{stopGate=true;await browser?.close();await app.close();}
