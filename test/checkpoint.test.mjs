import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadSuite, loadSkill } from '../src/config.mjs';
import { previewBatch, previewResume, runEvaluation } from '../src/runner.mjs';
import { openRunDirectory, readCheckpoint, atomicJson } from '../src/checkpoint.mjs';
import { renderReport, renderBadge } from '../src/report.mjs';
import { generate } from '../src/provider.mjs';
import { command } from '../src/execute.mjs';
import { fileURLToPath } from 'node:url';

const suite = { name: 'Mock suite', sha256: 'suite', tasks: [{ id: 'a', title: 'Task A', prompt: 'Implement A', editableFiles: ['a.mjs'], starter: {}, testSource: 'HIDDEN_TEST', testSha256: 'test', timeoutMs: 1000 }] };
const base = { suite, skill: { name: 'skill', text: 'PRIVATE_SKILL', sha256: 'skill' }, model: 'mock', endpoint: 'https://model.example/v1', key: 'PRIVATE_KEY', image: 'sha256:image', trials: 2,
  generateFn: async () => ({ files: { 'a.mjs': 'PRIVATE_CODE' }, inputTokens: 4, outputTokens: 2 }), checkFn: async () => ({ passed: true, status: 'passed' }) };
async function partial(completed = 1) {
  const controller = new AbortController();
  let count = 0;
  return runEvaluation({ ...base, signal: controller.signal, onProgress: row => { if (row.phase === 'complete' && ++count === completed) controller.abort(); } });
}

test('checkpoint resume preserves run identity, order and completed outcomes without repeated calls', async () => {
  const saved = await partial();
  assert.equal(saved.results.length, 1); assert.equal(saved.checkpoint.complete, false);
  assert.match(saved.summary.verdict, /incomplete/);
  assert.doesNotMatch(JSON.stringify(saved), /PRIVATE_KEY|PRIVATE_SKILL|PRIVATE_CODE|HIDDEN_TEST|model\.example/);
  let calls = 0;
  const resumed = await runEvaluation({ ...base, key: 'ROTATED_KEY', resumeReport: saved, generateFn: async input => { calls++; return base.generateFn(input); } });
  assert.equal(calls, 3); assert.equal(resumed.id, saved.id); assert.equal(resumed.createdAt, saved.createdAt);
  assert.deepEqual(resumed.results[0], saved.results[0]); assert.equal(resumed.checkpoint.complete, true);
  const finished = await runEvaluation({ ...base, resumeReport: resumed, generateFn: () => assert.fail('Completed run called provider') });
  assert.equal(finished.results.length, 4);
});

test('resume rejects changed inputs including test source, endpoint and resolved image before calls', async () => {
  const saved = await partial();
  for (const changes of [{model:'other'}, {endpoint:'https://other.example/v1'}, {image:'sha256:other'}, {trials:3}, {seed:43}, {maxOutputTokens:5000}, {timeoutMs:2000},
    {skill:{...base.skill,text:'changed'}}, {suite:{...suite,tasks:[{...suite.tasks[0],testSource:'changed'}]}}]) {
    await assert.rejects(runEvaluation({ ...base, ...changes, resumeReport: saved, generateFn: () => assert.fail('Mismatch called provider') }), /does not match/);
  }
});

test('resume rejects invalid rows, duplicate attempts, changed ordering and excess results', async () => {
  const saved = await partial(2);
  for (const change of [s => s.results.push(s.results[0]), s => s.results.reverse(), s => s.results[0].durationMs = -1, s => s.results[0].passed = false, s => s.results[0].inputTokens = '4', s => s.results[0].secret = 'unexpected']) {
    const copy = structuredClone(saved); change(copy);
    await assert.rejects(runEvaluation({ ...base, resumeReport: copy, generateFn: () => assert.fail('Invalid rows called provider') }), /invalid, duplicate|does not match/);
  }
});

test('completed provider errors remain recorded and are not silently retried on resume', async () => {
  const controller = new AbortController();
  const saved = await runEvaluation({ ...base, signal: controller.signal, generateFn: async () => { throw Error('private provider error'); }, onProgress: row => { if (row.phase === 'complete') controller.abort(); } });
  assert.equal(saved.results[0].status, 'error');
  const resumed = await runEvaluation({ ...base, resumeReport: saved });
  assert.equal(resumed.summary.errors, 1); assert.match(resumed.summary.verdict, /Inconclusive/);
});

