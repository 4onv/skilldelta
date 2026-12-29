# Ideal liquid–liquid extraction benchmark

Run these commands from a SkillDelta checkout with Node.js 22 or later.

```sh
node bin/skilldelta.mjs init example-run --preset extraction
cd example-run
node ../bin/skilldelta.mjs tasks
node ../bin/skilldelta.mjs preview --task wash-train --json
```

The installed CLI uses `skilldelta init example-run --preset extraction`. Preview is offline. Keep the request content private when adapting the examples. Three trials on both tasks would issue twelve requests in a live evaluation.

Both exercises use synthetic inputs, immiscible carriers, a constant distribution ratio and ideal equilibrium. They test code against specified equations. They do not assess solvent choice, physical feasibility or agent quality on real processes.

- **wash-train** uses independent solvent charges. With carrier flow F and solvent flow S, outgoing extract solute divided by S equals K times outgoing raffinate solute divided by F. Both loadings are mass ratios. Check conservation including solute already in each wash. A 10 kg/h feed with equal carriers, K = 1 and incoming solvent solute of 2 kg/h splits into 6 kg/h in each phase.
- **stage-count** uses a single clean countercurrent solvent stream. For E = KS/F, the remaining fraction after n stages is the reciprocal of the geometric sum through power n. At E = 1 it is 1/(n+1). At E below one it approaches 1 − E. See [CMU’s separation models](https://kitchingroup.cheme.cmu.edu/differentiable-flowsheets/docs/unit-operations-chemical.html).

From the repository root, run `node --test test/fixtures.test.mjs` to exercise the trusted synthetic references, failing starters and two deliberate implementation mistakes. Candidate verification uses the standard SkillDelta sandbox. No model calls are needed for fixture checks.
