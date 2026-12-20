import test from "node:test";
import assert from "node:assert/strict";
import {adaptPaastaPageSlotFix,registerPaastaNativePageSlots} from "./apply-paasta-native-pages-slot-fix.mjs";
const kernel="    reg_slots!(\r\n        crate::shell::view::sidebar::SIDEBAR_LIVE,\r\n    );\r\n";
const regions="static PAASTA_PAGE: Slot<Page> = Slot::new();\r\nstatic PAASTA_USAGE_CONTROLLER: Slot<Option<Controller>> = Slot::new();\r\n";
test("slots read on first click must be present in kernel registration",()=>{
  const result=registerPaastaNativePageSlots(kernel,regions);
  for(const slot of ["PAASTA_PAGE","PAASTA_USAGE_CONTROLLER"]){
    assert.match(result.kernel,new RegExp("crate::shell::view::regions::"+slot+","));
    assert.match(result.regions,new RegExp("pub\\(crate\\) static "+slot+":"));
  }
  assert(!/(?<!\r)\n/.test(result.kernel));
  assert.throws(()=>registerPaastaNativePageSlots(result.kernel,result.regions),/Unexpected/);
  assert.throws(()=>registerPaastaNativePageSlots(kernel,""),/Unexpected/);
  assert.throws(()=>registerPaastaNativePageSlots("",regions),/Unexpected/);
});
test("exact isolated checkout registration fix dry run",{skip:!process.env.PAASTA_SLOT_FIX_STAGE},async()=>{
  assert.equal((await adaptPaastaPageSlotFix(process.env.PAASTA_SLOT_FIX_STAGE)).applied,false);
});

