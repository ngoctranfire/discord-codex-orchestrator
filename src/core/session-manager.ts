import { basename, resolve } from "node:path";
import type { AppConfig } from "../config";
import type { SessionRecord } from "../db/schema";
import type { Store } from "../db/store";
import { redactSecrets } from "../utils/redact";
import type { InteractionContext } from "./approval-context";
import { stripAnsi } from "./approval-context";
import { cleanOutputText } from "./output-cleaner";
import type { SessionQueue } from "./queue";
import type { Runner, RunnerResult } from "./runner";

export interface AskResult {
	session: SessionRecord;
	runnerId: string;
	jobId: string;
	state: "completed" | "failed" | "timed_out";
	output: string;
	exitCode: number;
	durationMs: number;
}

export interface AskCallbacks {
	onStreamChunk?: (chunk: string) => void;
	onInteractionRequested?: (context: InteractionContext) => void;
}

export interface LiveUpdateSnapshot {
	session: SessionRecord;
	running: boolean;
	pendingJobs: number;
	jobId: string | null;
	startedAt: number | null;
	updatedAt: number | null;
	totalChars: number;
	outputTail: string;
	interactionPending: boolean;
	interactionDetails: string | null;
	interactionKind: InteractionContext["kind"] | null;
	interactionPrompt: string | null;
	interactionCommand: string | null;
	interactionOptions: string[] | null;
	interactionSnippet: string | null;
	interactionSecret: boolean;
	lastState: AskResult["state"] | "error" | null;
	lastExitCode: number | null;
	lastDurationMs: number | null;
}

interface LiveUpdateState {
	running: boolean;
	pendingJobs: number;
	jobId: string | null;
	startedAt: number | null;
	updatedAt: number | null;
	totalChars: number;
	outputTail: string;
	interactionPending: boolean;
	interactionDetails: string | null;
	interactionKind: InteractionContext["kind"] | null;
	interactionPrompt: string | null;
	interactionCommand: string | null;
	interactionOptions: string[] | null;
	interactionSnippet: string | null;
	interactionSecret: boolean;
	lastState: AskResult["state"] | "error" | null;
	lastExitCode: number | null;
	lastDurationMs: number | null;
}

const LIVE_OUTPUT_TAIL_LIMIT = 5000;

function buildSessionId(): string {
	return crypto.randomUUID();
}

function buildJobId(): string {
	return crypto.randomUUID();
}

export class SessionManager {
	private readonly activeSessionByChannel = new Map<string, string>();
	private readonly liveUpdatesBySession = new Map<string, LiveUpdateState>();

	constructor(
		private readonly store: Store,
		private readonly queue: SessionQueue,
		private readonly runner: Runner,
		private readonly config: AppConfig,
	) {}

	bootstrap(): number {
		return this.store.recoverSessionsOnStartup();
	}

	private buildExpiredInteractionSuffix(sessionId: string): string {
		const live = this.liveUpdatesBySession.get(sessionId);
		if (!live?.interactionDetails) {
			return "";
		}
		if (!live.interactionDetails.startsWith("Last interaction expired:")) {
			return "";
		}
		return ` ${live.interactionDetails}`;
	}

	private resolveAllowedRepo(repoInput: string): string {
		if (this.config.repoAllowlist.length === 0) {
			throw new Error(
				"REPO_ALLOWLIST is empty. Add at least one allowed repository path.",
			);
		}

		const resolvedInput = resolve(repoInput);
		const exact = this.config.repoAllowlist.find(
			(repo) => repo === resolvedInput,
		);
		if (exact) {
			return exact;
		}

		const byName = this.config.repoAllowlist.find(
			(repo) => basename(repo) === repoInput,
		);
		if (byName) {
			return byName;
		}

		throw new Error(
			`Repo '${repoInput}' is not in REPO_ALLOWLIST. Allowed: ${this.config.repoAllowlist.map((repo) => basename(repo)).join(", ")}`,
		);
	}

	createSession(
		repoInput: string,
		branch: string,
		homeChannelId: string,
		threadId: string,
	): SessionRecord {
		if (this.store.countActiveSessions() >= this.config.maxConcurrentSessions) {
			throw new Error(
				`Max concurrent sessions reached (${this.config.maxConcurrentSessions}).`,
			);
		}

		const repoPath = this.resolveAllowedRepo(repoInput);
		const session = this.store.createSession({
			id: buildSessionId(),
			repo: repoPath,
			repoName: basename(repoPath),
			branch,
			cwd: repoPath,
			status: "idle",
			threadId,
			homeChannelId,
			parentSessionId: null,
		});

		this.store.addHeartbeat(session.id, "created", null, `branch:${branch}`);
		this.activeSessionByChannel.set(homeChannelId, session.id);
		this.activeSessionByChannel.set(threadId, session.id);
		return session;
	}

