import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyOpenCodeHistoryMigration as verify} from '../src/opencode-v2-history-migration.mjs';

const fixture = () => [{
 id:'synthetic-session', title:'private title', createdAt:1760000000000,
 messages:[
  {id:'m1', role:'user', createdAt:1760000000001, parts:[
   {id:'p1',type:'text',value:'private text'},
   {id:'p2',type:'file',value:{mime:'image/png',url:'synthetic content'}},
  ]},
  {id:'m2', role:'assistant', createdAt:1760000000002, parts:[
   {id:'p3',type:'tool',value:{name:'example',state:{status:'completed',output:'test'}}},
  ]},
 ],
}];

test('preserves transcript exactly, with counts-only summary',()=>{
 const summary=verify(fixture(),fixture());
 assert.equal(summary.verified,true);
 assert.deepEqual(summary.before,{sessions:1,messages:2,parts:3});
 assert.equal(JSON.stringify(summary).includes('private'),false);
});
test('equal aggregate counts cannot hide reordering, loss or changed content',()=>{
 const changed=fixture(), before=fixture();
 changed[0].messages[0].parts[1].value.url='different content';
 assert.equal(verify(before,changed).mismatch.partContent,1);
 changed[0].messages[0].parts.reverse();
 assert.equal(verify(before,changed).mismatch.partSequence,2);
 changed[0].messages.reverse();
 assert.equal(verify(before,changed).mismatch.messageSequence,2);
 assert.equal(verify(before,[]).mismatch.missingSessions,1);
});
test('malformed/colliding evidence fails closed',()=>{
 const bad=fixture();bad[0].messages[1].id='m1';
 assert.throws(()=>verify(fixture(),bad),TypeError);
});
