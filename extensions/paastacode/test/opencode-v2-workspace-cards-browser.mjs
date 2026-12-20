
import assert from "node:assert/strict";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {mkdtemp,realpath} from "node:fs/promises";
import {chromium} from "playwright";
import {projectOpenCodeV2ReadOnlyTranscript} from "../src/opencode-v2-transcript.mjs";
const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-workspace-summary-cards-")));
process.env.PAASTACODE_HOME=join(workspace,"state");
const {startServer}=await import("../src/server.mjs");
const session={id:"ses_toolcards",title:"Scoped Workspace Fixture",directory:workspace};
const sample=(id,name,value)=>({type:"tool",id,name,executed:false,time:{created:10,ran:11,completed:12},state:{status:"completed",input:{},content:[{type:"text",text:JSON.stringify(value)}]}});
const messages=projectOpenCodeV2ReadOnlyTranscript([
 {id:"msg_toolcards_user",sessionID:session.id,type:"user",time:{created:1},payload:{text:"Synthetic scoped review",files:[]}},
 {id:"msg_toolcards_result",sessionID:session.id,type:"assistant",time:{created:2,completed:20},finish:"stop",content:[
   sample("scoped_inventory","paasta_scope_workspace_inventory",{entries:[{path:"DO_NOT_DISPLAY_PRIVATE",kind:"file"},{path:"fixture",kind:"directory"}],limited:true}),
   sample("scoped_check","paasta_scope_project_inspection",{operation:"read_ranges",results:[{path:"DO_NOT_DISPLAY_PRIVATE",lines:[{line:1,text:"HIDDEN_SOURCE"}]},{error:"unavailable"}]}),
   sample("scoped_error","paasta_scope_project_inspection",{operation:"find_text",results:[{error:"unavailable"}]}),
   {type:"text",text:"Fixture complete."}
 ]}
],{sessionId:session.id});
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
 if(path==="/session")return opts.method==="POST"?session:[session];
 if(path==="/session/"+session.id)return session;if(path.endsWith("/message"))return messages;
 if(path==="/session/status")return {};return [];
}};
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{name:"Fixture",id:"fixture",tenantId:"test"},coding:{mode:"payg"},
 models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
 input_toman_per_million:10,output_toman_per_million:20}]};}};
const app=await startServer({account,runtime,workspace});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:840}});page.setDefaultTimeout(7500);
 const errors=[];page.on("pageerror",error=>errors.push(String(error)));
 await page.goto(app.launchUrl);await page.locator("#sessions button").first().click();
 const cards=page.locator("[data-workspace-summary]");await cards.first().waitFor({state:"attached"});
 const groups=page.locator(".pc-tool-run[aria-expanded=false]");for(let i=0;i<3&&await groups.count();i++)await groups.first().click();
 assert.equal(await cards.count(),3);
 for(let i=0;i<3;i++){await cards.nth(i).locator("summary").press("Enter");await cards.nth(i).locator(".pc-browser-result").waitFor();}
 assert.match(await cards.nth(0).innerText(),/فهرست محدود است/);
 assert.match(await cards.nth(1).innerText(),/موارد بدون نتیجه/);
 assert.equal(await cards.nth(1).getAttribute("data-status"),"completed");
 assert.equal(await cards.nth(2).getAttribute("data-status"),"error");
 assert.doesNotMatch(await page.locator("#messages").textContent(),/DO_NOT_DISPLAY_PRIVATE|HIDDEN_SOURCE/);
 for(const width of [1440,390,320]){await page.setViewportSize({width,height:840});assert(await cards.evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)));}
 assert.deepEqual(errors,[]);
 console.log("Scoped summary cards: limited inventory, partial and failed inspections, no raw paths or contents, 1440/390/320 passed.");
}finally{await browser.close();await app.close();}
