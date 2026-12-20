import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFiles, prepareDocker, dockerArgs, command } from '../src/execute.mjs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMockAdapter } from '../examples/mock-adapter.mjs';
import { createCodexWorker } from '../src/codex-worker.mjs';

test('Docker configuration isolates verification and never passes provider secrets', () => {
  const args = dockerArgs({ directory: '/tmp/skilldelta-work', image: 'node:22-alpine', name: 'skilldelta-test' });
  for (const flag of ['--read-only', '--cap-drop', '--pids-limit', '--memory', '--cpus', '--user']) assert.ok(args.includes(flag));
  assert.equal(args[args.indexOf('--network') + 1], 'none');
  assert.ok(args.includes('type=bind,source=/tmp/skilldelta-work,target=/workspace,readonly'));
  assert.ok(!args.includes('--env') && !args.includes('-e'));
});

test('Docker executes real passes, failures, timeouts, and isolation checks', { skip: process.env.SKILLDELTA_DOCKER_TEST !== '1', timeout: 360000 }, async () => {
  const image = await prepareDocker('node:22-alpine');
  const testSource = `import test from 'node:test'; import assert from 'node:assert/strict'; import {answer} from './solution.mjs'; test('answer',()=>assert.equal(answer,42));`;
  const run = (source, options = {}) => checkFiles({ files: { 'solution.mjs': source }, testSource, timeoutMs: 15000, image, ...options });
  assert.equal((await run('export const answer = 42;')).status, 'passed');
  assert.equal((await run('export const answer = 0;')).status, 'failed');
  assert.equal((await run('process.exit(0); export const answer=42;')).status, 'failed');
  const timeout = await run('while(true){}; export const answer=42;', { timeoutMs: 2000 });
  assert.equal(timeout.status, 'failed');
  assert.match(timeout.error, /timeout/i);
  const isolation = await run(`import {writeFileSync} from 'node:fs';
    import {networkInterfaces} from 'node:os';
    import assert from 'node:assert/strict';
    assert.equal(process.env.SKILLDELTA_API_KEY, undefined);
    assert.equal(process.getuid(),65534);
    assert.ok(Object.keys(networkInterfaces()).every(n=>n==='lo'));
    assert.throws(()=>writeFileSync('/workspace/solution.mjs','changed'));
    assert.throws(()=>writeFileSync('/escape','changed'));
    export const answer=42;`);
  assert.equal(isolation.status, 'passed');
  const controller = new AbortController();
  const pending = run('while(true){}; export const answer=42;', { signal: controller.signal });
  setTimeout(() => controller.abort(), 750);
  await assert.rejects(pending, /abort/i);
  const containers = await command('docker',['ps','--filter','name=skilldelta-','--format','{{.Names}}']);
  assert.equal(containers.output.trim(),'');
});

