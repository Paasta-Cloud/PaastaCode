import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),base=await realpath(await mkdtemp(join(temp,"paasta-studio-facets-")));
const profile=join(base,"profile"),home=join(base,"state"),workspace=join(base,"fixture");
for(const dir of [profile,home,workspace])await mkdir(dir);
await writeFile(join(profile,"workspace.json"),JSON.stringify({workspace,recent:[workspace]}));
await writeFile(join(profile,"first-launch-completed"),"1");
process.env.PAASTACODE_HOME=home;delete process.env.PAASTACODE_DESKTOP_SMOKE;
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId:"fixture",name:"Fixture"},coding:{mode:"payg"},
    models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],input_toman_per_million:1,output_toman_per_million:1}],features:{}};},
  async request(){throw Error("unexpected external call");}
};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route){return route==="/session/status"?{}:[];}};
const service=await startServer({workspace,account,runtime,auraCanary:true,evolutionCanary:true});
const model=(id,name,kind,params,cost)=>({id,name,kind,params,pricing:{known:cost!==null,tomanPerUnit:cost}});
const imageParams={sizes:["1024x1024"]},videoParams={durations:[5],resolutions:["720p"]};
const catalog=[
  model("recraft/recraft-v4.1:image","Recraft Style","image",imageParams,10),
  model("mid-image","Medium Image","image",imageParams,20),
  model("high-image","High Image","image",imageParams,30),
  model("unrated-image","Unpriced Image","image",imageParams,null),
  model("incompatible-image","Large Image","image",{sizes:["4096x4096"]},1),
  model("google/veo-3.1:video","Veo Style","video",videoParams,3),
  model("mid-video","Medium Video","video",videoParams,6),
  model("high-video","High Video","video",videoParams,12),
  model("unrated-video","Unpriced Video","video",videoParams,null),
  model("incompatible-video","Long Video","video",{durations:[10],resolutions:["720p"]},1),
];
let desktop;
try{
  desktop=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),
    args:[".","--user-data-dir="+profile,"--workspace="+workspace],
    env:{...process.env,PAASTACODE_AURA:"on",PAASTACODE_AURA_EVOLUTION:"on",PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
  let page;for(let i=0;i<120&&!page;i++){page=desktop.windows().find(candidate=>candidate.url().startsWith(service.url));if(!page)await new Promise(r=>setTimeout(r,100));}
  assert(page,"actual workbench renderer");page.setDefaultTimeout(7500);
  await page.route("**/api/media-studio/**",async route=>{
    const op=new URL(route.request().url()).pathname.split("/").at(-1);
    if(op==="key")return route.fulfill({json:{configured:true,source:"account"}});
    if(op==="catalog")return route.fulfill({json:{authenticated:true,models:catalog}});
    if(op==="projects")return route.fulfill({json:{revision:1,projects:[]}});
    if(op==="jobs"&&route.request().method()==="POST")throw Error("test cannot generate media");
    return route.fulfill({json:{jobs:[]}});
  });
  const studio=page.locator("#media-studio-page"),picker=page.locator("dialog.media-model-menu");
  const names=()=>picker.locator("[data-media-choice] .media-picker-identity bdi").allTextContents();
  const quick=(key)=>picker.locator('[data-media-use="'+key+'"]');
  const select=studio.locator("select[data-model-picker]");
  await page.locator("#media-studio-open").evaluate(el=>el.click());
  await studio.waitFor();await page.waitForFunction(()=>document.querySelector("select[data-model-picker]")?.options.length===5);
  for(const [kind,width,styleName] of [["image",1200,"Recraft Style"],["video",390,"Veo Style"]]){
    if(kind==="video")await studio.locator(".media-studio-types").getByRole("button",{pressed:false}).click();
    await desktop.evaluate(({BrowserWindow},width)=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,430);win.setContentSize(width,760);},width);
    await page.waitForFunction(w=>Math.abs(innerWidth-w)<3,width);
    await select.click();await picker.waitFor();
    assert.equal(await picker.locator("[data-media-use]").count(),8);
    await quick("low").click();
    assert.deepEqual(await names(),[styleName,kind==="image"?"Medium Image":"Medium Video",kind==="image"?"High Image":"High Video"]);
    await quick("high").click();assert.equal((await names())[0],kind==="image"?"High Image":"High Video");
    await quick("value").click();assert.deepEqual(await names(),[styleName]);
    for(const style of ["content","anime","3d"]){await quick(style).click();assert.deepEqual(await names(),[styleName]);}
    assert.match(await picker.locator(".media-picker-basis").textContent(),/نه فایل سه‌بعدی/);
    await quick("real").click();assert.deepEqual(await names(),kind==="video"?[styleName]:[]);
    await quick("all").click();assert.equal((await names()).length,5);
    await picker.getByRole("searchbox").fill(styleName);assert.deepEqual(await names(),[styleName]);
    const dimensions=await picker.evaluate(node=>{const r=node.getBoundingClientRect();return {width:r.width,actual:node.scrollWidth,inner:innerWidth};});
    assert(dimensions.width<=dimensions.inner&&dimensions.actual<=dimensions.width+2,JSON.stringify(dimensions));
    await picker.getByRole("searchbox").press("Escape");await picker.waitFor({state:"detached"});
  }
  console.log("PASS actual Electron studio model picker: both media modes, numeric cost rank, unknown/incompatible exclusions, editorial tags, search, 390/1200px");
}finally{
  await desktop?.close().catch(()=>{});await service.close();
  assert.equal(dirname(base),temp);assert.match(basename(base),/^paasta-studio-facets-/);
  await rm(base,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}

