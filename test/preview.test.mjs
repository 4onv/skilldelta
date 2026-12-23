import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCodexWorker } from '../src/codex-worker.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
function invoke(...args) {
  return spawnSync(process.execPath, ['bin/skilldelta.mjs','preview',
    '--suite','examples/meter-data/suite.json','--skill','examples/meter-data/SKILL.md',...args],
    { cwd: root, encoding:'utf8', env:{...process.env, SKILLDELTA_API_KEY:'PRIVATE_KEY_SENTINEL'} });
}
function preview(...args) {
  const result = invoke(...args);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout,/PRIVATE_KEY_SENTINEL|testSource|testFile|checks\.mjs|node:assert/);
  return JSON.parse(result.stdout);
}

test('offline chat preview isolates skill instructions and marks a missing model', () => {
  const p = preview('--task','power-sum','--max-output-tokens','512');
  assert.equal(p.modelPlaceholder,true);
  assert.equal(p.skill.max_tokens,512);
  assert.deepEqual(p.baseline.messages[1],p.skill.messages[1]);
  assert.match(p.skill.messages[1].content,/sumPower/);
  assert.doesNotMatch(p.baseline.messages[0].content,/Additional skill/);
  assert.match(p.skill.messages[0].content,/Additional skill instructions:/);
});

test('preview requires a known task and rejects run-only settings', () => {
  for (const args of [[],['--task','missing'],['--task','power-sum','--resume'],
    ['--task','power-sum','--max-output-tokens','0']]) {
    const r = invoke(...args);
    assert.notEqual(r.status,0);
    assert.equal(r.stdout,'');
  }
});

test('both meter task previews round-trip through the HTTP worker with a simulated Codex process', async t => {
  const dir = await mkdtemp(join(tmpdir(),'preview-worker-'));
  t.after(() => rm(dir,{recursive:true,force:true,maxRetries:4}));
  const executable = join(dir,'stub.mjs');
  await writeFile(executable, `
    import { readFileSync, writeFileSync } from 'node:fs';
    const args = process.argv.slice(2);
    if (args[0] === '--version') { console.log('codex-cli 0.167.2'); process.exit(0); }
    const prompt = readFileSync(0,'utf8');
    const variant = prompt.includes('Additional skill instructions:') ? 'skill' : 'baseline';
    writeFileSync(args[args.indexOf('--output-last-message')+1],
      JSON.stringify({files:{'solution.mjs':'// '+variant}}));
  `);
  const worker = await createCodexWorker({model:'synthetic',executable});
  try {
    await new Promise(resolve => worker.server.listen(0,'127.0.0.1',resolve));
    for (const id of ['meter-windows','power-sum']) {
      const p = preview('--task',id,'--model',worker.label,'--adapter','skilldelta-http-v1','--json');
      assert.equal(p.modelPlaceholder,false);
      assert.equal(p.baseline.skill,null);
      assert.deepEqual(p.skill.task,p.baseline.task);
      assert.equal(p.skill.task.id,id);
      for (const variant of ['baseline','skill']) {
        const r = await fetch('http://127.0.0.1:'+worker.server.address().port+'/evaluate',
          {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(p[variant])});
        assert.equal(r.status,200);
        assert.equal((await r.json()).files['solution.mjs'],'// '+variant);
      }
    }
  } finally { await worker.close(); }
});
