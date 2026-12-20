import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const patch = await readFile(new URL('./stock-rune-paasta-updater-gate.patch', import.meta.url), 'utf8');
const added = patch.split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++')).map(line => line.slice(1)).join('\n');

test('branded product identity fences upstream service, helper and installer while stock logic stays intact', () => {
  assert.match(added, /starts_with\("PaastaCode"\)/);
  assert.match(added, /cfg!\(feature = "paasta-native-brand"\) && crate::flag\("--paasta-brand"\)/);
  assert.match(added, /if crate::registered_config\(\).is_some_and\(\|cfg\| \(cfg.distribution_disabled\)\(\)\) \{\s*return HostGate::DownstreamDistribution/);
  assert.match(added, /distribution_disabled: product_updates_disabled/);
  assert.match(added, /if super::product_updates_disabled\(\) \{ return; \}/);
  assert.doesNotMatch(added, /https?:\/\/|publisher|certificate|license/i);
});

test('branded update UI shows localized availability without upstream plugin startup or deep dispatch', () => {
  assert.match(added, /found.retain\(\|plugin\| plugin.manifest.id != "updater"\)/);
  assert.match(added, /id == "updater" && crate::updater::product_updates_disabled/);
  assert.match(added, /"updater.check" && crate::updater::product_updates_disabled/g);
  assert.match(added, /settings-paasta-updates/);
  assert.match(added, /به‌روزرسانی داخل برنامه هنوز در دسترس نیست/);
  assert.match(added, /In-app updates are not available yet/);
  assert.match(added, /if product_updates_disabled\(\) \{ return false; \}/);
});
