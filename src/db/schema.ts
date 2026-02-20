export const SESSION_STATES = [
	"idle",
	"running",
	"paused",
	"stopped",
	"error",
] as const;
export type SessionState = (typeof SESSION_STATES)[number];

export const JOB_STATES = [
	"queued",
	"running",
	"completed",
	"failed",
	"timed_out",
] as const;
export type JobState = (typeof JOB_STATES)[number];

export interface SessionRecord {
	id: string;
	repo: string;
	repoName: string;
	branch: string;
	cwd: string;
	status: SessionState;
	threadId: string | null;
	homeChannelId: string | null;
	parentSessionId: string | null;
	runnerId: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface JobRecord {
	id: string;
	sessionId: string;
	prompt: string;
	status: JobState;
	result: string | null;
	error: string | null;
	createdAt: string;
	updatedAt: string;
}

export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  repo_name TEXT NOT NULL,
  branch TEXT NOT NULL,
  cwd TEXT NOT NULL,
  status TEXT NOT NULL,
  thread_id TEXT,
  home_channel_id TEXT,
  parent_session_id TEXT,
  runner_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  status TEXT NOT NULL,
  result TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS heartbeats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  runner_id TEXT,
  state TEXT NOT NULL,
  details TEXT,
  at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_session ON jobs(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_heartbeats_session ON heartbeats(session_id, at);
`;
