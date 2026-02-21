import { describe, expect, test } from "bun:test";
import { redactSecrets } from "../utils/redact";
import {
	detectApprovalPrompt,
	detectInteractionPrompt,
	extractApprovalContext,
	extractInteractionContext,
	stripAnsi,
} from "./approval-context";

describe("approval-context", () => {
	test("does not trigger on codex banner approval metadata", () => {
		const input = [
			"OpenAI Codex v0.104.0 (research preview)",
			"approval: never",
			"sandbox: workspace-write",
			"user",
			"Say hello",
		].join("\n");

		expect(detectApprovalPrompt(input)).toBeFalse();
		expect(extractApprovalContext(input)).toBeNull();
	});

	test("detects real approval prompt text", () => {
		const input = [
			"thinking",
			"I need to run a command that requires approval.",
			"Allow this command to continue? (y/n)",
		].join("\n");

		const context = extractApprovalContext(input);
		expect(context).not.toBeNull();
		expect(context?.reason.toLowerCase()).toContain("allow this command");
		expect(context?.snippet.toLowerCase()).toContain("allow this command");
	});

	test("works with split chunks", () => {
		const chunk1 = "I need to run a command that requires appro";
		const chunk2 = "val.\nAllow this command to continue? (y/n)\n";
		const combined = `${chunk1}${chunk2}`;

		expect(detectApprovalPrompt(combined)).toBeTrue();
	});

	test("extracts command from context when available", () => {
		const input = [
			"Command: git init && git add .",
			"This operation requires approval.",
			"Approve/reject? yes/no",
		].join("\n");

		const context = extractApprovalContext(input);
		expect(context).not.toBeNull();
		expect(context?.command).toBe("git init && git add .");
	});

	test("falls back to null command when command is absent", () => {
		const input = ["This action requires approval.", "Continue? yes/no"].join(
			"\n",
		);

		const context = extractApprovalContext(input);
		expect(context).not.toBeNull();
		expect(context?.command).toBeNull();
	});

	test("strips ansi and supports redaction on extracted context", () => {
		const ansiInput =
			"\u001B[36mCommand:\u001B[0m token=sk-abcdefghijklmnopqrstuvwxyz12345";
		const stripped = stripAnsi(ansiInput);
		expect(stripped).toContain("Command:");
		expect(stripped).not.toContain("\u001B[36m");

		const approvalInput = [
			ansiInput,
			"Requires approval.",
			"Allow this command? y/n",
		].join("\n");
		const context = extractApprovalContext(approvalInput);
		expect(context).not.toBeNull();
		const redactedSnippet = redactSecrets(context?.snippet ?? "");
		expect(redactedSnippet).toContain("[REDACTED]");
	});

	test("detects password prompt as secret interaction", () => {
		const input = [
			"git push origin main",
			"Password for 'https://github.com':",
		].join("\n");
		const context = extractInteractionContext(input);
		expect(context).not.toBeNull();
		expect(context?.kind).toBe("password");
		expect(context?.secret).toBeTrue();
	});

	test("detects choice prompt and extracts options", () => {
		const input = [
			"Choose an option:",
			"1) Continue",
			"2) Abort",
			"Enter choice:",
		].join("\n");
		const context = extractInteractionContext(input);
		expect(context).not.toBeNull();
		expect(context?.kind).toBe("choice");
		expect(context?.options).toEqual(["Continue", "Abort"]);
	});

	test("detects generic input prompt", () => {
		const input = "Please type a short commit title:";
		expect(detectInteractionPrompt(input)).toBeTrue();
		const context = extractInteractionContext(input);
		expect(context?.kind).toBe("text");
	});

	test("does not trigger on slash-command list chatter", () => {
		const input = [
			"Includes:",
			"- Discord slash-command bot flows (/new, /ask, /steer, /approve, /updates)",
			"- TypeScript/Bun scaffolding",
			"Use /approve allow:true or /approve allow:false.",
		].join("\n");
		expect(detectInteractionPrompt(input)).toBeFalse();
		expect(extractInteractionContext(input)).toBeNull();
	});
});
