import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const block=await readFile(new URL('./stock-rune-paasta-browser-pairing-localization.patch',import.meta.url),'utf8');
const added=block.split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n');

test('only branded startup and adoption hide upstream Pairing',()=>{
 assert.match(added,/starts_with\("PaastaCode"\)/);
 assert.match(added,/cfg!\(feature = "paasta-native-brand"\) && crate::flag\("--paasta-brand"\)/);
 assert.match(added,/plugin.manifest.id != "pairing" \|\| !paasta_account_product\(\)/);
 assert.match(added,/if id == "pairing" && paasta_account_product\(\) \{\s*return;/);
 assert.doesNotMatch(added,/\/api\/pair|opencode pair|Http.FetchAsync|systemId|scheme/);
});
test('new browser and notification text is Persian; placeholders and one-time consent remain',()=>{
 assert.match(added,/"plugin\.browser\.settings\.links\.opencode": "مرورگر داخلی"/);
 assert.match(added,/"notification\.session\.error\.title": "خطای گفت‌وگو"/);
 assert.match(added,/برای اسکن دوبارهٔ کد QR/);
 assert.match(added,/\{\{expected\}\}.*\{\{served\}\}/);
 assert.match(added,/\{\{browser\}\}.*\(Allow\).*\(Always Allow\)/);
 assert.equal((added.match(/\{\{count\}\}/g)||[]).length,2);
});
