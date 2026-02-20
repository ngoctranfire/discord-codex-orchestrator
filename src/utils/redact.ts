const SECRET_PATTERNS: RegExp[] = [
	/(sk-[A-Za-z0-9]{16,})/g,
	/([A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,})/g,
	/(token|secret|password)\s*[:=]\s*([^\s]+)/gi,
];

export function redactSecrets(input: string): string {
	let output = input;
	for (const pattern of SECRET_PATTERNS) {
		output = output.replace(pattern, (match, ...args: unknown[]) => {
			if (typeof args[0] === "string" && typeof args[1] === "string") {
				return `${args[0]}=[REDACTED]`;
			}
			return match.replace(/[^\s=:]+$/, "[REDACTED]");
		});
	}
	return output;
}
