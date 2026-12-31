import { validateRunOptions } from './onboarding.mjs';
import { defaultAdapter } from './provider.mjs';

function providerSettings(options) {
  validateRunOptions(options);
  if (!options.model) throw new Error('Provide --model or set a model in the project configuration.');
  const { model, adapter = defaultAdapter, maxOutputTokens = 4096, timeoutMs = 120000 } = options;
  return { model, adapter, maxOutputTokens, timeoutMs };
}

export function compareSettings(saved, options) {
  const current = providerSettings(options);
  let previous;
  try {
    if (saved?.schemaVersion !== 1 || saved.mode !== 'live' || !Array.isArray(saved.results)) throw new Error();
    const { adapter, maxOutputTokens, timeoutMs } = saved.settings;
    if (!Number.isInteger(maxOutputTokens) || !Number.isInteger(timeoutMs)) throw new Error();
    previous = providerSettings({ model: saved.model, adapter, maxOutputTokens, timeoutMs });
  } catch {
    throw new Error('Expected a live SkillDelta report or checkpoint with recorded provider settings.');
  }
  const checked = Object.keys(current);
  const changed = checked.filter(name => previous[name] !== current[name]);
  return { schemaVersion: 1, match: changed.length === 0, checked, changed };
}
