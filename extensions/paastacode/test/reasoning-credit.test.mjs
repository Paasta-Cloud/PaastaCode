import test from "node:test";
import assert from "node:assert/strict";
import {reasoningCost,reasoningSamples} from "../web/reasoning-control.js";

test("reasoning uses the existing effective output tariff without adding another subscription surcharge",()=>{
 const id="a",model={id,input_toman_per_million:"220000",output_toman_per_million:"880000"};
 assert.equal(reasoningCost(model,{mode:"subscription",weights:{a:1.43}},2_500),2.2);
 assert.equal(reasoningCost(model,{mode:"payg"},2_500),2200);
 assert.equal(reasoningCost(model,{mode:"subscription",weights:{}},2_500),null);
 assert.equal(reasoningCost({...model,output_toman_per_million:null},{mode:"payg"},2_500),null);
 assert.equal(reasoningCost({...model,output_toman_per_million:0},{mode:"payg"},2_500),0);
 assert.equal(reasoningCost(model,{mode:"payg"},-500),null);
});
test("measured reasoning is grouped per verified model and effort and uses one engine step",()=>{
 const entry=(id,effort,count,extras={},parts=[{type:"step-finish",tokens:{reasoning:count}}])=>({
  info:{role:"assistant",modelID:id,providerID:"paasta",variant:effort,time:{completed:10},tokens:{reasoning:99},...extras},parts});
 const m=reasoningSamples([entry("a","paasta-effort-low",30),entry("a","paasta-effort-high",90),
 entry("b","paasta-effort-high",100),entry("a","paasta-effort-low",40),
 entry("a","paasta-effort-low",55,{summary:true}),entry("a","paasta-effort-high",0),
 entry("a","paasta-effort-high",95,{time:{}}),entry("a","mismatch",73),
 entry("a",undefined,0),entry("a","paasta-effort-medium",0,{providerID:"fixture"})]);
 assert.deepEqual([...m],[['["a","low"]',40],['["a","high"]',90],['["b","high"]',100]]);
});
