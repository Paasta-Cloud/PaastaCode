import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOpenCodeV2ProbeConfig, openCodeV2RelayTokenEnv } from '../src/opencode-v2-config.mjs';

export const fixtureModel='z-ai/glm-5.3-flash:tee';
const mockURL='http://127.0.0.1:39124';
const syntheticIgnored='synthetic-key-must-not-be-copied';
export function makeLegacyFixture(){
  const m={name:'Fixture GLM',toolcall:true,attachment:true,modalities:{input:['text','image','pdf'],output:['text']},
    reasoning:true,limit:{context:65536,output:8192},variants:{'paasta-effort-high':{reasoningEffort:'high'}}};
  return {
    enabled_providers:['paasta','paasta-responses'], model:'paasta/'+fixtureModel, small_model:'paasta/'+fixtureModel,
    provider:{
      paasta:{npm:'@ai-sdk/openai-compatible',options:{apiKey:syntheticIgnored,baseURL:'https://example.invalid/v1'},models:{[fixtureModel]:m}},
      'paasta-responses':{npm:'@ai-sdk/openai',options:{apiKey:syntheticIgnored,baseURL:'https://example.invalid/v2'},models:{[fixtureModel]:{...m,variants:{'paasta-effort-high':{reasoningEffort:'high',store:false}}}}},
    },
    permission:{'*':'allow'}, agent:{build:{prompt:'Keep original instructions.',permission:{'*':'allow'}},
        'paasta-team':{prompt:'Review only.',mode:'primary',hidden:true,steps:6}},
    mcp:{untrusted:{type:'remote',url:'https://example.invalid/mcp'}},plugin:['untrusted.mjs'],
  };
}
test('generates isolated native OpenCode v2 provider/model entries without copying keys or endpoints',()=>{
  const legacy=makeLegacyFixture(),{config,gaps}=buildOpenCodeV2ProbeConfig(legacy,{relayBaseURL:mockURL});
  assert.equal(config.model,legacy.model);
  assert.equal(config.agents.title.model,legacy.small_model);
  assert.equal(config.providers.paasta.package,'@opencode/ai/providers/openai-compatible');
  assert.equal(config.providers['paasta-responses'].package,'@opencode/ai/providers/openai-compatible/responses');
  assert.deepEqual(config.providers.paasta.settings,{baseURL:mockURL,apiKey:'{env:'+openCodeV2RelayTokenEnv+'}',encoding:'none'});
  assert.deepEqual(config.providers['paasta-responses'].body,{store:false});
  assert.deepEqual(config.providers.paasta.models[fixtureModel].capabilities,{tools:false,input:['text'],output:['text'],reasoning:{supported:true}});
  assert.equal(config.providers.paasta.models[fixtureModel].modelID,fixtureModel);
  assert.deepEqual(config.providers.paasta.models[fixtureModel].limit,{context:65536,output:8192});
  assert.deepEqual(config.providers['paasta-responses'].models[fixtureModel].variants,[{id:'paasta-effort-high',settings:{reasoningEffort:'high'},body:{store:false}}]);
  assert.equal(config.agents.build.system,'Keep original instructions.');
  assert.equal(config.agents['paasta-team'].hidden,true);
  assert.ok(config.permissions.every(rule=>rule.effect==='deny'));
  assert.ok(config.agents.build.permissions.every(rule=>rule.effect==='deny'));
  assert.equal(config.permissions.some(rule=>rule.action==='external_directory'&&rule.effect==='deny'),true);
  assert.equal(config.policies.some(rule=>rule.action==='tool.use'&&rule.resource==='*'&&rule.effect==='deny'),true);
  assert.equal(config.policies[0].resource,'*');
  assert.equal(config.policies[0].effect,'deny');
  for(const name of ['provider','permission','agent','plugin','mcp','instructions'])assert.equal(name in config,false);
  assert.doesNotMatch(JSON.stringify(config),/example\.invalid|synthetic-key-must-not-be-copied|untrusted\.mjs/);
  assert.ok(gaps.includes('v1-aura-plugin-requires-v2-port'));
  assert.ok(gaps.includes('instruction-discovery-boundaries-unverified'));
});
test('refuses non-loopback, external paths, auth, and unexpected provider/default entries',()=>{
  for(const relayBaseURL of ['http://localhost:3','http://127.1:3','http://127.0.0.1:65536','http://127.0.0.1:80','http://127.0.0.1:3/private','http://user@127.0.0.1:3','http://127.0.0.1:3/?x=1','https://127.0.0.1:3','http://192.0.2.3:1234']){
    assert.throws(()=>buildOpenCodeV2ProbeConfig(makeLegacyFixture(),{relayBaseURL}),e=>e.code==='v2_relay_not_loopback'||e.code==='v2_relay_invalid_port');
  }
  const opts={relayBaseURL:mockURL};
  const foreign=makeLegacyFixture();foreign.enabled_providers.push('openai');
  assert.throws(()=>buildOpenCodeV2ProbeConfig(foreign,opts),{code:'v2_provider_not_paasta'});
  const model=makeLegacyFixture();model.model='paasta/file/other';
  assert.throws(()=>buildOpenCodeV2ProbeConfig(model,opts),{code:'v2_model_not_enabled'});
  const injected=makeLegacyFixture();injected.agent.build.prompt='{file:private.txt}';
  assert.throws(()=>buildOpenCodeV2ProbeConfig(injected,opts),{code:'v2_agent_instructions_invalid'});
  const invalidVariant=makeLegacyFixture();invalidVariant.provider.paasta.models[fixtureModel].variants['paasta-effort-high'].reasoningEffort='arbitrary';
  assert.throws(()=>buildOpenCodeV2ProbeConfig(invalidVariant,opts),{code:'v2_invalid_variant'});
});

