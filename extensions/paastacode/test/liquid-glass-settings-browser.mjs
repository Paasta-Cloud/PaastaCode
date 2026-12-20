
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/appearance-glass-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/appearance-glass-project-"+process.pid);
await mkdir(workspace,{recursive:true});
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},
    models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}};},
  async request(){throw Error("unexpected external call");}};
const runtime={url:"http://127.0.0.1:1",async start(){},async stop(){},async call(path){return path==="/session/status"?{}:[];}};
const app=await startServer({account,runtime,workspace,auraCanary:false});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
const prior={theme:"native",accent:"violet",text:"larger",density:"compact",width:"wide",motion:"reduce"};
try{
 for(const [width,fallback,theme,reduced] of [[390,false,"dark",false],[1440,false,"dark",false],[1440,false,"light",false],[390,true,"dark",false],[1440,false,"dark",true]]){
   const page=await browser.newPage({viewport:{width,height:820}});
   page.setDefaultTimeout(7500);
   if(reduced){
     const cdp=await page.context().newCDPSession(page);
     await cdp.send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-transparency",value:"reduce"}]});
     assert.equal(await page.evaluate(()=>matchMedia("(prefers-reduced-transparency: reduce)").matches),true);
   }
   if(fallback)await page.route("**/farsify-activity.js",route=>route.abort());
   await page.addInitScript(prior=>{
     if(!localStorage.getItem("paastacode-appearance"))localStorage.setItem("paastacode-appearance",JSON.stringify(prior));
   },prior);
   await page.goto(app.launchUrl);
   const html=page.locator("html");
   await page.waitForFunction(()=>document.documentElement.dataset.prefGlass==="plain");
   const open=()=>page.locator("#sidebar-settings-open").evaluate(button=>button.click());
   await open();
   const row=page.locator("[data-appearance-row=glass]");
   const button=row.locator(fallback?"#appearance-glass-fallback":".appearance-glass-original [role=switch]");
   await button.waitFor();
   if(theme==="light")await page.locator("#sidebar-setting-theme-toggle").click();
   await page.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme);
   const appearanceStructure=()=>row.evaluate(node=>{
     const css=getComputedStyle(node), options=node.closest(".appearance-options"), rows=[...options.children];
     const [first,second]=rows.map(x=>x.getBoundingClientRect());
     return {radius:css.borderTopLeftRadius,background:css.backgroundColor,gap:second.top-first.bottom};
   });
   const plain=await appearanceStructure();
   const expectedPrefs={...prior,theme:theme==="light"?"light":prior.theme};
   assert.equal(await button.getAttribute("aria-checked"),"false");
   assert.equal(await button.getAttribute("aria-labelledby"),"appearance-glass-label");
   assert.equal(await button.getAttribute("aria-describedby"),"appearance-glass-hint");
   assert.match(await row.innerText(),/Liquid Glass/);
   assert.match(await row.innerText(),/بتا/);
   await button.press("Space");
   await page.waitForFunction(()=>document.documentElement.dataset.prefGlass==="liquid");
   assert.equal(await button.getAttribute("aria-checked"),"true");
   assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("paastacode-appearance"))),{...expectedPrefs,glass:"liquid"});
   assert.equal(await row.evaluate(node=>node.scrollWidth<=node.clientWidth+1),true);
   const soft=await appearanceStructure();
   if (reduced) {
     assert.equal(soft.radius,plain.radius);
     assert.equal(soft.gap,plain.gap);
   } else {
     assert.equal(soft.radius,"14px");
     assert.ok(soft.gap>=8);
     assert.notEqual(soft.background,plain.background);
   }
   if(!reduced&&!fallback){
     const preview=page.locator(".appearance-preview");
     await preview.scrollIntoViewIfNeeded();
     await page.waitForFunction(()=>document.documentElement.hasAttribute("data-liquid-lenses"));
     const copy=preview.locator(".appearance-preview-copy");
     const lens=copy.locator(".pc-vaso-host>[data-vaso]");
     await lens.waitFor();
     await page.waitForFunction(()=>document.querySelector(".appearance-preview-copy .pc-vaso-host feImage")?.getAttribute("href")?.startsWith("blob:"));
     assert.match(await lens.evaluate(el=>getComputedStyle(el).backdropFilter),/vaso-g/);
     // No painted light streaks on the actual screenshot targets.
     for (const target of [row,preview,copy,page.locator("[data-appearance-row=theme]")]){
       assert.equal(await target.evaluate(el=>getComputedStyle(el).backgroundImage),"none");
     }

     const edge=await preview.evaluate(el=>{
       const a=el.getBoundingClientRect(),b=el.querySelector(".appearance-preview-copy").getBoundingClientRect();
       return {left:Math.round(b.left-a.left),top:Math.round(b.top-a.top),bottom:Math.round(b.bottom-a.top)};
     });
     const actual=await preview.screenshot({animations:"disabled"});
     const restore=await lens.evaluate(el=>{const before=el.style.backdropFilter;el.style.backdropFilter="blur(1.45px) saturate(1.2)";return before;});
     const blur=await preview.screenshot({animations:"disabled"});
     await lens.evaluate((el,before)=>el.style.backdropFilter=before,restore);
     const change=await page.evaluate(async ([buffers,edge])=>{
       let w,h;const frames=await Promise.all(buffers.map(async bytes=>{
         const img=await createImageBitmap(new Blob([Uint8Array.from(bytes)],{type:"image/png"}));
         const c=document.createElement("canvas");c.width=w=img.width;c.height=h=img.height;
         const ctx=c.getContext("2d");ctx.drawImage(img,0,0);img.close();return ctx.getImageData(0,0,w,h).data;
       }));
       let changed=0;
       for(let y=edge.top+4;y<Math.min(h,edge.bottom-4);y++)for(let x=edge.left+2;x<Math.min(w,edge.left+20);x++){
         const i=(y*w+x)*4;
         if(Math.abs(frames[0][i]-frames[1][i])+Math.abs(frames[0][i+1]-frames[1][i+1])+Math.abs(frames[0][i+2]-frames[1][i+2])>12)changed++;
       }
       return changed;
     },[[Array.from(actual),Array.from(blur)],edge]);
     assert.ok(change>12,"Rendered chat shapes should bend at the real preview edge: "+change);
     console.log("Settings preview refracted pixels:",width,theme,change);
     if(width===1440)await preview.screenshot({path:".artifacts/liquid-optics-preview-"+theme+".png",animations:"disabled"});
   }
   if(width===1440&&theme==="dark"&&!reduced&&!fallback){
     const accent=page.locator('.appearance-segment-original[data-segment=accent] [role=radio]');
     await accent.first().waitFor();
     const colors=()=>page.evaluate(()=>{
       const css=selector=>getComputedStyle(document.querySelector(selector));
       return {canvas:css("body").backgroundColor,sidebar:css("#rail").backgroundColor,newChat:css("#new").backgroundColor,send:css("#send").backgroundColor,active:css("#local-tab").color};
     });
     const violet=await colors();
     await accent.nth(2).click();
     await page.waitForFunction(()=>document.documentElement.dataset.prefAccent==="teal");
     const teal=await colors();
     assert.equal(teal.canvas,violet.canvas);
     assert.equal(teal.sidebar,violet.sidebar);
     assert.equal(teal.newChat,"rgb(8, 120, 111)");
     assert.equal(teal.send,teal.newChat);
     assert.notEqual(teal.active,violet.active);
     assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("paastacode-appearance")).accent),"teal");
     await accent.nth(1).click();
     await page.waitForFunction(()=>document.documentElement.dataset.prefAccent==="violet");
   }
   await page.screenshot({path:".artifacts/liquid-glass-setting-"+width+"-"+fallback+"-"+theme+"-"+reduced+".png",animations:"disabled"});
   await page.reload();await open();await button.waitFor();
   assert.equal(await html.getAttribute("data-pref-glass"),"liquid");
   assert.equal(await button.getAttribute("aria-checked"),"true");
   await button.click();
   assert.equal(await html.getAttribute("data-pref-glass"),"plain");
   assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("paastacode-appearance"))),{...expectedPrefs,glass:"plain"});
   await page.reload();
   await page.waitForFunction(()=>document.documentElement.dataset.prefGlass==="plain");
   await page.close();
 }
 console.log("Liquid Glass beta opt-in, real SquishSwitch + native fallback, unrelated prefs and on/off persistence verified at 390/1440.");
}finally{await browser.close();await app.close();}
