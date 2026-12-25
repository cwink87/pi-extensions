# Changelog

All notable changes to this package are documented here. Version headings use the format Pi reads for package update notes.

## [0.1.2] - 2026-12-25

### Added

- Expanded the model-driven eval with implicit, multi-intent, multi-turn, and invalid-ID scenarios, stricter call-count checks, and optional repeated runs (`--runs`/`PI_EVAL_RUNS`) with per-scenario pass rates and average tool-call summaries.

### Changed

- Added a prompt guideline discouraging redundant `list` calls when an add, toggle, or clear result already confirms the change.

## [0.1.1] - 2026-12-25

### Added

- Added `promptSnippet` and `promptGuidelines` to the `todo` tool so agents know when to use it and when to list items before toggling by ID.
- Added `npm run eval`, a model-driven usability evaluation that writes JSON and Markdown reports with checks, raw tool calls, final state, usage, and tool metadata for agent review.

### Changed

- Clarified the `todo` tool and parameter descriptions so agents use the tool instead of file-based workarounds for todo requests.

## [0.1.0] - 2026-12-25

### Added

- Added the `todo` tool with `list`, `add`, `toggle`, and `clear` actions. Added text is trimmed, and whitespace-only text is rejected.
- Added the `/todos` command to show every todo with its completion state.
- Persisted todo state in tool result details so the active session branch is reconstructed on load and branching.
- Added unit tests and model-free real-Pi RPC smoke tests.
