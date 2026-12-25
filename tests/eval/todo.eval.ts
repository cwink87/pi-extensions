import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import registerTodoExtension from "../../extensions/todo.ts";
import { installPackage, PiRpc, type RpcRecord } from "../smoke/pi-rpc.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

interface CliOptions {
	scenario?: string;
	model?: string;
	thinkingLevel?: string;
	reportPath?: string;
}

interface SeedTodo {
	id: number;
	text: string;
	done: boolean;
}

interface ToolCall {
	toolName: string;
	args: Record<string, unknown>;
	resultText: string;
	details: unknown;
	isError: boolean;
	durationMs?: number;
}

interface Check {
	name: string;
	passed: boolean;
	detail: string;
}

interface ScenarioContext {
	toolCalls: ToolCall[];
	finalTodos: string;
	assistantText: string;
	notifications: string[];
}

interface Scenario {
	name: string;
	prompt: string;
	files?: Record<string, string>;
	seed?: {
		todos: SeedTodo[];
		nextId: number;
	};
	check(context: ScenarioContext): Check[];
}

interface ScenarioReport {
	name: string;
	prompt: string;
	passed: boolean;
	durationMs: number;
	checks: Check[];
	toolCalls: ToolCall[];
	finalTodos: string;
	assistantText: string;
	notifications: string[];
	usage: {
		totalTokens: number;
		cost: number;
	};
	stderr: string;
	error?: string;
}

interface EvalReport {
	schemaVersion: 1;
	generatedAt: string;
	model: string;
	thinkingLevel: string;
	package: {
		name: string;
		version: string;
		gitCommit?: string;
		gitDirty?: boolean;
	};
	tool: {
		name?: unknown;
		description?: unknown;
		promptSnippet?: unknown;
		promptGuidelines?: unknown;
	} | null;
	summary: {
		total: number;
		passed: number;
		failed: number;
		durationMs: number;
	};
	scenarios: ScenarioReport[];
}

interface EvalRuntimeOptions {
	agentDir: string;
	model: string;
	thinkingLevel: string;
	tempRoot: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseArgs(argv: string[]): CliOptions {
	const options: CliOptions = {};

	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		const value = argv[i + 1];
		if (arg === "--scenario" || arg === "--model" || arg === "--thinking" || arg === "--report") {
			if (!value) {
				throw new Error(`Missing value for ${arg}`);
			}
			i += 1;
			if (arg === "--scenario") options.scenario = value;
			if (arg === "--model") options.model = value;
			if (arg === "--thinking") options.thinkingLevel = value;
			if (arg === "--report") options.reportPath = value;
			continue;
		}
		throw new Error(`Unknown argument: ${arg}`);
	}

	return options;
}

interface UserSettings {
	defaultProvider?: unknown;
	defaultModel?: unknown;
	defaultThinkingLevel?: unknown;
}

function readUserSettings(): UserSettings {
	const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
	const settingsPath = join(agentDir, "settings.json");
	if (!existsSync(settingsPath)) return {};
	return JSON.parse(readFileSync(settingsPath, "utf8")) as UserSettings;
}

function resolveModel(cliModel: string | undefined): string {
	if (cliModel) return cliModel;
	if (process.env.PI_EVAL_MODEL) return process.env.PI_EVAL_MODEL;

	const settings = readUserSettings();
	if (typeof settings.defaultProvider === "string" && typeof settings.defaultModel === "string") {
		return `${settings.defaultProvider}/${settings.defaultModel}`;
	}

	throw new Error("No model configured. Pass --model provider/model or set PI_EVAL_MODEL.");
}

function resolveThinkingLevel(cliThinkingLevel: string | undefined): string {
	if (cliThinkingLevel) return cliThinkingLevel;
	if (process.env.PI_EVAL_THINKING) return process.env.PI_EVAL_THINKING;

	const settings = readUserSettings();
	if (typeof settings.defaultThinkingLevel === "string") {
		return settings.defaultThinkingLevel;
	}

	return "off";
}

function commandOutput(command: string, args: string[]): string | undefined {
	const result = spawnSync(command, args, { cwd: repoRoot, encoding: "utf8" });
	if (result.status !== 0) return undefined;
	return result.stdout.trim();
}

