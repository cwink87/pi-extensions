import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

interface PackageJson {
	version?: unknown;
	pi?: {
		extensions?: unknown;
	};
}

function readManifest(): string[] {
	const packageJson = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as PackageJson;
	const extensions = packageJson.pi?.extensions;
	assert.ok(Array.isArray(extensions), "package.json pi.extensions must be an array");
	assert.ok(
		extensions.every((entry): entry is string => typeof entry === "string"),
		"package.json pi.extensions must contain only strings",
	);
	return extensions;
}

function normalizeManifestPath(entry: string): string {
	return entry.replaceAll("\\", "/").replace(/^\.\//, "");
}

function listExtensionFiles(directory: string): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		const fullPath = join(directory, entry.name);
		if (entry.isDirectory()) {
			files.push(...listExtensionFiles(fullPath));
		} else if (entry.isFile() && entry.name.endsWith(".ts")) {
			files.push(relative(repoRoot, fullPath).split(sep).join("/"));
		}
	}
	return files;
}

describe("package manifest", () => {
	it("lists unique extension paths that exist", () => {
		const extensions = readManifest();
		const normalized = extensions.map(normalizeManifestPath);

		assert.equal(new Set(normalized).size, normalized.length, "pi.extensions contains duplicate paths");
		for (const [index, entry] of extensions.entries()) {
			const path = normalized[index];
			assert.ok(path, `invalid manifest entry: ${entry}`);
			assert.ok(existsSync(join(repoRoot, path)), `pi.extensions entry does not exist: ${entry}`);
		}
	});

	it("registers every TypeScript file under extensions/", () => {
		const registered = new Set(readManifest().map(normalizeManifestPath));
		const files = listExtensionFiles(join(repoRoot, "extensions"));

		for (const file of files) {
			assert.ok(
				registered.has(file),
				`extension file is missing from package.json pi.extensions: ./${file}`,
			);
		}
	});

	it("defines verification scripts and a pre-push hook", () => {
		const packageJson = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
			scripts?: Record<string, unknown>;
		};
		const scripts = packageJson.scripts ?? {};
		assert.equal(scripts.verify, "npm run check && npm run smoke");
		assert.equal(scripts["verify:full"], "npm run check && npm run smoke && npm run eval");
		assert.equal(scripts["release:check"], "npm run verify && npm run eval -- --runs 3");

		const hookPath = join(repoRoot, ".githooks", "pre-push");
		assert.ok(existsSync(hookPath), "missing .githooks/pre-push");
		assert.match(readFileSync(hookPath, "utf8"), /npm run verify/);
	});

	it("keeps package version and changelog in sync", () => {
		const packageJson = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as PackageJson;
		const changelog = readFileSync(join(repoRoot, "CHANGELOG.md"), "utf8");
		const headings = [...changelog.matchAll(/^## \[([^\]]+)\]/gm)].map((match) => match[1]);

		assert.equal(typeof packageJson.version, "string");
		assert.ok(headings.length > 0, "CHANGELOG.md must contain a version heading");
		assert.equal(headings[0], packageJson.version);
	});
});
