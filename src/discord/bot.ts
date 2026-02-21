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
const ATTACHMENT_MAX_CHARS = 300_000;
const SUMMARY_MAX_CHARS = 1200;
const SUMMARY_FALLBACK_LINE_COUNT = 12;
const SUMMARY_HEADING_PATTERN = /^\s{0,3}(#{1,6}\s*)?summary\b[:\s-]*/i;
const MARKDOWN_HEADING_PATTERN = /^\s{0,3}#{1,6}\s+\S+/;
const SUMMARY_NOISE_PATTERNS: RegExp[] = [
	/^openai codex v/i,
	/^(workdir|model|provider|approval|sandbox|reasoning effort|reasoning summaries|session id):/i,
	/^mcp(?:\sstartup)?:/i,
	/^starting$/i,
	/^tokens used$/i,
	/^\d[\d,]*$/,
	/^steer next step with\s+\/steer\b/i,
	/^\[(session|runner|thread|repo|status):/i,
	/^(user|assistant|system)\s+/i,
];
const PASTEBIN_POST_URL = "https://pastebin.com/api/api_post.php";

function sanitizeCodeBlockContent(input: string, maxChars: number): string {
	return input.replaceAll("```", "'''").slice(0, maxChars);
}

function toCodeBlock(content: string, language = "text"): string {
	const safe = sanitizeCodeBlockContent(content, 10_000);
	return `\`\`\`${language}\n${safe}\n\`\`\``;
}

function formatKeyValueBlock(
	entries: Array<[string, string | number | boolean]>,
): string {
	const lines = entries.map(([key, value]) => `${key}: ${value}`);
	return toCodeBlock(lines.join("\n"), "yaml");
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

	const lines = cleaned.split("\n").map((line) => line.trimEnd());
	const summaryStart = lines.findIndex((line) =>
		SUMMARY_HEADING_PATTERN.test(line.trim()),
	);

	const isNoise = (line: string): boolean =>
		SUMMARY_NOISE_PATTERNS.some((pattern) => pattern.test(line.trim()));

	if (summaryStart >= 0) {
		const summaryLines: string[] = [];
		for (const line of lines.slice(summaryStart)) {
			if (
				summaryLines.length > 0 &&
				MARKDOWN_HEADING_PATTERN.test(line) &&
				!SUMMARY_HEADING_PATTERN.test(line.trim())
			) {
				break;
			}
			summaryLines.push(line);
			if (summaryLines.join("\n").length > SUMMARY_MAX_CHARS) {
				break;
			}
		}

		if (summaryLines.length > 0) {
			summaryLines[0] = summaryLines[0]
				.replace(SUMMARY_HEADING_PATTERN, "")
				.trim();
		}

		const summary = summaryLines
			.map((line) => line.trim())
			.filter((line) => line.length > 0)
			.filter((line) => !isNoise(line))
			.join("\n")
			.trim()
			.slice(0, SUMMARY_MAX_CHARS);

		return summary || "No concise summary was produced.";
	}

	const fallback = lines
		.map((line) => line.trim())
		.filter((line) => line.trim().length > 0)
		.filter((line) => !isNoise(line))
		.slice(-SUMMARY_FALLBACK_LINE_COUNT)
		.join("\n")
		.trim()
		.slice(0, SUMMARY_MAX_CHARS);
	return fallback || "No concise summary was produced.";
}

function formatDuration(durationMs: number): string {
	if (durationMs < 1000) {
		return `${durationMs}ms`;
	}

	const seconds = durationMs / 1000;
	if (seconds < 60) {
		const rounded =
			seconds >= 10 ? Math.round(seconds) : Math.round(seconds * 10) / 10;
		return `${rounded}s`;
	}

	const minutes = Math.floor(seconds / 60);
	const remaining = Math.round(seconds % 60);
	if (remaining === 0) {
		return `${minutes}m`;
	}
	if (remaining === 60) {
		return `${minutes + 1}m`;
	}
	return `${minutes}m ${remaining}s`;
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

async function uploadPastebin(
	devKey: string,
	content: string,
	userKey: string | undefined,
	privacy: "0" | "1" | "2",
	expire: string,
	format: string,
	name: string,
): Promise<string | null> {
	try {
		const body = new URLSearchParams();
		body.set("api_option", "paste");
		body.set("api_dev_key", devKey);
		body.set("api_paste_code", content);
		body.set("api_paste_private", privacy);
		body.set("api_paste_expire_date", expire);
		body.set("api_paste_format", format);
		body.set("api_paste_name", name);
		if (userKey) {
			body.set("api_user_key", userKey);
		}

		const response = await fetch(PASTEBIN_POST_URL, {
			method: "POST",
			headers: {
				"content-type": "application/x-www-form-urlencoded",
			},
			body: body.toString(),
		});
		if (!response.ok) {
			return null;
		}

		const text = (await response.text()).trim();
		if (/^Bad API request,/i.test(text)) {
			return null;
		}
		return /^https?:\/\//i.test(text) ? text : null;
	} catch {
		return null;
	}
}

async function sendMarkdownAttachment(
	interaction: ChatInputCommandInteraction,
	fileName: string,
	content: string,
	message: string,
): Promise<boolean> {
	const channel = interaction.channel;
	if (!channel || !("send" in channel) || typeof channel.send !== "function") {
		return false;
	}

	const truncated = content.slice(0, ATTACHMENT_MAX_CHARS);
	await channel.send({
		content: message,
		files: [
			{
				name: fileName,
				attachment: Buffer.from(truncated, "utf-8"),
			},
		],
	});
	return true;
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
				const options = context.options?.length ? context.options : null;
				const snippet = sanitizeCodeBlockContent(
					context.snippet || context.trigger,
					INTERACTION_MESSAGE_SNIPPET_CHARS,
				);
				const baseInfo = formatKeyValueBlock([
					["type", context.kind],
					["prompt", reason],
					["action", action],
					["sensitive_input", context.secret ? "yes" : "no"],
				]);
				const sections: string[] = ["**Input Requested**", baseInfo];
				if (options) {
					const formattedOptions = options
						.slice(0, 8)
						.map((option, index) => `${index + 1}. ${option}`)
						.join("\n");
					sections.push("**Options**", toCodeBlock(formattedOptions));
				}
				if (snippet.trim()) {
					sections.push("**Recent Context**", toCodeBlock(snippet));
				}
				const respondHints = [
					'/respond text:"<answer>" submit:true',
					'/respond text:"<answer>" secret:true',
					"/send-key key:enter|tab|up|down|esc|ctrl-c",
				];
				if (context.kind === "approval" || context.kind === "confirm") {
					respondHints.unshift("/approve allow:true", "/approve allow:false");
				}
				sections.push(
					"**How To Respond**",
					toCodeBlock(respondHints.join("\n")),
				);
				const content = sections.join("\n\n");
				await interaction
					.followUp(withFooter(content, session))
					.catch(() => undefined);
			},
		});
		const header = `Job \`${result.jobId}\` · ${result.state} · ${formatDuration(result.durationMs)} · exit ${result.exitCode}`;
		const isLongTask =
			result.durationMs >= LONG_TASK_DURATION_MS ||
			result.output.length >= LONG_TASK_OUTPUT_CHARS;
		const cleanedOutput = cleanOutputText(result.output, { aggressive: true });
		const summary = extractSummary(cleanedOutput);
		const summaryBlock = [
			"**Job Finished**",
			formatKeyValueBlock([
				["job", result.jobId],
				["state", result.state],
				["exit_code", result.exitCode],
				["duration", formatDuration(result.durationMs)],
			]),
			"**Summary**",
			toCodeBlock(summary),
		];
		const baseBody = isLongTask
			? `${summaryBlock.join("\n\n")}\n\nUse \`/steer prompt:"<correction>"\` to guide the next step.`
			: `${summaryBlock.join("\n\n")}\n\n**Output**\n${toCodeBlock(cleanedOutput.slice(0, 5000))}`;
		const fullBody = withFooter(baseBody, result.session, result.runnerId);
		const shouldUsePaste =
			!!this.config.pastebinDevKey &&
			fullBody.length >= this.config.pastebinTriggerChars;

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
			const pasteName = `${this.config.pastebinNamePrefix}-${result.jobId.slice(0, 8)}`;
			const pasteUrl = await uploadPastebin(
				this.config.pastebinDevKey as string,
				pastePayload,
				this.config.pastebinUserKey,
				this.config.pastebinPrivacy,
				this.config.pastebinExpire,
				this.config.pastebinFormat,
				pasteName,
			);
			if (pasteUrl) {
				const shortBody = `${summaryBlock.join("\n\n")}\n\nFull output (Pastebin): ${pasteUrl}\n\nUse \`/steer prompt:"<correction>"\` to guide the next step.`;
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

		if (fullBody.length >= this.config.pastebinTriggerChars) {
			const markdown = [
				`# Codex Job ${result.jobId}`,
				"",
				`- State: ${result.state}`,
				`- Exit: ${result.exitCode}`,
				`- Duration: ${formatDuration(result.durationMs)}`,
				`- Session: ${result.session.id}`,
				"",
				"## Prompt",
				"",
				prompt,
				"",
				"## Summary",
				"",
				summary,
				"",
				"## Output",
				"",
				cleanedOutput,
			].join("\n");
			const sent = await sendMarkdownAttachment(
				interaction,
				`codex-job-${result.jobId}.md`,
				markdown,
				withFooter(
					`${header}\n\nLong output attached as markdown file. Use \`/updates\` for live snapshots.`,
					result.session,
					result.runnerId,
				),
			);
			if (sent) {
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
					return `- ${threadRef} · \`${session.repoName}@${session.branch}\` · runtime:\`${runtimeState}\` · input:\`${interaction}\` · last:\`${last}\` · session:\`${session.id.slice(0, 8)}\``;
				});

				await replyInChunks(
					interaction,
					`**Active Threads (${sessions.length})**\n${lines.join("\n")}`,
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
				const sections: string[] = [
					"**Runtime Snapshot**",
					formatKeyValueBlock([
						["runtime", runtimeState],
						["session_status", update.session.status],
						["job", update.jobId ?? "none"],
						["queued_jobs", update.pendingJobs],
						["last_state", update.lastState ?? "unknown"],
						["last_exit", update.lastExitCode ?? "n/a"],
						["duration_ms", update.lastDurationMs ?? "n/a"],
						["elapsed", elapsedSec ? `${elapsedSec}s` : "n/a"],
						["last_update", lastUpdateSec ? `${lastUpdateSec}s ago` : "n/a"],
						["streamed_chars", update.totalChars],
						["interaction_pending", update.interactionPending ? "yes" : "no"],
					]),
				];
				if (update.interactionDetails || update.interactionPending) {
					const interactionPairs: Array<[string, string | number | boolean]> =
						[];
					if (update.interactionDetails) {
						interactionPairs.push(["details", update.interactionDetails]);
					}
					if (update.interactionKind) {
						interactionPairs.push(["type", update.interactionKind]);
					}
					if (update.interactionPrompt) {
						interactionPairs.push(["prompt", update.interactionPrompt]);
					}
					if (update.interactionCommand) {
						interactionPairs.push(["action", update.interactionCommand]);
					}
					if (update.interactionSecret) {
						interactionPairs.push(["sensitive_input", "yes"]);
					}
					if (
						update.interactionOptions &&
						update.interactionOptions.length > 0
					) {
						interactionPairs.push([
							"options",
							update.interactionOptions.join(" | "),
						]);
					}
					sections.push(
						"**Interaction**",
						formatKeyValueBlock(interactionPairs),
					);
				}
				if (update.interactionPending && update.interactionSnippet?.trim()) {
					const interactionSnippet = sanitizeCodeBlockContent(
						cleanOutputText(update.interactionSnippet, { aggressive: true }),
						UPDATE_SNIPPET_CHARS,
					);
					sections.push(
						"**Interaction Context**",
						toCodeBlock(interactionSnippet),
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
						sections.push("**Output Tail**", toCodeBlock(snippet));
					}
				}

				await replyInChunks(
					interaction,
					withFooter(sections.join("\n\n"), update.session),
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