test('cancellation during generation or checking leaves the in-flight attempt pending', async () => {
  for (const phase of ['generateFn','checkFn']) {
    const controller = new AbortController();
    const report = await runEvaluation({ ...base, signal: controller.signal, [phase]: async () => { controller.abort(); throw controller.signal.reason; } });
    assert.equal(report.results.length, 0); assert.equal(report.checkpoint.complete, false);
    assert.match(report.summary.verdict, /incomplete/);
  }
});

test('checkpoint write failures stop before the next provider request', async () => {
  let calls = 0, writes = 0;
  await assert.rejects(runEvaluation({ ...base, generateFn: async input => { calls++; return base.generateFn(input); }, onCheckpoint: async () => { if (++writes === 2) throw Error('disk failure'); } }), /disk failure/);
  assert.equal(calls, 1);
});

test('partial runs with complete pairs still have inconclusive reports and badges', async () => {
  const saved = await partial(2);
  assert.match(saved.summary.verdict, /incomplete/);
  assert.match(renderBadge(saved), /INCONCLUSIVE/);
  assert.match(renderReport(saved), /Inconclusive/);
});

test('checkpoint writes replace atomically, preserve last data on invalid payload, and enforce input bounds', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'skilldelta-checkpoint-'));
  try {
    const file = path.join(directory, 'checkpoint.json');
    await atomicJson(file, { value: 1 }); await atomicJson(file, { value: 2 });
    assert.deepEqual(await readCheckpoint(file), { value: 2 });
    await assert.rejects(atomicJson(file, { value: 'x'.repeat(17 * 1024 * 1024) }), /exceeded/);
    assert.deepEqual(await readCheckpoint(file), { value: 2 });
    assert.deepEqual(await readdir(directory), ['checkpoint.json']);
    await writeFile(file, Buffer.from([0xff])); await assert.rejects(readCheckpoint(file), /UTF-8 JSON/);
    await writeFile(file, 'x'.repeat(17 * 1024 * 1024)); await assert.rejects(readCheckpoint(file), /smaller/);
  } finally { await rm(directory, {recursive:true,force:true}); }
});

test('output lock excludes concurrent writers, resume reads state, and fresh runs preserve prior artifacts', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'skilldelta-lock-'));
  try {
    const first = await openRunDirectory(directory);
    await assert.rejects(openRunDirectory(directory), /locked/);
    await first.write(await partial());
    const original = await readFile(path.join(directory,'checkpoint.json'),'utf8');
    await first.close();
    await assert.rejects(openRunDirectory(directory), /already contains/);
    assert.equal(await readFile(path.join(directory,'checkpoint.json'),'utf8'), original);
    const second = await openRunDirectory(directory, {resume:true});
    assert.equal(second.checkpoint.results.length, 1); await second.close();
    assert.deepEqual(await readdir(directory), ['checkpoint.json']);
    await writeFile(path.join(directory,'run.lock'),'{"pid":1,"host":"stale"}');
    await assert.rejects(openRunDirectory(directory,{resume:true}), /locked/);
  } finally { await rm(directory, {recursive:true,force:true}); }
});

test('provider signal cancellation is propagated and subprocess cancellation terminates promptly', async () => {
  const controller = new AbortController();
  let requestSignal;
  const pending = generate({ ...base, task: suite.tasks[0], timeoutMs:10000, signal:controller.signal, fetchImpl: async (_url, options) => {
    requestSignal = options.signal;
    return new Promise((_resolve,reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), {once:true}));
  } });
  controller.abort(); await assert.rejects(pending, /abort/i); assert.equal(requestSignal.aborted,true);
  const subprocess = new AbortController();
  const result = command(process.execPath,['-e','setInterval(()=>{},1000)'], {signal:subprocess.signal,timeoutMs:10000});
  setTimeout(() => subprocess.abort(),100);
  assert.equal((await result).aborted,true);
});

