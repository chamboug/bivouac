// Cuts a release of bivy (D111):
//   npm run release -- patch|minor|major
// Semantic versioning: major for a command or flag removed or changing
// meaning, a higher minimum Node, or a bivy that needs a newer reconciler on
// the server; minor for a new command or flag; patch for a fix nobody sees.
// @bivouacjs/cli and @bivouacjs/core always share one number, and the
// reconciler follows core's. The script writes the number, refreshes the
// lockfile, commits and tags `cli-v<x.y.z>` (npm version tags nothing inside
// workspaces, verified with npm 11.20). It pushes nothing: pushing the tag
// starts .github/workflows/publish.yml, which publishes to npm.

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const CLI = join(root, "packages/bivy/package.json");
const CORE = join(root, "packages/manifest/package.json");
const RECONCILER = join(root, "packages/reconciler/package.json");

function run(command: string, args: string[]): string {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) {
    console.error(`✗ ${command} ${args.join(" ")}\n${result.stderr}`);
    process.exit(1);
  }
  return result.stdout.trim();
}

const step = process.argv[2];
if (step !== "patch" && step !== "minor" && step !== "major") {
  console.error("usage: npm run release -- patch|minor|major");
  process.exit(1);
}

// Only on main, with no change to a tracked file: the release commit holds
// the version numbers alone (the checkout may be shared, D4).
if (run("git", ["branch", "--show-current"]) !== "main") {
  console.error("✗ releases are cut on main");
  process.exit(1);
}
if (run("git", ["status", "--porcelain", "--untracked-files=no"]) !== "") {
  console.error("✗ tracked files have changes: commit or set them aside first");
  process.exit(1);
}

const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Record<string, any>;
const write = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

const cli = read(CLI);
const core = read(CORE);
const reconciler = read(RECONCILER);
if (cli.version !== core.version) {
  console.error(`✗ cli is ${cli.version} and core ${core.version}: they must share one number`);
  process.exit(1);
}
const [major, minor, patch] = String(cli.version).split(".").map(Number) as [number, number, number];
const version = step === "major" ? `${major + 1}.0.0` : step === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
const tag = `cli-v${version}`;
if (run("git", ["tag", "--list", tag]) !== "") {
  console.error(`✗ ${tag} exists already`);
  process.exit(1);
}

cli.version = version;
core.version = version;
cli.dependencies["@bivouacjs/core"] = version;
reconciler.dependencies["@bivouacjs/core"] = version;
write(CLI, cli);
write(CORE, core);
write(RECONCILER, reconciler);
run("npm", ["install", "--package-lock-only", "--ignore-scripts"]);

run("git", ["add", CLI, CORE, RECONCILER, join(root, "package-lock.json")]);
run("git", ["commit", "--quiet", "--message", `bivy ${version}`]);
run("git", ["tag", "--annotate", tag, "--message", `bivy ${version}`]);
console.log(`✓ ${tag}: committed and tagged. To publish to npm, push both:\n  git push origin main ${tag}`);
