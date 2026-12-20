import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const b=await chromium.launch({channel:'msedge'});
try{
 const p=await b.newPage({viewport:{width:320,height:680}});
 await p.route('https://chat.test/**',async r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/') return r.fulfill({contentType:'text/html',body:'<textarea id="prompt"></textarea><article></article><script type="module">import {setupMentions} from "/chat-mentions.js";import {renderChatMarkdown} from "/chat-format.js";setupMentions(document.querySelector("textarea"),async()=>({servers:[{name:"fake",enabled:true},{name:"disabled",enabled:false}],skills:[{name:"example",enabled:true}]}));renderChatMarkdown(document.querySelector("article"),"## Heading\\n\\n1. first\\n2. second\\n\\n> quote\\n\\n<img src=x> [bad](javascript:bad) [good](https://openai.com)");</script>'});
  return r.fulfill({contentType:'text/javascript',body:await readFile(new URL('../web'+path,import.meta.url))});
 });
 await p.goto('https://chat.test/');
 assert.equal(await p.locator('article h2').textContent(),'Heading');
 assert.equal(await p.locator('article li').count(),2);
 assert.equal(await p.locator('article img').count(),0);
 assert.equal(await p.locator('article a').count(),1);
 await p.locator('#prompt').fill('@');
 await p.getByRole('option').first().waitFor();
 assert.equal(await p.getByRole('option').count(),2);
 await p.locator('#prompt').press('ArrowDown');await p.locator('#prompt').press('Enter');
 assert.equal(await p.locator('#prompt').inputValue(),'@skill:example ');
 console.log('Edge chat modules passed: 320px picker keyboard selection and safe Markdown rendering');
}finally{await b.close();}
