import assert from "node:assert/strict";
import {resolve,join} from "node:path";
import {mkdir,writeFile} from "node:fs/promises";
import {_electron as electron} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/farsify-tool-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/farsify-tool-workspace-"+process.pid);
await mkdir(workspace,{recursive:true});
const id="ses_tools",session={id,title:"Tool cards fixture",directory:workspace};
const longValue="fixture-line-value";
const lines=Array.from({length:190},(_,i)=>"const sample"+i+" = '"+longValue.repeat(6)+"';");
const source=lines.join("\n");
const tool=(id,name,state)=>({id,type:"tool",tool:name,state});
const cards={info:{id:"msg_tool_types",role:"assistant"},parts:[
 tool("f-c","read",{status:"completed",output:"fixture",metadata:{display:{type:"file",path:"src/fixture.ts",text:source,lineStart:1,lineEnd:190,totalLines:190}}}),
 tool("search","websearch",{status:"completed",input:{query:"جستجوی نمونه"},output:"نتیجهٔ تست <img src=x onerror=alert(1)>"}),
 tool("cmd","bash",{status:"error",input:{command:"npm run fixture"},error:"fixture error"}),
 tool("browser","browser_browser_snapshot",{status:"completed",output:"snapshot fixture"}),
 tool("question","question",{status:"completed",output:"question fixture"}),
 tool("skill","skill",{status:"completed",output:"skill fixture"}),
 tool("other","random_fixture",{status:"pending",input:{description:"عملیات نمونه"}}),
 {id:"note",type:"reasoning",text:"یادداشت بررسی نمونه"}
]};
const group={info:{id:"msg_tool_group",role:"assistant"},parts:[
 tool("gp-a","read",{status:"completed",output:"گام ۱"}),
 tool("gp-b","glob",{status:"completed",output:"گام ۲"}),
 tool("gp-c","write",{status:"completed",output:"گام ۳"})
]};
const directoryEntries=["src/","index.ts","سلام.md","long-"+"x".repeat(220)+".txt",...Array.from({length:177},(_,i)=>"fixture-"+i+".json")];
const directory={info:{id:"msg_fixture_directory",role:"assistant"},parts:[tool("dir","read",{status:"completed",output:"fixture snapshot",input:{filePath:"C:/workspace/demo"},metadata:{display:{type:"directory",path:"C:/workspace/demo",entries:directoryEntries,totalEntries:350,truncated:true}}})]};
const message={info:{id:"msg_fixture_user",role:"user"},parts:[{id:"prt_user",type:"text",text:"Fixture message"}]};
const code={info:{id:"msg_fixture_code",role:"assistant"},parts:[{id:"prt_example",type:"text",text:"Here is the example:\n\n```js\nconst answer = 42;\n```"}]};
const messages=[message,cards,group,directory,code];
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
 async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},
 models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
 input_toman_per_million:100,output_toman_per_million:200}],features:{}};},async request(){throw Error("unexpected external call");}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
 if(path==="/session")return opts.method==="POST"?session:[session];
 if(path==="/session/"+id)return session;
 if(path==="/session/"+id+"/message")return messages;
 if(path==="/session/status")return {};
 return [];
}};
const app=await startServer({account,runtime,workspace,auraCanary:true,evolutionCanary:true});

cards.parts.push(tool("created","write",{status:"completed",input:{filePath:"src/created.ts"},output:"Created fixture"}),tool("edited","edit",{status:"completed",input:{filePath:"src/fixture.ts"},metadata:{diff:"@@ -1 +1 @@\n-old\n+new\n"}}),tool("color","bash",{status:"completed",input:{command:"npm test -- --fixture"},output:"\x1b[32mPASS\x1b[0m\n\x1b[31mWARN\x1b[0m\n<em>literal</em>"}));
const profile=resolve(".artifacts/chat-operation-profile-"+process.pid);
await mkdir(profile,{recursive:true});await writeFile(join(profile,"first-launch-completed"),"1");
let native;
try{
 native=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),args:[".","--user-data-dir="+profile,"--workspace="+workspace],env:{...process.env,PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 let page;for(let i=0;i<120&&!page;i++){page=native.windows().find(win=>win.url().startsWith(app.url));if(!page)await new Promise(r=>setTimeout(r,100));}
 assert(page,"actual Windows Electron renderer");page.setDefaultTimeout(7500);
 await page.locator("#sessions button").first().evaluate(button=>button.click());
 const edit=page.locator('[data-message=msg_tool_types] [data-file-operation=edit]');
 const create=page.locator('[data-message=msg_tool_types] [data-file-operation=create]');
 const read=page.locator('[data-message=msg_tool_types] [data-file-operation=read]');
 const terminal=page.locator('[data-message=msg_tool_types] .pc-farsify-tool').filter({hasText:"npm test -- --fixture"});
 assert.equal(await create.locator(".tool-target").textContent(),"src/created.ts");
 assert.equal(await read.locator(".tool-target").textContent(),"src/fixture.ts");
 await edit.locator("summary").click();await terminal.locator("summary").click();
 assert.equal(await edit.locator(".diff-added").count(),1);
 assert.equal(await edit.locator(".diff-removed").count(),1);
 assert.equal(await terminal.locator(".pc-terminal-command code").textContent(),"npm test -- --fixture");
 assert.equal(await terminal.locator(".pc-ansi-3").textContent(),"PASS");
 assert.equal(await terminal.locator(".pc-ansi-2").textContent(),"WARN");
 assert.equal(await terminal.locator(".pc-terminal-output em").count(),0);
 assert.match(await terminal.locator(".pc-terminal-output").textContent(),/<em>literal<\/em>/);
 await native.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setMinimumSize(300,430);win.setContentSize(390,760);});
 await page.waitForFunction(()=>innerWidth<=450);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const png=await Promise.race([native.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString("base64")),new Promise(resolve=>setTimeout(()=>resolve(null),3000))]);
 if(png)await writeFile(resolve(".artifacts/chat-operation-cards-390.png"),Buffer.from(png,"base64"));
 console.log("PASS actual Windows Electron read/create/edit/diff and ANSI terminal at narrow width; no command executed.");
}finally{await native?.close().catch(()=>{});await app.close();}
