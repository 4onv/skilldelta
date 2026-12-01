import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/skilldelta.mjs', import.meta.url));
const verifier = 'import {test} from "node:test"; import assert from "node:assert/strict"; import {existsSync} from "node:fs"; import {answer} from "./src/solution.mjs"; test("candidate",()=>{ assert.equal(answer,42); assert.equal(existsSync("unrelated.txt"),false); assert.equal(process.env.SKILLDELTA_API_KEY, undefined); });';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'skilldelta-verify-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const candidate = join(directory, 'candidate with spaces');
  await mkdir(join(candidate, 'src'), { recursive: true });
  const solution = join(candidate, 'src', 'solution.mjs');
  await writeFile(solution, 'export const answer = 42;');
  await writeFile(join(candidate, 'unrelated.txt'), 'Synthetic marker');
  await writeFile(join(directory, 'check.mjs'), verifier);
  await writeFile(join(directory, 'suite.json'), JSON.stringify({
    name: 'Synthetic custom suite',
    tasks: [{ id: 'answer', title: 'Answer', prompt: 'Export answer = 42.', editableFiles: ['src/solution.mjs'], starter: {}, testFile: 'check.mjs' }],
  }));
  return { directory, candidate, solution };
}

async function cli(directory, args) {
  const env = { ...process.env, SKILLDELTA_API_KEY: 'SYNTHETIC_TEST_KEY' };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  const options = { cwd: directory, env, windowsHide: true, encoding: 'utf8', timeout: 90000 };
  try {
    const { stdout, stderr } = await execute(process.execPath, [bin, 'verify', ...args], options);
    return { code: 0, stdout, stderr };
  } catch (error) {
    if (typeof error.code !== 'number') throw error;
    return { code: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

const getArgs = candidate => ['--suite', 'suite.json', '--task', 'answer', '--candidate', candidate, '--json'];

test('verify dry run loads nested candidates without Docker or a model configuration', async t => {
  const { directory, candidate, solution } = await fixture(t);
  const result = await cli(directory, [...getArgs(candidate), '--dry-run']);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    schemaVersion: 1, mode: 'verification', taskId: 'answer', fileCount: 1, status: 'ready',
  });
  assert.equal(await readFile(solution, 'utf8'), 'export const answer = 42;');
  const log = join(directory, 'unused.log');
  const invalid = await cli(directory, [...getArgs(candidate), '--dry-run', '--log', log]);
  assert.equal(invalid.code, 2);
  assert.match(invalid.stderr, /--log requires a filename and a real verification/);
  await assert.rejects(readFile(log), { code: 'ENOENT' });

});

test('verify rejects an invalid task, provider flags, invalid image, and unreadable candidate inputs', async t => {
  const { directory, candidate, solution } = await fixture(t);
  const base = getArgs(candidate);
  const wrongTask = base.map(arg => arg === 'answer' ? 'missing' : arg);
  const checks = [
    [[], /needs --suite/],
    [[...wrongTask, '--dry-run'], /task does not exist/],
    [[...base, '--model', 'synthetic'], /not valid for verify/],
    [[...base, '--image=--privileged'], /Invalid Docker image/],
    [getArgs(join(directory, 'missing')), /Candidate must be a readable directory/],
  ];
  for (const [args, error] of checks) {
    const result = await cli(directory, args);
    assert.equal(result.code, 2, result.stdout);
    assert.match(result.stderr, error);
  }

  await writeFile(solution, Buffer.from([0xc3, 0x28]));
  const invalid = await cli(directory, base);
  assert.equal(invalid.code, 2);
  assert.match(invalid.stderr, /valid UTF-8/);
  await rm(solution);
  await mkdir(solution);
  const nonregular = await cli(directory, base);
  assert.equal(nonregular.code, 2);
  assert.match(nonregular.stderr, /regular file/);
});

test('verify refuses a declared file that resolves outside the candidate directory', async t => {
  const { directory, candidate } = await fixture(t);
  const outside = join(directory, 'outside');
  const linked = join(directory, 'linked');
  await mkdir(outside);
  await mkdir(linked);
  await writeFile(join(outside, 'solution.mjs'), 'export const secret = "SYNTHETIC_OUTSIDE_VALUE";');
  await symlink(outside, join(linked, 'src'), process.platform === 'win32' ? 'junction' : 'dir');
  const result = await cli(directory, getArgs(linked));
  assert.equal(result.code, 2);
  assert.match(result.stderr, /resolves outside the candidate directory/);
  assert.doesNotMatch(result.stderr + result.stdout, /SYNTHETIC_OUTSIDE_VALUE/);
  const okay = await cli(directory, [...getArgs(candidate), '--dry-run']);
  assert.equal(okay.code, 0, okay.stderr);
});

test('verify CLI runs a local passing and failing solution in Docker with no model', {
  skip: process.env.SKILLDELTA_DOCKER_TEST !== '1', timeout: 120000,
}, async t => {
  const { directory, candidate, solution } = await fixture(t);
  const args = getArgs(candidate);
  const positive = await cli(directory, args);
  assert.equal(positive.code, 0, positive.stderr);
  assert.deepEqual({ ...JSON.parse(positive.stdout), runtime: '<image>' }, {
    schemaVersion: 1, mode: 'verification', taskId: 'answer', fileCount: 1,
    runtime: '<image>', passed: true, status: 'passed',
  });
  assert.match(JSON.parse(positive.stdout).runtime, /^sha256:[a-f0-9]{64}$/);
  await writeFile(solution, 'export const answer = 0;');
  const negative = await cli(directory, args);
  assert.equal(negative.code, 1, negative.stderr);
  assert.equal(JSON.parse(negative.stdout).status, 'failed');
  assert.doesNotMatch(positive.stdout + negative.stdout, /SYNTHETIC_TEST_KEY|answer =/);
});

test('verify writes bounded diagnostics separately and preserves an existing log', {
  skip: process.env.SKILLDELTA_DOCKER_TEST !== '1', timeout: 120000,
}, async t => {
  const { directory, candidate, solution } = await fixture(t);
  const log = join(directory, 'verifier.log');
  await writeFile(solution, "console.log('\\x1b[31mSYNTHETIC_LOG_MARKER\\x1b[0m'); export const answer = 0;");
  const args = [...getArgs(candidate), '--log', log];
  const failure = await cli(directory, args);
  assert.equal(failure.code, 1, failure.stderr);
  assert.equal(JSON.parse(failure.stdout).status, 'failed');
  assert.doesNotMatch(failure.stdout + failure.stderr, /SYNTHETIC_LOG_MARKER/);
  const transcript = await readFile(log, 'utf8');
  assert.match(transcript, /SYNTHETIC_LOG_MARKER/);
  assert.match(transcript, /not ok \d+ - candidate/);
  assert.doesNotMatch(transcript, /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/);
  assert.ok(transcript.length <= 64000);

  const duplicate = await cli(directory, args);
  assert.equal(duplicate.code, 2);
  assert.match(duplicate.stderr, /log already exists/);
  assert.equal(await readFile(log, 'utf8'), transcript);
});
