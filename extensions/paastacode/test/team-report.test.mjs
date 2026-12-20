import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listTeams} from '../src/agent-teams.mjs';
import {synthesizeTeamReport} from '../src/team-report.mjs';
test('generic team coordination uses existing result metadata, never another model',async()=>{
 const team={version:2,id:'t',members:[{phase:'complete',output:'sensitive raw data'},{phase:'unknown',output:'do not reveal'}]};
 const listed=await listTeams({parent:'p',engine:async()=>{throw Error('unexpected engine call');},records:()=>({teams:[team]})});
 assert.equal(listed.teams[0].leader.source,'local');
 assert.deepEqual(listed.teams[0].leader.facts,{total:2,complete:1,failed:1,cancelled:0,active:0,changes:0});
 assert(!listed.teams[0].leader.report.includes('sensitive raw data'));
});
test('final synthesis rejects malformed or quota-denied replies without retry',async()=>{
 const base={origin:'http://127.0.0.1:5090',key:'test',model:'test',budget:{id:'shared',limitToman:9},facts:{complete:1}};
 let calls=0;
 for(const response of [new Response(null,{status:429}),Response.json({choices:[{message:{tool_calls:[{x:1}],content:'check'}}]}),Response.json({choices:[{message:{content:'{"unsafe":true}'}}]})]){
  await assert.rejects(synthesizeTeamReport({...base,fetcher:async()=>{calls++;return response}}));
 }
 assert.equal(calls,3);
});
