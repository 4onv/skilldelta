# Walk through benchmark authoring

Check that a benchmark accepts a known-good implementation and rejects both unfinished starter code and a plausible mistake. This one-task example uses the behavior of the upstream `escape-string-regexp` package as its contract. It avoids model calls.

Use Node.js 22+ and Docker with Linux containers. From a SkillDelta source checkout:

```sh
node bin/skilldelta.mjs tasks --suite examples/authoring/suite.json
node bin/skilldelta.mjs verify --suite examples/authoring/suite.json --task literal-regexp --starter
node bin/skilldelta.mjs verify --suite examples/authoring/suite.json --task literal-regexp --candidate fixtures/regexp/reference
node bin/skilldelta.mjs verify --suite examples/authoring/suite.json --task literal-regexp --candidate fixtures/regexp/shortcut --log shortcut.log
```

Expect exit codes **1, 0, 1** from the three verification commands. The starter simply returns its input. The reference is the upstream v5.0.0 implementation. The synthetic shortcut treats a hyphen like the other regex operators. Its transcript shows why testing only ordinary metacharacters would miss the mistake.

The suite, instructions, and verifier ship in the package. The candidate fixtures are part of the source checkout. A dry run can check the suite and candidate layout without Docker, and a real verification executes the test assertions. Use a new filename for each log.

To adapt the workflow, describe one behavior per test, record an independent reference, and include a small negative control that would pass weaker assertions. Compare the outcomes before spending model calls. These runs demonstrate verifier behavior only. [Pinned reference](https://github.com/sindresorhus/escape-string-regexp/blob/ba9a4473850cb367936417e97f1f2191b7cc67dd/index.js)
