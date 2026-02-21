import {
	closeSync,
	mkdirSync,
	openSync,
	readFileSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { loadConfig } from "./config";
import { SessionQueue } from "./core/queue";
import { Runner } from "./core/runner";
import { SessionManager } from "./core/session-manager";
import { Store } from "./db/store";
import { DiscordBot } from "./discord/bot";

function acquireSingleInstanceLock(databasePath: string): () => void {
	const lockPath = join(dirname(databasePath), "orchestrator.lock");
	mkdirSync(dirname(lockPath), { recursive: true });

	const writeLock = () => {
		const fd = openSync(lockPath, "wx");
		try {
			writeFileSync(fd, `${process.pid}\n`, "utf-8");
		} finally {
			closeSync(fd);
		}
	};

	try {
		writeLock();
	} catch (error) {
		const errno = error as NodeJS.ErrnoException;
		if (errno.code !== "EEXIST") {
			throw error;
		}

		const existing = readFileSync(lockPath, "utf-8").trim();
		const existingPid = Number.parseInt(existing, 10);
		if (Number.isFinite(existingPid)) {
			try {
				process.kill(existingPid, 0);
				throw new Error(
					`Another orchestrator process is already running (pid ${existingPid}). Stop it before starting a new one.`,
				);
			} catch (killError) {
				const killErrno = killError as NodeJS.ErrnoException;
				if (killErrno.code && killErrno.code !== "ESRCH") {
					throw killError;
				}
			}
		}

		unlinkSync(lockPath);
		writeLock();
	}

	return () => {
		try {
			unlinkSync(lockPath);
		} catch {
			// Ignore lock release errors.
		}
	};
}

async function main(): Promise<void> {
	const config = loadConfig();
	const releaseLock = acquireSingleInstanceLock(config.databasePath);
	const store = new Store(config.databasePath);
	const queue = new SessionQueue();
	const runner = new Runner({
		command: config.codexCommand,
		args: config.codexArgs,
		approvalPolicy: config.codexApprovalPolicy,
	});
	const sessions = new SessionManager(store, queue, runner, config);
	const recovered = sessions.bootstrap();
	if (recovered > 0) {
		console.log(`Recovered ${recovered} session(s) from a prior run.`);
	}

	const bot = new DiscordBot(config, sessions);
	try {
		await bot.start();
	} catch (error) {
		releaseLock();
		throw error;
	}

	let shuttingDown = false;
	const shutdown = () => {
		if (shuttingDown) {
			return;
		}
		shuttingDown = true;
		bot.stop();
		store.close();
		releaseLock();
		process.exit(0);
	};

	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
}

main().catch((error) => {
	console.error("Fatal startup error", error);
	process.exit(1);
});