test('CLI interrupts a local mock-provider request and resumes only pending attempts with Docker', { skip: process.env.SKILLDELTA_DOCKER_TEST !== '1', timeout: 180000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(),'skilldelta-resume-cli-'));
  const bin = fileURLToPath(new URL('../bin/skilldelta.mjs',import.meta.url));
  const out = path.join(directory,'run');
  let calls=0, active;
  const server = createServer((request,response) => {
    request.resume();
    request.on('end',() => {
      calls++;
      if(calls===2) { setTimeout(()=>active.kill('SIGINT'),100); return; }
      response.setHeader('content-type','application/json');
      response.end(JSON.stringify({choices:[{message:{content:JSON.stringify({files:{'solution.mjs':'export const answer=42;'}})}}]}));
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const invoke = args => new Promise((resolve,reject)=> {
    const env={...process.env}; delete env.NODE_TEST_CONTEXT; delete env.NODE_OPTIONS; delete env.SKILLDELTA_API_KEY;
    active=spawn(process.execPath,[bin,'run','--config',path.join(directory,'skilldelta.config.json'),...args],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let output=''; active.stdout.on('data',chunk=>output+=chunk); active.stderr.on('data',chunk=>output+=chunk);
    const timer=setTimeout(()=>{active.kill('SIGKILL'); reject(Error('CLI resume integration timed out'));},60000);
    active.on('error',error=>{clearTimeout(timer);reject(error);}); active.on('close',code=>{clearTimeout(timer);resolve({code,output});});
  });
  try {
    await writeFile(path.join(directory,'checks.mjs'),"import {test} from 'node:test'; import assert from 'node:assert/strict'; import {answer} from './solution.mjs'; test('answer',()=>assert.equal(answer,42));");
    await writeFile(path.join(directory,'suite.json'),JSON.stringify({name:'Synthetic local provider',tasks:[{id:'answer',title:'Answer',prompt:'Export answer=42',editableFiles:['solution.mjs'],starter:{'solution.mjs':''},testFile:'checks.mjs'}]}));
    await writeFile(path.join(directory,'SKILL.md'),'Check your answer.');
    await writeFile(path.join(directory,'skilldelta.config.json'),JSON.stringify({schemaVersion:1,suite:'suite.json',skill:'SKILL.md',model:'mock-only',endpoint:`http://127.0.0.1:${server.address().port}/v1/chat/completions`,trials:1,out}));
    const stopped=await invoke([]); assert.equal(stopped.code,130,stopped.output);
    const checkpoint=JSON.parse(await readFile(path.join(out,'checkpoint.json'),'utf8'));
    assert.equal(checkpoint.results.length,1); assert.equal(checkpoint.checkpoint.complete,false);
    assert.ok(!(await readdir(out)).includes('run.lock'));
    const preview=await invoke(['--resume','--dry-run','--max-attempts','5']);
    assert.equal(preview.code,0,preview.output);
    assert.match(preview.output,/Attempts this invocation: 1. Remaining after batch: 0/);
    assert.equal(calls,2);
    assert.deepEqual(JSON.parse(await readFile(path.join(out,'checkpoint.json'),'utf8')),checkpoint);
    const resumed=await invoke(['--resume']); assert.equal(resumed.code,0,resumed.output); assert.equal(calls,3);
    const report=JSON.parse(await readFile(path.join(out,'results.json'),'utf8'));
    assert.equal(report.id,checkpoint.id); assert.equal(report.results.length,2); assert.equal(report.checkpoint.complete,true);
    assert.deepEqual(report.results[0],checkpoint.results[0]);
    assert.equal((await invoke(['--resume'])).code,0); assert.equal(calls,3);
    const batchOut=path.join(directory,'batch');
    const planFile=path.join(directory,'batch-plan.json');
    const options=['--out',batchOut,'--max-attempts','1'];
    const planned=await invoke([...options,'--dry-run','--json']);
    assert.equal(planned.code,0,planned.output);
    await writeFile(planFile,planned.output);
    const first=await invoke([...options,'--expect-plan',planFile]);
    assert.equal(first.code,2,first.output);
    assert.match(first.output,/Attempt limit reached/);
    assert.equal(calls,4);
    const partial=JSON.parse(await readFile(path.join(batchOut,'checkpoint.json'),'utf8'));
    assert.equal(partial.results.length,1);
    assert.equal(partial.checkpoint.complete,false);
    const stale=await invoke([...options,'--resume','--expect-plan',planFile]);
    assert.equal(stale.code,2); assert.match(stale.output,/Batch differs/);
    assert.equal(calls,4);
    assert.deepEqual(JSON.parse(await readFile(path.join(batchOut,'checkpoint.json'),'utf8')),partial);
    const next=await invoke([...options,'--resume','--dry-run','--json']);
    assert.equal(next.code,0,next.output);
    await writeFile(planFile,next.output);
    const second=await invoke([...options,'--resume','--expect-plan',planFile]);
    assert.equal(second.code,0,second.output);
    assert.equal(calls,5);
    const finished=JSON.parse(await readFile(path.join(batchOut,'results.json'),'utf8'));
    assert.equal(finished.id,partial.id);
    assert.equal(finished.checkpoint.complete,true);
    assert.deepEqual(finished.results[0],partial.results[0]);
  } finally {
    active?.kill('SIGKILL'); server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
});
test('CLI evaluates a synthetic HTTP v1 adapter using Docker and saves only evidence', { skip: process.env.SKILLDELTA_DOCKER_TEST !== '1', timeout: 180000 }, async () => {
  const out = await mkdtemp(path.join(tmpdir(), 'skilldelta-bridge-cli-'));
  const file = relative => fileURLToPath(new URL(relative, import.meta.url));
  const server = await createMockAdapter();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const endpoint = `http://127.0.0.1:${server.address().port}/evaluate`;
    const env = { ...process.env }; delete env.SKILLDELTA_API_KEY;
    const args = [file('../bin/skilldelta.mjs'), 'run', '--suite', file('../examples/suite.json'),
      '--skill', file('../examples/edge-cases/SKILL.md'), '--adapter', 'skilldelta-http-v1',
      '--endpoint', endpoint, '--model', 'synthetic-fixtures', '--trials', '1', '--out', out];
    const cli = await command(process.execPath, args, { env, timeoutMs: 120000 });
    assert.equal(cli.code, 0, cli.output);
    const report = JSON.parse(await readFile(path.join(out, 'results.json'), 'utf8'));
    assert.equal(report.model, 'synthetic-fixtures');
    assert.equal(report.settings.adapter, 'skilldelta-http-v1');
    assert.equal(report.checkpoint.expectedResults, 6);
    assert.equal(report.checkpoint.complete, true);
    assert.equal(report.summary.baseline.passed, 1);
    assert.equal(report.summary.skill.passed, 3);
    assert.ok(report.results.every(row => row.inputTokens === 0 && row.outputTokens === 0));
    assert.doesNotMatch(JSON.stringify(report), /127\.0\.0\.1|export function slugify/);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(out, { recursive: true, force: true });
  }
});

test('CLI evaluates the Codex worker subprocess contract and verifies files with Docker',
  { skip: process.env.SKILLDELTA_DOCKER_TEST !== '1', timeout: 180000 }, async () => {
  const directory=await mkdtemp(path.join(tmpdir(),'skilldelta-codex-docker-'));
  let worker;
  try {
    const executable=path.join(directory,'fake-codex.mjs');
    await writeFile(executable,`
      import {readFileSync,writeFileSync} from 'node:fs';
      const args=process.argv.slice(2);
      if(args[0]==='--version'){console.log('codex-cli 0.167.2');process.exit(0);}
      const prompt=readFileSync(0,'utf8');
      const value=prompt.includes('SKILL_ONLY')?42:0;
      writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify({files:{'solution.mjs':'export const answer='+value+';'}}));
    `);
    worker=await createCodexWorker({model:'synthetic-codex',executable});
    await new Promise(resolve=>worker.server.listen(0,'127.0.0.1',resolve));
    await writeFile(path.join(directory,'checks.mjs'),"import test from 'node:test';import assert from 'node:assert/strict';import {answer} from './solution.mjs';test('answer',()=>assert.equal(answer,42));");
    await writeFile(path.join(directory,'suite.json'),JSON.stringify({name:'Synthetic Codex executable contract',
      tasks:[{id:'answer',title:'Answer',prompt:'Export answer=42',editableFiles:['solution.mjs'],
        starter:{'solution.mjs':'// starter'},testFile:'checks.mjs'}]}));
    await writeFile(path.join(directory,'SKILL.md'),'SKILL_ONLY');
    const out=path.join(directory,'run');
    await writeFile(path.join(directory,'skilldelta.config.json'),JSON.stringify({
      schemaVersion:1,suite:'suite.json',skill:'SKILL.md',adapter:'skilldelta-http-v1',
      model:worker.label,endpoint:`http://127.0.0.1:${worker.server.address().port}/evaluate`,trials:1,out,
    }));
    const env={...process.env};delete env.SKILLDELTA_API_KEY;
    const result=await command(process.execPath,[fileURLToPath(new URL('../bin/skilldelta.mjs',import.meta.url)),
      'run','--config',path.join(directory,'skilldelta.config.json')],{env,timeoutMs:120000});
    assert.equal(result.code,0,result.output);
    const report=JSON.parse(await readFile(path.join(out,'results.json'),'utf8'));
    assert.equal(report.summary.baseline.passed,0);
    assert.equal(report.summary.skill.passed,1);
    assert.equal(report.model,'codex/0.167.2/synthetic-codex');
    assert.equal(report.checkpoint.complete,true);
  } finally {
    if(worker){worker.server.closeAllConnections();await new Promise(resolve=>worker.server.close(resolve));}
    await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:250});
  }
});

test('Docker runs the UI boundaries verifier for references and faulty variants', {
  skip: process.env.SKILLDELTA_DOCKER_TEST !== '1', timeout: 120000,
}, async () => {
  const image = await prepareDocker('node:22-alpine');
  const variants = JSON.parse(await readFile(new URL('fixtures/ui-boundary-variants.json', import.meta.url), 'utf8'));
  for (const [id, implementations] of Object.entries(variants)) {
    const testSource = await readFile(new URL('../examples/ui-boundaries/tasks/' + id + '.checks.mjs', import.meta.url), 'utf8');
    const run = source => checkFiles({ files: { 'solution.mjs': source }, testSource, timeoutMs: 15000, image });
    const positive = await run(implementations.reference);
    assert.equal(positive.status, 'passed', JSON.stringify(positive));
    const negative = await run(Object.values(implementations.mutants)[0]);
    assert.equal(negative.status, 'failed', JSON.stringify(negative));
  }
});
