import test from 'node:test';
import assert from 'node:assert/strict';
import {readRuneHubResources} from '../src/rune-hub-resources.mjs';

const id='11111111-2222-3333-4444-555555555555';
const id2='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const current=()=>true;
test('Studio returns actual saved-project metadata only',async()=>{
 const payload=await readRuneHubResources({area:'studio',current,readStudioProjects:async()=>({revision:2,projects:[
  {id,kind:'image',title:'کاور فارسی',prompt:'private prompt',params:{private:'private'},model:'private model'},
  {id:id2,kind:'video',title:'api key: private'},
  {id,kind:'video',title:'duplicate'}
 ]}),readTeamTemplates:()=>assert.fail('wrong store')});
 assert.deepEqual(payload,{state:'ready',area:'studio',source:'account-local-stored-projects',projects:[
  {id,kind:'image',title:'کاور فارسی'},{id:id2,kind:'video',title:null}
 ]});
});
test('Teams preserves distinct agent and MCP roles but excludes all executable content',async()=>{
 const payload=await readRuneHubResources({area:'teams',current,readTeamTemplates:()=>({templates:[
  {id,name:'تحریریه',mode:'sequence',updated:1000,model:'x',members:[
   {role:'ویرایشگر',task:'secret task',output:'private output'},
   {kind:'mcp',role:'انتشار',connector:'telegram',action:'send',args:{destination:'private',token:'hidden'}}
  ]}
 ]})});
 assert.deepEqual(payload,{state:'ready',area:'teams',source:'account-local-saved-templates',templates:[
  {id,name:'تحریریه',mode:'sequence',updatedAt:1000,members:[{kind:'agent',role:'ویرایشگر'},{kind:'mcp',role:'انتشار'}]}
 ]});
});
test('rejects unknown areas, unavailable accounts, owner changes, and malformed reader envelopes',async()=>{
 const never=()=>assert.fail('must not read any store');
 assert.deepEqual(await readRuneHubResources({area:'combined',current,readStudioProjects:never,readTeamTemplates:never}),{state:'unavailable'});
 assert.deepEqual(await readRuneHubResources({area:'studio',current:()=>false,readStudioProjects:never}),{state:'account-unavailable'});
 let valid=true;
 assert.deepEqual(await readRuneHubResources({area:'teams',current:()=>valid,readTeamTemplates:async()=>{
  valid=false;return {templates:[]};
 }}),{state:'account-changed'});
 assert.deepEqual(await readRuneHubResources({area:'teams',current,readTeamTemplates:()=>({projects:[]})}),{state:'unavailable'});
 assert.deepEqual(await readRuneHubResources({area:'teams',current,readTeamTemplates:()=>({templates:[]})}),{
  state:'ready',area:'teams',source:'account-local-saved-templates',templates:[]
 });
});
