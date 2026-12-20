import assert from 'node:assert/strict';
import {test} from 'node:test';
import {projectOpenCodeV2ReadOnlyTranscript as project} from '../src/opencode-v2-transcript.mjs';
const sessionId='ses_fixture';
const row=(id,type,more)=>({id,sessionID:sessionId,type,time:{created:1,completed:3},...more});
const run=rows=>project(rows,{sessionId});
const plain=()=>row('msg_user','user',{payload:{text:'سؤال',files:[],agents:[],skills:[]}});
const assistant=()=>row('msg_assistant','assistant',{agent:'build',finish:'stop',content:[{type:'reasoning',text:'analysis',native:{private:true}},{type:'text',text:'پاسخ'}]});
test('existing UI info/parts contract keeps two roles, times, reasoning, and text',()=>{
 const rows=run([plain(),assistant()]);
 assert.deepEqual(rows.map(x=>x.info.role),['user','assistant']);
 assert.equal(rows[1].info.time.completed,3);
 assert.deepEqual(rows[1].parts,[{type:'reasoning',text:'analysis'},{type:'text',text:'پاسخ'}]);
 assert.equal(JSON.stringify(rows).includes('private'),false);
});
test('durable user text and assistant text survive historical failures while ownership still fails closed',()=>{
 const rows=run([{...plain(),payload:{text:'x',files:['image']}},{...assistant(),error:{type:'api',secret:'private'}},{...assistant(),id:'msg_compaction',type:'compaction'}]);
 assert.equal(rows[0].parts[0].text,'x');
 assert.equal(rows[0].parts[1].projectionOnly,true);
 assert.equal(rows[1].parts[1].text,'پاسخ');
 assert.ok(rows[1].info.error);
 assert.equal(JSON.stringify(rows).includes('private'),false);
 assert.equal(rows[2].info.projectionOnly,true);
 assert.throws(()=>run([plain(),plain()]),{status:501});
 assert.throws(()=>run([{...plain(),sessionID:'ses_foreign'}]),{status:501});
 assert.throws(()=>run([{...plain(),type:'unknown'}]),{status:501});
});
const completed=()=>({type:'tool',id:'call_fixture',name:'bash',executed:true,
  time:{created:1,ran:2,completed:3},
  native:{private:'private-native'},
  state:{status:'completed',input:{command:'private-command'},
    content:[{type:'text',text:'private-output'}],metadata:{private:'private-meta'}}});
test('completed tool summary redacts arguments, results, metadata, and native fields',()=>{
 const rows=run([{...assistant(),content:[completed(),{type:'text',text:'summary'}]}]);
 assert.deepEqual(rows[0].parts[0],{type:'tool',id:'call_fixture',callID:'call_fixture',tool:'bash',
   projectionOnly:true,state:{status:'completed',input:{},output:'',redacted:true,time:{start:1,end:3}}});
 assert.equal(JSON.stringify(rows).includes('private'),false);
});
test('incomplete, errored, contradictory and duplicate tools have inert redacted placeholders',()=>{
 const p=completed();
 for(const content of [[{...p,state:{...p.state,status:'running'}}],
   [{...p,state:{...p.state,status:'error',error:'private'}}],
   [{...p,state:{...p.state,error:'private'}}],
   [{...p,executed:false}], [{...p,time:{created:3,completed:2}}],[p,p]]){
   const part=run([{...assistant(),content}])[0].parts.at(-1);
   assert.equal(part.type,'text'); assert.equal(part.projectionOnly,true);
   assert.equal(JSON.stringify(part).includes('private'),false);
 }
});

