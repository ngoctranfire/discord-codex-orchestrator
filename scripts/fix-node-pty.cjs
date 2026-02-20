#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

function setExecutable(filePath) {
	try {
		if (!fs.existsSync(filePath)) {
			return false;
		}
		fs.chmodSync(filePath, 0o755);
		return true;
	} catch {
		return false;
	}
}

const repoRoot = process.cwd();
const prebuildsDir = path.join(
	repoRoot,
	"node_modules",
	"node-pty",
	"prebuilds",
);
const targets = [
	`${process.platform}-${process.arch}`,
	"darwin-arm64",
	"darwin-x64",
].map((plat) => path.join(prebuildsDir, plat, "spawn-helper"));

let updated = 0;
for (const target of targets) {
	if (setExecutable(target)) {
		updated += 1;
	}
}

if (updated > 0) {
	console.log(`node-pty spawn-helper executable bits fixed (${updated})`);
}