test('demo and report cannot overwrite an active or saved live run', async () => {
  const directory = await mkdtemp(path.join(tmpdir(),'skilldelta-artifacts-'));
  const bin = fileURLToPath(new URL('../bin/skilldelta.mjs', import.meta.url));
  try {
    const saved = await partial(2), input = path.join(directory,'source.json'), out = path.join(directory,'run');
    await atomicJson(input,saved);
    const live = await openRunDirectory(out); await live.write(saved);
    for (const args of [['demo','--out',out],['report',input,'--out',out]]) {
      const result = await command(process.execPath,[bin,...args]); assert.equal(result.code,2); assert.match(result.output,/locked/);
    }
    await live.close();
    for (const args of [['demo','--out',out],['report',input,'--out',out]]) {
      const result = await command(process.execPath,[bin,...args]); assert.equal(result.code,2); assert.match(result.output,/live checkpoint/);
    }
    assert.deepEqual(await readCheckpoint(path.join(out,'checkpoint.json')),saved);
    assert.deepEqual(await readdir(out),['checkpoint.json']);
  } finally { await rm(directory,{recursive:true,force:true}); }
});

test('CLI rebuild rejects contradictory progress and empty legacy reports; valid partial report stays inconclusive', async () => {
  const directory = await mkdtemp(path.join(tmpdir(),'skilldelta-progress-'));
  const bin = fileURLToPath(new URL('../bin/skilldelta.mjs', import.meta.url));
  try {
    const input = path.join(directory,'source.json'), out = path.join(directory,'rebuilt');
    const saved = await partial(2);
    for (const change of [s => s.checkpoint.complete = true, s => s.checkpoint.expectedResults = -1, s => { s.results=[]; delete s.checkpoint; }]) {
      const invalid=structuredClone(saved); change(invalid); await atomicJson(input,invalid);
      const result = await command(process.execPath,[bin,'report',input,'--out',out]);
      assert.equal(result.code,2); assert.match(result.output,/Invalid checkpoint/);
    }
    await atomicJson(input,saved);
    assert.equal((await command(process.execPath,[bin,'report',input,'--out',out])).code,0);
    assert.match(await readFile(path.join(out,'badge.svg'),'utf8'),/INCONCLUSIVE/);
  } finally { await rm(directory,{recursive:true,force:true}); }
});

test('preview counts recorded errors and failures once and returns no task content', async () => {
  const options = { ...base, image: 'sha256:' + 'a'.repeat(64) };
  const saved = await runEvaluation(options);
  saved.results[0] = { ...saved.results[0], status: 'error', passed: false };
  saved.results[1] = { ...saved.results[1], status: 'failed', passed: false };
  const complete = previewResume(options, saved);
  assert.deepEqual(complete, { completed: 4, errors: 1, remaining: 0, next: null, image: options.image });
  saved.results.length = 2;
  saved.checkpoint.complete = false;
  assert.deepEqual(previewResume(options, saved), {
    completed: 2, errors: 1, remaining: 2, next: { taskId: 'a', condition: 'skill', trial: 2 }, image: options.image,
  });
});

test('preview rejects changed settings, incompatible runtimes and corrupt progress', async () => {
  const options = { ...base, image: 'sha256:' + 'a'.repeat(64) };
  const saved = await runEvaluation(options);
  for (const update of [{ model: 'other' }, { trials: 1 }, { image: 'sha256:' + 'b'.repeat(64) }]) {
    assert.throws(() => previewResume({ ...options, ...update }, saved), /does not match|image ID/);
  }
  for (const change of [s => s.checkpoint.complete = false, s => s.checkpoint.expectedResults++, s => s.results.reverse()]) {
    const bad = structuredClone(saved);
    change(bad);
    assert.throws(() => previewResume(options, bad), /does not match|out-of-order/);
    await assert.rejects(runEvaluation({ ...options, resumeReport: bad }), /does not match|out-of-order/);
  }
  assert.throws(() => previewResume(options, { ...saved, mode: 'demo' }), /live checkpoint/);
});

