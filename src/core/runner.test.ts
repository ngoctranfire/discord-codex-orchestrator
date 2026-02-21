import { describe, expect, test } from "bun:test";
import type { InteractionContext } from "./approval-context";
import { Runner } from "./runner";

function buildInteraction(
	kind: InteractionContext["kind"],
): InteractionContext {
	return {
		kind,
		prompt: "Allow this command to continue? (y/n)",
		reason: "Allow this command to continue? (y/n)",
		command: "git push",
		options: ["yes", "no"],
		snippet: "Allow this command to continue? (y/n)",
		trigger: "Allow this command to continue? (y/n)",
		secret: false,
	};
}

describe("Runner interaction state", () => {
	test("keeps pending state for submit:false and clears state on submit:true", () => {
		const runner = new Runner({
			command: "codex",
			args: [],
			approvalPolicy: "on-request",
		});
		const writes: string[] = [];
		const active = {
			startedAt: Date.now(),
			output: "",
			interactionBuffer: "Allow this command to continue? (y/n)",
			timeoutId: setTimeout(() => undefined, 60_000),
			timedOut: false,
			cancelled: false,
			awaitingInput: true,
			lastInteractionSignature:
				"approval|Allow this command to continue? (y/n)|yes|no|git push",
			pendingInteraction: buildInteraction("approval"),
			process: {
				stdin: {
					write: (chunk: string) => {
						writes.push(chunk);
					},
				},
			} as unknown as Bun.Subprocess,
			resolve: () => undefined,
			reject: () => undefined,
		};

		const processes = (
			runner as unknown as {
				sessionProcesses: Map<
					string,
					{ runnerId: string; active: typeof active }
				>;
			}
		).sessionProcesses;
		processes.set("session-1", { runnerId: "runner-1", active });

		runner.respondToInteraction("session-1", "chunk", false);
		expect(writes).toEqual(["chunk"]);
		expect(active.awaitingInput).toBeTrue();
		expect(active.pendingInteraction).not.toBeNull();
		expect(active.lastInteractionSignature).not.toBeNull();
		expect(active.interactionBuffer).toBe(
			"Allow this command to continue? (y/n)",
		);

		runner.respondToInteraction("session-1", "final", true);
		expect(writes).toEqual(["chunk", "final\n"]);
		expect(active.awaitingInput).toBeFalse();
		expect(active.pendingInteraction).toBeNull();
		expect(active.lastInteractionSignature).toBeNull();
		expect(active.interactionBuffer).toBe("");

		clearTimeout(active.timeoutId);
	});
});
