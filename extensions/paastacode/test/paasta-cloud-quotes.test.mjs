import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {quoteDomain,paastaCloudDomainQuoteTool} from "../src/paasta-cloud-quotes.mjs";

const official={domain:"example.com",operation:"register",years:1,priceToman:250000,available:true,prices:{"1":250000}};
test("official registration quote sends exactly one GET and returns only the approved read-only fields",async()=>{
 const seen=[];
 const server=createServer(async(req,res)=>{
  let body="";
  for await(const chunk of req)body+=chunk;
  seen.push({method:req.method,url:req.url,body});
  res.setHeader("Content-Type","application/json");
  res.end(JSON.stringify({...official,internal:"private fixture"}));
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 try{
  const request=async(path,options)=>(await fetch("http://127.0.0.1:"+server.address().port+path,options)).json();
  assert.deepEqual(await quoteDomain(request,{domain:"Example.COM"}),{domain:"example.com",operation:"register",years:1,priceToman:250000,available:true});
  assert.deepEqual(seen,[{method:"GET",url:"/api/domain-registration/search?domain=example.com&operation=register&years=1",body:""}]);
  assert.equal(paastaCloudDomainQuoteTool.annotations.readOnlyHint,true);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test("no mutation, alternate operation, raw errors or mismatching term can be accepted",async()=>{
 for(const args of [null,{domain:"https://example.com"},{domain:"user@example.com"},{domain:"example.com?x=y"},{domain:"example.com\n"},{domain:"exa\u200bmple.com"},{domain:"example.com."},{domain:"-bad.com"},{domain:"127.0.0.1"},{domain:"a".repeat(64)+".com"},{domain:"a.com",years:11},{domain:"a.com",years:"1"},{domain:"a.com",operation:"transfer"},{domain:"a.com",approved:true}]){
  await assert.rejects(quoteDomain(()=>assert.fail("invalid inputs must not perform an HTTP request"),args),/only|Enter/);
 }
 for(const change of [{domain:"different.com"},{operation:"renew"},{years:2},{priceToman:undefined},{priceToman:"250000"},{priceToman:0},{available:null},{prices:{"1":260000}}])
  await assert.rejects(quoteDomain(async()=>({...official,...change}),{domain:"example.com"}),/matching official price/);
 await assert.rejects(quoteDomain(async()=>{throw Error("private fixture")},{domain:"example.com"}),error=>!error.message.includes("private fixture"));
 const result=await quoteDomain(async(path,{method})=>{
  assert.equal(method,"GET");assert.match(path,/years=10$/);
  return {...official,years:10,available:false,priceToman:2500000,prices:{"10":2500000}};
 },{domain:"example.com",years:10});
 assert.equal(result.priceToman,2500000);assert.equal(result.available,false);
});
