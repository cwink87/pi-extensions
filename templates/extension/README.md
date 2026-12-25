# Extension Template

Copy these files into the repository, preserving the directory structure, then replace `example` with your extension's name:

1. Copy `extensions/example.ts` to `extensions/<name>.ts`.
2. Copy `src/example.ts` to `src/<name>.ts`.
3. Copy `tests/example.test.ts` to `tests/<name>.test.ts`.
4. Rename the `example` identifiers, tool name, command name, and imports to match.
5. Add `"./extensions/<name>.ts"` to `package.json` under `pi.extensions`.
6. Document the extension in `README.md`.
7. Add a `CHANGELOG.md` entry and bump `package.json`'s version.
8. Update the extension's `description`, parameter descriptions, `promptSnippet`, and `promptGuidelines` so an agent knows when and how to call it.
9. Run `npm run check`, plus `npm run smoke` if the extension affects Pi loading, commands, or session state. Add or update eval scenarios and run `npm run eval` if the tool's agent-facing behavior matters.

Start with the tests: update them and confirm they fail before implementing the extension behavior. See [docs/adding-extensions.md](../../docs/adding-extensions.md) for the full checklist.