	listSessions(): SessionRecord[] {
		return this.store.listSessions();
	}

	switchSession(channelId: string, sessionId: string): SessionRecord {
		const session = this.store.getSession(sessionId);
		if (!session) {
			throw new Error(`Session '${sessionId}' not found.`);
		}

		this.activeSessionByChannel.set(channelId, sessionId);
		this.store.addHeartbeat(
			sessionId,
			"switched",
			session.runnerId,
			`channel:${channelId}`,
		);
		return session;
	}

	forkSession(
		sourceSessionId: string,
		homeChannelId: string,
		threadId: string,
	): SessionRecord {
		const source = this.store.getSession(sourceSessionId);
		if (!source) {
			throw new Error(`Session '${sourceSessionId}' not found.`);
		}

		if (this.store.countActiveSessions() >= this.config.maxConcurrentSessions) {
			throw new Error(
				`Max concurrent sessions reached (${this.config.maxConcurrentSessions}).`,
			);
		}

		const fork = this.store.createSession({
			id: buildSessionId(),
			repo: source.repo,
			repoName: source.repoName,
			branch: source.branch,
			cwd: source.cwd,
			status: "idle",
			threadId,
			homeChannelId,
			parentSessionId: source.id,
		});

		this.store.addHeartbeat(fork.id, "forked", null, `from:${source.id}`);
		this.activeSessionByChannel.set(homeChannelId, fork.id);
		this.activeSessionByChannel.set(threadId, fork.id);
		return fork;
	}

	pauseSession(sessionId: string): SessionRecord {
		const session = this.store.getSession(sessionId);
		if (!session) {
			throw new Error(`Session '${sessionId}' not found.`);
		}
		if (session.status === "stopped") {
			throw new Error("Cannot pause a stopped session.");
		}

		const updated = this.store.updateSessionStatus(sessionId, "paused");
		this.store.addHeartbeat(sessionId, "paused", session.runnerId);
		return updated as SessionRecord;
	}

	resumeSession(sessionId: string): SessionRecord {
		const session = this.store.getSession(sessionId);
		if (!session) {
			throw new Error(`Session '${sessionId}' not found.`);
		}
		if (session.status === "stopped") {
			throw new Error("Cannot resume a stopped session.");
		}

		const updated = this.store.updateSessionStatus(sessionId, "idle");
		this.store.addHeartbeat(sessionId, "resumed", session.runnerId);
		return updated as SessionRecord;
	}

	stopSession(sessionId: string): SessionRecord {
		const session = this.store.getSession(sessionId);
		if (!session) {
			throw new Error(`Session '${sessionId}' not found.`);
		}

		this.runner.stopSession(sessionId);
		this.store.setRunner(sessionId, null);
		const updated = this.store.updateSessionStatus(sessionId, "stopped");
		this.store.addHeartbeat(sessionId, "stopped", null);
		return updated as SessionRecord;
	}

	getSession(sessionId: string): SessionRecord {
		const session = this.store.getSession(sessionId);
		if (!session) {
			throw new Error(`Session '${sessionId}' not found.`);
		}
		return session;
	}

	getActiveSessionForChannel(channelId: string): SessionRecord | null {
		const sessionId = this.activeSessionByChannel.get(channelId);
		if (!sessionId) {
			return null;
		}
		return this.store.getSession(sessionId);
	}

	getSessionByThread(threadId: string): SessionRecord | null {
		return this.store.getSessionByThread(threadId);
	}

	getLiveUpdate(sessionId: string): LiveUpdateSnapshot {
		const session = this.getSession(sessionId);
		const state = this.liveUpdatesBySession.get(sessionId);
		return {
			session,
			running: state?.running ?? false,
			pendingJobs: state?.pendingJobs ?? 0,
			jobId: state?.jobId ?? null,
			startedAt: state?.startedAt ?? null,
			updatedAt: state?.updatedAt ?? null,
			totalChars: state?.totalChars ?? 0,
			outputTail: state?.outputTail ?? "",
			interactionPending: state?.interactionPending ?? false,
			interactionDetails: state?.interactionDetails ?? null,
			interactionKind: state?.interactionKind ?? null,
			interactionPrompt: state?.interactionPrompt ?? null,
			interactionCommand: state?.interactionCommand ?? null,
			interactionOptions: state?.interactionOptions ?? null,
			interactionSnippet: state?.interactionSnippet ?? null,
			interactionSecret: state?.interactionSecret ?? false,
			lastState: state?.lastState ?? null,
			lastExitCode: state?.lastExitCode ?? null,
			lastDurationMs: state?.lastDurationMs ?? null,
		};
	}

