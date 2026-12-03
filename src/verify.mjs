import path from 'node:path';
import { realpath, stat, writeFile } from 'node:fs/promises';
import { loadSuite, readSmall } from './config.mjs';
import { checkFiles, prepareDocker } from './execute.mjs';
import { validateRunOptions } from './onboarding.mjs';

async function candidateEntries(candidate, editableFiles) {
  let root;
  try {
    root = await realpath(candidate);
    if (!(await stat(root)).isDirectory()) throw new Error('Not a directory');
  } catch {
    throw new Error('Candidate must be a readable directory.');
  }

  const entries = [];
  for (const name of editableFiles) {
    let file;
    try {
      file = await realpath(path.join(root, name));
    } catch {
      throw new Error('Missing or unreadable candidate file: ' + name);
    }
    const relative = path.relative(root, file);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
      throw new Error('Candidate file resolves outside the candidate directory: ' + name);
    }
    if (!(await stat(file)).isFile()) throw new Error('Candidate input must be a regular file: ' + name);
    entries.push([name, await readSmall(file)]);
  }
  return entries;
}

export async function verifyCandidate({ suite, taskId, candidate, starter = false, image = 'node:22-alpine', dryRun = false, log, signal }) {
  if (!suite?.trim() || !taskId?.trim()) throw new Error('verify needs --suite (or a project config) and --task.');
  if (starter ? candidate !== undefined : !candidate?.trim()) {
    throw new Error('Choose exactly one of --candidate DIRECTORY and --starter.');
  }
  if (log !== undefined && (dryRun || !log.trim())) throw new Error('--log requires a filename and a real verification run.');
  signal?.throwIfAborted();
  validateRunOptions({ image });
  const loaded = await loadSuite(suite);
  const task = loaded.tasks.find(item => item.id === taskId);
  if (!task) throw new Error('The requested task does not exist in the suite.');

  const entries = starter ? Object.entries(task.starter) : await candidateEntries(candidate, task.editableFiles);
  if (starter && entries.length === 0) throw new Error('The requested task has no starter files.');
  const receipt = {
    schemaVersion: 1, mode: 'verification', taskId: task.id, fileCount: entries.length,
    ...(starter ? { source: 'starter' } : {}),
  };
  signal?.throwIfAborted();
  if (dryRun) return { ...receipt, status: 'ready' };
  const runtime = await prepareDocker(image, { signal });
  const { output, ...result } = await checkFiles({
    files: Object.fromEntries(entries), testSource: task.testSource,
    timeoutMs: task.timeoutMs, image: runtime, signal, captureOutput: log !== undefined,
  });
  if (log !== undefined) {
    try {
      await writeFile(log, output, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error('Verifier log already exists. Choose a new file.');
      throw new Error('Could not write the verifier log. Check the destination and permissions.');
    }
  }
  return { ...receipt, runtime, ...result };
}
