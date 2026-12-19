// `bivy pin <version|commit>` and `bivy pin latest` (D106, D115 part 8): writes
// the version of Bivouac the platform runs, pinned by the digest of what the
// registry serves, and marks it as held so that updates leave it alone.
// `latest` takes the newest release and the mark away. One version names every
// part: the reconciler's image carries the digests of the others.
import { createHash } from "node:crypto";
import { readReleases, readVersionLine, releasesUrl } from "@bivouacjs/core";
import { failed } from "./say.js";

export class PinError extends Error {}

/** The package that names a version of Bivouac, under the owner already in platform.yml. */
const PACKAGE = "bivouac-reconciler";
/** Read by the server and by the update workflow (`readVersionLine`). */
const HELD = "held by bivy pin";

/**
 * What a tag may point to. CI pushes a multi-architecture index; a plain
 * manifest is taken as imagetools would take it, its own digest then.
 */
const MEDIA_TYPES = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json",
];

/** CI tags each image `sha-<first 7 characters of the commit>` (ci.yml). */
export function tagFor(commit: string): string {
  const bare = commit.trim().toLowerCase().replace(/^sha-/, "");
  if (!/^[0-9a-f]{7,40}$/.test(bare)) {
    throw new PinError(`'${commit}' is not a commit: give its hash (at least 7 characters), as in git log.`);
  }
  return `sha-${bare.slice(0, 7)}`;
}

export interface ImageLine {
  /** Index of the line in the file. */
  index: number;
  /** The image as written, without quotes. */
  value: string;
  /** Owner on GHCR, read from the value. */
  owner: string;
}

