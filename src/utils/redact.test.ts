import { describe, expect, test } from "bun:test";
import { redactSecrets } from "./redact";

describe("redactSecrets", () => {
	test("keeps literal helper values intact", () => {
		const input =
			'Use /respond text:"..." secret:true submit:false and /approve allow:true.';
		const output = redactSecrets(input);
		expect(output).toContain("secret:true");
		expect(output).toContain("submit:false");
	});

	test("redacts assignment-style secret values", () => {
		const input = "token=abc123 secret:my-secret password=hunter2";
		const output = redactSecrets(input);
		expect(output).toBe(
			"token=[REDACTED] secret:[REDACTED] password=[REDACTED]",
		);
	});

	test("redacts sk- prefixed tokens", () => {
		const input = "sk-abcdefghijklmnopqrstuvwxyz123456";
		const output = redactSecrets(input);
		expect(output).toContain("[REDACTED]");
		expect(output).not.toContain("abcdefghijklmnopqrstuvwxyz123456");
	});
});
