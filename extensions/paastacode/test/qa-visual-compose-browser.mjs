
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {mkdtemp,mkdir,rm,realpath} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-qa-compose-")));
const workspace=join(root,"workspace");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"account");
const {startServer}=await import("../src/server.mjs");let app,browser;
try{
 const glm="z-ai/glm-5.3-flash",id="ses_qaCompose";
 const item={id,directory:workspace,title:"Synthetic"};
 const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
   async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"subscription",active:true},
     models:[{id:glm,name:glm,codingSubscription:true,input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}};}};
 const runtime={restricted:true,workspaceReadEnabled:true,engineVersion:"2.6.4",async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,options){
  if(path==="/session")return options?.method==="POST"?item:[item];
  if(path==="/session/"+id)return item;
  if(path==="/session/status")return {};
  return [];
 }};
 app=await startServer({workspace,account,runtime,daemon:true,auraCanary:false});
 browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
 const page=await browser.newPage({viewport:{width:390,height:780}});let primary=0,qa=0;
 const target="http://127.0.0.1:3010/preview";
 const responseQueue=[{code:"qa-vision-preview-required"},{code:"qa-vision-denied"},{code:"qa-vision-ok",observations:[{kind:"clipping",region:"top_left",severity:"minor"},{kind:"UNTRUSTED_DATA",region:"center",severity:"major"}]}];
 await page.route(app.url+"/api/v2/qa/review",route=>{
  qa++;assert.deepEqual(route.request().postDataJSON(),{id,model:glm,...(qa>=2?{previewUrl:target}:{})});
  return route.fulfill({status:200,json:responseQueue.shift()});
 });
 await page.route(app.url+"/api/prompt",route=>{primary++;return route.fulfill({status:400,json:{error:"fixture"}});});
 await page.goto(app.launchUrl);
 await page.locator('#model option[value="z-ai/glm-5.3-flash"]').waitFor({state:"attached"});
 await page.locator("#model").evaluate((n,m)=>{n.value=m;n.dispatchEvent(new Event("change",{bubbles:true}));},glm);
 const prompt=page.locator("#prompt"),dialog=page.locator("#qa-current-review");
 await prompt.evaluate(n=>{n.value="/qa";});await page.locator("#composer").evaluate(n=>n.requestSubmit());
 await dialog.locator("form input").waitFor();assert.equal(qa,1);assert.equal(primary,0);
 await dialog.locator("form input").fill(target);await dialog.locator("form button").click();
 await dialog.getByRole("status").filter({hasText:/تأیید نشد|not approved/}).waitFor();assert.equal(qa,2);assert.equal(primary,0);
 await dialog.getByRole("button",{name:/بستن|Close/}).click();await dialog.waitFor({state:"detached"});
 const explicit="/qa "+target;
 await prompt.evaluate((n,value)=>{n.value=value;},explicit);await page.locator("#composer").evaluate(n=>n.requestSubmit());
 await dialog.locator("li").first().waitFor();assert.equal(qa,3);assert.equal(primary,0);
 assert.equal(await dialog.locator("li").count(),1);assert.doesNotMatch(await dialog.textContent(),/UNTRUSTED/);
 await dialog.getByRole("button",{name:/افزودن نتیجه|Add result/}).click();await dialog.waitFor({state:"detached"});
 assert.match(await prompt.inputValue(),/Clipping|بریدگی/);
 const natural="از ابزار QA برای تست ظاهر استفاده کن "+target;
 const post=page.waitForRequest(r=>new URL(r.url()).pathname==="/api/prompt");
 await prompt.evaluate((n,value)=>{n.value=value;},natural);await page.locator("#composer").evaluate(n=>n.requestSubmit());
 const sent=(await post).postDataJSON();assert.equal(sent.text,natural);assert.equal(sent.workspaceTools,true);
 assert.equal(await dialog.count(),0);assert.equal(qa,3);
 console.log("Explicit /qa opens the user-entered URL with separate consent, while a natural QA request reaches the main model.");
}finally{await browser?.close();await app?.close();if(await realpath(root)===root&&dirname(root)===temp)await rm(root,{recursive:true,force:true});}

