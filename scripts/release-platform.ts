// Cuts a release of the platform, the version servers take by themselves (D115):
//   npm run release:platform -- [<commit>]
// Nothing is built: the commit's images, published by CI once its tests
// passed, get the next `v1.0.<n>` tag, and the release joins the list servers
// read. The script checks the commit, says what will go out, and tags it
// `platform-v1.0.<n>`. It pushes nothing: pushing the tag starts
// .github/workflows/release-platform.yml, which does the rest.

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { listTags, PinError, resolveDigest, tagFor } from "../packages/bivy/dist/pin.js";
import { changedImages, highestPatch, nextVersion, parseList, readBaseImages, refusal } from "./platform-releases.ts";

const root = join(import.meta.dirname, "..");
const PLATFORM = "packages/manifest/src/platform.ts";
const PACKAGES = ["bivouac-reconciler", "bivouac-status"] as const;
const LIST_BRANCH = "refs/heads/releases";

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function tryGit(...args: string[]): string | undefined {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

function git(...args: string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) fail(`git ${args.join(" ")}\n${result.stderr}`);
  return result.stdout.trimEnd();
}

const isAncestor = (older: string, newer: string) => tryGit("merge-base", "--is-ancestor", older, newer) !== undefined;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length > 1 || args[0]?.startsWith("-")) fail("usage: npm run release:platform -- [<commit>]");

  if (git("branch", "--show-current") !== "main") fail("releases are cut on main");
  if (git("status", "--porcelain", "--untracked-files=no") !== "") fail("tracked files have changes: commit or set them aside first");
  git("fetch", "--quiet", "origin", "main");
  if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main")) fail("main is not the same as origin/main: pull or push first");

  const commit = tryGit("rev-parse", "--verify", "--quiet", `${args[0] ?? "HEAD"}^{commit}`) ?? fail(`'${args[0]}' is not a commit`);
  if (!isAncestor(commit, "origin/main")) fail(`${commit} is not on main`);

  const origin = git("remote", "get-url", "origin");
  const owner = /github\.com[:/]([a-z0-9-]+)\//i.exec(origin)?.[1]?.toLowerCase() ?? fail(`origin is not a GitHub repository: ${origin}`);

  // Both images exist only once CI has passed on that very commit.
  for (const name of PACKAGES) await resolveDigest(fetch, owner, name, tagFor(commit));

  // The list is the reference: a tag whose workflow failed released nothing.
  const published = git("ls-remote", "origin", LIST_BRANCH) !== "";
  if (published) git("fetch", "--quiet", "origin", LIST_BRANCH);
  const releases = published ? parseList(git("show", "FETCH_HEAD:releases.json")).releases : [];

  const imageTags = (await Promise.all(PACKAGES.map((name) => listTags(fetch, owner, name)))).flat();
  const gitTags = [
    ...git("tag", "--list", "platform-v*").split("\n"),
    ...git("ls-remote", "--tags", "--refs", "origin", "platform-v*").split("\n").map((line) => line.replace(/^.*refs\/tags\//, "")),
  ];
  const version = nextVersion([...imageTags, ...gitTags, ...releases.map((release) => `v${release.version}`)]);

  const last = releases[0];
  const previous = last ? { version: last.version, commit: last.commit } : await lastBeforeTheList(owner, imageTags, commit);
  if (!isAncestor(previous.commit, commit)) fail(`${commit} is older than the last release, ${previous.version} (${previous.commit})`);
  if (previous.commit === commit) fail(`${commit} is already released, as ${previous.version}`);
  const unfinished = highestPatch(gitTags);
  if (unfinished !== undefined && `1.0.${unfinished}` !== last?.version) {
    console.log(`! platform-v1.0.${unfinished} exists but is not in the list: not pushed, or its workflow is running or has failed.\n`);
  }

  const before = readBaseImages(git("show", `${previous.commit}:${PLATFORM}`));
  const after = readBaseImages(git("show", `${commit}:${PLATFORM}`));
  const changed = changedImages(before, after);

  console.log(`Bivouac ${version}, commit ${commit}\nSince ${previous.version}, commit ${previous.commit}\n`);
  console.log(changed.length === 0 ? "Base images: no change" : "Base images:");
  for (const name of changed) console.log(`  ${before[name]}\n  → ${after[name]}`);
  console.log(`\nCommits:\n${git("log", "--format=  %h %s", `${previous.commit}..${commit}`)}\n`);

  const reason = refusal(changed);
  if (reason) {
    console.error(`✗ ${reason}.\n  Release an earlier commit first, one that has only one of the two changes. If a single commit made both, put one back on main, release, then make it again. Commits that touched the base images' file:`);
    console.error(git("log", "--format=  %h %s", `${previous.commit}..${commit}`, "--", PLATFORM));
    process.exit(1);
  }

  const tag = `platform-v${version}`;
  git("tag", "--annotate", tag, "--message", `Bivouac ${version}`, commit);
  console.log(`✓ ${tag}: tagged. To release it to every server, push it:\n  git push origin ${tag}`);
}

/**
 * For the first release only, when there is no list yet: the newest `v1.0.<n>`
 * image CI published by itself (D109), and the commit whose image it is.
 */
async function lastBeforeTheList(owner: string, tags: string[], commit: string): Promise<{ version: string; commit: string }> {
  const name = PACKAGES[0];
  const patch = highestPatch(tags.filter((tag) => tag.startsWith("v")));
  if (patch === undefined) fail("no earlier version to compare with");
  const digest = await resolveDigest(fetch, owner, name, `v1.0.${patch}`);
  const known = new Set(tags);
  for (const candidate of git("rev-list", "--max-count=200", "origin/main").split("\n")) {
    const tag = tagFor(candidate);
    if (known.has(tag) && (await resolveDigest(fetch, owner, name, tag)) === digest) return { version: `1.0.${patch}`, commit: candidate };
  }
  return fail(`no commit of main found for v1.0.${patch}, the last version published before ${commit}`);
}

try {
  await main();
} catch (error) {
  if (error instanceof PinError) fail(error.message);
  throw error;
}
