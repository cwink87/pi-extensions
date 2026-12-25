# pi-extensions

Custom extensions for the [Pi coding agent](https://pi.dev), packaged as a single Pi package.

## Extensions

### todo

A minimal todo list with session-scoped state.

- **Tool:** `todo` — actions `list`, `add` (with `text`), `toggle` (with `id`), and `clear`.
- **Command:** `/todos` — shows the current items and whether each is complete.

State is stored in tool result details and reconstructed from the active session branch, so it survives reloads and follows session branching.

## Install

From Git (once a remote is configured):

```bash
pi install git:github.com/<owner>/pi-extensions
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

See [AGENTS.md](AGENTS.md) for the workflow conventions used by AI coding agents working in this repository.

## License

MIT
