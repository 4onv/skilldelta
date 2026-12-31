<p align="center">
  <img src="assets/banner.svg" alt="SkillDelta — Does your skill actually help?" width="100%">
</p>

# SkillDelta

**Measure what a skill changes. Generate code with and without it, run the same held-out tests, and share the results.**

SkillDelta is a small, dependency-free CLI for paired evaluations of coding instructions. It produces an inspectable JSON result, a standalone HTML report, and an SVG badge.

- **Executable checks:** a task passes only when its complete test suite passes.
- **Paired comparisons:** every task runs both with and without the skill.
- **Isolated verification:** live generated code is tested in a resource-limited Docker container without network access or API credentials.
- **Portable reports:** one HTML file, no server, account, analytics, or external assets.

Run paired evaluations through a chat-completions endpoint, the bundled **Codex CLI worker**, or your own HTTP worker. Each path uses the same held-out tests, resumable checkpoints, and saved-run regression checks. [Connect Codex](docs/adapters.md#run-the-codex-cli-worker) · [UI benchmarks](examples/ui-boundaries/README.md) · [HTTP benchmarks](examples/http-boundaries/README.md) · [Action usage](docs/action.md)

## Try it in a minute

Install Node.js 22 or newer and download `4onv-skilldelta-0.25.0.tgz`. Run the following from the download directory. [Node.js](https://nodejs.org/) · [GitHub release](https://github.com/4onv/skilldelta/releases/tag/v0.25.0)

```sh
npm install -g ./4onv-skilldelta-0.25.0.tgz
skilldelta demo
```

The package is named `@4onv/skilldelta` and is distributed as a GitHub release artifact; it has **not been published to npm**. You can also run directly from source without installing dependencies:

```sh
git clone https://github.com/4onv/skilldelta.git
cd skilldelta
node bin/skilldelta.mjs demo
```

Open `.skilldelta/demo/report.html` in your browser. The demo needs neither an API key nor Docker.

**The demo uses simulated model outputs and real tests.** Its bundled examples deliberately produce **1/3 passing tasks without the skill and 3/3 with it**. Those numbers demonstrate the reporting workflow; they are not evidence that this skill improves any model.

You can also download and open the [sample report](examples/sample-report.html).

## Evaluate your own skill

You need Docker with Linux containers and a compatible endpoint. The default adapter uses `/v1/chat/completions`. Set `"adapter": "skilldelta-http-v1"` for a worker that implements the SkillDelta protocol. Live runs may incur provider charges. [Connect an agent](docs/adapters.md)

Create an editable evaluation project:

```sh
skilldelta init my-evaluation
cd my-evaluation
```

This creates `skilldelta.config.json` and a `skilldelta/` directory containing a starter skill and three executable tasks. Existing files are not overwritten. Set `model` and `endpoint` in the config; both start as `null` so you choose the provider explicitly. If your provider needs authentication, set `SKILLDELTA_API_KEY` in your shell. Keep credentials out of config files and command-line arguments.

Writing a benchmark? Run `skilldelta tasks` to find the task ID and expected filenames, then use `skilldelta verify --task TASK --starter` to check that the verifier rejects the starter. Pass `--candidate solution` to check a local implementation with the same Docker verifier used for evaluations. [Verifier workflow](docs/cli.md#verify-a-local-candidate)

Use the [request drift action](docs/action.md#request-drift) to catch provider input changes in CI without logging prompts or task IDs.

Check every request for changes offline. Save `skilldelta fingerprint > requests.json`, then run [`skilldelta fingerprint requests.json`](docs/cli.md#check-for-request-drift) after editing. It reports which tasks and conditions changed without printing prompts.

Before repeating a study, run `skilldelta settings-diff .skilldelta/run/results.json` to check for model, adapter, timeout or token budget changes offline. [What this checks](docs/cli.md#compare-provider-settings)

Inspect what the provider would receive before spending tokens. From an initialized project, use `skilldelta tasks` then [`skilldelta preview --task ID`](docs/cli.md#preview-a-request-pair). Keep the output private. It contains starter code and skill text.

Run `skilldelta init wash --preset extraction` for [two separation benchmarks](examples/extraction/README.md) covering loaded washes and countercurrent stage counts.

Try `skilldelta init meters --preset meter-data` to test [exact power conversion and gap-aware energy integration](examples/meter-data/README.md).

Use `skilldelta init ui-evaluation --preset ui-boundaries` for stale search results and grid paste, or `skilldelta init http-evaluation --preset http-boundaries` for retry, range, and streaming tasks.

```sh
skilldelta doctor
skilldelta run --dry-run
```

By default, `doctor` checks local configuration, Node.js, Docker, image availability, and key presence. With `--probe-worker`, it also checks the bundled Codex worker over loopback without a model call. `run --dry-run` validates the evaluation and planned call count without using Docker or a provider. You can also supply the model and endpoint as overrides.

```sh
skilldelta run --model YOUR_MODEL --endpoint https://YOUR_PROVIDER/v1/chat/completions --trials 3 --dry-run
```

Once configured, execute the evaluation:

```sh
skilldelta run
```

For scripts and CI, `skilldelta run --dry-run --json --max-attempts 2` lists the next two attempts in execution order without contacting a provider. Add `--resume` to account for an existing checkpoint. [JSON fields and limits](docs/cli.md#export-a-batch-plan)

Save a JSON preview and add `--expect-plan plan.json` to the same run to catch changed inputs or an advanced checkpoint before any provider call. [Guard a batch](docs/cli.md#require-a-reviewed-batch)

To try a small part of the full plan, start with `skilldelta run --max-attempts 2`. A paused batch exits with code 2 and saves an inconclusive report. Check the remaining work with `skilldelta run --resume --dry-run`. [Batch limits and exit codes](docs/cli.md#run-in-batches)

Each completed attempt is saved atomically to `checkpoint.json`. Ctrl+C cancels the active request or verifier, preserves completed work, and writes an explicitly inconclusive partial report. Resume with the same configuration and output directory:

```sh
skilldelta run --resume --dry-run  # Check the next task and remaining calls offline
skilldelta run --resume
```

Resume validates the suite, skill, tests, adapter, model, endpoint, generation settings and resolved Docker image. Completed failures and provider errors are retained too. An interrupted in-flight attempt is retried and may have already incurred a provider charge. Use a new `--out` directory for a fresh evaluation. [Recovery details](docs/cli.md#interrupt-and-resume)

Three tasks × three trials × two conditions means **18 model calls**. Both conditions use the same task prompt, starter files, and test suite. Only the skill condition receives the skill text. Test source is withheld from the model request.

`run` and `doctor` discover `skilldelta.config.json` in the current directory, or accept `--config FILE`. Paths in the config are relative to that file. Command-line flags override config values; command-line paths are relative to your current directory.

See [the evaluation guide](docs/evaluation.md) for suite authoring, methodology, and limitations, [the CLI reference](docs/cli.md) for options, or [the packaging guide](docs/packaging.md) for installation and artifact verification.

## Read the result

| Output | Purpose |
| --- | --- |
| `results.json` | Machine-readable results, task outcomes, timing, and reported token usage |
| `checkpoint.json` | Live-run progress used by `run --resume`; updated after every completed attempt |
| `report.html` | A standalone comparison with task filters and paired wins/losses/ties |
| `badge.svg` | A small result badge suitable for a README |

A positive delta means more complete task trials passed with the skill. It does **not** establish statistical significance or guarantee better performance on other tasks. Provider or runtime errors make the aggregate verdict **inconclusive**. Start with representative tasks, repeat the experiment, and inspect failures.

Rebuild a report from saved results:

```sh
skilldelta report .skilldelta/demo/results.json --out .skilldelta/rebuilt
```

Add `--fail-on-regression` to a live run when you want a negative pass-rate delta to fail your automation. Treat that as your chosen gate, not a statistical test.

## Compare saved evaluations

Keep each evaluation in its own output folder. List saved runs, then compare two runs that used the same evaluation inputs:

```sh
skilldelta history .skilldelta
skilldelta compare .skilldelta/before/results.json .skilldelta/after/results.json
skilldelta compare .skilldelta/before/results.json .skilldelta/after/results.json --json --fail-on-regression
```

These commands read saved files without executing tests or contacting a model. History inspects the root and its immediate run folders, preferring the latest atomic checkpoint to a possibly older results file. Comparisons require fingerprints recorded by version 0.4 or newer. The skill can change. The suite, tests, adapter, endpoint, model, seed, trials, generation settings and resolved runtime must agree. Earlier results still appear in history but cannot establish input compatibility.

The comparison separates baseline pass-rate change, skill pass-rate change and the change in the measured skill effect. `compare --fail-on-regression` exits 1 when that last quantity decreases. Use `--max-task-regression-pp N` to also catch an individual task decline hidden by an improvement elsewhere. Partial runs and provider/runtime errors stay inconclusive; incompatible inputs exit 2. Model randomness and provider drift remain possible even with matching fingerprints. Results are editable local observations, not signatures or statistical evidence. [Limits and examples](docs/cli.md#history-and-compare)

## Export attempts for analysis

```sh
skilldelta demo
skilldelta export-csv .skilldelta/demo/results.json > attempts.csv
```

The CSV has one row per completed attempt, with task ID, trial, condition, status, duration and reported token counts. Unknown token counts are blank. The `mode` and `run_complete` columns identify simulated and partial runs. You can also export a `checkpoint.json` while a run is in progress. Import `task_id` as text in spreadsheet software to preserve IDs such as `001`.

## Development

```sh
node --test
npm run test:package
node bin/skilldelta.mjs demo
```

CI runs the unit tests, demo, and a packed-package installation smoke test on Windows and Ubuntu with Node.js 22 and 24. The artifact check installs into a clean temporary prefix and exercises the installed commands. A separate Ubuntu job exercises Docker verification without calling a paid model.

CI also interrupts and resumes the CLI using a local mock provider and real Docker verification. The reusable GitHub Action checks compatible saved evaluations and can fail a workflow when the measured skill effect declines beyond your tolerance. [GitHub Action setup](docs/action.md)

Useful contributions include representative task suites, endpoint compatibility fixes, and clearer failure diagnostics. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) before adding a runner or publishing reports.

MIT licensed. Built for people who want evidence before adding more instructions.
