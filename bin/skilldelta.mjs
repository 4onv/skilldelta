#!/usr/bin/env node
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import packageInfo from '../package.json' with { type: 'json' };
import { loadSuite, loadSkill, integer, validateEndpoint } from '../src/config.mjs';
import { prepareDocker } from '../src/execute.mjs';
import { previewBatch, previewResume, runEvaluation, summarize } from '../src/runner.mjs';
import { renderReport, renderBadge } from '../src/report.mjs';
import { initialize, diagnose, loadProjectConfig, validateRunOptions } from '../src/onboarding.mjs';
import { atomicJson, openRunDirectory, readCheckpoint } from '../src/checkpoint.mjs';
import { compareEvaluations, exportAttemptsCsv, listHistory, parseRegressionTolerance } from '../src/history.mjs';
import { defaultAdapter } from '../src/provider.mjs';
import { requestPair, fingerprint, readFingerprint, compareFingerprints } from '../src/fingerprint.mjs';
import { compareSettings } from '../src/settings.mjs';
import { verifyCandidate } from '../src/verify.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const onboardingHelp = `Project setup:\n  skilldelta init [DIRECTORY] [--preset edge-cases|http-boundaries|ui-boundaries|meter-data|extraction]\n  skilldelta doctor [--probe-worker] [--json]    Check local readiness without model calls\n  skilldelta run [--config FILE]    Load skilldelta.config.json automatically; CLI flags override it\n\nPaths in configuration are relative to the configuration file. Keys stay in SKILLDELTA_API_KEY.\n\n`;

async function selectedConfig(values) {
  if (values.config !== undefined) return path.resolve(values.config);
  const candidate = path.resolve('skilldelta.config.json');
  try { await stat(candidate); return candidate; } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}
async function verificationSettings(values) {
  // Preserve standalone --suite invocations, even in directories with a project config.
  if (values.config === undefined && values.suite !== undefined) return {};
  const file = await selectedConfig(values);
  return file ? loadProjectConfig(file) : {};
}
function cliOptions(values) {
  const names = { 'max-output-tokens': 'maxOutputTokens', 'timeout-ms': 'timeoutMs' };
  return Object.fromEntries(Object.entries(values).filter(([name]) => ['out','suite','skill','model','endpoint','adapter','trials','seed','max-output-tokens','timeout-ms','image'].includes(name)).map(([name,value]) => [names[name] ?? name, ['trials','seed','max-output-tokens','timeout-ms'].includes(name) ? Number(value) : value]));
}
const help = `SkillDelta — Does your agent skill actually help?\n\nUsage:\n  skilldelta demo [--out .skilldelta/demo]\n  skilldelta run --suite suite.json --skill SKILL.md --model MODEL --endpoint URL\n  skilldelta report results.json [--out DIRECTORY]\n  skilldelta fingerprint [SAVED.json] [--config FILE] [--json]   Compare request hashes offline\n  skilldelta preview --task ID [--config FILE] [--json]   Prints private request content offline\n  skilldelta tasks [--config FILE] [--suite FILE] [--json]\n  skilldelta verify [--config FILE] [--suite FILE] --task ID (--candidate DIRECTORY | --starter) [--image IMAGE] [--dry-run] [--log FILE] [--json]\n\nRun options:\n  --adapter NAME            chat-completions (default) or skilldelta-http-v1\n  --trials 3                 Repetitions per task and condition (1–100)\n  --seed 42                  Controls alternating condition order, not model randomness\n  --max-output-tokens 4096    Maximum output tokens per request\n  --timeout-ms 120000        Provider timeout per request\n  --image node:22-alpine     Docker image with Node.js; resolved to image ID\n  --out .skilldelta/run      Results JSON, report HTML, and SVG badge\n  --json                    With run --dry-run, emit the ordered batch plan as JSON\n  --expect-plan FILE        Require an exact match with a saved dry-run JSON plan\n  --max-attempts N          Pause after N new attempts (1–10000). Resume to continue.\n  --resume                  Continue the checkpoint in the selected output directory\n  --dry-run                 Validate offline. Add --resume to count remaining requests\n  --fail-on-regression      Exit 1 if skill task pass rate decreases\n\nReal runs use SKILLDELTA_API_KEY from the environment and require Docker.\nDemo uses bundled simulated code with real tests. It is not model evidence.\nNo API keys, generated code, or raw model responses are included in reports.\n`;

