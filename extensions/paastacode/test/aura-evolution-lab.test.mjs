import test from "node:test";
import assert from "node:assert/strict";
import {evolutionDataset,runEvolutionLab} from "../src/aura-evolution-lab.mjs";
import {labFixtures,verifyFixture} from "../src/aura-evolution-dataset.mjs";
test("60 isolated paired fixtures compare exact evidence, without production claim",{timeout:45000},async()=>{
  const report=await runEvolutionLab();
  assert.equal(evolutionDataset.tasks,60);
  assert.equal(report.pairs,60);
  assert.equal(report.peakWorkers,4);
  assert.equal(report.baseline.verified,60);
  assert.equal(report.candidate.verified,60);
  assert.equal(report.candidate.modelTokens,null);
  assert.equal(report.candidate.cost,null);
  assert.ok(report.candidate.outputBytes<report.baseline.outputBytes);
  assert.ok(report.ciOutputBytes.high<0);
  assert.equal(report.decision,"INCONCLUSIVE");
  assert.equal(report.regressions,0);
  assert.ok(report.examples.some(row=>row.order[0]==="baseline"));
  assert.ok(report.examples.some(row=>row.order[0]==="candidate"));
});
test("verifier rejects empty, forged, duplicate, stale and incomplete candidate outputs",()=>{
  const [fixture]=labFixtures();
  const ids=fixture.documents.filter(row=>fixture.requiredKeys.includes(row.key)).map(row=>row.id);
  for(const sample of [[],["fake"],[...ids,ids[0]],ids.filter(id=>!id.includes("current")),ids.slice(1)])
    assert.equal(verifyFixture(fixture,{ids:sample},"candidate").verified,false);
  assert.equal(verifyFixture(fixture,{ids},"candidate").verified,true);
});
test("Lab rejects invalid concurrency and seed, and cancellation never supplies fake metrics",async()=>{
  await assert.rejects(runEvolutionLab({concurrency:5}),/concurrency/);
  await assert.rejects(runEvolutionLab({seed:0}),/seed/);
  const controller=new AbortController();controller.abort();
  const report=await runEvolutionLab({signal:controller.signal});
  assert.equal(report.pairs,0);
  assert.equal(report.peakWorkers,0);
  assert.equal(report.baseline.successRate,null);
  assert.equal(report.candidate.outputBytes,null);
  assert.equal(report.reason,"cancelled");
});
test("Live cancellation stops workers and no pairs get reissued",async()=>{
  const controller=new AbortController();
  const pending=runEvolutionLab({signal:controller.signal,concurrency:2});
  setTimeout(()=>controller.abort(),40);
  const report=await pending;
  assert.equal(report.aborted,true);
  assert.ok(report.scheduledPairs<60);
  assert.ok(report.peakWorkers<=2);
});
