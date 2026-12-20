import assert from "node:assert/strict";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {mkdtemp,realpath} from "node:fs/promises";
import {chromium} from "playwright";
const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-browser-cards-")));
process.env.PAASTACODE_HOME=join(workspace,"state");
const {startServer}=await import("../src/server.mjs");
const session={id:"ses_browsercards",title:"Browser cards fixture",directory:workspace};
const hidden="DO_NOT_DISPLAY_PRIVATE_RESULT";
const tool=(id,name,output)=>({id,type:"tool",tool:"paasta_workspace_desktop",state:{status:"completed",title:hidden,input:{action:name,target:"https://fixture.invalid/"+hidden},output:JSON.stringify(output)}});
const samples=[
  tool("open","open",{status:"Navigation started. Wait for the page to load.",secret:hidden}),
  tool("click","click",{clicked:true,other:hidden}),
  tool("layout","layout",{viewport:{width:390,height:840},horizontalOverflowPx:18,offscreenElements:[{tag:hidden}]}),
  tool("error","layout",{error:"Page changed, loading or not visible."}),
  tool("unknown","open",{unknown:hidden}),
  tool("shot","screenshot",{image:"/9j/QM7Kf4="}),
  tool("fallback","screenshot",{ok:false,code:"screenshot-text-fallback",imageSent:false,message:hidden}),
  tool("evidence","screenshot",{ok:true,code:"screenshot-render-evidence",imageSent:false,note:hidden,evidence:{layout:{viewport:{width:586,height:770},horizontalOverflowPx:2,lowContrastSamples:[{label:hidden}]}}}),
  tool("windows","windows",{apps:[{name:hidden}]}),
  tool("winfail","focus",{success:false})
];
const messages=[{info:{id:"msg_user",role:"user"},parts:[{type:"text",text:"Synthetic approved browser fixture."}]},
 {info:{id:"msg_tools",role:"assistant"},parts:samples}];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
 if(path==="/session")return opts.method==="POST"?session:[session];
 if(path==="/session/"+session.id)return session;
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
const page=await browser.newPage({viewport:{width:1440,height:840},colorScheme:"dark"});page.setDefaultTimeout(7500);
const selector=name=>page.locator(`[data-tool="${name}"]`);
const errors=[];page.on("pageerror",error=>errors.push(String(error)));
try{
 await page.goto(app.launchUrl);await page.locator("#sessions button").first().click();
 await selector("open").waitFor({state:"attached"});
 const groups=page.locator(".pc-tool-run[aria-expanded=false]");
 for(let i=0;i<samples.length&&await groups.count();i++)await groups.first().click();
 for(const part of samples){
  await selector(part.id).locator("summary").press("Enter");
  await selector(part.id).locator(".pc-browser-result").waitFor();
 }
 assert.match(await selector("open").innerText(),/بارگذاری هنوز تأیید نشده/);
 assert.match(await selector("click").innerText(),/نتیجهٔ کلیک هنوز بررسی نشده/);
 assert.match(await selector("layout").innerText(),/390 × 840/);
 assert.match(await selector("layout").innerText(),/18/);
 assert.equal(await selector("error").getAttribute("data-status"),"error");
 assert.match(await selector("error").innerText(),/صفحه عوض شده/);
 assert.equal(await selector("unknown").getAttribute("data-status"),"unverified");
 assert.match(await selector("shot").innerText(),/پیش‌نمایش تصویر در این کارت نمایش داده نمی‌شود/);
 assert.match(await selector("fallback").innerText(),/تصویر به مدل ارسال نشد/);
 assert.match(await selector("windows").innerText(),/نام برنامه‌ها/);
 assert.equal(await selector("winfail").getAttribute("data-status"),"error");
 assert.equal(await selector("shot").locator("img").count(),0);
 assert.match(await selector("evidence").innerText(),/586 x 770/);
 assert.match(await selector("evidence").innerText(),/2 px/);
 assert.equal(await selector("evidence").locator("img").count(),0);
 assert(!(await page.locator("#messages").textContent()).includes(hidden));
 assert(!/Navigation started|QM7Kf4/.test(await page.locator("#messages").textContent()));
 assert.equal(await page.locator(".pc-browser-result").first().evaluate(el=>getComputedStyle(el).borderTopWidth),"0px");
 for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:840});
   assert(await page.locator('[data-kind=browser]').evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)));
   if(width!==390)await selector("open").screenshot({path:".artifacts/browser-open-card-"+width+".png",animations:"disabled"});
 }
 assert.deepEqual(errors,[]);
 console.log("Browser cards: dispatch vs page load, click not outcome, bounded structural facts, explicit failures, screenshot receipt, no raw payload, no inner outline, 320/390/1440.");
}catch(error){
 console.error("Page errors",errors);
 console.error("Message preview",(await page.locator("#messages").textContent()).slice(0,200));
 console.error("Available tool identities",await page.locator("[data-tool]").evaluateAll(nodes=>nodes.map(node=>node.getAttribute("data-tool"))));
 throw error;
}finally{await browser.close();await app.close();}
