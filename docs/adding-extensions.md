# Adding an Extension

Use this checklist for every new extension in this package. Start from the scaffold in [`templates/extension/`](../templates/extension/README.md).

## 1. Choose the layout

- `extensions/<name>.ts` — Pi entry point. Keep it thin: register tools, commands, and event handlers, then delegate behavior.
- `src/<name>.ts` — pure logic and types. Do not import Pi runtime APIs here.
- `tests/<name>.test.ts` — `node:test` tests for the pure logic and extension wiring.

Use `.ts` extensions on relative imports so Node and Pi resolve them consistently.

## 2. Write the tests first

1. Create or update tests for the new behavior.
2. Run `npm test` and confirm the new tests fail for the expected reason.
3. Implement the smallest change that makes them pass.
4. Add edge-case tests for invalid input, empty state, and session reconstruction paths where relevant.

Use `node:assert/strict` and fakes for `ExtensionAPI`/`ExtensionContext` in unit tests. Use `tests/smoke/` for deterministic real-Pi RPC coverage when the extension affects loading, commands, notifications, or session state.

For tools, make the agent-facing contract explicit:

- Write a clear `description` and parameter descriptions.
- Add a `promptSnippet` for the system prompt `<tools>` section.
- Add `promptGuidelines` that each name the tool and say when to use or avoid it, plus any required ID lookup steps.
- Add or update model-driven eval scenarios in `tests/eval/` and verify them with `npm run eval`.

## 3. Register the extension

Add the entry point to `package.json`:

```json
{
  "pi": {
    "extensions": [
      "./extensions/todo.ts",
      "./extensions/<name>.ts"
    ]
  }
}
```

The `package manifest` tests fail if an extension file under `extensions/` is missing from this list or if a listed path does not exist.

## 4. Document the extension

- Add a section to `README.md` describing the tool, command, and any notable behavior.
- Add an entry to `CHANGELOG.md` in Pi's version heading format and bump `package.json`'s version.
- Keep host-provided packages (`@earendil-works/pi-*`, `typebox`) in `peerDependencies` only.

## 5. Validate

Run:

```bash
npm run verify
npm run eval
```

`npm run verify` runs typecheck, unit tests, and smoke tests. `npm run verify:full` also runs the model eval. `npm run hooks:install` enables the tracked pre-push hook.

`npm run smoke` is required when the change affects real Pi loading, command registration, `/todos`-style notifications, or session reconstruction. Update the smoke tests first if their expected behavior changes.

`npm run eval` drives a real configured model and checks that it calls the tool at the right times with correct parameters, including negative triggers, implicit/multi-intent requests, multi-turn sessions, invalid IDs, duplicate/ordinal item references, and call-count efficiency. It writes reports to `.eval/latest.json` and `.eval/latest.md` with prompts, assertions, actual tool calls/results, final todo state, assistant text, usage, per-scenario pass rates, average call counts, tool metadata, and git revision/dirty state. Treat failed checks, wrong tool choices or arguments, unrelated tools, and avoidable extra or redundant calls as defects: review the raw traces, fix the tool metadata or implementation, and rerun before committing. Do not weaken assertions or delete scenarios just to make the eval pass unless the expected behavior intentionally changed. Use `--scenario <name>` for focused iterations and `--runs <n>`/`PI_EVAL_RUNS` for repeatability samples; the model and thinking level default to your configured Pi settings and can be overridden with `--model`/`PI_EVAL_MODEL` and `--thinking`/`PI_EVAL_THINKING`. By default eval uses environment credentials such as `OPENROUTER_API_KEY`; pass `--auth-from <agent-dir-or-auth.json>` or set `PI_EVAL_AUTH_FROM` to copy stored Pi credentials into the temporary agent directory. It excludes `bash`, `write`, and `edit` tools to reduce host side effects.

Do not add CI workflows. Commit with Tim Pope's style described in `AGENTS.md`.
