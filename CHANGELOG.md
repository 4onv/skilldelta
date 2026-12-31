# Changelog

## 0.25.0 — 2026-12-31

- Compare current provider settings with a live checkpoint or report offline using `settings-diff`. Only field names appear in the output.

## 0.24.0 — 2026-12-29

- Add an extraction preset with two executable benchmarks for loaded washes and countercurrent stage counts.

## 0.23.0 — 2026-12-27

- Run offline request drift checks in GitHub Actions with counts only, including on malformed inputs.

## 0.22.0 — 2026-12-25

- Save and compare per-task request hashes offline. Separate baseline and skill changes, including task additions and removals.

## 0.21.0 — 2026-12-23

- Inspect both request bodies offline with preview for Chat Completions and HTTP v1. Exercise both meter tasks against a simulated Codex process through the real worker.

## 0.20.0 — 2026-12-21

- Add the meter-data preset with exact unit conversion and interval coverage tasks. Each verifier rejects an unimplemented starter and a plausible faulty solution.

## 0.19.0 — 2026-12-19

- Use `run --expect-plan FILE` to reject a changed evaluation or advanced checkpoint before preparing Docker or sending provider requests. Export a fresh plan with `run --dry-run --json`.

## 0.18.0 — 2026-12-17

- Export ordered batch plans with `run --dry-run --json`, including resumed attempts and remaining work.

## 0.17.0 — 2026-12-15

- Pause live evaluations after a chosen number of new attempts with `--max-attempts`. Preview batch sizes offline and resume with a different limit.

## 0.16.0 — 2026-12-13

- Preview remaining requests, recorded errors and the next attempt offline with `run --resume --dry-run`. Both preview and live resume now reject inconsistent progress counts.

## 0.15.0 — 2026-12-09

- Add an opt-in worker probe to doctor. Check the bundled Codex worker’s address, local authentication, model label, and timeout before starting an evaluation.

## 0.14.1 — 2026-12-07

- Add a benchmark authoring walkthrough backed by a pinned upstream implementation and a synthetic Unicode shortcut. Verify the controls with Docker and check the bundled suite after offline installation.

## 0.14.0 — 2026-12-05

- Add `skilldelta tasks` to list task IDs, editable files, starter files, and timeouts from an initialized project or standalone suite. JSON output supports benchmark authoring tools.

## 0.13.0 — 2026-12-03

- Run a suite's declared starter files directly with `skilldelta verify --starter`. Check that a verifier rejects unfinished starter code before an evaluation.
- Let `verify` read the suite and Docker image from an initialized project. An explicit `--suite` still works on its own.

## 0.12.1 — 2026-12-01

- Save an optional local verifier log with `skilldelta verify --log FILE`. It captures bounded subprocess output for debugging, preserves an existing log file, and keeps command summaries free of raw test output.

## 0.12.0 — 2026-11-29

- Add `skilldelta verify` to run one task's suite verifier against a local candidate in the normal Docker environment, without configuring a model. A dry run checks inputs without invoking Docker.

## 0.11.0 — 2026-11-27

- Add the installable `ui-boundaries` preset for stale request state and atomic grid paste. Exercise both verifiers against hand-written reference and faulty solutions and validate the preset after a clean offline install.

## 0.10.0 — 2026-11-25

- Report each task's change in measured skill effect. Add an optional task-level tolerance to the saved comparison CLI and GitHub Action so aggregate totals cannot hide an individual task's decline.

## 0.9.1 — 2026-11-21

- Stop accepting requests when the Codex worker receives Ctrl+C or SIGTERM. Cancel the active subprocess and wait for temporary workspace cleanup before exiting.

## 0.9.0 — 2026-11-19

- Export completed attempts from saved results or checkpoints as CSV, including simulation and completion flags and blank cells for unknown token counts.

## 0.8.0 — 2026-11-19

- Add the installable `skilldelta-codex` worker for Codex CLI 0.167.2+, with fresh workspaces, structured final files, version-qualified model labels and subprocess cancellation.
- Verify the executable contract with a synthetic subprocess, HTTP evaluations and Docker tests. Native startup checks use only `--version`; paid model behavior remains unverified.
- Reject invalid UTF-8 and nonregular suite, skill, verifier and configuration inputs through a bounded shared reader. Preserve valid existing text fingerprints.
- Extend bounded Windows package-smoke cleanup retries after a transient directory lock caused CI to fail after its assertions passed.

## 0.7.0 — 2026-11-17

- Add the versioned `skilldelta-http-v1` adapter for user-run coding-agent workers, alongside the default chat-completions adapter.
- Bind the adapter to resume and comparison identities while preserving existing chat-completions fingerprints.
- Ship a synthetic loopback worker and verify its evaluation through the CLI and Docker without model calls.

## 0.6.0

- Add an installable `http-boundaries` benchmark preset covering Retry-After delays, byte-range handling, and incremental NDJSON parsing.
- Verify each benchmark with a reference and a deliberately flawed implementation. Keep those implementations out of the release tarball.
- Exercise scaffolding and dry-run validation for the new preset from a clean offline install.

## 0.5.0 — 2026-11-11

- Add a reusable GitHub Action for saved-run regressions with an inclusive percentage-point tolerance, explicit failure statuses, step outputs, and a job summary.
- Compute changes from integer pass counts to avoid false regression failures when the measured effect is unchanged.
- Verify the action through the GitHub runner on Ubuntu and Windows using synthetic evaluations.

## 0.4.0 — 2026-11-09

- List saved results and checkpoints with read-only `history`, explicit scan bounds and invalid-file warnings.
- Compare distinct evaluations across skill revisions using a fingerprint of all non-skill evaluation inputs; keep incomplete, errored and incompatible samples inconclusive.
- Recompute outcomes instead of trusting saved summaries; expose baseline, skill and measured-effect changes separately, with an optional gate on effect regression.
- Verify the installed history/compare workflow offline in the package smoke test. No provider calls or package-registry publication.

## 0.3.0 — 2026-11-07

- Save every completed live attempt in an atomic checkpoint and resume only pending attempts with validated evaluation inputs.
- Cancel provider requests and verifiers on SIGINT/SIGTERM, preserve partial results and mark incomplete reports/badges inconclusive.
- Lock output directories and prevent live artifacts from accidental overwrite by fresh runs, demos or report rebuilds.
- Exercise interruption and resume through the CLI with a local mock provider and real Docker; document hard-kill recovery and in-flight billing limits.

## 0.2.0 — 2026-11-01

- Package the CLI as `@4onv/skilldelta`, distributed as a GitHub release tarball with the `skilldelta` executable. No npm registry publication.
- Add `init [DIRECTORY]` to create an editable configuration and starter suite without overwriting existing project files.
- Add read-only `doctor` diagnostics for configuration, Node.js, Docker, local image availability, and API-key presence, including JSON output. Diagnostics make no model requests or image pulls.
- Load project configuration automatically from the current directory or explicitly with `--config`. CLI flags override config values, and config paths resolve relative to the config file.
- Include documentation and security guidance in the package, with a clean offline installation smoke test in the Windows/Ubuntu and Node.js 22/24 CI matrix.

Checkpoint/resume, history/comparison, and the reusable GitHub Action arrived in later releases. The evaluation protocol remains single-turn code generation.

## 0.1.0 — 2026-11-01

- Introduce paired baseline/skill evaluations with held-out executable tests, Docker isolation for live generated code, and a compatible chat-completions provider interface.
- Add JSON results, standalone HTML reports, SVG badges, and an optional regression gate.
- Include three starter tasks and a visibly simulated demo with real tests, plus unit and Docker integration CI.
