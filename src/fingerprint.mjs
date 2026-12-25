import { readSmall, sha256 } from './config.mjs';
import { adapterPayload, validateAdapter } from './provider.mjs';

export function requestPair(task, skill, options) {
  const adapter = validateAdapter(options.adapter);
  const body = skillText => adapterPayload(adapter, { task, skillText,
    model: options.model ?? 'preview-only', maxOutputTokens: options.maxOutputTokens ?? 4096 });
  return { schemaVersion: 1, taskId: task.id, adapter, modelPlaceholder: options.model == null,
    baseline: body(''), skill: body(skill.text) };
}

export function fingerprint(suite, skill, options) {
  const tasks = suite.tasks.map(task => {
    const pair = requestPair(task, skill, options);
    return { id: task.id, baseline: sha256(JSON.stringify(pair.baseline)), skill: sha256(JSON.stringify(pair.skill)) };
  });
  tasks.sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { schemaVersion: 1, adapter: validateAdapter(options.adapter), modelPlaceholder: options.model == null, tasks };
}

const shape = (x, keys) => x && typeof x === 'object' && !Array.isArray(x)
  && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x,k));
const digest = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);

export async function readFingerprint(file) {
  try {
    const saved = JSON.parse((await readSmall(file, 64 * 1024)).replace(/^\uFEFF/,''));
    if (!shape(saved,['schemaVersion','adapter','modelPlaceholder','tasks']) || saved.schemaVersion !== 1 ||
        typeof saved.modelPlaceholder !== 'boolean' || !Array.isArray(saved.tasks) ||
        !saved.tasks.length || saved.tasks.length > 50) throw new Error();
    validateAdapter(saved.adapter);
    const ids = new Set();
    for (const t of saved.tasks) {
      if (!shape(t,['id','baseline','skill']) || typeof t.id !== 'string' ||
          !/^[a-z0-9][a-z0-9-]{0,63}$/.test(t.id) || ids.has(t.id) ||
          !digest(t.baseline) || !digest(t.skill)) throw new Error();
      ids.add(t.id);
    }
    return saved;
  } catch {
    throw new Error('Expected a saved SkillDelta fingerprint JSON file (UTF-8, up to 64 KiB).');
  }
}

export function compareFingerprints(previous, current) {
  const before = new Map(previous.tasks.map(t => [t.id,t]));
  const added = [], changed = [];
  for (const t of current.tasks) {
    const old = before.get(t.id);
    if (!old) { added.push(t.id); continue; }
    before.delete(t.id);
    const conditions = ['baseline','skill'].filter(key => old[key] !== t[key]);
    if (conditions.length) changed.push({ id:t.id, conditions });
  }
  const removed = [...before.keys()].sort();
  const metadata = ['adapter','modelPlaceholder'].filter(key => previous[key] !== current[key]);
  return { schemaVersion:1, match:!(added.length || removed.length || changed.length || metadata.length),
    added, removed, changed, metadata };
}
