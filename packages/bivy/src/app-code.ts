import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * What runbook section 13 looks at in an app's code, for the verdict of
 * `bivy rebuild --test` (D115, part 6): the shared layers, Nuxt, and the
 * advisories of `npm audit`, at the commit the app's image was built from.
 *
 * It reads with this computer's own Git access, like a `git clone` by hand,
 * so nothing is asked for. Only three files are read and nothing of the app
 * is ever run. npm's registry receives the names and versions of the
 * packages, as at each `npm install`.
 */

export interface CommandResult {
  status: number;
  stdout: string;
  stderr: string;
}
export type Run = (command: string, args: string[], cwd?: string) => CommandResult;

export const runHere: Run = (command, args, cwd) => {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
    ...(cwd === undefined ? {} : { cwd }),
    // Never a question in the middle of a test: no access reads as "could not look".
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: `${process.env.GIT_SSH_COMMAND ?? "ssh"} -o BatchMode=yes` },
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr || (result.error?.message ?? "") };
};

/** What is worth a person's look, one sentence each; empty when all is up to date. */
export interface CodeReport {
  toJudge: string[];
}

const IMAGE = /^ghcr\.io\/([a-z0-9-]+)\/([a-z0-9._-]+):sha-([0-9a-f]{7,40})(@sha256:[0-9a-f]{64})?$/;

/** The app's repository and commit, from its image's name: the template's CI names the image after both (D19). */
export function sourceOf(image: string): { repository: string; commit: string } | undefined {
  const match = IMAGE.exec(image);
  return match ? { repository: `${match[1]}/${match[2]}`, commit: match[3] as string } : undefined;
}

const numbers = (version: string) => version.split(".").map(Number);

/** Positive when `a` is the newer version, both written x.y.z. */
export function compare(a: string, b: string): number {
  const [x, y] = [numbers(a), numbers(b)];
  for (let index = 0; index < 3; index++) {
    const difference = (x[index] ?? 0) - (y[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The commit of each `app-layers-v<x.y.z>` release, from `git ls-remote --tags`: an annotated tag's `^{}` line wins. */
export function layerReleases(lsRemote: string): { version: string; commit: string }[] {
  const found = new Map<string, string>();
  for (const line of lsRemote.split("\n")) {
    const match = /^([0-9a-f]{40})\trefs\/tags\/app-layers-v(\d+\.\d+\.\d+)(\^\{\})?$/.exec(line);
    if (match && (match[3] || !found.has(match[2] as string))) found.set(match[2] as string, match[1] as string);
  }
  return [...found].map(([version, commit]) => ({ version, commit })).sort((a, b) => compare(b.version, a.version));
}

/** High and critical advisories of `npm audit --json`, as "package (severity)"; undefined when it is not a report. */
export function seriousAdvisories(json: string): string[] | undefined {
  try {
    const report = JSON.parse(json) as { vulnerabilities?: Record<string, { name: string; severity: string }> };
    if (!report.vulnerabilities) return undefined;
    return Object.values(report.vulnerabilities)
      .filter((entry) => entry.severity === "high" || entry.severity === "critical")
      .map((entry) => `${entry.name} (${entry.severity})`)
      .sort();
  } catch {
    return undefined;
  }
}

/** Remembers what is the same for every app, so it is asked once per test. */
export function codeReader(run: Run = runHere): (image: string) => CodeReport {
  const asked = new Map<string, CommandResult>();
  const once = (command: string, args: string[]): CommandResult => {
    const key = [command, ...args].join(" ");
    const result = asked.get(key) ?? run(command, args);
    asked.set(key, result);
    return result;
  };

  return (image) => {
    const source = sourceOf(image);
    if (!source) return { toJudge: ["its image does not say which repository and commit it was built from: its code was not looked at"] };
    const dir = mkdtempSync(join(tmpdir(), "bivy-app-"));
    try {
      // The history alone, then the three files: not the app's whole content.
      const clone = run("git", ["clone", "--quiet", "--bare", "--filter=blob:none", `git@github.com:${source.repository}.git`, join(dir, "repo")]);
      if (clone.status !== 0) return { toJudge: [`${source.repository} could not be read from this computer: its code was not looked at`] };
      const read = (file: string) => {
        const shown = run("git", ["-C", join(dir, "repo"), "show", `${source.commit}:${file}`]);
        return shown.status === 0 ? shown.stdout : undefined;
      };
      return { toJudge: [...layers(read("nuxt.config.ts"), once), ...packages(read("package.json"), read("package-lock.json"), dir, run, once)] };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

function layers(config: string | undefined, once: (command: string, args: string[]) => CommandResult): string[] {
  // An app built on something else than the template has no layer to follow.
  const from = /github:([A-Za-z0-9-]+\/[A-Za-z0-9._-]+)\/app-layers\//.exec(config ?? "")?.[1];
  if (!from) return [];
  const commit = /\b([0-9a-f]{40})\b/.exec(config ?? "")?.[1];
  const tags = once("git", ["ls-remote", "--tags", `https://github.com/${from}.git`, "app-layers-v*"]);
  const releases = layerReleases(tags.stdout);
  const newest = releases[0];
  if (tags.status !== 0 || !newest) return ["the releases of the shared layers could not be read"];
  if (commit === newest.commit) return [];
  const own = releases.find((release) => release.commit === commit);
  return [`its shared layers are ${own ? `at ${own.version}` : "not at a release"}, the newest is ${newest.version}`];
}

function packages(manifest: string | undefined, lock: string | undefined, dir: string, run: Run, once: (command: string, args: string[]) => CommandResult): string[] {
  if (!manifest || !lock) return ["no package-lock.json: its packages were not looked at"];
  const toJudge: string[] = [];
  const nuxt = (JSON.parse(lock) as { packages?: Record<string, { version?: string }> }).packages?.["node_modules/nuxt"]?.version;
  if (nuxt) {
    const newest = once("npm", ["view", "nuxt", "version"]);
    const version = newest.stdout.trim();
    if (newest.status !== 0 || !/^\d+\.\d+\.\d+$/.test(version)) toJudge.push("the newest Nuxt could not be read from npm");
    else if (compare(version, nuxt) > 0) toJudge.push(`Nuxt is ${nuxt}, the newest is ${version}`);
  }
  // Those two files only, in a folder of their own: an app's .npmrc is never read.
  const alone = mkdtempSync(join(dir, "audit-"));
  writeFileSync(join(alone, "package.json"), manifest);
  writeFileSync(join(alone, "package-lock.json"), lock);
  // It exits with 1 when it finds something: what it printed decides.
  const serious = seriousAdvisories(run("npm", ["audit", "--package-lock-only", "--omit=dev", "--json"], alone).stdout);
  if (!serious) toJudge.push("npm audit gave no report");
  else if (serious.length > 0) toJudge.push(`npm audit reports ${serious.length} high or critical: ${serious.slice(0, 5).join(", ")}${serious.length > 5 ? ", …" : ""}`);
  return toJudge;
}
