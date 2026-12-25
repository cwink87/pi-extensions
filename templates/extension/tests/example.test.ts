import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import registerExampleExtension from "../extensions/example.ts";
import { formatGreeting } from "../src/example.ts";

type ToolDefinition = {
	name: string;
	execute: (
		toolCallId: string,
		params: { name: string },
	) => Promise<{ content: Array<{ type: string; text: string }> }>;
};

type CommandDefinition = {
	description: string;
	handler: (args: string, ctx: ExtensionContext) => Promise<void>;
};

function setup() {
	const tools = new Map<string, ToolDefinition>();
	const commands = new Map<string, CommandDefinition>();
	const notifications: string[] = [];

	const pi = {
		on() {
			return () => {};
		},
		registerTool(tool: ToolDefinition) {
			tools.set(tool.name, tool);
		},
		registerCommand(name: string, command: CommandDefinition) {
			commands.set(name, command);
		},
	} as unknown as ExtensionAPI;

	registerExampleExtension(pi);

	const ctx = {
		ui: {
			notify: (message: string) => notifications.push(message),
		},
	} as unknown as ExtensionContext;

	return { tools, commands, notifications, ctx };
}

describe("example extension template", () => {
	it("formats greetings in pure logic", () => {
		assert.equal(formatGreeting(" Ada "), "Hello, Ada!");
	});

	it("registers a tool and a command", async () => {
		const { tools, commands, notifications, ctx } = setup();
		const tool = tools.get("example_greet");
		const command = commands.get("example");
		assert.ok(tool);
		assert.ok(command);

		const result = await tool.execute("1", { name: "Ada" });
		assert.equal(result.content[0]?.text, "Hello, Ada!");

		await command.handler("", ctx);
		assert.equal(notifications.at(-1), "Hello, world!");
	});
});
