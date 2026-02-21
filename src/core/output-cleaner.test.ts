import { describe, expect, test } from "bun:test";
import { cleanOutputText } from "./output-cleaner";

describe("output-cleaner", () => {
	test("removes ansi sequences and command-echo noise", () => {
		const input = [
			"\u001B[35mthinking\u001B[0m",
			"cd '/tmp/repo' && '/opt/homebrew/bin/codex' 'exec' 'hello'; printf '__DCO_END_abc123_0__'",
			"\u001B[36mDone\u001B[0m",
		].join("\n");

		const cleaned = cleanOutputText(input, { aggressive: true });
		expect(cleaned).toBe("Done");
	});

	test("removes token-usage footer and collapses duplicates", () => {
		const input = [
			"Committed successfully.",
			"Committed successfully.",
			"tokens used",
			"11,126",
			"Result line",
			"",
			"",
			"Result line",
		].join("\n");

		const cleaned = cleanOutputText(input, { aggressive: true });
		expect(cleaned).toBe("Committed successfully.\nResult line");
	});
});