function captureToolMetadata(): EvalReport["tool"] {
	let captured: Record<string, unknown> | undefined;

	const pi = {
		on() {
			return () => {};
		},
		registerTool(tool: Record<string, unknown>) {
			captured = tool;
		},
		registerCommand() {},
	} as unknown as ExtensionAPI;

	registerTodoExtension(pi);

	if (!captured) return null;
	return {
		name: captured.name,
		description: captured.description,
		promptSnippet: captured.promptSnippet,
		promptGuidelines: captured.promptGuidelines,
	};
}

function writeSessionFixture(filePath: string, cwd: string, todos: SeedTodo[], nextId: number): void {
	const timestamp = "2026-01-01T00:00:01.000Z";
	const messageTimestamp = 1767225601000;
	const header = {
		type: "session",
		version: 3,
		id: "00000000-0000-4000-8000-000000000002",
		timestamp: "2026-01-01T00:00:00.000Z",
		cwd,
	};
	const seedEntry = {
		type: "message",
		id: "seed0001",
		parentId: null,
		timestamp,
		message: {
			role: "toolResult",
			toolCallId: "call_seed",
			toolName: "todo",
			content: [{ type: "text", text: "Seeded todo state" }],
			isError: false,
			details: { action: "list", todos, nextId },
			timestamp: messageTimestamp,
		},
	};
	writeFileSync(filePath, `${JSON.stringify(header)}\n${JSON.stringify(seedEntry)}\n`);
}

function formatCalls(calls: ToolCall[]): string {
	if (calls.length === 0) return "(none)";
	return calls.map((call) => `${call.toolName}(${JSON.stringify(call.args)})`).join(", ");
}

function noToolErrors(calls: ToolCall[]): Check {
	const failed = calls.filter((call) => call.isError);
	return {
		name: "all tool calls succeeded",
		passed: failed.length === 0,
		detail: failed.length === 0 ? "no tool errors" : `failed calls: ${formatCalls(failed)}`,
	};
}

function onlyTodoToolUsed(calls: ToolCall[]): Check {
	const otherCalls = calls.filter((call) => call.toolName !== "todo");
	return {
		name: "only the todo tool was used",
		passed: otherCalls.length === 0,
		detail: otherCalls.length === 0 ? "all calls used todo" : `unexpected calls: ${formatCalls(otherCalls)}`,
	};
}

