import { appendFile } from 'node:fs/promises';
import { loadSkill, loadSuite } from '../src/config.mjs';
import { loadProjectConfig } from '../src/onboarding.mjs';
import { fingerprint, compareFingerprints, readFingerprint } from '../src/fingerprint.mjs';

async function check() {
  const saved = await readFingerprint(process.env.INPUT_SNAPSHOT);
  const options = await loadProjectConfig(process.env.INPUT_CONFIG || 'skilldelta.config.json');
  const suite = await loadSuite(options.suite);
  const skill = await loadSkill(options.skill);
  const diff = compareFingerprints(saved, fingerprint(suite, skill, options));
  return {
    status: diff.match ? 'match' : 'drift',
    added: diff.added.length, removed: diff.removed.length,
    changed: diff.changed.length, metadata: diff.metadata.length,
  };
}

// Even error messages may contain paths, task IDs or excerpts from user data.
const result = await check().catch(() => ({status: 'invalid'}));
const outputs = Object.entries(result).map(([key, value]) => key + '=' + value);
try {
  await appendFile(process.env.GITHUB_OUTPUT, outputs.join('\n') + '\n');
  console.log('SkillDelta request check · ' + outputs.join(' '));
  process.exitCode = {match: 0, drift: 1, invalid: 2}[result.status];
} catch {
  console.error('Could not write GitHub Action outputs.');
  process.exitCode = 2;
}