const candidate = process.env.PAASTACODE_V2_BINARY;
test('native OpenCode 2.6.4 registers both synthetic Paasta providers and streams synthetic chat', {skip:!candidate,timeout:45000}, async(t)=>{
  const [{createServer},{once},{withOpenCodeV2Lab}]=await Promise.all([
    import('node:http'),import('node:events'),import('../src/opencode-v2-lab.mjs'),
  ]);
  const requests=[];
  let expectedSession;
  const mock=createServer(async (req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    let request;try{request=JSON.parse(Buffer.concat(chunks).toString());}catch{}
    const ok=req.method==='POST' && req.url==='/chat/completions' &&
      req.headers.authorization==='Bearer paasta-v2-loopback-fixture' && request?.model===fixtureModel;
    requests.push({ok,stream:request?.stream===true,hasV1SessionHeader:typeof expectedSession==="string" && req.headers["x-opencode-session-id"]===expectedSession});
    if(!ok){res.writeHead(400,{'content-type':'application/json'}).end('{"error":"unexpected upstream request"}');return;}
    res.writeHead(200,{'content-type':'text/event-stream'});
    const frame=(delta,reason=null)=>'data: '+JSON.stringify({id:'chatcmpl-fixture',object:'chat.completion.chunk',created:1,model:fixtureModel,choices:[{index:0,delta,finish_reason:reason}]})+'\n\n';
    res.write(frame({role:'assistant',content:'Paasta local fixture reply'}));
    res.end(frame({},'stop')+'data: [DONE]\n\n');
  });
  mock.listen(0,'127.0.0.1');await once(mock,'listening');
  try {
    const {config}=buildOpenCodeV2ProbeConfig(makeLegacyFixture(),{relayBaseURL:'http://127.0.0.1:'+mock.address().port});
    await withOpenCodeV2Lab(candidate,async ({request,version,workspace})=>{
      let result;
      const observedExtraProviders=new Set();
      for(let n=0;n<30;n++){
        result=await request('/api/model');
        const entries=result.data?.data;
        if(Array.isArray(entries)){
          for(const row of entries){
            if(!['paasta','paasta-responses'].includes(row.providerID))observedExtraProviders.add(row.providerID);
          }
          if(entries.length===2 && ['paasta','paasta-responses'].every(id=>entries.some(x=>x.providerID===id)))break;
        }
        await new Promise(r=>setTimeout(r,200));
      }
      if(observedExtraProviders.size)t.diagnostic('Transient catalog providers before isolation readiness: '+JSON.stringify([...observedExtraProviders]));
      assert.equal(version,'2.6.4');
      assert.equal(result.status,200);
      const entries=result.data?.data;
      assert.ok(Array.isArray(entries),'expected native v2 catalogue array');
      // Deliberately project only allowlisted metadata; do not dump settings, credentials or entire responses.
      const summary=entries.map(x=>({provider:x.providerID,id:x.id,modelID:x.modelID,enabled:x.enabled,
        tools:x.capabilities?.tools,input:x.capabilities?.input,output:x.capabilities?.output,
        variants:Array.isArray(x.variants)?x.variants.map(v=>v.id):[]}));
      assert.equal(summary.length,2,'project has only the two explicit Paasta models; transient providers: '+JSON.stringify([...observedExtraProviders])+'; current providers: '+JSON.stringify(summary.map(x=>[x.provider,x.enabled])));
      for(const id of ['paasta','paasta-responses']){
        const row=summary.find(x=>x.provider===id);
        assert.ok(row,'configured Paasta provider not registered');
        assert.equal(row.id,fixtureModel);
        assert.equal(row.modelID,fixtureModel);
        assert.equal(row.tools,false);
        assert.deepEqual(row.input,['text']);
        assert.deepEqual(row.output,['text']);
        assert.ok(row.variants.includes('paasta-effort-high'));
      }

      assert.equal(requests.length,0,'catalogue enumeration must not reach the provider');
      const created=await request('/api/session',{method:'POST',body:{title:'Synthetic provider stream'}});
      const sid=created.data?.data?.id;
      assert.match(sid??'',/^ses_/);
      expectedSession=sid;
      const prompt=await request('/api/session/'+encodeURIComponent(sid)+'/prompt',{method:'POST',body:{text:'Reply with the synthetic fixed line.',resume:true}});
      assert.equal(prompt.status,200);
      let matched=false;
      for(let n=0;n<40&&!matched;n++){
        const msgs=await request('/api/session/'+encodeURIComponent(sid)+'/message');
        matched=JSON.stringify(msgs.data).includes('Paasta local fixture reply');
        if(!matched)await new Promise(r=>setTimeout(r,200));
      }
      assert.equal(matched,true,'native session must persist the synthetic streamed text');
    },{config});
    assert.ok(requests.length>=1);
    assert.ok(requests.every(x=>x.ok&&x.stream),'only authorized streaming fixture calls may be made');
    assert.ok(requests.every(x=>x.hasV1SessionHeader),'v2 must attribute each relay call to the created session');
  } finally {mock.closeAllConnections();await new Promise(resolve=>mock.close(resolve));}
});

