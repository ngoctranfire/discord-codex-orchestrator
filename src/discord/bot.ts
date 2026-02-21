import { basename, dirname } from "node:path";
import type {
	AutocompleteInteraction,
	ChatInputCommandInteraction,
	TextChannel,
} from "discord.js";
import {
	bold,
	ChannelType,
	Client,
	Events,
	GatewayIntentBits,
	REST,
	Routes,
	SlashCommandBuilder,
	ThreadAutoArchiveDuration,
} from "discord.js";
import type { AppConfig } from "../config";
import type { InteractionContext } from "../core/approval-context";
import { cleanOutputText } from "../core/output-cleaner";
import { formatFooter, splitForDiscord, withFooter } from "../core/reporter";
import type { SessionManager } from "../core/session-manager";
import type { SessionRecord } from "../db/schema";
import { redactSecrets } from "../utils/redact";

const LONG_TASK_DURATION_MS = 60_000;
const LONG_TASK_OUTPUT_CHARS = 4000;
const DISCORD_SAFE_MESSAGE_CHARS = 1800;
const UPDATE_SNIPPET_CHARS = 1200;
const INTERACTION_MESSAGE_SNIPPET_CHARS = 700;

function sanitizeCodeBlockContent(input: string, maxChars: number): string {
	return input.replaceAll("```", "'''").slice(0, maxChars);
}

function buildCommands() {
	return [
		new SlashCommandBuilder()
			.setName("new")
			.setDescription("Create a new orchestrator session")
			.addStringOption((option) =>
				option
					.setName("repo")
					.setDescription("Allowed repo name or path")
					.setAutocomplete(true)
					.setRequired(true),
			)
			.addStringOption((option) =>
				option
					.setName("branch")
					.setDescription("Git branch name")
					.setRequired(false),
			),
		new SlashCommandBuilder().setName("list").setDescription("List sessions"),
		new SlashCommandBuilder()
			.setName("active-threads")
			.setDescription(
				"List active session threads with repo, branch, and runtime status",
			),
		new SlashCommandBuilder()
			.setName("switch")
			.setDescription("Switch active session for this channel")
			.addStringOption((option) =>
				option
					.setName("sessionid")
					.setDescription("Session ID")
					.setRequired(true),
			),
		new SlashCommandBuilder()
			.setName("fork")
			.setDescription("Fork a session in a new thread")
			.addStringOption((option) =>
				option
					.setName("sessionid")
					.setDescription(
						"Session ID (optional when run inside session thread)",
					)
					.setRequired(false),
			),
		new SlashCommandBuilder()
			.setName("pause")
			.setDescription("Pause a session")
			.addStringOption((option) =>
				option
					.setName("sessionid")
					.setDescription(
						"Session ID (optional when run inside session thread)",
					)
					.setRequired(false),
			),
		new SlashCommandBuilder()
			.setName("resume")
			.setDescription("Resume a paused session")
			.addStringOption((option) =>
				option
					.setName("sessionid")
					.setDescription(
						"Session ID (optional when run inside session thread)",
					)
					.setRequired(false),
			),
		new SlashCommandBuilder()
			.setName("stop")
			.setDescription("Stop a session")
			.addStringOption((option) =>
				option
					.setName("sessionid")
					.setDescription(
						"Session ID (optional when run inside session thread)",
					)
					.setRequired(false),
			),
		new SlashCommandBuilder()
			.setName("status")
			.setDescription("Show session status")
			.addStringOption((option) =>
				option
					.setName("sessionid")
					.setDescription(
						"Session ID (optional when run inside session thread)",
					)
					.setRequired(false),
			),
		new SlashCommandBuilder()
			.setName("ask")
			.setDescription("Send prompt to a session")
			.addStringOption((option) =>
				option
					.setName("prompt")
					.setDescription("Prompt text")
					.setRequired(true),
			),
		new SlashCommandBuilder()
			.setName("steer")
			.setDescription("Course-correct an in-flight or next session step")
			.addStringOption((option) =>
				option
					.setName("prompt")
					.setDescription("Steering instruction")
					.setRequired(true),
			),
		new SlashCommandBuilder()
			.setName("approve")
			.setDescription("Respond to a pending approval request in this thread")
			.addBooleanOption((option) =>
				option
					.setName("allow")
					.setDescription("true=approve, false=reject")
					.setRequired(false),
			),
		new SlashCommandBuilder()
			.setName("respond")
			.setDescription("Respond to a pending interactive prompt in this thread")
			.addStringOption((option) =>
				option
					.setName("text")
					.setDescription("Input text to send")
					.setRequired(true),
			)
			.addBooleanOption((option) =>
				option
					.setName("submit")
					.setDescription("Append Enter/newline after input (default true)")
					.setRequired(false),
			)
			.addBooleanOption((option) =>
				option
					.setName("secret")
					.setDescription("Treat this as sensitive input (not echoed in logs)")
					.setRequired(false),
			),
		new SlashCommandBuilder()
			.setName("send-key")
			.setDescription("Send a control/navigation key to the running session")
			.addStringOption((option) =>
				option
					.setName("key")
					.setDescription("Key to send")
					.setRequired(true)
					.addChoices(
						{ name: "enter", value: "enter" },
						{ name: "tab", value: "tab" },
						{ name: "up", value: "up" },
						{ name: "down", value: "down" },
						{ name: "esc", value: "esc" },
						{ name: "ctrl-c", value: "ctrl-c" },
					),
			),
		new SlashCommandBuilder()
			.setName("updates")
			.setDescription("Show current progress snapshot for this session thread"),
	];
}

