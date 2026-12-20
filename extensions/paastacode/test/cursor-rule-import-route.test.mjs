import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,realpath} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
test("Cursor preview route cannot apply only scoped rules",async()=>{
 const work=await realpath(await mkdtemp(join(tmpdir(),"paasta-cursor-route-")));
 process.env.PAASTACODE_HOME=join(work,"fixture-state");
 const {startServer}=await import("../src/server.mjs");
 const dir=join(work,".cursor/rules");await mkdir(dir,{recursive:true});
 await writeFile(join(dir,"conditional.mdc"),"---\nurl: unknown\n---\nfixture text must not appear");
 let writes=0;
 const account={origin:"https://fixture.invalid",credentials:{token:"fixture",aiKey:"fixture"},async context(){return{account:{id:"synthetic",tenantId:"test"},models:[{id:"fixture",supported_parameters:["tools"],input_toman_per_million:10,output_toman_per_million:30}]}}};
 const runtime={url:null,async start(){this.url="http://127.0.0.1:1"},async stop(){},async call(path,opts){if(path==="/session"&&opts?.method==="POST")writes++;return path.includes("/status")?{}:[]}};
 const app=await startServer({workspace:work,account,runtime});
 const post=(path,input)=>fetch(app.url+path,{method:"POST",headers:{authorization:"Bearer "+app.capability,"content-type":"application/json"},body:JSON.stringify(input)});
 try{
   const response=await post("/api/import/preview",{source:"cursor"});assert.equal(response.status,200,await response.clone().text());
   const preview=await response.json();assert.equal(preview.token,null);assert.deepEqual(preview.messages,[]);
   assert.equal(preview.skippedRules[0].scope,"unsupported");assert(!JSON.stringify(preview).includes("fixture text must not appear"));
   const apply=await post("/api/import",{token:null});assert.equal(apply.ok,false);assert.equal(writes,0);
 }finally{await app.close();}
});
