import assert from "node:assert/strict";
import {resolve} from "node:path";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/chat-table-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const session={id:"ses_table",title:"Table fixture",directory:process.cwd()};
const markdown=String.raw`| **Name** | Region |
| :--- | :---: |
| x\|y | [safe](https://example.test/) |
| <img src=x> | [unsafe](javascript:alert) |
| =formula | [credentialed](https://u:p@example.test/) |`;
const messages=[{info:{id:"msg_table",role:"assistant"},parts:[{type:"text",text:markdown}]}];
const account={origin:"https://example.test",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"fixture",tenantId:"fixture",name:"Fixture",balanceToman:10000},models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300}]};}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,options={}){if(path==="/session")return options.method==="POST"?session:[session];if(path==="/session/"+session.id)return session;if(path.endsWith("/message"))return messages;if(path==="/session/status")return {};if(path==="/permission")return [];throw Error(path);}};
const app=await startServer({account,runtime});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined,headless:true});
try{
  const page=await browser.newPage({viewport:{width:1440,height:840}});
  // Never read or overwrite the user's clipboard. Capture what the real click writes.
  await page.addInitScript(()=>{
    navigator.clipboard.write=async items=>{
      if(window.rejectRich)throw Error("rich denied");
      const item=items[0];
      window.copied=Object.fromEntries(await Promise.all(item.types.map(async type=>[type,await (await item.getType(type)).text()])));
    };
    navigator.clipboard.writeText=async text=>{if(window.rejectPlain)throw Error("plain denied");window.copied={"text/plain":text};};
  });
    page.on("pageerror",error=>console.error(error.message));
  page.on("response",response=>{if(response.status()>=400)console.error(response.status(),new URL(response.url()).pathname);});
  await page.goto(app.launchUrl);
  const skip=page.locator("#first-launch-skip");
  try{await skip.click({timeout:1800});}catch{}
  try{await page.locator("#sessions button").first().click({timeout:8000});}
  catch(error){console.error((await page.locator("body").innerText()).slice(0,2000));throw error;}
  const box=page.locator("[data-message=msg_table] .chat-table-box");
  await box.waitFor();
  await page.setViewportSize({width:320,height:800});
  assert.equal(await box.getByRole("columnheader").count(),2);
  assert.equal(await box.locator("tbody tr").count(),3);
  assert.equal(await box.locator("td[data-align=center]").count(),3);
  assert.equal(await box.locator("a").count(),1);
  assert.equal(await box.locator("img").count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const copy=box.getByRole("button");
  await copy.focus();await page.keyboard.press("Enter");
  await page.waitForFunction(()=>window.copied?.["text/html"]);
  const rich=await page.evaluate(()=>window.copied);
  assert.match(rich["text/html"],/<strong>Name<\/strong>/);
  assert.match(rich["text/html"],/<table.*<thead>.*<tbody>/);
  assert.match(rich["text/html"],/href="https:\/\/example.test\/"/);
  assert.doesNotMatch(rich["text/html"],/href="javascript:|<img|href="https:\/\/u:p@/);
  assert.match(rich["text/plain"],/Name\tRegion\nx\|y\tsafe\n/);
  assert.match(rich["text/plain"],/\n'=formula\t/);
  await page.evaluate(()=>{window.rejectRich=true;window.copied=null;});
  await copy.click();await page.waitForFunction(()=>window.copied?.["text/plain"]);
  assert.deepEqual(await page.evaluate(()=>window.copied),{"text/plain":rich["text/plain"]});
  await page.evaluate(()=>{window.rejectPlain=true;});await copy.click();
  await page.waitForFunction(()=>getSelection().toString().includes("x|y"));
  await page.screenshot({path:".artifacts/chat-table-320.png"});
  await page.setViewportSize({width:1440,height:840});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log("PASS actual chat table: structured HTML, TSV, credential/unsafe-link and literal markup guard, keyboard, fallback and narrow layout");
}finally{await browser.close();await app.close();}