	respondToApproval(sessionId: string, allow: boolean): SessionRecord {
		const session = this.getSession(sessionId);
		const live = this.liveUpdatesBySession.get(sessionId);
		if (!live?.interactionPending) {
			throw new Error(
				`Session '${sessionId}' has no pending approval request.${this.buildExpiredInteractionSuffix(sessionId)}`,
			);
		}
		if (
			live.interactionKind !== "approval" &&
			live.interactionKind !== "confirm"
		) {
			throw new Error(
				`Session '${sessionId}' is waiting for ${live.interactionKind ?? "interactive"} input. Use /respond instead of /approve.`,
			);
		}
		if (session.status !== "running" || !this.runner.isRunning(sessionId)) {
			throw new Error(
				`Session '${sessionId}' is no longer running. Approval is no longer needed.`,
			);
		}
		if (!this.runner.isAwaitingApproval(sessionId)) {
			throw new Error(
				`Session '${sessionId}' is running but not waiting for approval right now.`,
			);
		}

		this.runner.respondToApproval(sessionId, allow);
		this.store.addHeartbeat(
			sessionId,
			allow ? "approval_allowed" : "approval_rejected",
			session.runnerId,
		);
		const current = this.liveUpdatesBySession.get(sessionId);
		if (current) {
			current.interactionPending = false;
			current.interactionDetails = allow
				? "Approved via /approve."
				: "Rejected via /approve.";
			current.updatedAt = Date.now();
			this.liveUpdatesBySession.set(sessionId, current);
		}
		return this.getSession(sessionId);
	}

	respondToInteraction(
		sessionId: string,
		input: string,
		submit = true,
		secret = false,
	): SessionRecord {
		const session = this.getSession(sessionId);
		const live = this.liveUpdatesBySession.get(sessionId);
		if (!live?.interactionPending) {
			throw new Error(
				`Session '${sessionId}' has no pending interactive prompt.${this.buildExpiredInteractionSuffix(sessionId)}`,
			);
		}
		if (session.status !== "running" || !this.runner.isRunning(sessionId)) {
			throw new Error(
				`Session '${sessionId}' is no longer running. Input is no longer needed.`,
			);
		}
		if (!this.runner.isAwaitingInteraction(sessionId)) {
			throw new Error(
				`Session '${sessionId}' is running but not waiting for input right now.`,
			);
		}

		this.runner.respondToInteraction(sessionId, input, submit);
		this.store.addHeartbeat(
			sessionId,
			"interaction_responded",
			session.runnerId,
			secret ? "secret-input" : `len:${input.length}`,
		);
		const current = this.liveUpdatesBySession.get(sessionId);
		if (current) {
			current.interactionPending = !submit;
			current.interactionDetails = submit
				? "Input sent via /respond."
				: "Input chunk sent via /respond (submit:false).";
			current.updatedAt = Date.now();
			this.liveUpdatesBySession.set(sessionId, current);
		}
		return this.getSession(sessionId);
	}

	sendKey(
		sessionId: string,
		key: "enter" | "tab" | "up" | "down" | "esc" | "ctrl-c",
	): SessionRecord {
		const session = this.getSession(sessionId);
		if (session.status !== "running" || !this.runner.isRunning(sessionId)) {
			throw new Error(
				`Session '${sessionId}' is not running. Start /ask before sending keys.${this.buildExpiredInteractionSuffix(sessionId)}`,
			);
		}

		this.runner.sendKey(sessionId, key);
		this.store.addHeartbeat(
			sessionId,
			"interaction_key",
			session.runnerId,
			key,
		);
		const current = this.liveUpdatesBySession.get(sessionId);
		if (current) {
			current.interactionDetails = `Key sent: ${key}`;
			current.updatedAt = Date.now();
			this.liveUpdatesBySession.set(sessionId, current);
		}
		return this.getSession(sessionId);
	}

