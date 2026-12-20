import test from "node:test";
import assert from "node:assert/strict";
import {adaptStockPicker} from "./apply-paasta-model-empty.mjs";

const source=`impl PickerHost for App {
    fn picker_model_actions(&self) -> Vec<ModelAction> {
        vec![ModelAction::Connect, ModelAction::Manage]
    }
    fn picker_open_unpaid(&mut self, tx: &mut Tx) -> bool {
        crate::connect::open_unpaid(self, tx);
        true
    }
}`;
test("empty Paasta catalog refreshes but returns before stock no-paid-provider popup",()=>{
 const patched=adaptStockPicker(source);
 assert.match(patched,/if crate::paasta_brand::enabled\(\)/);
 assert.match(patched,/self.picker_model_opening\(tx\);/);
 assert.match(patched,/No Paasta models available/);
 assert.match(patched,/status_toast::say\(self, title, detail\);\s+return true;\s+\}\s+crate::connect::open_unpaid/);
});
test("actual free Paasta models are retained and ordinary upstream builds still open stock provider options",()=>{
 const patched=adaptStockPicker(source);
 assert.match(patched,/if !self.composer_ext.pickers.catalog.models.is_empty\(\) \{ return false; \}/);
 assert.match(patched,/if crate::paasta_brand::enabled\(\) \{ return Vec::new\(\); \}\s+vec!\[ModelAction::Connect, ModelAction::Manage\]/);
});
test("future unknown upstream source is rejected",()=>{
 assert.throws(()=>adaptStockPicker(source.replace("crate::connect::open_unpaid","other")),/anchor changed/);
});
