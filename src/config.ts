import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";
import { z } from "zod";

const DEFAULT_DB_PATH = "./data/orchestrator.db";
const approvalPolicySchema = z
	.string()
	.default("on-request")
	.transform((value) => value.trim().toLowerCase().replaceAll("_", "-"))
	.pipe(z.enum(["on-request", "never"]));

function loadEnvFile(): void {
	const envPath = resolve(process.cwd(), ".env");
	if (!existsSync(envPath)) {
		return;
	}

	const content = readFileSync(envPath, "utf-8");
	for (const line of content.split("\n")) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) {
			continue;
		}

		const eqIndex = trimmed.indexOf("=");
		if (eqIndex === -1) {
			continue;
		}

		const key = trimmed.slice(0, eqIndex).trim();
		const value = trimmed.slice(eqIndex + 1).trim();
		if (!process.env[key]) {
			process.env[key] = value;
		}
	}
}

const envSchema = z.object({
	DISCORD_TOKEN: z.string().min(1),
	DISCORD_APP_ID: z.string().min(1),
	DISCORD_GUILD_ID: z.string().min(1).optional(),
	DATABASE_PATH: z.string().default(DEFAULT_DB_PATH),
	REPO_ALLOWLIST: z.string().default(""),
	REPO_ALLOWLIST_FILE: z.string().default(""),
	MAX_CONCURRENT_SESSIONS: z.coerce.number().int().positive().default(4),
	EXECUTION_TIMEOUT_MS: z.coerce.number().int().positive().default(300_000),
	PASTEBIN_DEV_KEY: z.string().default(""),
	PASTEBIN_USER_KEY: z.string().default(""),
	PASTEBIN_PRIVACY: z.enum(["0", "1", "2"]).default("1"),
	PASTEBIN_EXPIRE: z.string().default("1W"),
	PASTEBIN_FORMAT: z.string().default("text"),
	PASTEBIN_NAME_PREFIX: z.string().default("dco"),
	PASTEBIN_TRIGGER_CHARS: z.coerce.number().int().positive().default(6000),
	CODEX_COMMAND: z.string().min(1).default("codex"),
	CODEX_ARGS: z.string().default(""),
	CODEX_APPROVAL_POLICY: approvalPolicySchema,
});

export interface AppConfig {
	discordToken: string;
	discordAppId: string;
	discordGuildId?: string;
	databasePath: string;
	repoAllowlist: string[];
	maxConcurrentSessions: number;
	executionTimeoutMs: number;
	pastebinDevKey?: string;
	pastebinUserKey?: string;
	pastebinPrivacy: "0" | "1" | "2";
	pastebinExpire: string;
	pastebinFormat: string;
	pastebinNamePrefix: string;
	pastebinTriggerChars: number;
	codexCommand: string;
	codexArgs: string[];
	codexApprovalPolicy: "on-request" | "never";
}

function splitArgs(input: string): string[] {
	return input
		.split(" ")
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
}

function stripWrappingQuotes(value: string): string {
	if (
		(value.startsWith('"') && value.endsWith('"')) ||
		(value.startsWith("'") && value.endsWith("'"))
	) {
		return value.slice(1, -1);
	}
	return value;
}

function normalizeRepoPath(rawValue: string, baseDir = process.cwd()): string {
	let value = stripWrappingQuotes(rawValue.trim());
	value = value.replaceAll("\\ ", " ");
	value = value.replaceAll("\\,", ",");
	value = value.replaceAll("$HOME", homedir());

	if (value === "~") {
		value = homedir();
	} else if (value.startsWith("~/")) {
		value = resolve(homedir(), value.slice(2));
	}

	return isAbsolute(value) ? resolve(value) : resolve(baseDir, value);
}

function parseTextRepoList(content: string): string[] {
	return content
		.split(/[\n,]/g)
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0 && !entry.startsWith("#"));
}

