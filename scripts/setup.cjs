#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = process.cwd();
const envExamplePath = path.join(repoRoot, ".env.example");
const envPath = path.join(repoRoot, ".env");
const reposExamplePath = path.join(repoRoot, "config", "repos.example.json");
const reposLocalPath = path.join(repoRoot, "config", "repos.local.json");
const repoAllowlistFileValue = "./config/repos.local.json";

function ensureFileExists(filePath, label) {
	if (!fs.existsSync(filePath)) {
		throw new Error(`${label} not found: ${filePath}`);
	}
}

function copyIfMissing(sourcePath, targetPath) {
	if (fs.existsSync(targetPath)) {
		return false;
	}

	fs.copyFileSync(sourcePath, targetPath);
	return true;
}

function upsertEnvLine(content, key, value) {
	const normalized = content.replace(/\r\n/g, "\n");
	const line = `${key}=${value}`;
	const matcher = new RegExp(`^${key}=.*$`, "m");
	if (matcher.test(normalized)) {
		return normalized.replace(matcher, line);
	}

	const needsNewline = normalized.length > 0 && !normalized.endsWith("\n");
	return `${normalized}${needsNewline ? "\n" : ""}${line}\n`;
}

function ensureTrailingNewline(content) {
	return content.endsWith("\n") ? content : `${content}\n`;
}

function main() {
	ensureFileExists(envExamplePath, ".env example file");
	ensureFileExists(reposExamplePath, "Repo allowlist example file");

	const createdEnv = copyIfMissing(envExamplePath, envPath);
	const createdReposLocal = copyIfMissing(reposExamplePath, reposLocalPath);

	let envContent = fs.readFileSync(envPath, "utf-8");
	envContent = upsertEnvLine(envContent, "REPO_ALLOWLIST", "");
	envContent = upsertEnvLine(
		envContent,
		"REPO_ALLOWLIST_FILE",
		repoAllowlistFileValue,
	);
	envContent = ensureTrailingNewline(envContent);
	fs.writeFileSync(envPath, envContent, "utf-8");

	console.log("Setup complete.");
	console.log(
		createdEnv
			? `- Created ${path.relative(repoRoot, envPath)}`
			: `- Updated ${path.relative(repoRoot, envPath)}`,
	);
	console.log(
		createdReposLocal
			? `- Created ${path.relative(repoRoot, reposLocalPath)}`
			: `- Kept existing ${path.relative(repoRoot, reposLocalPath)}`,
	);
	console.log("");
	console.log("Next steps:");
	console.log("- Fill DISCORD_TOKEN and DISCORD_APP_ID in .env");
	console.log("- Add allowed repo paths to config/repos.local.json");
	console.log("- Start the bot with: bun run start");
}

try {
	main();
} catch (error) {
	console.error(
		`Setup failed: ${error instanceof Error ? error.message : String(error)}`,
	);
	process.exit(1);
}
