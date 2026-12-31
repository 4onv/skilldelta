import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareSettings } from '../src/settings.mjs';

const saved = { schemaVersion: 1, mode: 'live', results: [], model: 'hidden-model',
  settings: { maxOutputTokens: 4096, timeoutMs: 120000 } };

test('an omitted chat adapter uses the live defaults', () => {
  assert.ok(compareSettings(saved, { model: saved.model }).match);
});
test('report changed keys without exposing values', () => {
  const diff = compareSettings(saved, { model: 'private-id', adapter: 'skilldelta-http-v1', maxOutputTokens: 8192, timeoutMs: 2000 });
  assert.deepEqual(diff.changed, ['model', 'adapter', 'maxOutputTokens', 'timeoutMs']);
  assert.doesNotMatch(JSON.stringify(diff), /hidden-model|private-id/);
});
test('do not accept demo or missing settings', () => {
  for (const patch of [{mode:'demo'}, {settings:{}}, {settings:{...saved.settings, adapter:'unknown'}}, {model:null}]) {
    assert.throws(() => compareSettings({...saved,...patch}, {model:'ok'}), /live SkillDelta/);
  }
});
test('missing current model and invalid overrides fail', () => {
  assert.throws(() => compareSettings(saved, {}));
  assert.throws(() => compareSettings(saved, {model:'abc',timeoutMs:-1}));
});
test('CLI reads config and applies overrides offline', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'settings-diff-'));
  writeFileSync(join(cwd,'skilldelta.config.json'),JSON.stringify({schemaVersion:1,model:saved.model}));
  writeFileSync(join(cwd,'prior.json'),JSON.stringify(saved));
  const cli = fileURLToPath(new URL('../bin/skilldelta.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath,[cli,'settings-diff','prior.json',...args],{cwd,encoding:'utf8'});
  const ok = run();
  assert.equal(ok.status,0,ok.stderr);
  assert.doesNotMatch(ok.stdout,/hidden-model/);
  const drift = run('--json','--timeout-ms','5000');
  assert.equal(drift.status,1);
  assert.deepEqual(JSON.parse(drift.stdout).changed,['timeoutMs']);
  assert.notEqual(run('--resume').status,0);
});
