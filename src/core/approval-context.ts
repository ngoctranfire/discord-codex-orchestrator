const ESC = String.fromCharCode(27);
const C1_CSI = String.fromCharCode(155);
const ANSI_PATTERN = new RegExp(
	`(?:${ESC}\\[[0-9;?]*[ -/]*[@-~])|(?:${C1_CSI}[0-9;?]*[ -/]*[@-~])`,
	"g",
);

const BANNER_METADATA_PATTERNS: RegExp[] = [
	/^approval:\s*(never|on-request|on-failure|untrusted)\b/i,
	/^(workdir|model|provider|sandbox|reasoning effort|reasoning summaries|session id):/i,
	/^mcp(?:\sstartup)?:/i,
	/^openai codex v/i,
	/^-{4,}$/i,
];

const APPROVAL_INTENT_PATTERNS: RegExp[] = [
	/approval required/i,
	/requires approval/i,
	/need(?:s)? approval/i,
	/request(?:ing|ed)? approval/i,
	/ask(?:ing)? for approval/i,
	/allow this command/i,
	/permission required/i,
	/escalat(?:e|ion)/i,
];

const RESPONSE_PATTERNS: RegExp[] = [
	/\by\/n\b/i,
	/\byes\/no\b/i,
	/\byes or no\b/i,
	/continue\?/i,
	/\bproceed\?/i,
	/\bapprove\s*(?:\/|or)\s*(?:reject|deny)\b/i,
	/\b(?:approve|reject|allow|deny)\?/i,
	/\[[yn]\/[yn]\]/i,
	/\(y\/n\)/i,
	/\(yes\/no\)/i,
];

