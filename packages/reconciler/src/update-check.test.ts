import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appManifestSchema } from "@bivouacjs/core";
import type { Runtime } from "./base.js";
import { WATCH_MS, brokenByUpdate, recordHealthBefore } from "./update-check.js";

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

const app = (name: string) => appManifestSchema.parse({ name, image: `ghcr.io/example/${name}:sha-abc1234`, auth: "public" });
const apps = [app("one"), app("two"), app("down")];
const IMAGE = "ghcr.io/example/bivouac-reconciler:v1.0.200";

function setup() {
  const stateDir = mkdtempSync(join(tmpdir(), "bivouac-update-check-"));
  roots.push(stateDir);
  const runtime = { stateDir, pausedApps: new Set<string>(), docker: { inspectContainer: async () => ({ State: { Running: true } }) } } as unknown as Runtime;
  const sick = new Set(["down"]);
  const check = async (_container: string, entry: { name: string }) => (sick.has(entry.name) ? "answering HTTP 500" : true as const);
  return { runtime, sick, check };
}

describe("the apps after an update of the platform (D115, part 6)", () => {
  it("reports only what was healthy before, for as long as it fails", async () => {
    const { runtime, sick, check } = setup();
    expect(await brokenByUpdate(runtime, apps, 0, check)).toEqual([]);
    await recordHealthBefore(runtime, IMAGE, apps, 0, check);
    expect(await brokenByUpdate(runtime, apps, 1, check)).toEqual([]);
    sick.add("one");
    expect(await brokenByUpdate(runtime, apps, 1, check)).toEqual([{ app: "one", message: expect.stringMatching(/v1\.0\.200, and is not since: answering HTTP 500/) }]);
    // A second start of the same version keeps what was seen before the first.
    await recordHealthBefore(runtime, IMAGE, apps, 2, check);
    expect(await brokenByUpdate(runtime, apps, WATCH_MS + 1, check)).toHaveLength(1);
    // Past the watch, the others may stop for their own reasons.
    sick.add("two");
    expect((await brokenByUpdate(runtime, apps, WATCH_MS + 2, check)).map((entry) => entry.app)).toEqual(["one"]);
    sick.delete("one");
    expect(await brokenByUpdate(runtime, apps, WATCH_MS + 3, check)).toEqual([]);
    sick.add("one");
    expect(await brokenByUpdate(runtime, apps, WATCH_MS + 4, check)).toEqual([]);
  });

  it("leaves alone an app stopped by its backup, or no longer declared", async () => {
    const { runtime, sick, check } = setup();
    await recordHealthBefore(runtime, IMAGE, apps, 0, check);
    sick.add("one").add("two");
    runtime.pausedApps.add("one");
    expect(await brokenByUpdate(runtime, [app("one")], 1, check)).toEqual([]);
  });
});
