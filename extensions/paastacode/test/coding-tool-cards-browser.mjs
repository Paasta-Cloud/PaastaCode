import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,realpath} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";
import {workspaceInspect} from "../src/workspace-inspect.mjs";
import {changeWorkspaceFile} from "../src/workspace-change.mjs";
const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-coding-cards-")));
process.env.PAASTACODE_HOME=join(workspace,"state");
await mkdir(resolve(".artifacts"),{recursive:true});
await writeFile(join(workspace,"index.ts"),'export const model = "RAW_SOURCE_SHOULD_STAY_HIDDEN";\nexport function render() { return model; }\n');
await writeFile(join(workspace,"package.json"),JSON.stringify({scripts:{build:"RAW_SCRIPT_SHOULD_STAY_HIDDEN"},dependencies:{react:"^19.0.0",elsewhere:"git+https://hidden.invalid/RAW_DEP_SHOULD_STAY_HIDDEN"},devDependencies:{typescript:"^5.6.0"}}));
await writeFile(join(workspace,"sample.log"),"ERROR TS2345 RAW_LOG_SHOULD_STAY_HIDDEN\nWARN deprecated package\nERROR TS2345 again\n");
const {startServer}=await import("../src/server.mjs");
const input={action:"create",path:"created.txt",text:"first\nsecond\n"};
const result=await changeWorkspaceFile(workspace,input);
assert.equal(await readFile(join(workspace,"created.txt"),"utf8"),input.text);
const part=(id,name,input,output,status="completed")=>({id,type:"tool",tool:"paasta_workspace_"+name,state:{status,input,output,metadata:{unsafe:"RAW_META_SHOULD_STAY_HIDDEN"}}});
const check=[
 ["refs","find_references",{symbol:"model"}],
 ["outline","source_outline",{paths:["index.ts"]}],
 ["overview","file_overview",{paths:["index.ts","missing.ts"]}],
 ["tree","list_tree",{depth:1}],
 ["deps","dependency_inventory",{paths:["package.json"]}],
 ["logs","diagnose_build_log",{paths:["sample.log"]}],
 ["empty","find_references",{symbol:"neverThere"}]
];
const parts=await Promise.all(check.map(async([id,name,args])=>part(id,name,args,await workspaceInspect(workspace,name,args))));
parts.push(part("changed","change_file",input,JSON.stringify(result)));
parts.push(part("failure","change_file",{action:"replace",path:"index.ts"},JSON.stringify({ok:false,status:"file_changed","raw":"RAW_WRITE_ERROR_SHOULD_STAY_HIDDEN"})));
parts.push(part("mismatch","change_file",{action:"create",path:"expected.ts"},JSON.stringify({ok:true,action:"create",path:"unsolicited.ts",lineChanges:{added:20,removed:0,exact:true}})));
parts.push(part("unknown","change_file",{action:"replace",path:"index.ts"},JSON.stringify({ok:true,action:"replace",path:"index.ts",lineChanges:{added:999,removed:999,exact:false}})));
parts.push(part("partialmove","change_file",{action:"move",path:"index.ts",destination:"moved.ts"},JSON.stringify({ok:false,action:"move",path:"index.ts",destination:"moved.ts",status:"copied_source_retained_or_changed",lineChanges:{added:2,removed:0,exact:true}})));
parts.push(part("malformed","dependency_inventory",{},"RAW_INVALID_SHOULD_STAY_HIDDEN"));
 const interruptedRead=part("aborted-inspect","file_overview",{paths:["index.ts"]},"","error");
 const interruptedWrite=part("aborted-change","change_file",{action:"replace",path:"index.ts"},JSON.stringify({ok:true,action:"replace",path:"index.ts",lineChanges:{added:20,removed:0,exact:true}}),"error");
 interruptedRead.state.error=interruptedWrite.state.error="Tool execution aborted";
 parts.push(interruptedRead,interruptedWrite);

const id="ses_codingcards",session={id,title:"Coding tool cards",directory:workspace};
const messages=[{info:{id:"msg_fixture_user",role:"user"},parts:[{type:"text",text:"Inspect cards"}]},
 ...parts.map((p,i)=>({info:{id:"msg_card_"+i,role:"assistant"},parts:[p]}))];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
 if(path==="/session")return opts.method==="POST"?session:[session];
 if(path==="/session/"+id)return session;
 if(path.endsWith("/message"))return messages;
 if(path==="/session/status")return {};
 return [];
}};
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{name:"Fixture",id:"fixture",tenantId:"test"},coding:{mode:"payg"},
 models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
 input_toman_per_million:10,output_toman_per_million:20}]};}};
const app=await startServer({account,runtime,workspace});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
const page=await browser.newPage({viewport:{width:1440,height:840}});page.setDefaultTimeout(7500);
 await page.addInitScript(()=>{navigator.clipboard.writeText=async text=>{window.typedCopy=text;};});