test('QA projection displays only bounded facts and hides reasoning only in the QA user turn',()=>{
 const reasoning=(id,text)=>row(id,'assistant',{content:[{type:'reasoning',text}]});
 const qaTool={...completed(),name:'paasta_scope_qa_visual_review',state:{status:'completed',input:{},content:[
   {type:'text',text:JSON.stringify({code:'qa-vision-ok',model:'fixture/vision',staticPreview:true,
     observations:[{kind:'clipping',region:'top_left',severity:'minor'}]})},
 ]}};
 const result=run([plain(),reasoning('msg_qapre','raw QA thinking'),row('msg_qa','assistant',{content:[qaTool]}),
   reasoning('msg_qapost','more QA thinking'),{...plain(),id:'msg_fresh'},reasoning('msg_fresh_answer','ordinary thinking')]);
 assert.deepEqual([result[1].parts,result[3].parts],[[],[]]);
 assert.deepEqual(result[2].parts[0].state.metadata.qaVision,{code:'qa-vision-ok',staticPreview:true,observations:[{kind:'clipping',region:'top_left',severity:'minor'}]});
 assert.equal(result[2].parts[0].state.output,'');
 assert.equal(result[5].parts[0].text,'ordinary thinking');
 assert.doesNotMatch(JSON.stringify(result),/raw QA thinking|more QA thinking|fixture\/vision|private-native/);
 for(const code of ['qa-vision-catalogue-unavailable','qa-vision-offer-changed','qa-vision-preview-invalid','qa-vision-subscription-required','qa-vision-state-unavailable','qa-vision-session-required','qa-vision-no-model','qa-vision-desktop-required','qa-vision-preview-required','qa-vision-busy','qa-vision-timeout','qa-vision-provider-failed','qa-vision-denied']){
   const state={...qaTool.state,content:[{type:'text',text:JSON.stringify({code})}]};
   assert.equal(run([row('msg_qa','assistant',{content:[{...qaTool,state}]})])[0].parts[0].state.metadata.qaVision.code,code);
 }
 const malformed={...qaTool.state,content:[{type:'text',text:'{"code":"qa-vision-ok","observations":[{"kind":"\u003chtml","region":"center","severity":"minor"}]}'}]};
 const archived=run([row('msg_qa','assistant',{content:[{...qaTool,state:malformed}]})])[0].parts[0];
 assert.deepEqual(archived.state.metadata.qaVision,{code:'qa-vision-unrecorded'});
 assert.doesNotMatch(JSON.stringify(archived),/html/);
 const failed=run([row('msg_qa','assistant',{content:[{...qaTool,state:{status:'error',error:'private-raw'}}]})])[0].parts[0];
 assert.deepEqual(failed.state.metadata.qaVision,{code:'qa-vision-interrupted'});
 assert.doesNotMatch(JSON.stringify(failed),/private-raw/);
});

test('inline native attachments are bounded and path-free; URLs/media refs never fetch',()=>{
 const png={mime:'image/png',data:'iVBORw0KGgo=',name:'private/path/preview.png',source:{type:'uri',uri:'file:///private/path/preview.png'}};
 const row={...plain(),payload:{text:'x',files:[png]}};
 assert.deepEqual(run([row])[0].parts[1],{type:'file',mime:'image/png',filename:'preview.png',url:'data:image/png;base64,iVBORw0KGgo='});
 for(const bad of [{...png,mime:'image/svg+xml'},{...png,uri:'media:test'}, {...png,data:'YQ=='}, {...png,data:'https://test.invalid'}]){
  assert.equal(run([{...row,payload:{text:'x',files:[bad]}}])[0].parts[1].projectionOnly,true);
 }
});

test('system, synthetic and failed idle displays never expose the internal payload or reorder visible user messages',()=>{
 const system=row('msg_system','system',{text:'private system'}),
   synthetic=row('msg_synthetic','synthetic',{text:'private context'}),
   ended=row('msg_ended','turn-ended',{outcome:'failed'});
 const list=run([system,plain(),synthetic,assistant(),ended]);
 assert.deepEqual(list.map(r=>r.info.id),['msg_system','msg_user','msg_synthetic','msg_assistant','msg_ended']);
 assert.equal(list[1].parts[0].text,'سؤال');
 assert.equal(JSON.stringify(list).includes('private'),false);
 assert.deepEqual(list.filter(r=>r.info.projectionOnly).length,3);
});

test('a failed idle marker does not duplicate its archived assistant error; next turn is independent',()=>{
 const previous={...assistant(),error:{secret:'private diagnostic'}};
 const failed=row('msg_end','turn-ended',{outcome:'failed'});
 const standalone=row('msg_next_end','turn-ended',{outcome:'failed'});
 const rows=run([plain(),previous,failed,{...plain(),id:'msg_next'},standalone]);
 assert.deepEqual(rows.map(x=>x.info.id),['msg_user','msg_assistant','msg_next','msg_next_end']);
 assert.deepEqual(rows.filter(x=>x.info.error).map(x=>x.info.error.name),['ArchivedTurnError','ArchivedTurnError']);
 assert.deepEqual(rows.at(-1).parts,[]);
 assert.doesNotMatch(JSON.stringify(rows),/private diagnostic/);
 assert.equal(run([row('msg_stop','turn-ended',{outcome:'interrupted'})])[0].info.error,undefined);
});

test("structural preview numbers are projected without title, page text or credentials",()=>{
 const found={code:"preview-check-ok",viewport:{width:390,height:745},horizontalOverflowPx:15,visibleElements:28,visibleControls:4,titled:true};
 const tool={...completed(),executed:false,name:"paasta_scope_preview_check",state:{status:"completed",input:{},content:[{type:"text",text:JSON.stringify({...found,private:"raw page title",url:"https://private.invalid"})}]}};
 const display=run([{...assistant(),content:[tool]}])[0].parts[0];
 assert.equal(display.state.status,"completed");
 assert.deepEqual(display.state.metadata.previewCheck,found);
 assert.doesNotMatch(JSON.stringify(display),/raw page title|private.invalid/);
});

