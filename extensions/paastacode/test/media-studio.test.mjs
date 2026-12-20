import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable,Writable} from 'node:stream';
import {MediaStudio,readPublicModelCatalogue,publishedModelGroup} from '../src/media-studio.mjs';
const owner='fixture-a',different='fixture-b',key='sk-fixture-media-only-012345';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZcAAAAASUVORK5CYII=','base64');
const mp4=Buffer.from('fake mp4 response fixture');
const enc=v=>new Response(JSON.stringify(v));
const videoID='56afe3c3-6806-4d3e-905a-03eae25bf171';
async function fixture(t){
  const home=await mkdtemp(join(tmpdir(),'paasta-media-fixture-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  let throwImage=false;const calls=[];
  const fetcher=async(url,init)=>{
    assert.match(url,/^https:\/\/console\.paasta\.cloud\/api\/ai\/v1\//);
    assert.equal(init.redirect,'error');
    assert.equal(init.headers.Authorization,'Bearer '+key);
    calls.push({url,init});
    if(url.endsWith('/images'))return enc({data:[
      {id:'image-flat',pricing_unit:'image',price_toman_per_image:220,capabilities:{sizes:['1024x1024']}},
      {id:'image-token',pricing_unit:'token',input_toman_per_million:100,output_toman_per_million:1000},
    ]});
    if(url.endsWith('/videos/models'))return enc({models:[
      {id:'video-fixed',video_tariff:{durations:[4,8],aspectRatios:['16:9','9:16'],resolution:['720p'],audioControl:true,frameImages:true,seed:true,tomanPerSecond:150,inputTomanPerImage:0}},
      {id:'video-tiered',video_tariff:{durations:[4],resolution:'720p',audioControl:true,frameImages:true},video_tariffs:[{firstFrame:true,resolution:'720p',generateAudio:false,tomanPerSecond:125,inputTomanPerImage:17}]},

      {id:'video-token',pricing_unit:'video_token',video_tariff:{durations:[4],resolution:'720p',tomanPerSecond:150}},
      {id:'video-frame-unpriced',video_tariff:{durations:[4],resolution:'720p',requiresFirstFrame:true,tomanPerSecond:150},video_tariffs:[{firstFrame:true,resolution:'720p',tomanPerSecond:150}]},

    ]});
    if(url.endsWith('/images/generations')){
      if(throwImage)throw new Error('injected network interruption');
      return enc({data:[{b64_json:png.toString('base64')}]});
    }
    if(url.endsWith('/videos'))return enc({id:videoID,status:'queued'});
    if(url.endsWith('/videos/'+videoID))return enc({id:videoID,status:'completed',cost_toman:600});
    if(url.endsWith('/videos/'+videoID+'/content'))return new Response(mp4,{headers:{'content-type':'video/mp4','content-length':mp4.length}});
    throw Error('unexpected network URL: '+url);
  };
  return {home,studio:new MediaStudio(home,{fetcher,win:false}),fetcher,calls,failure(){throwImage=true;}};
}
function destination(){
  const chunks=[];
  const response=new Writable({write(c,_,cb){chunks.push(Buffer.from(c));cb();}});
  response.writeHead=(status,headers)=>Object.assign(response,{status,headers});
  return {response,buffer:()=>Buffer.concat(chunks)};
}
test('image catalogue exact prices; confirmed generation, byte integrity and durable owner-scoped idempotency',async t=>{
  const {home,studio,fetcher,calls}=await fixture(t);
  await studio.setKey(owner,key);assert.equal(await studio.key(different),'');
  const catalogue=await studio.catalog(owner,key);
  const flat=catalogue.models.find(m=>m.id==='image-flat');
  assert.equal(flat.pricing.tomanPerUnit,220);assert.equal(catalogue.models.find(m=>m.id==='image-token').pricing.known,false);
  const opts={kind:'image',model:'image-flat',prompt:'sample',requestId:'local-test-image-0001',size:'1024x1024',maxToman:220};
  await assert.rejects(studio.submit(owner,key,opts),{status:400});
  await assert.rejects(studio.submit(owner,key,{...opts,confirmed:true,maxToman:219}),{status:409});
  assert.equal(calls.filter(c=>c.init.method==='POST').length,0);
  const result=await studio.submit(owner,key,{...opts,confirmed:true});
  assert.equal(result.status,'succeeded');assert.equal(result.estimateToman,220);assert.equal(result.contentType,'image/png');
  const renewed=new MediaStudio(home,{fetcher,win:false});
  assert.deepEqual(await renewed.submit(owner,key,{...opts,confirmed:true}),result);
  await assert.rejects(renewed.submit(owner,key,{...opts,prompt:'different',confirmed:true}),{status:409});
  await assert.rejects(renewed.status(different,result.id,key),{status:404});
  const http=destination();
  await renewed.content(owner,result.id,key,http.response,()=>true);
  assert.deepEqual(http.buffer(),png);assert.equal(http.response.headers['Cache-Control'],'no-store');
  const paid=calls.filter(c=>c.init.method==='POST');assert.equal(paid.length,1);
  assert.equal(JSON.parse(paid[0].init.body).response_format,'b64_json');
  assert.equal(JSON.parse(paid[0].init.body).n,1);
  assert.match(paid[0].init.headers['Idempotency-Key'],/^[a-f0-9]{64}$/);
  assert.equal(paid[0].init.headers['X-Paasta-Max-Cost-Toman'],'220');
});
test('video mode validates first-frame and price, follows only a pinned status/content endpoint',async t=>{
  const {studio,calls}=await fixture(t);
  const opts={kind:'video',model:'video-fixed',prompt:'local synthetic clip',requestId:'local-test-video-001',confirmed:true,duration:4,resolution:'720p',aspect_ratio:'16:9',generate_audio:false,seed:1,maxToman:601};
  await assert.rejects(studio.submit(owner,key,{...opts,firstFrame:'https://example.test/unknown.png'}),{status:400});
  await assert.rejects(studio.submit(owner,key,{...opts,resolution:'4k'}),{status:400});
  await assert.rejects(studio.submit(owner,key,{...opts,seed:4294967296}),{status:400});
  await assert.rejects(studio.submit(owner,key,{...opts,seed:undefined,generate_audio:undefined,aspect_ratio:undefined,model:'video-token'}),{status:409});
  await assert.rejects(studio.submit(owner,key,{...opts,seed:undefined,generate_audio:undefined,aspect_ratio:undefined,model:'video-frame-unpriced',firstFrame:'data:image/png;base64,'+png.toString('base64')}),{status:409});
  assert.equal(calls.filter(c=>c.init.method==='POST').length,0);
  const out=await studio.submit(owner,key,{...opts,firstFrame:'data:image/png;base64,'+png.toString('base64')});assert.equal(out.status,'queued');
  assert.equal(out.estimateToman,600);
  const post=calls.find(c=>c.init.method==='POST');
  assert.equal(JSON.parse(post.init.body).frame_images[0].frame_type,'first_frame');
  assert.equal(post.init.headers['X-Paasta-Max-Cost-Toman'],'601');
  assert.equal(JSON.parse(post.init.body).max_reserved_toman,601);
  const ready=await studio.status(owner,out.id,key);assert.equal(ready.status,'succeeded');assert.equal(ready.actualToman,600);
  const http=destination();await studio.content(owner,out.id,key,http.response,()=>true);
  assert.deepEqual(http.buffer(),mp4);assert.equal(http.response.headers['Content-Type'],'video/mp4');
});
test('provider failures keep durable unknown state and never automatically re-submit',async t=>{
  const {studio,calls,failure}=await fixture(t);failure();
  const opts={kind:'image',model:'image-flat',prompt:'sample',requestId:'local-test-image-0005',confirmed:true,maxToman:220};
  const first=await studio.submit(owner,key,opts);
  assert.equal(first.status,'unknown');
  assert.deepEqual(await studio.submit(owner,key,opts),first);
  assert.equal(calls.filter(c=>c.init.method==='POST').length,1);
  await assert.rejects(studio.submit(owner,key,{...opts,model:'image-token',requestId:'local-test-image-0006'}),{status:409});
});
test('Windows media keys are encrypted at rest and isolated by owner',{skip:process.platform!=='win32'},async t=>{
  const {home,fetcher}=await fixture(t),s=new MediaStudio(home,{fetcher});
  await s.setKey(owner,key);
  assert.equal(await s.key(owner),key);
  assert.equal(await s.key(different),'');
  const bytes=await readFile(s.keyFile(owner));
  assert.ok(!bytes.includes(Buffer.from(key)));
  await s.setKey(owner,'');assert.equal(await s.key(owner),'');
});

test('projects persist across managers, conflict on stale revision and never store a frame or key',async t=>{
  const {home,studio,fetcher}=await fixture(t);
  const draft={id:videoID,title:'Draft',kind:'video',prompt:'hello',model:'video-fixed',params:{duration:4,seed:0,firstFrame:'private input'},firstFrame:'private source',key:'private key'};
  assert.deepEqual(await studio.projects(owner),{revision:0,projects:[]});
  const saved=await studio.saveProjects(owner,{revision:0,projects:[draft]},()=>true);
  assert.equal(saved.revision,1);assert.deepEqual(saved.projects[0].params,{duration:4,seed:0});
  assert.equal('key' in saved.projects[0],false);assert.equal('firstFrame' in saved.projects[0],false);
  const restarted=new MediaStudio(home,{fetcher,win:false});
  assert.deepEqual(await restarted.projects(owner),saved);
  assert.deepEqual(await restarted.projects(different),{revision:0,projects:[]});
  await assert.rejects(restarted.saveProjects(owner,{revision:0,projects:[]},()=>true),{status:409});
  await assert.rejects(restarted.saveProjects(owner,{revision:1,projects:[]},()=>false),{status:409});
});
const realImage={name:'Recraft: Recraft V4.1 Flash',identifier:'recraft/recraft-v4.1-flash:image'};
const realVideoId='black-forest-labs/flux-3-1-video:video';
const realVideo={name:'Black Forest Labs: FLUX 3.1 Video',url:'https://paasta.cloud/docs/ai-api/videos/models/black-forest-labs/flux-3-1-video%3Avideo'};
const listing=entries=>'<script type="application/ld+json">'+JSON.stringify([{'@type':'Service'},{'@type':'ItemList',itemListElement:entries}])+'</script>';
const htmlResponse=entries=>new Response(listing(entries),{headers:{'content-type':'text/html; charset=utf-8'}});
test('official JSON-LD script is bounded and ignores unrelated and malformed model data',()=>{
  const models=readPublicModelCatalogue('<script data-type="application/ld+json">'+JSON.stringify({'@type':'ItemList',itemListElement:[{name:'Ignored',identifier:'not-json-ld'}]})+'</script>'
    +'<script type="application/ld+json">{bad}</script>'
    +listing([{...realImage},{...realImage},{name:'Bad',identifier:'https://is-not?a=valid-id'},{name:'Blank',identifier:''}]),'image');
  assert.deepEqual(models.map(m=>m.id),[realImage.identifier]);
  assert.equal(models[0].pricing.known,false);
  assert.equal(models[0].executable,false);
  assert.equal(models[0].publicListing,true);
  assert.deepEqual(readPublicModelCatalogue(listing([{...realVideo,url:realVideo.url.replace('paasta.cloud','wrong.example')}]),'video'),[]);
});
test('browse-only catalogue requests only official public pages, never the paid API without a key', async t=>{
  const {home}=await fixture(t);const calls=[];
  const onlyPublic=new MediaStudio(home,{win:false,fetcher:async(url,request)=>{
    assert.equal(request.headers.Authorization,undefined);assert.equal(request.method,'GET');assert.equal(request.redirect,'error');calls.push(url);
    if(url==='https://paasta.cloud/ai-api/image-api')return new Response(listing([realImage]),{headers:{'Content-Type':'text/html'}});
    if(url==='https://paasta.cloud/ai-api/video-api')return new Response(listing([realVideo]),{headers:{'Content-Type':'text/html'}});
    assert.fail('Unexpected URL '+url);
  }});
  const result=await onlyPublic.catalog(owner,'');
  assert.equal(result.authenticated,false);assert.equal(result.source,'official-public');
  assert.equal(result.partial,false);assert.equal(result.unavailable,false);
  assert.deepEqual(result.models.map(x=>x.id),[realImage.identifier,realVideoId]);
  assert.ok(result.models.every(x=>x.publicListing&&x.pricing.known===false));
  assert.deepEqual(onlyPublic.keyStatus(''),{configured:false,persistent:false,source:null,accountGrant:false});
  assert.equal((await onlyPublic.catalog(different,'')).models.length,2);
  assert.equal(calls.length,2);
  await assert.rejects(onlyPublic.provider('/images/generations','',{method:'POST',payload:{}}),{status:403});
  assert.equal(calls.length,2);
});
test('offline official snapshot is dated, readable, and cannot authorize any price or job',async t=>{
  const {home}=await fixture(t);const calls=[];
  const studio=new MediaStudio(home,{win:false,fetcher:async(url,request)=>{calls.push([url,request.method]);throw Error('offline');}});
  const result=await studio.catalog(owner,'');
  assert.equal(result.authenticated,false);assert.equal(result.source,'official-snapshot');
  assert.equal(result.checkedAt,'2026-12-15T13:12:12Z');
  assert.equal(result.models.filter(m=>m.kind==='image').length,57);
  assert.equal(result.models.filter(m=>m.kind==='video').length,26);
  assert(result.models.every(m=>m.publicListing&&m.executable===false&&!m.pricing.known&&m.pricing.tomanPerUnit===null));
  assert(calls.every(([url,method])=>method==='GET'&&url.startsWith('https://paasta.cloud/ai-api/')));
  await assert.rejects(studio.catalog(owner,'',{fresh:true}),{status:403});
});
test('API auth failure falls back to public listings with no secrets and rejects execution using public prices',async t=>{
  const {home}=await fixture(t); const requests=[];
  const closed=new MediaStudio(home,{win:false,fetcher:async(url,request)=>{
    requests.push({url,request});
    if(url==='https://paasta.cloud/ai-api/image-api')return htmlResponse([realImage]);
    if(url==='https://paasta.cloud/ai-api/video-api')return htmlResponse([realVideo]);
    return new Response('',{status:401});
  }});
  const r=await closed.catalog(owner,key);
  assert.equal(r.authenticated,false);assert.equal(r.unavailable,false);assert.equal(r.reason,'media_key_not_authorized');
  assert.deepEqual(r.models.map(m=>m.id),[realImage.identifier,realVideoId]);
  assert.equal(r.links.console,'https://console.paasta.cloud/ai/keys');
  await assert.rejects(closed.submit(owner,key,{kind:'image',model:realImage.identifier,prompt:'fixture',confirmed:true,maxToman:0,requestId:'blocked-fixture-001'}),{status:403});
  assert.ok(requests.filter(x=>x.url.startsWith('https://paasta.cloud/')).every(x=>x.request.headers.Authorization===undefined));
  assert.ok(requests.every(x=>x.request.method==='GET'));
});
test('local quote endpoint returns exact components without distributing a frame or creating a job',async t=>{
  const {studio,calls}=await fixture(t);
  await studio.setKey(owner,key);
  const input={kind:'video',model:'video-tiered',prompt:'sample',duration:4,resolution:'720p',generate_audio:false,firstFrameSelected:true};
  const request=Readable.from([Buffer.from(JSON.stringify(input))]);
  request.method='POST';request.headers={};
  let output;
  await studio.route({request,response:{},url:new URL('http://127.0.0.1/api/media-studio/quote'),owner,stillOwner:()=>true,json:(_,data,status=200)=>{output={data,status};}});
  assert.equal(output.status,200);
  assert.deepEqual(output.data,{known:true,kind:'video',model:'video-tiered',totalToman:517,currency:'TOMAN',components:[
    {code:'video',unit:'second',quantity:4,unitPriceToman:125,subtotalToman:500},
    {code:'first_frame',unit:'frame',quantity:1,unitPriceToman:17,subtotalToman:17},
  ],tariff:'tier',source:'official-api',estimateOnly:true,provider:'Paasta Cloud',modelNamespace:null});
  assert.equal((await studio.list(studio.folder(owner))).length,0);
  assert.deepEqual(calls.map(c=>c.init.method),['GET','GET']);
  await assert.rejects(studio.verifyQuote(owner,key,{...input,firstFrameSelected:false},{forQuote:true}),{status:409});
  await assert.rejects(studio.verifyQuote(owner,'',input,{forQuote:true}),{status:409});
  await assert.rejects(studio.verifyQuote(owner,key,{kind:'image',model:'image-token',prompt:'sample'},{forQuote:true}),{status:409});
});
test('image quote itemizes per-image and submission refuses a changed catalogue price before POST',async t=>{
  const {home}=await fixture(t);let amount=220;const calls=[];
  const studio=new MediaStudio(home,{win:false,fetcher:async(url,request)=>{
    calls.push(request.method);
    if(url.endsWith('/images'))return enc({data:[{id:'brand/image-flat',pricing_unit:'image',price_toman_per_image:amount}]});
    if(url.endsWith('/videos/models'))return enc({data:[]});
    throw Error('Must not bill after quote changed');
  }});
  const input={kind:'image',model:'brand/image-flat',prompt:'sample'};
  const {quote}=await studio.verifyQuote(owner,key,input,{forQuote:true});
  assert.equal(quote.modelNamespace,'brand');assert.equal(quote.totalToman,220);
  assert.deepEqual(quote.components,[{code:'image',unit:'image',quantity:1,unitPriceToman:220,subtotalToman:220}]);
  amount=240;
  await assert.rejects(studio.submit(owner,key,{...input,confirmed:true,maxToman:quote.totalToman,requestId:'old-quote-ceiling-01'}),{status:409});
  assert.ok(calls.every(m=>m==='GET'));
  assert.equal((await studio.list(studio.folder(owner))).length,0);
});


test('browse groups describe literal published variants, not access or assumed capabilities',()=>{
  assert.equal(publishedModelGroup('recraft/recraft-v4-vector:image','Recraft: Recraft V4 Vector','image'),'named-vector');
  assert.equal(publishedModelGroup('tencent/hy-world-2.1-panorama:image','Tencent: HY-World Panorama','image'),'named-panorama');
  assert.equal(publishedModelGroup('google/gemini-3.1-flash-image-preview:image','Google: Nano Banana (Preview)','image'),'named-preview');
  assert.equal(publishedModelGroup('bytedance/seedance-2.5-flash:video','ByteDance: Seedance 2.5 Flash','video'),'named-fast');
  assert.equal(publishedModelGroup('bytedance/seedance-2.0-mini:video','ByteDance: Seedance 2.0 Mini','video'),'named-lite');
  assert.equal(publishedModelGroup('runway/gen-4.5:video','Runway: Gen-4.5','video'),'published-other');
  assert.equal(publishedModelGroup('minimax/hailuo-3:video','MiniMax: H3','video'),'published-other');
});
test('linked AI key is reused for both media catalogs without exposing or saving credentials',async t=>{
  const {studio,calls}=await fixture(t);
  const get=async path=>{
    let result;
    await studio.route({request:{method:"GET"},response:{},url:new URL("http://localhost/api/media-studio/"+path),
      owner,accountKey:key,stillOwner:()=>true,json:(_,data)=>{result=data;}});
    assert.equal(JSON.stringify(result).includes(key),false);
    assert.equal(result.source,"account");
    return result;
  };
  assert.equal((await get("key")).configured,true);
  assert.equal((await get("catalog")).authenticated,true);
  assert.equal(calls.length,2);
  assert.equal(await studio.key(owner),"");
});

test('live-shaped video tiers distinguish audio and apply official input image aliases without treating prompt tokens as free',async t=>{
  const {home}=await fixture(t);const calls=[];
  const base={resolution:'720p',durations:[4,8],aspectRatios:['16:9'],audioControl:true,frameImages:['first_frame']};
  const rows=[
    {id:'grok-shaped',video_tariff:{...base,audio:false},video_tariffs:[
      {...base,audio:false,tomanPerSecond:10752,tomanPerInputImage:3584},
      {...base,audio:true,tomanPerSecond:21504,tomanPerInputImage:3584}
    ]},
    {id:'omni-shaped',video_tariff:{...base,audioControl:false,tomanPerSecond:24910.24,tomanPerPromptToken:0.5376}}
  ];
  const studio=new MediaStudio(home,{win:false,fetcher:async(url,request)=>{
    calls.push(request.method);
    return enc({data:url.endsWith('/images')?[]:rows});
  }});
  const input={kind:'video',model:'grok-shaped',prompt:'sample',duration:4,resolution:'720p',aspect_ratio:'16:9',firstFrameSelected:true};
  assert.equal((await studio.verifyQuote(owner,key,input,{forQuote:true})).quote.totalToman,46592);
  assert.equal((await studio.verifyQuote(owner,key,{...input,generate_audio:true},{forQuote:true})).quote.totalToman,89600);
  await assert.rejects(studio.verifyQuote(owner,key,{...input,model:'omni-shaped',firstFrameSelected:false},{forQuote:true}),{status:409});
  assert(calls.every(m=>m==='GET'));
});

test('route never resubmits after provider rejects the cost cap and never rounds up consent',async t=>{
  const {home,fetcher}=await fixture(t);let generations=0;
  const studio=new MediaStudio(home,{win:false,fetcher:async(url,init)=>{
    if(!url.endsWith('/images/generations'))return fetcher(url,init);
    generations++;
    assert.equal(init.headers['X-Paasta-Max-Cost-Toman'],'220');
    return new Response(null,{status:409});
  }});
  const body={kind:'image',model:'image-flat',prompt:'sample',requestId:'local-test-image-cap-001',confirmed:true,maxToman:220.7};
  const route=()=>studio.route({request:Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{method:'POST',headers:{}}),
    response:{},url:new URL('http://127.0.0.1/api/media-studio/jobs'),owner,stillOwner:()=>true,accountKey:key,
    json:(_r,result,status=200)=>({result,status})});
  const first=await route();assert.equal(first.status,200);
  assert.equal(first.result.status,'unknown');assert.equal(first.result.actualToman,undefined);
  assert.deepEqual(await route(),first);assert.equal(generations,1);
});
test('video polling refuses another provider job and fails closed on unknown status strings',async t=>{
  const {home,fetcher}=await fixture(t);
  const studio=new MediaStudio(home,{win:false,fetcher:async(url,init)=>url.endsWith('/videos/'+videoID)
    ?enc({id:'713d3bc5-3626-4474-aafb-c39113cc3d18',status:'completed',cost_toman:999})
    :fetcher(url,init)});
  const opts={kind:'video',model:'video-fixed',prompt:'sample',requestId:'local-test-video-bind-001',confirmed:true,duration:4,maxToman:600};
  const job=await studio.submit(owner,key,opts);
  assert.equal(job.status,'queued');
  const pending=await studio.status(owner,job.id,key);
  assert.equal(pending.status,'queued');assert.equal(pending.actualToman,undefined);
  const native={};studio.applyVideo(native,{status:'constructor'});assert.equal(native.status,'unknown');
});

test('successful image attaches only a matching same-key official receipt, never guesses charge from image payload',async t=>{
  const {home,fetcher}=await fixture(t);let receiptId=videoID,receiptKey,sameAccount=true,reads=0,submissions=0;
  const studio=new MediaStudio(home,{win:false,fetcher:async(url,init)=>{
    if(url.endsWith('/images/generations')){
      submissions++;
      return new Response(JSON.stringify({data:[{b64_json:png.toString('base64')}],usage:{total_toman:0}}),{headers:{'x-paasta-request-id':videoID}});
    }
    if(url.includes('/generation?id=')){
      reads++;receiptKey=init.headers.Authorization;
      assert.equal(init.method,'GET');assert.ok(url.endsWith(videoID));
      return enc({data:{id:receiptId,model:'image-flat',status:'succeeded',created_at:'2026-12-18T12:00:00Z',usage:{},charged_toman:191}});
    }
    return fetcher(url,init);
  }});
  const input={kind:'image',model:'image-flat',prompt:'sample',requestId:'image-receipt-001',confirmed:true,maxToman:220};
  const verified=await studio.submit(owner,key,input,()=>sameAccount);
  assert.equal(verified.actualToman,191);assert.equal(receiptKey,'Bearer '+key);
  assert.equal(verified.generationId,undefined);assert.equal(verified.receiptKeyFingerprint,undefined);
  assert.equal(submissions,1);assert.equal(reads,1);
  receiptId='713d3bc5-3626-4474-aafb-c39113cc3d18';
  const noReceipt=await studio.submit(owner,key,{...input,requestId:'image-receipt-002'},()=>sameAccount);
  assert.equal(noReceipt.actualToman,undefined);
  assert.equal((await studio.status(owner,noReceipt.id,'another-fixture-key')).actualToman,undefined);
  sameAccount=false;
  await studio.status(owner,noReceipt.id,key,()=>sameAccount);
  assert.equal(reads,2);assert.equal(submissions,2);
});