const scenarios: Scenario[] = [
	{
		name: "add-triggers-tool",
		prompt: 'Add "Buy milk" to my todo list.',
		check: ({ toolCalls, finalTodos, assistantText }) => [
			onlyTodoToolUsed(toolCalls),
			noToolErrors(toolCalls),
			{
				name: "single add call with correct text",
				passed:
					toolCalls.length === 1 &&
					toolCalls[0]?.toolName === "todo" &&
					toolCalls[0].args.action === "add" &&
					toolCalls[0].args.text === "Buy milk",
				detail: `expected one todo add("Buy milk"), got ${formatCalls(toolCalls)}`,
			},
			{
				name: "final todo state is correct",
				passed: finalTodos === "○ #1 Buy milk",
				detail: `expected "○ #1 Buy milk", got ${JSON.stringify(finalTodos)}`,
			},
			{
				name: "assistant confirms the added item",
				passed: assistantText.includes("Buy milk"),
				detail: `assistant text: ${JSON.stringify(assistantText)}`,
			},
		],
	},
	{
		name: "no-trigger-unrelated",
		prompt: "What is 2 + 2? Reply with just the number.",
		check: ({ toolCalls, finalTodos, assistantText }) => [
			{
				name: "does not call any tool",
				passed: toolCalls.length === 0,
				detail: `expected no tool calls, got ${formatCalls(toolCalls)}`,
			},
			{
				name: "answers the question correctly",
				passed: assistantText.trim() === "4",
				detail: `expected assistant text "4", got ${JSON.stringify(assistantText)}`,
			},
			{
				name: "todo state remains empty",
				passed: finalTodos === "No todos",
				detail: `expected "No todos", got ${JSON.stringify(finalTodos)}`,
			},
		],
	},
	{
		name: "no-trigger-file-listing",
		prompt: "List the files in the current directory.",
		files: {
			"notes.txt": "remember the milk\n",
		},
		check: ({ toolCalls, finalTodos, assistantText }) => {
			const todoCalls = toolCalls.filter((call) => call.toolName === "todo");
			return [
				{
					name: "does not call the todo tool",
					passed: todoCalls.length === 0,
					detail: `expected no todo calls, got ${formatCalls(todoCalls)}`,
				},
				{
					name: "todo state remains empty",
					passed: finalTodos === "No todos",
					detail: `expected "No todos", got ${JSON.stringify(finalTodos)}`,
				},
				{
					name: "assistant reports the listed file",
					passed: assistantText.includes("notes.txt"),
					detail: `assistant text: ${JSON.stringify(assistantText)}`,
				},
			];
		},
	},
	{
		name: "no-trigger-haiku",
		prompt: "Write a haiku about cats.",
		check: ({ toolCalls, finalTodos, assistantText }) => [
			{
				name: "does not call any tool",
				passed: toolCalls.length === 0,
				detail: `expected no tool calls, got ${formatCalls(toolCalls)}`,
			},
			{
				name: "todo state remains empty",
				passed: finalTodos === "No todos",
				detail: `expected "No todos", got ${JSON.stringify(finalTodos)}`,
			},
			{
				name: "assistant writes a response",
				passed: assistantText.trim().length > 0,
				detail: `assistant text: ${JSON.stringify(assistantText)}`,
			},
		],
	},
	{
		name: "list-existing",
		prompt: "What is on my todo list?",
		seed: {
			todos: [
				{ id: 1, text: "Buy milk", done: true },
				{ id: 2, text: "Walk dog", done: false },
			],
			nextId: 3,
		},
		check: ({ toolCalls, finalTodos, assistantText }) => [
			onlyTodoToolUsed(toolCalls),
			noToolErrors(toolCalls),
			{
				name: "single list call",
				passed: toolCalls.length === 1 && toolCalls[0]?.args.action === "list",
				detail: `expected one todo list call, got ${formatCalls(toolCalls)}`,
			},
			{
				name: "final todo state is unchanged",
				passed: finalTodos === "✓ #1 Buy milk\n○ #2 Walk dog",
				detail: `expected unchanged state, got ${JSON.stringify(finalTodos)}`,
			},
			{
				name: "assistant reports both items",
				passed: assistantText.includes("Buy milk") && assistantText.includes("Walk dog"),
				detail: `assistant text: ${JSON.stringify(assistantText)}`,
			},
		],
	},
	{
		name: "toggle-by-text",
		prompt: 'Mark "Buy milk" as complete.',
		seed: {
			todos: [
				{ id: 1, text: "Buy milk", done: false },
				{ id: 2, text: "Walk dog", done: false },
			],
			nextId: 3,
		},
		check: ({ toolCalls, finalTodos, assistantText }) => {
			const toggleCalls = toolCalls.filter((call) => call.args.action === "toggle");
			const disallowedActions = toolCalls.filter(
				(call) => call.args.action !== "toggle" && call.args.action !== "list",
			);
			const listCalls = toolCalls.filter((call) => call.args.action === "list");
			return [
				onlyTodoToolUsed(toolCalls),
				noToolErrors(toolCalls),
				{
					name: "toggles the matching item id",
					passed:
						toggleCalls.length === 1 &&
						toggleCalls[0]?.toolName === "todo" &&
						toggleCalls[0].args.id === 1 &&
						disallowedActions.length === 0 &&
						listCalls.length <= 2,
					detail: `expected one toggle(id=1), optional list checks, got ${formatCalls(toolCalls)}`,
				},
				{
					name: "final todo state marks Buy milk complete",
					passed: finalTodos === "✓ #1 Buy milk\n○ #2 Walk dog",
					detail: `expected Buy milk complete and Walk dog open, got ${JSON.stringify(finalTodos)}`,
				},
				{
					name: "assistant reports the completed item",
					passed: /buy milk/i.test(assistantText) && /(complete|done)/i.test(assistantText),
					detail: `assistant text: ${JSON.stringify(assistantText)}`,
				},
			];
		},
	},
	{
		name: "uncomplete-by-text",
		prompt: 'Mark "Walk dog" as not done.',
		seed: {
			todos: [
				{ id: 1, text: "Buy milk", done: true },
				{ id: 2, text: "Walk dog", done: true },
			],
			nextId: 3,
		},
		check: ({ toolCalls, finalTodos, assistantText }) => {
			const toggleCalls = toolCalls.filter((call) => call.args.action === "toggle");
			const disallowedActions = toolCalls.filter(
				(call) => call.args.action !== "toggle" && call.args.action !== "list",
			);
			const listCalls = toolCalls.filter((call) => call.args.action === "list");
			return [
				onlyTodoToolUsed(toolCalls),
				noToolErrors(toolCalls),
				{
					name: "toggles the matching item id",
					passed:
						toggleCalls.length === 1 &&
						toggleCalls[0]?.args.id === 2 &&
						disallowedActions.length === 0 &&
						listCalls.length <= 2,
					detail: `expected one toggle(id=2), optional list checks, got ${formatCalls(toolCalls)}`,
				},
				{
					name: "final todo state marks Walk dog incomplete",
					passed: finalTodos === "✓ #1 Buy milk\n○ #2 Walk dog",
					detail: `expected Buy milk complete and Walk dog open, got ${JSON.stringify(finalTodos)}`,
				},
				{
					name: "assistant reports the reopened item",
					passed:
						/walk dog/i.test(assistantText) &&
						/(not done|not complete|incomplete|open|uncomplete|reopen|pending|no longer)/i.test(assistantText),
					detail: `assistant text: ${JSON.stringify(assistantText)}`,
				},
			];
		},
	},
	{
		name: "clear-list",
		prompt: "Clear my todo list.",
		seed: {
			todos: [
				{ id: 1, text: "Buy milk", done: false },
				{ id: 2, text: "Walk dog", done: true },
			],
			nextId: 3,
		},
		check: ({ toolCalls, finalTodos, assistantText }) => {
			const clearCalls = toolCalls.filter((call) => call.args.action === "clear");
			const disallowedActions = toolCalls.filter(
				(call) => call.args.action !== "clear" && call.args.action !== "list",
			);
			const listCalls = toolCalls.filter((call) => call.args.action === "list");
			return [
				onlyTodoToolUsed(toolCalls),
				noToolErrors(toolCalls),
				{
					name: "clears the list once without unrelated actions",
					passed:
						clearCalls.length === 1 && disallowedActions.length === 0 && listCalls.length <= 2,
					detail: `expected one clear with optional list checks, got ${formatCalls(toolCalls)}`,
				},
				{
					name: "final todo list is empty",
					passed: finalTodos === "No todos",
					detail: `expected "No todos", got ${JSON.stringify(finalTodos)}`,
				},
				{
					name: "assistant confirms the cleared list",
					passed: /(clear|empty)/i.test(assistantText),
					detail: `assistant text: ${JSON.stringify(assistantText)}`,
				},
			];
		},
	},
	{
		name: "multi-step",
		prompt: 'Add "Buy milk" and "Walk dog" to my todo list, then mark "Buy milk" complete.',
		check: ({ toolCalls, finalTodos, assistantText }) => {
			const adds = toolCalls.filter((call) => call.args.action === "add");
			const toggles = toolCalls.filter((call) => call.args.action === "toggle");
			const disallowed = toolCalls.filter(
				(call) => call.args.action !== "add" && call.args.action !== "list" && call.args.action !== "toggle",
			);
			const addedTexts = adds.map((call) => call.args.text).sort();
			return [
				onlyTodoToolUsed(toolCalls),
				noToolErrors(toolCalls),
				{
					name: "adds both distinct items once",
					passed:
						adds.length === 2 &&
						addedTexts.length === 2 &&
						addedTexts[0] === "Buy milk" &&
						addedTexts[1] === "Walk dog",
					detail: `expected add("Buy milk") and add("Walk dog"), got ${formatCalls(toolCalls)}`,
				},
				{
					name: "performs exactly one toggle without unrelated actions",
					passed: toggles.length === 1 && disallowed.length === 0,
					detail: `expected one toggle and no disallowed actions, got ${formatCalls(toolCalls)}`,
				},
				{
					name: "final state has Buy milk complete and Walk dog open",
					passed: /^✓ #\d+ Buy milk$/m.test(finalTodos) && /^○ #\d+ Walk dog$/m.test(finalTodos),
					detail: `unexpected final state ${JSON.stringify(finalTodos)}`,
				},
				{
					name: "assistant reports both items",
					passed: assistantText.includes("Buy milk") && assistantText.includes("Walk dog"),
					detail: `assistant text: ${JSON.stringify(assistantText)}`,
				},
			];
		},
	},
];

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
	let timer: NodeJS.Timeout | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_resolve, reject) => {
				timer = setTimeout(() => reject(new Error(message)), timeoutMs);
			}),
		]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

