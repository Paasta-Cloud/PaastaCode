import test from "node:test";
import assert from "node:assert/strict";
import {analyzeBitmap,validateVisualEvidence,label} from "../src/desktop-visual-evidence.cjs";
const rgba=(r,g,b)=>[b,g,r,255];
test("pixel evidence quantifies last rendered viewport without retaining pixels",()=>{
 const dark=analyzeBitmap(Buffer.from(Array.from({length:9},()=>rgba(10,12,17)).flat()),{width:3,height:3});
 assert.equal(dark.mostlyDark,true);assert.equal(dark.likelyUniform,true);
 assert.equal(dark.regions.length,9);assert.equal(dark.regions[0].edgeDensityPct,0);
 const mixed=analyzeBitmap(Buffer.from(Array.from({length:9},(_,i)=>i%3===0?rgba(24,22,18):rgba(240,150,90)).flat()),{width:3,height:3});
 assert(!mixed.mostlyDark&&!mixed.likelyUniform);assert(mixed.regions.some(r=>r.edgeDensityPct>0));
 assert.equal(mixed.dominantColorApprox[0]>mixed.dominantColorApprox[2],true,"BGRA is converted to RGB");
 assert.throws(()=>analyzeBitmap(Buffer.alloc(40),{width:3,height:3}));
});
test("visual evidence allowlists measurements and redacts private-looking labels",()=>{
 const pixels=analyzeBitmap(Buffer.from(Array.from({length:9},()=>rgba(32,32,32)).flat()),{width:3,height:3});
 const summary=validateVisualEvidence({pixels:{...pixels,image:"base64"},raw:"fixture-private",
  layout:{viewport:{width:400,height:300},horizontalOverflowPx:0,value:"no",
  controls:[{role:"h1",label:"Dashboard",x:0,y:0,width:20,height:30,image:"dontkeep"},{role:"a",label:"private@example.test",x:0,y:0,width:20,height:30}]}});
 assert.deepEqual(summary.layout.controls,[{role:"h1",label:"Dashboard",x:0,y:0,width:20,height:30}]);
 assert.doesNotMatch(JSON.stringify(summary),/base64|fixture-private|dontkeep|example.test/);
 assert.equal(validateVisualEvidence({pixels,layout:{viewport:{width:400,height:300},horizontalOverflowPx:"0"}}),null);
 assert.equal(label("token "+String.fromCodePoint(1777,1778,1779,1780,1781)),"");
});
