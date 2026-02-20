import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
	JOB_STATES,
	type JobRecord,
	type JobState,
	SCHEMA_SQL,
	SESSION_STATES,
	type SessionRecord,
	type SessionState,
} from "./schema";

interface SessionInput {
	id: string;
	repo: string;
	repoName: string;
	branch: string;
	cwd: string;
	status: SessionState;
	threadId?: string | null;
	homeChannelId?: string | null;
	parentSessionId?: string | null;
}

interface SessionRow {
	id: string;
	repo: string;
	repo_name: string;
	branch: string;
	cwd: string;
	status: string;
	thread_id: string | null;
	home_channel_id: string | null;
	parent_session_id: string | null;
	runner_id: string | null;
	created_at: string;
	updated_at: string;
}

interface JobRow {
	id: string;
	session_id: string;
	prompt: string;
	status: string;
	result: string | null;
	error: string | null;
	created_at: string;
	updated_at: string;
}

function nowIso(): string {
	return new Date().toISOString();
}

function mapSessionRow(row: SessionRow | null): SessionRecord | null {
	if (!row) {
		return null;
	}

	const status = SESSION_STATES.includes(row.status as SessionState)
		? (row.status as SessionState)
		: "error";
	return {
		id: row.id,
		repo: row.repo,
		repoName: row.repo_name,
		branch: row.branch,
		cwd: row.cwd,
		status,
		threadId: row.thread_id,
		homeChannelId: row.home_channel_id,
		parentSessionId: row.parent_session_id,
		runnerId: row.runner_id,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

function mapJobRow(row: JobRow | null): JobRecord | null {
	if (!row) {
		return null;
	}

	const status = JOB_STATES.includes(row.status as JobState)
		? (row.status as JobState)
		: "failed";
	return {
		id: row.id,
		sessionId: row.session_id,
		prompt: row.prompt,
		status,
		result: row.result,
		error: row.error,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

export class Store {
	private readonly db: Database;

	constructor(databasePath: string) {
		mkdirSync(dirname(databasePath), { recursive: true });
		this.db = new Database(databasePath, { create: true });
		this.db.exec(SCHEMA_SQL);
		this.ensureSessionColumns();
		this.ensureSessionIndexes();
	}

	private ensureSessionColumns(): void {
		const ensureColumn = (sql: string) => {
			try {
				this.db.exec(sql);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				if (!message.includes("duplicate column name")) {
					throw error;
				}
			}
		};

		ensureColumn("ALTER TABLE sessions ADD COLUMN thread_id TEXT;");
		ensureColumn("ALTER TABLE sessions ADD COLUMN home_channel_id TEXT;");
	}

	private ensureSessionIndexes(): void {
		this.db.exec(
			"CREATE INDEX IF NOT EXISTS idx_sessions_thread ON sessions(thread_id);",
		);
	}

	close(): void {
		this.db.close();
	}

	recoverSessionsOnStartup(): number {
		const now = nowIso();
		const result = this.db
			.query(
				"UPDATE sessions SET status = 'idle', runner_id = NULL, updated_at = ? WHERE status IN ('running', 'paused')",
			)
			.run(now);
		return Number(result.changes ?? 0);
	}

	countActiveSessions(): number {
		const row = this.db
			.query("SELECT COUNT(*) AS count FROM sessions WHERE status != 'stopped'")
			.get() as { count: number };
		return row.count;
	}

	createSession(input: SessionInput): SessionRecord {
		const now = nowIso();
		this.db
			.query(
				"INSERT INTO sessions (id, repo, repo_name, branch, cwd, status, thread_id, home_channel_id, parent_session_id, runner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)",
			)
			.run(
				input.id,
				input.repo,
				input.repoName,
				input.branch,
				input.cwd,
				input.status,
				input.threadId ?? null,
				input.homeChannelId ?? null,
				input.parentSessionId ?? null,
				now,
				now,
			);

		return this.getSession(input.id) as SessionRecord;
	}

	getSession(sessionId: string): SessionRecord | null {
		const row = this.db
			.query("SELECT * FROM sessions WHERE id = ?")
			.get(sessionId) as SessionRow | null;
		return mapSessionRow(row);
	}

	getSessionByThread(threadId: string): SessionRecord | null {
		const row = this.db
			.query("SELECT * FROM sessions WHERE thread_id = ? LIMIT 1")
			.get(threadId) as SessionRow | null;
		return mapSessionRow(row);
	}

	listSessions(): SessionRecord[] {
		const rows = this.db
			.query("SELECT * FROM sessions ORDER BY created_at DESC")
			.all() as SessionRow[];
		return rows
			.map((row) => mapSessionRow(row))
			.filter((row): row is SessionRecord => row !== null);
	}

	updateSessionStatus(
		sessionId: string,
		status: SessionState,
	): SessionRecord | null {
		const now = nowIso();
		this.db
			.query("UPDATE sessions SET status = ?, updated_at = ? WHERE id = ?")
			.run(status, now, sessionId);
		return this.getSession(sessionId);
	}

	setRunner(sessionId: string, runnerId: string | null): SessionRecord | null {
		const now = nowIso();
		this.db
			.query("UPDATE sessions SET runner_id = ?, updated_at = ? WHERE id = ?")
			.run(runnerId, now, sessionId);
		return this.getSession(sessionId);
	}

	addMessage(
		sessionId: string,
		role: "user" | "assistant" | "system",
		content: string,
	): void {
		this.db
			.query(
				"INSERT INTO messages (session_id, role, content, created_at) VALUES (?, ?, ?, ?)",
			)
			.run(sessionId, role, content, nowIso());
	}

	createJob(sessionId: string, prompt: string, jobId: string): JobRecord {
		const now = nowIso();
		this.db
			.query(
				"INSERT INTO jobs (id, session_id, prompt, status, result, error, created_at, updated_at) VALUES (?, ?, ?, 'queued', NULL, NULL, ?, ?)",
			)
			.run(jobId, sessionId, prompt, now, now);
		return this.getJob(jobId) as JobRecord;
	}

	updateJob(
		jobId: string,
		updates: {
			status?: JobState;
			result?: string | null;
			error?: string | null;
		},
	): JobRecord | null {
		const job = this.getJob(jobId);
		if (!job) {
			return null;
		}

		const status = updates.status ?? job.status;
		const result = updates.result !== undefined ? updates.result : job.result;
		const error = updates.error !== undefined ? updates.error : job.error;
		this.db
			.query(
				"UPDATE jobs SET status = ?, result = ?, error = ?, updated_at = ? WHERE id = ?",
			)
			.run(status, result, error, nowIso(), jobId);
		return this.getJob(jobId);
	}

	getJob(jobId: string): JobRecord | null {
		const row = this.db
			.query("SELECT * FROM jobs WHERE id = ?")
			.get(jobId) as JobRow | null;
		return mapJobRow(row);
	}

	addHeartbeat(
		sessionId: string,
		state: string,
		runnerId?: string | null,
		details?: string | null,
	): void {
		this.db
			.query(
				"INSERT INTO heartbeats (session_id, runner_id, state, details, at) VALUES (?, ?, ?, ?, ?)",
			)
			.run(sessionId, runnerId ?? null, state, details ?? null, nowIso());
	}
}
