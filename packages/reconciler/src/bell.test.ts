import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Bell } from "./bell.js";

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

const digest = (letter: string) => `sha256:${letter.repeat(64)}`;
const image = (version: string, letter: string) => `ghcr.io/example/bivouac-reconciler:v${version}@${digest(letter)}`;
const platform = (line: string) => `domain: apps.example.org\nreconciler:\n  image: ${line}\n`;
const LIST = { releases: [{ version: "1.0.10", commit: "b".repeat(40), images: { reconciler: digest("b") } }] };
const OLD = platform(image("1.0.9", "a"));
const TARGET = { token: "github_pat_x", repository: "example/bivouac-platform" };
// A Tuesday, 10:00 in Paris.
const TUESDAY = Date.parse("2027-01-12T09:00:00Z");
const HOUR = 3_600_000;

interface Answers { list?: () => Response; workflow?: () => Response; dispatch?: () => Response }

function bell(answers: Answers = {}, refused: string[] = []) {
  const stateDir = mkdtempSync(join(tmpdir(), "bivouac-bell-"));
  roots.push(stateDir);
  const calls: string[] = [];
  const clock = { now: TUESDAY };
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    if (url.startsWith("https://raw.githubusercontent.com/")) {
      expect(headers.Authorization).toBeUndefined();
      return answers.list?.() ?? Response.json(LIST);
    }
    expect(headers.Authorization).toBe("Bearer github_pat_x");
    if (url.endsWith("/dispatches")) {
      expect(init?.body).toBe('{"ref":"main"}');
      return answers.dispatch?.() ?? new Response(null, { status: 204 });
    }
    return answers.workflow?.() ?? Response.json({});
  }) as typeof globalThis.fetch;
  const make = () => new Bell({ stateDir, current: image("1.0.9", "a"), log: () => {}, refused: (value) => refused.includes(value), fetch, now: () => clock.now });
  const rings = () => calls.filter((call) => call.endsWith("/dispatches")).length;
  return { make, calls, clock, rings };
}

