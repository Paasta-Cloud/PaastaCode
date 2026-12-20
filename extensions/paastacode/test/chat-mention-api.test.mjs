import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";

test("composer discovery is local and selections bind to the exact registered tool namespace", {timeout:30000}, async()=>{
  const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-composer-api-")));
  const workspace=join(base,"repo");await mkdir(workspace);process.env.PAASTACODE_HOME=join(base,"state");
  const {startServer}=await import("../src/server.mjs");let app,starts=0,config=null,prompt=null;
  const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
    async context(){return {account:{id:"local",tenantId:"tenant-fixture"},coding:{mode:"payg"},
      models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
        input_toman_per_million:100,output_toman_per_million:200}],features:{}};},
    async request(){throw Error("unexpected external request");}};
  const session={id:"ses_fixture",title:"Fixture",directory:workspace};
  const runtime={url:null,async start(settings){starts++;config=settings;this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
    if(path==="/session")return [session];
    if(path==="/session/status")return {};
    if(path==="/session/"+session.id)return session;
    if(path==="/session/"+session.id+"/prompt_async"){prompt=opts.body;return {};}
    return [];
  }};
  try{
    app=await startServer({workspace,account,runtime,deployment:{state:async()=>({connected:false})},auraCanary:false});
    const call=async(path,{input,expected=200,auth=true}={})=>{
      const response=await fetch(app.url+"/api/"+path,{headers:{...(auth?{Authorization:"Bearer "+app.capability}:{}),"Content-Type":"application/json"},
        ...(input?{method:"POST",body:JSON.stringify(input)}:{})});
      const result=await response.json();assert.equal(response.status,expected,JSON.stringify(result));return result;
    };
    await call("state");
    await call("integrations/mentions",{expected:401,auth:false});
    const menu=await call("integrations/mentions");
    assert.equal(starts,0);
    assert.deepEqual(menu.servers.map(row=>row.name).sort(),["dicode","vibefarsi"]);
    assert(menu.skills.some(row=>row.name==="paasta-rtl-ui"));
    assert.doesNotMatch(JSON.stringify(menu),/command|headers|endpoint|destinations|hasSecrets/);
    const text="@mcp:vibefarsi @skill:paasta-rtl-ui یک دکمهٔ نمایشی بساز";
    await call("prompt",{input:{id:session.id,model:"fixture",text}});
    assert.equal(starts,1);
    const alias=Object.keys(config.mcp).find(name=>name.startsWith("vibefarsi_"));
    assert(alias);assert.equal(config.mcp[alias].type,"local");
    assert(prompt.parts.some(part=>part.synthetic===true&&part.text.includes("namespace "+alias)&&part.text.includes("skill name paasta-rtl-ui")));
    assert(prompt.parts.some(part=>!part.synthetic&&part.text===text));
  }finally{
    await app?.close();
    const full=await realpath(base);assert.equal(dirname(full),await realpath(tmpdir()));assert.match(basename(full),/^paasta-composer-api-/);
    await rm(full,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
});

