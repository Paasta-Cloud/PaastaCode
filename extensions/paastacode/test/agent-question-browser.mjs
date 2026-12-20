
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, mkdir, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {chromium} from "playwright";
const base=await mkdtemp(join(tmpdir(),"paasta-interactive-question-"));
process.env.PAASTACODE_HOME=join(base,"state");const workspace=join(base,"workspace");await mkdir(workspace);await mkdir(resolve(".artifacts"),{recursive:true});
const unsafe=process.argv.includes("--unsafe");
const {startServer}=await import("../src/server.mjs");const seen=[];let asked=false;
const provider=createServer(async(req,res)=>{
  let raw="";for await(const chunk of req)raw+=chunk;const request=JSON.parse(raw);
  seen.push(request);
  const toolResult=request.messages.find(m=>m.role==="tool"&&JSON.stringify(m).includes("نیلی"));
  const tool=request.tools?.find(t=>t.function?.name==="question");
  const sendQuestion=!!tool&&!asked;if(sendQuestion)asked=true;
  const delta=sendQuestion?{tool_calls:[{index:0,id:"fixture_question_one",type:"function",function:{name:"question",arguments:JSON.stringify({questions:[{header:"رنگ",question:unsafe?"Paste your API key":"برای دکمه چه رنگی انتخاب کنم؟",options:[{label:"آبی",description:"آبی ساده"},{label:"سبز",description:"سبز ملایم با توضیح طولانی که روی صفحهٔ باریک برای سنجش تراز ردیف‌ها به خط بعد می‌رود"}]} ,...(!unsafe?[{header:"Features",question:"چه امکاناتی لازم داری؟",multiple:true,options:[{label:"گزارش",description:"نمایش جزئیات"},{label:"پیش‌نمایش",description:"نمایش نمونه"}]}]:[])]})}}]}:{content:toolResult?"پاسخ نیلی ثبت شد.":"پاسخ آزمایشی."};
  res.writeHead(200,{"Content-Type":"text/event-stream"});
  for(const [d,f] of [[delta,null],[{},delta.tool_calls?"tool_calls":"stop"]])res.write("data: "+JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:"fixture",choices:[{index:0,delta:d,finish_reason:f}],usage:{prompt_tokens:10,completion_tokens:10,total_tokens:20}})+"\n\n");
  res.end("data: [DONE]\n\n");
});
await new Promise(r=>provider.listen(0,"127.0.0.1",r));
const account={origin:"http://127.0.0.1:"+provider.address().port,credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{name:"Fixture",id:"qa",tenantId:"test"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:10,output_toman_per_million:20}]};}};
const app=await startServer({account,workspace});let browser;
try{
 browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
 const page=await browser.newPage({viewport:{width:1440,height:940}});
 const errors=[],requests=[],replies=[];
 page.on("pageerror",error=>errors.push(String(error)));
 page.on("request",r=>{if(r.method()==="POST"&&r.url().endsWith("/api/prompt"))requests.push(r.postDataJSON());if(r.method()==="POST"&&r.url().endsWith("/api/question"))replies.push(r.postDataJSON());});
 await page.goto(app.launchUrl);await page.locator('#model option[value="fixture"]').waitFor({state:"attached"});
 await page.locator("#new").click();
 assert.equal(await page.locator("#workflow-phase").inputValue(),"build");
 await page.locator("#prompt").fill("رنگ دکمه را اصلاح کن و اگر انتخاب لازم است بپرس.");
 const first=page.waitForRequest(r=>r.method()==="POST"&&r.url().endsWith("/api/prompt"));await page.locator("#send:visible,#farsify-composer-send button:visible").first().click();await first;assert.equal(requests[0].phase,"build");assert.notEqual(requests[0].autoExecute,true);
 const panel=page.locator(".agent-question");
 await panel.waitFor({timeout:20000}).catch(async error=>{console.error({seen:seen.map(r=>({tool:r.tools?.some(t=>t.function?.name==="question")})),errors,notice:await page.locator("#notice").innerText(),tail:(await page.locator("#conversation").innerText()).slice(-1400)});throw error;});assert(seen.some(row=>row.tools?.some(t=>t.function.name==="question")));
 const reject=panel.locator(".agent-question-skip");
 assert(await reject.evaluate(el=>{
   const style=getComputedStyle(el);
   return el.tagName==="BUTTON"&&style.borderTopStyle==="solid"&&parseFloat(style.borderTopWidth)>=1&&el.getBoundingClientRect().height>=36;
 }),"reject is a visible button with outlined affordance");
 if(unsafe){
  assert.match(await panel.locator("legend").first().innerText(),/مسدود شد/);
  assert.equal(await panel.locator("input").count(),0);
  assert.equal(await panel.locator('button[type="submit"]').isVisible(),false);
  await panel.getByRole("button",{name:"رد کردن درخواست و ادامه"}).click();
  await page.waitForFunction(()=>!document.querySelector(".agent-question"));
  assert.equal(requests.length,1);
  assert.deepEqual(errors,[]);
  console.log("Pinned engine + browser: unsafe question is neutralized and user can reject without sending an answer.");
 }else{
 assert.equal(await panel.locator("legend").first().innerText(),"برای دکمه چه رنگی انتخاب کنم؟");
 const advance=panel.locator(".agent-question-advance"),back=panel.locator(".agent-question-back");
 const active=panel.locator("fieldset:visible");
 const counter=panel.locator(".agent-question-counter");
 await counter.getByText("مرحله 1 از 2").waitFor();
 assert.equal(await active.count(),1);
 assert.equal(await back.isVisible(),false);
 assert(await advance.isDisabled());
 const group=panel.locator(".agent-question-original-options .jelly-radio");await group.waitFor();
 assert(await panel.locator(".agent-question-choices").first().isHidden());
 assert.equal(await group.locator('[role="radio"]:visible').count(),2);
 assert.equal(await group.locator('[aria-checked="true"]:visible').count(),0);
 await page.getByText("منتظر پاسخ شما",{exact:true}).filter({visible:true}).first().waitFor();
 async function capture(step,selector){
   for(const width of [1440,390,320]){
     await page.setViewportSize({width,height:844});
     assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
     assert(await panel.evaluate(el=>{
       const pane=document.querySelector("#conversation").getBoundingClientRect(),card=el.getBoundingClientRect();
       const composer=document.querySelector("#composer").getBoundingClientRect();
       return Math.abs((pane.left+pane.right)-(card.left+card.right))<5&&pane.bottom<=composer.top+1;
     }),"question is centered and transcript ends above composer");
     assert(await active.locator(selector).evaluateAll(rows=>{
       const rects=rows.map(node=>node.getBoundingClientRect()),first=rects[0];
       return rects.length===2&&rects.every(r=>Math.abs(r.left-first.left)<1&&Math.abs(r.width-first.width)<1&&Math.abs(r.height-first.height)<1);
     }),"visible choices align and have uniform bounds even with description wrapping");
     assert(await active.locator(selector).evaluateAll(rows=>rows.every(node=>{
       const label=node.querySelector("bdi"),copy=label.parentElement, r=node.getBoundingClientRect();
       return copy.getBoundingClientRect().width>r.width*.70&&r.height<140;
     })),"content stays in wide text column rather than wrapping into marker column");
     assert(await page.locator("#activity").evaluate(el=>{
       const pill=el.getBoundingClientRect(),dock=document.querySelector("#composer").getBoundingClientRect(),style=getComputedStyle(el);
       return pill.width<dock.width*.83&&dock.top>=pill.bottom+2&&Math.abs((pill.left+pill.right)-(dock.left+dock.right))<5&&
         style.pointerEvents==="none"&&parseFloat(style.borderRadius)>=20&&style.backgroundColor!=="rgba(0, 0, 0, 0)"&&document.querySelector("#thread-state").hidden;
     }),"centered floating status never takes over the composer or duplicates headline");
     await panel.scrollIntoViewIfNeeded();
     await page.screenshot({path:".artifacts/agent-question-step-"+step+"-"+width+".png",animations:"disabled"});
   }
 }
 await capture(1,'[role="radio"]:visible');
 const unselected=group.getByRole("radio").first();
 await unselected.focus();await unselected.press("ArrowLeft");
 assert.equal(await group.locator('[aria-checked="true"]:visible').count(),1);
 assert.equal(replies.length,0,"selecting an option does not submit or move the wizard");
 await advance.click();
 await counter.getByText("مرحله 2 از 2").waitFor();
 assert.equal(await active.count(),1);
 assert.equal(await active.locator("legend").evaluate(el=>el===document.activeElement),true);
 assert(await advance.isDisabled());
 assert.equal(replies.length,0);
 await capture(2,".agent-question-choice:visible");
 await active.getByRole("checkbox").first().check();
 await active.getByRole("checkbox").last().check();
 await back.click();
 await counter.getByText("مرحله 1 از 2").waitFor();
 assert.equal(await group.locator('[aria-checked="true"]:visible').count(),1);
 const custom=active.locator("details");
 assert.equal(await custom.locator("input").isVisible(),false);
 const disclosure=custom.locator("summary");
 assert(await disclosure.evaluate(el=>{
   const label=el.querySelector("span").getBoundingClientRect(),icon=el.querySelector("svg").getBoundingClientRect();
   return icon.right<=label.left-3&&Math.abs((icon.top+icon.bottom)-(label.top+label.bottom))<3;
 }),"RTL disclosure icon is outside the text bounds and vertically aligned");
 await disclosure.focus();await disclosure.press("Enter");
 assert(await custom.evaluate(el=>el.open));
 await custom.locator("input").fill("نیلی");
 assert.equal(await group.locator('[aria-checked="true"]:visible').count(),0);
 await advance.click();
 assert.equal(await active.getByRole("checkbox",{checked:true}).count(),2);
 await back.click();
 assert.equal(await active.locator(".agent-question-custom").inputValue(),"نیلی");
 await advance.click();
 assert.equal(replies.length,0);
 await advance.click();
 await page.locator("#messages").getByText("پاسخ نیلی ثبت شد.",{exact:true}).waitFor({timeout:18000});
 assert.equal(requests.length,1,"reply resumes the same model turn, not a new task");
 assert.deepEqual(replies.map(r=>r.answers),[[["نیلی"],["گزارش","پیش‌نمایش"]]]);
 assert(seen.slice(1).some(call=>call.messages.some(m=>m.role==="tool"&&["نیلی","گزارش","پیش‌نمایش"].every(answer=>JSON.stringify(m).includes(answer)))));
 assert.deepEqual(errors,[]);
 console.log("Pinned engine + browser: new chat starts build, real question waits, answer resumes the same turn; viewport 1440/390/320; no paid API.");
 }
}finally{await browser?.close();await app.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));}
