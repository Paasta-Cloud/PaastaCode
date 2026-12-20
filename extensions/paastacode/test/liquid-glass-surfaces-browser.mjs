
import {chromium} from "playwright";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
const ws=resolve(".artifacts/liquid-glass-surfaces-"+process.pid);
await mkdir(ws,{recursive:true});
process.env.PAASTACODE_HOME=resolve(".artifacts/liquid-glass-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},
 models:["fixture","fixture-2","fixture-3"].map((id,i)=>({id,name:"Fixture "+(i+1),supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200})),features:{}};},
 async request(){throw Error("unexpected external call");}};
const runtime={url:"http://127.0.0.1:1",async start(){},async stop(){},async call(path){return path==="/session/status"?{}:[];}};
const app=await startServer({account,runtime,workspace:ws,auraCanary:false});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
const surface=page=>page.evaluate(()=>{
 const paint=selector=>getComputedStyle(document.querySelector(selector)).backgroundColor;
 const optics=selector=>{const target=document.querySelector(selector);return getComputedStyle(target.querySelector(":scope>.pc-vaso-host>[data-vaso]")??target).backdropFilter;};
 return {root:document.documentElement.dataset.prefGlass,theme:document.documentElement.dataset.theme,ink:getComputedStyle(document.body).color,
  bg:paint("body"),rail:paint("#rail"),composer:paint("#composer"),title:paint(".topbar"),mode:getComputedStyle(document.documentElement).getPropertyValue("--pa-glass-mode").trim(),
  canvas:getComputedStyle(document.body).backgroundImage,
  field:getComputedStyle(document.body,"::before").backgroundImage,
  fieldContent:getComputedStyle(document.body,"::before").content,
  drift:getComputedStyle(document.body,"::before").animationName,
  palette:["--bg","--rail","--ink","--muted","--blue","--soft"].map(k=>getComputedStyle(document.documentElement).getPropertyValue(k).trim()),
  lenses:document.querySelectorAll(".pc-vaso-host feDisplacementMap").length,
  composerBlur:optics("#composer"),
  buttonBlur:getComputedStyle(document.querySelector("#prompt-plus")).backdropFilter,
  blur:optics(".topbar")};
});
const layout=page=>page.evaluate(()=>{
 const targets={rail:"#rail",top:".topbar",composer:"#composer",pane:".workspace>main",foot:".app-footer"};
 const geometry={};
 for(const [key,selector] of Object.entries(targets)){
  const el=document.querySelector(selector);if(!el)continue;
  const r=el.getBoundingClientRect(),c=getComputedStyle(el);
  geometry[key]={x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,margin:c.marginTop,radius:c.borderTopLeftRadius};
 }
 return geometry;
});
try{
 for(const width of [1440,950,390,320]){
  const page=await browser.newPage({viewport:{width,height:820}});
  const errors=[],writes=[];
  page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));
  page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.startsWith("/api/"))writes.push(r.url());});
  await page.goto(app.launchUrl);
  await page.locator("#composer").waitFor();
  const originalLayout=await layout(page);
  const base=await surface(page);assert.equal(base.root,"plain");assert.equal(base.mode,"");
  const open=()=>page.locator("#sidebar-settings-open").evaluate(el=>el.click());
  const close=()=>page.locator("#sidebar-settings-back").click();
  const toggle=page.locator(".appearance-glass-original [role=switch]");
  await open();await toggle.click();await close();
  await page.waitForFunction(()=>document.querySelector("#composer .pc-vaso-host feImage")?.getAttribute("href")?.startsWith("blob:"));
  const glass=await surface(page);assert.equal(glass.root,"liquid");assert.equal(glass.mode,"1");
  const floatingLayout=await layout(page);
  assert.ok(floatingLayout.top.y>originalLayout.top.y,"header needs a real inset");
  assert.ok(floatingLayout.top.width<originalLayout.top.width&&floatingLayout.top.radius==="17px");
  assert.equal(floatingLayout.pane.width,originalLayout.pane.width,"do not change the main grid");
  if(width>=950){
   assert.ok(floatingLayout.rail.width<originalLayout.rail.width&&floatingLayout.rail.radius==="17px");
   assert.ok(floatingLayout.rail.bottom<originalLayout.rail.bottom);
  }else{
   await page.locator("#menu").click();
   await page.locator("#rail.open").waitFor();
   await page.waitForFunction(()=>document.querySelector("#rail").getAnimations({subtree:false}).every(a=>a.playState!=="running"));
   const opened=await layout(page);
   assert.ok(opened.rail.x>=0&&opened.rail.right<=width&&opened.rail.bottom<=820,"floating rail must remain on-screen: "+JSON.stringify(opened.rail));
   await page.locator("#rail-close").click();
   await page.locator("#rail.open").waitFor({state:"hidden"});
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  for(const key of ["rail","composer","title"])assert.notEqual(glass[key],base[key],"Glass did not paint "+key);
  assert.match(glass.composer,/rgba\(|color\(srgb .* \/ 0\./);
  assert.equal(glass.canvas,base.canvas);assert.equal(glass.field,"none");assert.equal(glass.fieldContent,"none");assert.equal(glass.drift,"none");assert.equal(glass.bg,base.bg);assert.deepEqual(glass.palette,base.palette);assert.equal(glass.ink,base.ink);assert.ok(glass.lenses>=1&&glass.lenses<=11);
  assert.match(glass.composerBlur,/vaso-g.*blur\(1.15px\)/);
  assert.equal(glass.buttonBlur,"none");
  assert.equal(base.field,"none");
  assert.equal(base.composerBlur,"none");
  // Check real pixels, not merely a computed declaration that could render as plain blur.
  if(width===1440){
   const probe=await page.locator("#composer").evaluate(el=>{
    const rect=el.getBoundingClientRect(),stripe=document.createElement("div");
    stripe.id="vaso-optics-probe";stripe.style.cssText=`position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(90deg,#090909 0 7px,#f6f6f6 7px 14px);z-index:-1`;
    const main=el.closest("main");main.style.isolation="isolate";main.prepend(stripe);
    return {x:Math.ceil(rect.left+10),y:Math.ceil(rect.top+1),width:180,height:44};
   });
   const lens=page.locator("#composer .pc-vaso-host>[data-vaso]");
   const bent=await page.screenshot({clip:probe});
   const original=await lens.evaluate(el=>{const value=el.style.backdropFilter;el.style.backdropFilter="blur(1.15px) saturate(1.2)";return value;});
   const flat=await page.screenshot({clip:probe});
   await lens.evaluate((el,value)=>el.style.backdropFilter=value,original);
   const change=await page.evaluate(async buffers=>{
    const frames=await Promise.all(buffers.map(async bytes=>{
     const bitmap=await createImageBitmap(new Blob([Uint8Array.from(bytes)],{type:"image/png"}));
     const c=document.createElement("canvas");c.width=bitmap.width;c.height=bitmap.height;
     const ctx=c.getContext("2d");ctx.drawImage(bitmap,0,0);bitmap.close();return ctx.getImageData(0,0,c.width,c.height).data;
    }));
    return frames[0].filter((v,i)=>i%4!==3&&Math.abs(v-frames[1][i])>=8).length;
   },[Array.from(bent),Array.from(flat)]);
   await page.locator("#vaso-optics-probe").evaluate(el=>{el.parentElement.style.removeProperty("isolation");el.remove();});
   assert.ok(change>65,`Vaso refraction on the actual composer must alter pixels: ${change}`);
   console.log("Vaso composer refraction changed",change,"pixel channels");
  }
  if(width===1440){
   const rail=page.locator("#rail");
   const thumbPaint=()=>rail.evaluate(el=>getComputedStyle(el,"::-webkit-scrollbar-thumb").backgroundColor);
   assert.equal(await rail.evaluate(el=>getComputedStyle(el,"::-webkit-scrollbar").width),"5px");
   assert.equal(await thumbPaint(),"rgba(0, 0, 0, 0)");
   await rail.evaluate(el=>{
    const overflow=document.createElement("div");overflow.id="rail-overflow-fixture";
    overflow.style.cssText="height:1700px;flex:none";el.append(overflow);
   });
   await rail.hover({position:{x:50,y:245}});await page.mouse.wheel(0,480);
   await page.waitForFunction(()=>document.querySelector("#rail").scrollTop>80);
   assert.notEqual(await thumbPaint(),"rgba(0, 0, 0, 0)","native rail thumb must appear during wheel scroll");
   await page.waitForFunction(()=>!document.querySelector("#rail").hasAttribute("data-rail-scrolling"));
   assert.equal(await thumbPaint(),"rgba(0, 0, 0, 0)");
   await rail.evaluate(el=>{el.querySelector("#rail-overflow-fixture").remove();el.scrollTop=0;});
   await page.route("**/api/cloud",route=>route.fulfill({json:{sessions:[]}}));
   const nativeTabs=page.locator(".rail-tabs>button"),thumb=page.locator(".pa-rail-glass-thumb .rubber-segment__thumb");
   await page.locator(".rail-tabs[data-rail-glass-thumb]").waitFor();
   assert.equal(await nativeTabs.count(),2);
   await page.waitForFunction(()=>getComputedStyle(document.querySelector(".rubber-segment__thumb")).clipPath!=="none");
   const initial=await thumb.evaluate(el=>getComputedStyle(el).clipPath);
   await page.waitForFunction(()=>document.querySelector("#rail .pc-vaso-host feImage")?.getAttribute("href"));
   await page.evaluate(()=>{
    window.railFrames=[];
    const until=performance.now()+900;
    const frame=()=>{
     window.railFrames.push(getComputedStyle(document.querySelector(".pa-rail-glass-thumb .rubber-segment__thumb")).clipPath);
     if(performance.now()<until)requestAnimationFrame(frame);
    };requestAnimationFrame(frame);
   });
   await page.locator("#cloud-tab").click();
   await page.waitForFunction(()=>new Set(window.railFrames).size>=5);
   await page.waitForFunction(()=>document.querySelector("#cloud-tab").getAttribute("aria-pressed")==="true");
   assert.notEqual(await thumb.evaluate(el=>getComputedStyle(el).clipPath),initial);
   await page.waitForFunction(()=>window.railFrames.length>10&&new Set(window.railFrames.slice(-10)).size===1);
   await page.screenshot({path:".artifacts/liquid-glass-rail-cloud.png",animations:"disabled"});
   await page.evaluate(()=>document.documentElement.dataset.prefMotion="reduce");
   const oldThumb=await thumb.elementHandle();
   await page.locator("#local-tab").press("Enter");
   await page.waitForFunction(el=>!el.isConnected,oldThumb);
   await oldThumb.dispose();
   await page.evaluate(()=>document.documentElement.dataset.prefMotion="full");
   assert.equal(await page.locator("#local-tab").getAttribute("aria-pressed"),"true");
   await page.locator("#model").click();
   const picker=page.locator("dialog.pa-model-shell[open]");
   await picker.waitFor();
   const modelRows=picker.locator(".pa-model-list .pa-model-option");
   await modelRows.first().waitFor();
   const gap=await modelRows.evaluateAll(rows=>{
    const a=rows[0].getBoundingClientRect();
    const b=rows[1].getBoundingClientRect();
    return {space:b.top-a.bottom,padding:parseFloat(getComputedStyle(rows[0]).paddingBlockStart),height:a.height};
   });
   assert.ok(gap.space>=4&&gap.padding>=7&&gap.height>=40,JSON.stringify(gap));
   await page.screenshot({path:".artifacts/liquid-glass-model-gaps.png",animations:"disabled"});
   await page.keyboard.press("Escape");await picker.waitFor({state:"hidden"});
  }
  await page.screenshot({path:".artifacts/liquid-glass-dark-"+width+".png",animations:"disabled"});
  if(width===1440){
   const menu=page.locator(".topbar .pa-header-menu");
   const trigger=menu.locator("button[aria-expanded]");
   await trigger.click();
   const panel=menu.locator(":scope > div > div:first-child");
   await page.waitForFunction(()=>document.querySelector(".topbar .pa-header-menu")?.dataset.open==="true");
   const menuPaint=await panel.evaluate(el=>{const c=getComputedStyle(el);return {material:c.getPropertyValue("--pc-glass-treated").trim(),lens:c.backdropFilter,image:c.backgroundImage}});
   assert.equal(menuPaint.material,"overlay");assert.equal(menuPaint.image,"none");await panel.locator(".pc-vaso-host>[data-vaso]").waitFor();
   assert.equal(await menu.locator("ul").evaluate(el=>getComputedStyle(el).backgroundColor),"rgba(0, 0, 0, 0)");

   await page.screenshot({path:".artifacts/liquid-glass-project-menu.png",animations:"disabled"});
   await page.keyboard.press("Escape");await page.waitForFunction(()=>document.querySelector(".topbar .pa-header-menu")?.dataset.open!=="true");
  }
  await page.keyboard.press("Control+k");
  const commands=page.locator("#commands");
  await commands.waitFor();assert.match(await commands.evaluate(el=>getComputedStyle(el).backgroundColor),/rgba\(|color\(srgb .* \/ 0\./);
  await commands.locator(".pc-vaso-host>[data-vaso]").waitFor();
  await page.screenshot({path:".artifacts/liquid-glass-modal-"+width+".png",animations:"disabled"});
  assert(await commands.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1));
  await page.keyboard.press("Escape");await commands.waitFor({state:"hidden"});
  await page.locator("#theme-toggle").evaluate(el=>el.click());
  const light=await surface(page);assert.equal(light.theme,"light");assert.notEqual(light.ink,glass.ink);
  assert.notEqual(light.bg,glass.bg);assert.equal(light.field,"none");assert.equal(light.fieldContent,"none");assert.equal(light.drift,"none");assert.equal(light.canvas,base.canvas);assert.match(light.composer,/rgba\(|color\(srgb .* \/ 0\./);
  await page.screenshot({path:".artifacts/liquid-glass-light-"+width+".png",animations:"disabled"});
  await page.emulateMedia({forcedColors:"active"});
  await page.waitForFunction(()=>!document.documentElement.hasAttribute("data-liquid-lenses"));
  const high=await surface(page);assert.equal(high.root,"liquid");assert.equal(high.blur,"none");assert.notEqual(high.bg,light.bg);
  await page.emulateMedia({forcedColors:"none",reducedMotion:"reduce"});
  await page.waitForFunction(()=>document.querySelector("#composer .pc-vaso-host feImage")?.getAttribute("href")?.startsWith("blob:"));
  assert.match((await surface(page)).composerBlur,/vaso-g/,"static optics do not add motion");
  assert.equal((await surface(page)).drift,"none");
  const cdp=await page.context().newCDPSession(page);
  await cdp.send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-transparency",value:"reduce"}]});
  if(await page.evaluate(()=>matchMedia("(prefers-reduced-transparency:reduce)").matches)){
   await page.waitForFunction(()=>!document.documentElement.hasAttribute("data-liquid-lenses"));
   assert.equal((await surface(page)).blur,"none");
  assert.equal((await surface(page)).composerBlur,"none");
   assert.doesNotMatch((await surface(page)).composer,/rgba\(|color\(srgb .* \/ 0\./);
   assert.equal((await surface(page)).field,"none");
  }
  await cdp.send("Emulation.setEmulatedMedia",{features:[]});await cdp.detach();
  await open();await toggle.click();await close();
  await page.waitForFunction(()=>!document.documentElement.hasAttribute("data-liquid-lenses"));
  assert.equal((await surface(page)).mode,"");
  const restoredPaint=await surface(page);
  assert.equal(restoredPaint.field,base.field);
  assert.equal(restoredPaint.bg,light.bg,"flat light canvas is shared by both modes");
  const restored=await layout(page);
  for(const key of ["top","rail","pane"])assert.deepEqual(restored[key],originalLayout[key],"switching off must restore "+key+" geometry exactly");
  assert.equal(restored.composer.radius,originalLayout.composer.radius);

  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  await page.close();
 }
 console.log("Liquid Glass paints rail, top bar, composer and modal, preserves flat default and light/dark, and respects system preferences at 320/390/950/1440, with exact flat-layout restoration.");
}finally{await browser.close();await app.close();}
