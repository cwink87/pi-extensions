# Agent Guide

This repository is a single Pi package containing custom Pi extensions. The primary engineer is an AI coding agent; follow these conventions.

## Workflow

This is a test-first project.

1. Write or update a failing test for the behavior change.
2. Run `npm test` and confirm the new test fails for the expected reason.
3. Implement the smallest change that makes it pass.
4. Run `npm run check` (typecheck and tests) and confirm everything passes.
5. Run the affected smoke or eval suites described below and fix any failures or avoidable non-optimal tool-use traces before committing.
6. Commit only when all required checks pass. Before pushing, `npm run verify` must pass; the tracked pre-push hook runs it after `npm run hooks:install`.

Do not add CI workflows. Validation is local only.

When a change affects real Pi loading, command registration, `/todos` notifications, or session reconstruction, update and run the RPC smoke tests with `npm run smoke`. Do not commit while those smoke tests fail.

When a change affects a tool's description, parameters, `promptSnippet`, `promptGuidelines`, or agent-facing behavior, or adds or changes an agent-facing tool, update and run the model-driven eval with `npm run eval`.

- Review `.eval/latest.json` and `.eval/latest.md` for failing checks, wrong tool choices or arguments, unrelated tools, extra or redundant calls, pass rates, and average call counts.
- Treat failed checks, wrong actions or arguments, unrelated tool use, and avoidable extra or redundant calls as defects. Fix the tool metadata or implementation and rerun. Do not commit while eval checks fail or avoidable non-optimal behavior remains.
- Do not weaken assertions, loosen call-count bounds, or delete scenarios just to make an eval pass unless the expected product behavior intentionally changed.
- Use `npm run eval -- --scenario <name>` while iterating and `--runs 3` (or `PI_EVAL_RUNS`) when tuning to distinguish model variance from repeatable defects.
- If a residual eval failure is genuinely model variance rather than a fixable tool defect, rerun enough to establish the pattern and explain the evidence in the commit message. Eval reports are ignored by git; do not treat them as CI artifacts.
- Eval uses a temporary home and agent directory, so by default it relies on environment credentials such as `OPENROUTER_API_KEY`. To use stored Pi credentials, pass `--auth-from <agent-dir-or-auth.json>` or set `PI_EVAL_AUTH_FROM`; the file is copied into the temporary agent directory with private permissions and removed with it. During eval the `bash`, `write`, and `edit` built-in tools are excluded to reduce host side effects; `read` remains available. Do not treat eval isolation as a security boundary.

## Commands

- `npm install` — install development dependencies.
- `npm test` — run unit tests with Node's built-in test runner.
- `npm run smoke` — run deterministic real-Pi RPC smoke tests, including explicit-extension loading, local package-install discovery, command notifications, session-branch reconstruction, and live reload/tree navigation. Requires `pi` on `PATH` (or `PI_BIN`); these are not part of `npm test` or `npm run check`.
- `npm run eval` — run model-driven tool usability scenarios against the configured model and thinking level (override with `--model`/`PI_EVAL_MODEL`, `--thinking`/`PI_EVAL_THINKING`, `--runs`/`PI_EVAL_RUNS`; filter with `--scenario`). Writes `.eval/latest.json` and `.eval/latest.md` with per-scenario pass rates and call-count summaries. Paid, non-deterministic, and separate from `npm test`/`npm run check`.
- `npm run typecheck` — run `tsc --noEmit`.
- `npm run check` — run typecheck and unit tests.
- `npm run verify` — run check and smoke tests; the tracked pre-push hook executes this.
- `npm run verify:full` — run check, smoke tests, and the model eval.
- `npm run release:check` — run verify and the model eval with `--runs 3` for release repeatability.
- `npm run hooks:install` — configure Git to use the tracked `.githooks/` pre-push hook.
- `pi -e ./extensions/todo.ts` — load the package's extension directly for manual checks.

## Layout

