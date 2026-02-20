import type { SessionRecord } from "../db/schema";
import { redactSecrets } from "../utils/redact";

export function formatFooter(
	session: SessionRecord,
	runnerId?: string | null,
): string {
	const resolvedRunner = runnerId ?? session.runnerId ?? "none";
	return [
		`[session:${session.id}]`,
		`[runner:${resolvedRunner}]`,
		`[thread:${session.threadId ?? "none"}]`,
		`[repo:${session.repoName}]`,
		`[branch:${session.branch}]`,
		`[cwd:${session.cwd}]`,
		`[status:${session.status}]`,
	].join(" ");
}

export function withFooter(
	content: string,
	session: SessionRecord,
	runnerId?: string | null,
): string {
	const redacted = redactSecrets(content.trim());
	if (!redacted) {
		return formatFooter(session, runnerId);
	}

	return `${redacted}\n\n${formatFooter(session, runnerId)}`;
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
