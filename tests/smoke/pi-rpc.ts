import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type RpcRecord = Record<string, unknown>;

export interface PiRpcOptions {
	extensionPath?: string;
	agentDir?: string;
	cwd: string;
	sessionFile?: string;
	timeoutMs?: number;
	offline?: boolean;
	model?: string;
	thinkingLevel?: string;
	noBuiltinTools?: boolean;
	noMcp?: boolean;
	excludeTools?: string[];
	env?: NodeJS.ProcessEnv;
	onRecord?: (record: RpcRecord) => void;
}

export function installPackage(agentDir: string, source: string, cwd: string): void {
	const result = spawnSync(process.env.PI_BIN ?? "pi", ["--agent-dir", agentDir, "install", source], {
		cwd,
		encoding: "utf8",
	});
	if (result.status !== 0) {
		const details = result.error?.message ?? result.stderr?.trim() ?? result.stdout?.trim() ?? "unknown error";
		throw new Error(`pi install failed (status=${result.status ?? "null"}): ${details}`);
	}
}

export interface RpcResponse {
	id?: string;
	command: string;
	success: boolean;
	error?: string;
	data?: RpcRecord;
}

export interface RpcNotification {
	message: string;
	notifyType?: string;
}

interface PendingRequest {
	resolve: (response: RpcResponse) => void;
	reject: (error: Error) => void;
	timer: NodeJS.Timeout;
}

interface NotificationWaiter {
	afterCount: number;
	resolve: (notification: RpcNotification) => void;
	reject: (error: Error) => void;
	timer: NodeJS.Timeout;
}

export class PiRpc {
	private readonly child: ChildProcessWithoutNullStreams;
	private readonly timeoutMs: number;
	private readonly tempDir: string | undefined;
	private readonly agentDir: string;
	private readonly onRecord: ((record: RpcRecord) => void) | undefined;
	private readonly exitPromise: Promise<void>;
	private readonly pending = new Map<string, PendingRequest>();
	private readonly notificationWaiters: NotificationWaiter[] = [];
	private readonly notifications: RpcNotification[] = [];
	private buffer = "";
	private stderr = "";
	private protocolError: Error | undefined;
	private nextId = 1;
	private exited = false;

	constructor(options: PiRpcOptions) {
		this.timeoutMs = options.timeoutMs ?? 15_000;
		this.onRecord = options.onRecord;
		if (options.agentDir !== undefined) {
			this.tempDir = undefined;
			this.agentDir = options.agentDir;
		} else {
			this.tempDir = mkdtempSync(join(tmpdir(), "pi-extensions-smoke-"));
			this.agentDir = join(this.tempDir, "agent");
		}

		const args = [
			"--mode",
			"rpc",
			"--agent-dir",
			this.agentDir,
			"--no-skills",
			"--no-prompt-templates",
			"--no-themes",
			"--no-context-files",
		];
		if (options.offline ?? true) {
			args.push("--offline");
		}
		if (options.model !== undefined) {
			args.push("--model", options.model);
		}
		if (options.thinkingLevel !== undefined) {
			args.push("--thinking", options.thinkingLevel);
		}
		if (options.noBuiltinTools) {
			args.push("--no-builtin-tools");
		}
		if (options.noMcp) {
			args.push("--no-mcp");
		}
		if (options.excludeTools && options.excludeTools.length > 0) {
			args.push("--exclude-tools", options.excludeTools.join(","));
		}
		if (options.extensionPath !== undefined) {
			args.push("--no-extensions", "-e", options.extensionPath);
		}
		if (options.sessionFile !== undefined) {
			args.push("--session", options.sessionFile);
		} else {
			args.push("--no-session");
		}

		this.child = spawn(process.env.PI_BIN ?? "pi", args, {
			cwd: options.cwd,
			env: options.env,
			stdio: ["pipe", "pipe", "pipe"],
		});
		this.child.stdin.on("error", () => {});
		this.child.stdout.setEncoding("utf8");
		this.child.stderr.setEncoding("utf8");

		this.exitPromise = new Promise<void>((resolve) => {
			let finished = false;
			const finish = (detail: string) => {
				if (finished) return;
				finished = true;
				this.exited = true;
				this.failAll(new Error(detail));
				resolve();
			};

			this.child.once("exit", (code, signal) => {
				finish(`pi exited (code=${code ?? "null"}, signal=${signal ?? "null"})`);
			});
			this.child.once("error", (error) => {
				finish(`Failed to start pi: ${error.message}`);
			});
		});

		this.child.stdout.on("data", (chunk: string) => {
			this.buffer += chunk;
			let newlineIndex = this.buffer.indexOf("\n");
			while (newlineIndex >= 0) {
				const line = this.buffer.slice(0, newlineIndex).replace(/\r$/, "");
				this.buffer = this.buffer.slice(newlineIndex + 1);
				if (line) {
					this.handleLine(line);
				}
				newlineIndex = this.buffer.indexOf("\n");
			}
		});
		this.child.stderr.on("data", (chunk: string) => {
			this.stderr += chunk;
		});
	}

