import { spawn } from "node-pty";

function parseArg(flag) {
	const index = process.argv.indexOf(flag);
	if (index === -1) {
		return null;
	}
	return process.argv[index + 1] ?? null;
}

const cwd = parseArg("--cwd");
const command = parseArg("--cmd");
const argsJson = parseArg("--args-json");

if (!cwd || !command || argsJson === null) {
	console.error(
		"Usage: node scripts/codex-pty-proxy.mjs --cwd <path> --cmd <path> --args-json <json-array>",
	);
	process.exit(2);
}

let args;
try {
	args = JSON.parse(argsJson);
	if (
		!Array.isArray(args) ||
		!args.every((entry) => typeof entry === "string")
	) {
		throw new Error("args-json must be a JSON string array");
	}
} catch (error) {
	console.error(
		`Invalid --args-json: ${error instanceof Error ? error.message : String(error)}`,
	);
	process.exit(2);
}

const pty = spawn(command, args, {
	name: "xterm-256color",
	cols: 120,
	rows: 40,
	cwd,
	env: {
		...process.env,
		TERM: "xterm-256color",
	},
});

pty.onData((data) => {
	process.stdout.write(data);
});

pty.onExit(({ exitCode }) => {
	process.exit(Number.isFinite(exitCode) ? exitCode : 1);
});

process.stdin.on("data", (chunk) => {
	const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
	pty.write(text);
});

const shutdown = (exitCode) => {
	try {
		pty.kill();
	} catch {
		// Ignore cleanup errors during shutdown.
	}
	process.exit(exitCode);
};

process.on("SIGINT", () => shutdown(130));
process.on("SIGTERM", () => shutdown(143));