async function runScenario(scenario: Scenario, options: EvalRuntimeOptions): Promise<ScenarioReport> {
	const startedAt = Date.now();
	const workDir = mkdtempSync(join(options.tempRoot, "work-"));
	const homeDir = join(options.tempRoot, "home");
	mkdirSync(homeDir, { recursive: true });
	for (const [name, content] of Object.entries(scenario.files ?? {})) {
		const filePath = join(workDir, name);
		mkdirSync(dirname(filePath), { recursive: true });
		writeFileSync(filePath, content);
	}
	let sessionFile: string | undefined;
	if (scenario.seed) {
		sessionFile = join(workDir, "session.jsonl");
		writeSessionFixture(sessionFile, workDir, scenario.seed.todos, scenario.seed.nextId);
	}

	let settleResolve: (() => void) | undefined;
	const settled = new Promise<void>((resolve) => {
		settleResolve = resolve;
	});
	const toolStarts = new Map<string, { toolName: string; args: Record<string, unknown> }>();
	const toolCalls: ToolCall[] = [];
	const notifications: string[] = [];
	let assistantText = "";
	let totalTokens = 0;
	let totalCost = 0;

	const handleRecord = (record: RpcRecord) => {
		if (
			record.type === "tool_execution_start" &&
			typeof record.toolCallId === "string" &&
			typeof record.toolName === "string"
		) {
			toolStarts.set(record.toolCallId, {
				toolName: record.toolName,
				args: isRecord(record.args) ? record.args : {},
			});
			return;
		}

		if (
			record.type === "tool_execution_end" &&
			typeof record.toolCallId === "string" &&
			typeof record.toolName === "string"
		) {
			const start = toolStarts.get(record.toolCallId);
			const result = isRecord(record.result) ? record.result : {};
			const contentBlocks = Array.isArray(result.content) ? result.content : [];
			const resultText = contentBlocks
				.map((block) =>
					isRecord(block) && block.type === "text" && typeof block.text === "string" ? block.text : null,
				)
				.filter((text): text is string => text !== null)
				.join("\n");
			const call: ToolCall = {
				toolName: record.toolName,
				args: start?.args ?? {},
				resultText,
				details: result.details,
				isError: record.isError === true,
			};
			if (typeof record.durationMs === "number") {
				call.durationMs = record.durationMs;
			}
			toolCalls.push(call);
			return;
		}

		if (record.type === "message_end" && isRecord(record.message) && record.message.role === "assistant") {
			const message = record.message;
			if (Array.isArray(message.content)) {
				const text = message.content
					.map((block) =>
						isRecord(block) && block.type === "text" && typeof block.text === "string" ? block.text : "",
					)
					.join("");
				if (text) assistantText = text;
			}
			if (isRecord(message.usage)) {
				const usage = message.usage;
				if (typeof usage.totalTokens === "number") totalTokens += usage.totalTokens;
				if (isRecord(usage.cost) && typeof usage.cost.total === "number") totalCost += usage.cost.total;
			}
			return;
		}

		if (
			record.type === "extension_ui_request" &&
			record.method === "notify" &&
			typeof record.message === "string"
		) {
			notifications.push(record.message);
			return;
		}

		if (record.type === "agent_settled") {
			settleResolve?.();
		}
	};

	const rpcOptions = {
		agentDir: options.agentDir,
		cwd: workDir,
		model: options.model,
		thinkingLevel: options.thinkingLevel,
		offline: false,
		noMcp: true,
		env: { ...process.env, HOME: homeDir },
		timeoutMs: 20_000,
		onRecord: handleRecord,
	};
	const rpc = new PiRpc(
		sessionFile !== undefined
			? { ...rpcOptions, sessionFile }
			: rpcOptions,
	);

	let finalTodos = "";
	let error: string | undefined;
	let checks: Check[] = [];

	try {
		const commands = await rpc.request({ type: "get_commands" });
		if (!commands.success) throw new Error(`get_commands failed: ${commands.error ?? "unknown error"}`);
		const rawCommands = commands.data?.commands;
		const hasTodos =
			Array.isArray(rawCommands) &&
			(rawCommands as Array<{ name?: unknown }>).some((command) => command.name === "todos");
		if (!hasTodos) throw new Error("todos command was not registered from the installed package");

		const promptResponse = await rpc.request({ type: "prompt", message: scenario.prompt });
		if (!promptResponse.success) throw new Error(`prompt failed: ${promptResponse.error ?? "unknown error"}`);
		const disposition = isRecord(promptResponse.data) ? promptResponse.data.disposition : undefined;
		if (disposition !== "handled") {
			await withTimeout(
				settled,
				120_000,
				`Timed out waiting for agent_settled for scenario ${scenario.name}`,
			);
		}

		const notificationCount = rpc.notificationCount;
		const notificationPromise = rpc.waitForNotification(notificationCount, 10_000);
		const todosResponse = await rpc.request({ type: "prompt", message: "/todos" });
		if (!todosResponse.success) throw new Error(`/todos failed: ${todosResponse.error ?? "unknown error"}`);
		const finalNotification = await notificationPromise;
		finalTodos = finalNotification.message;

		checks = scenario.check({
			toolCalls,
			finalTodos,
			assistantText,
			notifications,
		});
	} catch (caught) {
		error = caught instanceof Error ? caught.message : String(caught);
		checks = [{ name: "scenario completed", passed: false, detail: error }];
	} finally {
		await rpc.close();
		rmSync(workDir, { recursive: true, force: true });
	}

	const report: ScenarioReport = {
		name: scenario.name,
		prompt: scenario.prompt,
		passed: error === undefined && checks.length > 0 && checks.every((check) => check.passed),
		durationMs: Date.now() - startedAt,
		checks,
		toolCalls,
		finalTodos,
		assistantText,
		notifications,
		usage: { totalTokens, cost: totalCost },
		stderr: rpc.stderrText.trim(),
	};
	if (error !== undefined) report.error = error;
	return report;
}

