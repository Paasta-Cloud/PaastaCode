
import assert from "node:assert/strict";
import {resolve,join} from "node:path";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/mentions-browser-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/mentions-browser-workspace-"+process.pid);
await mkdir(workspace,{recursive:true});
let sessions=0,calls=0;const items=new Map(),history=new Map();
const account={origin:"https://console.paasta.cloud",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{id:"desktop-a",tenantId:"tenant-fixture",name:"Test Account"},coding:{mode:"payg",active:true},features:{},
 models:[{id:"fixture",name:"Fixture Model",input_modalities:["text"],supported_parameters:["tools","reasoning_effort"],
 context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200,cache_read_toman_per_million:10}]};},async request(){return {};}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
 if(path==="/session"&&opts.method==="POST"){const id="ses_"+(++sessions),item={id,title:"گفتگوی آزمایشی",directory:workspace};items.set(id,item);history.set(id,[]);return item;}
 if(path==="/session")return [...items.values()];
 if(path==="/session/status")return {};
 const found=/^\/session\/(ses_\w+)(.*)$/.exec(path);
 if(found){
  const [,id,kind]=found;
  if(kind==="/message")return history.get(id)||[];
  if(!kind)return items.get(id);
  if(kind==="/prompt_async"){
    const call=++calls,t=Date.now();
    history.get(id).push({info:{id:"msg_user"+call,role:"user",time:{created:t}},parts:opts.body.parts},
      {info:{id:"msg_assistant"+call,parentID:"msg_user"+call,role:"assistant",modelID:"fixture",providerID:"paasta",time:{created:t,completed:t+1},finish:"stop",
        tokens:{input:80,output:10,reasoning:4,cache:{read:20,write:0}}},parts:[{type:"text",text:"پاسخ آزمایشی"}]});
    return null;
  }
 }
 return [];
}};
const app=await startServer({account,runtime,workspace,auraCanary:true,evolutionCanary:true});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});

try{
 for(const [width,height] of [[1440,840],[390,740],[320,600]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:"reduce"}),errors=[],requests=[];
  page.on("pageerror",error=>errors.push(String(error)));
  page.on("request",r=>{if(r.url().endsWith("/api/prompt")&&r.method()==="POST")requests.push(r.postDataJSON());});
  await page.route("**/api/integrations/mentions",route=>route.fulfill({json:{servers:[
     {name:"vibefarsi",type:"remote",enabled:true,title:"وایب فارسی",description:"طراحی راست چین"},
     {name:"dicode",type:"remote",enabled:true,title:"دیکد"},
     {name:"disabled-example",type:"remote",enabled:false},
     {name:"messenger-fixture",type:"messenger",enabled:true}
  ],skills:[{name:"design-system",enabled:true,description:"طراحی کامپوننت"}]}}));
  await page.goto(app.launchUrl);
  const draft=page.locator("#prompt"),menu=page.locator("#prompt-mentions");
  await draft.waitFor();
  await page.getByRole("button",{name:"افزودن به گفتگو"}).click();
  assert.deepEqual(await page.getByRole("menuitem").allTextContents(),["افزودن فایل یا تصویر","افزودن مهارت یا MCP"]);
  await page.getByRole("menuitem",{name:"افزودن مهارت یا MCP"}).click();
  await menu.getByRole("option").first().waitFor();
  assert.equal(await menu.getByRole("option").count(),3);
  assert.equal(await menu.getByText("messenger-fixture").count(),0);
  assert.equal(await menu.getByText("disabled-example").count(),0);
  let popup=await menu.boundingBox(),box=await draft.boundingBox();
  assert(popup.y+popup.height<=box.y);
  assert(popup.x>=0&&popup.x+popup.width<=width);
  await draft.fill("پیش‌نویس @کامپوننت");
  await menu.getByRole("option",{name:/design-system/}).waitFor();
  assert.equal(await menu.getByRole("option").count(),1);
  await draft.press("Enter");
  assert.equal(await draft.inputValue(),"پیش‌نویس @skill:design-system ");
  await draft.fill("@mcp:di");
  await menu.getByRole("option",{name:/دیکد/}).waitFor();
  await draft.press("Tab");
  assert.equal(await draft.inputValue(),"@mcp:dicode ");
  await draft.fill("@");
  await menu.getByRole("option").first().waitFor();
  await draft.press("ArrowDown");
  await draft.press("Escape");
  assert.equal(await menu.isVisible(),false);
  await draft.fill("email@example.com");
  assert.equal(await menu.isVisible(),false);
  assert.equal(requests.length,0);
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log("Integrated composer menu and mentions passed at 320/390/1440");
}finally{await browser.close();await app.close();}