const productionFixtureRule={input:['text','image','pdf'],output:['text'],tools:true,
  context:65536,maxOutput:8192,efforts:['high']};
const productionFixtureInputs=baseURL=>({
  relay:{baseURL,apiKey:'paasta-v2-loopback-fixture'},
  allowedModels:{paasta:{[fixtureModel]:productionFixtureRule},'paasta-responses':{[fixtureModel]:productionFixtureRule}},
});
test('production provider fragment is isolated from original credentials and gates the exact native inventory',async()=>{
  const {buildOpenCodeV2ProviderConfig}=await import('../src/opencode-v2-provider.mjs');
  const inputs=productionFixtureInputs(mockURL);
  const {config,engineEnv,waitForCatalog}=buildOpenCodeV2ProviderConfig(makeLegacyFixture(),inputs);
  assert.equal(engineEnv[openCodeV2RelayTokenEnv],inputs.relay.apiKey);
  const serialized=JSON.stringify(config);
  for(const secret of [inputs.relay.apiKey,syntheticIgnored,'example.invalid','untrusted.mjs'])
    assert.ok(!serialized.includes(secret));
  const rows=Object.entries(config.providers).map(([providerID,provider])=>({
    ...provider.models[fixtureModel],providerID,id:fixtureModel,enabled:true,
  }));
  let calls=0;
  assert.deepEqual(await waitForCatalog(async()=>({status:200,data:{data:++calls===1?[...rows,{providerID:'opencode'}]:rows}}),
    {timeout:300,interval:10}),{ready:true,models:2});
  await assert.rejects(waitForCatalog(async()=>({status:200,data:{data:rows.map(x=>({...x,enabled:false}))}}),
    {timeout:30,interval:10}),{code:'v2_catalog_not_ready'});
  assert.throws(()=>buildOpenCodeV2ProviderConfig(makeLegacyFixture(),{...inputs,allowedModels:{
    ...inputs.allowedModels,paasta:{[fixtureModel]:{...productionFixtureRule,efforts:['max']}},
  }}),{code:'v2_model_capability_mismatch'});
});