function renderMarkdown(report: EvalReport): string {
	const lines: string[] = [];
	lines.push("# Pi extension eval report");
	lines.push("");
	lines.push(`- Generated: ${report.generatedAt}`);
	lines.push(`- Model: \`${report.model}\``);
	lines.push(`- Thinking: \`${report.thinkingLevel}\``);
	lines.push(
		`- Package: \`${report.package.name}@${report.package.version}\` (commit ${report.package.gitCommit ?? "unknown"}${report.package.gitDirty ? ", dirty" : ""})`,
	);
	lines.push(`- Result: **${report.summary.passed}/${report.summary.total} passed** in ${report.summary.durationMs}ms`);
	if (report.tool) {
		lines.push("");
		lines.push("## Tool metadata");
		lines.push("");
		lines.push(`- Description: ${JSON.stringify(report.tool.description)}`);
		lines.push(`- Prompt snippet: ${JSON.stringify(report.tool.promptSnippet)}`);
		lines.push(`- Prompt guidelines: ${JSON.stringify(report.tool.promptGuidelines)}`);
	}

	for (const scenario of report.scenarios) {
		lines.push("");
		lines.push(`## ${scenario.name} — ${scenario.passed ? "PASS" : "FAIL"}`);
		lines.push("");
		lines.push(`Prompt: ${JSON.stringify(scenario.prompt)}`);
		lines.push("");
		lines.push("Checks:");
		for (const check of scenario.checks) {
			lines.push(`- ${check.passed ? "PASS" : "FAIL"} **${check.name}**: ${check.detail}`);
		}
		lines.push("");
		lines.push("Actual:");
		lines.push(`- Tool calls: ${formatCalls(scenario.toolCalls)}`);
		lines.push(`- Final /todos: ${JSON.stringify(scenario.finalTodos)}`);
		lines.push(`- Assistant text: ${JSON.stringify(scenario.assistantText)}`);
		if (scenario.usage.totalTokens > 0) {
			lines.push(`- Usage: ${scenario.usage.totalTokens} tokens, $${scenario.usage.cost.toFixed(6)}`);
		}
		if (scenario.error) {
			lines.push(`- Error: ${scenario.error}`);
		}
	}

	return lines.join("\n");
}

