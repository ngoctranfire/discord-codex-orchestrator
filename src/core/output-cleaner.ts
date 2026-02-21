import { stripAnsi } from "./approval-context";

const COMMAND_ECHO_PATTERN =
	/^cd ['"].+['"] && ['"].+['"](?:\s+['"].+['"])*\s+.*__DCO_END_[a-f0-9]+_/i;
const TOKENS_USED_PATTERN = /^tokens used$/i;
const NUMERIC_ONLY_PATTERN = /^\d[\d,]*$/;
const SEPARATOR_PATTERN = /^-{4,}$/;
const STANDALONE_THINKING_PATTERN = /^thinking$/i;

interface CleanOutputOptions {
	aggressive?: boolean;
}

export function cleanOutputText(
	input: string,
	options: CleanOutputOptions = {},
): string {
	const aggressive = options.aggressive ?? false;
	const normalized = stripAnsi(input)
		.replaceAll("\r\n", "\n")
		.replaceAll("\r", "\n");

	const cleanedLines: string[] = [];
	let lastNonEmptyLine: string | null = null;
	let skipNumericTokenLine = false;

	for (const rawLine of normalized.split("\n")) {
		const line = rawLine.trimEnd();
		const compact = line.trim();

		if (!compact) {
			if (cleanedLines.at(-1) !== "") {
				cleanedLines.push("");
			}
			skipNumericTokenLine = false;
			continue;
		}

		if (skipNumericTokenLine && NUMERIC_ONLY_PATTERN.test(compact)) {
			skipNumericTokenLine = false;
			continue;
		}
		skipNumericTokenLine = false;

		if (TOKENS_USED_PATTERN.test(compact)) {
			skipNumericTokenLine = true;
			continue;
		}
		if (SEPARATOR_PATTERN.test(compact)) {
			continue;
		}
		if (COMMAND_ECHO_PATTERN.test(compact)) {
			continue;
		}
		if (aggressive && STANDALONE_THINKING_PATTERN.test(compact)) {
			continue;
		}

		if (lastNonEmptyLine === compact) {
			continue;
		}
		cleanedLines.push(line);
		lastNonEmptyLine = compact;
	}

	return cleanedLines
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}
