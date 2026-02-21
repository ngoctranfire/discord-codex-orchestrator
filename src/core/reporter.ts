import type { SessionRecord } from "../db/schema";
import { redactSecrets } from "../utils/redact";

export function formatFooter(
	session: SessionRecord,
	runnerId?: string | null,
): string {
	const resolvedRunner = (runnerId ?? session.runnerId ?? "none").replace(
		/^runner-/,
		"",
	);
	const sessionShort = session.id.slice(0, 8);
	const threadShort = (session.threadId ?? "none").slice(0, 8);
	return `meta s:${sessionShort} r:${resolvedRunner} t:${threadShort} repo:${session.repoName}@${session.branch} status:${session.status}`;
}

export function withFooter(
	content: string,
	session: SessionRecord,
	runnerId?: string | null,
): string {
	const redacted = redactSecrets(content.trim());
	if (!redacted) {
		return `\`${formatFooter(session, runnerId)}\``;
	}

	return `${redacted}\n\n\`${formatFooter(session, runnerId)}\``;
}

export function splitForDiscord(text: string, maxLength = 1800): string[] {
	if (text.length <= maxLength) {
		return [text];
	}

	const chunks: string[] = [];
	let current = "";
	for (const line of text.split("\n")) {
		if (line.length > maxLength) {
			if (current) {
				chunks.push(current);
				current = "";
			}

			for (let i = 0; i < line.length; i += maxLength) {
				chunks.push(line.slice(i, i + maxLength));
			}
			continue;
		}

		const next = current ? `${current}\n${line}` : line;
		if (next.length > maxLength) {
			chunks.push(current);
			current = line;
		} else {
			current = next;
		}
	}

	if (current) {
		chunks.push(current);
	}

	return chunks;
}
