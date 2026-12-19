import { z } from "zod";

/**
 * The list of releases the monorepo publishes (D115, part 11), read by `bivy
 * pin latest` and by the server's daily look. Both only read it: a field they
 * do not know is ignored, since the list only ever gains some.
 */
const releaseSchema = z.looseObject({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  images: z.looseObject({ reconciler: z.string().regex(/^sha256:[0-9a-f]{64}$/) }),
});
const listSchema = z.looseObject({ releases: z.array(releaseSchema) });

export interface PlatformRelease {
  version: string;
  commit: string;
  /** Digest of the reconciler's image, the one that names the whole version. */
  digest: string;
}

/** The owner's monorepo is always called `bivouac`, like its images (`bivouac-reconciler`). */
export const releasesUrl = (owner: string): string => `https://raw.githubusercontent.com/${owner}/bivouac/releases/releases.json`;

/** Positive when `a` is the newer version, both written x.y.z. */
export function compareReleases(a: string, b: string): number {
  const [left, right] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The releases, newest first; throws when the text is not the list. */
export function readReleases(text: string): PlatformRelease[] {
  return listSchema
    .parse(JSON.parse(text))
    .releases.map(({ version, commit, images }) => ({ version, commit, digest: images.reconciler }))
    .sort((a, b) => compareReleases(b.version, a.version));
}

/**
 * The version of Bivouac an instance names: the `image:` line of the
 * top-level `reconciler:` block, read as text. The mark that holds it there
 * is a comment on that line, `# held`: a field would make the instance
 * invalid for every version that does not know it, and `bivy pin` goes back
 * to old ones (D115, part 8). `scripts/next-release.ts` reads it the same way.
 */
export function readVersionLine(platformYml: string): { image: string; held: boolean } | undefined {
  const block = /^reconciler:[ \t]*(?:#.*)?\n((?:[ \t]+.*\n?|[ \t]*\n|#.*\n?)*)/m.exec(platformYml)?.[1];
  const line = /^[ \t]+image:[ \t]*(["']?)([^"'\s#]+)\1[ \t]*(#.*)?$/m.exec(block ?? "");
  return line ? { image: line[2] as string, held: /^#\s*held\b/.test(line[3] ?? "") } : undefined;
}

/** The release to move to, or undefined: nothing newer, held, or a version that is not a release and cannot be compared. */
export function newerRelease(releases: PlatformRelease[], line: { image: string; held: boolean }): PlatformRelease | undefined {
  const newest = releases[0];
  if (!newest || line.held) return undefined;
  const digest = /@(sha256:[0-9a-f]{64})$/.exec(line.image)?.[1];
  const current = releases.find((release) => release.digest === digest)?.version ?? /:v(\d+\.\d+\.\d+)(?:@|$)/.exec(line.image)?.[1];
  return current !== undefined && compareReleases(newest.version, current) > 0 ? newest : undefined;
}
