import {chromium} from "playwright";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
const ws=resolve(".artifacts/chat-wallpaper-workspace-"+process.pid);
await mkdir(ws,{recursive:true});
process.env.PAASTACODE_HOME=resolve(".artifacts/chat-wallpaper-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},
 models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096}],features:{}};},
 async request(){throw Error("unexpected external call");}};
const runtime={url:"http://127.0.0.1:1",async start(){},async stop(){},async call(path){return path==="/session/status"?{}:[];}};
const app=await startServer({account,runtime,workspace:ws,auraCanary:false});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 const page=await browser.newPage({viewport:{width:1440,height:840}});
 page.setDefaultTimeout(7500);
 const errors=[],writes=[],loadedFull=[];
 page.on("pageerror",error=>errors.push(String(error)));
 page.on("request",r=>{
  const path=new URL(r.url()).pathname;
  if(r.method()==="POST"&&path.startsWith("/api/"))writes.push(path);
  if(/^\/chat-wallpapers\/[^.]+\.webp$/.test(path)&&!path.includes("-thumb"))loadedFull.push(path);
 });
 const photo=page.locator(".pc-chat-wallpaper>img"),veil=page.locator(".pc-chat-wallpaper-veil");
 const root=page.locator("html"),open=()=>page.locator("#sidebar-settings-open").evaluate(el=>el.click());
 const close=()=>page.locator("#sidebar-settings-back").click();
 const option=name=>page.locator(`[data-wallpaper="${name}"]`);
 const visible=async()=>await photo.isVisible();
 await page.goto(app.launchUrl);await page.locator("#composer").waitFor();
 assert.equal(await visible(),false);assert.equal(loadedFull.length,0);
 await open();
 await page.locator(".appearance-glass-original [role=switch]").click();
 await option("terminal-ridge").click();
 const blur=page.locator("#chat-wallpaper-blur");
 await blur.evaluate(el=>{el.value="9";el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));});
 const frost=page.locator(".pc-wallpaper-frost input");await frost.check();
 assert.equal(await visible(),false,"wallpaper does not appear on settings");
 await close();await photo.waitFor();
 await page.waitForFunction(()=>document.querySelector(".pc-chat-wallpaper img").naturalWidth===3840);
 assert.equal(await photo.evaluate(el=>el.naturalHeight),2160);
 assert.equal(await photo.evaluate(el=>getComputedStyle(el).filter),"blur(9px)");
 assert.equal(await veil.evaluate(el=>getComputedStyle(el).backdropFilter),"blur(4px)");
 assert.deepEqual([...new Set(loadedFull)],["/chat-wallpapers/terminal-ridge.webp"]);
 const railGeometry=await page.evaluate(()=>{
  const layer=document.querySelector(".pc-chat-wallpaper"),rail=document.querySelector("#rail");
  const a=layer.getBoundingClientRect(),b=rail.getBoundingClientRect(),c=getComputedStyle(rail);
  return {underRail:layer.parentElement.classList.contains("workspace")&&a.left<b.left&&a.right>b.right&&a.top<b.top&&a.bottom>b.bottom,radius:c.borderTopRightRadius,lens:getComputedStyle(rail.querySelector(":scope>.pc-vaso-host>[data-vaso]")??rail).backdropFilter};
 });
 assert.ok(railGeometry.underRail&&railGeometry.radius==="17px",JSON.stringify(railGeometry));
 assert.match(railGeometry.lens,/vaso-g/);
 const railProbe={x:1250,y:500,width:105,height:90};
 const colored=await page.screenshot({clip:railProbe});
 await page.locator(".pc-chat-wallpaper").evaluate(el=>el.style.visibility="hidden");
 const flat=await page.screenshot({clip:railProbe});
 await page.locator(".pc-chat-wallpaper").evaluate(el=>el.style.visibility="");
 const changed=await page.evaluate(async buffers=>{
   const images=[];
   for(const buffer of buffers){
    const bitmap=await createImageBitmap(new Blob([new Uint8Array(buffer)],{type:"image/png"}));
    const canvas=document.createElement("canvas");canvas.width=bitmap.width;canvas.height=bitmap.height;
    const context=canvas.getContext("2d");context.drawImage(bitmap,0,0);bitmap.close();
    images.push(context.getImageData(0,0,canvas.width,canvas.height).data);
   }
   return images[0].some((value,index)=>value!==images[1][index]);
 },[Array.from(colored),Array.from(flat)]);
 assert(changed,"desktop rail pixels must actually show the selected image through glass");
 await page.screenshot({path:".artifacts/chat-wallpaper-desktop.png"});
 await page.reload();await photo.waitFor();assert.equal(await root.getAttribute("data-chat-wallpaper"),"terminal-ridge");
 await page.setViewportSize({width:320,height:710});
 await open();await option("circuit-blueprint").click();await close();
 await page.waitForFunction(()=>document.querySelector(".pc-chat-wallpaper img").naturalWidth===3840);
 assert.equal(await root.getAttribute("data-chat-wallpaper"),"circuit-blueprint");
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.screenshot({path:".artifacts/chat-wallpaper-narrow.png"});
 await open();
 await page.locator("#chat-wallpaper-blur").evaluate(el=>{el.value="0";el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));});
 await page.locator(".pc-wallpaper-frost input").uncheck();
 await page.screenshot({path:".artifacts/chat-wallpaper-prefs-320.png"});
 await close();
 await page.screenshot({path:".artifacts/chat-wallpaper-sharp-320.png"});
 await page.locator("#menu").click();await page.locator("#rail.open").waitFor();
 await page.waitForFunction(()=>document.querySelector("#rail").getAnimations({subtree:false}).every(a=>a.playState!=="running"));
 assert(await page.locator("#rail").evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;}));
 await page.screenshot({path:".artifacts/chat-wallpaper-floating-rail-320.png"});
 await page.locator("#rail-close").click();

 await page.emulateMedia({forcedColors:"active"});await photo.waitFor({state:"hidden"});
 await page.waitForFunction(()=>!document.documentElement.dataset.chatWallpaper);
 await page.emulateMedia({forcedColors:"none"});await photo.waitFor();
 await open();await page.locator('.pc-wallpaper-settings input[type="file"]').setInputFiles(resolve("web/chat-wallpapers/branch-orbit-thumb.webp"));
 await page.waitForFunction(()=>document.documentElement.dataset.chatWallpaper==="custom");
 await close();await photo.waitFor();
 await page.waitForFunction(()=>document.querySelector(".pc-chat-wallpaper img").naturalWidth===480);
 assert.match(await photo.getAttribute("src"),/^blob:/);
 await page.reload();await photo.waitFor();assert.equal(await root.getAttribute("data-chat-wallpaper"),"custom");
 await open();await page.locator(".pc-wallpaper-files button").last().click();await page.waitForFunction(()=>!document.documentElement.dataset.chatWallpaper);
 assert.equal(await option("none").getAttribute("aria-pressed"),"true");
 await option("branch-orbit").click();await close();await photo.waitFor();
 await page.waitForFunction(()=>document.querySelector(".pc-chat-wallpaper img").naturalWidth===3840);
 await open();await option("none").click();await close();
 assert.equal(await visible(),false);
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 console.log("PASS chat wallpaper: 3 locally served 4K designs, disabled by default, blur/frost, reload, custom image, removal, accessibility, narrow layout, no API writes");
}finally{await browser.close();await app.close();}
