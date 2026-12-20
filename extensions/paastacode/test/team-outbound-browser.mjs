import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const b=await chromium.launch({channel:'msedge'});
try{
 const p=await b.newPage({viewport:{width:320,height:680}});
 p.on('pageerror',err=>console.error(err.stack));
 await p.route('https://teams.test/**',async r=>{
  const path=new URL(r.request().url()).pathname;
  if(path!=='/')return r.fulfill({contentType:'text/javascript',body:await readFile(new URL('../web'+path,import.meta.url))});
  return r.fulfill({contentType:'text/html',body:`<div id="agent-team-links"></div><div id="agent-team-templates"></div><main id="conversation"></main><form id="composer"><textarea id="prompt"></textarea><div class="composer-tools"></div></form><script type=module>
   import {agentTeamsUI} from '/agent-teams.js';
   window.approvals=[];
   const approval={id:'a',kind:'mcp',phase:'approval',role:'Outbound',stepId:'step',reviewKey:'key',action:'send',connector:'telegram',args:{destination:'exact',text:'<img src=x onerror=alert(1)> literal'}};
   agentTeamsUI({getView:()=>({id:'s',model:'fake',draft:''}),api:async(path,method,payload)=>{
    if(path==='teams/approve'){approvals.push(payload);approval.phase='unknown';return {};}
    if(path.startsWith('teams?'))return {teams:[{id:'t',name:'Workflow',members:[approval]}]};
    if(path==='integrations')return {servers:[{type:'messenger',name:'telegram',enabled:true,hasSecrets:true,destinations:['exact'],capabilities:['send']},{type:'messenger',name:'eitaa',enabled:true,hasSecrets:true,destinations:['unverified'],capabilities:[]}]};
    return {templates:[]};
   }});
  </script>`});
 });
 await p.goto('https://teams.test/');
 await p.locator('.agent-team-open').click();
 await p.locator("[data-team-advanced] > summary").click();
 await p.locator('.team-member-toggle').first().click();
 await p.locator('[data-role-kind]').first().selectOption('mcp');
 assert.equal(await p.locator('[data-role-connector] option[value=eitaa]').count(),0);
 await p.locator('[data-role-connector] select').first().selectOption('telegram');
 await p.locator('[data-role-action] select').first().selectOption('send');
 await p.locator('[data-role-destination] select').first().selectOption('exact');
 assert.ok(await p.locator('[data-role-text] textarea').first().isVisible());
 await p.locator('.team-view-tabs button:last-child, [data-team-history]:visible').first().click();
 const review=p.locator('.team-outbound-review');await review.waitFor();
 assert.equal(await review.locator('img').count(),0);
 assert.match(await review.textContent(),/<img src=x/);
 assert.equal(await p.evaluate(()=>approvals.length),0);
 await review.locator('button').click();
 await p.locator('.team-outbound-warning').waitFor();
 assert.deepEqual(await p.evaluate(()=>approvals),[{id:'s',teamId:'t',stepId:'step',reviewKey:'key'}]);
 console.log('Edge mock outbound passed, exact plain text, no auto approval, unknown non-retry, unavailable connector omitted');
}finally{await b.close();}

