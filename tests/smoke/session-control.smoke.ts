import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { installPackage, PiRpc } from "./pi-rpc.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const helperPath = join(repoRoot, "tests", "smoke", "helpers", "session-control.ts");
const TEST_TIMEOUT_MS = 30_000;
const RPC_TIMEOUT_MS = 15_000;

interface SeedTodo {
	id: number;
	text: string;
	done: boolean;
}

function createEnvironment() {
	const tempDir = mkdtempSync(join(tmpdir(), "pi-extensions-smoke-control-"));
	const agentDir = join(tempDir, "agent");
	const workDir = join(tempDir, "work");
	mkdirSync(workDir, { recursive: true });
	installPackage(agentDir, repoRoot, repoRoot);
	mkdirSync(join(agentDir, "extensions"), { recursive: true });
	copyFileSync(helperPath, join(agentDir, "extensions", "session-control.ts"));
	return { tempDir, agentDir, workDir };
}

function writeSessionFixture(filePath: string, cwd: string, entries: Record<string, unknown>[]): void {
	const header = {
		type: "session",
		version: 3,
		id: "00000000-0000-4000-8000-000000000003",
		timestamp: "2026-01-01T00:00:00.000Z",
		cwd,
	};
	writeFileSync(filePath, `${[header, ...entries].map((entry) => JSON.stringify(entry)).join("\n")}\n`);
}

function seedEntry(id: string, parentId: string | null, todos: SeedTodo[], nextId: number) {
	return {
		type: "message",
		id,
		parentId,
		timestamp: "2026-01-01T00:00:01.000Z",
		message: {
			role: "toolResult",
			toolCallId: `call_${id}`,
			toolName: "todo",
			content: [{ type: "text", text: "Seeded todo state" }],
			isError: false,
			details: { action: "list", todos, nextId },
			timestamp: 1767225601000,
		},
	};
}

test("reconstructs todo state after a live reload", { timeout: TEST_TIMEOUT_MS }, async () => {
	const { tempDir, agentDir, workDir } = createEnvironment();
	const sessionFile = join(workDir, "session.jsonl");
	writeSessionFixture(sessionFile, workDir, [
		seedEntry("root0001", null, [{ id: 1, text: "Buy milk", done: false }], 2),
	]);
	const rpc = new PiRpc({ agentDir, cwd: workDir, sessionFile, timeoutMs: RPC_TIMEOUT_MS });

	try {
		let before = rpc.notificationCount;
		let notification = rpc.waitForNotification(before);
		const initialResponse = await rpc.request({ type: "prompt", message: "/todos" });
		assert.equal(initialResponse.success, true, initialResponse.error);
		assert.equal((await notification).message, "○ #1 Buy milk");

		before = rpc.notificationCount;
		notification = rpc.waitForNotification(before);
		const reloadResponse = await rpc.request({ type: "prompt", message: "/control_reload" });
		assert.equal(reloadResponse.success, true, reloadResponse.error);
		assert.equal((await notification).message, "control_reload");

		before = rpc.notificationCount;
		notification = rpc.waitForNotification(before);
		const afterResponse = await rpc.request({ type: "prompt", message: "/todos" });
		assert.equal(afterResponse.success, true, afterResponse.error);
		assert.equal((await notification).message, "○ #1 Buy milk");
	} finally {
		await rpc.close();
		rmSync(tempDir, { recursive: true, force: true });
	}
});

test("reconstructs todo state after a live session tree navigation", { timeout: TEST_TIMEOUT_MS }, async () => {
	const { tempDir, agentDir, workDir } = createEnvironment();
	const sessionFile = join(workDir, "session.jsonl");
	writeSessionFixture(sessionFile, workDir, [
		seedEntry("root0001", null, [{ id: 1, text: "Buy milk", done: false }], 2),
		seedEntry(
			"branchA2",
			"root0001",
			[
				{ id: 1, text: "Buy milk", done: false },
				{ id: 2, text: "Walk dog", done: false },
			],
			3,
		),
		seedEntry("branchB2", "root0001", [{ id: 1, text: "Buy milk", done: true }], 2),
	]);
	const rpc = new PiRpc({ agentDir, cwd: workDir, sessionFile, timeoutMs: RPC_TIMEOUT_MS });

	try {
		let before = rpc.notificationCount;
		let notification = rpc.waitForNotification(before);
		const initialResponse = await rpc.request({ type: "prompt", message: "/todos" });
		assert.equal(initialResponse.success, true, initialResponse.error);
		assert.equal((await notification).message, "✓ #1 Buy milk");

		before = rpc.notificationCount;
		notification = rpc.waitForNotification(before);
		const navigateResponse = await rpc.request({ type: "prompt", message: "/control_navigate branchA2" });
		assert.equal(navigateResponse.success, true, navigateResponse.error);
		assert.equal((await notification).message, "control_tree:branchA2");

		before = rpc.notificationCount;
		notification = rpc.waitForNotification(before);
		const afterResponse = await rpc.request({ type: "prompt", message: "/todos" });
		assert.equal(afterResponse.success, true, afterResponse.error);
		assert.equal((await notification).message, "○ #1 Buy milk\n○ #2 Walk dog");
	} finally {
		await rpc.close();
		rmSync(tempDir, { recursive: true, force: true });
	}
});
