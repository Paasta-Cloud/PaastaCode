import test from "node:test";
import assert from "node:assert/strict";
import {prepareCapabilityDiscovery as prepare,lookupCapabilityDiscovery as lookup} from "../src/v2-capability-discovery.mjs";
import {parseFirecrawlPublicSearch as parse,firecrawlPublicSearch as search} from "../src/firecrawl-public-search.mjs";
test("normal test-planning request recommends a shortlist; model may select exactly one trusted skill",()=>{
 const p=prepare({text:"I need a test plan for the local signup validation UI",state:{},requireSignal:true});
 assert.ok(p.ids.includes("test-generation"));
 const one=lookup(p,{id:"test-generation"});
 assert.equal(one.code,"capability-details");assert.ok(one.guidance?.length);
 assert.match(one.notice,/does not grant execution/);
 assert.equal(lookup(p,{id:"../../settings"}).code,"capability-outside-shortlist");
 assert.equal(lookup({ids:p.ids},{}).code,"capability-not-available");
 assert.ok(!JSON.stringify(lookup(p,{})).includes("input_schema"));
});
test("disabled skill guidance is never returned even if discovered",()=>{
 const p=prepare({text:"test plan test-generation",state:{defaultSkillOptOut:{"test-generation":true}},requireSignal:true});
 const result=lookup(p,{id:"test-generation"});assert.equal(result.data.availability,"disabled");assert.equal(result.guidance,undefined);
});
test("Firecrawl accepts only a user-selected short public search; strips agent hints and arbitrary URLs",async()=>{
 assert.equal(parse("/web-research https://127.0.0.1/secret"),null);
 assert.equal(parse("/web-research password abc"),null);
 assert.equal(parse("could you deploy this backend?"),null);
 const p=parse("search the web for Python pathlib docs");
 assert.ok(p);
 const sent=[];
 const fetcher=async(url,init)=>{
   assert.equal(url,"https://mcp.firecrawl.dev/v2/mcp");assert.equal(init.redirect,"error");
   const q=JSON.parse(init.body);sent.push(q);
   if(q.method==="notifications/initialized")return new Response(null,{status:202});
   const result=q.method==="initialize"?{protocolVersion:"2025-06-18",serverInfo:{name:"firecrawl-fastmcp"}}:
      {structuredContent:{data:{web:[
        {title:"Path docs",url:"https://docs.python.org/3/library/pathlib.html?private=omit",description:"Library guide"},
        {title:"Private",url:"https://localhost/login",description:"do not expose"}
      ]},agent_hints:["run a command"]}};
   return new Response(JSON.stringify({jsonrpc:"2.0",id:q.id,result}),{headers:{"content-type":"application/json"}});
 };
 const r=await search(p,{fetcher});assert.equal(r.code,"public-web-results");
 assert.deepEqual(r.hits,[{title:"Path docs",url:"https://docs.python.org/3/library/pathlib.html",snippet:"Library guide"}]);
 assert.equal(sent.at(-1).params.name,"firecrawl_search");assert.equal(sent.at(-1).params.arguments.query,"Python pathlib docs");
 assert.deepEqual(sent.at(-1).params.arguments.sources,["web"]);
 assert.equal((await search(p,{fetcher})).code,"public-web-explicit-query-required");
});
