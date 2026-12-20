import {test} from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createPool,PoolBusyError} from "../bin/workspace-tool-pool.mjs";

test("independent reads complete out of order and queue has a bound",async()=>{
  const pool=createPool(4,1);
  const started=[];
  const completed=[];
  const gates=[];
  function read(id){
    return pool.run(async()=>{
      started.push(id);
      await new Promise(resolve=>{gates[id]=resolve;});
      completed.push(id);
      return id;
    });
  }
  const work=[0,1,2,3,4].map(read);
  await assert.rejects(read(5),PoolBusyError);
  assert.deepEqual(started,[0,1,2,3]);
  gates[1]();
  assert.equal(await work[1],1);
  assert.deepEqual(started,[0,1,2,3,4]);
  for(const id of [4,0,2,3])gates[id]();
  await Promise.all(work);
  assert.deepEqual(completed,[1,4,0,2,3]);
});

test("desktop effects remain FIFO across failures and run independently of reads",async()=>{
  const desktop=createPool(1,2);
  const reads=createPool(4,3);
  const effects=[];
  let release;
  const first=desktop.run(async()=>{
    effects.push("first");
    await new Promise(resolve=>{release=resolve;});
    effects.push("first done");
    throw new Error("failed");
  });
  const second=desktop.run(()=>effects.push("second"));
  const third=desktop.run(()=>effects.push("third"));
  assert.equal(await reads.run(()=>7),7);
  assert.deepEqual(effects,["first"]);
  release();
  await assert.rejects(first,/failed/);
  await Promise.all([second,third]);
  assert.deepEqual(effects,["first","first done","second","third"]);
});

test("stdio returns one reply per RPC id after end of input",async()=>{
  const env={...process.env,PAASTA_DESK_URL:"",PAASTA_DESK_TOKEN:""};
  const subprocess=spawn(process.execPath,["bin/workspace-helpers.mjs","--workspace="+process.cwd()],{env});
  let stdout="",stderr="";
  subprocess.stdout.on("data",chunk=>{stdout+=chunk;});
  subprocess.stderr.on("data",chunk=>{stderr+=chunk;});
  const done=new Promise((resolve,reject)=>{
    subprocess.once("error",reject);
    subprocess.once("close",resolve);
  });
  const req=(id,method,params)=>JSON.stringify({jsonrpc:"2.0",id,method,params});
  subprocess.stdin.end([
    req(1,"initialize"),
    req(2,"tools/list"),
    req(3,"tools/call",{name:"project_brief",arguments:{}}),
    req(3,"tools/call",{name:"project_brief",arguments:{}}),
    req(4,"ping"),
    req(5,"unsupported"),
  ].join("\n")+"\n");
  assert.equal(await done,0,stderr);
  const replies=stdout.trim().split("\n").map(line=>JSON.parse(line));
  assert.deepEqual(replies.map(r=>r.id).sort(),[1,2,3,4,5]);
  assert.ok(replies.find(r=>r.id===2).result.tools.some(t=>t.name==="project_brief"));
  const result=replies.find(r=>r.id===3).result;
  assert.ok(!result.isError);
  assert.equal(result.content[0].type,"text");
  assert.equal(replies.find(r=>r.id===5).error.code,-32601);
});
