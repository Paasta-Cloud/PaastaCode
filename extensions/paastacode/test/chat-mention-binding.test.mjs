import test from "node:test";
import assert from "node:assert/strict";
import {explicitChatMentions,chatMentionBinding} from "../src/chat-mention-binding.mjs";
const manager={
  reads:0,async read(){this.reads++;return {skills:{"ui-rtl":{enabled:true,instructions:"PRIVATE_FIXTURE"},disabled:{enabled:false}},
    servers:{vibefarsi:{enabled:true,url:"https://private.example",headers:{Authorization:"SECRET"}},disabled:{enabled:false}}};},
  engineName:name=>name+"_0123abcd"
};
test("selector recognizes inline mentions and skips code, email, duplicates, and input for other chats",()=>{
  assert.deepEqual(explicitChatMentions('mail@mcp:dc\n @mcp:vibefarsi @skill:ui-rtl @mcp:vibefarsi \x60@skill:literal\x60\n\x60\x60\x60\n @mcp:ignored\n\x60\x60\x60\n @mcp:enabled'),[
    {kind:"mcp",name:"vibefarsi"},{kind:"skill",name:"ui-rtl"},{kind:"mcp",name:"enabled"}
  ]);
  assert.deepEqual(explicitChatMentions("plain message"),[]);
});
test("approved workspaces see only registered aliases, no secrets, grants or connector action",async()=>{
  assert.equal(await chatMentionBinding("plain",manager),null);
  assert.equal(manager.reads,0);
  const binding=await chatMentionBinding("@mcp:vibefarsi @skill:ui-rtl @mcp:disabled @mcp:bale",manager);
  assert.equal(binding.synthetic,true);
  assert.match(binding.text,/vibefarsi_0123abcd/);assert.match(binding.text,/skill name ui-rtl/);
  assert.equal((binding.text.match(/unavailable in this workspace/g)||[]).length,2);
  assert.doesNotMatch(binding.text,/SECRET|private.example|PRIVATE_FIXTURE/);
});

test("recognizes enabled built-in skills, while quoted Markdown and scoped opt-outs stay inactive",async()=>{
  assert.deepEqual(explicitChatMentions("> @mcp:ignored\n    @skill:ignored\n~~~js\n @skill:ignored\n~~~~\n @skill:paasta-rtl-ui"),[{kind:"skill",name:"paasta-rtl-ui"}]);
  assert.match((await chatMentionBinding("@skill:paasta-rtl-ui",manager)).text,/skill name paasta-rtl-ui/);
  const opted={...manager,read:async()=>({defaultSkillOptOut:{"paasta-rtl-ui":true}})};
  assert.match((await chatMentionBinding("@skill:paasta-rtl-ui",opted)).text,/unavailable/);
});
