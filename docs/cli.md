# CLI reference

## Check for request drift

From an initialized project, save a snapshot in UTF-8 and compare it after an edit.

    skilldelta fingerprint > requests.json
    skilldelta fingerprint requests.json

Both invocations print JSON. Add --json for compact output. A comparison exits 0 on a match, 1 for drift, or 2 for invalid input. Inspect added and removed IDs, changed task conditions and metadata changes. After changing only the skill, expect changes to the skill condition for each task. If a baseline changes, inspect it locally with preview. Review a new snapshot before replacing the old file.

The manifest stores task IDs, adapter, model placeholder status and SHA-256 digests of the exact serialized preview bodies. Treat it as project data. IDs are visible and hashes can reveal guesses about predictable content. The command makes no model calls. Use the same options as preview except --task. The entire suite is compared by ID. Body order within a request matters, including starter file key order.

This checks provider input only. Changes to grading tests, endpoint, credentials, trial schedule and worker-side transformations are outside its scope. Use run --dry-run --json and --expect-plan to guard a specific batch.

## Preview a request pair

    skilldelta init meters --preset meter-data
    cd meters
    skilldelta preview --task power-sum
    skilldelta preview --task meter-windows --adapter skilldelta-http-v1 --model example --json

Preview prints pretty JSON by default. Use --json for a compact single line. The baseline and skill fields use the same request builder as run. Both include task instructions and starter files. Only the skill condition includes the skill text. Keep stdout private, especially in CI. The command omits headers, endpoint and verifier sources, writes no reports and contacts no model or worker. Text inside your own files is printed verbatim as JSON and may contain secrets.

Use --config FILE or the current project's configuration. Override --suite, --skill, --adapter, --model or --max-output-tokens just as for run. Without a model, modelPlaceholder is true and the example model is preview-only. A worker may transform its HTTP request further. This preview does not validate provider acceptance or estimate cost.


Use Node.js 22 or newer. These examples use the installed `skilldelta` executable; from a source checkout, replace `skilldelta` with `node bin/skilldelta.mjs`. The CLI uses only Node's built-in modules. See [installation and packaging](packaging.md).

## `init`

```sh
skilldelta init my-evaluation
cd my-evaluation
```

Creates `skilldelta.config.json` and a `skilldelta/` directory containing the starter suite, skill, and executable task checks. Omit the directory to use the current directory. Initialization refuses to overwrite an existing config or `skilldelta/` directory, and refuses symbolic-link directory components.

For ideal separation balances, run `skilldelta init wash --preset extraction`. See the [model assumptions](../examples/extraction/README.md).

For measurements with mixed units or gaps, try the [meter-data benchmark](../examples/meter-data/README.md) with `skilldelta init meters --preset meter-data`.

Choose the default `edge-cases` preset, `ui-boundaries` for stale search and grid paste tasks, or `http-boundaries` for retry, range, and streaming tasks. [UI benchmark](../examples/ui-boundaries/README.md) · [HTTP benchmark](../examples/http-boundaries/README.md)

The generated configuration is:

```json
{
  "schemaVersion": 1,
  "suite": "skilldelta/suite.json",
  "skill": "skilldelta/edge-cases/SKILL.md",
  "model": null,
  "endpoint": null,
  "adapter": "chat-completions",
  "trials": 3,
  "seed": 42,
  "maxOutputTokens": 4096,
  "timeoutMs": 120000,
  "image": "node:22-alpine",
  "out": ".skilldelta/run"
}
```

Set `model` and `endpoint` before running an evaluation, or supply them as CLI flags. Initialization makes no provider requests and does not require Docker.

## Configuration

`run` and `doctor` automatically load `skilldelta.config.json` from the current working directory if it exists. Discovery does not search parent directories. Use `--config FILE` to select another file.

Configuration values override built-in defaults; CLI options override configuration values. The `suite`, `skill`, and `out` paths in a config are resolved relative to the config file. Paths passed on the command line are relative to the current working directory.

Use the keys shown above, with numeric JSON values for numeric settings. The config uses `maxOutputTokens` and `timeoutMs`; their CLI flags are `--max-output-tokens` and `--timeout-ms`. Unknown config keys are rejected. Credentials belong in `SKILLDELTA_API_KEY`, never in this file.

## `doctor`

```sh
skilldelta doctor
skilldelta doctor --config path/to/skilldelta.config.json --json
```

