import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,readFile,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import assert from "node:assert/strict";
const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-restart-local-")));
const profile=join(root,"isolated-profile"), home=join(root,"isolated-state"), a=join(root,"Project A"), b=join(root,"Project B");
const savedPath=join(profile,"workspace.json");
for(const dir of [profile,home,a,b])await mkdir(dir);
const env={...process.env,PAASTACODE_HOME:home};delete env.PAASTACODE_DESKTOP_SMOKE;
let app,window;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(condition,context){
 for(let trial=0;trial<100;trial++){if(await condition().catch(()=>false))return;await sleep(100);}
 throw Error("Timed out: "+context);
}
const saved=async()=>JSON.parse(await readFile(savedPath,"utf8"));
async function launch(args,expected){
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".","--user-data-dir="+profile,...args],env});
 await wait(async()=>Boolean(window=app.windows().find(w=>w.url().startsWith("http://127.0.0.1:"))),"native window");
 const expectedName=expected===a?"Project A":"Project B";
 const title=()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(w=>w.getTitle()).join(" | "));
 assert.equal(await app.evaluate(({app})=>app.getPath("userData")),profile);
 await wait(async()=>(await title()).includes(expectedName)&&(await saved()).workspace===expected,"native project title and saved profile");
 const data=await window.evaluate(()=>window.paastacodeDesktop.projects());
 assert.equal(data.find(project=>project.current)?.folder,expected);

}
async function close(){
 if(window)await window.evaluate(async()=>{const cap=sessionStorage.getItem("paastacode-cap");if(cap)await fetch("/api/shutdown",{method:"POST",headers:{Authorization:"Bearer "+cap}}).catch(()=>{});}).catch(()=>{});
 if(app)await Promise.race([app.close(),sleep(4000)]);
 window=app=null;
}
try{
 await launch(["--workspace="+a],a);
 await close();
 await launch([],a);
 await close();
 await launch(["--workspace="+b],b);
 await close();
 const old=await saved();
 await writeFile(savedPath,JSON.stringify({...old,workspace:join(root,"unavailable"),recent:[join(root,"gone"),a]}));
 await launch([],a);
 await close();
 console.log("Actual Electron: explicit local project, automatic reopen, explicit override, missing-project fallback, isolated preferences.");
}finally{await close();await rm(root,{recursive:true,force:true}).catch(()=>{});}

