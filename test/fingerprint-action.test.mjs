import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const cli = fileURLToPath(new URL('../bin/skilldelta.mjs', import.meta.url));
const action = fileURLToPath(new URL('../fingerprint/check.mjs', import.meta.url));
test('fingerprint action outputs only fixed status and counts for both adapters', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'request-check-'));
  t.after(() => rm(cwd, {recursive:true, force:true}));
  const run = (...args) => execFileSync(process.execPath,[cli,...args],{cwd, encoding:'utf8'});
  run('init','project','--preset','meter-data');
  const config = join(cwd,'project','skilldelta.config.json');
  const options = JSON.parse(await readFile(config,'utf8'));
  const snapshot = join(cwd,'requests.json');
  const out = join(cwd,'out');
  async function check(code,expected) {
    await writeFile(out,'');
    const p = spawnSync(process.execPath,[action],{cwd,encoding:'utf8',env:{
      ...process.env,INPUT_CONFIG:config,INPUT_SNAPSHOT:snapshot,GITHUB_OUTPUT:out}});
    assert.equal(p.status,code,p.stderr);
    assert.equal(p.stderr,'');
    assert.equal(p.stdout.trim(),'SkillDelta request check · '+expected.join(' '));
    assert.equal(await readFile(out,'utf8'),expected.join('\n')+'\n');
  }
  for(const adapter of ['chat-completions','skilldelta-http-v1']) {
    await writeFile(config,JSON.stringify({...options,adapter}));
    const saved = JSON.parse(run('fingerprint','--config',config));
    await writeFile(snapshot,JSON.stringify(saved));
    await check(0,['status=match','added=0','removed=0','changed=0','metadata=0']);
    saved.tasks[0].id='sensitive-previous-task';
    saved.tasks[1].skill='0'.repeat(64);
    await writeFile(snapshot,JSON.stringify(saved));
    await check(1,['status=drift','added=1','removed=1','changed=1','metadata=0']);
  }
  await writeFile(config,'PRIVATE INVALID CONFIG');
  await check(2,['status=invalid']);
});
