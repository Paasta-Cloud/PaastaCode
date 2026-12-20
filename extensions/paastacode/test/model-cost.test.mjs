import {test} from "node:test";
import assert from "node:assert/strict";
import {costRate,costCount,estimateModelCost,estimateTextTokens} from "../web/model-cost.js";
test("separately multiplies per one million token rates and number of runs",()=>{
  assert.deepEqual(estimateModelCost({input:123,output:432},{input:2_000_000,output:500_000,runs:3}),{input:738,output:648,total:1386});
});
test("zero rates remain free but missing or invalid never turn into zero",()=>{
  for(const bad of [""," ","NaN","-1","null","0x99","Infinity","1,200",null,undefined])assert.equal(costRate(bad),null);
  assert.equal(costRate("0"),0);
  assert.equal(costRate("1e-7"),.0000001);
  assert.deepEqual(estimateModelCost({input:0,output:null},{input:100,output:100,runs:1}),{input:0,output:null,total:null});
  assert.deepEqual(estimateModelCost({input:null,output:0},{input:0,output:99,runs:1}),{input:0,output:0,total:0});
  assert.deepEqual(estimateModelCost({input:0,output:0},{input:50,output:50,runs:1}),{input:0,output:0,total:0});
});
test("counts must be bounded and exact; invalid and overflowing totals remain unknown",()=>{
  assert.equal(costCount("",100),null);
  assert.equal(costCount("2.2",100),null);
  assert.equal(costCount("101",100),null);
  assert.equal(costCount("0",100),0);
  assert.deepEqual(estimateModelCost({input:100,output:200},{input:90,output:50,runs:0}),{input:null,output:null,total:null});
  assert.deepEqual(estimateModelCost({input:1e308,output:1e308},{input:2e6,output:2e6,runs:5}),{input:null,output:null,total:null});
});

test("local heuristic handles Persian, English, mixed text, code and empty input",()=>{
 assert.equal(estimateTextTokens("  \n "),0);
 assert.equal(estimateTextTokens("سلام"),2);
 assert.equal(estimateTextTokens("abcdefgh"),2);
 assert(estimateTextTokens("سلام hello")>=4);
 assert(estimateTextTokens("const a = [1, 2];")>estimateTextTokens("const a"));
 assert(estimateTextTokens("🙂")>=2);
});

test("cached tokens replace normal input rather than adding to it",()=>{
  assert.deepEqual(estimateModelCost({input:220,cache:22,output:880},{input:1_000_000,cached:500_000,output:100_000,runs:2}),{input:242,output:176,total:418});
  assert.equal(estimateModelCost({input:220,cache:null,output:880},{input:100,cached:50,output:10,runs:1}).total,null);
  assert.equal(estimateModelCost({input:220,cache:22,output:880},{input:100,cached:101,output:10,runs:1}).total,null);
});