	get notificationCount(): number {
		return this.notifications.length;
	}

	get stderrText(): string {
		return this.stderr;
	}

	request(command: RpcRecord): Promise<RpcResponse> {
		if (this.exited) {
			return Promise.reject(new Error(`pi is not running\n${this.diagnostics()}`));
		}

		const id = `req-${this.nextId++}`;
		const line = `${JSON.stringify({ ...command, id })}\n`;

		return new Promise<RpcResponse>((resolve, reject) => {
			const timer = setTimeout(() => {
				if (!this.pending.delete(id)) return;
				reject(
					new Error(
						`Timed out after ${this.timeoutMs}ms waiting for ${String(command.type)} response\n${this.diagnostics()}`,
					),
				);
			}, this.timeoutMs);

			this.pending.set(id, { resolve, reject, timer });
			this.child.stdin.write(line, (error) => {
				if (!error) return;
				const pending = this.pending.get(id);
				if (!pending) return;
				this.pending.delete(id);
				clearTimeout(pending.timer);
				pending.reject(new Error(`Failed to write RPC command: ${error.message}\n${this.diagnostics()}`));
			});
		});
	}

	waitForNotification(afterCount: number, timeoutMs = this.timeoutMs): Promise<RpcNotification> {
		if (afterCount >= 0 && afterCount < this.notifications.length) {
			const existing = this.notifications[afterCount];
			if (existing) return Promise.resolve(existing);
		}

		return new Promise<RpcNotification>((resolve, reject) => {
			let waiter: NotificationWaiter | undefined;
			const timer = setTimeout(() => {
				if (waiter) {
					const index = this.notificationWaiters.indexOf(waiter);
					if (index >= 0) {
						this.notificationWaiters.splice(index, 1);
					}
				}
				reject(
					new Error(
						`Timed out after ${timeoutMs}ms waiting for extension notification after ${afterCount}\n${this.diagnostics()}`,
					),
				);
			}, timeoutMs);

			waiter = { afterCount, resolve, reject, timer };
			this.notificationWaiters.push(waiter);
		});
	}

	async close(): Promise<void> {
		try {
			if (!this.exited) {
				this.child.stdin.end();
				if (!(await this.waitForExit(5_000))) {
					this.child.kill("SIGTERM");
					if (!(await this.waitForExit(2_000))) {
						this.child.kill("SIGKILL");
						await this.waitForExit(1_000);
					}
				}
			}
		} finally {
			if (this.tempDir !== undefined) {
				rmSync(this.tempDir, { recursive: true, force: true });
			}
		}
	}

	private async waitForExit(timeoutMs: number): Promise<boolean> {
		let timer: NodeJS.Timeout | undefined;
		try {
			return await Promise.race([
				this.exitPromise.then(() => true),
				new Promise<boolean>((resolve) => {
					timer = setTimeout(() => resolve(false), timeoutMs);
				}),
			]);
		} finally {
			if (timer) {
				clearTimeout(timer);
			}
		}
	}

	private handleLine(line: string): void {
		let record: RpcRecord;
		try {
			const parsed: unknown = JSON.parse(line);
			if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
				throw new Error("expected a JSON object");
			}
			record = parsed as RpcRecord;
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.protocolError = new Error(message);
			this.failAll(new Error(`Malformed RPC record from pi (${message}): ${line}`));
			return;
		}

		this.onRecord?.(record);

		if (record.type === "response" && typeof record.id === "string") {
			const pending = this.pending.get(record.id);
			if (!pending) return;
			this.pending.delete(record.id);
			clearTimeout(pending.timer);
			pending.resolve(record as unknown as RpcResponse);
			return;
		}

		if (
			record.type === "extension_ui_request" &&
			record.method === "notify" &&
			typeof record.message === "string"
		) {
			const notification: RpcNotification = { message: record.message };
			if (typeof record.notifyType === "string") {
				notification.notifyType = record.notifyType;
			}
			this.pushNotification(notification);
		}
	}

	private pushNotification(notification: RpcNotification): void {
		const index = this.notifications.length;
		this.notifications.push(notification);

		for (let i = this.notificationWaiters.length - 1; i >= 0; i -= 1) {
			const waiter = this.notificationWaiters[i];
			if (!waiter || index < waiter.afterCount) continue;
			this.notificationWaiters.splice(i, 1);
			clearTimeout(waiter.timer);
			waiter.resolve(notification);
		}
	}

	private failAll(error: Error): void {
		const fullError = new Error(`${error.message}\n${this.diagnostics()}`);

		for (const pending of this.pending.values()) {
			clearTimeout(pending.timer);
			pending.reject(fullError);
		}
		this.pending.clear();

		for (const waiter of this.notificationWaiters) {
			clearTimeout(waiter.timer);
			waiter.reject(fullError);
		}
		this.notificationWaiters.length = 0;
	}

	private diagnostics(): string {
		const parts = [`stderr:\n${this.stderr.trim() || "(empty)"}`];
		if (this.protocolError) {
			parts.push(`protocol error: ${this.protocolError.message}`);
		}
		return parts.join("\n");
	}
}