async function save(report, out) {
  await mkdir(out, { recursive: true });
  await atomicJson(path.join(out, 'results.json'), report);
  await writeFile(path.join(out, 'report.html'), renderReport(report));
  await writeFile(path.join(out, 'badge.svg'), renderBadge(report));
  console.log(`\n${report.summary.verdict}\nBaseline ${report.summary.baseline.passed}/${report.summary.baseline.total} → Skill ${report.summary.skill.passed}/${report.summary.skill.total}\nReport: ${path.resolve(out, 'report.html')}`);
}
async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: Object.fromEntries(['out','suite','skill','model','endpoint','adapter','trials','seed','max-output-tokens','timeout-ms','image','config','preset','expect-plan','max-attempts','max-task-regression-pp','task','candidate','log'].map(k => [k, { type: 'string' }]).concat(['help','version','dry-run','fail-on-regression','json','resume','starter','probe-worker'].map(k => [k, { type: 'boolean' }]))) });
  if (values.version) { console.log(packageInfo.version); return; }
  if (values.help || !positionals.length) { console.log(onboardingHelp + help + '\nSaved evaluations (read-only, no model calls):\n  skilldelta settings-diff RESULTS_OR_CHECKPOINT.json [--config FILE] [--json]\n  skilldelta history [DIRECTORY] [--json]\n  skilldelta compare PREVIOUS.json CURRENT.json [--json] [--fail-on-regression] [--max-task-regression-pp N]\n  skilldelta export-csv RESULTS_OR_CHECKPOINT.json\nComparison requires matching evaluation inputs; only the skill may change.\n'); return; }
  const [command, input] = positionals;
  if (command === 'settings-diff') {
    const allowed = ['config','adapter','model','max-output-tokens','timeout-ms','json'];
    if (positionals.length !== 2 || Object.keys(values).some(k => !allowed.includes(k))) {
      throw new Error('Usage: skilldelta settings-diff RESULTS_OR_CHECKPOINT.json [--config FILE] [--adapter NAME] [--model MODEL] [--max-output-tokens N] [--timeout-ms N] [--json]');
    }
    const config = await selectedConfig(values);
    const options = { ...(config ? await loadProjectConfig(config) : {}), ...cliOptions(values) };
    const result = compareSettings(await readCheckpoint(input), options);
    console.log(values.json ? JSON.stringify(result) :
      (result.match ? 'Provider settings match.' : 'Changed provider settings: ' + result.changed.join(', ')) +
      ' Endpoint, inputs and runtime were not checked.');
    if (!result.match) process.exitCode = 1;
    return;
  }
  if (command === 'preview' || command === 'fingerprint') {
    const hashes = command === 'fingerprint';
    const allowed = ['task','config','suite','skill','model','adapter','max-output-tokens','json'];
    const invalid = Object.keys(values).some(k => !allowed.includes(k));
    if (hashes && (invalid || values.task !== undefined || positionals.length > 2)) {
      throw new Error('Usage: skilldelta fingerprint [SAVED.json] [--config FILE] [--suite FILE] [--skill FILE] [--adapter NAME] [--model MODEL] [--max-output-tokens N] [--json]');
    }
    if (!hashes && (!values.task || positionals.length !== 1 || invalid)) {
      throw new Error('Usage: skilldelta preview --task ID [--config FILE] [--suite FILE] [--skill FILE] [--adapter NAME] [--model MODEL] [--max-output-tokens N] [--json]');
    }
    const file = await selectedConfig(values);
    const options = { ...(file ? await loadProjectConfig(file) : {}), ...cliOptions(values) };
    validateRunOptions(options);
    if (!options.suite || !options.skill) throw new Error('Request inspection requires a suite and skill. Run init or supply both paths.');
    const suite = await loadSuite(options.suite);
    const skill = await loadSkill(options.skill);
    let result;
    if (hashes) {
      const current = fingerprint(suite, skill, options);
      result = input === undefined ? current : compareFingerprints(await readFingerprint(input), current);
      if (result.match === false) process.exitCode = 1;
    } else {
      const task = suite.tasks.find(item => item.id === values.task);
      if (!task) throw new Error('Unknown task. Run skilldelta tasks to list available IDs.');
      result = requestPair(task, skill, options);
    }
    console.log(JSON.stringify(result, null, values.json ? 0 : 2));
    return;
  }
  if (command === 'export-csv') {
    if (positionals.length !== 2 || Object.keys(values).length) {
      throw new Error('Usage: skilldelta export-csv RESULTS_OR_CHECKPOINT.json');
    }
    process.stdout.write(exportAttemptsCsv(await readCheckpoint(input)));
    return;
  }
  if (!['demo','run','report','init','doctor','history','compare','verify','tasks'].includes(command)) throw new Error(`Unknown command: ${command}`);
  if (positionals.length > (command==='compare'?3:['report','init','history'].includes(command)?2:1)) throw new Error('Unexpected positional argument.');
  const accepted = command === 'tasks' ? ['config','suite','json'] : command === 'verify' ? ['config','suite','task','candidate','starter','image','dry-run','log','json'] : command==='compare'?['json','fail-on-regression','max-task-regression-pp']:command==='history'?['json']:command === 'init' ? ['preset'] : command === 'doctor' ? ['config','json','suite','skill','model','endpoint','adapter','trials','seed','max-output-tokens','timeout-ms','image','probe-worker'] : ['demo','report'].includes(command) ? ['out'] : ['out','suite','skill','model','endpoint','adapter','trials','seed','max-output-tokens','timeout-ms','image','config','dry-run','fail-on-regression','resume','max-attempts','expect-plan','json'];
  for (const key of Object.keys(values)) if (!accepted.includes(key)) throw new Error(`--${key} is not valid for ${command}.`);
  if (command === 'run' && values.json && !values['dry-run']) {
    throw new Error('run --json requires --dry-run. No evaluation started.');
  }
  if (command === 'tasks') {
    const settings = await verificationSettings(values);
    const input = values.suite ?? settings.suite;
    if (!input?.trim()) throw new Error('tasks needs --suite or a project config with a suite.');
    const suite = await loadSuite(input);
    const tasks = suite.tasks.map(task => ({
      id: task.id, title: task.title, editableFiles: task.editableFiles,
      starterFiles: task.editableFiles.filter(file => Object.hasOwn(task.starter, file)),
      timeoutMs: task.timeoutMs,
    }));
    if (values.json) console.log(JSON.stringify({ schemaVersion: 1, suite: suite.name, tasks }, null, 2));
    else {
      console.log(`${tasks.length} task(s) in ${JSON.stringify(suite.name)}`);
      for (const task of tasks) {
        console.log(`${task.id}  ${JSON.stringify(task.title)}`);
        console.log(`  Editable: ${task.editableFiles.join(', ')}`);
        console.log(`  Starter: ${task.starterFiles.join(', ') || '(none)'} | Timeout: ${task.timeoutMs} ms`);
      }
    }
    return;
  }
  if (command === 'verify') {
    const controller = new AbortController();
    let exitCode;
    const stop = code => { exitCode ??= code; controller.abort(); };
    const onInt = () => stop(130), onTerm = () => stop(143);
    process.on('SIGINT', onInt); process.on('SIGTERM', onTerm);
    try {
      const settings = await verificationSettings(values);
      const result = await verifyCandidate({
        suite: values.suite ?? settings.suite, taskId: values.task, candidate: values.candidate, starter: values.starter,
        image: values.image ?? settings.image, dryRun: values['dry-run'], log: values.log, signal: controller.signal,
      });
      if (values.json) console.log(JSON.stringify(result, null, 2));
      else if (result.status === 'ready') console.log((result.source === 'starter' ? 'Starter' : 'Candidate') + ' and verifier validated for ' + result.taskId + '. No Docker or provider commands ran.');
      else console.log(result.status.toUpperCase() + ' ' + result.taskId + (result.error ? ': ' + result.error : ''));
      if (result.status === 'failed') process.exitCode = 1;
      if (result.status === 'error') process.exitCode = 2;
    } catch (error) {
      if (!exitCode) throw error;
      process.exitCode = exitCode;
    } finally {
      process.removeListener('SIGINT', onInt); process.removeListener('SIGTERM', onTerm);
    }
    return;
  }
  if(command==='history'){
    const history=await listHistory(input??'.skilldelta');
    if(values.json)console.log(JSON.stringify(history,null,2));
    else {
      const safe=value=>JSON.stringify(value);
      console.log(history.scope);
      for(const run of history.runs)console.log(`${safe(run.createdAt)} · ${run.mode.toUpperCase()} · ${run.completedResults}/${run.expectedResults} attempts · ${run.summary.verdict} · ${safe(run.file)}`);
      for(const warning of history.warnings)console.log(`WARNING ${safe(warning.file)}: ${warning.message}`);
      if(!history.runs.length)console.log('No valid saved evaluations found.');
    }
    return;
  }
  if(command==='compare'){
    if(positionals.length!==3)throw new Error('Provide previous and current results/checkpoint files.');
    const rawTolerance = values['max-task-regression-pp'];
    const taskTolerance = rawTolerance === undefined ? undefined : parseRegressionTolerance(rawTolerance, '--max-task-regression-pp');
    const comparison=compareEvaluations(await readCheckpoint(input),await readCheckpoint(positionals[2]));
    const regressions = taskTolerance === undefined ? [] : comparison.tasks.filter(task => task.skillEffectPercentagePoints < -taskTolerance);
    if(values.json)console.log(JSON.stringify(comparison,null,2));
    else {
      console.log(`${comparison.simulated?'SIMULATED DEMO · ':''}${comparison.status.toUpperCase()}`);
      for(const reason of comparison.reasons)console.log(reason);
      if(comparison.changes){const c=comparison.changes;console.log(`Baseline change: ${c.baselinePercentagePoints.toFixed(1)} pp\nSkill change: ${c.skillPercentagePoints.toFixed(1)} pp\nChange in measured skill effect: ${c.skillEffectPercentagePoints.toFixed(1)} pp\nObserved samples only; no statistical significance or deterministic-model claim.`);}
    }
    if (!values.json) {
      for (const task of regressions) {
        console.log('Task ' + task.id + ': ' + task.skillEffectPercentagePoints.toFixed(2) + ' pp (allowed decrease: ' + taskTolerance + ')');
      }
    }
    if(comparison.status!=='comparable')process.exitCode=2;
    else if (regressions.length || (values['fail-on-regression'] && comparison.changes.skillEffectPercentagePoints < 0)) process.exitCode=1;
    return;
  }
  if (command === 'init') {
    const initialized = await initialize(input ?? '.', { preset: values.preset });
    console.log(`Created ${initialized.configPath}\nSet model and endpoint in that file, then run skilldelta doctor and skilldelta run --dry-run from the project directory.`); return;
  }
  if (command === 'doctor') {
    const diagnosis = await diagnose({ configPath: await selectedConfig(values), options: cliOptions(values), probeWorker: values['probe-worker'] });
    if (values.json) console.log(JSON.stringify(diagnosis, null, 2));
    else { for (const check of diagnosis.checks) console.log(`${check.status.toUpperCase()} ${check.name}: ${check.message}`); console.log(diagnosis.ok ? 'Ready for a live run; review any warnings.' : 'Resolve failed checks before a live run.'); }
    if (!diagnosis.ok) process.exitCode = 2; return;
  }
  if (command === 'report') {
    if (!input) throw new Error('Provide a results.json file.');
    const report = await readCheckpoint(input);
    if (report.schemaVersion !== 1 || !['demo','live'].includes(report.mode) || !Array.isArray(report.results) || !report.skill || typeof report.skill.name !== 'string' || report.results.some(r => !['baseline','skill'].includes(r.condition) || !['passed','failed','error'].includes(r.status) || typeof r.passed !== 'boolean' || r.passed !== (r.status === 'passed'))) throw new Error('Unsupported or invalid results file.');
    const cp = report.checkpoint;
    if ((!report.results.length && !cp) || (cp && (cp.version !== 1 || !/^[a-f0-9]{64}$/.test(cp.planSha256) || !Number.isSafeInteger(cp.expectedResults) || cp.expectedResults < 1 || cp.expectedResults > 10000 || cp.expectedResults < report.results.length || cp.complete !== (cp.expectedResults === report.results.length)))) throw new Error('Invalid checkpoint progress metadata.');
    report.summary = summarize(report.results, cp?.expectedResults ?? report.results.length);
    const reportOut = values.out ?? path.dirname(path.resolve(input));
    const artifactLock = await openRunDirectory(reportOut, { artifacts: true });
    try { await save(report, reportOut); } finally { await artifactLock.close(); }
    return;
  }
  const demo = command === 'demo';
  const configPath = demo ? undefined : await selectedConfig(values);
  const options = { ...(configPath ? await loadProjectConfig(configPath) : {}), ...cliOptions(values) };
  validateRunOptions(options);
  if (!demo && (!options.suite || !options.skill || !options.model || !options.endpoint)) throw new Error('run needs suite, skill, model, and endpoint in configuration or CLI flags. Run init or see --help.');
  const suite = await loadSuite(demo ? path.join(root, 'examples/suite.json') : options.suite);
  const skill = await loadSkill(demo ? path.join(root, 'examples/edge-cases/SKILL.md') : options.skill);
  const trials = integer(options.trials ?? (demo ? 1 : 3), 'trials', 1, 100);
  const seed = integer(options.seed ?? 42, 'seed', 0, 2147483647);
  const maxOutputTokens = integer(options.maxOutputTokens ?? 4096, 'max-output-tokens', 64, 32768);
  const timeoutMs = integer(options.timeoutMs ?? 120000, 'timeout-ms', 1000, 600000);
  const endpoint = demo ? undefined : validateEndpoint(options.endpoint);
  const out = options.out ?? (demo ? '.skilldelta/demo' : '.skilldelta/run');
  const maxAttempts = values['max-attempts'] === undefined ? undefined :
    integer(values['max-attempts'], 'max-attempts', 1, 10000);
  const plan = { suite, skill, model: options.model, endpoint, adapter: options.adapter, trials, seed, maxOutputTokens, timeoutMs };
  const saved = values.resume && values['dry-run']
    ? await readCheckpoint(path.join(out, 'checkpoint.json'))
    : undefined;
  const offline = { ...plan, image: options.image };
  const planFile = values['expect-plan'];
  let expected;
  if (planFile !== undefined) {
    try { expected = await readCheckpoint(planFile); }
    catch { throw new Error('Cannot read --expect-plan. Supply a regular UTF-8 dry-run JSON file up to 16 MiB.'); }
  }
  function checkExpected(checkpoint) {
    if (planFile !== undefined && !isDeepStrictEqual(expected, previewBatch(offline, checkpoint, maxAttempts))) {
      throw new Error('Batch differs from --expect-plan. Review a new run --dry-run --json before continuing.');
    }
  }
  if (values['dry-run']) checkExpected(saved);
  if (values.json) {
    console.log(JSON.stringify(previewBatch(offline, saved, maxAttempts), null, 2));
    return;
  }
  const preview = values.resume && values['dry-run'] ? previewResume(offline, saved) : null;
  if (preview) console.log('Resume preview · full plan');
  console.log(`SkillDelta · ${demo ? 'SIMULATED DEMO' : 'live evaluation'}\n${suite.tasks.length} tasks × ${trials} trials × 2 conditions = ${suite.tasks.length * trials * 2} ${demo ? 'fixture checks' : 'provider requests'}\n`);
  if (values['dry-run']) {
    console.log(`Adapter: ${options.adapter ?? defaultAdapter}\nMax output tokens per request: ${maxOutputTokens}\nSkill hash: ${skill.sha256}`);
    if (preview) {
      const { completed, remaining, errors, next, image } = preview;
      console.log(`Completed attempts: ${completed} (${errors} recorded errors)\nRemaining provider requests: ${remaining}`);
      console.log(next ? `Next: ${next.taskId} / ${next.condition} / trial ${next.trial}` : 'Checkpoint complete.');
      console.log(`Saved image: ${image}\nLive resume still needs to verify the resolved Docker image and acquire the output lock.`);
    }
    if (maxAttempts !== undefined) {
      const pending = preview?.remaining ?? suite.tasks.length * trials * 2;
      const count = Math.min(maxAttempts, pending);
      console.log(`Attempts this invocation: ${count}. Remaining after batch: ${pending - count}.`);
    }
    console.log('Validation passed. No provider requests or Docker commands executed.');
    return;
  }
  if (demo) console.log('Simulated outputs · real tests · not evidence of model performance\n');
  else console.log('Preparing Docker test image. Model requests may incur provider charges.');
  const storage = await openRunDirectory(out, { resume: Boolean(values.resume), artifacts: demo });
  const controller = new AbortController();
  let interruptedCode;
  let startedEvaluation = false;
  const stop = signal => { interruptedCode ??= signal === 'SIGINT' ? 130 : 143; controller.abort(); };
  const onInt = () => stop('SIGINT'), onTerm = () => stop('SIGTERM');
  process.on('SIGINT', onInt); process.on('SIGTERM', onTerm);
  try {
    // The checkpoint must be read under the output lock, before any Docker or model calls.
    checkExpected(storage.checkpoint);
    const image = demo ? undefined : await prepareDocker(options.image ?? 'node:22-alpine', { signal: controller.signal });
    const demoSolutions = demo ? JSON.parse(await readFile(path.join(root, 'examples/demo-solutions.json'), 'utf8')) : undefined;
    startedEvaluation = true;
    const report = await runEvaluation({ ...plan, maxAttempts, key: process.env.SKILLDELTA_API_KEY, image, demoSolutions,
      signal: controller.signal, resumeReport: storage?.checkpoint, onCheckpoint: storage?.write,
      onProgress: row => { if (row.phase === 'start') console.log(`  ${row.taskId} / ${row.condition} / trial ${row.trial} …`); else console.log(`    ${row.status.toUpperCase()} (${row.durationMs} ms)`); } });
    await save(report, out);
    if (!report.checkpoint.complete && maxAttempts !== undefined && !interruptedCode) {
      const remaining = report.checkpoint.expectedResults - report.results.length;
      console.log(`Attempt limit reached. ${remaining} pending. Continue with run --resume and the same settings and output directory.`);
    } else if (!report.checkpoint.complete) console.log(demo ? 'Demo interrupted. Run demo again to restart its simulated checks.' : 'Interrupted. Completed attempts are saved; use the same settings and --out with run --resume.');
    if (interruptedCode) process.exitCode = interruptedCode;
    else if (!report.checkpoint.complete || report.summary.errors) process.exitCode = 2;
    else if (values['fail-on-regression'] && report.summary.deltaPercentagePoints < 0) process.exitCode = 1;
  } catch (error) {
    if (!controller.signal.aborted || startedEvaluation) throw error;
    console.log('Interrupted during preparation. No new attempt was recorded.');
    process.exitCode = interruptedCode;
  } finally {
    process.removeListener('SIGINT', onInt); process.removeListener('SIGTERM', onTerm);
    await storage?.close();
  }
}
main().catch(error => { console.error(`SkillDelta: ${error.message}`); process.exitCode = 2; });
