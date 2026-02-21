import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppConfig } from "../config";
import { Store } from "../db/store";
import { SessionQueue } from "./queue";
import type { Runner } from "./runner";
import { SessionManager } from "./session-manager";

function buildConfig(repoPath: string, dbPath: string): AppConfig {
	return {
		discordToken: "token",
		discordAppId: "app",
		databasePath: dbPath,
		repoAllowlist: [repoPath],
		maxConcurrentSessions: 4,
		executionTimeoutMs: 30_000,
		pastebinPrivacy: "1",
		pastebinExpire: "1W",
		pastebinFormat: "text",
		pastebinNamePrefix: "dco",
		pastebinTriggerChars: 6000,
		codexCommand: "codex",
		codexArgs: [],
		codexApprovalPolicy: "on-request",
	};
}

describe("SessionManager respondToInteraction", () => {
	const tempRoots: string[] = [];

	afterEach(() => {
		for (const root of tempRoots.splice(0)) {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("submit:false keeps interaction pending so more input can be sent", () => {
		const root = mkdtempSync(join(tmpdir(), "dco-sm-"));
		tempRoots.push(root);
		const repoPath = join(root, "repo");
		mkdirSync(repoPath);
		const dbPath = join(root, "orchestrator.db");
		const store = new Store(dbPath);
		const queue = new SessionQueue();

		const calls: Array<{ input: string; submit: boolean }> = [];
		const fakeRunner = {
			isRunning: () => true,
			isAwaitingInteraction: () => true,
			respondToInteraction: (
				_sessionId: string,
				input: string,
				submit: boolean,
			) => {
				calls.push({ input, submit });
			},
		};

		const manager = new SessionManager(
			store,
			queue,
			fakeRunner as unknown as Runner,
			buildConfig(repoPath, dbPath),
		);
		const session = manager.createSession(repoPath, "main", "home", "thread");
		store.updateSessionStatus(session.id, "running");
		store.setRunner(session.id, "runner-1");

		(
			manager as unknown as {
				liveUpdatesBySession: Map<string, Record<string, unknown>>;
			}
		).liveUpdatesBySession.set(session.id, {
			running: true,
			pendingJobs: 0,
			jobId: "job-1",
			startedAt: Date.now(),
			updatedAt: Date.now(),
			totalChars: 0,
			outputTail: "",
			interactionPending: true,
			interactionDetails: "waiting",
			interactionKind: "text",
			interactionPrompt: "Enter value:",
			interactionCommand: null,
			interactionOptions: null,
			interactionSnippet: "Enter value:",
			interactionSecret: false,
			lastState: null,
			lastExitCode: null,
			lastDurationMs: null,
		});

		manager.respondToInteraction(session.id, "part-1", false, false);
		manager.respondToInteraction(session.id, "part-2", true, false);

		expect(calls).toEqual([
			{ input: "part-1", submit: false },
			{ input: "part-2", submit: true },
		]);

		const live = manager.getLiveUpdate(session.id);
		expect(live.interactionPending).toBeFalse();
		expect(live.interactionDetails).toBe("Input sent via /respond.");

		store.close();
	});

	test("returns expired interaction hint when prompt already ended", () => {
		const root = mkdtempSync(join(tmpdir(), "dco-sm-"));
		tempRoots.push(root);
		const repoPath = join(root, "repo");
		mkdirSync(repoPath);
		const dbPath = join(root, "orchestrator.db");
		const store = new Store(dbPath);
		const queue = new SessionQueue();

		const fakeRunner = {
			isRunning: () => false,
			isAwaitingInteraction: () => false,
			respondToInteraction: () => undefined,
		};

		const manager = new SessionManager(
			store,
			queue,
			fakeRunner as unknown as Runner,
			buildConfig(repoPath, dbPath),
		);
		const session = manager.createSession(repoPath, "main", "home", "thread");
		store.updateSessionStatus(session.id, "idle");

		(
			manager as unknown as {
				liveUpdatesBySession: Map<string, Record<string, unknown>>;
			}
		).liveUpdatesBySession.set(session.id, {
			running: false,
			pendingJobs: 0,
			jobId: "job-1",
			startedAt: Date.now() - 1000,
			updatedAt: Date.now(),
			totalChars: 0,
			outputTail: "",
			interactionPending: false,
			interactionDetails:
				"Last interaction expired: confirm prompt was not answered before job ended.",
			interactionKind: "confirm",
			interactionPrompt: "Continue? (y/n)",
			interactionCommand: null,
			interactionOptions: null,
			interactionSnippet: "Continue? (y/n)",
			interactionSecret: false,
			lastState: "completed",
			lastExitCode: 0,
			lastDurationMs: 1234,
		});

		expect(() =>
			manager.respondToInteraction(session.id, "y", true, false),
		).toThrow(/Last interaction expired:/);

		store.close();
	});
});