test('CLI resume preview reads a locked snapshot offline without writing or exposing secrets', async () => {
  const out = await mkdtemp(path.join(tmpdir(), 'skilldelta-preview-'));
  const root = fileURLToPath(new URL('../', import.meta.url));
  const suitePath = path.join(root, 'examples/suite.json');
  const skillPath = path.join(root, 'examples/edge-cases/SKILL.md');
  const bin = path.join(root, 'bin/skilldelta.mjs');
  const controller = new AbortController();
  try {
    const saved = await runEvaluation({ ...base, suite: await loadSuite(suitePath), skill: await loadSkill(skillPath),
      image: 'sha256:' + 'a'.repeat(64), signal: controller.signal,
      onProgress: row => { if (row.phase === 'complete') controller.abort(); } });
    const file = path.join(out, 'checkpoint.json');
    await atomicJson(file, saved);
    const lock = path.join(out, 'run.lock');
    await writeFile(lock, 'busy');
    const args = [bin, 'run', '--resume', '--dry-run', '--suite', suitePath, '--skill', skillPath,
      '--model', base.model, '--endpoint', base.endpoint, '--trials', '2', '--out', out];
    const env = { ...process.env, SKILLDELTA_API_KEY: '', PATH: '' };
    const result = await command(process.execPath, args, { cwd: out, env });
    assert.equal(result.code, 0, result.output);
    assert.ok(result.output.includes('Remaining provider requests: ' + (saved.checkpoint.expectedResults - 1)));
    assert.match(result.output, /Next: .* \/ skill \/ trial 1/);
    assert.doesNotMatch(result.output, /PRIVATE_|model\.example/);
    assert.deepEqual(await readCheckpoint(file), saved);
    const json = await command(process.execPath, [...args, '--json', '--max-attempts', '2'], { cwd: out, env });
    assert.equal(json.code, 0, json.output);
    const plan = JSON.parse(json.output);
    assert.equal(plan.completed, 1);
    assert.equal(plan.batchSize, 2);
    assert.equal(plan.attempts[0].condition, 'skill');
    assert.equal(plan.remainingAfterBatch, saved.checkpoint.expectedResults - 3);
    assert.equal(plan.checkpoint.savedImage, saved.runtime);
    assert.doesNotMatch(json.output, /PRIVATE_|model\.example|testSource|prompt|apiKey/i);
    const invalid = await command(process.execPath, [...args, '--json', '--seed', '0'], { cwd: out, env });
    assert.equal(invalid.code, 2);
    assert.doesNotMatch(invalid.output, /schemaVersion/);
    assert.equal(await readFile(lock, 'utf8'), 'busy');
    assert.deepEqual((await readdir(out)).sort(), ['checkpoint.json', 'run.lock']);
    const mismatch = await command(process.execPath, [...args, '--seed', '0'], { cwd: out, env });
    assert.equal(mismatch.code, 2);
    assert.doesNotMatch(mismatch.output, /Validation passed/);
  } finally { await rm(out, { recursive: true, force: true }); }
});

test('per-invocation limits preserve identity, ordering and results across unequal batches', async () => {
  let calls = 0;
  const generateFn = async request => { calls++; return base.generateFn(request); };
  const first = await runEvaluation({ ...base, generateFn, maxAttempts: 1 });
  assert.equal(calls, 1);
  assert.equal(first.checkpoint.complete, false);
  assert.match(first.summary.verdict, /incomplete/);
  const next = await runEvaluation({ ...base, generateFn, maxAttempts: 2, resumeReport: first });
  assert.equal(calls, 3);
  assert.equal(next.id, first.id);
  assert.deepEqual(next.results.slice(0, 1), first.results);
  const done = await runEvaluation({ ...base, generateFn, resumeReport: next });
  assert.equal(calls, 4);
  assert.equal(done.checkpoint.complete, true);
  assert.deepEqual(done.results.slice(0, 3), next.results);
  assert.equal(done.checkpoint.planSha256, first.checkpoint.planSha256);
  await runEvaluation({ ...base, generateFn, maxAttempts: 1, resumeReport: done });
  assert.equal(calls, 4);
});

test('recorded errors consume a slot and only new attempts count on resume', async () => {
  let calls = 0;
  const first = await runEvaluation({ ...base, maxAttempts: 1, generateFn: async () => {
    calls++; throw new Error('mock failure');
  } });
  assert.equal(calls, 1);
  assert.equal(first.summary.errors, 1);
  const done = await runEvaluation({ ...base, maxAttempts: 10000, resumeReport: first });
  assert.equal(done.checkpoint.complete, true);
  assert.equal(done.summary.errors, 1);
});

test('invalid attempt limits fail before checkpoint writes or provider calls', async () => {
  for (const maxAttempts of [0, -1, 0.5, 10001, NaN, null]) {
    await assert.rejects(runEvaluation({ ...base, maxAttempts, onCheckpoint: () => assert.fail('write'),
      generateFn: () => assert.fail('request') }), /max-attempts/);
  }
});

