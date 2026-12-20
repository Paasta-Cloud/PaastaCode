import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,writeFile,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {codingTeamManager,codingWorkerPermissions} from '../src/coding-team.mjs';
test('parallel detached changes produce review without touching original source',async()=>{
 const root=await mkdtemp(join(tmpdir(),'paasta-coding-run-'));
 const workspace=await realpath(root),state=join(root,'../',root.split(/[\\/]/).at(-1)+'-private');
 await mkdir(state,{recursive:true});
 const git=(...args)=>execFileSync('git',args,{cwd:workspace,windowsHide:true}).toString().trim();
 git('init','-q'); await writeFile(join(workspace,'source.txt'),'original\n');
 git('add','source.txt'); git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-qm','Initial');
 const originalTip=git('rev-parse','HEAD');
 let started=0, peak=0;const budgets=new Map();const dirs=[];
 const manager=codingTeamManager({workspace,privateRoot:state,valid:()=>true,pollMs:5,deadlineMs:5000,
  plan:async()=>{
   await writeFile(join(workspace,'advanced.txt'),'independent user commit');
   git('add','advanced.txt');git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-qm','Parallel source change');
   return {name:'Fixture',members:[{role:'one',task:'local edit one'},{role:'two',task:'local edit two'}]};
  },
  register:(session,owner,budget)=>{if(owner)budgets.set(session,budget.id);else budgets.delete(session);},
  createRuntime:async(_run,member,tree)=>{
   dirs.push(tree);let complete=false,active=false;
   return {async stop(){},async call(route,options){
    if(route==='/session')return {id:'ses_fixture'+member.id};
    if(route.endsWith('/prompt_async')){
     assert.equal(budgets.get('ses_fixture'+member.id),'sharedBudget');
     assert.equal(options.body.agent,'paasta-coding-worker');started++;peak=Math.max(peak,started);active=true;
     await writeFile(join(tree,'source.txt'),'candidate '+member.role+'\n');
     setTimeout(()=>{complete=true},700);
     return;
    }
    if(route.includes('/message')){if(complete&&active){started--;active=false;}return [{info:{role:'assistant',finish:'stop',time:{completed:complete?1:0}},parts:[{type:'text',text:'edited'}]}];}
   }};
  }
 });
 const run=await manager.create({owner:'account',parent:'ses_parent',model:'fixture',brief:'edit',budget:{id:'sharedBudget',limitToman:100}});
 let liveChange=false;
 for(let i=0;i<200&&manager.list('account','ses_parent')[0].phase!=='review';i++){
  const active=manager.list('account','ses_parent')[0];
  if(active.members.some(m=>m.phase==='running'&&m.changes.some(c=>c.path==='source.txt')))liveChange=true;
  await new Promise(r=>setTimeout(r,25));
 }
 assert.equal(liveChange,true);
 assert.notEqual(git('rev-parse','HEAD'),originalTip);
 const done=manager.list('account','ses_parent')[0];
 assert.equal(done.phase,'review',JSON.stringify(done));assert.equal(done.leader.phase,'fallback');assert.equal(done.leader.source,'local');assert.equal(peak,2);assert.notEqual(dirs[0],dirs[1]);
 assert.equal(manager.list('foreign','ses_parent').length,0);
 assert.equal(done.id,run.id);
 for(const member of done.members){assert.equal(member.phase,'complete');assert.equal(member.baseCommit,originalTip);assert.equal(member.changes[0].path,'source.txt');assert.match(member.diff,new RegExp('candidate '+member.role));}
 assert.equal(await readFile(join(workspace,'source.txt'),'utf8'),'original\n');
 assert.equal(git('status','--porcelain'),'');
 assert.equal(codingWorkerPermissions.bash,'deny');assert.equal(codingWorkerPermissions.external_directory,'deny');
});
