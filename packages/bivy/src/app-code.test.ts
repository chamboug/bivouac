import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeReader, layerReleases, seriousAdvisories, sourceOf, type CommandResult } from "./app-code.js";

const [OLD, TAG, NEW] = ["a".repeat(40), "b".repeat(40), "c".repeat(40)];
const TAGS = `${OLD}\trefs/tags/app-layers-v1.9.0\n${TAG}\trefs/tags/app-layers-v1.10.0\n${NEW}\trefs/tags/app-layers-v1.10.0^{}\n`;
const IMAGE = "ghcr.io/example/biblio:sha-1234567";
const config = (commit: string) => `const layersCommit = "${commit}"; // a comment\nconst shared = [\`github:example/bivouac/app-layers/platform#\${layersCommit}\`];`;

function computer(files: Record<string, string>, overrides: Record<string, Partial<CommandResult>> = {}) {
  const commands: string[] = [];
  const run = (command: string, args: string[], cwd?: string): CommandResult => {
    const line = [command, ...args].join(" ");
    commands.push(line);
    const ok = (stdout: string): CommandResult => ({ status: 0, stdout, stderr: "" });
    const given = Object.entries(overrides).find(([part]) => line.includes(part))?.[1];
    if (given) return { status: 0, stdout: "", stderr: "", ...given };
    if (line.includes("ls-remote")) return ok(TAGS);
    if (line.includes("npm view")) return ok("4.7.1\n");
    if (line.includes("npm audit")) {
      expect(JSON.parse(readFileSync(join(cwd as string, "package-lock.json"), "utf8"))).toBeTruthy();
      return ok('{"vulnerabilities":{}}');
    }
    const file = /show 1234567:(.+)$/.exec(line)?.[1];
    if (file) return file in files ? ok(files[file] as string) : { status: 128, stdout: "", stderr: "no such path" };
    return ok("");
  };
  return { run, commands };
}
const lock = (nuxt: string) => JSON.stringify({ packages: { "node_modules/nuxt": { version: nuxt } } });

describe("an app's code, for the verdict of bivy rebuild --test (D115, part 6)", () => {
  it("has nothing to say of an app up to date, read at the commit of its image", () => {
    const { run, commands } = computer({ "nuxt.config.ts": config(NEW), "package.json": "{}", "package-lock.json": lock("4.7.1") });
    const read = codeReader(run);
    expect(read(IMAGE)).toEqual({ toJudge: [] });
    read(IMAGE);
    expect(commands.filter((line) => line.startsWith("git clone"))[0]).toContain("git@github.com:example/biblio.git");
    // The same for every app: asked once.
    expect(commands.filter((line) => /ls-remote|npm view/.test(line))).toHaveLength(2);
  });

  it("says what is behind, and which advisories are to be judged", () => {
    const audit = { status: 1, stdout: JSON.stringify({ vulnerabilities: { a: { name: "a", severity: "critical" }, b: { name: "b", severity: "moderate" }, c: { name: "c", severity: "high" } } }) };
    const { run } = computer({ "nuxt.config.ts": config(OLD), "package.json": "{}", "package-lock.json": lock("4.6.9") }, { "npm audit": audit });
    expect(codeReader(run)(IMAGE).toJudge).toEqual([
      "its shared layers are at 1.9.0, the newest is 1.10.0",
      "Nuxt is 4.6.9, the newest is 4.7.1",
      "npm audit reports 2 high or critical: a (critical), c (high)",
    ]);
  });

  it("never reads a failure as 'nothing to do'", () => {
    const files = { "nuxt.config.ts": config(NEW), "package.json": "{}", "package-lock.json": lock("4.7.1") };
    expect(codeReader(computer(files, { "git clone": { status: 128 } }).run)(IMAGE).toJudge).toEqual([expect.stringContaining("could not be read")]);
    expect(codeReader(computer(files, { "ls-remote": { status: 128 }, "npm view": { status: 1 }, "npm audit": { status: 1, stdout: "offline" } }).run)(IMAGE).toJudge).toHaveLength(3);
    expect(codeReader(computer({}).run)(IMAGE).toJudge).toEqual([expect.stringContaining("no package-lock.json")]);
    expect(codeReader(computer(files).run)("registry.example.org/biblio:latest").toJudge).toEqual([expect.stringContaining("was not looked at")]);
  });

  it("leaves the layers out for an app that does not use them", () => {
    const { run } = computer({ "package.json": "{}", "package-lock.json": '{"packages":{}}' });
    expect(codeReader(run)(IMAGE)).toEqual({ toJudge: [] });
  });

  it("reads images, tags and reports as they are written", () => {
    expect(sourceOf(`${IMAGE}@sha256:${"0".repeat(64)}`)).toEqual({ repository: "example/biblio", commit: "1234567" });
    expect(sourceOf("ghcr.io/example/biblio:v1")).toBeUndefined();
    expect(layerReleases(TAGS)).toEqual([{ version: "1.10.0", commit: NEW }, { version: "1.9.0", commit: OLD }]);
    expect(seriousAdvisories('{"error":{"code":"ENOAUDIT"}}')).toBeUndefined();
  });
});