- `extensions/` — Pi extension entry points. Keep these thin: event wiring, tool and command registration.
- `src/` — pure, testable logic that does not import Pi runtime APIs.
- `tests/` — `node:test` unit tests.
- `tests/smoke/` — real-Pi RPC smoke tests, the `pi-rpc.ts` JSONL client helper, and the test-only `helpers/session-control.ts` extension for live reload/tree navigation.
- `tests/eval/` — model-driven tool usability eval scenarios, report writer, and the testable `harness.ts` aggregation/parsing module. Reports are written to ignored `.eval/`.
- `templates/extension/` — copyable scaffold for a new extension. Its files are typechecked and tested with the main suite.
- `docs/adding-extensions.md` — step-by-step checklist for adding an extension.
- `docs/releasing.md` — release verification, tagging, and install-check checklist.
- `.githooks/pre-push` — tracked pre-push hook that runs `npm run verify`.
- `package.json` — package metadata, scripts, and the `pi.extensions` manifest.

## Adding an Extension

Start from `templates/extension/` and follow `docs/adding-extensions.md`. At minimum:

1. Write failing tests under `tests/` before implementing behavior.
2. Add the thin entry point under `extensions/` and pure logic under `src/`.
3. Register the entry point in `package.json` under `pi.extensions`. The package manifest tests enforce that this list stays in sync with `extensions/`.
4. Document the extension in `README.md`, add a `CHANGELOG.md` entry, and bump the package version.
5. Run `npm run verify`; add or update eval scenarios and run `npm run eval` when the extension exposes or changes an agent-facing tool. Fix failures and non-optimal tool-use traces before committing.

## Code Conventions

- Follow `.editorconfig`: tabs for TypeScript, two spaces for JSON, Markdown, and YAML.
- Keep TypeScript strict and compatible with Node's native type stripping: use erasable syntax only (no enums, namespaces, or parameter properties) and explicit `.ts` extensions on relative imports.
- Put host-provided packages (`@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, `typebox`) in `peerDependencies` only. Never move them to `dependencies`.
- Keep behavior out of extension glue where possible. Pure state transformations and formatting belong in `src/` so they can be tested without a Pi runtime.
- Add unit tests for every new tool action, command behavior, edge case, and state reconstruction path. Use `node:test`, `node:assert/strict`, and fakes for `ExtensionAPI`/`ExtensionContext` for fast tests. Use `tests/smoke/` for the real Pi RPC harness; keep smoke tests deterministic and model-free, using crafted session fixtures for reconstruction paths.
- Keep the scaffold in `templates/extension/` in sync with the established pattern. It is included in typechecking and tests.
- Preserve session-branch semantics: todo state must be reconstructed from tool result details on the active branch, not from external files.

## Commit Messages

Use Tim Pope's Git commit style:

- Subject line: imperative mood, no trailing period, 50 characters or fewer.
- Blank line after the subject.
- Body: wrapped at 72 characters, explaining what changed and why.
- Separate paragraphs for separate points.

Example:

```
Add todo extension with tests

Implement the minimal LLM-facing todo tool with list, add,
toggle, and clear actions. Add a /todos command that shows each
item's completion state.

Persist state in tool result details so branching reconstructs
the correct list. Cover the state logic and extension wiring with
node:test unit tests.
```

## Versioning and Changelog

- Keep `package.json` and `CHANGELOG.md` in sync. Bump the version when a user-facing package change ships, and add the matching entry to `CHANGELOG.md` before committing. Repository-only test, docs, or template changes do not require a version bump until they ship.
- Put the newest version first using a Pi-compatible heading: `## [x.y.z] - YYYY-MM-DD`.
- Group entries under `### Added`, `### Changed`, and `### Fixed` as appropriate.
- Follow `docs/releasing.md` before tagging: run `npm run release:check`, review the repeatability report, push `main`, then push the annotated version tag.

## Repository State

The repository is published at `github.com/cwink87/pi-extensions` with `origin` tracking `main`. Do not add remotes, force-push, or rewrite history unless asked. If the environment's `GH_TOKEN` overrides stored `gh` credentials without the needed scopes, run `git` and `gh` commands with `env -u GH_TOKEN`.
