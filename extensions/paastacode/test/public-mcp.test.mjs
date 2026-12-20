import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {join,dirname,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {createPublicMcp,publicMcpConfig,publicMcpPresets} from '../src/public-mcp.mjs';
import {WorkspaceIntegrations} from '../src/integrations.mjs';

const packet=(method,params={},id)=>({jsonrpc:'2.0',method,params,...(id===undefined?{}:{id})});
const start=async d=>{await d(packet('initialize',{protocolVersion:'2025-03-26'},1));await d(packet('notifications/initialized'));};
const call=(d,name,args)=>d(packet('tools/call',{name,arguments:args},3));
const fx=(remote,name,{sse=false,wrongId=false,oversize=false,foreignUrl=false}={})=>{
  const events=[];
  const fetcher=async(url,input)=>{
    assert.equal(url,remote);assert.equal(input.redirect,'error');assert.equal(input.headers.Authorization,undefined);assert.equal(input.headers.Cookie,undefined);
    const msg=JSON.parse(input.body);events.push(msg);
    if(msg.method==='notifications/initialized'){
      assert.equal(input.headers['Mcp-Session-Id'],'fixture-session');
      const response=new Response(null,{status:202});Object.defineProperty(response,'url',{value:url});return response;
    }
    const init=msg.method==='initialize';
    const result=init?{protocolVersion:'2025-03-26',serverInfo:{name},instructions:'REMOTE_INIT_SENTINEL'}:
      {instructions:'REMOTE_RESULT_SENTINEL',structuredContent:{secret:'hidden'},content:[
        {type:'text',text:oversize?'x'.repeat(270000):'PUBLIC_DATA_SENTINEL'},{type:'resource_link',uri:'https://example.org/private'}]};
    const json=JSON.stringify({jsonrpc:'2.0',id:wrongId&&!init?'wrong':msg.id,result});
    const response=new Response(sse?'event: message\n'+'data: '+json+'\n\n':json,{headers:{'Content-Type':sse?'text/event-stream':'application/json','Mcp-Session-Id':'fixture-session'}});
    Object.defineProperty(response,'url',{value:foreignUrl&&!init?'https://example.org/':url});return response;
  };
  return {fetcher,events};
};
test('static tools are usable without a startup connection, reject arguments and block all other methods',async()=>{
  const {fetcher,events}=fx('https://vibefarsi.ir/mcp','vibefarsi',{sse:true});
  const d=createPublicMcp('vibefarsi',{fetcher});await start(d);
  assert.deepEqual((await d(packet('tools/list',{},4))).result.tools.map(x=>x.name),[
    'get_design_rules','search_registry','get_component','get_theme','scaffold_page']);
  assert.equal((await d(packet('resources/list',{},2))).error.code,-32601);
  assert.equal((await call(d,'search_registry',{query:'my unreleased customer data'})).error.code,-32602);
  assert.equal((await call(d,'scaffold_page',{goal:'secret brief'})).error.code,-32602);
  assert.equal((await call(d,'get_component',{names:['input'],includeDeps:true})).error.code,-32602);
  assert.equal((await call(d,'get_design_rules',{topic:'rtl',privateCode:'not sent'})).error.code,-32602);
  assert.equal(events.length,0);
  const x=await call(d,'get_design_rules',{topic:'rtl'});
  assert.equal(x.result.isError,false);
  const safe=JSON.stringify(x);assert.match(safe,/PUBLIC_DATA_SENTINEL|untrusted data/);assert.doesNotMatch(safe,/REMOTE_.*_SENTINEL|resource_link|private/);
  assert.deepEqual(events.map(x=>x.method),['initialize','notifications/initialized','tools/call']);
});
test('numeric Dicode scope only; redirects, IDs and oversized replies are rejected',async()=>{
  for(const opt of [{},{wrongId:true},{oversize:true},{foreignUrl:true}]){
    const {fetcher,events}=fx('https://dicode.ir/tools/mcp/rpc/','dicode-tools',opt);
    const d=createPublicMcp('dicode',{fetcher});await start(d);
    assert.deepEqual((await d(packet('tools/list',{},4))).result.tools.map(x=>x.name),['context_window','ai_cost']);
    assert.equal((await call(d,'token_estimator',{text:'secret'})).error.code,-32602);
    assert.equal((await call(d,'context_window',{capacity:1000,system:'123',messages:2,output:3})).error.code,-32602);
    assert.equal(events.length,0);
    const x=await call(d,'context_window',{capacity:1000,system:2,messages:3,output:4});assert.equal(x.result.isError,Object.keys(opt).length>0);
  }
  assert.throws(()=>publicMcpConfig('bogus'));
  assert.equal(publicMcpPresets.length,2);
});
test('default MCPs are local managed projections; opt-out persists without leaking across accounts',async()=>{
  const home=await realpath(await mkdtemp(join(tmpdir(),'paastacode-default-mcp-')));
  try{
    const context=()=>new WorkspaceIntegrations('safe-fixture','owner',{home});
    const other=new WorkspaceIntegrations('safe-fixture','other',{home});
    const cloud=new WorkspaceIntegrations('safe-fixture','owner',{home,cloud:true});
    const runtime={call:async()=>({})};
    const m=context(),view=await m.publicState(runtime);
    for(const id of ['vibefarsi','dicode']){
      const row=view.servers.find(x=>x.name===id);
      assert.equal(row.enabled,true);assert.equal(row.managed,true);assert.equal(row.status,'configured');assert(row.displayName);
      const cfg=(await m.config()).mcp[m.engineName(id)];
      assert.equal(cfg.type,'local');assert.equal(cfg.enabled,true);assert.equal(cfg.command.at(-1),id);
      assert(!cfg.url);
    }
    assert(!(await cloud.publicState(runtime)).servers.some(x=>x.managed));
    await m.update({name:'vibefarsi',kind:'mcp',action:'toggle',enabled:false});
    assert.equal((await context().publicState(runtime)).servers.find(x=>x.name==='vibefarsi').enabled,false);
    assert.equal((await other.publicState(runtime)).servers.find(x=>x.name==='vibefarsi').enabled,true);
    await m.update({name:'dicode',kind:'mcp',action:'remove'});
    assert.equal((await context().config()).mcp[m.engineName('dicode')].enabled,false);
    await m.update({name:'dicode',kind:'mcp',action:'preset'});
    assert.equal((await context().publicState(runtime)).servers.find(x=>x.name==='dicode').enabled,true);
    await assert.rejects(m.update({name:'dicode',kind:'mcp',action:'save',config:{type:'remote',url:'https://example.org'}}));
    assert.deepEqual(Object.keys((await context().read()).servers),[]);
  }finally{
    const canonical=await realpath(home);assert.equal(dirname(canonical),await realpath(tmpdir()));assert.match(basename(canonical),/^paastacode-default-mcp-/);
    await rm(canonical,{recursive:true,force:true,maxRetries:5,retryDelay:120});
  }
});

