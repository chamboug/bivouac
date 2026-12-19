import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addRelease, changedImages, compareVersions, nextVersion, parseList, readBaseImages, refusal, type Release, type ReleaseList } from "./platform-releases.ts";

const digest = (character: string) => `sha256:${character.repeat(64)}`;
const release = (version: string, over: Partial<Release> = {}): Release => ({
  version,
  commit: "c".repeat(40),
  date: "2026-12-19T10:00:00.000Z",
  images: { reconciler: digest("a"), status: digest("b") },
  ...over,
});

describe("the number of a release", () => {
  it("is above every tag, compared as numbers, whichever registry or repository holds it", () => {
    expect(nextVersion(["v1.0.99", "v1.0.209", "platform-v1.0.100"])).toBe("1.0.210");
    expect(nextVersion(["v1.0.209", "platform-v1.0.210"])).toBe("1.0.211");
  });

  it("ignores every other tag, and starts at 1.0.1", () => {
    expect(nextVersion(["sha-4a764e9", "cli-v1.0.900", "v1.0.12-rc", "v2.0.0", "", "v1.0.3"])).toBe("1.0.4");
    expect(nextVersion([])).toBe("1.0.1");
  });

  it("orders versions as numbers", () => {
    expect(["1.0.9", "1.0.10", "1.1.0"].sort(compareVersions)).toEqual(["1.0.9", "1.0.10", "1.1.0"]);
  });
});

describe("what one release may change", () => {
  const source = readFileSync(join(import.meta.dirname, "../packages/manifest/src/platform.ts"), "utf8");
  const current = readBaseImages(source);

  it("reads the base images of the real platform.ts", () => {
    expect(current.caddy).toMatch(/^caddy:/);
    expect(current.postgres).toMatch(/^postgis\/postgis:/);
    expect(current.pocketId).toMatch(/^ghcr\.io\/pocket-id\/pocket-id:/);
    expect(current.restic).toMatch(/^restic\/restic:/);
    expect(() => readBaseImages("export const PLATFORM_IMAGES = {};")).toThrow(/no caddy image/);
  });

  it("refuses Pocket ID together with Caddy or Postgres, and nothing else", () => {
    const moved = (...names: (keyof typeof current)[]) => changedImages(current, { ...current, ...Object.fromEntries(names.map((name) => [name, "new"])) });
    expect(moved()).toEqual([]);
    expect(refusal(moved())).toBeUndefined();
    expect(refusal(moved("pocketId"))).toBeUndefined();
    expect(refusal(moved("pocketId", "restic"))).toBeUndefined();
    expect(refusal(moved("caddy", "postgres", "restic"))).toBeUndefined();
    expect(refusal(moved("pocketId", "caddy"))).toMatch(/Pocket ID and Caddy both changed/);
    expect(refusal(moved("pocketId", "postgres"))).toMatch(/Pocket ID and Postgres both changed/);
  });
});

describe("releases.json", () => {
  it("puts the newest version first, even when an older one is finished later", () => {
    const list = [release("1.0.9"), release("1.0.11"), release("1.0.10")].reduce(addRelease, { releases: [] } as ReleaseList);
    expect(list.releases.map((entry) => entry.version)).toEqual(["1.0.11", "1.0.10", "1.0.9"]);
  });

  it("keeps what is there, fields it does not know included", () => {
    const list = parseList(JSON.stringify({ channels: ["stable"], releases: [{ ...release("1.0.9"), steppingStone: true }] }));
    expect(addRelease(list, release("1.0.10"))).toEqual({ channels: ["stable"], releases: [release("1.0.10"), { ...release("1.0.9"), steppingStone: true }] });
  });

  it("changes nothing on a rerun, its first date kept", () => {
    const list: ReleaseList = { releases: [release("1.0.9")] };
    expect(addRelease(list, release("1.0.9", { date: "2027-01-01T00:00:00.000Z" }))).toBe(list);
  });

  it("refuses the same version with another commit or other images", () => {
    const list: ReleaseList = { releases: [release("1.0.9")] };
    expect(() => addRelease(list, release("1.0.9", { commit: "d".repeat(40) }))).toThrow(/never changes/);
    expect(() => addRelease(list, release("1.0.9", { images: { reconciler: digest("a"), status: digest("d") } }))).toThrow(/never changes/);
    expect(() => addRelease(list, release("1.0.9", { images: { reconciler: digest("d"), status: digest("b") } }))).toThrow(/never changes/);
  });

  it("refuses a malformed entry or list", () => {
    const list: ReleaseList = { releases: [] };
    expect(() => addRelease(list, release("1.0"))).toThrow(/not a version/);
    expect(() => addRelease(list, release("1.0.1", { commit: "abc1234" }))).toThrow(/not a full commit/);
    expect(() => addRelease(list, release("1.0.1", { images: { reconciler: "", status: digest("b") } }))).toThrow(/not a digest/);
    expect(() => parseList("{}")).toThrow(/not a list/);
    expect(() => parseList('{"releases":[{}]}')).toThrow(/not a list/);
  });

  // As the workflow runs it: plain Node, the values in the environment.
  it("is updated by update-releases.ts, the same bytes on a rerun", () => {
    const folder = mkdtempSync(join(tmpdir(), "bivouac-releases-"));
    try {
      const path = join(folder, "releases.json");
      writeFileSync(path, '{ "releases": [] }\n');
      const { version, commit, images } = release("1.0.210");
      const run = (over: Record<string, string> = {}) =>
        spawnSync(process.execPath, [join(import.meta.dirname, "update-releases.ts"), path], {
          encoding: "utf8",
          env: { PATH: process.env.PATH ?? "", VERSION: version, COMMIT: commit, RECONCILER_DIGEST: images.reconciler, STATUS_DIGEST: images.status, ...over },
        });
      expect(run()).toMatchObject({ status: 0, stdout: "1.0.210 added to the list.\n" });
      const written = readFileSync(path, "utf8");
      expect(JSON.parse(written)).toEqual({ releases: [{ version, commit, date: expect.any(String), images }] });
      expect(run()).toMatchObject({ status: 0, stdout: "1.0.210 is already in the list.\n" });
      expect(run({ STATUS_DIGEST: digest("d") }).status).toBe(1);
      expect(readFileSync(path, "utf8")).toBe(written);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
