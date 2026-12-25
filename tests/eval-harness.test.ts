import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	aggregateScenario,
	buildEvalReport,
	copyAuthFile,
	formatPercent,
	parseArgs,
	renderMarkdown,
	resolveRuns,
	type Scenario,
	type ScenarioReport,
} from "./eval/harness.ts";

const testsDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testsDir, "..");
const evalScript = resolve(testsDir, "eval/todo.eval.ts");

function makeResult(run: number, passed: boolean, calls: number, tokens: number, cost: number): ScenarioReport {
	return {
		name: "scenario-a",
		run,
		prompts: ["Prompt A"],
		passed,
		durationMs: 100 * run,
		checks: [{ name: "check", passed, detail: passed ? "ok" : "failed detail" }],
		toolCalls: Array.from({ length: calls }, () => ({
			toolName: "todo",
			args: { action: "list" },
			resultText: "No todos",
			details: {},
			isError: false,
		})),
		finalTodos: "No todos",
		assistantText: passed ? "Done" : "",
		notifications: [],
		usage: { totalTokens: tokens, cost },
		stderr: "",
		...(passed ? {} : { error: "failure detail" }),
	};
}

describe("eval CLI parsing", () => {
	it("parses all supported flags", () => {
		const options = parseArgs([
			"--scenario",
			"toggle-by-text",
			"--model",
			"provider/model",
			"--thinking",
			"high",
			"--report",
			"out.json",
			"--runs",
			"3",
			"--auth-from",
			"/tmp/agent",
		]);
		assert.deepEqual(options, {
			scenario: "toggle-by-text",
			model: "provider/model",
			thinkingLevel: "high",
			reportPath: "out.json",
			runs: 3,
			authFrom: "/tmp/agent",
		});
	});

	it("rejects missing values, invalid runs, and unknown flags", () => {
		assert.throws(() => parseArgs(["--scenario"]), /Missing value for --scenario/);
		assert.throws(() => parseArgs(["--runs", "0"]), /--runs must be a positive integer/);
		assert.throws(() => parseArgs(["--runs", "1.5"]), /--runs must be a positive integer/);
		assert.throws(() => parseArgs(["--runs", "abc"]), /--runs must be a positive integer/);
		assert.throws(() => parseArgs(["--bogus"]), /Unknown argument: --bogus/);
	});

	it("resolves runs from CLI, environment, or default", () => {
		assert.equal(resolveRuns(undefined, undefined), 1);
		assert.equal(resolveRuns(undefined, "2"), 2);
		assert.equal(resolveRuns(4, "2"), 4);
		assert.throws(() => resolveRuns(undefined, "0"), /PI_EVAL_RUNS must be a positive integer/);
		assert.throws(() => resolveRuns(undefined, "nope"), /PI_EVAL_RUNS must be a positive integer/);
	});

	it("copies stored auth.json from a directory or file with private permissions", () => {
		const root = mkdtempSync(join(tmpdir(), "pi-eval-auth-test-"));
		const sourceDir = join(root, "source");
		const agentDir = join(root, "agent");
		try {
			mkdirSync(sourceDir, { recursive: true });
			mkdirSync(agentDir, { recursive: true });
			const authPath = join(sourceDir, "auth.json");
			writeFileSync(authPath, '{"provider":{"key":"secret"}}\n');

			copyAuthFile(sourceDir, agentDir);
			assert.equal(readFileSync(join(agentDir, "auth.json"), "utf8"), '{"provider":{"key":"secret"}}\n');
			assert.equal(statSync(join(agentDir, "auth.json")).mode & 0o777, 0o600);

			const secondAgentDir = join(root, "agent2");
			mkdirSync(secondAgentDir, { recursive: true });
			copyAuthFile(authPath, secondAgentDir);
			assert.equal(readFileSync(join(secondAgentDir, "auth.json"), "utf8"), '{"provider":{"key":"secret"}}\n');

			assert.throws(() => copyAuthFile(join(root, "missing"), agentDir), /Auth path does not exist/);
			const emptyDir = join(root, "empty");
			mkdirSync(emptyDir, { recursive: true });
			assert.throws(() => copyAuthFile(emptyDir, agentDir), /Auth file not found/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("eval aggregation", () => {
	const scenario: Scenario = {
		name: "scenario-a",
		prompt: "Prompt A",
		followUpPrompts: ["Prompt B"],
		check: () => [],
	};
	const results = [makeResult(1, true, 2, 100, 0.01), makeResult(2, false, 0, 50, 0.005)];

	it("aggregates pass rates, calls, tokens, and cost", () => {
		const aggregate = aggregateScenario(scenario, results);
		assert.equal(aggregate.runs, 2);
		assert.equal(aggregate.passed, 1);
		assert.equal(aggregate.failed, 1);
		assert.equal(aggregate.passRate, 0.5);
		assert.equal(aggregate.totalToolCalls, 2);
		assert.equal(aggregate.averageToolCalls, 1);
		assert.equal(aggregate.totalTokens, 150);
		assert.equal(aggregate.totalCost, 0.015);
		assert.deepEqual(aggregate.prompts, ["Prompt A", "Prompt B"]);
		assert.deepEqual(aggregate.results, results);
	});

	it("builds schema v2 summary totals across scenarios", () => {
		const aggregateA = aggregateScenario(scenario, results);
		const aggregateB = aggregateScenario(
			{ ...scenario, name: "scenario-b", followUpPrompts: [] },
			[makeResult(1, true, 3, 90, 0.004)],
		);
		const report = buildEvalReport({
			generatedAt: "2026-01-01T00:00:00.000Z",
			model: "provider/model",
			thinkingLevel: "high",
			runs: 2,
			package: { name: "pi-extensions", version: "0.1.2", gitCommit: "abc1234", gitDirty: true },
			tool: { name: "todo", description: "Manage todos" },
			aggregates: [aggregateA, aggregateB],
			durationMs: 1234,
		});

		assert.equal(report.schemaVersion, 2);
		assert.equal(report.runs, 2);
		assert.deepEqual(report.summary, {
			scenarios: 2,
			totalRuns: 3,
			passedRuns: 2,
			failedRuns: 1,
			passRate: 2 / 3,
			totalToolCalls: 5,
			averageToolCalls: 5 / 3,
			totalTokens: 240,
			totalCost: 0.019,
			durationMs: 1234,
		});
	});

	it("renders readable Markdown including failed runs", () => {
		assert.equal(formatPercent(2 / 3), "66.7%");
		const aggregate = aggregateScenario(scenario, results);
		const report = buildEvalReport({
			generatedAt: "2026-01-01T00:00:00.000Z",
			model: "provider/model",
			thinkingLevel: "high",
			runs: 2,
			package: { name: "pi-extensions", version: "0.1.2" },
			tool: {
				name: "todo",
				description: "Manage todos",
				promptSnippet: "Manage the todo list",
				promptGuidelines: ["Use the todo tool for todo lists."],
			},
			aggregates: [aggregate],
			durationMs: 200,
		});
		const markdown = renderMarkdown(report);

		assert.match(markdown, /# Pi extension eval report/);
		assert.match(markdown, /Runs per scenario: 2/);
		assert.match(markdown, /1\/2 runs passed.*50\.0%/);
		assert.match(markdown, /Tool calls: 2 total, 1\.00 average per run/);
		assert.match(markdown, /## Tool metadata/);
		assert.match(markdown, /Prompt snippet: "Manage the todo list"/);
		assert.match(markdown, /## scenario-a — FAIL \(1\/2 runs, 1\.00 avg calls\)/);
		assert.match(markdown, /### Run 1 — PASS/);
		assert.match(markdown, /### Run 2 — FAIL/);
		assert.match(markdown, /FAIL \*\*check\*\*: failed detail/);
		assert.match(markdown, /- Error: failure detail/);
	});
});

describe("eval CLI failure behavior", () => {
	it("exits non-zero on invalid arguments before resolving a model", () => {
		const result = spawnSync(process.execPath, [evalScript, "--runs", "0"], {
			cwd: repoRoot,
			encoding: "utf8",
		});
		assert.notEqual(result.status, 0);
		assert.match(result.stderr, /--runs must be a positive integer/);
	});
});
