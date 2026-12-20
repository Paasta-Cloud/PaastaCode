import assert from "node:assert/strict";
import {mkdtemp,writeFile,readFile,realpath} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";
const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-setup-import-")));
await writeFile(join(workspace,"AGENTS.md"),"RULE_FILE_MUST_NOT_BE_READ_DURING_SETUP");
process.env.PAASTACODE_HOME=join(workspace,"isolated-state");
const {startServer}=await import("../src/server.mjs");
let sessions=[],starts=0;
const account={origin:"http://127.0.0.1:1",credentials:null,async context(){return {account:{name:"Fixture",id:"fixture",tenantId:"test"},coding:{mode:"payg"},
 models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:10,output_toman_per_million:20}]};}};
const runtime={url:null,async start(){starts++;this.url="http://127.0.0.1:1";},async stop(){},async call(path,options){
 if(path==="/session"&&options?.method==="POST"){
   const item={id:"ses_import_"+(sessions.length+1),title:options.body.title,directory:workspace};sessions.push(item);return item;
 }
 if(path==="/session")return sessions;
 if(path==="/session/status")return {};
 if(path.endsWith("/message")||path==="/permission"||path==="/question")return [];
 return sessions.find(item=>path==="/session/"+item.id)??{};
}};
const app=await startServer({account,runtime,workspace});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
const entries=[
 ["VS Code","vscode",".md","VS Code local export"],
 ["Grok","grok",".txt","Grok local export"],
 ["Codex","codex",".jsonl","Codex local export"],
 ["Claude Code","claude",".jsonl","Claude local export"]
];
const fileBody=([,source,ext,text])=>ext!==".jsonl"?text:source==="codex"?[
 {type:"session_meta",payload:{token:"fixture-omitted-token"}},
 {type:"response_item",payload:{type:"function_call",name:"read",arguments:"fixture-omitted-tool"}},
 {type:"response_item",payload:{type:"message",role:"user",content:[{type:"input_text",text}]}}
].map(JSON.stringify).join("\n"):[
 {type:"assistant",message:{role:"assistant",content:[{type:"tool_use",input:{ignored:"fixture-omitted-tool"}},{type:"text",text}]}}
].map(JSON.stringify).join("\n");
async function source(panel,label){
 const picker=panel.locator('[data-modal-select="import-source"] [role=combobox]');
 await picker.waitFor();await picker.press("Enter");
 await panel.getByRole("option",{name:label,exact:true}).click();
}
try{
 const requests=[];
 for(const width of [320,1440]){
   const page=await browser.newPage({viewport:{width,height:820}});page.setDefaultTimeout(7500);page.on("pageerror",error=>console.error(error.message));
   page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.includes("/import"))requests.push({path:new URL(r.url()).pathname,body:r.postDataJSON()});});
   await page.goto(app.launchUrl);await page.locator("#first-launch-next").click();
   await page.locator("#first-launch-import").click();
   const panel=page.locator("#import-dialog");
   assert(await panel.locator("#import-rules-row").isHidden());
   for(const entry of entries){
     const [label,id,ext,text]=entry;
     await source(panel,label);
     assert.equal(await panel.locator("#import-source").inputValue(),id);
     await panel.locator("#import-file").setInputFiles({name:"local-fixture"+ext,mimeType:"text/plain",buffer:Buffer.from(fileBody(entry))});
     const done=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/import/setup",{timeout:7500}).catch(async error=>{console.error({width,id,inline:await panel.innerText(),form:await panel.locator("form").evaluate(e=>e.checkValidity()),requests});throw error;});
     await panel.locator("form button[type=submit]").click();
     const result=await (await done).json();
     assert(result.previewOnly===true&&result.token===null);
     await panel.locator("#import-text").getByText(text,{exact:false}).waitFor();
     assert(!JSON.stringify(result).includes("fixture-omitted"));
     assert(!JSON.stringify(result).includes("RULE_FILE_MUST_NOT_BE_READ"));
     assert(await panel.locator("#import-confirm").isHidden());
     assert.equal(sessions.length,0);assert.equal(starts,0);
   }
   await source(panel,"Grok");
   await panel.locator("#import-file").setInputFiles({name:"data.jsonl",mimeType:"text/plain",buffer:Buffer.from("{}")});
   await panel.locator("form button[type=submit]").click();
   await panel.getByText("قالب این فایل برای ابزار انتخابی پشتیبانی نمی‌شود.",{exact:false}).waitFor();
   assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await panel.locator("#import-close").click();
   await page.waitForFunction(()=>document.activeElement?.id==="first-launch-import");
   assert(await page.locator("#first-launch-connect").isVisible());
   await page.close();
 }
 assert.equal(requests.length,8);assert(requests.every(r=>r.path==="/api/import/setup"&&r.body.rules===false));
 assert.equal(await readFile(join(workspace,"AGENTS.md"),"utf8"),"RULE_FILE_MUST_NOT_BE_READ_DURING_SETUP");
 // The same production import dialog after setup still requires an account-bound
 // preview and a separate explicit confirmation; no preview creates a session.
 account.credentials={token:"fixture",aiKey:"fixture"};
 const configured=await browser.newPage();
 await configured.goto(app.launchUrl);
 await configured.locator("#sidebar-settings-open").click();
 await configured.locator("#settings-tab-import-open").click();
 const panel=configured.locator("#import-dialog");
 await source(panel,"Grok");
 await panel.locator("#import-file").setInputFiles({name:"grok.txt",mimeType:"text/plain",buffer:Buffer.from("Verified explicit import")});
 await panel.locator("form button[type=submit]").click();
 await panel.locator("#import-text").getByText("Verified explicit import",{exact:false}).waitFor();
 assert.equal(sessions.length,0);
 await panel.locator("#import-confirm").click();
 await panel.waitFor({state:"hidden"});
 assert.equal(sessions.length,1);assert.equal(sessions[0].title,"ورود از Grok");
 console.log("First-run import: four source choices, no session/account scan or runtime startup on preview, Grok explicit commit, 320/1440.");
}finally{await browser.close();await app.close();}
