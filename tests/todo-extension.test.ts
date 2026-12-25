import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import registerTodoExtension from "../extensions/todo.ts";

type ToolDefinition = {
	name: string;
	description?: string;
	promptSnippet?: string;
	promptGuidelines?: string[];
	executionMode?: string;
	execute: (
		toolCallId: string,
		params: { action: string; text?: string; id?: number },
	) => Promise<{ content: Array<{ type: string; text: string }>; details: unknown; isError?: boolean }>;
};

type CommandDefinition = {
	description: string;
	handler: (args: string, ctx: ExtensionContext) => Promise<void>;
};

function setup(entries: unknown[] = []) {
	const tools = new Map<string, ToolDefinition>();
	const commands = new Map<string, CommandDefinition>();
	const handlers = new Map<string, Array<(event: unknown, ctx: ExtensionContext) => Promise<void>>>();
	const notifications: string[] = [];

	const pi = {
		on(event: string, handler: (event: unknown, ctx: ExtensionContext) => Promise<void>) {
			const registered = handlers.get(event) ?? [];
			registered.push(handler);
			handlers.set(event, registered);
			return () => {};
		},
		registerTool(tool: ToolDefinition) {
			tools.set(tool.name, tool);
		},
		registerCommand(name: string, command: CommandDefinition) {
			commands.set(name, command);
		},
	} as unknown as ExtensionAPI;

	registerTodoExtension(pi);

	const ctx = {
		sessionManager: { getBranch: () => entries },
		ui: { notify: (message: string) => notifications.push(message) },
	} as unknown as ExtensionContext;

	const emit = async (event: string) => {
		for (const handler of handlers.get(event) ?? []) {
			await handler({}, ctx);
		}
	};

	return { tools, commands, notifications, ctx, emit };
}

describe("todo extension", () => {
	it("registers the todo tool and the todos command", () => {
		const { tools, commands } = setup();
		assert.ok(tools.has("todo"));
		assert.ok(commands.has("todos"));
	});

	it("provides prompt metadata for agents", () => {
		const { tools } = setup();
		const tool = tools.get("todo");
		assert.ok(tool);
		assert.ok(typeof tool.description === "string");
		assert.match(tool.description, /todo/i);
		assert.equal(tool.executionMode, "sequential");
		assert.equal(typeof tool.promptSnippet, "string");
		assert.ok(tool.promptSnippet && tool.promptSnippet.length > 0);
		assert.ok(Array.isArray(tool.promptGuidelines) && tool.promptGuidelines.length > 0);
		for (const guideline of tool.promptGuidelines) {
			assert.match(guideline, /\btodo\b/i);
		}
	});

	it("manages todos through the tool and shows them with the command", async () => {
		const { tools, commands, notifications, ctx } = setup();
		const tool = tools.get("todo");
		const command = commands.get("todos");
		assert.ok(tool);
		assert.ok(command);

		const added = await tool.execute("1", { action: "add", text: "Buy milk" });
		assert.equal(added.content[0]?.text, "Added todo #1: Buy milk");

		await command.handler("", ctx);
		assert.equal(notifications.at(-1), "○ #1 Buy milk");

		await tool.execute("2", { action: "toggle", id: 1 });
		await command.handler("", ctx);
		assert.equal(notifications.at(-1), "✓ #1 Buy milk");

		const listed = await tool.execute("3", { action: "list" });
		assert.equal(listed.content[0]?.text, "[x] #1: Buy milk");

		await tool.execute("4", { action: "clear" });
		await command.handler("", ctx);
		assert.equal(notifications.at(-1), "No todos");
	});

	it("handles concurrent todo tool calls without losing state", async () => {
		const { tools, commands, notifications, ctx } = setup();
		const tool = tools.get("todo");
		const command = commands.get("todos");
		assert.ok(tool);
		assert.ok(command);

		const results = await Promise.all([
			tool.execute("1", { action: "add", text: "Buy milk" }),
			tool.execute("2", { action: "add", text: "Walk dog" }),
		]);
		assert.equal(results[0]?.content[0]?.text, "Added todo #1: Buy milk");
		assert.equal(results[1]?.content[0]?.text, "Added todo #2: Walk dog");

		await command.handler("", ctx);
		assert.equal(notifications.at(-1), "○ #1 Buy milk\n○ #2 Walk dog");
	});

	it("marks failed actions as tool errors", async () => {
		const { tools } = setup();
		const tool = tools.get("todo");
		assert.ok(tool);

		const missingText = await tool.execute("1", { action: "add" });
		assert.equal(missingText.isError, true);

		const missingItem = await tool.execute("2", { action: "toggle", id: 99 });
		assert.equal(missingItem.isError, true);
	});

	it("rejects whitespace-only todo text through the tool", async () => {
		const { tools, commands, notifications, ctx } = setup();
		const tool = tools.get("todo");
		const command = commands.get("todos");
		assert.ok(tool);
		assert.ok(command);

		const result = await tool.execute("1", { action: "add", text: "   " });
		assert.equal(result.content[0]?.text, "Error: text required");
		assert.equal(result.isError, true);

		await command.handler("", ctx);
		assert.equal(notifications.at(-1), "No todos");
	});

	it("reconstructs state from the session on session_start", async () => {
		const entries = [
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
		];
		const { commands, notifications, ctx, emit } = setup(entries);
		const command = commands.get("todos");
		assert.ok(command);

		await emit("session_start");
		await command.handler("", ctx);

		assert.equal(notifications.at(-1), "○ #1 Buy milk");
	});

	it("reconstructs state from the session on session_tree", async () => {
		const entries = [
			{
				type: "message",
				message: {
					role: "toolResult",
					toolName: "todo",
					details: {
						action: "toggle",
						todos: [{ id: 3, text: "Ship it", done: true }],
						nextId: 4,
					},
				},
			},
		];
		const { commands, notifications, ctx, emit } = setup(entries);
		const command = commands.get("todos");
		assert.ok(command);

		await emit("session_tree");
		await command.handler("", ctx);

		assert.equal(notifications.at(-1), "✓ #3 Ship it");
	});
});
