import { chmodSync, existsSync } from "node:fs";
import { basename, join } from "node:path";
import type { SessionRecord } from "../db/schema";
import {
	extractInteractionContext,
	type InteractionContext,
} from "./approval-context";

export type RunnerResultState = "completed" | "failed" | "timed_out";

export interface RunnerResult {
	runnerId: string;
	state: RunnerResultState;
	output: string;
	exitCode: number;
	durationMs: number;
}

interface RunnerConfig {
	command: string;
	args: string[];
	approvalPolicy: "on-request" | "never";
}

interface ActiveCommand {
	startedAt: number;
	output: string;
	interactionBuffer: string;
	timeoutId: Timer;
	forceTimeoutId?: Timer;
	timedOut: boolean;
	cancelled: boolean;
	awaitingInput: boolean;
	lastInteractionSignature: string | null;
	pendingInteraction: InteractionContext | null;
	process: Bun.Subprocess;
	onChunk?: (chunk: string) => void;
	onInteractionRequested?: (context: InteractionContext) => void;
	resolve: (result: RunnerResult) => void;
	reject: (error: Error) => void;
}

interface SessionProcess {
	runnerId: string;
	active?: ActiveCommand;
}

const COMMON_BIN_DIRS = [
	"/opt/homebrew/bin",
	"/usr/local/bin",
	"/usr/bin",
	"/bin",
	process.env.HOME ? join(process.env.HOME, ".bun/bin") : "",
	process.env.HOME ? join(process.env.HOME, ".local/bin") : "",
].filter((dir) => dir.length > 0);

const CODEX_SUBCOMMANDS = new Set([
	"exec",
	"review",
	"login",
	"logout",
	"mcp",
	"mcp-server",
	"app-server",
	"app",
	"completion",
	"sandbox",
	"debug",
	"apply",
	"a",
	"resume",
	"fork",
	"cloud",
	"features",
	"help",
]);
const INTERACTION_BUFFER_LIMIT = 8000;

function buildRunnerId(sessionId: string): string {
	return `runner-${sessionId.slice(0, 8)}`;
}

function getInteractionSignature(context: InteractionContext): string {
	const options = context.options?.join("|") ?? "";
	return `${context.kind}|${context.prompt}|${options}|${context.command ?? ""}`;
}

export class Runner {
	private readonly sessionProcesses = new Map<string, SessionProcess>();
	private readonly runnerBySession = new Map<string, string>();
	private readonly helperScriptPath = join(
		process.cwd(),
		"scripts",
		"codex-pty-proxy.mjs",
	);

	constructor(private readonly config: RunnerConfig) {
		this.ensureNodePtySpawnHelperExecutable();
	}

	private ensureNodePtySpawnHelperExecutable(): void {
		const prebuildRoot = join(
			process.cwd(),
			"node_modules",
			"node-pty",
			"prebuilds",
		);
		const targets = [
			`${process.platform}-${process.arch}`,
			"darwin-arm64",
			"darwin-x64",
		]
			.map((plat) => join(prebuildRoot, plat, "spawn-helper"))
			.filter((path) => existsSync(path));

		for (const target of targets) {
			try {
				chmodSync(target, 0o755);
			} catch {
				// Ignore; startup will still surface a clear PTY error if this fails.
			}
		}
	}

	private isCodexExecutable(commandPath: string): boolean {
		const name = basename(commandPath).toLowerCase();
		return name === "codex" || name.startsWith("codex-");
	}

	private resolveExecutable(command: string): string {
		const trimmed = command.trim();
		if (!trimmed) {
			return trimmed;
		}

		if (trimmed.includes("/")) {
			return trimmed;
		}

		const fromPath = Bun.which(trimmed);
		if (fromPath) {
			return fromPath;
		}

		for (const dir of COMMON_BIN_DIRS) {
			const candidate = join(dir, trimmed);
			if (existsSync(candidate)) {
				return candidate;
			}
		}

		return trimmed;
	}

	private resolveNodeExecutable(): string {
		return Bun.which("node") ?? "node";
	}

