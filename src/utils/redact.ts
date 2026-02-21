const OPENAI_KEY_PATTERN = /(sk-[A-Za-z0-9]{16,})/g;
const JWT_PATTERN =
	/([A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,})/g;
const CREDENTIAL_ASSIGNMENT_PATTERN =
	/\b(token|secret|password)\b(\s*[:=]\s*)([^\s]+)/gi;
const SAFE_LITERAL_VALUE_PATTERN =
	/^(true|false|yes|no|on|off|null|undefined|none|n\/a)$/i;

function stripWrappingQuotes(value: string): string {
	if (
		(value.startsWith('"') && value.endsWith('"')) ||
		(value.startsWith("'") && value.endsWith("'")) ||
		(value.startsWith("`") && value.endsWith("`"))
	) {
		return value.slice(1, -1);
	}
	return value;
}

function shouldRedactAssignmentValue(value: string): boolean {
	const normalized = stripWrappingQuotes(value.trim());
	if (!normalized) {
		return false;
	}
	if (SAFE_LITERAL_VALUE_PATTERN.test(normalized)) {
		return false;
	}
	if (/^<[^>]+>$/.test(normalized)) {
		return false;
	}
	return true;
}

export function redactSecrets(input: string): string {
	let output = input;
	output = output.replace(OPENAI_KEY_PATTERN, (match) =>
		match.replace(/[^\s=:]+$/, "[REDACTED]"),
	);
	output = output.replace(JWT_PATTERN, (match) =>
		match.replace(/[^\s=:]+$/, "[REDACTED]"),
	);
	output = output.replace(
		CREDENTIAL_ASSIGNMENT_PATTERN,
		(match, key: string, separator: string, value: string) => {
			if (!shouldRedactAssignmentValue(value)) {
				return match;
			}
			return `${key}${separator}[REDACTED]`;
		},
	);
	return output;
}