const POSSIBLE_COMMAND_LINE = /^(?:[$>#]\s+)?([A-Za-z][\w./-]*(?:\s+.+)?)$/;
const COMMAND_WITH_LABEL = /(?:command|cmd|run|running)\s*(?::|=>|-)\s*(.+)$/i;
const BACKTICK_COMMAND = /`([^`]+)`/g;
const PASSWORD_PATTERNS: RegExp[] = [
	/\bpassword\b/i,
	/\bpassphrase\b/i,
	/\bpin\b/i,
	/\botp\b/i,
	/\b2fa\b/i,
	/\bauth(?:entication)? code\b/i,
	/\benter secret\b/i,
	/\bapi key\b/i,
];
const CHOICE_PATTERNS: RegExp[] = [
	/\bchoose\b/i,
	/\bselect\b/i,
	/\bpick\b/i,
	/\bwhich option\b/i,
	/\benter choice\b/i,
	/\boption\b/i,
];
const TEXT_INPUT_PATTERNS: RegExp[] = [
	/\benter\b/i,
	/\btype\b/i,
	/\bprovide\b/i,
	/\binput\b/i,
	/\bpaste\b/i,
	/\bwhat should\b/i,
];
const PROMPT_END_PATTERN = /[:?]\s*$/;
const LEADING_PROMPT_MARKER = /^\?\s+/;
const LIST_ITEM_PATTERN = /^[-*]\s+/;
const NUMBERED_OPTION_PATTERN = /^(?:\d+|[A-Za-z])[.)]\s+(.+)$/;
const DASH_OPTION_PATTERN = /^[-*]\s+(.+)$/;
const INLINE_OPTION_PATTERN = /(?:options?|choices?)\s*:\s*(.+)$/i;

export type InteractionKind =
	| "approval"
	| "confirm"
	| "choice"
	| "text"
	| "password";

export interface InteractionContext {
	kind: InteractionKind;
	prompt: string;
	reason: string;
	command: string | null;
	options: string[] | null;
	snippet: string;
	trigger: string;
	secret: boolean;
}

export interface ApprovalContext {
	reason: string;
	command: string | null;
	snippet: string;
	trigger: string;
}

function normalizeLines(input: string): string[] {
	return stripAnsi(input)
		.replaceAll("\r\n", "\n")
		.replaceAll("\r", "\n")
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
}

function isBannerLine(line: string): boolean {
	return BANNER_METADATA_PATTERNS.some((pattern) => pattern.test(line));
}

function extractCommand(lines: string[]): string | null {
	for (let i = lines.length - 1; i >= 0; i -= 1) {
		const line = lines[i];
		const labeled = COMMAND_WITH_LABEL.exec(line);
		if (labeled?.[1]) {
			return labeled[1].trim().slice(0, 300);
		}

		for (const match of line.matchAll(BACKTICK_COMMAND)) {
			const value = match[1]?.trim();
			if (value?.includes(" ")) {
				return value.slice(0, 300);
			}
		}

		const simple = POSSIBLE_COMMAND_LINE.exec(line);
		const simpleValue = simple?.[1]?.trim();
		if (
			simpleValue?.includes(" ") &&
			/^(git|npm|pnpm|yarn|bun|node|python|bash|sh|ls|cat|rm|mv|cp|mkdir|touch|sed|awk|find|rg)\b/i.test(
				simpleValue,
			)
		) {
			return simpleValue.slice(0, 300);
		}
	}

	return null;
}

function truncate(value: string, max = 240): string {
	return value.trim().slice(0, max);
}

function hasPattern(patterns: RegExp[], value: string): boolean {
	return patterns.some((pattern) => pattern.test(value));
}

function extractOptions(lines: string[], index: number): string[] | null {
	const start = Math.max(0, index - 6);
	const end = Math.min(lines.length, index + 6);
	const options = new Set<string>();

	for (const line of lines.slice(start, end)) {
		const numbered = NUMBERED_OPTION_PATTERN.exec(line);
		const dashed = DASH_OPTION_PATTERN.exec(line);
		const inline = INLINE_OPTION_PATTERN.exec(line);
		if (numbered?.[1]) {
			options.add(truncate(numbered[1], 120));
			continue;
		}
		if (dashed?.[1]) {
			options.add(truncate(dashed[1], 120));
			continue;
		}
		if (inline?.[1]) {
			for (const part of inline[1].split(/[|,/]/g)) {
				const option = part.trim();
				if (option) {
					options.add(truncate(option, 120));
				}
			}
		}
	}

	return options.size > 0 ? [...options].slice(0, 8) : null;
}

function findPromptIndex(lines: string[]): number {
	const start = Math.max(0, lines.length - 16);
	for (let i = lines.length - 1; i >= start; i -= 1) {
		const line = lines[i];
		if (!line || line.length < 2) {
			continue;
		}
		if (line.length > 320) {
			continue;
		}
		if (LIST_ITEM_PATTERN.test(line) && !PROMPT_END_PATTERN.test(line)) {
			continue;
		}

		if (LEADING_PROMPT_MARKER.test(line)) {
			return i;
		}
		if (hasPattern(APPROVAL_INTENT_PATTERNS, line)) {
			return i;
		}
		if (
			hasPattern(RESPONSE_PATTERNS, line) &&
			(PROMPT_END_PATTERN.test(line) ||
				/\b(?:y\/n|yes\/no|yes or no)\b/i.test(line))
		) {
			return i;
		}
		if (hasPattern(PASSWORD_PATTERNS, line) && PROMPT_END_PATTERN.test(line)) {
			return i;
		}
		if (hasPattern(CHOICE_PATTERNS, line) && PROMPT_END_PATTERN.test(line)) {
			return i;
		}
		if (
			hasPattern(TEXT_INPUT_PATTERNS, line) &&
			PROMPT_END_PATTERN.test(line)
		) {
			return i;
		}
	}
	return -1;
}

function inferInteractionKind(
	lines: string[],
	trigger: string,
	options: string[] | null,
): InteractionKind | null {
	const joined = lines.join("\n");
	const approvalIntent = hasPattern(APPROVAL_INTENT_PATTERNS, joined);
	const responseExpected = hasPattern(RESPONSE_PATTERNS, joined);

	if (hasPattern(PASSWORD_PATTERNS, trigger)) {
		return "password";
	}

	if (approvalIntent && responseExpected) {
		return "approval";
	}
	if (!approvalIntent && responseExpected) {
		return "confirm";
	}
	if (hasPattern(CHOICE_PATTERNS, trigger) || (options?.length ?? 0) > 1) {
		return "choice";
	}
	if (
		hasPattern(TEXT_INPUT_PATTERNS, trigger) ||
		PROMPT_END_PATTERN.test(trigger)
	) {
		return "text";
	}

	return null;
}

export function stripAnsi(text: string): string {
	return text.replace(ANSI_PATTERN, "");
}

export function detectInteractionPrompt(buffer: string): boolean {
	return extractInteractionContext(buffer) !== null;
}

export function extractInteractionContext(
	buffer: string,
): InteractionContext | null {
	const lines = normalizeLines(buffer);
	if (lines.length === 0) {
		return null;
	}

	const relevantLines = lines.filter((line) => !isBannerLine(line));
	if (relevantLines.length === 0) {
		return null;
	}

	const promptIndex = findPromptIndex(relevantLines);
	if (promptIndex < 0) {
		return null;
	}

	const trigger = relevantLines[promptIndex] ?? "";
	const options = extractOptions(relevantLines, promptIndex);
	const kind = inferInteractionKind(relevantLines, trigger, options);
	if (!kind) {
		return null;
	}

	const startIndex = Math.max(0, promptIndex - 8);
	const endIndex = Math.min(relevantLines.length, promptIndex + 4);
	const snippet = relevantLines.slice(startIndex, endIndex).join("\n");

	return {
		kind,
		prompt: truncate(trigger),
		reason: truncate(trigger),
		command: extractCommand(relevantLines),
		options,
		snippet: snippet.slice(0, 1800),
		trigger: truncate(trigger),
		secret: kind === "password",
	};
}

export function detectApprovalPrompt(buffer: string): boolean {
	const context = extractInteractionContext(buffer);
	return context?.kind === "approval" || context?.kind === "confirm";
}

export function extractApprovalContext(buffer: string): ApprovalContext | null {
	const context = extractInteractionContext(buffer);
	if (!context) {
		return null;
	}
	if (context.kind !== "approval" && context.kind !== "confirm") {
		return null;
	}
	return {
		reason: context.reason,
		command: context.command,
		snippet: context.snippet,
		trigger: context.trigger,
	};
}
