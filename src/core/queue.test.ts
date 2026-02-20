import { describe, expect, test } from "bun:test";
import { SessionQueue } from "./queue";

describe("SessionQueue", () => {
	test("serializes work for the same session", async () => {
		const queue = new SessionQueue();
		const events: string[] = [];

		const first = queue.enqueue("s1", async () => {
			events.push("first:start");
			await Bun.sleep(20);
			events.push("first:end");
			return 1;
		});

		const second = queue.enqueue("s1", async () => {
			events.push("second:start");
			events.push("second:end");
			return 2;
		});

		const result = await Promise.all([first, second]);
		expect(result).toEqual([1, 2]);
		expect(events).toEqual([
			"first:start",
			"first:end",
			"second:start",
			"second:end",
		]);
	});
});
