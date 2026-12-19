import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { POCKET_ID_RESTORE, markInterrupted } from "./lock.js";
import { UPGRADE_FILE, isOlder, upgradeCutShort, upgradeHint, upgradeNeeded, type UpgradeRecord } from "./pocket-id-upgrade.js";
import { parsePocketIdRestoreArgs, preUpgradeSnapshot } from "./restore-pocket-id.js";

const V2 = `ghcr.io/pocket-id/pocket-id:v2.19.2@sha256:${"a".repeat(64)}`;
const V2_REBUILT = `ghcr.io/pocket-id/pocket-id:v2.19.2@sha256:${"b".repeat(64)}`;
const V3 = `ghcr.io/pocket-id/pocket-id:v3.0.1@sha256:${"c".repeat(64)}`;
const record = (step: UpgradeRecord["step"], from = V2, to = V3): UpgradeRecord => ({ from, to, startedAt: 1, step });

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

// The upgrade itself runs on the miniature platform, where a new Pocket ID really fails (e2e, k3).
describe("when Pocket ID needs a copy first (D115, part 5)", () => {
  it("does for any other image, not for the same one or on a new server", () => {
    expect(upgradeNeeded(V2, V3, undefined)).toBe(true);
    expect(upgradeNeeded(V2, V2_REBUILT, undefined)).toBe(true);
    expect(upgradeNeeded(V2, V2, undefined)).toBe(false);
    expect(upgradeNeeded(undefined, V3, undefined)).toBe(false);
  });

  it("does not for an earlier version: a person is going back, and an undo would fight them", () => {
    expect(isOlder(V2, V3)).toBe(true);
    expect(isOlder(V3, V2)).toBe(false);
    expect(isOlder("pocket-id:v2.9.0", "pocket-id:v2.19.2")).toBe(true);
    expect(isOlder("pocket-id:latest", V3)).toBe(false);
    expect(upgradeNeeded(V3, V2, record("done"))).toBe(false);
  });

  it("carries on with one cut short, on the version that started it only", () => {
    expect(upgradeNeeded(V3, V3, record("started"))).toBe(true);
    expect(upgradeNeeded(undefined, V3, record("restoring"))).toBe(true);
    expect(upgradeNeeded(undefined, V2, record("restoring"))).toBe(false);
    expect(upgradeNeeded(V3, V3, record("done"))).toBe(false);

    const root = mkdtempSync(join(tmpdir(), "bivouac-upgrade-"));
    roots.push(root);
    mkdirSync(dirname(join(root, UPGRADE_FILE)), { recursive: true });
    writeFileSync(join(root, UPGRADE_FILE), JSON.stringify(record("restoring")));
    expect(upgradeCutShort(root, V3)).toBe(false);
    markInterrupted(root, POCKET_ID_RESTORE, 1);
    expect(upgradeCutShort(root, V3)).toBe(true);
    expect(upgradeCutShort(root, V2)).toBe(false);
  });

  it("gives the command that goes back, only when an upgrade may be the cause", () => {
    expect(upgradeHint(V2, undefined)).toBe("");
    expect(upgradeHint(V2, record("undone"))).toBe("");
    expect(upgradeHint(V2, record("done"))).toMatch(/moved to v3\.0\.1, which v2\.19\.2 may refuse.*bivy restore pocket-id --pre-upgrade/);
    expect(upgradeHint(V3, record("done"))).toMatch(/upgrade from v2\.19\.2.*bivy pin.*bivy restore pocket-id --pre-upgrade/);
  });

  it("restores the latest copy from before an upgrade when asked", () => {
    expect(parsePocketIdRestoreArgs(["--pre-upgrade", "--yes"])).toEqual({ list: false, yes: true, preUpgrade: true });
    expect(() => parsePocketIdRestoreArgs(["--pre-upgrade", "--snapshot", "0123abcd"])).toThrow(/without --snapshot/);
    const copy = (short_id: string, time: string, ...tags: string[]) => ({ id: short_id, short_id, time, tags });
    const copies = [
      copy("00000001", "2027-01-01T02:00:00Z", "nightly"),
      copy("00000003", "2027-02-01T10:00:00Z", "pre-upgrade", "platform:pocket-id"),
      copy("00000002", "2027-01-01T10:00:00Z", "pre-upgrade", "platform:pocket-id"),
      copy("00000004", "2027-03-01T10:00:00Z", "pre-restore", "platform:pocket-id"),
    ];
    expect(preUpgradeSnapshot(copies).short_id).toBe("00000003");
    expect(() => preUpgradeSnapshot(copies.slice(0, 1))).toThrow(/no copy from before an upgrade/);
  });
});
