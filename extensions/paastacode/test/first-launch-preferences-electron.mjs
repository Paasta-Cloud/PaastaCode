import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,readFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),base=await realpath(await mkdtemp(join(temp,"paasta-setup-prefs-")));
const profile=join(base,"profile"),home=join(base,"state"),one=join(base,"workspace-one"),two=join(base,"workspace-two");
for(const dir of [profile,home,one,two])await mkdir(dir);
const env={...process.env,PAASTACODE_HOME:home};delete env.PAASTACODE_DESKTOP_SMOKE;
let app,workbench;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function start(workspace){
  app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".","--user-data-dir="+profile,"--workspace="+workspace],env});
  workbench=null;
  for(let i=0;i<120&&!workbench;i++){workbench=app.windows().find(w=>w.url().startsWith("http://127.0.0.1:"));if(!workbench)await sleep(100);}
  assert(workbench);workbench.setDefaultTimeout(7500);
}
async function stop(){
  if(!app)return;
  await workbench?.evaluate(async()=>{
    const cap=sessionStorage.getItem("paastacode-cap");
    if(cap)await fetch("/api/shutdown",{method:"POST",headers:{Authorization:"Bearer "+cap}}).catch(()=>{});
  }).catch(()=>{});
  await Promise.race([app.close(),sleep(5000)]);app=null;
}
try{
  await start(one);
  const oldOrigin=new URL(workbench.url()).origin;
  const setup=workbench.locator("#first-launch"),root=workbench.locator("html");
  await workbench.locator("#first-launch-next").waitFor();
  for(const [width,height,stacked] of [[1440,820,false],[390,680,true],[320,460,true]]){
    await app.evaluate(({BrowserWindow},{width,height})=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,430);win.setContentSize(width,height);},{width,height});
    await workbench.waitForFunction(w=>Math.abs(innerWidth-w)<=2,width);
    const geometry=await setup.evaluate(el=>{
      const pref=el.querySelector("#first-launch-preferences");
      const groups=[...pref.querySelectorAll("fieldset")].map(group=>({box:group.getBoundingClientRect().toJSON(),
        choices:[...group.querySelectorAll("label span")].map(label=>{
          const range=document.createRange();range.selectNodeContents(label);
          return {...label.getBoundingClientRect().toJSON(),verticalTextInset:Math.abs(
            (range.getBoundingClientRect().top+range.getBoundingClientRect().height/2)-
            (label.getBoundingClientRect().top+label.getBoundingClientRect().height/2))};
        })}));
      return {groups,client:el.clientWidth,scroll:el.scrollWidth,height:el.clientHeight,
        content:el.scrollHeight,overflowY:getComputedStyle(el).overflowY};
    });
    const [language,theme]=geometry.groups;
    assert.equal(theme.box.top>language.box.top+1,stacked,JSON.stringify({width,...geometry}));
    assert(geometry.scroll<=geometry.client+1,JSON.stringify({width,...geometry}));
    for(const group of geometry.groups){
      assert(Math.abs(group.choices[0].width-group.choices[1].width)<1,JSON.stringify(group));
      assert(Math.abs(group.choices[0].top-group.choices[1].top)<1,JSON.stringify(group));
      assert(group.choices.every(choice=>choice.height>=39.9&&choice.height<=45&&choice.verticalTextInset<=2),JSON.stringify(group));
      if(stacked)assert(group.choices.every(choice=>choice.height>=43.9),JSON.stringify(group));
    }
    if(width===320&&geometry.content>geometry.height)assert.equal(geometry.overflowY,"auto");
  }
  const firstRunIcons=await setup.evaluate(async el=>{
    const groups=Array.from(el.querySelectorAll(".first-launch-choices label>span"));
    const styles=groups.map(node=>getComputedStyle(node,"::before"));
    const files=styles.map(css=>[css.backgroundImage,css.maskImage].find(value=>value.startsWith("url(")).slice(5,-2));
    return Promise.all(files.map(async url=>{const img=new Image();img.src=url;await img.decode();return [new URL(url).pathname,img.naturalWidth>0]}));
  });
  assert.deepEqual(firstRunIcons,[["/preference-icons/ir.svg",true],["/preference-icons/gb.svg",true],["/preference-icons/sun.svg",true],["/preference-icons/moon.svg",true]]);
  await setup.getByText('English',{exact:true}).click();
  assert.equal(await root.getAttribute("lang"),"en");
  assert.equal(await root.getAttribute("dir"),"ltr");
  await setup.getByText("Light",{exact:true}).click();
  assert.equal(await root.getAttribute("data-theme"),"light");
  assert(await setup.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.equal(await setup.getByRole("heading",{level:1}).textContent(),"Welcome to PaastaCode");
  await workbench.locator("#first-launch-next").click();
  assert.equal(await setup.getByRole("heading",{level:1}).textContent(),"Sign in to use agents");
  await workbench.locator("#first-launch-local").click();
  await setup.waitFor({state:"hidden"});
  assert.equal(await root.getAttribute("data-theme"),"light");
  assert.deepEqual(JSON.parse(await readFile(join(profile,"first-launch-preferences.json"),"utf8")),{locale:"en",theme:"light"});
  assert.equal(await readFile(join(profile,"first-launch-completed"),"utf8"),"1");
  await stop();
  await start(two);
  assert.notEqual(new URL(workbench.url()).origin,oldOrigin);
  await workbench.waitForFunction(()=>!document.body.dataset.firstLaunch&&document.documentElement.lang==="en"&&document.documentElement.dataset.theme==="light");
  assert.equal(await workbench.locator("html").getAttribute("dir"),"ltr");
  assert(await workbench.locator("#first-launch").isHidden());
  assert.equal(await workbench.locator("#workspace-editor").textContent(),"Open editor");
  assert.equal(await workbench.locator("#session-search").getAttribute("placeholder"),"Search conversations…");
  assert.equal(await workbench.locator("#workspace-name").textContent(),"workspace-two");

  await workbench.locator("#desktop-bar #sidebar-settings-open").click();
  const settings=workbench.locator("#sidebar-settings");
  await settings.waitFor();
  const faFlag=await settings.locator("[data-preference-flag=fa]").evaluate(node=>getComputedStyle(node,"::before").backgroundImage);
  const enFlag=await settings.locator("[data-preference-flag=en]").evaluate(node=>getComputedStyle(node,"::before").backgroundImage);
  assert.match(faFlag,/preference-icons\/ir\.svg/);assert.match(enFlag,/preference-icons\/gb\.svg/);
  const theme=settings.locator(".appearance-theme-original");
  await theme.waitFor();
  const masks=await theme.locator('[data-slot="theme-selector-label"]').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node,"::before").maskImage));
  assert.match(masks[2],/preference-icons\/sun\.svg/);assert.match(masks[3],/preference-icons\/moon\.svg/);
  await settings.locator("#sidebar-settings-back").click();
  console.log("PASS actual Electron first launch: keyboard-ready choices, English preview, light theme, native preference file and restore across different workspaces and origins");
}finally{
  await stop();assert.equal(dirname(base),temp);assert.match(basename(base),/^paasta-setup-prefs-/);
  await rm(base,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}