function parseJsonRepoList(content: string, sourceLabel: string): string[] {
	const parsed = JSON.parse(content) as unknown;
	if (Array.isArray(parsed)) {
		return parsed
			.filter((entry): entry is string => typeof entry === "string")
			.map((entry) => entry.trim())
			.filter((entry) => entry.length > 0);
	}

	if (
		typeof parsed === "object" &&
		parsed !== null &&
		"repos" in parsed &&
		Array.isArray((parsed as { repos: unknown }).repos)
	) {
		return (parsed as { repos: unknown[] }).repos
			.filter((entry): entry is string => typeof entry === "string")
			.map((entry) => entry.trim())
			.filter((entry) => entry.length > 0);
	}

	throw new Error(
		`Invalid JSON repo allowlist in ${sourceLabel}. Expected string[] or { "repos": string[] }.`,
	);
}

function parseRepoAllowlistFile(filePath: string): string[] {
	const resolvedFilePath = normalizeRepoPath(filePath);
	if (!existsSync(resolvedFilePath)) {
		throw new Error(`REPO_ALLOWLIST_FILE not found: ${resolvedFilePath}`);
	}

	const raw = readFileSync(resolvedFilePath, "utf-8");
	const trimmed = raw.trim();
	if (!trimmed) {
		return [];
	}

	let entries: string[];
	const looksLikeJson = trimmed.startsWith("[") || trimmed.startsWith("{");
	const isJsonFile = resolvedFilePath.toLowerCase().endsWith(".json");

	if (isJsonFile || looksLikeJson) {
		try {
			entries = parseJsonRepoList(trimmed, resolvedFilePath);
		} catch (error) {
			if (isJsonFile) {
				throw error;
			}
			entries = parseTextRepoList(raw);
		}
	} else {
		entries = parseTextRepoList(raw);
	}

	const baseDir = dirname(resolvedFilePath);
	return entries.map((entry) => normalizeRepoPath(entry, baseDir));
}

function ensureAllowlistReposExist(repoAllowlist: string[]): void {
	const missing = repoAllowlist.filter((repo) => !existsSync(repo));
	if (missing.length === 0) {
		return;
	}

	const sample = missing.slice(0, 5).join(", ");
	const suffix = missing.length > 5 ? ` (and ${missing.length - 5} more)` : "";
	throw new Error(
		`Some REPO_ALLOWLIST entries do not exist: ${sample}${suffix}`,
	);
}

export function loadConfig(): AppConfig {
	loadEnvFile();
	const parsed = envSchema.safeParse(process.env);
	if (!parsed.success) {
		console.error("Invalid environment:", parsed.error.format());
		process.exit(1);
	}

	const env = parsed.data;
	const repoFromEnv = env.REPO_ALLOWLIST.split(",")
		.map((repo) => repo.trim())
		.filter((repo) => repo.length > 0)
		.map((repo) => normalizeRepoPath(repo));
	const repoFromFile = env.REPO_ALLOWLIST_FILE
		? parseRepoAllowlistFile(env.REPO_ALLOWLIST_FILE)
		: [];
	const repoAllowlist = [...new Set([...repoFromEnv, ...repoFromFile])];
	ensureAllowlistReposExist(repoAllowlist);

	return {
		discordToken: env.DISCORD_TOKEN,
		discordAppId: env.DISCORD_APP_ID,
		discordGuildId: env.DISCORD_GUILD_ID,
		databasePath: resolve(env.DATABASE_PATH),
		repoAllowlist,
		maxConcurrentSessions: env.MAX_CONCURRENT_SESSIONS,
		executionTimeoutMs: env.EXECUTION_TIMEOUT_MS,
		pastebinDevKey: env.PASTEBIN_DEV_KEY.trim() || undefined,
		pastebinUserKey: env.PASTEBIN_USER_KEY.trim() || undefined,
		pastebinPrivacy: env.PASTEBIN_PRIVACY,
		pastebinExpire: env.PASTEBIN_EXPIRE.trim() || "1W",
		pastebinFormat: env.PASTEBIN_FORMAT.trim() || "text",
		pastebinNamePrefix: env.PASTEBIN_NAME_PREFIX.trim() || "dco",
		pastebinTriggerChars: env.PASTEBIN_TRIGGER_CHARS,
		codexCommand: env.CODEX_COMMAND,
		codexArgs: splitArgs(env.CODEX_ARGS),
		codexApprovalPolicy: env.CODEX_APPROVAL_POLICY,
	};
}