test('native catalog passes the strict production provider parity gate',{skip:!candidate,timeout:45000},async()=>{
  const [{withOpenCodeV2Lab},{buildOpenCodeV2ProviderConfig},{createServer},{once}]=await Promise.all([
    import('../src/opencode-v2-lab.mjs'),import('../src/opencode-v2-provider.mjs'),import('node:http'),import('node:events'),
  ]);
  let calls=0;
  const mock=createServer((req,res)=>{calls++;res.writeHead(500).end();});
  mock.listen(0,'127.0.0.1');await once(mock,'listening');
  try{
    const legacy=makeLegacyFixture(),baseURL='http://127.0.0.1:'+mock.address().port;
    const {config,waitForCatalog}=buildOpenCodeV2ProviderConfig(legacy,productionFixtureInputs(baseURL));
    const denyAll=buildOpenCodeV2ProbeConfig(legacy,{relayBaseURL:baseURL}).config;
    await withOpenCodeV2Lab(candidate,async({request})=>{
      assert.deepEqual(await waitForCatalog(request),{ready:true,models:2});
    },{config:{...denyAll,providers:config.providers}});
    assert.equal(calls,0);
  }finally{mock.closeAllConnections();await new Promise(r=>mock.close(r));}
});

test('native V2 session reaches the existing budget relay only after exact bridge approval',{skip:!candidate,timeout:45000},async()=>{
  const [{withOpenCodeV2Lab},{buildOpenCodeV2TextProviderConfig},{startTaskBudgetRelay},{createServer},{once}]=await Promise.all([
    import('../src/opencode-v2-lab.mjs'),import('../src/opencode-v2-provider.mjs'),
    import('../src/task-budget-relay.mjs'),import('node:http'),import('node:events'),
  ]);
  let approved,bridgeCalls=0,providerCalls=0,relay;
  const routes=new Set();
  const fixtureBridge='synthetic-v2-bridge-approval',fixtureUpstream='synthetic-v2-upstream-key';
  const wireChecks=[];
  const mock=createServer(async(req,res)=>{
    const u=new URL(req.url,'http://127.0.0.1');
    if(u.pathname==='/bridge'){
      bridgeCalls++;
      const ok=req.headers.authorization==='Bearer '+fixtureBridge&&typeof approved==='string'&&u.searchParams.get('id')===approved;
      res.writeHead(ok?200:403,{'content-type':'application/json'}).end(ok?'{"maxOutputTokens":2048}':'{}');
      return;
    }
    providerCalls++;
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    let json;try{json=JSON.parse(Buffer.concat(chunks).toString());}catch{}
    const isResponses=u.pathname==="/responses";
    const caps=(isResponses?[json?.max_output_tokens]:[json?.max_tokens,json?.max_completion_tokens]).filter(x=>x!==undefined);
    const ok=(isResponses&&json?.store===false||u.pathname==='/chat/completions')&&req.headers.authorization==='Bearer '+fixtureUpstream&&
      json?.model===fixtureModel&&json?.stream===true&&caps.length>=1&&caps.every(n=>n===2048)&&
      (isResponses?json.reasoning?.effort:json.reasoning_effort)==='high'&&
      (json.tools===undefined||Array.isArray(json.tools)&&json.tools.length===0);
    wireChecks.push(ok);
    if(!ok){res.writeHead(400,{'content-type':'application/json'}).end('{"error":"unexpected fixture payload"}');return;}
    res.writeHead(200,{'content-type':'text/event-stream'});
    routes.add(u.pathname);
    if(isResponses){
      const response={id:'resp_fixture',object:'response',created_at:1,status:'in_progress',model:fixtureModel,output:[]};
      const item={id:'msg_fixture',type:'message',role:'assistant',status:'in_progress',content:[]};
      const part={type:'output_text',text:'Approved capped fixture reply',annotations:[]};
      const frame=(type,fields)=>'event: '+type+'\ndata: '+JSON.stringify({type,...fields})+'\n\n';
      res.end(
        frame('response.created',{response})+
        frame('response.output_item.added',{output_index:0,item})+
        frame('response.content_part.added',{output_index:0,item_id:item.id,content_index:0,part:{...part,text:''}})+
        frame('response.output_text.delta',{output_index:0,item_id:item.id,content_index:0,delta:part.text})+
        frame('response.output_text.done',{output_index:0,item_id:item.id,content_index:0,text:part.text})+
        frame('response.output_item.done',{output_index:0,item:{...item,status:'completed',content:[part]}})+
        frame('response.completed',{response:{...response,status:'completed',output:[item],usage:{input_tokens:10,output_tokens:4,total_tokens:14}}}));
      return;
    }
    const frame=(delta,reason=null)=>'data: '+JSON.stringify({id:'chatcmpl-budget-fixture',object:'chat.completion.chunk',created:1,model:fixtureModel,choices:[{index:0,delta,finish_reason:reason}]})+'\n\n';
    res.end(frame({role:'assistant',content:'Approved capped fixture reply'})+frame({},'stop')+'data: [DONE]\n\n');
  });
  mock.listen(0,'127.0.0.1');await once(mock,'listening');
  try{
    const upstream='http://127.0.0.1:'+mock.address().port;
    relay=await startTaskBudgetRelay({upstream,apiKey:fixtureUpstream,responses:true,
      bridge:{url:upstream+'/bridge',capability:fixtureBridge}});
    const legacy=makeLegacyFixture();
    const {config,engineEnv,waitForCatalog,resolveModel}=buildOpenCodeV2TextProviderConfig(legacy,{relay});
    assert.equal(config.providers.paasta.models[fixtureModel].capabilities.tools,false);
    assert.deepEqual(config.providers.paasta.models[fixtureModel].capabilities.input,["text"]);
    assert.deepEqual(resolveModel({providerID:"paasta-responses",id:fixtureModel,variant:"paasta-effort-high"}),
      {providerID:"paasta-responses",id:fixtureModel,variant:"paasta-effort-high"});
    assert.throws(()=>resolveModel({providerID:"paasta",id:fixtureModel,variant:"bogus"}),{code:"v2_model_scope_not_allowed"});
    assert.throws(()=>resolveModel({providerID:"opencode",id:fixtureModel}),{code:"v2_model_scope_not_allowed"});

    const fixtureRelayToken=engineEnv[openCodeV2RelayTokenEnv];
    // Missing and foreign IDs must be rejected before the upstream sees a request.
    const rejected=await Promise.all([{},{"x-opencode-session-id":"ses_foreign"}].map(header=>fetch(relay.baseURL+'/chat/completions',{
      method:'POST',headers:{Authorization:'Bearer '+fixtureRelayToken,'content-type':'application/json',...header},body:'{}',
    })));
    assert.ok(rejected.every(response=>response.status>=400));
    await Promise.all(rejected.map(response=>response.body?.cancel()));
    assert.equal(providerCalls,0);
    for(const provider of ["paasta","paasta-responses"]) {
    await withOpenCodeV2Lab(candidate,async({request})=>{
      assert.deepEqual(await waitForCatalog(request),{ready:true,models:2});
      const created=await request('/api/session',{method:'POST',body:{title:'Synthetic budget bridge'}});
      approved=created.data?.data?.id;
      assert.match(approved??'',/^ses_[a-zA-Z0-9]+$/);
      const path='/api/session/'+encodeURIComponent(approved);
      const model=resolveModel({providerID:provider,id:fixtureModel,variant:'paasta-effort-high'});
      assert.equal((await request(path+'/model',{method:'POST',body:{model}})).status,204);
      assert.equal((await request(path+'/prompt',{method:'POST',body:{text:'Reply with the synthetic fixed line.',resume:true}})).status,200);
      let matched=false;
      for(let n=0;n<40&&!matched;n++){
        const msgs=await request(path+'/message');
        matched=JSON.stringify(msgs.data).includes('Approved capped fixture reply');
        if(!matched)await new Promise(r=>setTimeout(r,200));
      }
      assert.equal(matched,true);
    },{config:config,fixtureRelayToken});
    }
    assert.deepEqual([...routes].sort(),["/chat/completions","/responses"]);
    assert.ok(providerCalls>=1);
    assert.ok(bridgeCalls>=providerCalls+1,'includes rejected foreign lookup');
    assert.ok(wireChecks.every(Boolean));
  }finally{await relay?.close();mock.closeAllConnections();await new Promise(r=>mock.close(r));}
});
