import path from 'node:path';
import { realpath, stat } from 'node:fs/promises';
import { loadSuite, readSmall } from './config.mjs';
import { checkFiles, prepareDocker } from './execute.mjs';
import { validateRunOptions } from './onboarding.mjs';

export async function verifyCandidate({ suite, taskId, candidate, image = 'node:22-alpine', dryRun = false, signal }) {
  if (!suite?.trim() || !taskId?.trim() || !candidate?.trim()) {
    throw new Error('verify needs --suite, --task, and --candidate.');
  }
  signal?.throwIfAborted();
  validateRunOptions({ image });
  const loaded = await loadSuite(suite);
  const task = loaded.tasks.find(item => item.id === taskId);
  if (!task) throw new Error('The requested task does not exist in the suite.');

  let root;
  try {
    root = await realpath(candidate);
    if (!(await stat(root)).isDirectory()) throw new Error('Not a directory');
  } catch {
    throw new Error('Candidate must be a readable directory.');
  }

  const entries = [];
  for (const name of task.editableFiles) {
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

  const receipt = { schemaVersion: 1, mode: 'verification', taskId: task.id, fileCount: entries.length };
  signal?.throwIfAborted();
  if (dryRun) return { ...receipt, status: 'ready' };
  const runtime = await prepareDocker(image, { signal });
  const result = await checkFiles({
    files: Object.fromEntries(entries), testSource: task.testSource,
    timeoutMs: task.timeoutMs, image: runtime, signal,
  });
  return { ...receipt, runtime, ...result };
}
