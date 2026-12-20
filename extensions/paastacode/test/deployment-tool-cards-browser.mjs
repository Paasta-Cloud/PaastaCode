import assert from "node:assert/strict";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {mkdtemp,realpath} from "node:fs/promises";
import {chromium} from "playwright";
const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-deploy-cards-")));
process.env.PAASTACODE_HOME=join(workspace,"state");
const {startServer}=await import("../src/server.mjs");
const session={id:"ses_browsercards",title:"Browser cards fixture",directory:workspace};

const hidden="DO_NOT_DISPLAY_PRIVATE_RESULT";
const id="56afe3c3-6806-4d3e-905a-03eae25bf171",other="713d3bc5-3626-4474-aafb-c39113cc3d18";
const base={id,name:"paasta.deploy_source",project:"sample-project",plan:{name:"Starter",hourly_price_toman:"900"},region:{name:"Region 1"},billing:"payg",expires:Date.now()+300000,source:{fileCount:12,files:[{path:hidden}]},result:{domain:"https://example.test/"+hidden,logs:hidden},error:hidden};
const card=(part,action,output,input={})=>({id:part,type:"tool",tool:"paasta_"+action,state:{status:"completed",title:hidden,input,output:JSON.stringify(output)}});
const samples=[
  card("review","paasta.deploy_source",{...base,status:"review",requiresHumanApproval:true}),
  card("ready","paasta_get_deployment_request",{structuredContent:{...base,status:"ready",result:{...base.result,status:"ready"}},content:[{type:"text",text:hidden}]},{id}),
  card("failed","paasta.get_deployment_request",{content:[{type:"text",text:JSON.stringify({...base,status:"failed"})}]},{id}),
  card("mismatch","paasta.get_deployment_request",{...base,status:"ready",result:{...base.result,status:"ready"}},{id:other}),
  card("expired","paasta.deploy_source",{...base,status:"review",expires:Date.now()-4000}),
  card("quote","paasta.quote_domain",{domain:"sample-project.ir",operation:"register",years:1,priceToman:47100,available:true,secret:hidden},{domain:"sample-project.ir"}),
  card("quoteWrong","paasta_quote_domain",{domain:"sample-project.ir",operation:"register",years:1,priceToman:47100,available:true},{domain:"different.ir"}),
  card("unpriced","paasta.deploy_source",{...base,status:"review",plan:{name:"Starter",hourly_price_toman:"free"}}),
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
  await page.route("**/api/paasta-cloud/overview",route=>route.fulfill({json:{connected:true,projects:{status:"ok",items:[{name:"sample-project",status:"ready"}]},databases:{status:"forbidden",items:[]}}}));
  await page.route("**/api/deployment/job?id="+id,route=>route.fulfill({json:{...base,status:"review",source:{files:[{path:"index.html"}],bytes:7}}}));
  await page.goto(app.launchUrl);await page.locator("#sessions button").first().click();
  await page.locator("#paasta-cloud-open").click();
  const hub=page.locator(".pc-paasta-cloud");await hub.getByText("sample-project",{exact:true}).waitFor();
  await hub.press("Escape");await hub.waitFor({state:"hidden"});
  await selector("review").waitFor({state:"attached"});
  const groups=page.locator(".pc-tool-run[aria-expanded=false]");
  for(let i=0;i<samples.length&&await groups.count();i++)await groups.first().click();
  for(const sample of samples){
    await selector(sample.id).locator("summary").press("Enter");
    await selector(sample.id).locator(".pc-browser-result").waitFor();
    assert.equal(await selector(sample.id).locator("pre,[data-tool-copy]").count(),0);
  }
  assert.equal(await selector("review").getAttribute("data-status"),"pending");
  assert.match(await selector("review").innerText(),/در انتظار تأیید/);
  assert.match(await selector("review").innerText(),/900/);
  assert.equal(await selector("ready").getAttribute("data-status"),"completed");
  assert.match(await selector("ready").innerText(),/پاستا آماده‌بودن سرویس/);
  assert.equal(await selector("failed").getAttribute("data-status"),"error");
  assert.equal(await selector("mismatch").getAttribute("data-status"),"unverified");
  assert.equal(await selector("expired").getAttribute("data-status"),"unverified");
  assert.match(await selector("quote").innerText(),/خریدی انجام نشده/);
  assert.match((await selector("quote").innerText()).replace(/[,٬]/g,""),/47100/);
  assert.equal(await selector("quote").locator("button,a").count(),0);
  assert.equal(await selector("quoteWrong").getAttribute("data-status"),"unverified");
  assert.match(await selector("unpriced").innerText(),/نامشخص/);
  assert(!(await page.locator("#messages").textContent()).includes(hidden));
  assert(!(await page.locator("#messages").textContent()).includes(id));
  await page.evaluate(()=>{
    document.querySelector("#deploy-open").addEventListener("click",event=>{event.preventDefault();event.stopImmediatePropagation();document.body.dataset.deployPanelClick="yes";},true);
  });
  const resultActions=[];
  page.on("request",r=>{if(/deployment\/(approve|reject|request)/.test(r.url()))resultActions.push(r.url());});
  await selector("review").locator(".pc-browser-result button").click();
  const approval=page.locator("#deployment-dialog");await approval.waitFor({state:"visible"});
  assert.equal(await approval.locator("#deploy-target").textContent(),"sample-project");
  assert.equal(await approval.locator("#deploy-confirm").isEnabled(),true);
  await approval.press("Escape");await approval.waitFor({state:"hidden"});
  await page.evaluate(()=>{
    document.body.dataset.deployPanelClick="no";
    document.addEventListener("paastacode:deployment-review",event=>{
      event.preventDefault();document.body.dataset.deployRequest=event.detail.id;
    },{once:true});
  });
  await selector("review").locator(".pc-browser-result button").click();
  assert.equal(await page.locator("body").getAttribute("data-deploy-request"),id);
  assert.equal(await page.locator("body").getAttribute("data-deploy-panel-click"),"no");
  assert.deepEqual(resultActions,[]);
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:840});
    assert(await page.locator("[data-deployment-card]").evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)));
  }
  assert.deepEqual(errors,[]);
  console.log("Deployment tool cards: actionable review, verified status snapshots, masking, no charge estimate invented, opens existing panel, 320/390/1440.");
}catch(error){console.error(errors, (await page.locator("body").innerText()).slice(0,1300));throw error;}finally{await browser.close();await app.close();}
