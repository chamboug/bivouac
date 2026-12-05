import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bivyVersion } from "./version.js";

describe("bivyVersion", () => {
  it("is the version in bivy's package.json", () => {
    const own = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(bivyVersion()).toBe(own.version);
    expect(bivyVersion()).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