test('ordered batch preview agrees with actual execution across a split pair', async () => {
  const options = { ...base, seed: 9, image: 'sha256:' + 'a'.repeat(64) };
  const start = previewBatch(options, undefined, 1);
  assert.equal(start.checkpoint, null);
  assert.equal(start.total, 4);
  assert.equal(start.remaining, 4);
  assert.equal(start.remainingAfterBatch, 3);
  const saved = await runEvaluation({ ...options, maxAttempts: 1 });
  const next = previewBatch(options, saved, 2);
  const done = await runEvaluation({ ...options, resumeReport: saved });
  assert.deepEqual(start.nextAfterBatch, next.attempts[0]);
  assert.deepEqual([...start.attempts, ...next.attempts, next.nextAfterBatch],
    done.results.map(({taskId, trial, condition}) => ({taskId, trial, condition})));
  assert.doesNotMatch(JSON.stringify(next), /PRIVATE_|HIDDEN_TEST|model\.example/);
  assert.equal(next.dockerImageVerified, false);
  assert.equal(next.outputLockChecked, false);
});

test('batch fingerprint covers hidden inputs, limits and checkpoint identity', async () => {
  const opts = { ...base, image: 'sha256:' + 'a'.repeat(64) };
  const hash = o => previewBatch(o, undefined, 1).batchSha256;
  assert.match(hash(opts), /^[a-f0-9]{64}$/);
  for (const change of [{ model:'other' }, { timeoutMs:3000 }, { endpoint:'https://example.com' },
    { image:'other' }, { suite:{...suite,tasks:[{...suite.tasks[0],testSource:'new test'}]} }]) {
    assert.notEqual(hash(opts), hash({...opts,...change}));
  }
  assert.equal(hash(opts),hash({...opts,key:'different'}));
  const saved = await runEvaluation({...opts,maxAttempts:1});
  const next = previewBatch(opts,saved,1);
  assert.notEqual(next.batchSha256,previewBatch(opts,{...saved,id:'other'},1).batchSha256);
  assert.notEqual(previewBatch(opts,saved,10).batchSha256,previewBatch(opts,saved,20).batchSha256);
});

test('expected plan rejects changed execution before Docker and releases the lock', async () => {
  const cwd = await mkdtemp(path.join(tmpdir(),'skilldelta-expect-'));
  try {
    const root = fileURLToPath(new URL('../',import.meta.url));
    const args = [path.join(root,'bin/skilldelta.mjs'),'run','--suite',path.join(root,'examples/suite.json'),
      '--skill',path.join(root,'examples/edge-cases/SKILL.md'),'--model','mock','--endpoint',base.endpoint,'--out','results'];
    const invoke = extra => command(process.execPath,[...args,...extra],{cwd,env:{...process.env,PATH:'',SKILLDELTA_API_KEY:''}});
    const preview = await invoke(['--dry-run','--json','--max-attempts','1']);
    assert.equal(preview.code,0,preview.output);
    const file = path.join(cwd,'plan.json');
    await writeFile(file,preview.output);
    const expected = ['--expect-plan',file];
    const valid = await invoke([...expected,'--max-attempts','1','--dry-run','--json']);
    assert.equal(valid.code,0,valid.output);
    const stale = await invoke(expected);
    assert.equal(stale.code,2); assert.match(stale.output,/Batch differs/);
    assert.deepEqual(await readdir(path.join(cwd,'results')),[]);
    const altered = JSON.parse(preview.output);
    altered.attempts[0].taskId='tampered';
    await writeFile(file,JSON.stringify(altered));
    assert.match((await invoke([...expected,'--max-attempts','1'])).output,/Batch differs/);
    await writeFile(file,'invalid');
    assert.match((await invoke(expected)).output,/Cannot read --expect-plan/);
  } finally { await rm(cwd,{recursive:true,force:true}); }
});

test('completed plans have no next step and retain provider error counts', async () => {
  const options = { ...base, image: 'sha256:' + 'b'.repeat(64) };
  const saved = await runEvaluation({ ...options, generateFn: async () => { throw Error('mock'); } });
  const plan = previewBatch(options, saved, 50);
  assert.deepEqual(plan.attempts, []);
  assert.equal(plan.batchSize, 0);
  assert.equal(plan.remaining, 0);
  assert.equal(plan.nextAfterBatch, null);
  assert.equal(plan.checkpoint.recordedErrors, 4);
  assert.throws(() => previewBatch(options, saved, 0), /max-attempts/);
  assert.throws(() => previewBatch(options, null, 1), /checkpoint/);
});