test("a real stop without any displayable answer shows a non-transport warning",()=>{
 const empty={...assistant(),content:[{type:"reasoning",text:"hidden thought"}]};
 const rows=run([plain(),empty]);assert.equal(rows.at(-1).info.error.name,"NoVisibleOutput");
 assert.equal(run([plain(),assistant()]).at(-1).info.error,undefined);
 assert.equal(run([plain(),{...empty,finish:"tool-calls"}]).at(-1).info.error,undefined);
});

test("pinned scoped read with executed=false displays verified count but not raw source or path",()=>{
 const actual={path:"src/fixture.js",lines:[{line:7,text:"PRIVATE_WRITE"}],truncated:false};
 const tool={...completed(),executed:false,name:"paasta_scope_workspace_read",state:{status:"completed",input:{path:actual.path,start:7,end:9},content:[{type:"text",text:JSON.stringify(actual)}]}};
 const read=project([{...assistant(),content:[tool]}],{sessionId})[0].parts[0];
 assert.equal(read.state.status,"completed");assert.deepEqual(read.state.metadata.workspaceRead,{start:7,end:9,lineCount:1,truncated:false});
 assert.doesNotMatch(JSON.stringify(read),/PRIVATE_WRITE|fixture.js/);
 tool.state.content[0].text=JSON.stringify({...actual,path:"other.js"});
 assert.equal(project([{...assistant(),content:[tool]}],{sessionId})[0].parts[0].state.status,"unverified");
});

test("scoped syntax projects only verified status and line; wrapper flag is not an execution receipt",()=>{
 const tool={...completed(),executed:false,name:"paasta_scope_syntax_check",state:{status:"completed",input:{},content:[{type:"text",text:""}]}};
 const projectSyntax=value=>{
   tool.state.content[0].text=JSON.stringify(value);
   return run([{...assistant(),content:[tool]}])[0].parts[0];
 };
 const ok=projectSyntax({valid:true,exitCode:0});
 assert.equal(ok.state.status,"completed");
 assert.deepEqual(ok.state.metadata.syntaxCheck,{valid:true,exitCode:0});
 const invalid=projectSyntax({valid:false,exitCode:1,line:9});
 assert.equal(invalid.state.status,"error");
 assert.deepEqual(invalid.state.metadata.syntaxCheck,{valid:false,exitCode:1,line:9});
 for(const bad of [{valid:true,exitCode:1},{valid:true,exitCode:0,line:9},{valid:false,exitCode:1,line:-1},{valid:true,exitCode:0,path:"private.js"},{code:"syntax-check-unavailable"}]){
   const display=projectSyntax(bad);
   assert.equal(display.state.status,"unverified");
   assert.deepEqual(display.state.metadata.syntaxCheck,{});
   assert.doesNotMatch(JSON.stringify(display),/private.js/);
 }
});

test("developer checks retain only verified counts, versions and known missing states",()=>{
 const outcome={node:{available:true,version:"v24.22.3"},package:{available:false,reason:"missing"},typescript:{available:true,compilerOptionCount:3,strict:true,noEmit:true,extendsConfigured:false}};
 const tool={...completed(),executed:false,name:"paasta_scope_developer_checks",state:{status:"completed",input:{},content:[{type:"text",text:JSON.stringify(outcome)}]}};
 const display=()=>run([{...assistant(),content:[tool]}])[0].parts[0];
 assert.equal(display().state.status,"completed");
 assert.deepEqual(display().state.metadata.developerChecks,outcome);
 tool.state.content[0].text=JSON.stringify({...outcome,node:{...outcome.node,path:"PRIVATE_PATH"}});
 assert.equal(display().state.status,"unverified");
 assert.doesNotMatch(JSON.stringify(display()),/PRIVATE_PATH/);
});

test("typed native model unavailability survives projection without upstream message or body",()=>{
 const err={type:"provider.invalid-request",status:404,message:"PRIVATE_MSG",response:{body:JSON.stringify({error:{code:"provider_model_unavailable",message:"PRIVATE_BODY"}})}};
 const frame=error=>run([plain(),{...assistant(),error}]).at(-1).info.error;
 assert.deepEqual(frame(err),{name:"VerifiedProviderError",data:{statusCode:404,code:"provider_model_unavailable"}});
 assert.equal(frame({...err,status:400}).name,"ArchivedTurnError");
 assert.equal(frame({...err,response:{body:"provider_model_unavailable"}}).name,"ArchivedTurnError");
 assert.equal(frame({...err,type:"tool.error"}).name,"ArchivedTurnError");
 assert.doesNotMatch(JSON.stringify(frame(err)),/PRIVATE/);
});

