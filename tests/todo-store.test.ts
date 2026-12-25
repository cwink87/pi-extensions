import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyTodoAction, createTodoState, formatTodos, stateFromEntries } from "../src/todo.ts";

describe("todo state", () => {
	it("starts empty", () => {
		assert.deepEqual(createTodoState(), { todos: [], nextId: 1 });
	});

	it("adds todos with incrementing ids", () => {
		const first = applyTodoAction(createTodoState(), "add", "Buy milk");
		assert.equal(first.message, "Added todo #1: Buy milk");
		assert.deepEqual(first.state, {
			todos: [{ id: 1, text: "Buy milk", done: false }],
			nextId: 2,
		});
		assert.deepEqual(first.details, {
			action: "add",
			todos: [{ id: 1, text: "Buy milk", done: false }],
			nextId: 2,
		});

		const second = applyTodoAction(first.state, "add", "Walk dog");
		assert.equal(second.message, "Added todo #2: Walk dog");
		assert.deepEqual(second.state.todos, [
			{ id: 1, text: "Buy milk", done: false },
			{ id: 2, text: "Walk dog", done: false },
		]);
	});

	it("does not mutate the previous state", () => {
		const initial = createTodoState();
		applyTodoAction(initial, "add", "Buy milk");
		assert.deepEqual(initial, { todos: [], nextId: 1 });
	});

	it("requires text when adding", () => {
		const result = applyTodoAction(createTodoState(), "add");
		assert.equal(result.message, "Error: text required");
		assert.equal(result.details.error, "text required");
		assert.deepEqual(result.state, { todos: [], nextId: 1 });
	});

	it("lists empty and populated todos", () => {
		const empty = applyTodoAction(createTodoState(), "list");
		assert.equal(empty.message, "No todos");
		assert.deepEqual(empty.details, { action: "list", todos: [], nextId: 1 });

		const added = applyTodoAction(createTodoState(), "add", "Buy milk");
		const listed = applyTodoAction(added.state, "list");
		assert.equal(listed.message, "[ ] #1: Buy milk");
		assert.deepEqual(listed.details, {
			action: "list",
			todos: [{ id: 1, text: "Buy milk", done: false }],
			nextId: 2,
		});
	});

	it("toggles todos and reports missing ids", () => {
		const added = applyTodoAction(createTodoState(), "add", "Buy milk");
		const toggled = applyTodoAction(added.state, "toggle", undefined, 1);
		assert.equal(toggled.message, "Todo #1 completed");
		assert.deepEqual(toggled.state.todos, [{ id: 1, text: "Buy milk", done: true }]);

		const untoggled = applyTodoAction(toggled.state, "toggle", undefined, 1);
		assert.equal(untoggled.message, "Todo #1 uncompleted");
		assert.deepEqual(untoggled.state.todos, [{ id: 1, text: "Buy milk", done: false }]);

		const missingId = applyTodoAction(untoggled.state, "toggle");
		assert.equal(missingId.message, "Error: id required");
		assert.equal(missingId.details.error, "id required");

		const notFound = applyTodoAction(untoggled.state, "toggle", undefined, 99);
		assert.equal(notFound.message, "Todo #99 not found");
		assert.equal(notFound.details.error, "#99 not found");
	});

	it("clears todos and resets ids", () => {
		const first = applyTodoAction(createTodoState(), "add", "Buy milk");
		const second = applyTodoAction(first.state, "add", "Walk dog");
		const cleared = applyTodoAction(second.state, "clear");
		assert.equal(cleared.message, "Cleared 2 todos");
		assert.deepEqual(cleared.state, { todos: [], nextId: 1 });
		assert.deepEqual(cleared.details, { action: "clear", todos: [], nextId: 1 });
	});
});

describe("formatTodos", () => {
	it("shows an empty message when there are no todos", () => {
		assert.equal(formatTodos([]), "No todos");
	});

	it("shows completion state and text for each todo", () => {
		assert.equal(
			formatTodos([
				{ id: 1, text: "Buy milk", done: true },
				{ id: 2, text: "Walk dog", done: false },
			]),
			"✓ #1 Buy milk\n○ #2 Walk dog",
		);
	});
});

describe("stateFromEntries", () => {
	it("restores the latest todo state from tool results", () => {
		const entries = [
			{ type: "message", message: { role: "assistant" } },
			{
				type: "message",
				message: {
					role: "toolResult",
					toolName: "todo",
					details: {
						action: "add",
						todos: [{ id: 1, text: "Buy milk", done: false }],
						nextId: 2,
					},
				},
			},
			{
				type: "message",
				message: {
					role: "toolResult",
					toolName: "todo",
					details: {
						action: "toggle",
						todos: [{ id: 1, text: "Buy milk", done: true }],
						nextId: 2,
					},
				},
			},
			{
				type: "message",
				message: {
					role: "toolResult",
					toolName: "other",
					details: { todos: [{ id: 99, text: "Ignore", done: false }], nextId: 100 },
				},
			},
		];

		assert.deepEqual(stateFromEntries(entries), {
			todos: [{ id: 1, text: "Buy milk", done: true }],
			nextId: 2,
		});
	});

	it("ignores malformed todo details", () => {
		const entries = [
			{
				type: "message",
				message: { role: "toolResult", toolName: "todo", details: { todos: "nope" } },
			},
			{ type: "custom", message: { role: "toolResult", toolName: "todo" } },
		];

		assert.deepEqual(stateFromEntries(entries), { todos: [], nextId: 1 });
	});
});
