// The rules of a platform release (D115, part 11), without any input or
// output: used by `release-platform.ts` on the Mac and by `update-releases.ts`
// in CI, where no package is installed. So: no import, and only the syntax
// Node runs as is.

/** One entry of releases.json. Servers of any age read it: fields are added, never removed or renamed. */
export interface Release {
  version: string;
  commit: string;
  date: string;
  images: { reconciler: string; status: string };
}

export interface ReleaseList {
  releases: Release[];
}

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const COMMIT = /^[0-9a-f]{40}$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;

/** Positive when `a` is the newer version. */
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The highest `n` among tags written `v1.0.<n>` or `platform-v1.0.<n>`; undefined when there is none. */
export function highestPatch(tags: string[]): number | undefined {
  const numbers = tags.flatMap((tag) => /^(?:platform-)?v1\.0\.(\d+)$/.exec(tag)?.[1] ?? []).map(Number);
  return numbers.length === 0 ? undefined : Math.max(...numbers);
}

/**
 * The next version, above every tag ever given. Always `1.0.<n>`: instances
 * merge only patch steps by themselves (template/renovate.json).
 */
export function nextVersion(tags: string[]): string {
  return `1.0.${(highestPatch(tags) ?? 0) + 1}`;
}

/** The base images pinned in packages/manifest/src/platform.ts, read as text at any commit. */
export type BaseImages = Record<"caddy" | "postgres" | "pocketId" | "restic", string>;

export function readBaseImages(source: string): BaseImages {
  const read = (name: string): string => {
    const value = new RegExp(`^  ${name}: "([^"]+@sha256:[0-9a-f]{64})",$`, "m").exec(source)?.[1];
    if (!value) throw new Error(`no ${name} image found in platform.ts: has its layout changed?`);
    return value;
  };
  return { caddy: read("caddy"), postgres: read("postgres"), pocketId: read("pocketId"), restic: read("restic") };
}

export function changedImages(before: BaseImages, after: BaseImages): (keyof BaseImages)[] {
  return (Object.keys(after) as (keyof BaseImages)[]).filter((name) => before[name] !== after[name]);
}

/**
 * Why these changes cannot go out in one release; undefined when they can.
 * A server goes back by itself when a new Caddy or Postgres does not start
 * (D109). If the same release had moved Pocket ID, going back would put the
 * old Pocket ID in front of a database the new one has migrated.
 */
export function refusal(changed: (keyof BaseImages)[]): string | undefined {
  if (!changed.includes("pocketId")) return undefined;
  const others = changed.filter((name) => name === "caddy" || name === "postgres");
  if (others.length === 0) return undefined;
  const names = others.map((name) => (name === "caddy" ? "Caddy" : "Postgres")).join(" and ");
  return `Pocket ID and ${names} both changed since the last release: going back for ${names} would leave the old Pocket ID in front of a migrated database`;
}

/** Reads releases.json, and refuses anything that is not the list: it is never started again from nothing. */
export function parseList(text: string): ReleaseList {
  const list = JSON.parse(text) as ReleaseList;
  if (!Array.isArray(list?.releases) || !list.releases.every((release) => VERSION.test(release?.version))) {
    throw new Error("releases.json is not a list of releases");
  }
  return list;
}

/**
 * The list with this release, newest version first. Entries already there are
 * kept whole, unknown fields included. The same release again changes nothing
 * (a rerun); the same version for something else is refused.
 */
export function addRelease(list: ReleaseList, release: Release): ReleaseList {
  if (!VERSION.test(release.version)) throw new Error(`'${release.version}' is not a version`);
  if (!COMMIT.test(release.commit)) throw new Error(`'${release.commit}' is not a full commit hash`);
  if (Number.isNaN(Date.parse(release.date))) throw new Error(`'${release.date}' is not a date`);
  for (const digest of [release.images.reconciler, release.images.status]) {
    if (!DIGEST.test(digest)) throw new Error(`'${digest}' is not a digest`);
  }
  const existing = list.releases.find((entry) => entry.version === release.version);
  if (existing) {
    const same =
      existing.commit === release.commit &&
      existing.images.reconciler === release.images.reconciler &&
      existing.images.status === release.images.status;
    if (!same) throw new Error(`${release.version} is already released with another commit or other images: a version never changes`);
    return list;
  }
  return { ...list, releases: [...list.releases, release].sort((a, b) => compareVersions(b.version, a.version)) };
}
