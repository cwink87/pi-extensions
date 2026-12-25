# pi-extensions

Custom extensions for the [Pi coding agent](https://pi.dev), packaged as a single Pi package.

## Extensions

### todo

A minimal todo list with session-scoped state.

- **Tool:** `todo` — actions `list`, `add` (with `text`), `toggle` (with `id`), and `clear`. Added text is trimmed, and whitespace-only text is rejected.
- **Command:** `/todos` — shows every current item and whether each is complete.

State is stored in tool result details and reconstructed from the active session branch, so it survives reloads and follows session branching.

## Install

From Git (once a remote is configured):

```bash
pi install git:github.com/cwink87/pi-extensions
```

For local development, load it directly:

```bash
pi -e ./extensions/todo.ts
```

Or install the local package:

```bash
pi install ./
```

## Development

```bash
npm install
npm run check
npm run verify
```

`npm run check` runs the TypeScript typecheck and the unit tests. Tests use Node's built-in test runner via `npm test`.

`npm run verify` runs check plus the smoke suite; `npm run verify:full` also runs the model eval. Run `npm run hooks:install` to configure the tracked pre-push hook, which runs `npm run verify`.

The separate smoke tests drive the real Pi binary over RPC without calling a model:

```bash
npm run smoke
```

They require `pi` on `PATH` (or set `PI_BIN` to the binary path) and verify extension loading, local package-install discovery, `/todos` notifications, session-branch reconstruction, and live reload/tree navigation.

### Agent usability eval

The separate model-driven eval checks whether the model calls `todo` for the right requests, uses the right actions and parameters, avoids unrelated tools for todo requests, and leaves the correct final state:

```bash
npm run eval
# repeat each scenario for a pass-rate sample:
npm run eval -- --runs 3
# or focus on one scenario:
npm run eval -- --scenario toggle-by-text
```

The scenarios cover direct and implicit todo requests, negative triggers, multi-tool and multi-turn sessions, invalid IDs, duplicate/ordinal item references, final assistant answers, and call-count efficiency. It defaults to your configured Pi model and thinking level (override with `--model`/`PI_EVAL_MODEL`, `--thinking`/`PI_EVAL_THINKING`, and `--runs`/`PI_EVAL_RUNS`) and writes agent-reviewable reports to `.eval/latest.json` and `.eval/latest.md`. Each report includes per-scenario pass rates, average tool-call counts, total usage/cost, prompts, expected checks, actual tool calls and arguments, tool results, final `/todos` state, assistant text, tool metadata, and git revision/dirty state.

Because eval runs with an isolated temporary Pi home and agent directory, it uses environment credentials (for example `OPENROUTER_API_KEY`) rather than stored `/login` credentials by default; export the provider key before running, or pass `--auth-from <agent-dir-or-auth.json>` (or `PI_EVAL_AUTH_FROM`) to copy a stored `auth.json` into the temporary agent directory for that run. During eval the `bash`, `write`, and `edit` built-in tools are excluded so scenarios cannot mutate host files; `read` remains available for file-reading scenarios. The eval still makes paid model calls and is not part of `npm run check` or `npm run smoke`.

For a release, run `npm run release:check` and follow [docs/releasing.md](docs/releasing.md).

To add a new extension, start from `templates/extension/` and follow [docs/adding-extensions.md](docs/adding-extensions.md).

See [AGENTS.md](AGENTS.md) for the workflow conventions used by AI coding agents working in this repository.

## License

MIT
