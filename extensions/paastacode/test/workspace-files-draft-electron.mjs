import {execFileSync} from "node:child_process";
import {_electron as electron} from "playwright";
import {mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import assert from "node:assert/strict";
const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-native-draft-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"Model UI Fixture");
for(const dir of [profile,home,workspace])await mkdir(dir);

await mkdir(join(workspace,"fixtureFolder"));
await writeFile(join(workspace,"alpha.txt"),"alpha native file");
await writeFile(join(workspace,"beta.txt"),"beta native file");
await writeFile(join(workspace,"code.ts"),'// fixture note\nconst greeting: string = "hello";\nconst count = 42;');
await writeFile(join(workspace,".gitignore"),"# Ignore note\n*.session\n!important.session\n.venv/");
await writeFile(join(workspace,"config.json"),'{"number":42,"ready":true}');
await writeFile(join(workspace,"pixel.png"),Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==","base64"));
await writeFile(join(workspace,"movie.webm"),Buffer.from("GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIvEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggE0TbuMU6uEHFO7a1OsggIZ7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjMuMTYuMTAwV0GNTGF2ZjYzLjE2LjEwMESJiEBeAAAAAAAAFlSua9euAQAAAAAAAE7XgQFzxYjoeSq+i+hYM5yBACK1nIN1bmSIgQCGhVZfVlA5g4EBI+ODhAJiWgDgkLCBELqBEJqBAlWwhFW5gQFV7oEA7AEAAAAAAAACAAASVMNnQIBzc6BjwIBnyJpFo4dFTkNPREVSRIeNTGF2ZjYzLjE2LjEwMHNz2mPAi2PFiOh5Kr6L6FgzZ8ilRaOHRU5DT0RFUkSHmExhdmM2My4yNC4xMDAgbGlidnB4LXZwOWfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDAuMTIwMDAwMDAwAB9DtnXa54EAo6uBAACAgkmDQgAA8AD2ADgkHBhKAAAwYAAAEL///BCx/////yKs///+f8AAo5OBACgAhgBAkpwAUAAAAyAAAEJAo5OBAFAAhgBAkpwATuAAAyAAAEJAHFO7a5G7j7OBALeK94EB8YIBuvCBAw==","base64"));
await writeFile(join(workspace,"mislabelled.png"),"This is not a PNG image.");
await writeFile(join(workspace,"unsupported.bin"),Buffer.from([255,0,9,3]));

await writeFile(join(workspace,"fixtureFolder","nested.txt"),"nested native file");
await writeFile(join(profile,"workspace.json"),JSON.stringify({workspace,recent:[workspace]}));
await writeFile(join(profile,"first-launch-completed"),"1");
process.env.PAASTACODE_HOME=home;delete process.env.PAASTACODE_DESKTOP_SMOKE;
const {startServer}=await import("../src/server.mjs");
const models=["Atlas","Saffron","Darya","Bahar"].map((name,i)=>({id:"visual-"+i,name,input_modalities:["text","image"],provider:"Paasta",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:125*(i+1),output_toman_per_million:525*(i+1)}));
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models,features:{}};},async request(){throw Error("unexpected external call");}};
const sessions=[{id:"ses_modelui",title:"گفتگوی آزمایشی",directory:workspace}];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(route,options){
 if(route==="/session")return options?.method==="POST"?sessions[0]:sessions;
 if(route==="/session/status")return {};
 if(route.endsWith("/message"))return [];
 return route==="/session/ses_modelui"?sessions[0]:[];
}};
const git=(...args)=>execFileSync("git",args,{cwd:workspace,windowsHide:true,stdio:"ignore"});
git("init","--initial-branch=main");
await writeFile(join(workspace,".env"),"FIXTURE_NOT_A_REAL_SECRET");
await writeFile(join(workspace,"fixture.png"),Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNwW7LqPwAFXAKUVa4LRgAAAABJRU5ErkJggg==","base64"));
await writeFile(join(workspace,"untracked.txt"),"++starts with plus\n--starts with minus\n");
const service=await startServer({workspace,account,runtime,auraCanary:true,evolutionCanary:true});

let app;
try{
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".","--user-data-dir="+profile,"--workspace="+workspace],env:{...process.env,PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 let page;for(let i=0;i<120&&!page;i++){page=app.windows().find(candidate=>candidate.url().startsWith(service.url));if(!page)await new Promise(r=>setTimeout(r,100));}
 assert(page,"actual renderer");page.setDefaultTimeout(7500);
 const run=code=>app.evaluate(({BrowserWindow},code)=>{
   const panel=BrowserWindow.getAllWindows()[0].contentView.children.find(v=>v.webContents?.getURL()?.endsWith("/desk.html"));
   return panel?panel.webContents.executeJavaScript(code):null;
 },code);
 async function wait(code,label=code){
   for(let tries=0;tries<70;tries++){if(await run(code).catch(()=>false))return;await new Promise(r=>setTimeout(r,100));}
   throw Error("Native draft check: "+label+" "+await run(`JSON.stringify({note:document.getElementById("notice")?.textContent,diff:document.getElementById("diff")?.textContent,files:Array.from(document.querySelectorAll("#tree button")).map(x=>x.title)})`).catch(()=>null));
 }
 const findFile=(name)=>'Array.from(document.querySelectorAll("#tree button")).find(b=>b.title==='+JSON.stringify(name)+')';
 await page.locator("#desktop-workspace-open").click();
 await page.locator("#desk-files").click();
 await wait("!!"+findFile("alpha.txt"));
 await run(findFile("alpha.txt")+".click()");
 await wait("document.querySelector('.cm-content')?.textContent==='alpha native file'");
 await run("document.getElementById('ask').click()");
 await page.waitForFunction(()=>document.querySelector("#attachments")?.textContent.includes("alpha.txt"));
 assert.equal(await page.locator("#prompt").inputValue(),"");
 assert.equal(await page.locator("#messages").getByText("alpha native file").count(),0);
 await run(findFile(".env")+".click()");
 await wait("document.querySelector('#filename').title==='.env'");
 await run("document.getElementById('ask').click()");
 await wait("document.getElementById('notice').textContent.includes('محرمانه')");
 assert.equal(await page.locator("#attachments").getByText(".env",{exact:true}).count(),0);
 await run("document.getElementById('compare').click()");
 await wait("!!document.querySelector('#diff .change-empty')");
 assert.equal(await run("document.querySelector('#diff').textContent.includes('FIXTURE_NOT_A_REAL_SECRET')"),false);
 assert.equal(await run("document.querySelector('#diff .change-count')"),null);
 await run("document.getElementById('git').click()");
 await wait("document.querySelector('#git.active')&&!!"+findFile("untracked.txt"));
 await run(findFile("untracked.txt")+".click()");
 await wait("document.querySelectorAll('#diff .diff-added').length===2");
 assert.match(await run("document.querySelector('#diff .change-count').textContent"),/\+2/);
 assert.equal(await run("document.querySelector('#diff .diff-added .diff-number:nth-child(2)').textContent"),"1");
 await run("document.querySelector('#diff .diff-added button').click()");
 await page.waitForFunction(()=>document.querySelector("#attachments")?.textContent.includes("untracked-selection.txt"));
 await run("document.getElementById('git').click()");
 await wait("!document.querySelector('#git.active')&&!!"+findFile("fixture.png"));
 await run(findFile("fixture.png")+".click()");
 await wait("document.getElementById('media-preview')?.open");
 await run("document.getElementById('preview-attach').click()");
 await page.waitForFunction(()=>document.querySelector("#attachments")?.textContent.includes("fixture.png"));
 assert.equal(await page.locator("#prompt").inputValue(),"");
 assert.equal(await page.locator("#attachments .pc-attachment-remove").count(),3);
 await page.locator("#attachments .pc-attachment-remove").first().click();
 await page.waitForFunction(()=>!document.querySelector("#attachments")?.textContent.includes("alpha.txt"));
 console.log('PASS actual Electron native Files to draft, image preview to draft, disabled secret diff and upload, correct Git hunk line counts, remove attachment; no prompt submitted.');
}finally{
 await app?.close().catch(()=>{});await service.close();
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-native-draft-/);
 await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
}
