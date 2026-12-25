# Agent Guide

This repository is a single Pi package containing custom Pi extensions. The primary engineer is an AI coding agent; follow these conventions.

## Workflow

This is a test-first project.

1. Write or update a failing test for the behavior change.
2. Run `npm test` and confirm the new test fails for the expected reason.
3. Implement the smallest change that makes it pass.
4. Run `npm run check` (typecheck and tests) and confirm everything passes.
5. Commit only when all tests and type checks pass.

Do not add CI workflows. Validation is local only.

When a change affects real Pi loading, command registration, `/todos` notifications, or session reconstruction, also update and run the RPC smoke tests with `npm run smoke`.

## Commands

- `npm install` — install development dependencies.
- `npm test` — run unit tests with Node's built-in test runner.
- `npm run smoke` — run deterministic real-Pi RPC smoke tests. Requires `pi` on `PATH` (or `PI_BIN`); these are not part of `npm test` or `npm run check`.
- `npm run typecheck` — run `tsc --noEmit`.
- `npm run check` — run typecheck and unit tests.
- `pi -e ./extensions/todo.ts` — load the package's extension directly for manual checks.

## Layout

- `extensions/` — Pi extension entry points. Keep these thin: event wiring, tool and command registration.
- `src/` — pure, testable logic that does not import Pi runtime APIs.
- `tests/` — `node:test` unit tests.
- `tests/smoke/` — real-Pi RPC smoke tests and the `pi-rpc.ts` JSONL client helper.
- `package.json` — package metadata and the `pi.extensions` manifest.

## Code Conventions

- Follow `.editorconfig`: tabs for TypeScript, two spaces for JSON, Markdown, and YAML.
- Keep TypeScript strict and compatible with Node's native type stripping: use erasable syntax only (no enums, namespaces, or parameter properties) and explicit `.ts` extensions on relative imports.
- Put host-provided packages (`@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, `typebox`) in `peerDependencies` only. Never move them to `dependencies`.
- Keep behavior out of extension glue where possible. Pure state transformations and formatting belong in `src/` so they can be tested without a Pi runtime.
- Add unit tests for every new tool action, command behavior, edge case, and state reconstruction path. Use `node:test`, `node:assert/strict`, and fakes for `ExtensionAPI`/`ExtensionContext` for fast tests. Use `tests/smoke/` for the real Pi RPC harness; keep smoke tests deterministic and model-free, using crafted session fixtures for reconstruction paths.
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

- Keep `package.json` and `CHANGELOG.md` in sync. Bump the version when the package changes, and add the matching entry to `CHANGELOG.md` before committing.
- Put the newest version first using a Pi-compatible heading: `## [x.y.z] - YYYY-MM-DD`.
- Group entries under `### Added`, `### Changed`, and `### Fixed` as appropriate.

## Repository State

The repository is local-only for now. Do not add a remote or push unless asked.
