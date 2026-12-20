import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/farsify-copy-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/farsify-copy-workspace-"+process.pid);
await mkdir(workspace,{recursive:true});
const id="ses_tools",session={id,title:"Tool cards fixture",directory:workspace};
const longValue="fixture-line-value";
const lines=Array.from({length:190},(_,i)=>"const sample"+i+" = '"+longValue.repeat(6)+"';");
const source=lines.join("\n");
const tool=(id,name,state)=>({id,type:"tool",tool:name,state});
const cards={info:{id:"msg_tool_types",role:"assistant"},parts:[
 tool("f-c","read",{status:"completed",output:"fixture",metadata:{display:{type:"file",path:"src/fixture.ts",text:source,lineStart:1,lineEnd:190,totalLines:190}}}),
 tool("search","websearch",{status:"completed",input:{query:"جستجوی نمونه"},output:"نتیجهٔ تست <img src=x onerror=alert(1)>"}),
 tool("cmd","bash",{status:"error",input:{command:"npm run fixture"},error:"fixture error"}),
 tool("browser","browser_browser_snapshot",{status:"completed",output:"snapshot fixture"}),
 tool("question","question",{status:"completed",output:"question fixture"}),
 tool("skill","skill",{status:"completed",output:"skill fixture"}),
 tool("other","random_fixture",{status:"pending",input:{description:"عملیات نمونه"}}),
 {id:"note",type:"reasoning",text:"یادداشت بررسی نمونه"}
]};
const group={info:{id:"msg_tool_group",role:"assistant"},parts:[
 tool("gp-a","read",{status:"completed",output:"گام ۱"}),
 tool("gp-b","glob",{status:"completed",output:"گام ۲"}),
 tool("gp-c","write",{status:"completed",output:"گام ۳"})
]};
const fence=String.fromCharCode(96).repeat(3), fencedSource=["const html = '<img src=x onerror=alert(1)>';","  const text = \"a & b\";",...lines.slice(0,27)].join("\n");
const markdown={info:{id:"msg_fenced",role:"assistant"},parts:[{id:"fenced",type:"text",text:fence+"ts\n"+fencedSource+"\n"+fence}]};
const messages=[cards,group,markdown];
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},
 models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
 input_toman_per_million:100,output_toman_per_million:200}],features:{}};},async request(){throw Error("unexpected external call");}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
 if(path==="/session")return opts.method==="POST"?session:[session];
 if(path==="/session/"+id)return session;
 if(path==="/session/"+id+"/message")return messages;
 if(path==="/session/status")return {};
 return [];
}};
const app=await startServer({account,runtime,workspace,auraCanary:false});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const [width,motion] of [[320,"reduce"],[1440,"no-preference"]]){
   const page=await browser.newPage({viewport:{width,height:820},reducedMotion:motion}),errors=[],unsafe=[];
   page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));page.on("dialog",d=>{unsafe.push(d.message());void d.dismiss();});
   await page.addInitScript(()=>{
    navigator.clipboard.writeText=async text=>{if(window.rejectCopy)throw Error("fixture block");window.lastCopiedTool=text;};
    document.queryCommandSupported=command=>command==="copy"&&window.allowLegacyCopy===true;
    document.execCommand=command=>{
     if(command!=="copy"||!window.allowLegacyCopy)return false;
     window.lastCopiedLegacy=document.activeElement.value;
     return true;
    };
   });
   await page.goto(app.launchUrl);
   await page.locator("#sessions button[data-session]").first().waitFor({state:"attached"});
   await page.locator("#sessions button[data-session]").first().evaluate(button=>button.click());
   const box=page.locator('[data-message=msg_fenced] .chat-code-box'),code=box.locator("pre>code");
   await box.locator("figcaption").scrollIntoViewIfNeeded();
   const copy=box.locator('pc-farsify-copy[data-farsify="save-button"] button');
   await copy.waitFor();
   assert.equal(await code.innerText(),fencedSource);
   assert.equal(await box.locator("img").count(),0);
   assert.equal(await box.locator(".code-gutter").innerText(),Array.from({length:29},(_,i)=>String(i+1)).join("\n"));
   await page.evaluate(()=>window.rejectCopy=true);
   await copy.press("Enter");
   await box.locator(".chat-code-warning").waitFor();
   assert.equal(await box.getAttribute("data-expanded"),"true");
   assert.equal(await page.evaluate(()=>getSelection().toString()),fencedSource);
   await page.evaluate(()=>window.rejectCopy=false);
   await copy.press("Space");
   await page.waitForFunction(text=>window.lastCopiedTool===text,fencedSource);
   await page.waitForFunction(()=>document.querySelector('[data-message=msg_fenced] pc-farsify-copy button')?.textContent.replace(/\s/g,"")==="کپیشد");
   await box.locator("figcaption").screenshot({path:".artifacts/farsify-code-copy-"+width+".png",animations:"disabled"});
   const file=page.locator("[data-tool=f-c]");
   await file.locator("summary").scrollIntoViewIfNeeded();await file.locator("summary").press("Enter");
   const readCopy=file.locator('pc-farsify-copy[data-farsify="save-button"] button');
   await readCopy.waitFor();
   assert.equal(await file.locator(".tool-read-line").count(),160);
   assert.equal(await file.locator(".tool-read-number").first().innerText(),"1");
   await page.evaluate(()=>{window.rejectCopy=true;window.allowLegacyCopy=true;});
   await readCopy.press("Enter");
   await page.waitForFunction(text=>window.lastCopiedLegacy===text,source);
   assert.equal(await page.locator(".pc-copy-fallback").count(),0);
   assert.equal(await readCopy.evaluate(el=>el===document.activeElement),true);
   await file.locator(".tool-read-more").click();
   assert.equal(await file.locator(".tool-read-line").count(),190);
   assert.equal(await file.locator(".tool-read-number").last().innerText(),"190");
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(errors,[]);assert.deepEqual(unsafe,[]);
   await page.close();
 }
 console.log("Farsify SaveButton on actual code/file cards: literal content, keyboard clipboard, failure fallback, full file despite pagination, 320/1440");
}finally{await browser.close();await app.close();}