const selector=name=>page.locator(`[data-tool="${name}"]`);
const errors=[];page.on("pageerror",error=>errors.push(String(error)));
try{
 await page.goto(app.launchUrl);await page.locator("#sessions button").first().click();
 await selector("refs").waitFor({state:"attached"});
 const collapsed=page.locator(".pc-tool-run[aria-expanded=false]");
 for(let i=0;i<parts.length&&await collapsed.count();i++)await collapsed.first().click();
 await selector("refs").waitFor();
 assert.equal(await selector("refs").locator("summary").evaluate(el=>getComputedStyle(el).borderTopWidth),"0px");
 assert(await selector("refs").locator(".pc-tool-panel").isHidden());
 for(const part of parts){
  const card=selector(part.id);await card.locator("summary").press("Enter");
  await card.locator(".tool-output").waitFor();
 }
 assert.equal(await selector("refs").locator(".pc-tool-panel").evaluate(el=>getComputedStyle(el).borderTopWidth),"1px");
 assert.notEqual(await selector("refs").locator(".pc-tool-panel").evaluate(el=>getComputedStyle(el).backgroundColor),"rgba(0, 0, 0, 0)");
 assert.match(await selector("refs").innerText(),/2 ارجاع ثبت‌شده/);
 assert.match(await selector("outline").innerText(),/render/);
 assert.match(await selector("overview").innerText(),/بخشی بی‌نتیجه/);
 assert.match(await selector("deps").innerText(),/typescript/);
 assert.match(await selector("logs").innerText(),/TS2345/);
 assert.match(await selector("logs").innerText(),/2 رخداد/);
 assert.match(await selector("empty").innerText(),/ارجاعی پیدا نشد/);
 assert.match(await selector("changed").locator(".pc-line-delta").innerText(),/\+2/);
 assert.match(await selector("changed").innerText(),/created\.txt/);
 assert.match(await selector("failure").innerText(),/نسخهٔ بررسی‌شده تغییر کرده/);
 assert.equal(await selector("failure").getAttribute("data-status"),"error");
 assert(!await selector("mismatch").textContent().then(text=>text.includes("unsolicited.ts")));
 assert.equal(await selector("mismatch").getAttribute("data-status"),"error");
 assert.match(await selector("unknown").innerText(),/تعداد دقیق خط‌های اضافه یا حذف‌شده ثبت نشد/);
 assert(!await selector("unknown").textContent().then(text=>text.includes("999")));
 assert.match(await selector("partialmove").innerText(),/حذف مبدأ تأیید نشد/);
 assert.match(await selector("partialmove").innerText(),/moved\.ts/);
 assert.match(await selector("malformed").innerText(),/نتیجهٔ معتبر/);
 assert.match(await selector("aborted-inspect").innerText(),/قطع شد.*نتایج ثبت‌شدهٔ قبلی/s);
 assert.match(await selector("aborted-change").innerText(),/قطع شد.*اثر نهایی تأیید نشد/s);
 assert.equal(await selector("aborted-change").locator(".pc-line-delta").count(),0);
 assert.equal(await selector("aborted-change").locator("pc-farsify-copy").count(),0);
 assert(!await page.locator("#messages").textContent().then(text=>/RAW_[A-Z_]+_SHOULD_STAY_HIDDEN/.test(text)));
 assert(!await selector("overview").textContent().then(text=>/[a-f0-9]{64}/.test(text)));
 const deps=selector("deps"),panel=deps.locator(".pc-coding-section").first();
 assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),"pc-coding-reveal");
 await deps.locator(".pc-tool-output-heading").scrollIntoViewIfNeeded();
 await deps.locator("pc-farsify-copy[data-farsify=save-button]").waitFor();
 await deps.getByRole("button",{name:"کپی جزئیات نتیجه"}).press("Enter");
 await page.waitForFunction(()=>window.typedCopy?.includes("typescript"));
 assert(!await page.evaluate(()=>window.typedCopy.includes("RAW_")||window.typedCopy.includes("git+")));
 assert(!await page.locator("#messages").textContent().then(text=>text.includes("Tool execution aborted")));
 for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:840});
   assert(await page.locator('[data-coding-card]').evaluateAll(nodes=>nodes.every(el=>{
     const panel=el.querySelector(".tool-output");
     return el.scrollWidth<=el.clientWidth+1&&panel.scrollWidth<=panel.clientWidth+1;
   })));
   await deps.screenshot({path:".artifacts/coding-tool-deps-"+width+".png",animations:"disabled"});
 }
 await page.emulateMedia({reducedMotion:"reduce"});
 assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),"none");
 await page.emulateMedia({reducedMotion:"no-preference"});
 await page.evaluate(()=>localStorage.setItem("paastacode-appearance",JSON.stringify({motion:"reduce"})));
 await page.setViewportSize({width:1440,height:840});
 await page.reload();await page.locator("#sessions button").first().click();
 await deps.waitFor({state:"attached"});
 for(let i=0;i<parts.length&&await collapsed.count();i++)await collapsed.first().click();
 if(!(await panel.isVisible()))await deps.locator("summary").press("Enter");
 await panel.waitFor();
 assert.equal(await page.locator("html").getAttribute("data-pref-motion"),"reduce");
 assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),"none");
 assert.deepEqual(errors,[]);
 console.log("Typed coding cards: native tool fixtures, verified line counts, partial/malformed/empty, no raw source/log/credentials, 320/390/1440, reduced motion.");
}finally{await browser.close();await app.close();}
