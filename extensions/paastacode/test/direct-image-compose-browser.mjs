import assert from "node:assert/strict";
import {chromium} from "playwright";
import {mkdtemp,mkdir,rm,realpath} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {noisyPng} from "./attachment-fixtures.mjs";

const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-direct-image-compose-")));
const workspace=join(root,"workspace");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"account");
const {startServer}=await import("../src/server.mjs");
let app,browser;
try{
 const glm="z-ai/glm-5.3-flash",unsupported="fixture-alternate",id="ses_directImageFixture";
 const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},
   models:[glm,unsupported].map(id=>({id,name:id,input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200})),features:{}};},
  async request(){throw Error("unexpected external call");}};
 const current={id,directory:workspace,title:"Synthetic"};
 const runtime={engineVersion:"2.6.4",async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,options){
  if(path==="/session")return options?.method==="POST"?current:[current];
  if(path==="/session/"+id)return current;
  if(path==="/session/status")return {};
  return [];
 }};
 app=await startServer({workspace,account,runtime,auraCanary:false});
 browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
 const page=await browser.newPage(),sent=[];
 page.setDefaultTimeout(7500);
 await page.route(app.url+"/api/state",async route=>{
  const response=await route.fetch(),data=await response.json();
  await route.fulfill({response,json:{...data,directImageModels:[glm],directPdfModels:[glm]}});
 });
 await page.route(app.url+"/api/prompt",route=>{
  sent.push(route.request().postDataJSON());
  return route.fulfill({status:400,json:{error:"fixture rejects after recording the wire"}});
 });
 await page.goto(app.launchUrl);
 const choose=model=>page.locator("#model").evaluate((select,id)=>{select.value=id;select.dispatchEvent(new Event("change",{bubbles:true}));},model);
 await page.locator('#model option[value="z-ai/glm-5.3-flash"]').waitFor({state:"attached"});
 await choose(glm);
 const valid=noisyPng(1200,1100);
 assert.ok(valid.length>1.5*1024*1024&&valid.length<=4*1024*1024);
 const files=page.locator("#attachment-files");
 await files.setInputFiles({name:"synthetic.png",mimeType:"image/png",buffer:valid});
 await page.locator('.pc-attachment-name[title="synthetic.png"]').waitFor({state:"attached"});
 await page.locator("#prompt").evaluate(node=>{node.value="Inspect this synthetic image";});
 await choose(unsupported);
 await page.locator("#composer").evaluate(form=>form.requestSubmit());
 assert.equal(sent.length,0);
 await choose(glm);
 const captured=page.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname==="/api/prompt");
 await page.locator("#composer").evaluate(form=>form.requestSubmit());
 assert.equal((await captured).status(),400);
 assert.equal(sent.length,1);
 assert.equal(sent[0].model,glm);assert.equal(sent[0].directImage,true);assert.equal(sent[0].attachments.length,1);
 assert.equal(sent[0].attachments[0].name,"synthetic.png");
 assert.deepEqual(Buffer.from(sent[0].attachments[0].data,"base64"),valid);
 await page.locator('.pc-attachment-name[title="synthetic.png"]').waitFor({state:"attached"});
 await page.locator(".pc-attachment-remove").click();
 const tooLarge=Buffer.concat([valid,Buffer.alloc(4*1024*1024-valid.length+1)]);
 await files.setInputFiles({name:"oversize.png",mimeType:"image/png",buffer:tooLarge});
 await page.waitForFunction(()=>document.querySelector("#attachment-files").value==="");
 assert.equal(await page.locator('.pc-attachment-name[title="oversize.png"]').count(),0);
 await files.setInputFiles([
  {name:"synthetic.png",mimeType:"image/png",buffer:valid},
  {name:"text.txt",mimeType:"text/plain",buffer:Buffer.from("not part of direct image")},
 ]);
 await page.waitForFunction(()=>document.querySelector("#attachment-files").value==="");
 assert.equal(await page.locator(".pc-attachment-name").count(),0);
 assert.equal(sent.length,1);
 const plus=page.locator("#prompt-plus"),menu=page.locator(".context-menu:popover-open"),pdfAction=page.getByRole("menuitem",{name:/PDF/});
 await choose(glm);assert.equal(await pdfAction.isVisible(),false);
 await plus.click();await pdfAction.waitFor();assert.equal(await menu.count(),1);
 await page.keyboard.press("Escape");assert.equal(await pdfAction.isVisible(),false);assert.equal(await plus.evaluate(n=>n===document.activeElement),true);
 await choose(unsupported);await plus.click();await menu.waitFor();assert.equal(await pdfAction.count(),0);await page.keyboard.press("Escape");
 await choose(glm);await plus.click();
 const chooserPromise=page.waitForEvent("filechooser");await pdfAction.click();const chooser=await chooserPromise;
 const original=Buffer.from("%PDF-1.4\n% synthetic only\n%%EOF\n");
 await chooser.setFiles({name:"synthetic-direct.pdf",mimeType:"application/pdf",buffer:original});
 await page.locator('.pc-attachment-name[title="synthetic-direct.pdf"]').waitFor({state:"attached"});
 assert.equal(await pdfAction.isVisible(),false);assert.equal(sent.length,1);
 const pdfPosted=page.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname==="/api/prompt");
 await page.locator("#composer").evaluate(form=>form.requestSubmit());await pdfPosted;
 assert.equal(sent[1].directPdf,true);assert.deepEqual(Buffer.from(sent[1].attachments[0].data,"base64"),original);
 console.log("App composer direct image fixture: unchanged bytes, one explicit send, no fallback on model change, draft survives failure. Direct PDF appears only inside +, keeps keyboard focus and preserves bytes.");
}finally{await browser?.close();await app?.close();if(await realpath(root)===root&&dirname(root)===temp)await rm(root,{recursive:true,force:true});}