	private extractApprovalPolicy(args: string[]): {
		policy: string | null;
		sanitizedArgs: string[];
	} {
		let policy: string | null = null;
		const sanitizedArgs: string[] = [];

		for (let i = 0; i < args.length; i += 1) {
			const arg = args[i];
			if (arg.startsWith("--ask-for-approval=")) {
				const value = arg.slice("--ask-for-approval=".length).trim();
				if (value) {
					policy = value;
				}
				continue;
			}
			if (arg.startsWith("-a=")) {
				const value = arg.slice("-a=".length).trim();
				if (value) {
					policy = value;
				}
				continue;
			}
			if (arg === "--ask-for-approval" || arg === "-a") {
				const candidate = args[i + 1];
				if (candidate && !candidate.startsWith("-")) {
					policy = candidate;
					i += 1;
				}
				continue;
			}
			sanitizedArgs.push(arg);
		}

		return { policy, sanitizedArgs };
	}

	private buildInvocationArgs(commandPath: string, prompt: string): string[] {
		const hasPromptPlaceholder = this.config.args.includes("{prompt}");
		let resolvedArgs = this.config.args.map((arg) =>
			arg === "{prompt}" ? prompt : arg,
		);

		if (this.isCodexExecutable(commandPath)) {
			const extractedApproval = this.extractApprovalPolicy(resolvedArgs);
			resolvedArgs = extractedApproval.sanitizedArgs;

			const hasSubcommand = resolvedArgs.some((arg) =>
				CODEX_SUBCOMMANDS.has(arg),
			);
			if (!hasSubcommand) {
				resolvedArgs = ["exec", ...resolvedArgs];
			}

			const approvalPolicy =
				extractedApproval.policy ?? this.config.approvalPolicy;
			const subcommandIndex = resolvedArgs.findIndex((arg) =>
				CODEX_SUBCOMMANDS.has(arg),
			);
			const approvalInsertIndex = subcommandIndex >= 0 ? subcommandIndex : 0;
			resolvedArgs.splice(
				approvalInsertIndex,
				0,
				"--ask-for-approval",
				approvalPolicy,
			);

			const execIndex = resolvedArgs.indexOf("exec");
			const hasSkipRepoCheckFlag = resolvedArgs.includes(
				"--skip-git-repo-check",
			);
			if (execIndex !== -1 && !hasSkipRepoCheckFlag) {
				resolvedArgs.splice(execIndex + 1, 0, "--skip-git-repo-check");
			}

			const hasSandboxFlag =
				resolvedArgs.includes("--sandbox") || resolvedArgs.includes("-s");
			if (!hasSandboxFlag && execIndex !== -1) {
				resolvedArgs.splice(execIndex + 1, 0, "--sandbox", "workspace-write");
			}
		}

		if (!hasPromptPlaceholder) {
			resolvedArgs.push(prompt);
		}

		return resolvedArgs;
	}

	private disposeSessionProcess(sessionId: string): void {
		const sessionProcess = this.sessionProcesses.get(sessionId);
		if (!sessionProcess) {
			return;
		}

		this.sessionProcesses.delete(sessionId);
		try {
			sessionProcess.active?.process.kill();
		} catch {
			// Ignore cleanup errors.
		}
	}

	private startCommandProcess(
		session: SessionRecord,
		commandPath: string,
		args: string[],
	): Bun.Subprocess {
		if (!existsSync(this.helperScriptPath)) {
			throw new Error(
				`Node PTY helper missing at ${this.helperScriptPath}. Run bun install again.`,
			);
		}

		const nodePath = this.resolveNodeExecutable();
		if (!nodePath) {
			throw new Error("Node.js executable not found in PATH.");
		}

		const helperArgs = [
			nodePath,
			this.helperScriptPath,
			"--cwd",
			session.cwd,
			"--cmd",
			commandPath,
			"--args-json",
			JSON.stringify(args),
		];

		return Bun.spawn(helperArgs, {
			cwd: session.cwd,
			env: {
				...process.env,
				TERM: "xterm-256color",
			},
			stdin: "pipe",
			stdout: "pipe",
			stderr: "pipe",
		});
	}

	private handleProcessData(sessionId: string, data: string): void {
		const sessionProcess = this.sessionProcesses.get(sessionId);
		if (!sessionProcess?.active) {
			return;
		}

		const active = sessionProcess.active;
		active.output += data;
		active.interactionBuffer = `${active.interactionBuffer}${data}`.slice(
			-INTERACTION_BUFFER_LIMIT,
		);
		active.onChunk?.(data);

		const context = extractInteractionContext(active.interactionBuffer);
		if (!context) {
			return;
		}
		const signature = getInteractionSignature(context);
		if (active.lastInteractionSignature === signature) {
			return;
		}

		active.awaitingInput = true;
		active.lastInteractionSignature = signature;
		active.pendingInteraction = context;
		active.onInteractionRequested?.(context);
	}

