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
```

`npm run check` runs the TypeScript typecheck and the unit tests. Tests use Node's built-in test runner via `npm test`.

The separate smoke tests drive the real Pi binary over RPC without calling a model:

```bash
npm run smoke
```

They require `pi` on `PATH` (or set `PI_BIN` to the binary path) and verify extension loading, local package-install discovery, `/todos` notifications, and session-branch reconstruction.

To add a new extension, start from `templates/extension/` and follow [docs/adding-extensions.md](docs/adding-extensions.md).

See [AGENTS.md](AGENTS.md) for the workflow conventions used by AI coding agents working in this repository.

## License

MIT
