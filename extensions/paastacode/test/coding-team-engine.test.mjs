import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,realpath,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('pinned real coding workers write into detached projects through a fake provider',{timeout:120000},async()=>{
 const root=await mkdtemp(join(tmpdir(),'paasta-pinned-team-'));
 process.env.PAASTACODE_HOME=join(root,'state');
 await mkdir(join(root,'workspace'));const workspace=await realpath(join(root,'workspace'));
 const {startServer}=await import('../src/server.mjs');
 const {codingBase}=await import('../src/coding-team.mjs');
 const git=(...args)=>execFileSync('git',args,{cwd:workspace,windowsHide:true}).toString().trim();
 git('init','-q');await writeFile(join(workspace,'source.txt'),'original\n');
 git('add','source.txt');git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-qm','Initial');
 const nested=join(workspace,'nested');await mkdir(nested);
 await assert.rejects(codingBase(nested),/Git/);
 let draftBudget;const charged=[],workerWrites=[],workerTools=[],workerModels=[];
 const provider=createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  let input;try{input=JSON.parse(raw)}catch{res.writeHead(400);res.end();return}
  if(!input.stream&&input.max_tokens===240){
   charged.push(req.headers['x-paasta-task-id']);
   res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{message:{content:'هر دو عامل آمادهٔ بازبینی هستند.'}}]}));return;
  }
  if(!input.stream){
   draftBudget=req.headers['x-paasta-task-id'];
   res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({name:'Pinned fixture',mode:'parallel',members:[{role:'one',task:'Fixture role ONE writes local candidate.txt'},{role:'two',task:'Fixture role TWO writes local candidate.txt'}]})}}]}));return;
  }
  charged.push(req.headers['x-paasta-task-id']);
  const finished=input.messages.some(m=>m.role==='tool');
  const role=raw.includes('Fixture role TWO')?'TWO':'ONE';
  const write=input.tools?.some(t=>t.function?.name==='write');
  const delta=finished||!write?{content:finished?'Fixture finished':'Write tool unavailable'}:{tool_calls:[{index:0,id:'call_'+role,type:'function',function:{name:'write',arguments:JSON.stringify({filePath:'candidate.txt',content:'detached '+role})}}]};
  if(!finished&&write){workerWrites.push(role);workerModels.push(input.model);workerTools.push((input.tools||[]).map(t=>t.function.name));}
  res.setHeader('content-type','text/event-stream');
  for(const [part,reason] of [[{role:'assistant',...delta},null],[{},finished||!write?'stop':'tool_calls']])res.write('data: '+JSON.stringify({id:'local-fixture',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,delta:part,finish_reason:reason}],usage:{prompt_tokens:2,completion_tokens:2,total_tokens:4}})+'\n\n');
  res.end('data: [DONE]\n\n');
 });
 await new Promise(r=>provider.listen(0,'127.0.0.1',r));
 const account={origin:'http://127.0.0.1:'+provider.address().port,credentials:{token:'fixture',aiKey:'fixture'},async context(){return {account:{id:'local',tenantId:'tenant'},features:{taskBudgets:true},models:[{id:'fixture',supported_parameters:['tools'],input_toman_per_million:1,output_toman_per_million:2}]};}};
 const runtime={url:null,async start(){this.url='http://127.0.0.1:1';},async stop(){},async call(route){if(route==='/session/ses_parent')return {id:'ses_parent',title:'Fixture',directory:workspace}; if(route==='/session/status')return {};return [];}};
 const app=await startServer({workspace,account,runtime});
 try{
  const path='/api/coding-team',headers={Authorization:'Bearer '+app.capability,'Content-Type':'application/json'};
  const started=await fetch(app.url+path,{method:'POST',headers,body:JSON.stringify({id:'ses_parent',model:'fixture',brief:'test frontend',budgetToman:1000,confirmed:true})});
  assert.equal(started.status,200,await started.clone().text());
  let latest;
  for(let i=0;i<190;i++){latest=(await (await fetch(app.url+path+'?id=ses_parent',{headers})).json()).runs?.[0];if(['review','failed'].includes(latest?.phase))break;await new Promise(r=>setTimeout(r,300));}
  assert.equal(latest.phase,'review',JSON.stringify(latest));
  assert.deepEqual(workerWrites.sort(),['ONE','TWO']);
  assert.deepEqual(workerModels,['fixture','fixture']);
  assert(latest.members.every(member=>member.model==='fixture'));
  assert(workerTools.every(names=>names.includes('paasta_workspace_workspace_batch')&&names.includes('paasta_workspace_read_ranges')&&
    !names.some(name=>['paasta_workspace_git_changes','paasta_workspace_desktop','bash','websearch','webfetch'].includes(name))));
  assert.equal(latest.leader.source,'model');
  assert.equal(draftBudget,undefined,"ordinary planning uses the existing account billing mode");
  assert(charged.length>0&&charged.every(x=>x===undefined),"the app must not attach retired local task ceilings");
  for(const member of latest.members)assert.deepEqual(member.newFiles,[{path:'candidate.txt',text:'detached '+member.role.toUpperCase()}],JSON.stringify(member));
  assert.equal(await readFile(join(workspace,'source.txt'),'utf8'),'original\n');
  assert.equal(git('status','--porcelain'),'');
 }finally{await app.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));}
});
