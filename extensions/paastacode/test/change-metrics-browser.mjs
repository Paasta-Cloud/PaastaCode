import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,realpath,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from 'playwright';
process.env.PAASTACODE_HOME=resolve('.artifacts/knowledge-review-'+process.pid);
const {startServer}=await import('../src/server.mjs'),{WorkspaceGit}=await import('../src/git.mjs');
const workspace=await realpath(await mkdtemp(join(tmpdir(),'paastacode-review-browser-'))),git=new WorkspaceGit(workspace);
await git.action({action:'init'});await git.call(['config','user.name','Synthetic tester']);await git.call(['config','user.email','synthetic@example.test']);
await writeFile(join(workspace,'app.js'),'const value = 1;\n');await git.action({action:'commit',message:'Fixture base',paths:['app.js']});
await writeFile(join(workspace,'app.js'),'const value = 2;\n');await git.call(['add','--','app.js']);await writeFile(join(workspace,'app.js'),'const value = 3;\n');
const session={id:'ses_review',title:'بازبینی فرم ورود',directory:workspace};
const tool=(command,exit,output)=>({id:command,type:'tool',tool:'bash',state:{status:'completed',input:{command},metadata:exit===null?{}:{exit},output}});
const messages=[{info:{id:'user1',role:'user'},parts:[{type:'text',text:'فرم ورود را بررسی کن'}]},{info:{id:'assistant1',role:'assistant'},parts:[tool('npm test',0,'Synthetic tests passed'),tool('npm run build',1,'Synthetic build failed'),tool('pytest',null,'Synthetic output without exit status'),{id:'observed-edit',type:'tool',tool:'edit',state:{status:'completed',input:{filePath:'app.js'},output:'ویرایش شد'}},{type:'text',text:'نتیجهٔ بررسی آماده است.'}]}];
let configured;
const account={origin:'https://synthetic.test',credentials:{token:'synthetic',aiKey:'synthetic'},async context(){return {account:{id:'user',tenantId:'tenant'},models:[{id:'paasta/deepseek-v4-flash',supported_parameters:['tools'],input_toman_per_million:1,output_toman_per_million:1}]};},async request(){return {};}};
const runtime={url:null,async start(config){configured=config;this.url='http://127.0.0.1:1';},async stop(){this.url=null;},async call(path,options={}){if(path==='/session')return options.method==='POST'?session:[session];if(path==='/session/status')return {};if(path==='/permission')return [];if(path.endsWith('/message'))return messages;return session;}};
const app=await startServer({workspace,account,runtime}),browser=await chromium.launch({headless:true,channel:process.platform==='win32'?'msedge':undefined});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  messages[1].parts.splice(0,4,
    {id:"observed-edit",type:"tool",tool:"edit",state:{status:"completed",input:{filePath:"app.js"},metadata:{filediff:{file:"app.js",additions:2,deletions:1}},output:"ویرایش شد"}},
    {id:"another-edit",type:"tool",tool:"edit",state:{status:"completed",input:{filePath:"app.js"},metadata:{diff:"@@ -0,0 +1 @@\n+another line\n"},output:"ویرایش شد"}},
    {id:"unmeasured-write",type:"tool",tool:"write",state:{status:"completed",input:{filePath:"fresh.js",content:"one\ntwo\nthree\n"},metadata:{filepath:"fresh.js",exists:false},output:"نوشته شد"}}
  );
  await writeFile(join(workspace,"fresh.js"),"new\nhello\n");
  await writeFile(join(workspace,"image.bin"),Buffer.from([0,5,7,9]));
  const api=await fetch(app.url+"/api/git",{headers:{Authorization:"Bearer "+app.capability}}).then(r=>r.json());
  assert.deepEqual(api.files.find(row=>row.path==="app.js").lineCounts,{additions:1,deletions:1},"net HEAD diff, not staged plus working");
  assert.deepEqual(api.files.find(row=>row.path==="fresh.js").lineCounts,{additions:2,deletions:0});
  assert.equal(api.files.find(row=>row.path==="image.bin").lineCounts,null);
  assert.deepEqual(api.lineCounts,{additions:3,deletions:1,counted:2,complete:false});
  await page.goto(app.launchUrl);await page.locator('#sessions button').filter({hasText:'بازبینی فرم ورود'}).click();
  const edit=page.locator('.tool[data-tool="observed-edit"]'),write=page.locator('.tool[data-tool="unmeasured-write"]');
  const run=page.locator(".pc-inline-tools[aria-expanded=false]").first();
  await run.waitFor();await run.click();
  await edit.waitFor();assert.equal(await edit.locator(".pc-line-delta").textContent(),"+2−1");
  assert.equal(await write.locator(".pc-lines-added").count(),0);
  const summary=page.locator(".pc-change-summary");
  await summary.locator("summary").click();
  await summary.locator("pc-change-counter[data-ready=true] .counter").waitFor();
  assert.equal(await summary.locator(".pc-change-heading small").count(),0);
  assert.equal(await summary.locator(".pc-change-file svg").count(),2);
  const a=summary.locator("li").filter({hasText:"app.js"}),b=summary.locator("li").filter({hasText:"fresh.js"});
  assert.equal(await a.locator(".pc-line-delta").textContent(),"+3−1");
  assert.match(await b.locator(".pc-line-unknown").textContent(),/ثبت نشده/);
  assert.match(await summary.locator("p").textContent(),/بعضی تعدادها گزارش نشده‌اند/);
  for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:720});
   assert(await edit.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   assert(await summary.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   await summary.screenshot({path:".artifacts/chat-change-summary-"+width+".png",animations:"disabled"});
  }
  assert.equal(await summary.locator(".pc-change-list").getAttribute("dir"),"ltr");
  assert.equal(await a.locator(".pc-change-file").evaluate(e=>getComputedStyle(e).direction),"ltr");
  assert.equal(await summary.locator(".pc-change-heading").evaluate(e=>getComputedStyle(e).direction),"rtl");
  await a.locator(".pc-change-file").click();
  assert.equal(await page.locator('[data-tool="another-edit"]').evaluate(e=>e.open),true);
  assert.equal(await summary.evaluate(e=>e.open),true);
  await summary.locator(".pc-change-review").click();
  assert.equal(await summary.evaluate(e=>e.open),true);
  await page.locator("#git-files button").filter({hasText:"app.js"}).waitFor();
  assert.equal(await page.locator("#git-files button").filter({hasText:"app.js"}).locator(".pc-line-delta").textContent(),"+1−1");
  assert.equal(await page.locator("#git-summary .pc-line-delta").textContent(),"+3−1");
  assert.deepEqual(errors,[]);
  console.log("PASS actual app browser per-edit lines, partial history stats, protected/binary metrics, Git net totals and 320/390/1440");
}finally{await browser.close();await app.close();assert(workspace.startsWith(join(await realpath(tmpdir()),'paastacode-review-browser-')));await rm(workspace,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
