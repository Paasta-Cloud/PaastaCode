
import {chromium} from "playwright";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
process.env.PAASTACODE_HOME=resolve(".artifacts/work-team-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/work-team-workspace-"+process.pid);
await mkdir(workspace,{recursive:true});
const model={id:"fixture",name:"Fixture model",supported_parameters:["tools"],input_toman_per_million:1,output_toman_per_million:2};
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture"},coding:{mode:"payg"},models:[model],features:{}}},async request(){throw Error("unexpected external call");}};
const sessions=[{id:"ses_one",title:"Current fixture chat",directory:workspace},{id:"ses_other",title:"Previous fixture chat",directory:workspace}];
const runtime={url:"fixture",async start(){},async stop(){},async call(route){if(route==="/session")return sessions;if(sessions.some(s=>"/session/"+s.id===route))return sessions.find(s=>"/session/"+s.id===route);return [];}};
const app=await startServer({workspace,auraCanary:false,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
const now=Date.now();
const previous={id:"run-one",teamId:"team-alpha",parent:"ses_other",name:"تیم محصول",created:now-60000,phase:"review",leader:{name:"لیدر تیم",phase:"complete",report:"گزارش آمادهٔ بازبینی"},members:[{id:"w1",role:"توسعه‌دهنده",task:"رفع باگ ورود",phase:"complete"},{id:"w2",role:"بازبین",task:"بازبینی تغییرات",phase:"complete"}]};
const details={...previous,members:previous.members.map((m,i)=>({...m,changes:[],messages:i?[]:[{role:"leader",text:"وظیفهٔ ثبت‌شده از لیدر"},{role:"worker",text:"<strong>پاسخ واقعی عضو</strong>"}]}))};
try{
 for(const width of [1440,390]){
  let posted=[],fetchDetail=0,next;
  const page=await browser.newPage({viewport:{width,height:820}});
  page.setDefaultTimeout(7500);
  const errors=[];page.on("pageerror",error=>errors.push(String(error)));
  await page.addInitScript(()=>{window.paastacodeDesktop={nativeWorkspace:true,menu(){},layout(){},onDraft(){},onShortcut(){}};});
  await page.route("**/api/state",async route=>{
    const f=await route.fetch(),data=await f.json();
    data.features.codingTeam=true;await route.fulfill({response:f,json:data});
  });
  await page.route("**/api/coding-team*",async route=>{
    const r=route.request(),id=new URL(r.url()).searchParams.get("id");
    if(r.method()==="POST"){
      posted.push(r.postDataJSON());
      next={...previous,id:"run-next",parent:"ses_one",created:now+1000,phase:"running",leader:{name:"لیدر تیم",phase:"tracking"},members:previous.members.map(m=>({...m,phase:"running"}))};
      return route.fulfill({json:{run:next}});
    }
    if(id)fetchDetail++;
    return route.fulfill({json:{runs:id==="ses_other"?[details]:id==="ses_one"?(next?[next]:[]):next?[next,previous]:[previous]}});
  });
  if(process.env.PAASTACODE_TEST_GLASS==="1")await page.addInitScript(()=>localStorage.setItem("paastacode-appearance",JSON.stringify({glass:"liquid"})));
  await page.goto(app.launchUrl);
  await page.locator('#sessions [data-session="ses_one"]').waitFor({state:"attached"});
  if(width<640)await page.locator("#desk-rail").click();
  const activeChat=page.locator('#sessions [data-session="ses_one"]');
  await activeChat.click();
  const trigger=page.locator(".pc-rail-navigation button").filter({hasText:"تیم‌ها"});
  await trigger.waitFor({state:"attached"});
  if(width<640){
    await page.waitForFunction(()=>!document.getElementById("rail").classList.contains("open"));
    await page.locator("#desk-rail").click();
    await page.waitForFunction(()=>document.getElementById("rail").classList.contains("open"));
  }
  await trigger.click();
  const teams=page.locator(".work-teams");
  await teams.locator("[data-work-team-run=run-one]").click();
  await teams.getByText("گزارش آمادهٔ بازبینی",{exact:true}).waitFor();
  assert.equal(await teams.getByRole("textbox").count(),1);
  assert.equal(await teams.getByText("پاسخ واقعی عضو",{exact:false}).count(),0);
  await teams.locator("[data-work-team-member=w1]").click();
  await teams.getByText("وظیفهٔ ثبت‌شده از لیدر",{exact:true}).waitFor();
  assert.equal(await teams.getByRole("textbox").count(),0);
  assert.equal(await teams.locator('[data-speaker="worker"] p').textContent(),"<strong>پاسخ واقعی عضو</strong>");
  assert.equal(await teams.locator('[data-speaker="worker"] p strong').count(),0);
  if(process.env.PAASTACODE_TEST_GLASS==="1")assert.deepEqual(
    await teams.locator('[data-speaker="worker"]').evaluate(el=>{const c=getComputedStyle(el);return [c.getPropertyValue("--pc-glass-treated").trim(),c.backgroundImage];}),
    ["card","none"]);

  assert.equal(await teams.evaluate(node=>node.scrollWidth<=node.clientWidth+1),true);
  await page.screenshot({path:".artifacts/work-team-member-"+width+".png",animations:"disabled"});
  await teams.locator(".work-team-crumb button").last().click();
  await teams.getByRole("textbox").fill("تست تازه برای تیم");
  await teams.getByRole("button",{name:"ارسال به لیدر"}).click();
  let confirm=page.locator("dialog.team-coding-review[open]");
  assert.equal(posted.length,0);
  await confirm.getByRole("button",{name:"انصراف"}).click();
  assert.equal(posted.length,0);
  await teams.getByRole("button",{name:"ارسال به لیدر"}).click();
  await confirm.getByRole("button",{name:"تأیید و شروع تیم"}).click();
  await teams.getByRole("heading",{name:"تیم محصول"}).waitFor();
  assert.deepEqual(posted,[{id:"ses_one",model:"fixture",brief:"تست تازه برای تیم",confirmed:true,rosterRunId:"run-one",rosterParent:"ses_other"}]);
  assert(fetchDetail>0);
  await teams.getByRole("button",{name:"همهٔ تیم‌ها"}).click();
  await teams.locator("[data-work-team-run=run-next]").waitFor();
  assert.equal(await teams.locator("[data-work-team-run]").count(),1);
  await page.screenshot({path:".artifacts/work-team-list-"+width+".png",animations:"disabled"});
  assert.deepEqual(errors,[]);
  await page.unrouteAll({behavior:"wait"});
  await page.close();
 }
 console.log("Teams actual app: project list, leader-only inputs/reports, read-only messages, cancel and repeat, stable team at 390px/1440px");
}finally{await browser.close();await app.close();}
