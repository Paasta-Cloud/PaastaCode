import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createMessengerMcp} from '../src/messenger-mcp.mjs';
const request=(method,params)=>({jsonrpc:'2.0',id:1,method,params});
test('fixed upstream, independent token, destination authorization, response minimization',async()=>{
  const calls=[];
  const m=createMessengerMcp({bots:{telegram:{token:'123:telegram_fake',destinations:['-1000']},bale:{token:'124:bale_fake'},rubika:{token:'rubika_fake',destinations:['g0123456789']},eitaa:{token:'eitaa_fake'}},
    fetcher:async(url,options)=>{
      calls.push({url,options});
      const rubika=url.includes('botapi.rubika.ir'),me=url.endsWith('/getMe');
      const record=me?(rubika?{bot_id:'b0123456789',bot_title:'bot',description:'omit'}:{id:123,username:'bot',description:'omit'}):
        {id:'private',type:'Channel',title:'private',pinned_message:{text:'sensitive'}};
      return Response.json(rubika?{status:'OK',data:{[me?'bot':'chat']:record}}:{ok:true,result:record});
    }});
  await assert.rejects(m.destination('telegram','-2000'),/allowlisted/);
  await assert.rejects(m.destination('bale','-1000'),/allowlisted/);
  await assert.rejects(m.identity('eitaa'),/verified/);
  assert.equal(calls.length,0);
  assert.equal((await m.identity('telegram')).username,'bot');
  assert.equal((await m.identity('bale')).provider,'bale');
  assert.equal((await m.identity('rubika')).id,'b0123456789');
  assert.deepEqual(await m.destination('telegram','-1000'),{provider:'telegram',id:'-1000',type:'channel'});
  assert.deepEqual(await m.destination('rubika','g0123456789'),{provider:'rubika',id:'g0123456789',type:'channel'});
  assert.equal(calls[0].url,'https://api.telegram.org/bot123:telegram_fake/getMe');
  assert.equal(calls[1].url,'https://tapi.bale.ai/bot124:bale_fake/getMe');
  assert.equal(calls[2].url,'https://botapi.rubika.ir/v3/rubika_fake/getMe');
  assert(calls.every(c=>c.options.redirect==='error'));
  assert.equal((await m.dispatch(request('tools/call',{name:'sendMessage',arguments:{}}))).error.code,-32602);
  assert.equal((await m.dispatch(request('tools/call',{name:'messenger_identity',arguments:{provider:'telegram',url:'https://example.test'}}))).error.code,-32602);
});
test('transport errors never return secrets or raw provider payloads',async()=>{
  const fake='fake_SECRET';
  const m=createMessengerMcp({bots:{telegram:{token:fake}},fetcher:async()=>{throw new Error(fake);}});
  const r=await m.dispatch(request('tools/call',{name:'messenger_identity',arguments:{provider:'telegram'}}));
  assert.equal(r.result.isError,true);
  assert(!JSON.stringify(r).includes(fake));
});
test('native subprocess supports MCP stdio handshake and no-write tool list',()=>{
  const messages=[request('initialize',{protocolVersion:'2025-06-18'}),{jsonrpc:'2.0',method:'notifications/initialized'},request('tools/list')];
  const result=spawnSync(process.execPath,['src/messenger-mcp.mjs'],{input:messages.map(value=>JSON.stringify(value)).join('\n')+'\n',encoding:'utf8',env:{...process.env,PAASTACODE_MESSENGER_CONFIG:'{}'}});
  assert.equal(result.status,0,result.stderr);
  const responses=result.stdout.trim().split(/\r?\n/).map(x=>JSON.parse(x));
  assert.equal(responses[0].result.protocolVersion,'2025-06-18');
  assert.deepEqual(responses[1].result.tools.map(t=>t.name),['messenger_identity','messenger_destination']);
});

test('approved send and edit use official fixed routes and return only the receipt',async()=>{
  const {sendApprovedMessengerText:send}=await import('../src/messenger-mcp.mjs');
  for(const provider of ['telegram','bale','rubika']){
    const rubika=provider==='rubika', destination=rubika?'g0123456789':'@test_group';
    const token='fake-test-token',text='  exact text\nدو  ';
    const base={provider,token,destination,text};
    const m=provider==='telegram'?'https://api.telegram.org/bot':provider==='bale'?'https://tapi.bale.ai/bot':'https://botapi.rubika.ir/v3/';
    const fetcher=async(url,o)=>{
      const edit=url.endsWith('/editMessageText');
      assert.equal(url,m+token+'/'+(edit?'editMessageText':'sendMessage'));
      assert.deepEqual(JSON.parse(o.body),{chat_id:destination,text,...(edit?{message_id:rubika?'123':123}:{})});
      assert.equal(o.redirect,'error');
      return Response.json(rubika?{status:'OK',data:edit?{}:{message_id:'123',secret:'discard'}}:{ok:true,result:{message_id:123,secret:'discard'}});
    };
    assert.deepEqual(await send({...base,fetcher}),{provider,messageId:'123',operation:'send'});
    assert.deepEqual(await send({...base,messageId:'123',fetcher}),{provider,messageId:'123',operation:'edit'});
  }
});
test('confirmed rejection vs uncertain delivery; invalid input never makes a request',async()=>{
  const {sendApprovedMessengerText:send}=await import('../src/messenger-mcp.mjs');
  const base={provider:'telegram',token:'demo-token',destination:'-1000',text:'approved'};
  let attempts=0;
  const fake=async()=>{attempts++;throw new Error('demo-token dishonest error');};
  await assert.rejects(send({...base,destination:'http://bad',fetcher:fake}),{outcome:'rejected'});
  await assert.rejects(send({...base,text:'x'.repeat(4097),fetcher:fake}),{outcome:'rejected'});
  await assert.rejects(send({...base,messageId:'abc',fetcher:fake}),{outcome:'rejected'});
  assert.equal(attempts,0);
  await assert.rejects(send({...base,fetcher:fake}),e=>e.outcome==='unknown'&&!e.message.includes('demo-token'));
  assert.equal(attempts,1);
  await assert.rejects(send({...base,fetcher:async()=>Response.json({ok:false,error_code:403},{status:403})}),{outcome:'rejected'});
  await assert.rejects(send({...base,fetcher:async()=>new Response('not json',{status:403})}),{outcome:'unknown'});
  await assert.rejects(send({...base,fetcher:async()=>Response.json({ok:true,result:{}})}),{outcome:'unknown'});
});
