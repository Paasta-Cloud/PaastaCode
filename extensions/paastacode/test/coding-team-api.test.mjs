import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,realpath,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('authorized coding team API has no spending cap and stores review for this parent',async()=>{
 const root=await mkdtemp(join(tmpdir(),'paasta-team-api-'));
 process.env.PAASTACODE_HOME=join(root,'state');
 await mkdir(join(root,'workspace'));const workspace=await realpath(join(root,'workspace'));
 const {startServer}=await import('../src/server.mjs');
 const git=(...args)=>execFileSync('git',args,{cwd:workspace,windowsHide:true}).toString().trim();
 git('init','-q');await writeFile(join(workspace,'source.txt'),'original\n');
 git('add','source.txt');git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-qm','Initial');
 const account={origin:'https://example.test',credentials:{token:'test',aiKey:'test'},async context(){return {account:{id:'local',tenantId:'tenant'},features:{taskBudgets:false},models:[{id:'safe-model',supported_parameters:['tools'],input_toman_per_million:1,output_toman_per_million:2}]};}};
 const runtime={url:null,async start(){this.url='http://127.0.0.1:1'},async stop(){},async call(route){
  if(route==='/session')return [{id:'ses_parent',directory:workspace},{id:'ses_next',directory:workspace},{id:'ses_foreign',directory:root}];
  if(route==='/session/ses_parent'||route==='/session/ses_next')return {id:route.split('/').at(-1),title:'Fixture',directory:workspace};
  if(route==='/session/ses_foreign')return {id:'ses_foreign',directory:root};
  if(route==='/session/status')return {};
  return [];
 }};
 const workerBudgets=[],planning=[];let leaderCalls=0;
 const app=await startServer({workspace,account,runtime,
  teamDraftFetch:async(_url,options)=>{
   const request=JSON.parse(options.body);
   if(request.max_tokens===240){
    leaderCalls++;assert.equal(options.headers['x-paasta-task-id'],undefined);
    assert.equal(options.headers['x-paasta-task-budget'],undefined);
    assert.equal(request.tools,undefined);assert.equal(request.model,'safe-model');
    assert.deepEqual(JSON.parse(request.messages[1].content),{total:2,complete:2,failed:0,cancelled:0,active:0,changes:4});
    for(const secret of ['source.txt','test frontend','do not expose','new fixture','edit a'])assert(!options.body.includes(secret));
    return Response.json({choices:[{message:{content:'هر دو عضو به مرحله بازبینی رسیدند.'}}]});
   }
   assert.equal(options.headers['x-paasta-task-id'],undefined);assert.equal(options.headers['x-paasta-task-budget'],undefined);
   const input=request.messages[1].content;planning.push(input);
   const repeated=input.startsWith('{')?JSON.parse(input):null;
   if(repeated)assert.deepEqual(repeated,{brief:'new leader brief',roster:{roles:['one','two'],name:'Team',mode:'parallel'}});
   return Response.json({choices:[{message:{content:JSON.stringify({name:repeated?'Temporary name':'Team',mode:repeated?'sequence':'parallel',members:[{role:'one',task:repeated?'new assignment a':'edit a'},{role:'two',task:repeated?'new assignment b':'edit b'}]})}}]});},
  codingRuntimeFactory:tree=>{
   let runner,done=false;const id='ses_worker'+tree.at(-1);
   return runner={async start(config){assert.equal(config.permission.bash,'deny');assert.deepEqual(config.mcp,{});},async stop(){},async call(route,options){
    if(route==='/session')return {id};
    if(route.endsWith('/prompt_async')){
     assert.match(options.body.parts[0].text,/^(edit |new assignment )/);
     const {url,capability}=runner.budgetBridge;
     const budget=await (await fetch(url+'?id='+id,{headers:{Authorization:'Bearer '+capability}})).json();
     workerBudgets.push(budget.id);
     await writeFile(join(tree,'source.txt'),'edited from '+id);await writeFile(join(tree,'new.txt'),'new fixture');
     done=true;
    }
    if(route.includes('/message'))return [{info:{role:'assistant',finish:'stop',time:{completed:done?1:0}},parts:[{type:'text',text:'done'},{type:'tool',tool:'edit',state:{status:'completed',input:{filePath:'do not expose'}}}]}];
   }};
  }
 });
 try{
  const path='/api/coding-team',headers={Authorization:'Bearer '+app.capability,'Content-Type':'application/json'};
  assert.equal((await fetch(app.url+path+'?id=ses_parent')).status,401);
  const post=confirmed=>fetch(app.url+path,{method:'POST',headers,body:JSON.stringify({id:'ses_parent',model:'safe-model',brief:'test frontend',confirmed})});
  assert.equal((await post(false)).status,400);
  const started=await post(true);assert.equal(started.status,200,await started.clone().text());
  let latest;
  for(let i=0;i<100;i++){latest=(await (await fetch(app.url+path+'?id=ses_parent',{headers})).json()).runs?.[0];if(latest?.phase==='review')break;await new Promise(r=>setTimeout(r,60));}
  assert.equal(latest.phase,'review',JSON.stringify(latest));
  assert.deepEqual(workerBudgets,[undefined,undefined]);
  assert.equal(leaderCalls,1);assert.equal(latest.leader.phase,'complete');assert.equal(latest.leader.source,'model');
  assert.match(latest.leader.report,/مرحله بازبینی/);
  assert.equal(latest.members.length,2);
  assert.deepEqual(latest.members[0].messages,[{role:'leader',text:'edit a'},{role:'worker',text:'done'}]);
  assert(!JSON.stringify(latest.members[0].messages).includes('do not expose'));
  assert.equal((await fetch(app.url+path)).status,401);
  const index=(await (await fetch(app.url+path,{headers})).json()).runs;
  assert.equal(index.length,1);assert.equal(index[0].parent,'ses_parent');assert.equal(index[0].teamId,latest.id);
  assert.equal(index[0].members[0].task,'edit a');assert(!('messages' in index[0].members[0]));assert(!('diff' in index[0].members[0]));
  const repeat=(overrides={})=>fetch(app.url+path,{method:'POST',headers,body:JSON.stringify({
    id:'ses_next',model:'safe-model',brief:'new leader brief',rosterParent:'ses_parent',rosterRunId:latest.id,confirmed:true,...overrides
  })});
  assert.equal((await repeat({confirmed:false})).status,400);
  assert.equal((await repeat({rosterRunId:'unknown'})).status,400);
  assert((await repeat({rosterParent:'ses_foreign'})).status>=400);
  assert.equal(planning.length,1);
  const restarted=await repeat();assert.equal(restarted.status,200,await restarted.clone().text());
  let repeated;
  for(let i=0;i<100;i++){repeated=(await (await fetch(app.url+path+'?id=ses_next',{headers})).json()).runs?.[0];if(repeated?.phase==='review')break;await new Promise(r=>setTimeout(r,60));}
  assert.equal(repeated.phase,'review',JSON.stringify(repeated));assert.equal(repeated.teamId,latest.id);assert.notEqual(repeated.id,latest.id);
  assert.equal(repeated.name,'Team');assert.equal(repeated.mode,'parallel');
  assert.deepEqual(repeated.members.map(m=>m.role),latest.members.map(m=>m.role));
  assert.deepEqual(repeated.members[0].messages,[{role:'leader',text:'new assignment a'},{role:'worker',text:'done'}]);
  assert.equal(planning.length,2);assert.equal(leaderCalls,2);
  assert.equal((await (await fetch(app.url+path,{headers})).json()).runs.length,2);
  assert.deepEqual(latest.members[0].events,[{tool:'edit',phase:'completed'}]);
  assert.equal(latest.members[0].newFiles[0]?.text,'new fixture',JSON.stringify(latest.members[0]));
  assert.equal(await readFile(join(workspace,'source.txt'),'utf8'),'original\n');
  assert.equal(git('status','--porcelain'),'');
 }finally{await app.close();}
});

