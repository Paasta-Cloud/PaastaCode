import assert from "node:assert/strict";
import {mkdtemp,mkdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";
const root=await mkdtemp(join(tmpdir(),"paasta-budget-ui-"));
process.env.PAASTACODE_HOME=join(root,"state");
const ws=join(root,"project");await mkdir(ws);
const {startServer}=await import("../src/server.mjs");
let owner="example",runs=0;
const account={origin:"https://example.test",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{name:"Test",id:owner,tenantId:"test"},coding:{mode:"subscription"},features:{taskBudgets:true},models:[]};}};
const runtime={url:"http://127.0.0.1:1",async stop(){},async call(path){if(path==="/session/status")return {};if(path.includes("prompt"))runs++;return [];}}; 
let app=await startServer({account,runtime,workspace:ws});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
const page=await browser.newPage();await page.addInitScript(()=>{window.paastacodeDesktop={nativeWorkspace:true,onShortcut(){},onDraft(){},layout(){}};});
try{
 await page.goto(app.launchUrl);
 await page.locator("#new").waitFor();
 const state=()=>fetch(app.url+"/api/state",{headers:{Authorization:"Bearer "+app.capability}}).then(r=>r.json());
 for(const key of ["projectBudget","taskBudgetDefault"])assert.equal((await state())[key],undefined);
 assert.equal((await state()).teamBudgetDefault,undefined,"no default team budget");
 assert.equal(await page.locator("#project-budget-setup,#task-budget-controls,#settings-tab-budget").count(),0);
 await app.close(); app=await startServer({account,runtime,workspace:ws});
 assert.equal((await state()).projectBudget,undefined);
 owner="other";assert.equal((await state()).projectBudget,undefined);
 assert.equal(runs,0);
 console.log("The desktop app has no first-open project-cap prompt or settings and sends no paid request.");
}finally{await browser.close();await app.close();}
