import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PiRpc } from "./pi-rpc.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const extensionPath = join(repoRoot, "extensions", "todo.ts");
const TEST_TIMEOUT_MS = 20_000;
const RPC_TIMEOUT_MS = 10_000;

test("loads the extension and shows an empty todo list", { timeout: TEST_TIMEOUT_MS }, async () => {
	const rpc = new PiRpc({ extensionPath, cwd: repoRoot, timeoutMs: RPC_TIMEOUT_MS });

	try {
		const commands = await rpc.request({ type: "get_commands" });
		assert.equal(commands.success, true, commands.error);

		const rawCommands = commands.data?.commands;
		assert.ok(Array.isArray(rawCommands), `commands missing: ${JSON.stringify(commands)}`);
		const command = (rawCommands as Array<{ name?: unknown; source?: unknown; sourceInfo?: { path?: unknown } }>).find(
			(candidate) => candidate.name === "todos",
		);
		assert.ok(command, "todos command was not registered");
		assert.equal(command.source, "extension");
		assert.equal(command.sourceInfo?.path, extensionPath);

		const before = rpc.notificationCount;
		const notification = rpc.waitForNotification(before);
		const prompt = await rpc.request({ type: "prompt", message: "/todos" });
		assert.equal(prompt.success, true, prompt.error);
		assert.deepEqual(prompt.data, { disposition: "handled" });
		assert.deepEqual(await notification, { message: "No todos", notifyType: "info" });
	} finally {
		await rpc.close();
	}
});

test("loads the extension through a package install", { timeout: TEST_TIMEOUT_MS }, async () => {
	const agentDir = mkdtempSync(join(tmpdir(), "pi-extensions-smoke-install-"));
	const piBin = process.env.PI_BIN ?? "pi";

	try {
		execFileSync(piBin, ["--agent-dir", agentDir, "install", repoRoot], {
			cwd: repoRoot,
			stdio: "pipe",
			encoding: "utf8",
		});

		const rpc = new PiRpc({ cwd: repoRoot, agentDir, timeoutMs: RPC_TIMEOUT_MS });
		try {
			const commands = await rpc.request({ type: "get_commands" });
			assert.equal(commands.success, true, commands.error);

			const rawCommands = commands.data?.commands;
			assert.ok(Array.isArray(rawCommands), `commands missing: ${JSON.stringify(commands)}`);
			const command = (
				rawCommands as Array<{
					name?: unknown;
					source?: unknown;
					sourceInfo?: { path?: unknown; origin?: unknown; baseDir?: unknown; changelogPath?: unknown };
				}>
			).find((candidate) => candidate.name === "todos");
			assert.ok(command, "todos command was not registered from the installed package");
			assert.equal(command.source, "extension");
			assert.equal(command.sourceInfo?.path, extensionPath);
			assert.equal(command.sourceInfo?.origin, "package");
			assert.equal(command.sourceInfo?.baseDir, repoRoot);
			assert.equal(command.sourceInfo?.changelogPath, join(repoRoot, "CHANGELOG.md"));

			const before = rpc.notificationCount;
			const notification = rpc.waitForNotification(before);
			const prompt = await rpc.request({ type: "prompt", message: "/todos" });
			assert.equal(prompt.success, true, prompt.error);
			assert.deepEqual(prompt.data, { disposition: "handled" });
			assert.deepEqual(await notification, { message: "No todos", notifyType: "info" });
		} finally {
			await rpc.close();
		}
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
	}
});

test("reconstructs todos from the active session branch", { timeout: TEST_TIMEOUT_MS }, async () => {
	const tempDir = mkdtempSync(join(tmpdir(), "pi-extensions-smoke-fixture-"));
	const sessionFile = join(tempDir, "session.jsonl");
	const timestamp = "2026-01-01T00:00:01.000Z";
	const messageTimestamp = 1767225601000;

	const toolResultEntry = (id: string, parentId: string | null, details: unknown, text: string) => ({
		type: "message",
		id,
		parentId,
		timestamp,
		message: {
			role: "toolResult",
			toolCallId: `call_${id}`,
			toolName: "todo",
			content: [{ type: "text", text }],
			isError: false,
			details,
			timestamp: messageTimestamp,
		},
	});

	const header = {
		type: "session",
		version: 3,
		id: "00000000-0000-4000-8000-000000000001",
		timestamp: "2026-01-01T00:00:00.000Z",
		cwd: repoRoot,
	};
	const entries = [
		toolResultEntry(
			"active01",
			null,
			{ action: "toggle", todos: [{ id: 1, text: "Buy milk", done: true }], nextId: 2 },
			"Todo #1 completed",
		),
		toolResultEntry(
			"active02",
			"active01",
			{
				action: "add",
				todos: [
					{ id: 1, text: "Buy milk", done: true },
					{ id: 2, text: "Walk dog", done: false },
				],
				nextId: 3,
			},
			"Added todo #2: Walk dog",
		),
		toolResultEntry(
			"other003",
			"active02",
			{ action: "toggle", todos: [{ id: 9, text: "Wrong branch", done: true }], nextId: 10 },
			"Todo #9 completed",
		),
		{
			type: "message",
			id: "leaf0004",
			parentId: "active02",
			timestamp,
			message: {
				role: "user",
				content: [{ type: "text", text: "active branch" }],
				timestamp: messageTimestamp,
			},
		},
	];

	writeFileSync(sessionFile, `${[header, ...entries].map((entry) => JSON.stringify(entry)).join("\n")}\n`);
	const rpc = new PiRpc({ extensionPath, cwd: repoRoot, sessionFile, timeoutMs: RPC_TIMEOUT_MS });

	try {
		const before = rpc.notificationCount;
		const notification = rpc.waitForNotification(before);
		const prompt = await rpc.request({ type: "prompt", message: "/todos" });
		assert.equal(prompt.success, true, prompt.error);
		assert.equal((prompt.data as { disposition?: unknown } | undefined)?.disposition, "handled");
		assert.deepEqual(await notification, {
			message: "✓ #1 Buy milk\n○ #2 Walk dog",
			notifyType: "info",
		});
	} finally {
		await rpc.close();
		rmSync(tempDir, { recursive: true, force: true });
	}
});