test("completed workspace inspection and inventory project only safe counts and partial outcomes",()=>{
 const make=(name,value)=>run([{...assistant(),content:[{...completed(),executed:false,name,state:{status:"completed",input:{},content:[{type:"text",text:JSON.stringify(value)}]}}]}])[0].parts[0];
 const inventory=make("paasta_scope_workspace_inventory",{entries:[{path:"private/file.mjs",kind:"file"},{path:"private",kind:"directory"}],limited:true});
 assert.equal(inventory.state.status,"completed");
 assert.deepEqual(inventory.state.metadata.workspaceSummary,{files:1,directories:1,limited:true});
 const inspection=make("paasta_scope_project_inspection",{operation:"read_ranges",results:[{path:"private/file.mjs",lines:[{line:1,text:"SECRET_FIXTURE"}]},{error:"unavailable"}]});
 assert.equal(inspection.state.status,"completed");
 assert.deepEqual(inspection.state.metadata.workspaceSummary,{operation:"read_ranges",checked:1,failed:1});
 assert.doesNotMatch(JSON.stringify({inspection,inventory}),/private|SECRET_FIXTURE/);
 assert.equal(make("paasta_scope_project_inspection",{operation:"find_text",results:[{error:"unavailable"}]}).state.status,"error");
 assert.equal(make("paasta_scope_workspace_inventory",{entries:[{path:"../unsafe",kind:"file"}],limited:false}).state.status,"unverified");
});

test("project inspection receipts count scoped errors without exposing path, error code or file contents",()=>{
 const make=results=>run([{...assistant(),content:[{...completed(),executed:false,name:"paasta_scope_project_inspection",
  state:{status:"completed",input:{},content:[{type:"text",text:JSON.stringify({operation:"read_ranges",results})}]}}]}])[0].parts[0];
 const scoped=make([{path:"docs/guide.md",lines:[{line:1,text:"BODY_FIXTURE"}]},
  {path:"fixtures/caf\u00e9.log",error:"non-text"},{path:"fixtures/missing.js",error:"not-available"},{error:"unavailable"}]);
 assert.equal(scoped.state.status,"completed");
 assert.deepEqual(scoped.state.metadata.workspaceSummary,{operation:"read_ranges",checked:1,failed:3});
 assert.equal(scoped.state.output,"");
 assert.doesNotMatch(JSON.stringify(scoped),/fixtures|docs|BODY_FIXTURE|caf|non-text|not-available/);
 const failedOnly=make([{path:"fixtures/caf\u00e9.log",error:"non-text"}]);
 assert.equal(failedOnly.state.status,"error");
 assert.deepEqual(failedOnly.state.metadata.workspaceSummary,{operation:"read_ranges",checked:0,failed:1});
 for(const entry of [{path:"../bad.log"},{path:"/absolute.log"},{path:"a\\b.log"},{path:"C:/file.log"},
  {path:"./file.log"},{path:".hidden/file.log"},{path:"notes/"+("z".repeat(181))},{path:"a/file\n.log"},
  {path:"a/file\u202e.log"},{path:null},{other:"field"},{path:"file.log",extra:"field"}]){
   const bad=make([{error:"unavailable",...entry}]);
   assert.equal(bad.state.status,"unverified",JSON.stringify(entry));
   assert.deepEqual(bad.state.metadata.workspaceSummary,{});
   assert.equal(bad.state.output,"");
 }
});

test("native backend preview exposes only typed readiness and no paths, arguments or reasoning",()=>{
 const tool=payload=>({...completed(),executed:false,name:"paasta_scope_backend_preview",
   state:{status:"completed",input:{},content:[{type:"text",text:JSON.stringify(payload)}]}});
 const display=run([plain(),{...assistant(),content:[{type:"reasoning",text:"PRIVATE_REASON"},tool({code:"backend-preview-visible"})]}])[1].parts[0];
 assert.equal(display.projectionOnly,true);
 assert.equal(display.state.status,"completed");
 assert.deepEqual(display.state.metadata,{backendPreview:{code:"backend-preview-visible"}});
 const malformed=run([{...assistant(),content:[tool({code:"backend-preview-visible",secret:"PRIVATE"})]}])[0].parts[0];
 assert.equal(malformed.state.status,"unverified");
 assert.deepEqual(malformed.state.metadata,{backendPreview:{code:"backend-preview-unavailable"}});
 assert.doesNotMatch(JSON.stringify({display,malformed}),/PRIVATE|http|server\.py/);
});

test("local dispatch rejection is distinct from a provider error",()=>{
 const response={body:JSON.stringify({error:{code:"engine_dispatch_not_authorized",message:"PRIVATE"}})};
 const display=run([{...assistant(),error:{type:"provider.invalid-request",status:400,response}}])[0].info.error;
 assert.deepEqual(display,{name:"LocalDispatchError",data:{statusCode:400,code:"engine_dispatch_not_authorized"}});
});
