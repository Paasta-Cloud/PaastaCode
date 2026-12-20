import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('both Help menus share verified PaastaCode docs without upstream links', async () => {
  const patch = await readFile(new URL('./stock-rune-paasta-help-localization.patch', import.meta.url), 'utf8');
  const added = patch.split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++')).join('\n');
  assert.match(added, /PAASTA_DOCS_URL: &str = "https:\/\/paasta\.cloud\/docs\/paastacode"/);
  assert.equal((added.match(/Act::Open\(PAASTA_DOCS_URL\)/g) || []).length, 2);
  assert.doesNotMatch(added, /opencode\.ai|discord\.com|github\.com\/anomalyco|license|provider\.connect|model\.presets/i);
  assert.match(added, /"desktop\.menu\.documentation": "مستندات پاستاکد"/);
  assert.match(added, /"desktop\.menu\.help": "راهنما"/);
  assert.doesNotMatch(patch.split('\n').filter(line => /^-(?!-)/.test(line)).join('\n'), /Act::ExportLogs|Act::CheckForUpdates/);
});
