import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtemp,mkdir,realpath,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join} from "node:path";
import {codingTeamManager} from "../src/coding-team.mjs";
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(get,what){
 for(let i=0;i<350;i++){const value=get();if(value)return value;await pause(25);}
 throw Error("Timed out: "+what);
}
async function fixture(t,mode){
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-team-capacity-")));
 t.after(async()=>{assert.equal(dirname(root),base);assert.match(basename(root),/^paasta-team-capacity-/);await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const workspace=join(root,"repo");await mkdir(workspace);await writeFile(join(workspace,"fixture.txt"),"original");
 const git=(...args)=>execFileSync("git",args,{cwd:workspace,windowsHide:true,stdio:"ignore"});
 git("init","-q");git("add",".");git("-c","user.name=Fixture","-c","user.email=a@example.test","commit","-qm","fixture");
 let peak=0;const active=new Set(),starts=[],complete=new Set();
 const manager=codingTeamManager({workspace,privateRoot:join(root,"state"),valid:()=>true,pollMs:5,deadlineMs:10000,
  plan:async()=>({name:"six",mode,members:Array.from({length:6},(_,i)=>({role:"role"+(i+1),task:"fixture task "+(i+1)}))}),register(){},
  createRuntime:async(_run,member)=>{
   const id=member.id;
   return {async stop(){active.delete(id);},async call(route,options){
    if(route==="/session")return {id:"ses_"+id};
    if(route.endsWith("/prompt_async")){
      starts.push({id,review:member.reviewOnly,prompt:options.body.parts[0].text,model:options.body.model.modelID});
      active.add(id);peak=Math.max(peak,active.size);return {};
    }
    if(route.includes("/message"))return [{info:{role:"assistant",finish:"stop",time:{completed:complete.has(id)?1:0}},parts:[{type:"text",text:"summary-"+id}]}];
    return {};
   }};
  }
 });
 const run=await manager.create({owner:"fixture",parent:"ses_fixture",model:"selected",brief:"fixture"});
 const view=()=>manager.list("fixture","ses_fixture")[0], until=phase=>wait(()=>view().phase===phase&&view(),phase);
 return {manager,run,starts,complete,view,until,peak:()=>peak};
}
test("a six-member team runs four workers at once and starts its reviewer only after all peers finish",async t=>{
 const f=await fixture(t,"review");
 await wait(()=>f.starts.length>=4||f.view().members.some(m=>m.phase==="failed"),"first four or worker setup failure");
 const ready=f.view().members.map(({id,phase,baseCommit})=>({id,phase,hasWorktree:!!baseCommit}));
 // Commit creation/checkout is an actual fixture dependency. Do not mistake
 // a failed checkout followed by a replacement worker for an extra dispatch.
 assert.deepEqual(f.starts.map(x=>x.id).sort(),["1","2","3","4"],JSON.stringify(ready));
 assert.equal(ready.length,6);
 assert.deepEqual(ready.filter(m=>m.phase==="queued").map(m=>m.id),["5","6"],JSON.stringify(ready));
 assert(f.starts.every(x=>x.model==="selected"&&!x.review));
 f.complete.add(f.starts[0].id);
 await wait(()=>f.starts.length===5,"queued maker");
 assert(!f.starts.some(x=>x.review));
 for(const {id} of f.starts)f.complete.add(id);
 await wait(()=>f.starts.length===6,"reviewer");
 const review=f.starts.at(-1);
 assert.equal(review.review,true);
 assert.match(review.prompt,/summary-5/);
 assert.equal(review.model,"selected");f.complete.add(review.id);
 assert.equal((await f.until("review")).members.filter(m=>m.phase==="complete").length,6);
 assert.equal(f.peak(),4);
});
test("stopping an active six-member team never starts its queued workers",async t=>{
 const f=await fixture(t,"parallel");
 await wait(()=>f.starts.length>=4||f.view().members.some(m=>m.phase==="failed"),"first four or worker setup failure");
 const ready=f.view().members.map(({id,phase,baseCommit})=>({id,phase,hasWorktree:!!baseCommit}));
 assert.deepEqual(f.starts.map(x=>x.id).sort(),["1","2","3","4"],JSON.stringify(ready));
 assert.equal(f.manager.stop("fixture","ses_fixture",f.run.id),true);
 assert.equal((await f.until("cancelled")).members.filter(m=>m.phase==="cancelled").length,6);
 assert.equal(f.starts.length,4);
});