const IMAGE_LINE = /^(\s+image:\s*)(["']?)([^"'\s#]+)\2\s*(?:#\s*(.*))?$/;

/**
 * The `image:` line of the top-level `reconciler:` block, found as text: the
 * file is never re-serialized (D48), so comments and layout stay.
 */
export function findImageLine(text: string): ImageLine {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => /^reconciler:\s*(#.*)?$/.test(line));
  if (start === -1) throw new PinError("platform.yml has no reconciler block.");
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index] ?? "";
    if (/^\S/.test(line) && !line.startsWith("#")) break; // the next top-level key
    const match = IMAGE_LINE.exec(line);
    if (!match) continue;
    const value = match[3] ?? "";
    const image = new RegExp(`^ghcr\\.io/([a-z0-9][a-z0-9-]*)/${PACKAGE}[:@]`).exec(value);
    if (!image) {
      throw new PinError(`reconciler.image is '${value}', not ghcr.io/<owner>/${PACKAGE}: bivy pin only moves the platform's own image.`);
    }
    return { index, value, owner: image[1] ?? "" };
  }
  throw new PinError("platform.yml has no reconciler.image line bivy can read (one line, 'image: <value>').");
}

/** The file with only that line changed: its value, and the mark that holds it there. A comment already on it stays. */
export function replaceImage(text: string, line: ImageLine, image: string, held: boolean): string {
  const lines = text.split("\n");
  lines[line.index] = (lines[line.index] ?? "").replace(IMAGE_LINE, (_all, before: string, quote: string, _old: string, comment = "") => {
    const own = String(comment).replace(/^held\b(?: by bivy pin)?[;,]?\s*/, "").trim();
    const words = [...(held ? [HELD] : []), ...(own ? [own] : [])].join("; ");
    return `${before}${quote}${image}${quote}${words ? ` # ${words}` : ""}`;
  });
  return lines.join("\n");
}

type Fetch = typeof globalThis.fetch;

/**
 * An anonymous pull token for a repository on GHCR: the packages are public,
 * so no credential of the owner is ever sent.
 */
async function pullToken(fetch: Fetch, repository: string): Promise<string> {
  const tokenResponse = await fetch(`https://ghcr.io/token?service=ghcr.io&scope=${encodeURIComponent(`repository:${repository}:pull`)}`, { signal: AbortSignal.timeout(30_000) });
  if (!tokenResponse.ok) {
    throw new PinError(`GHCR gives no access to ${repository} (${tokenResponse.status}): the package does not exist, or it is not public.`);
  }
  const body = (await tokenResponse.json()) as { token?: string; access_token?: string };
  const token = body.token ?? body.access_token;
  if (!token) throw new PinError("GHCR answered without a token.");
  return token;
}

/**
 * The digest of what GHCR serves for a tag, hashed here so the digest is the
 * one of the bytes received, and checked against the registry's header.
 * Undefined when the tag does not exist.
 */
async function manifestDigest(fetch: Fetch, token: string, repository: string, tag: string): Promise<string | undefined> {
  const response = await fetch(`https://ghcr.io/v2/${repository}/manifests/${tag}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: MEDIA_TYPES.join(", ") },
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new PinError(`GHCR answered ${response.status} for ghcr.io/${repository}:${tag}.`);
  const type = (response.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";
  if (!MEDIA_TYPES.includes(type)) throw new PinError(`ghcr.io/${repository}:${tag} is not an image (${type || "no media type"}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  const header = response.headers.get("docker-content-digest");
  if (header && header !== digest) {
    throw new PinError(`GHCR says ${header} for ghcr.io/${repository}:${tag}, but what it sent is ${digest}: nothing was changed.`);
  }
  return digest;
}

/** The digest of what GHCR serves for the tag; an error when there is none. */
export async function resolveDigest(fetch: Fetch, owner: string, name: string, tag: string): Promise<string> {
  const repository = `${owner}/${name}`;
  const digest = await manifestDigest(fetch, await pullToken(fetch, repository), repository, tag);
  if (!digest) throw new PinError(`No ${tag} for ghcr.io/${repository}: not a release, or a commit whose image CI has not published (yet).`);
  return digest;
}

/** A release (`npm run release:platform`, D115) has a `v1.0.<n>` tag too, which can be put in order. */
const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
/** Release tags looked at, newest first, before giving up: the one wanted is nearly always the newest. */
const RELEASE_LOOKUPS = 20;

function compareReleases(a: string, b: string): number {
  const left = RELEASE_TAG.exec(a)?.slice(1).map(Number) ?? [];
  const right = RELEASE_TAG.exec(b)?.slice(1).map(Number) ?? [];
  for (let index = 0; index < 3; index++) {
    const difference = (right[index] ?? 0) - (left[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Every tag of a repository on GHCR. */
async function tagsOf(fetch: Fetch, token: string, repository: string): Promise<string[]> {
  const tags: string[] = [];
  let next: string | undefined = `https://ghcr.io/v2/${repository}/tags/list?n=1000`;
  for (let page = 0; next && page < 20; page++) {
    const response: Response = await fetch(next, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new PinError(`GHCR answered ${response.status} for the tags of ghcr.io/${repository}.`);
    tags.push(...(((await response.json()) as { tags?: string[] | null }).tags ?? []));
    const link = /<([^>]+)>\s*;\s*rel="next"/.exec(response.headers.get("link") ?? "")?.[1];
    const following = link ? new URL(link, "https://ghcr.io") : undefined;
    // The pull token only ever goes to GHCR, whatever a page points to.
    if (following && following.origin !== "https://ghcr.io") throw new PinError(`GHCR pointed the next page of tags elsewhere (${following.origin}): nothing was changed.`);
    next = following?.href;
  }
  return tags;
}

/** Every tag of a package, read without any credential (`scripts/release-platform.ts`). */
export async function listTags(fetch: Fetch, owner: string, name: string): Promise<string[]> {
  const repository = `${owner}/${name}`;
  return tagsOf(fetch, await pullToken(fetch, repository), repository);
}

/**
 * The release tag of the same image: the `v<x.y.z>` tag whose digest is the
 * same. Undefined for a commit that is not a release.
 */
export async function findReleaseTag(fetch: Fetch, owner: string, name: string, digest: string): Promise<string | undefined> {
  const repository = `${owner}/${name}`;
  const token = await pullToken(fetch, repository);
  const releases = (await tagsOf(fetch, token, repository)).filter((tag) => RELEASE_TAG.test(tag)).sort(compareReleases).slice(0, RELEASE_LOOKUPS);
  for (const tag of releases) {
    if ((await manifestDigest(fetch, token, repository, tag)) === digest) return tag;
  }
  return undefined;
}

export interface PinDependencies {
  read: () => string;
  write: (text: string) => void;
  fetch: Fetch;
  /** The same checks as bivy validate; 0 when the instance is valid. */
  validate: () => number;
  log: (line: string) => void;
}

/** The version asked for, as it is written: its tag and digest. */
async function wanted(fetch: Fetch, owner: string, target: string): Promise<{ tag: string; digest: string }> {
  if (target === "latest") {
    const response = await fetch(releasesUrl(owner), { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new PinError(`The list of releases answered ${response.status} (${releasesUrl(owner)}): nothing was changed.`);
    let newest;
    try {
      newest = readReleases(await response.text())[0];
    } catch {
      throw new PinError("The list of releases cannot be read: nothing was changed.");
    }
    if (!newest) throw new PinError("No release of Bivouac yet: nothing was changed.");
    return { tag: `v${newest.version}`, digest: newest.digest };
  }
  const version = /^v?(\d+\.\d+\.\d+)$/.exec(target)?.[1];
  if (version) return { tag: `v${version}`, digest: await resolveDigest(fetch, owner, PACKAGE, `v${version}`) };
  const tag = tagFor(target);
  const digest = await resolveDigest(fetch, owner, PACKAGE, tag);
  // Written with its release tag when it has one: the version is then readable.
  return { tag: (await findReleaseTag(fetch, owner, PACKAGE, digest)) ?? tag, digest };
}

/** Finds the digest, writes the line, validates (or puts the file back), and says the way back. */
export async function pin(dependencies: PinDependencies, args: string[]): Promise<number> {
  const { log } = dependencies;
  try {
    const [target, ...more] = args;
    if (!target || more.length > 0) {
      const old = target === "reconciler" || target === "status" ? " One version now names the reconciler and the status page together." : "";
      throw new PinError(`Which version? bivy pin <version> (like 1.0.130), bivy pin <commit>, or bivy pin latest.${old}`);
    }
    const original = dependencies.read();
    const line = findImageLine(original);
    const { tag, digest } = await wanted(dependencies.fetch, line.owner, target);
    const image = `ghcr.io/${line.owner}/${PACKAGE}:${tag}@${digest}`;
    const held = target !== "latest";
    const wasHeld = readVersionLine(original)?.held === true;
    if (image === line.value && held === wasHeld) {
      log(`✓ reconciler.image is already ${image}${held ? ", held there" : ""}: nothing to change.`);
      return 0;
    }
    dependencies.write(replaceImage(original, line, image, held));
    let valid = false;
    try {
      valid = dependencies.validate() === 0;
    } finally {
      if (!valid) dependencies.write(original);
    }
    if (!valid) {
      log(`✗ With the new version the instance is not valid (above): platform.yml is back as it was.`);
      return 1;
    }
    log("");
    log(`✓ reconciler.image in platform.yml:`);
    log(`  was  ${line.value}${wasHeld ? " (held)" : ""}`);
    log(`  now  ${image}${held ? " (held)" : ""}`);
    log("");
    log(held ? "Held: no update, security fixes included, reaches the server until: bivy pin latest" : "The server takes the next versions by itself.");
    log("Nothing is committed or pushed: the server moves once this change is on main.");
    const back = line.value.match(/:(?:v|sha-)([\w.]+)/)?.[1];
    log(`The way back: git checkout platform.yml before the commit; after it, ${!held && back ? `bivy pin ${back}` : "git revert"}.`);
    return 0;
  } catch (error) {
    if (!(error instanceof PinError)) {
      if (error instanceof Error && (error.name === "TimeoutError" || error instanceof TypeError)) {
        log(`✗ GitHub could not be reached (${error.message}): nothing was changed.`);
        return 1;
      }
      throw error;
    }
    log(failed(error.message));
    return 1;
  }
}
