import { describe, expect, it } from "vitest";
import { newerRelease, readReleases, readVersionLine } from "./releases.js";

const digest = (letter: string) => `sha256:${letter.repeat(64)}`;
const entry = (version: string, letter: string) => ({ version, commit: letter.repeat(40), date: "2027-01-01", images: { reconciler: digest(letter), status: digest("f") }, later: true });
const LIST = readReleases(JSON.stringify({ releases: [entry("1.0.9", "a"), entry("1.0.10", "b")], more: 1 }));
const image = (tag: string, letter: string) => `ghcr.io/example/bivouac-reconciler:${tag}@${digest(letter)}`;
const file = (line: string) => `domain: apps.example.org\nstatus:\n  image: not-this-one\n# The version.\nreconciler:\n  # exact\n\n  image: ${line}\napps:\n  image: nor-this-one\n`;

describe("the releases of the platform (D115)", () => {
  it("reads the list, newest first, whatever was added to it, and refuses anything else", () => {
    expect(LIST.map((release) => release.version)).toEqual(["1.0.10", "1.0.9"]);
    expect(LIST[0]).toEqual({ version: "1.0.10", commit: "b".repeat(40), digest: digest("b") });
    for (const bad of ["", "{}", '{"releases":[{"version":"1.0.9"}]}', "404: Not Found"]) expect(() => readReleases(bad)).toThrow();
  });

  it("reads the version an instance names, and whether it is held there", () => {
    expect(readVersionLine(file(image("v1.0.9", "a")))).toEqual({ image: image("v1.0.9", "a"), held: false });
    expect(readVersionLine(file(`"${image("v1.0.9", "a")}"   # held by bivy pin`))).toEqual({ image: image("v1.0.9", "a"), held: true });
    expect(readVersionLine(file(`${image("v1.0.9", "a")} # not held`))?.held).toBe(false);
    expect(readVersionLine("domain: x\n")).toBeUndefined();
    expect(readVersionLine("reconciler:\nstatus:\n  image: x\n")).toBeUndefined();
  });

  it("moves forward only, and never from a version held or that it cannot place", () => {
    const next = (line: string) => newerRelease(LIST, readVersionLine(file(line)) as { image: string; held: boolean })?.version;
    expect(next(image("v1.0.9", "a"))).toBe("1.0.10");
    expect(next(image("sha-aaaaaaa", "a"))).toBe("1.0.10");
    // From before the list existed.
    expect(next(image("v1.0.3", "c"))).toBe("1.0.10");
    expect(next(image("v1.0.10", "b"))).toBeUndefined();
    expect(next(image("v1.0.11", "c"))).toBeUndefined();
    expect(next(image("sha-ccccccc", "c"))).toBeUndefined();
    expect(next(`${image("v1.0.9", "a")} # held`)).toBeUndefined();
    expect(newerRelease([], { image: image("v1.0.9", "a"), held: false })).toBeUndefined();
  });
});