describe("the server rings for its updates (D115, part 2)", () => {
  it("starts the instance's workflow once, when a newer version is out", async () => {
    const { make, calls, rings, clock } = bell();
    const self = make();
    await self.tick(TARGET, OLD, true);
    await self.tick(TARGET, OLD, true);
    expect(calls).toEqual([
      "GET https://api.github.com/repos/example/bivouac-platform/actions/workflows/update.yml",
      "GET https://raw.githubusercontent.com/example/bivouac/releases/releases.json",
      "POST https://api.github.com/repos/example/bivouac-platform/actions/workflows/update.yml/dispatches",
    ]);
    expect(self.observation()).toEqual({ incidents: [], checked: ["updates"] });
    // A restart the same day asks nothing again; the next day does, if the version has not moved.
    await make().tick(TARGET, OLD, true);
    expect(rings()).toBe(1);
    clock.now += 24 * HOUR;
    await self.tick(TARGET, OLD, true);
    expect(rings()).toBe(2);
  });

  it("says the next day that a version asked for did not come, until it does", async () => {
    const { make, clock } = bell();
    const self = make();
    await self.tick(TARGET, OLD, true);
    clock.now += 24 * HOUR;
    await self.tick(TARGET, OLD, true);
    expect(make().observation().incidents).toEqual([{ key: "updates:stuck", message: expect.stringMatching(/asked its instance repo for Bivouac 1\.0\.10.*last run of Update/) }]);
    // Still said while a backup is awaited, over once the version is there.
    clock.now += 24 * HOUR;
    await self.tick(TARGET, OLD, false);
    expect(self.observation().incidents).toHaveLength(1);
    clock.now += 24 * HOUR;
    await self.tick(TARGET, platform(image("1.0.10", "b")), true);
    expect(self.observation().incidents).toEqual([]);
  });

  it("never takes another release, out the day after an update, for one that did not come", async () => {
    const answers: Answers = {};
    const { make, clock, rings } = bell(answers);
    const self = make();
    await self.tick(TARGET, OLD, true);
    answers.list = () => Response.json({ releases: [...LIST.releases, { version: "1.0.11", commit: "c".repeat(40), images: { reconciler: digest("c") } }] });
    clock.now += 24 * HOUR;
    await self.tick(TARGET, platform(image("1.0.10", "b")), true);
    expect(rings()).toBe(2);
    expect(self.observation().incidents).toEqual([]);
  });

  it("stays quiet at night, on weekends, without a token, and when nothing should move", async () => {
    for (const at of ["2027-01-12T07:59:00Z", "2027-01-12T16:00:00Z", "2027-01-16T10:00:00Z"]) {
      const quiet = bell();
      quiet.clock.now = Date.parse(at);
      await quiet.make().tick(TARGET, OLD, true);
      expect(quiet.calls).toEqual([]);
    }
    const none = bell();
    await none.make().tick(undefined, OLD, true);
    expect(none.calls).toEqual([]);
    const cases: [string, boolean, string[]][] = [
      [platform(image("1.0.10", "b")), true, []],
      [platform(`${image("1.0.9", "a")} # held by bivy pin`), true, []],
      [OLD, false, []],
      [OLD, true, [digest("b")]],
    ];
    for (const [text, backupOk, refused] of cases) {
      const still = bell({}, refused);
      await still.make().tick(TARGET, text, backupOk);
      expect(still.rings()).toBe(0);
    }
  });

  it("says at once that GitHub refuses, until a later day works", async () => {
    let status = 401;
    const { make, clock, rings } = bell({ workflow: () => (status === 200 ? Response.json({}) : new Response("", { status })) });
    const self = make();
    await self.tick(TARGET, OLD, true);
    expect(self.observation().incidents).toEqual([{ key: "updates:bell", message: expect.stringMatching(/no longer accepts its token.*bivy secret set updates\.github_token/) }]);
    expect(make().observation().incidents).toHaveLength(1);
    expect(rings()).toBe(0);
    status = 200;
    clock.now += 24 * HOUR;
    await self.tick(TARGET, OLD, true);
    expect(self.observation().incidents).toEqual([]);
    expect(rings()).toBe(1);

    const forbidden = bell({ dispatch: () => new Response("", { status: 403 }) });
    const other = forbidden.make();
    await other.tick(TARGET, OLD, true);
    expect(other.observation().incidents[0]?.message).toMatch(/Actions: write/);
    // Turned off: nothing is left to report.
    await other.tick(undefined, OLD, true);
    expect(other.observation().incidents).toEqual([]);
  });

  it("tries again later the same day when GitHub does not answer, without an alert", async () => {
    for (const answers of [
      { workflow: () => new Response("", { status: 502 }) },
      { workflow: () => new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0" } }) },
      { list: () => new Response("404: Not Found", { status: 404 }) },
      { list: () => new Response("not the list") },
    ] as Answers[]) {
      const { make, calls, clock, rings } = bell(answers);
      const self = make();
      await self.tick(TARGET, OLD, true);
      expect(self.observation().incidents).toEqual([]);
      const before = calls.length;
      await self.tick(TARGET, OLD, true);
      expect(calls).toHaveLength(before);
      delete answers.workflow;
      delete answers.list;
      clock.now += 11 * 60_000;
      await self.tick(TARGET, OLD, true);
      expect(rings()).toBe(1);
    }
  });

  it("warns two weeks before the token stops working", async () => {
    for (const [header, warned] of [["2027-01-25 10:00:00 UTC", true], ["2027-01-25 10:00:00 +0100", true], ["2027-03-01 10:00:00 UTC", false]] as const) {
      const { make } = bell({ workflow: () => Response.json({}, { headers: { "github-authentication-token-expiration": header } }) });
      const self = make();
      await self.tick(TARGET, OLD, true);
      expect(self.observation().incidents).toEqual(warned ? [{ key: "updates:expiry", message: expect.stringMatching(/stops working on 2027-01-25/) }] : []);
    }
  });
});