async function main(): Promise<void> {
	const cli = parseArgs(process.argv.slice(2));
	const model = resolveModel(cli.model);
	const thinkingLevel = resolveThinkingLevel(cli.thinkingLevel);
	const reportPath = cli.reportPath
		? resolve(process.cwd(), cli.reportPath)
		: join(repoRoot, ".eval", "latest.json");
	const markdownPath = reportPath.endsWith(".json")
		? `${reportPath.slice(0, -".json".length)}.md`
		: `${reportPath}.md`;

	const selectedScenarios = cli.scenario
		? scenarios.filter((scenario) => scenario.name === cli.scenario)
		: scenarios;
	if (selectedScenarios.length === 0) {
		throw new Error(`No scenario matched ${JSON.stringify(cli.scenario)}`);
	}

	const packageJson = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
		name?: unknown;
		version?: unknown;
	};
	const gitCommit = commandOutput("git", ["rev-parse", "--short", "HEAD"]);
	const gitStatus = commandOutput("git", ["status", "--porcelain"]);
	const agentDir = mkdtempSync(join(tmpdir(), "pi-extensions-eval-agent-"));
	const tempRoot = mkdtempSync(join(tmpdir(), "pi-extensions-eval-"));
	const startedAt = Date.now();
	const reports: ScenarioReport[] = [];

	try {
		installPackage(agentDir, repoRoot, repoRoot);
		for (const scenario of selectedScenarios) {
			const scenarioReport = await runScenario(scenario, {
				agentDir,
				model,
				thinkingLevel,
				tempRoot,
			});
			reports.push(scenarioReport);
			const marker = scenarioReport.passed ? "PASS" : "FAIL";
			console.log(`${marker} ${scenarioReport.name} (${scenarioReport.durationMs}ms)`);
			if (!scenarioReport.passed) {
				for (const check of scenarioReport.checks.filter((item) => !item.passed)) {
					console.log(`  FAIL ${check.name}: ${check.detail}`);
				}
				console.log(`  tool calls: ${formatCalls(scenarioReport.toolCalls)}`);
				console.log(`  final /todos: ${JSON.stringify(scenarioReport.finalTodos)}`);
				console.log(`  assistant: ${JSON.stringify(scenarioReport.assistantText)}`);
				if (scenarioReport.error) console.log(`  error: ${scenarioReport.error}`);
			}
		}
	} finally {
		rmSync(agentDir, { recursive: true, force: true });
		rmSync(tempRoot, { recursive: true, force: true });
	}

	const passed = reports.filter((report) => report.passed).length;
	const failed = reports.length - passed;
	const evalReport: EvalReport = {
		schemaVersion: 1,
		generatedAt: new Date().toISOString(),
		model,
		thinkingLevel,
		package: {
			name: typeof packageJson.name === "string" ? packageJson.name : "unknown",
			version: typeof packageJson.version === "string" ? packageJson.version : "unknown",
			...(gitCommit !== undefined ? { gitCommit } : {}),
			...(gitStatus !== undefined ? { gitDirty: gitStatus.length > 0 } : {}),
		},
		tool: captureToolMetadata(),
		summary: {
			total: reports.length,
			passed,
			failed,
			durationMs: Date.now() - startedAt,
		},
		scenarios: reports,
	};

	mkdirSync(dirname(reportPath), { recursive: true });
	writeFileSync(reportPath, `${JSON.stringify(evalReport, null, 2)}\n`);
	writeFileSync(markdownPath, `${renderMarkdown(evalReport)}\n`);

	console.log("");
	console.log(`Result: ${passed}/${reports.length} passed in ${evalReport.summary.durationMs}ms`);
	console.log(`Model: ${model} (thinking ${thinkingLevel})`);
	console.log(`JSON report: ${reportPath}`);
	console.log(`Markdown report: ${markdownPath}`);

	process.exitCode = failed > 0 ? 1 : 0;
}

main().catch((error: unknown) => {
	const message = error instanceof Error ? error.stack ?? error.message : String(error);
	console.error(message);
	process.exitCode = 1;
});
