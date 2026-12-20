
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdtemp,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {chromium} from "playwright";
const workspace=await realpath(await mkdtemp(resolve(tmpdir(),"paasta-conversations-")));
process.env.PAASTACODE_HOME=resolve(workspace,"state-fixture");
const {startServer}=await import("../src/server.mjs");
const cloudRows=new Map();
const cloudID="abcdef11-1111-4111-8111-111111111111",otherID="abcdef22-2222-4222-8222-222222222222";
for(const [id,title] of [[cloudID,"گفتگوی حساب اول"],[otherID,"گفتگوی حساب دوم"]])cloudRows.set(id,{id,title,revision:1,features:{conditionalDelete:true},snapshot:{version:1,messages:[{role:"user",text:"متن ثابت آزمایشی"}]}});
const ownership={id:"synthetic",tenantId:"test",name:"حساب تست"};
const cloudWrites=[];
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:ownership,models:[{id:"synthetic",name:"مدل آزمایشی",supported_parameters:["tools"],input_toman_per_million:1,output_toman_per_million:1}]};},
  async request(path,options={}){
    const url=new URL(path,this.origin);
    if(url.pathname!=="/api/paastacode/sessions")return {};
    const id=url.searchParams.get("id"),current=cloudRows.get(id||options.body?.id);
    if(options.method==="PUT"){
      if(options.body.revision!==current.revision)throw Object.assign(Error("stale"),{status:409});
      assert.deepEqual(options.body.snapshot,current.snapshot);
      cloudWrites.push("PUT:"+current.id);Object.assign(current,{title:options.body.title,revision:current.revision+1});return structuredClone(current);
    }
    if(options.method==="DELETE"){
      if(Number(url.searchParams.get("revision"))!==current.revision)throw Object.assign(Error("stale"),{status:409});
      cloudWrites.push("DELETE:"+id);cloudRows.delete(id);return {ok:true};
    }
    if(id)return structuredClone(current);
    return {sessions:[...cloudRows.values()].map(({id,title,revision})=>({id,title,revision}))};
  }
};
let app,browser;
try{
 app=await startServer({workspace,account,deployment:{state:async()=>({connected:false})}});
 const headers={Authorization:"Bearer "+app.capability,"Content-Type":"application/json"};
 const call=async(path,payload)=>{
   const response=await fetch(app.url+"/api/"+path,{headers,...(payload?{method:"POST",body:JSON.stringify(payload)}:{})});
   const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;
 };
 await call("state");await call("ready",{});
 const [one,two,three]=[await call("sessions",{}),await call("sessions",{}),await call("sessions",{})];
 for(const [item,title] of [[one,"گفتگوی محلی یک"],[two,"گفتگوی محلی دو"],[three,"گفتگوی حفظ‌شده"]]){
   const {results}=await call("conversations/manage",{scope:"local",action:"rename",title,items:[{id:item.id,title:"گفتگوی جدید"}]});
   assert.equal(results[0].ok,true,JSON.stringify(results));
 }
 assert.equal((await fetch(app.url+"/api/conversations/manage",{method:"POST",body:"{}"})).status,401);
 let conflict=await call("conversations/manage",{scope:"cloud",action:"delete",items:[{id:cloudID,revision:2}]});
 assert.equal(conflict.results[0].ok,false);assert.deepEqual(cloudWrites,[]);
 browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
 const page=await browser.newPage({viewport:{width:1440,height:840}}),errors=[];
 page.on("pageerror",error=>errors.push(error.message));
 const changes=[];
 page.on("request",r=>{if(r.url().endsWith("/api/conversations/manage"))changes.push(r.postDataJSON());});
 const manage=page.locator("#manage-sessions"),rename=page.locator("#session-rename"),del=page.locator("#session-delete");
 const dialog=page.locator("#session-manage-dialog");
 const confirm=()=>dialog.locator("#session-manage-apply").click();
 const row=id=>page.locator('[data-session="'+id+'"]');
 await page.goto(app.launchUrl);
 await row(one.id).waitFor();
 const pos=await manage.boundingBox();
 await page.mouse.move(pos.x+pos.width/2,pos.y+pos.height/2);
 await page.mouse.down();
 assert(await manage.evaluate(el=>getComputedStyle(el).transform==="none"&&getComputedStyle(el).filter==="none"));
 await page.mouse.up();
 await row(one.id).click();
 assert.equal(await page.getByRole("button",{name:"تغییر نام گفتگو",exact:true}).locator("svg[aria-hidden=true]").count(),1);
 assert.equal(await page.getByRole("button",{name:"حذف گفتگوهای انتخاب‌شده",exact:true}).locator("svg[aria-hidden=true]").count(),1);
 assert.equal(await row(one.id).getAttribute("aria-pressed"),"true");
 assert(await row(one.id).locator('.session-marker').evaluate(el=>!el.textContent&&getComputedStyle(el,'::after').clipPath.startsWith('polygon')));

 assert.notEqual(await row(one.id).getAttribute("aria-current"),"true");
 await rename.click();
 await dialog.locator("#session-manage-name").fill("عنوان تازهٔ محلی");
 await confirm();await row(one.id).getByText("عنوان تازهٔ محلی",{exact:true}).waitFor();
 await row(one.id).click();await row(two.id).click();await del.click();await dialog.waitFor({state:"visible"});
 assert.match(await dialog.locator("#session-manage-detail").textContent(),/همین دستگاه/);
 assert.equal(await dialog.locator("li").count(),2);
 const safeDismiss=dialog.locator('.pa-modal-dismiss[data-farsify="sling-button"] button');
 await safeDismiss.waitFor();await safeDismiss.press("Enter");
 await dialog.waitFor({state:"hidden"});
 assert.equal(await dialog.evaluate(el=>el.returnValue),"cancel");
 assert.equal(changes.length,1,"Cancelling cannot send a delete request");
 await page.setViewportSize({width:320,height:820});
 await page.locator("#menu").click();
 const search=page.locator("#session-search");
 await search.fill("محلی");
 assert(await row(one.id).isVisible());assert(await row(two.id).isVisible());assert(!await row(three.id).isVisible());
 await page.screenshot({path:".artifacts/conversations-selection-320.png",animations:"disabled"});
 await del.click();await dialog.waitFor({state:"visible"});
 assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth));
 await page.screenshot({path:".artifacts/conversations-confirm-320.png",animations:"disabled"});
 await confirm();
 await row(one.id).waitFor({state:"detached"});
 await row(two.id).waitFor({state:"detached"});
 assert.deepEqual((await call("sessions")).map(s=>s.id),[three.id]);
 assert.equal(cloudRows.size,2,"Local deletion cannot delete account copies");
 await page.locator("#session-search-clear").click();
 await page.locator("#cloud-tab").click();await row(cloudID).waitFor();
 await manage.click();await row(cloudID).click();await rename.click();
 await dialog.locator("#session-manage-name").fill("عنوان تازهٔ حساب");
 await confirm();await row(cloudID).getByText("عنوان تازهٔ حساب",{exact:true}).waitFor();
 assert.equal(cloudRows.get(cloudID).snapshot.messages[0].text,"متن ثابت آزمایشی");
 await page.locator("#session-select-all").click();await del.click();await dialog.waitFor({state:"visible"});
 assert.match(await dialog.locator("#session-manage-detail").textContent(),/حساب پاستا/);
 await confirm();
 await row(cloudID).waitFor({state:"detached"});await row(otherID).waitFor({state:"detached"});
 assert.deepEqual(cloudWrites,["PUT:"+cloudID,"DELETE:"+cloudID,"DELETE:"+otherID]);
 assert.deepEqual((await call("sessions")).map(s=>s.id),[three.id]);
 assert.deepEqual(errors,[]);
 console.log("PASS: real OpenCode rename/delete, narrow selection, cancellation, local/cloud independence and conditional cloud fixture");
}finally{await browser?.close();await app?.close();}