Checks Node.js, config validity, suite and test-file readability, skill contents, model and endpoint settings, API-key presence, Docker with Linux containers, and local image availability. It accepts the run settings below except `--out`, `--dry-run`, and `--fail-on-regression`, so you can check CLI overrides too.

The default check reads local setup. Docker checks use version, daemon information, and local image inspection. Running doctor never executes tests, calls a model, or pulls an image.

Use `--probe-worker` with the bundled Codex worker and the `skilldelta-http-v1` adapter to check its running address, local bearer authentication, and exact model label. The probe only accepts a `http://127.0.0.1:PORT/evaluate` URL and sends a GET with a three-second deadline. A busy worker or a client timeout at or below the worker’s timeout produces a warning. Provider account authentication and access to the selected model remain live-run checks. [Worker setup](adapters.md#run-the-codex-cli-worker)

Missing `SKILLDELTA_API_KEY` is a warning because some local providers accept unauthenticated requests. A missing local verification image is a warning because a live run may pull it. Missing required settings, invalid inputs, or unavailable Linux Docker produce failing checks and exit code `2`. Warnings alone do not fail the command.

`--json` emits an object with `ok` and a `checks` array. Each check contains `name`, `status` (`pass`, `warn`, or `fail`), and a diagnostic `message`. Key values are not printed.

## `demo`

```sh
skilldelta demo
skilldelta demo --out .skilldelta/another-demo
```

Runs the bundled deterministic solutions against real executable tests and writes `.skilldelta/demo/results.json`, `report.html`, and `badge.svg` by default. It uses fixtures from the installed package and does not load project configuration.

This command does not call a model. It needs neither Docker nor credentials. It executes only the bundled demo code locally. The deliberately different solutions illustrate success and failure; they are not a benchmark of a real model.

## `run`

After initializing a project and setting its model and endpoint:

```sh
skilldelta run --dry-run
skilldelta run
```

With an explicit configuration file and CLI override:

```sh
skilldelta run --config my-evaluation/skilldelta.config.json --trials 5 --dry-run
```

All required inputs can also be supplied without a config. For example, from a source checkout:

```sh
node bin/skilldelta.mjs run --suite examples/suite.json --skill examples/edge-cases/SKILL.md --model YOUR_MODEL --endpoint https://YOUR_PROVIDER/v1/chat/completions --dry-run
```

Live runs require Docker with Linux containers. The selected Docker image must contain Node.js and be able to execute the suite's tests. Docker may need to download the image before verification can start. Model calls may incur provider charges.

| Option | Meaning |
| --- | --- |
| `--config PATH` | Project config; otherwise discover `skilldelta.config.json` in the current directory |
| `--suite PATH` | JSON task-suite file |
| `--skill PATH` | Skill Markdown file to include in the skill condition |
| `--model NAME` | Model identifier accepted by the provider |
| `--adapter NAME` | `chat-completions` (default) or `skilldelta-http-v1` for a custom agent worker |
| `--endpoint URL` | Full chat-completions endpoint; HTTPS is required except for loopback HTTP |
| `--trials N` | Number of repetitions of each task in each condition; default `3`, range `1–100` |
| `--out PATH` | Output directory; live runs default to `.skilldelta/run` |
| `--resume` | Continue `checkpoint.json` in the selected output directory with matching evaluation inputs |
| `--dry-run` | Validate inputs and show the planned call count without contacting the model or running Docker commands |
| `--max-output-tokens N` | Maximum requested output tokens per generation; default `4096`, range `64–32768` |
| `--timeout-ms N` | Model request timeout in milliseconds; default `120000`, range `1000–600000` |
| `--seed N` | Controls the parity of alternating condition order; default `42`, range `0–2147483647` |
| `--image NAME` | Verification image; default `node:22-alpine`, resolved to an immutable image ID for the run |
| `--fail-on-regression` | Exit with a failure when the skill's task pass rate is lower than the baseline |

The API key comes from `SKILLDELTA_API_KEY`. The key is used for the provider request and is not passed into verification containers. Configure it using your shell or CI secret store, not a checked-in file. Providers that accept unauthenticated requests can run without it.

The planned request count is `tasks × trials × 2`. The token limit caps requested output per call; it is not a dollar budget or a cap on billed input tokens.

The default adapter sends `messages`, `temperature: 0`, and `max_tokens` to a chat-completions endpoint. It expects `choices[0].message.content` to contain a JSON object with the following fields.

```json
{
  "files": {
    "solution.mjs": "export function example() { return 42; }\n"
  }
}
```

The answer must include every editable file and no other files or top-level properties. File paths must match the task's declared editable files. A syntactically valid answer can still fail its tests. Malformed model answers count as failed attempts. Provider and runner errors make the aggregate verdict inconclusive. To control how a coding agent receives each task, use `--adapter skilldelta-http-v1` with a compatible worker. [Protocol contract](adapters.md)

The seed changes whether a pair starts with the baseline or skill condition; the order alternates across tasks and trials. It is not sent as a model random seed and is not a promise of deterministic output. Model versions, provider behavior, and machine load can affect repeated runs.

### Export a batch plan

```sh
skilldelta run --dry-run --json --max-attempts 2
skilldelta run --resume --dry-run --json --max-attempts 2
```

On success stdout contains one JSON object with `schemaVersion` 1. A fresh plan has `checkpoint: null`. Resume validates the saved plan and reports `savedImage` and `recordedErrors` under `checkpoint`. Invalid options and incompatible checkpoints exit 2 with a diagnostic on stderr. Live `run --json` without `--dry-run` is rejected before execution.

- `total`, `completed` and `remaining` describe the full schedule. Recorded failures and errors count as completed.
- `batchSize` and `attempts` describe this invocation in order, with `taskId`, `trial` and `condition` for each attempt. Without a limit the batch includes all remaining attempts.
- `remainingAfterBatch` and `nextAfterBatch` describe what would follow a finished batch. The next step is null at the end. A completed checkpoint yields an empty array.
- `adapter`, `skillSha256`, `trials`, `seed` and `maxOutputTokens` summarize the settings. The plan omits prompts, hidden tests, skill text, endpoint and credentials. Review task IDs before sharing.

An offline preview reports `dockerImageVerified` and `outputLockChecked` as false. A live run must still verify the image and acquire the lock. Another writer may advance the checkpoint after preview.

## Require a reviewed batch

```sh
skilldelta run --dry-run --json --max-attempts 2 > plan.json
skilldelta run --dry-run --max-attempts 2 --expect-plan plan.json
skilldelta run --max-attempts 2 --expect-plan plan.json
```

Only the last command executes the batch and may incur provider charges. For continued runs add `--resume` to every command and generate a new plan for each batch. Save the JSON as UTF-8 outside your results folder.

Version 0.19 adds `batchSha256` to previews. It covers evaluation inputs including the requested image, the attempt limit, and resumed run identity and results. The guard compares the entire parsed preview, including attempt order, after locking the output and before Docker preparation. A mismatch exits 2 without running attempts. Dry runs compare without taking a lock. Recreate older previews with the installed version.

This checks for accidental drift. Someone who can edit the plan can replace it. It does not pin mutable image tags, check provider behavior, enforce cost limits or prevent reuse in a fresh directory. Credentials and output paths are excluded. Existing checkpoint fingerprints stay compatible.

## Run in batches

Use `--max-attempts N` to stop after 1–10,000 new attempts per invocation. Add it to the command line each time you want a limit. You may change or omit it on resume. A completed error or failure counts as one attempt. An agent can make several internal model calls in one attempt, so the limit cannot enforce a spending budget.

```sh
skilldelta run --max-attempts 2 --dry-run
skilldelta run --max-attempts 2
skilldelta run --resume --max-attempts 4 --dry-run
skilldelta run --resume --max-attempts 4
skilldelta run --resume
```

An incomplete batch saves the checkpoint and inconclusive report and exits with code 2. This is also the error code. Check the message and saved checkpoint before continuing. The final command runs every remaining attempt. Use the original configuration and output directory throughout. Limits can split a baseline/skill pair.

## Interrupt and resume

Live evaluations atomically replace `checkpoint.json` after every completed attempt. The checkpoint retains outcomes, timing, reported usage and hashed input identity. It contains no API key, raw response, generated code, test source or skill text. It is a trusted local progress file, not a signed proof of execution. Review task titles and other metadata before sharing it.

Ctrl+C (`SIGINT`) or `SIGTERM` cancels the active provider request or test process. Docker verification performs container cleanup. Completed work is retained and a partial report is saved with an inconclusive verdict. Interrupted attempts are left pending. Resume with the same options/configuration and output directory:

```sh
skilldelta run --resume --out .skilldelta/run
```

Resume checks a fingerprint of the complete suite, skill, test contents, adapter, model, endpoint, seed, trial count, generation limits and resolved Docker image. A changed input is rejected before provider calls. The API key may rotate without invalidating progress. If an image tag now resolves differently, select the original image ID recorded in the saved `runtime` field or start a fresh run.

Completed successes, test failures and provider errors are all skipped on resume. There is no automatic retry of recorded errors. A fully completed checkpoint makes no additional model calls. Start a fresh run in a new output directory to measure changed settings or retry all outcomes.
Use `skilldelta run --resume --dry-run` with the original options and output directory to see remaining requests, retained errors and the next task, condition and trial. This reads a single checkpoint snapshot without creating a lock, writing files, contacting a provider or running Docker. A missing, malformed or incompatible checkpoint exits with code 2. The preview checks the plan against the saved image ID. A live resume still checks the current image resolution and output lock. A moving image tag or concurrent writer can change what happens at execution time.

This is attempt-level recovery, not exactly-once provider billing. A hard interruption after a request starts but before its outcome is saved may require that attempt again. The provider may continue or bill a cancelled request. Generated source is intentionally not checkpointed. A failure to save progress stops further requests.

Every writer holds `run.lock` in its output directory. A live run refuses existing result artifacts unless `--resume` is supplied. Demo/report commands refuse to overwrite a directory containing a live checkpoint. Ordinary report-only or demo outputs may be regenerated. For a live report rebuild, choose a separate `--out` directory.

After a hard kill or machine crash, `run.lock` can remain. Inspect its `host` and `pid`; only after confirming that process has stopped, remove that single lock file and run with `--resume`. If interruption happened during Docker preparation and no checkpoint exists yet, remove the verified-stale lock and start normally. Forced termination may also require manual removal of a leftover `skilldelta-*` Docker container. Automatic lock stealing is deliberately unsupported.

## `report`

```sh
skilldelta report .skilldelta/run/results.json --out .skilldelta/rebuilt
```

Recalculates the summary and writes `results.json`, `report.html`, and `badge.svg` from an existing result or checkpoint file without model calls or test execution. Without `--out`, it writes beside the input file, provided that directory has no live checkpoint. Use a separate `--out` to rebuild a live run. Existing ordinary report outputs are replaced under a directory lock. Incomplete checkpoints remain inconclusive. Review task titles and metadata before sharing any report.

## List benchmark tasks

```sh
skilldelta tasks
skilldelta tasks --suite examples/suite.json --json
```

Lists each task ID, title, editable paths, declared starter paths, and timeout in suite order. The same config discovery and `--suite` precedence apply as for `verify`. It validates the suite and verifier files without executing code or contacting a provider. JSON output uses `schemaVersion: 1` and includes only the suite name and task metadata. Invalid input exits 2.

## Verify a local candidate

```sh
skilldelta verify --suite suite.json --task my-task --candidate path/to/solution --log verifier.log
skilldelta verify --suite suite.json --task my-task --candidate path/to/solution --dry-run --json
skilldelta verify --task my-task --starter
```

Choose either `--candidate DIRECTORY` or `--starter`. A candidate directory must contain the task’s editable files at their declared relative paths. Other files are ignored. Declared files must resolve inside the directory and be regular UTF-8 files up to 256 KiB each. The starter option takes files directly from the suite and requires at least one starter file. Its JSON receipt includes `"source": "starter"`. A failing starter check exits 1, like any other solution that fails the verifier.

Without `--suite`, verification loads `skilldelta.config.json` in the current directory. Use `--config FILE` to select another config. An explicit `--suite` or `--image` overrides the corresponding setting. An explicit `--suite` without `--config` runs independently of any config in the current directory.

Verification uses the task's normal timeout and the same isolated Docker verifier as a live evaluation. The default image is `node:22-alpine`. Use `--image` to select the same image as the live workflow. An uncached image can require a Docker registry download. `--dry-run` validates inputs without Docker or provider calls. No model credentials are needed.

Use a known-good solution to confirm the verifier accepts it, then run a deliberately faulty solution to check that it fails. Exit 0 means pass (or a valid dry run), 1 means the verifier failed, and 2 means invalid input or a runtime setup error. On valid inputs, `--json` returns the task ID, result, file count, and resolved image ID for a real verification. It omits candidate source and raw verifier output. Use `--log FILE` on a real verification to save the first 64,000 captured characters of combined test output to a new local file, with terminal control characters removed. This can contain verifier assertions or data printed by the candidate. Keep it local unless you have reviewed it. Existing files are preserved. The command does not create a paired evaluation or checkpoint.

## History and compare

```sh
skilldelta history [DIRECTORY] [--json]
skilldelta compare PREVIOUS.json CURRENT.json [--json] [--fail-on-regression] [--max-task-regression-pp N]
```

The history directory defaults to `.skilldelta`. The command reads that directory and its immediate child directories, looking for `checkpoint.json` first, then `results.json`. It does not recurse into further descendants or follow symlinked files/folders. Up to 100 child folders and 1000 root entries are accepted. Invalid candidates produce warnings rather than disappearing silently; an invalid preferred checkpoint does not fall back to an older result. History performs no writes. JSON output includes local filenames, run metadata and recomputed summaries, so review it before sharing.

Comparisons require two distinct evaluation IDs and comparison identity version 1, written by SkillDelta 0.4 or newer. The hashed identity covers the full loaded suite and hidden tests, adapter, provider endpoint, model identifier, seed, trial count, resolved Docker image, generation limits and demo fixtures where relevant. Only the skill is excluded. The endpoint and hidden source remain undisclosed. Disclosed metadata is checked too. Demo/live mixtures are incompatible, and demo comparisons are explicitly labeled simulated. Old reports with missing input fingerprints remain available in history. Resuming an old checkpoint with unchanged inputs records the comparison identity from the validated current plan.

Both runs must contain all expected unique task/trial/condition outcomes and no provider/runtime errors before changes are calculated. Stored summaries are ignored. The JSON comparison reports previous/current summaries, per-task pass counts and effect changes, and three overall changes in percentage points:

- Baseline pass rate: current minus previous.
- Skill pass rate: current minus previous.
- Measured skill effect: current `(skill - baseline)` minus previous `(skill - baseline)`.

For example, a baseline change from 40% to 60% and a skill change from 60% to 80% leave the measured skill effect unchanged at +20 percentage points. The comparison gate uses the change in that effect. It does not gate the current skill's absolute pass rate. Use `--max-task-regression-pp N` to fail when an individual task's effect declines by more than N percentage points, even if the overall effect is unchanged. A decrease equal to N passes. The task tolerance accepts decimal values from 0 to 200 and can be combined with `--fail-on-regression`. Small trial counts make individual task changes coarse. Comparisons emit JSON to stdout with `--json`; shell redirection can save it. They never update input files or output directories.

To try the workflow without a model or Docker:

```sh
skilldelta demo --out .skilldelta/demo-before
skilldelta demo --out .skilldelta/demo-after
skilldelta history .skilldelta
skilldelta compare .skilldelta/demo-before/results.json .skilldelta/demo-after/results.json --json
```

These two deterministic fixture runs should show zero change and are not model evidence. Matching fingerprints do not prove the model/provider stayed unchanged behind an identifier, equal hardware performance, matched model random seeds, statistical significance, or file authenticity. Hashes are reproducible local identifiers; edited reports can be fabricated. Inspect representative failures and repeat live evaluations before drawing a conclusion. Run these commands against a stable local directory; history is not a transaction across concurrently changing folders.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Command completed; ordinary test failures alone do not make a comparison command fail |
| `1` | The optional regression gate failed |
| `2` | Invalid input, incompatible/inconclusive saved comparison, provider failure, execution error, or a failing `doctor` check |
| `130` / `143` | Interrupted by SIGINT / SIGTERM; saved progress can be resumed once an evaluation has started |

The JSON report retains individual outcomes so CI can implement a stricter project-specific policy. Use `skilldelta --help` for command help and `skilldelta --version` for the package version.

## Compare provider settings

Before repeating an evaluation, compare your intended request settings to the metadata in a live checkpoint or results file.

    skilldelta settings-diff .skilldelta/run/results.json
    skilldelta settings-diff previous.json --adapter skilldelta-http-v1 --timeout-ms 90000 --json

The command resolves the project config and CLI overrides exactly as for a live run. Supply a model in the config or via `--model`. It checks model, adapter (absent on older chat runs), maxOutputTokens and timeoutMs. Output lists field names only. No request bodies, model names, credentials or endpoint values are printed. A match exits 0 and a difference exits 1. Treat errors as failures. The JSON output has schemaVersion, match, changed and checked fields.

No Docker, endpoint, API key or suite files are required. The reader accepts live metadata from UTF-8 JSON files up to 16 MiB. It does not validate scores or attempt records. The report omits the endpoint address. This check cannot establish full compatibility or permission to resume. Use run --resume --dry-run for the checkpoint plan check.