	private writeToProcessStdin(process: Bun.Subprocess, data: string): void {
		const stdin = process.stdin;
		if (!stdin || typeof stdin === "number") {
			return;
		}
		stdin.write(data);
	}

	private pumpProcessStream(
		sessionId: string,
		stream: number | ReadableStream<Uint8Array> | undefined,
	): void {
		if (!stream || typeof stream === "number") {
			return;
		}

		const decoder = new TextDecoder();
		void (async () => {
			try {
				for await (const chunk of stream) {
					const text = decoder.decode(chunk, { stream: true });
					if (text) {
						this.handleProcessData(sessionId, text);
					}
				}

				const tail = decoder.decode();
				if (tail) {
					this.handleProcessData(sessionId, tail);
				}
			} catch {
				// Stream may close on process kill; ignore.
			}
		})();
	}

	private handleProcessExit(sessionId: string, exitCode: number): void {
		const sessionProcess = this.sessionProcesses.get(sessionId);
		if (!sessionProcess) {
			return;
		}

		const active = sessionProcess.active;
		this.sessionProcesses.delete(sessionId);
		if (!active) {
			return;
		}

		clearTimeout(active.timeoutId);
		if (active.forceTimeoutId) {
			clearTimeout(active.forceTimeoutId);
		}

		if (active.cancelled) {
			return;
		}

		const normalizedExitCode = Number.isFinite(exitCode) ? exitCode : 1;
		const state: RunnerResultState = active.timedOut
			? "timed_out"
			: normalizedExitCode === 0
				? "completed"
				: "failed";

		active.resolve({
			runnerId: sessionProcess.runnerId,
			state,
			output: active.output.trim(),
			exitCode: active.timedOut ? 124 : normalizedExitCode,
			durationMs: Date.now() - active.startedAt,
		});
	}

	getRunnerId(sessionId: string): string {
		const existing = this.runnerBySession.get(sessionId);
		if (existing) {
			return existing;
		}

		const runnerId = buildRunnerId(sessionId);
		this.runnerBySession.set(sessionId, runnerId);
		return runnerId;
	}

	isRunning(sessionId: string): boolean {
		return !!this.sessionProcesses.get(sessionId)?.active;
	}

	isAwaitingInteraction(sessionId: string): boolean {
		const active = this.sessionProcesses.get(sessionId)?.active;
		return !!active?.awaitingInput;
	}

	isAwaitingApproval(sessionId: string): boolean {
		const active = this.sessionProcesses.get(sessionId)?.active;
		if (!active?.awaitingInput || !active.pendingInteraction) {
			return false;
		}
		return (
			active.pendingInteraction.kind === "approval" ||
			active.pendingInteraction.kind === "confirm"
		);
	}

	getPendingInteraction(sessionId: string): InteractionContext | null {
		const active = this.sessionProcesses.get(sessionId)?.active;
		return active?.pendingInteraction ?? null;
	}

	respondToInteraction(sessionId: string, input: string, submit = true): void {
		const sessionProcess = this.sessionProcesses.get(sessionId);
		if (!sessionProcess?.active) {
			throw new Error(`Session ${sessionId} has no active PTY command.`);
		}

		const payload = submit ? `${input}\n` : input;
		if (submit) {
			sessionProcess.active.awaitingInput = false;
			sessionProcess.active.pendingInteraction = null;
			sessionProcess.active.lastInteractionSignature = null;
			sessionProcess.active.interactionBuffer = "";
		}
		this.writeToProcessStdin(sessionProcess.active.process, payload);
	}