	ask(
		sessionId: string,
		prompt: string,
		callbacks?: AskCallbacks | ((chunk: string) => void),
	): Promise<AskResult> {
		const callbackSet: AskCallbacks =
			typeof callbacks === "function"
				? { onStreamChunk: callbacks }
				: (callbacks ?? {});
		const seedSession = this.getSession(sessionId);
		if (seedSession.status === "paused") {
			throw new Error(
				`Session '${sessionId}' is paused. Resume it before asking.`,
			);
		}
		if (seedSession.status === "stopped") {
			throw new Error(
				`Session '${sessionId}' is stopped. Fork or create a new one.`,
			);
		}

		const safePrompt = redactSecrets(prompt);
		this.store.addMessage(sessionId, "user", safePrompt);
		const job = this.store.createJob(sessionId, safePrompt, buildJobId());
		const queuedState = this.liveUpdatesBySession.get(sessionId);
		if (queuedState) {
			queuedState.pendingJobs += 1;
			queuedState.updatedAt = Date.now();
			this.liveUpdatesBySession.set(sessionId, queuedState);
		} else {
			this.liveUpdatesBySession.set(sessionId, {
				running: false,
				pendingJobs: 1,
				jobId: null,
				startedAt: null,
				updatedAt: Date.now(),
				totalChars: 0,
				outputTail: "",
				interactionPending: false,
				interactionDetails: null,
				interactionKind: null,
				interactionPrompt: null,
				interactionCommand: null,
				interactionOptions: null,
				interactionSnippet: null,
				interactionSecret: false,
				lastState: null,
				lastExitCode: null,
				lastDurationMs: null,
			});
		}

		return this.queue.enqueue(sessionId, async () => {
			const runStartedAt = Date.now();
			const currentRunState = this.liveUpdatesBySession.get(sessionId);
			if (currentRunState) {
				currentRunState.pendingJobs = Math.max(
					0,
					currentRunState.pendingJobs - 1,
				);
				currentRunState.running = true;
				currentRunState.jobId = job.id;
				currentRunState.startedAt = runStartedAt;
				currentRunState.updatedAt = runStartedAt;
				currentRunState.totalChars = 0;
				currentRunState.outputTail = "";
				currentRunState.interactionPending = false;
				currentRunState.interactionDetails = null;
				currentRunState.interactionKind = null;
				currentRunState.interactionPrompt = null;
				currentRunState.interactionCommand = null;
				currentRunState.interactionOptions = null;
				currentRunState.interactionSnippet = null;
				currentRunState.interactionSecret = false;
				this.liveUpdatesBySession.set(sessionId, currentRunState);
			}

			this.store.updateJob(job.id, { status: "running", error: null });
			this.store.updateSessionStatus(sessionId, "running");

			const session = this.getSession(sessionId);
			const runnerId = this.runner.getRunnerId(sessionId);
			this.store.setRunner(sessionId, runnerId);
			this.store.addHeartbeat(
				sessionId,
				"job_running",
				runnerId,
				`job:${job.id}`,
			);

			let result: RunnerResult;
			try {
				result = await this.runner.executePrompt(
					session,
					prompt,
					this.config.executionTimeoutMs,
					(chunk) => {
						const safeChunk = redactSecrets(stripAnsi(chunk));
						this.store.addHeartbeat(
							sessionId,
							"stream",
							runnerId,
							safeChunk.slice(0, 200),
						);
						const current = this.liveUpdatesBySession.get(sessionId);
						if (current) {
							current.totalChars += safeChunk.length;
							current.outputTail = `${current.outputTail}${safeChunk}`.slice(
								-LIVE_OUTPUT_TAIL_LIMIT,
							);
							current.updatedAt = Date.now();
							this.liveUpdatesBySession.set(sessionId, current);
						}
						callbackSet.onStreamChunk?.(safeChunk);
					},
					(context) => {
						const safeReason = redactSecrets(
							cleanOutputText(context.reason, { aggressive: true }),
						);
						const safeCommand = context.command
							? redactSecrets(
									cleanOutputText(context.command, { aggressive: true }),
								)
							: null;
						const safeSnippet = redactSecrets(
							cleanOutputText(context.snippet, { aggressive: true }),
						);
						const safeOptions = context.options?.map((value) =>
							redactSecrets(cleanOutputText(value, { aggressive: true })),
						);
						const interactionDetails =
							context.kind === "approval" || context.kind === "confirm"
								? "Codex requested approval/confirmation. Use /approve allow:true|false or /respond."
								: context.kind === "password"
									? 'Codex requested sensitive input. Use /respond text:"..." secret:true.'
									: context.kind === "choice"
										? 'Codex requested a selection. Use /respond text:"<choice>".'
										: 'Codex requested input. Use /respond text:"...".';
						this.store.addHeartbeat(
							sessionId,
							"interaction_requested",
							runnerId,
							JSON.stringify({
								kind: context.kind,
								reason: safeReason,
								command: safeCommand,
								options: safeOptions,
								trigger: redactSecrets(context.trigger),
							}).slice(0, 500),
						);
						const current = this.liveUpdatesBySession.get(sessionId);
						if (current) {
							current.interactionPending = true;
							current.interactionDetails = interactionDetails;
							current.interactionKind = context.kind;
							current.interactionPrompt = safeReason;
							current.interactionCommand = safeCommand;
							current.interactionOptions = safeOptions ?? null;
							current.interactionSnippet = safeSnippet;
							current.interactionSecret = context.secret;
							current.updatedAt = Date.now();
							this.liveUpdatesBySession.set(sessionId, current);
						}
						callbackSet.onInteractionRequested?.({
							kind: context.kind,
							prompt: safeReason,
							reason: safeReason,
							command: safeCommand,
							options: safeOptions ?? null,
							snippet: safeSnippet,
							trigger: redactSecrets(context.trigger),
							secret: context.secret,
						});
					},
				);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				const safeMessage = redactSecrets(message);
				this.store.updateJob(job.id, {
					status: "failed",
					result: null,
					error: safeMessage,
				});
				this.store.updateSessionStatus(sessionId, "error");
				this.store.addHeartbeat(
					sessionId,
					"job_failed",
					runnerId,
					safeMessage.slice(0, 500),
				);
				this.store.addMessage(sessionId, "assistant", safeMessage);
				const current = this.liveUpdatesBySession.get(sessionId);
				if (current) {
					const pendingKind = current.interactionKind ?? "input";
					const pendingPrompt = current.interactionPrompt;
					current.running = false;
					current.updatedAt = Date.now();
					current.lastState = "error";
					current.lastExitCode = null;
					current.lastDurationMs =
						Date.now() - (current.startedAt ?? Date.now());
					current.outputTail = `${current.outputTail}\n${safeMessage}`.slice(
						-LIVE_OUTPUT_TAIL_LIMIT,
					);
					if (current.interactionPending) {
						current.interactionPending = false;
						current.interactionDetails = pendingPrompt
							? `Last interaction expired: ${pendingKind} prompt '${pendingPrompt}' was not answered before job ended.`
							: `Last interaction expired: ${pendingKind} prompt was not answered before job ended.`;
					}
					this.liveUpdatesBySession.set(sessionId, current);
				}
				throw error;
			}

			const safeOutput = redactSecrets(
				cleanOutputText(result.output, { aggressive: true }),
			);

			if (result.state === "completed") {
				this.store.updateJob(job.id, {
					status: "completed",
					result: safeOutput,
					error: null,
				});
				this.store.updateSessionStatus(sessionId, "idle");
			} else if (result.state === "timed_out") {
				this.store.updateJob(job.id, {
					status: "timed_out",
					result: safeOutput,
					error: `Timed out after ${this.config.executionTimeoutMs}ms`,
				});
				this.store.updateSessionStatus(sessionId, "idle");
			} else {
				this.store.updateJob(job.id, {
					status: "failed",
					result: safeOutput,
					error: `Exit code ${result.exitCode}`,
				});
				this.store.updateSessionStatus(sessionId, "error");
			}

			const savedOutput =
				safeOutput || `(no output; exit code ${result.exitCode})`;
			this.store.addMessage(sessionId, "assistant", savedOutput);
			this.store.addHeartbeat(
				sessionId,
				`job_${result.state}`,
				runnerId,
				`job:${job.id}`,
			);
			const current = this.liveUpdatesBySession.get(sessionId);
			if (current) {
				const pendingKind = current.interactionKind ?? "input";
				const pendingPrompt = current.interactionPrompt;
				const hadPendingInteraction = current.interactionPending;
				current.running = false;
				current.updatedAt = Date.now();
				current.lastState = result.state;
				current.lastExitCode = result.exitCode;
				current.lastDurationMs = result.durationMs;
				current.interactionPending = false;
				current.interactionDetails = hadPendingInteraction
					? pendingPrompt
						? `Last interaction expired: ${pendingKind} prompt '${pendingPrompt}' was not answered before job ended.`
						: `Last interaction expired: ${pendingKind} prompt was not answered before job ended.`
					: null;
				current.outputTail = savedOutput.slice(-LIVE_OUTPUT_TAIL_LIMIT);
				this.liveUpdatesBySession.set(sessionId, current);
			}

			return {
				session: this.getSession(sessionId),
				runnerId,
				jobId: job.id,
				state: result.state,
				output: savedOutput,
				exitCode: result.exitCode,
				durationMs: result.durationMs,
			};
		});
	}
}
