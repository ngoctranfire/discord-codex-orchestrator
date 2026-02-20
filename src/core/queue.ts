export class SessionQueue {
	private readonly chains = new Map<string, Promise<unknown>>();

	enqueue<T>(sessionId: string, task: () => Promise<T>): Promise<T> {
		const previous = this.chains.get(sessionId) ?? Promise.resolve();
		const nextTask = previous.catch(() => undefined).then(task);
		this.chains.set(
			sessionId,
			nextTask.finally(() => {
				if (this.chains.get(sessionId) === nextTask) {
					this.chains.delete(sessionId);
				}
			}),
		);
		return nextTask;
	}
}
