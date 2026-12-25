import { chmodSync, copyFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

export interface CliOptions {
	scenario?: string;
	model?: string;
	thinkingLevel?: string;
	reportPath?: string;
	runs?: number;
	authFrom?: string;
}

export interface SeedTodo {
	id: number;
	text: string;
	done: boolean;
}

export interface ToolCall {
	toolName: string;
	args: Record<string, unknown>;
	resultText: string;
	details: unknown;
	isError: boolean;
	durationMs?: number;
}

export interface Check {
	name: string;
	passed: boolean;
	detail: string;
}

export interface ScenarioContext {
	toolCalls: ToolCall[];
	finalTodos: string;
	assistantText: string;
	notifications: string[];
}

export interface Scenario {
	name: string;
	prompt: string;
	followUpPrompts?: string[];
	files?: Record<string, string>;
	seed?: {
		todos: SeedTodo[];
		nextId: number;
	};
	check(context: ScenarioContext): Check[];
}

export interface ScenarioReport {
	name: string;
	run: number;
	prompts: string[];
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

export interface ScenarioAggregate {
	name: string;
	prompts: string[];
	runs: number;
	passed: number;
	failed: number;
	passRate: number;
	totalToolCalls: number;
	averageToolCalls: number;
	totalTokens: number;
	totalCost: number;
	results: ScenarioReport[];
}

export interface EvalToolMetadata {
	name?: unknown;
	description?: unknown;
	promptSnippet?: unknown;
	promptGuidelines?: unknown;
}

export interface EvalReport {
	schemaVersion: 2;
	generatedAt: string;
	model: string;
	thinkingLevel: string;
	runs: number;
	package: {
		name: string;
		version: string;
		gitCommit?: string;
		gitDirty?: boolean;
	};
	tool: EvalToolMetadata | null;
	summary: {
		scenarios: number;
		totalRuns: number;
		passedRuns: number;
		failedRuns: number;
		passRate: number;
		totalToolCalls: number;
		averageToolCalls: number;
		totalTokens: number;
		totalCost: number;
		durationMs: number;
	};
	scenarios: ScenarioAggregate[];
}

export interface EvalReportInput {
	generatedAt: string;
	model: string;
	thinkingLevel: string;
	runs: number;
	package: EvalReport["package"];
	tool: EvalToolMetadata | null;
	aggregates: ScenarioAggregate[];
	durationMs: number;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseArgs(argv: string[]): CliOptions {
	const options: CliOptions = {};

	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		const value = argv[i + 1];
		if (
			arg === "--scenario" ||
			arg === "--model" ||
			arg === "--thinking" ||
			arg === "--report" ||
			arg === "--runs" ||
			arg === "--auth-from"
		) {
			if (!value) {
				throw new Error(`Missing value for ${arg}`);
			}
			i += 1;
			if (arg === "--scenario") options.scenario = value;
			if (arg === "--model") options.model = value;
			if (arg === "--thinking") options.thinkingLevel = value;
			if (arg === "--report") options.reportPath = value;
			if (arg === "--auth-from") options.authFrom = value;
			if (arg === "--runs") {
				const runs = parsePositiveInt(value, "--runs");
				options.runs = runs;
			}
			continue;
		}
		throw new Error(`Unknown argument: ${arg}`);
	}

	return options;
}

export function resolveRuns(cliRuns: number | undefined, envValue = process.env.PI_EVAL_RUNS): number {
	if (cliRuns !== undefined) return cliRuns;
	if (envValue !== undefined) {
		return parsePositiveInt(envValue, "PI_EVAL_RUNS");
	}
	return 1;
}

function parsePositiveInt(value: string, label: string): number {
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed < 1) {
		throw new Error(`${label} must be a positive integer, got ${JSON.stringify(value)}`);
	}
	return parsed;
}

export function copyAuthFile(authFrom: string, agentDir: string): void {
	if (!existsSync(authFrom)) {
		throw new Error(`Auth path does not exist: ${authFrom}`);
	}
	const source = statSync(authFrom).isDirectory() ? join(authFrom, "auth.json") : authFrom;
	if (!existsSync(source)) {
		throw new Error(`Auth file not found: ${source}`);
	}
	const destination = join(agentDir, "auth.json");
	copyFileSync(source, destination);
	chmodSync(destination, 0o600);
}

export function formatCalls(calls: ToolCall[]): string {
	if (calls.length === 0) return "(none)";
	return calls.map((call) => `${call.toolName}(${JSON.stringify(call.args)})`).join(", ");
}

export function formatPercent(rate: number): string {
	return `${(rate * 100).toFixed(1)}%`;
}

export function aggregateScenario(scenario: Scenario, results: ScenarioReport[]): ScenarioAggregate {
	const passed = results.filter((result) => result.passed).length;
	const totalToolCalls = results.reduce((sum, result) => sum + result.toolCalls.length, 0);
	const totalTokens = results.reduce((sum, result) => sum + result.usage.totalTokens, 0);
	const totalCost = results.reduce((sum, result) => sum + result.usage.cost, 0);
	const prompts = [scenario.prompt, ...(scenario.followUpPrompts ?? [])];

	return {
		name: scenario.name,
		prompts,
		runs: results.length,
		passed,
		failed: results.length - passed,
		passRate: results.length > 0 ? passed / results.length : 0,
		totalToolCalls,
		averageToolCalls: results.length > 0 ? totalToolCalls / results.length : 0,
		totalTokens,
		totalCost,
		results,
	};
}

export function buildEvalReport(input: EvalReportInput): EvalReport {
	const totalRuns = input.aggregates.reduce((sum, scenario) => sum + scenario.runs, 0);
	const passedRuns = input.aggregates.reduce((sum, scenario) => sum + scenario.passed, 0);
	const failedRuns = totalRuns - passedRuns;
	const totalToolCalls = input.aggregates.reduce((sum, scenario) => sum + scenario.totalToolCalls, 0);
	const totalTokens = input.aggregates.reduce((sum, scenario) => sum + scenario.totalTokens, 0);
	const totalCost = input.aggregates.reduce((sum, scenario) => sum + scenario.totalCost, 0);

	return {
		schemaVersion: 2,
		generatedAt: input.generatedAt,
		model: input.model,
		thinkingLevel: input.thinkingLevel,
		runs: input.runs,
		package: input.package,
		tool: input.tool,
		summary: {
			scenarios: input.aggregates.length,
			totalRuns,
			passedRuns,
			failedRuns,
			passRate: totalRuns > 0 ? passedRuns / totalRuns : 0,
			totalToolCalls,
			averageToolCalls: totalRuns > 0 ? totalToolCalls / totalRuns : 0,
			totalTokens,
			totalCost,
			durationMs: input.durationMs,
		},
		scenarios: input.aggregates,
	};
}

export function renderMarkdown(report: EvalReport): string {
	const lines: string[] = [];
	lines.push("# Pi extension eval report");
	lines.push("");
	lines.push(`- Generated: ${report.generatedAt}`);
	lines.push(`- Model: \`${report.model}\``);
	lines.push(`- Thinking: \`${report.thinkingLevel}\``);
	lines.push(`- Runs per scenario: ${report.runs}`);
	lines.push(
		`- Package: \`${report.package.name}@${report.package.version}\` (commit ${report.package.gitCommit ?? "unknown"}${report.package.gitDirty ? ", dirty" : ""})`,
	);
	lines.push(
		`- Result: **${report.summary.passedRuns}/${report.summary.totalRuns} runs passed** (${formatPercent(report.summary.passRate)}) across ${report.summary.scenarios} scenarios in ${report.summary.durationMs}ms`,
	);
	lines.push(
		`- Tool calls: ${report.summary.totalToolCalls} total, ${report.summary.averageToolCalls.toFixed(2)} average per run`,
	);
	lines.push(`- Usage: ${report.summary.totalTokens} tokens, $${report.summary.totalCost.toFixed(6)}`);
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
		lines.push(
			`## ${scenario.name} — ${scenario.failed === 0 ? "PASS" : "FAIL"} (${scenario.passed}/${scenario.runs} runs, ${scenario.averageToolCalls.toFixed(2)} avg calls)`,
		);
		lines.push("");
		lines.push(`Prompts: ${JSON.stringify(scenario.prompts)}`);

		for (const result of scenario.results) {
			lines.push("");
			lines.push(`### Run ${result.run} — ${result.passed ? "PASS" : "FAIL"}`);
			lines.push("");
			lines.push("Checks:");
			for (const check of result.checks) {
				lines.push(`- ${check.passed ? "PASS" : "FAIL"} **${check.name}**: ${check.detail}`);
			}
			lines.push("");
			lines.push("Actual:");
			lines.push(`- Tool calls: ${formatCalls(result.toolCalls)}`);
			lines.push(`- Final /todos: ${JSON.stringify(result.finalTodos)}`);
			lines.push(`- Assistant text: ${JSON.stringify(result.assistantText)}`);
			if (result.usage.totalTokens > 0) {
				lines.push(`- Usage: ${result.usage.totalTokens} tokens, $${result.usage.cost.toFixed(6)}`);
			}
			if (result.error) {
				lines.push(`- Error: ${result.error}`);
			}
		}
	}

	return lines.join("\n");
}