function buildRepoChoices(
	allowlist: string[],
	focusedValue: string,
): Array<{ name: string; value: string }> {
	const needle = focusedValue.trim().toLowerCase();
	const matches = allowlist.filter((repo) => {
		if (!needle) {
			return true;
		}
		const repoName = basename(repo).toLowerCase();
		return repoName.includes(needle) || repo.toLowerCase().includes(needle);
	});

	return matches.slice(0, 25).map((repo) => {
		const repoName = basename(repo);
		const parent = basename(dirname(repo));
		const displayName = parent ? `${repoName} (${parent})` : repoName;
		const safeName = displayName.slice(0, 100);
		const safeValue = repo.length <= 100 ? repo : repoName.slice(0, 100);
		return { name: safeName, value: safeValue };
	});
}

function buildThreadName(
	repo: string,
	branch: string,
	suffix?: string,
): string {
	const repoName = basename(repo).replace(/[^a-zA-Z0-9._-]/g, "-");
	const safeBranch = branch.replace(/[^a-zA-Z0-9._-]/g, "-");
	const seed = Date.now().toString().slice(-4);
	const tail = suffix ? `-${suffix}` : "";
	return `codex-${repoName}-${safeBranch}${tail}-${seed}`.slice(0, 100);
}

function extractSummary(output: string): string {
	const cleaned = output.trim();
	if (!cleaned) {
		return "No output was returned.";
	}

	const lines = cleaned.split("\n");
	const summaryStart = lines.findIndex((line) =>
		/^\s{0,3}(#{1,6}\s*)?summary\b/i.test(line.trim()),
	);
	if (summaryStart >= 0) {
		const summaryLines: string[] = [];
		for (const line of lines.slice(summaryStart)) {
			if (
				summaryLines.length > 0 &&
				/^\s{0,3}#{1,6}\s+\S+/.test(line) &&
				!/^\s{0,3}(#{1,6}\s*)?summary\b/i.test(line.trim())
			) {
				break;
			}
			summaryLines.push(line);
			if (summaryLines.join("\n").length > 1200) {
				break;
			}
		}
		return summaryLines.join("\n").trim().slice(0, 1200);
	}

	const fallback = lines
		.filter((line) => line.trim().length > 0)
		.slice(0, 12)
		.join("\n");
	return fallback.slice(0, 1200);
}

async function replyInChunks(
	interaction: ChatInputCommandInteraction,
	message: string,
): Promise<void> {
	const chunks = splitForDiscord(message, DISCORD_SAFE_MESSAGE_CHARS);
	if (chunks.length === 0) {
		await interaction.editReply("(empty response)");
		return;
	}

	await interaction.editReply(chunks[0]);
	for (const chunk of chunks.slice(1)) {
		await interaction.followUp(chunk);
	}
}

async function sendChannelMessageInChunks(
	interaction: ChatInputCommandInteraction,
	message: string,
): Promise<void> {
	const channel = interaction.channel;
	if (!channel || !("send" in channel) || typeof channel.send !== "function") {
		await replyInChunks(interaction, message);
		return;
	}

	const chunks = splitForDiscord(message, DISCORD_SAFE_MESSAGE_CHARS);
	if (chunks.length === 0) {
		return;
	}

	for (const chunk of chunks) {
		await channel.send(chunk);
	}
}

function extractPasteUrl(payload: unknown, apiUrl: string): string | null {
	if (!payload || typeof payload !== "object") {
		return null;
	}

	const data = payload as Record<string, unknown>;
	const candidates = [
		data.url,
		data.link,
		data.html_url,
		data.raw_url,
		data.paste,
	];
	for (const value of candidates) {
		if (typeof value === "string" && /^https?:\/\//i.test(value.trim())) {
			return value.trim();
		}
	}

	if (typeof data.id === "string" && data.id.trim().length > 0) {
		return `${apiUrl.replace(/\/+$/, "")}/${data.id.trim()}`;
	}

	return null;
}

async function uploadPaste(
	apiUrl: string,
	content: string,
): Promise<string | null> {
	try {
		const response = await fetch(apiUrl, {
			method: "POST",
			headers: {
				"content-type": "text/plain; charset=utf-8",
			},
			body: content,
		});
		if (!response.ok) {
			return null;
		}

		const contentType = response.headers.get("content-type") ?? "";
		if (contentType.includes("application/json")) {
			const payload = (await response.json()) as unknown;
			return extractPasteUrl(payload, apiUrl);
		}

		const text = (await response.text()).trim();
		return /^https?:\/\//i.test(text) ? text : null;
	} catch {
		return null;
	}
}

export class DiscordBot {
	private readonly client: Client;

	constructor(
		private readonly config: AppConfig,
		private readonly sessions: SessionManager,
	) {
		this.client = new Client({
			intents: [GatewayIntentBits.Guilds],
		});
	}

	async start(): Promise<void> {
		this.client.once(Events.ClientReady, async () => {
			console.log(`Discord bot connected as ${this.client.user?.tag}`);
			await this.registerSlashCommands();
		});

		this.client.on(Events.InteractionCreate, async (interaction) => {
			if (interaction.isAutocomplete()) {
				try {
					await this.handleAutocomplete(interaction);
				} catch (error) {
					console.error("Autocomplete error:", error);
				}
				return;
			}

			if (!interaction.isChatInputCommand()) {
				return;
			}

			try {
				await this.handleCommand(interaction);
			} catch (error) {
				const message =
					error instanceof Error ? error.message : "Unknown error";
				const safeMessage = redactSecrets(message);
				if (interaction.deferred || interaction.replied) {
					await interaction.editReply(`Error: ${safeMessage}`);
				} else {
					await interaction.reply({
						content: `Error: ${safeMessage}`,
						ephemeral: true,
					});
				}
			}
		});

		await this.client.login(this.config.discordToken);
	}

	stop(): void {
		this.client.destroy();
	}

	private async handleAutocomplete(
		interaction: AutocompleteInteraction,
	): Promise<void> {
		if (interaction.commandName !== "new") {
			await interaction.respond([]);
			return;
		}

		const focused = interaction.options.getFocused(true);
		if (focused.name !== "repo") {
			await interaction.respond([]);
			return;
		}

		const choices = buildRepoChoices(
			this.config.repoAllowlist,
			String(focused.value ?? ""),
		);
		await interaction.respond(choices);
	}

	private async registerSlashCommands(): Promise<void> {
		const rest = new REST({ version: "10" }).setToken(this.config.discordToken);
		const payload = buildCommands().map((command) => command.toJSON());

		if (this.config.discordGuildId) {
			await rest.put(
				Routes.applicationGuildCommands(
					this.config.discordAppId,
					this.config.discordGuildId,
				),
				{
					body: payload,
				},
			);
			console.log(
				`Registered guild slash commands for guild ${this.config.discordGuildId}`,
			);
			return;
		}

		await rest.put(Routes.applicationCommands(this.config.discordAppId), {
			body: payload,
		});
		console.log("Registered global slash commands");
	}

	private resolveThreadParentChannel(
		interaction: ChatInputCommandInteraction,
	): TextChannel {
		const channel = interaction.channel;
		if (!channel) {
			throw new Error("No channel context available.");
		}

		if (channel.isThread()) {
			const parent = channel.parent;
			if (parent?.type === ChannelType.GuildText) {
				return parent;
			}
			throw new Error(
				"Session threads can only be created from a guild text channel.",
			);
		}

		if (channel.type === ChannelType.GuildText) {
			return channel;
		}

		throw new Error(
			"Run this command in a guild text channel or a thread under one.",
		);
	}

	private async createSessionThread(
		interaction: ChatInputCommandInteraction,
		repo: string,
		branch: string,
		suffix?: string,
	) {
		const parent = this.resolveThreadParentChannel(interaction);
		const thread = await parent.threads.create({
			name: buildThreadName(repo, branch, suffix),
			autoArchiveDuration: ThreadAutoArchiveDuration.OneDay,
			reason: "Codex orchestrator session",
		});

		return {
			thread,
			homeChannelId: parent.id,
		};
	}

	private resolveSessionId(
		interaction: ChatInputCommandInteraction,
		explicitSessionId: string | null,
	): string {
		if (explicitSessionId) {
			return explicitSessionId;
		}

		const channel = interaction.channel;
		if (channel?.isThread()) {
			const session = this.sessions.getSessionByThread(interaction.channelId);
			if (session) {
				return session.id;
			}
		}

		const active = this.sessions.getActiveSessionForChannel(
			interaction.channelId,
		);
		if (active) {
			return active.id;
		}

		throw new Error(
			"Session ID is required here. Run this command in a session thread or pass sessionid explicitly.",
		);
	}

	private requireThreadSession(
		interaction: ChatInputCommandInteraction,
		commandName: string,
	): SessionRecord {
		const channel = interaction.channel;
		if (!channel?.isThread()) {
			throw new Error(
				`/${commandName} can only be used inside a session thread.`,
			);
		}

		const session = this.sessions.getSessionByThread(interaction.channelId);
		if (!session) {
			throw new Error(
				`No orchestrator session is linked to this thread. Use /new first.`,
			);
		}
		return session;
	}

	private async runSessionPrompt(
		interaction: ChatInputCommandInteraction,
		sessionId: string,
		prompt: string,
		mode: "ask" | "steer",
	): Promise<void> {
		await interaction
			.editReply(
				withFooter(
					mode === "steer"
						? "Applying steer request... use /updates if you want progress snapshots."
						: "Running Codex... use /updates if you want progress snapshots.",
					this.sessions.getSession(sessionId),
				),
			)
			.catch(() => undefined);

		const effectivePrompt =
			mode === "steer"
				? `STEERING UPDATE\n\n${prompt}\n\nAdjust your current approach accordingly and continue from current context.`
				: prompt;
		let interactionAnnounced = false;

		const result = await this.sessions.ask(sessionId, effectivePrompt, {
			onInteractionRequested: async (context: InteractionContext) => {
				if (interactionAnnounced) {
					return;
				}
				interactionAnnounced = true;
				const session = this.sessions.getSession(sessionId);
				const action = context.command?.trim() || "not explicitly provided";
				const reason = context.reason.trim() || "Interactive prompt detected.";
				const options = context.options?.length
					? context.options.join(" | ")
					: null;
				const snippet = sanitizeCodeBlockContent(
					context.snippet || context.trigger,
					INTERACTION_MESSAGE_SNIPPET_CHARS,
				);
				const lines = [
					"Input requested by Codex.",
					`Type: ${context.kind}`,
					`Prompt: ${reason}`,
					`Action: ${action}`,
				];
				if (options) {
					lines.push(`Options: ${options}`);
				}
				if (snippet.trim()) {
					lines.push("", "Recent context:", "```", snippet, "```");
				}
				if (context.kind === "approval" || context.kind === "confirm") {
					lines.push("", "Use /approve allow:true or /approve allow:false.");
				}
				lines.push(
					"",
					'Use /respond text:"..." (add secret:true for passwords).',
				);
				lines.push("Use /send-key for enter/tab/arrow/esc/ctrl-c controls.");
				const content = lines.join("\n");
				await interaction
					.followUp(withFooter(content, session))
					.catch(() => undefined);
			},
		});
		const header = `Job ${result.jobId} (${result.state}, ${result.durationMs}ms, exit ${result.exitCode})`;
		const isLongTask =
			result.durationMs >= LONG_TASK_DURATION_MS ||
			result.output.length >= LONG_TASK_OUTPUT_CHARS;
		const cleanedOutput = cleanOutputText(result.output, { aggressive: true });
		const baseBody = isLongTask
			? `${header}\n\nSummary\n${extractSummary(
					cleanedOutput,
				)}\n\nSteer next step with /steer prompt:"<correction>"`
			: `${header}\n\n${cleanedOutput}`;
		const fullBody = withFooter(baseBody, result.session, result.runnerId);
		const shouldUsePaste =
			!!this.config.pasteApiUrl &&
			fullBody.length >= this.config.pasteTriggerChars;

		if (shouldUsePaste) {
			const pastePayload = [
				`Mode: ${mode}`,
				`Job: ${result.jobId}`,
				`State: ${result.state}`,
				`DurationMs: ${result.durationMs}`,
				`ExitCode: ${result.exitCode}`,
				`Session: ${result.session.id}`,
				`Thread: ${result.session.threadId ?? "none"}`,
				"",
				"Prompt:",
				prompt,
				"",
				"Output:",
				cleanedOutput,
			].join("\n");
			const pasteUrl = await uploadPaste(
				this.config.pasteApiUrl as string,
				pastePayload,
			);
			if (pasteUrl) {
				const shortBody = `${header}\n\nSummary\n${extractSummary(
					cleanedOutput,
				)}\n\nFull output: ${pasteUrl}\n\nSteer next step with /steer prompt:"<correction>"`;
				await sendChannelMessageInChunks(
					interaction,
					withFooter(shortBody, result.session, result.runnerId),
				);
				await interaction
					.editReply(
						withFooter(
							`Job ${result.jobId} finished. Posted results in this thread.`,
							result.session,
							result.runnerId,
						),
					)
					.catch(() => undefined);
				return;
			}
		}

		await sendChannelMessageInChunks(interaction, fullBody);
		await interaction
			.editReply(
				withFooter(
					`Job ${result.jobId} finished. Posted results in this thread.`,
					result.session,
					result.runnerId,
				),
			)
			.catch(() => undefined);
	}

	private async handleCommand(
		interaction: ChatInputCommandInteraction,
	): Promise<void> {
		await interaction.deferReply();
		const channelId = interaction.channelId;

		switch (interaction.commandName) {
			case "new": {
				const repo = interaction.options.getString("repo", true);
				const branch = interaction.options.getString("branch") ?? "main";
				const { thread, homeChannelId } = await this.createSessionThread(
					interaction,
					repo,
					branch,
				);

				let session: SessionRecord;
				try {
					session = this.sessions.createSession(
						repo,
						branch,
						homeChannelId,
						thread.id,
					);
				} catch (error) {
					await thread.delete("Session creation failed").catch(() => undefined);
					throw error;
				}

				const readyMessage = withFooter(
					"Session thread ready. Use /ask in this thread to run Codex.",
					session,
				);
				await thread.send(readyMessage).catch(() => undefined);
				await interaction.editReply(
					withFooter(
						`Created session for ${bold(session.repoName)} on branch ${bold(session.branch)} in <#${thread.id}>. /new does not run Codex; /ask does.`,
						session,
					),
				);
				return;
			}
			case "list": {
				const sessionList = this.sessions.listSessions();
				if (sessionList.length === 0) {
					await interaction.editReply("No sessions found.");
					return;
				}

				const lines = sessionList.map((session) => {
					const threadRef = session.threadId
						? `<#${session.threadId}>`
						: "(no-thread)";
					return `${threadRef} ${formatFooter(session)}`;
				});
				await replyInChunks(interaction, lines.join("\n"));
				return;
			}
			case "active-threads": {
				const sessions = this.sessions
					.listSessions()
					.filter(
						(session) => session.threadId && session.status !== "stopped",
					);
				if (sessions.length === 0) {
					await interaction.editReply("No active session threads.");
					return;
				}

				const lines = sessions.map((session) => {
					const update = this.sessions.getLiveUpdate(session.id);
					const runtimeState = update.running
						? "running"
						: update.pendingJobs > 0
							? "queued"
							: "idle";
					const threadRef = session.threadId ? `<#${session.threadId}>` : "n/a";
					const last = update.lastState ?? "unknown";
					const interaction = update.interactionPending
						? (update.interactionKind ?? "yes")
						: "none";
					return `${threadRef} | ${session.repoName}@${session.branch} | session:${session.id.slice(0, 8)} | status:${session.status} | runtime:${runtimeState} | last:${last} | input:${interaction}`;
				});

				await replyInChunks(
					interaction,
					`Active Threads (${sessions.length})\n${lines.join("\n")}`,
				);
				return;
			}
			case "switch": {
				const sessionId = interaction.options.getString("sessionid", true);
				const session = this.sessions.switchSession(channelId, sessionId);
				await interaction.editReply(
					withFooter(
						`Switched active session for this channel.${session.threadId ? ` Session thread: <#${session.threadId}>.` : ""}`,
						session,
					),
				);
				return;
			}
			case "fork": {
				const sourceSessionId = this.resolveSessionId(
					interaction,
					interaction.options.getString("sessionid"),
				);
				const source = this.sessions.getSession(sourceSessionId);
				const { thread, homeChannelId } = await this.createSessionThread(
					interaction,
					source.repoName,
					source.branch,
					"fork",
				);

				let session: SessionRecord;
				try {
					session = this.sessions.forkSession(
						sourceSessionId,
						homeChannelId,
						thread.id,
					);
				} catch (error) {
					await thread.delete("Session fork failed").catch(() => undefined);
					throw error;
				}

				await thread
					.send(
						withFooter(
							"Forked session ready. Use /ask in this thread.",
							session,
						),
					)
					.catch(() => undefined);
				await interaction.editReply(
					withFooter(
						`Forked from ${session.parentSessionId} into <#${thread.id}>.`,
						session,
					),
				);
				return;
			}
			case "pause": {
				const sessionId = this.resolveSessionId(
					interaction,
					interaction.options.getString("sessionid"),
				);
				const session = this.sessions.pauseSession(sessionId);
				await interaction.editReply(withFooter("Session paused.", session));
				return;
			}
			case "resume": {
				const sessionId = this.resolveSessionId(
					interaction,
					interaction.options.getString("sessionid"),
				);
				const session = this.sessions.resumeSession(sessionId);
				await interaction.editReply(withFooter("Session resumed.", session));
				return;
			}
			case "stop": {
				const sessionId = this.resolveSessionId(
					interaction,
					interaction.options.getString("sessionid"),
				);
				const session = this.sessions.stopSession(sessionId);
				await interaction.editReply(withFooter("Session stopped.", session));
				return;
			}
			case "status": {
				const sessionId = this.resolveSessionId(
					interaction,
					interaction.options.getString("sessionid"),
				);
				const session = this.sessions.getSession(sessionId);
				await interaction.editReply(withFooter("Session status:", session));
				return;
			}
			case "ask": {
				const session = this.requireThreadSession(interaction, "ask");
				const prompt = interaction.options.getString("prompt", true);
				await this.runSessionPrompt(interaction, session.id, prompt, "ask");
				return;
			}
			case "steer": {
				const session = this.requireThreadSession(interaction, "steer");
				const prompt = interaction.options.getString("prompt", true);
				await this.runSessionPrompt(interaction, session.id, prompt, "steer");
				return;
			}
			case "approve": {
				const session = this.requireThreadSession(interaction, "approve");
				const allow = interaction.options.getBoolean("allow") ?? true;
				const updated = this.sessions.respondToApproval(session.id, allow);
				await interaction.editReply(
					withFooter(
						allow
							? "Approval sent to running command."
							: "Rejection sent to running command.",
						updated,
					),
				);
				return;
			}
			case "respond": {
				const session = this.requireThreadSession(interaction, "respond");
				const text = interaction.options.getString("text", true);
				const submit = interaction.options.getBoolean("submit") ?? true;
				const secret = interaction.options.getBoolean("secret") ?? false;
				const updated = this.sessions.respondToInteraction(
					session.id,
					text,
					submit,
					secret,
				);
				await interaction.editReply(
					withFooter(
						secret
							? "Sensitive input sent to running command."
							: "Input sent to running command.",
						updated,
					),
				);
				return;
			}
			case "send-key": {
				const session = this.requireThreadSession(interaction, "send-key");
				const key = interaction.options.getString("key", true) as
					| "enter"
					| "tab"
					| "up"
					| "down"
					| "esc"
					| "ctrl-c";
				const updated = this.sessions.sendKey(session.id, key);
				await interaction.editReply(withFooter(`Key sent: ${key}`, updated));
				return;
			}
			case "updates": {
				const session = this.requireThreadSession(interaction, "updates");
				const update = this.sessions.getLiveUpdate(session.id);
				const now = Date.now();
				const elapsedSec = update.startedAt
					? Math.max(1, Math.floor((now - update.startedAt) / 1000))
					: null;
				const lastUpdateSec = update.updatedAt
					? Math.max(1, Math.floor((now - update.updatedAt) / 1000))
					: null;
				const runtimeState = update.running
					? "running"
					: update.pendingJobs > 0
						? "queued"
						: "idle";

				const lines = [
					`Runtime: ${runtimeState}`,
					`Session status: ${update.session.status}`,
					`Job: ${update.jobId ?? "none"}`,
					`Queued jobs: ${update.pendingJobs}`,
					`Last state: ${update.lastState ?? "unknown"}`,
					`Last exit: ${update.lastExitCode ?? "n/a"}`,
					`Duration: ${update.lastDurationMs ?? "n/a"}ms`,
					`Elapsed: ${elapsedSec ? `${elapsedSec}s` : "n/a"}`,
					`Last update: ${lastUpdateSec ? `${lastUpdateSec}s ago` : "n/a"}`,
					`Streamed chars: ${update.totalChars}`,
					`Interaction pending: ${update.interactionPending ? "yes" : "no"}`,
				];
				if (update.interactionDetails) {
					lines.push(`Interaction details: ${update.interactionDetails}`);
				}
				if (update.interactionPending && update.interactionKind) {
					lines.push(`Interaction type: ${update.interactionKind}`);
				}
				if (update.interactionPending && update.interactionPrompt) {
					lines.push(`Interaction prompt: ${update.interactionPrompt}`);
				}
				if (update.interactionPending && update.interactionCommand) {
					lines.push(`Interaction action: ${update.interactionCommand}`);
				}
				if (
					update.interactionPending &&
					update.interactionOptions &&
					update.interactionOptions.length > 0
				) {
					lines.push(
						`Interaction options: ${update.interactionOptions.join(" | ")}`,
					);
				}
				if (update.interactionPending && update.interactionSecret) {
					lines.push("Interaction input: sensitive");
				}
				if (update.interactionPending && update.interactionSnippet?.trim()) {
					const interactionSnippet = sanitizeCodeBlockContent(
						cleanOutputText(update.interactionSnippet, { aggressive: true }),
						UPDATE_SNIPPET_CHARS,
					);
					lines.push(
						"",
						"Interaction context:",
						"```",
						interactionSnippet,
						"```",
					);
				}
				if (update.outputTail.trim()) {
					const cleanedTail = cleanOutputText(update.outputTail, {
						aggressive: true,
					});
					const snippet = sanitizeCodeBlockContent(
						cleanedTail.slice(-UPDATE_SNIPPET_CHARS),
						UPDATE_SNIPPET_CHARS,
					);
					if (snippet.trim()) {
						lines.push("", "Output tail:", "```", snippet, "```");
					}
				}

				await replyInChunks(
					interaction,
					withFooter(lines.join("\n"), update.session),
				);
				return;
			}
			default:
				await interaction.editReply(
					`Unsupported command: ${interaction.commandName}`,
				);
		}
	}
}
