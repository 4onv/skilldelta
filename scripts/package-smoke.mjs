import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, stat, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const npmCli = process.env.npm_execpath;
if (!npmCli || !path.isAbsolute(npmCli)) throw new Error('Run this check with npm run test:package.');
const directory = await mkdtemp(path.join(tmpdir(), 'skilldelta-package-'));
const env = { ...process.env, npm_config_update_notifier: 'false', npm_config_audit: 'false', npm_config_fund: 'false' };
delete env.NODE_TEST_CONTEXT; delete env.NODE_OPTIONS; delete env.SKILLDELTA_API_KEY;
function run(file, args, cwd = directory, allowedCodes = [0]) {
  const result = spawnSync(process.execPath, [file, ...args], { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 2 * 1024 * 1024 });
  assert.ifError(result.error);
  assert.ok(allowedCodes.includes(result.status), `Command failed: ${args[0]}\n${result.stderr}\n${result.stdout}`);
  return result.stdout;
}
try {
  const metadata = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const packResult = JSON.parse(run(npmCli, ['pack', '--json', '--ignore-scripts', '--pack-destination', directory], root));
  // npm 12 keys results by package name; older releases return an array.
  const packed = Array.isArray(packResult) ? packResult[0] : packResult[metadata.name];
  assert.equal(packed?.name, metadata.name);
  assert.equal(path.basename(packed.filename), packed.filename);
  const artifact = path.join(directory, packed.filename);
  for (const file of ['action.yml','src/action.mjs','docs/action.md','docs/cli.md','docs/packaging.md','SECURITY.md','CONTRIBUTING.md','src/onboarding.mjs','src/checkpoint.mjs','examples/tasks/chunk.checks.mjs']) assert.ok(packed.files.some(entry => entry.path === file), `Packed file missing: ${file}`);
  const prefix = path.join(directory, 'installed');
  run(npmCli, ['install','--prefix',prefix,'--offline','--ignore-scripts','--no-audit','--no-fund','--package-lock=false',artifact]);
  const installedRoot = path.join(prefix, 'node_modules', ...metadata.name.split('/'));
  const bin = path.join(installedRoot, 'bin/skilldelta.mjs');
  assert.equal(run(bin, ['--version']).trim(), metadata.version);
  assert.match(run(path.join(installedRoot, 'bin/skilldelta-codex.mjs'), ['--help']), /skilldelta-codex --model MODEL/);
  assert.ok((await stat(path.join(prefix, 'node_modules/.bin', process.platform === 'win32' ? 'skilldelta-codex.cmd' : 'skilldelta-codex'))).isFile());
  assert.ok((await stat(path.join(installedRoot, 'src/codex-worker.mjs'))).isFile());
  assert.ok((await stat(path.join(prefix, 'node_modules/.bin', process.platform === 'win32' ? 'skilldelta.cmd' : 'skilldelta'))).isFile());
  const project = path.join(directory, 'project');
  run(bin, ['init', project]);
  assert.match(run(bin, ['run','--model','package-test','--endpoint','https://example.com/v1/chat/completions','--dry-run'], project), /Validation passed/);
  assert.match(run(bin, ['run','--model','package-test','--adapter','skilldelta-http-v1','--endpoint','http://127.0.0.1:8787/evaluate','--dry-run'], project), /Adapter: skilldelta-http-v1[\s\S]*Validation passed/);
  assert.ok((await stat(path.join(installedRoot, 'examples/mock-adapter.mjs'))).isFile());
  const http = path.join(directory, 'http');
  run(bin, ['init', http, '--preset', 'http-boundaries']);
  const httpConfig = JSON.parse(await readFile(path.join(http, 'skilldelta.config.json'), 'utf8'));
  assert.equal(httpConfig.suite, 'skilldelta/http-boundaries/suite.json');
  assert.match(run(bin, ['run','--model','package-test','--endpoint','https://example.com/v1/chat/completions','--dry-run'], http), /18 provider requests[\s\S]*Validation passed/);
  const ui = path.join(directory, 'ui');
  run(bin, ['init', ui, '--preset', 'ui-boundaries']);
  const uiConfig = JSON.parse(await readFile(path.join(ui, 'skilldelta.config.json'), 'utf8'));
  assert.equal(uiConfig.suite, 'skilldelta/ui-boundaries/suite.json');
  assert.equal(uiConfig.skill, 'skilldelta/ui-boundaries/SKILL.md');
  assert.match(run(bin, ['run','--model','package-test','--endpoint','https://example.com/v1/chat/completions','--dry-run'], ui), /12 provider requests[\s\S]*Validation passed/);
  const candidate = path.join(directory, 'candidate');
  await mkdir(candidate);
  await writeFile(path.join(candidate, 'solution.mjs'), 'export const slugify = () => "synthetic";');
  const verification = run(bin, ['verify','--suite',path.join(project,'skilldelta','suite.json'),'--task','slugify','--candidate',candidate,'--dry-run','--json']);
  assert.equal(JSON.parse(verification).status, 'ready');
  assert.ok(!packed.files.some(entry => entry.path.startsWith('test/')), 'Reference implementations must stay out of the package.');
  const readiness = JSON.parse(run(bin, ['doctor','--json'], project, [0,2]));
  for (const name of ['node','config','suite','skill']) assert.equal(readiness.checks.find(check => check.name === name)?.status, 'pass', `Installed doctor failed: ${name}`);
  run(bin, ['demo','--out',path.join(directory,'demo')]);
  const report = JSON.parse(await readFile(path.join(directory,'demo/results.json'),'utf8'));
  assert.equal(report.mode,'demo'); assert.equal(report.summary.baseline.passed,1); assert.equal(report.summary.skill.passed,3);
  assert.equal(report.checkpoint.complete,true); assert.equal(report.checkpoint.expectedResults,6);
  assert.match(run(bin, ['export-csv', path.join(directory, 'demo/results.json')]), /\ndemo,true,.*,(baseline|skill),/u);
  assert.match(run(bin,['--help']),/--resume/);
  assert.equal(JSON.parse(run(bin,['history',directory,'--json'])).runs.length,1);
  run(bin,['demo','--out',path.join(directory,'second-demo')]);
  const comparison=JSON.parse(run(bin,['compare',path.join(directory,'demo/results.json'),path.join(directory,'second-demo/results.json'),'--json','--fail-on-regression']));
  assert.equal(comparison.status,'comparable');assert.equal(comparison.simulated,true);assert.equal(comparison.changes.skillEffectPercentagePoints,0);
  assert.equal(run(bin,['--version']).trim(),metadata.version);
  console.log(`Package smoke passed: ${metadata.name}@${metadata.version}; clean offline install, bin, init, config dry-run, doctor, and real-test demo.`);
} finally {
  const resolved = path.resolve(directory);
  assert.ok(resolved.startsWith(path.resolve(tmpdir()) + path.sep) && path.basename(resolved).startsWith('skilldelta-package-'));
  await rm(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
}