	sendKey(
		sessionId: string,
		key: "enter" | "tab" | "up" | "down" | "esc" | "ctrl-c",
	): void {
		const sessionProcess = this.sessionProcesses.get(sessionId);
		if (!sessionProcess?.active) {
			throw new Error(`Session ${sessionId} has no active PTY command.`);
		}

		const keyMap: Record<string, string> = {
			enter: "\n",
			tab: "\t",
			up: "\u001B[A",
			down: "\u001B[B",
			esc: "\u001B",
			"ctrl-c": "\u0003",
		};
		const payload = keyMap[key];
		if (!payload) {
			throw new Error(`Unsupported key: ${key}`);
		}

		if (key === "enter") {
			sessionProcess.active.awaitingInput = false;
			sessionProcess.active.pendingInteraction = null;
			sessionProcess.active.lastInteractionSignature = null;
			sessionProcess.active.interactionBuffer = "";
		}
		this.writeToProcessStdin(sessionProcess.active.process, payload);
	}

	respondToApproval(sessionId: string, allow: boolean): void {
		this.respondToInteraction(sessionId, allow ? "y" : "n", true);
	}

	executePrompt(
		session: SessionRecord,
		prompt: string,
		timeoutMs: number,
		onChunk?: (chunk: string) => void,
		onInteractionRequested?: (context: InteractionContext) => void,
	): Promise<RunnerResult> {
		if (!existsSync(session.cwd)) {
			throw new Error(
				`Session cwd does not exist: ${session.cwd}. Update REPO_ALLOWLIST to valid repo paths.`,
			);
		}

		if (this.sessionProcesses.get(session.id)?.active) {
			throw new Error(`Session ${session.id} already has an active process`);
		}

		const resolvedCommand = this.resolveExecutable(this.config.command);
		const resolvedArgs = this.buildInvocationArgs(resolvedCommand, prompt);
		if (!resolvedCommand.trim()) {
			throw new Error("CODEX_COMMAND is empty.");
		}

		const process = this.startCommandProcess(
			session,
			resolvedCommand,
			resolvedArgs,
		);
		const runnerId = this.getRunnerId(session.id);

		return new Promise<RunnerResult>((resolve, reject) => {
			const active: ActiveCommand = {
				startedAt: Date.now(),
				output: "",
				interactionBuffer: "",
				timeoutId: setTimeout(() => {
					active.timedOut = true;
					const current = this.sessionProcesses.get(session.id);
					if (current?.active !== active) {
						return;
					}

					this.writeToProcessStdin(current.active.process, "\u0003");
					this.writeToProcessStdin(current.active.process, "\n");
					active.forceTimeoutId = setTimeout(() => {
						const latest = this.sessionProcesses.get(session.id);
						if (latest?.active !== active) {
							return;
						}

						try {
							latest.active.process.kill();
						} catch {
							this.sessionProcesses.delete(session.id);
							active.resolve({
								runnerId,
								state: "timed_out",
								output: active.output.trim(),
								exitCode: 124,
								durationMs: Date.now() - active.startedAt,
							});
						}
					}, 1500);
				}, timeoutMs),
				timedOut: false,
				cancelled: false,
				awaitingInput: false,
				lastInteractionSignature: null,
				pendingInteraction: null,
				process,
				onChunk,
				onInteractionRequested,
				resolve,
				reject,
			};

			this.sessionProcesses.set(session.id, {
				runnerId,
				active,
			});

			this.pumpProcessStream(session.id, process.stdout);
			this.pumpProcessStream(session.id, process.stderr);

			void process.exited
				.then((code) => {
					this.handleProcessExit(session.id, code);
				})
				.catch((error) => {
					const current = this.sessionProcesses.get(session.id);
					if (!current?.active) {
						return;
					}

					const pending = current.active;
					clearTimeout(pending.timeoutId);
					if (pending.forceTimeoutId) {
						clearTimeout(pending.forceTimeoutId);
					}
					this.sessionProcesses.delete(session.id);
					if (!pending.cancelled) {
						pending.reject(
							error instanceof Error ? error : new Error(String(error)),
						);
					}
				});
		});
	}

	stopSession(sessionId: string): void {
		const sessionProcess = this.sessionProcesses.get(sessionId);
		if (!sessionProcess) {
			return;
		}

		const active = sessionProcess.active;
		if (active) {
			clearTimeout(active.timeoutId);
			if (active.forceTimeoutId) {
				clearTimeout(active.forceTimeoutId);
			}
			active.cancelled = true;
			sessionProcess.active = undefined;
			active.reject(new Error(`Session ${sessionId} stopped by user.`));
		}

		this.disposeSessionProcess(sessionId);
	}
}
