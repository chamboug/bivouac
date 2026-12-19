import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { KNOWN_DATABASES_FILE, readKnownDatabases } from "./known-databases.js";

// What creating, finding and refusing a database does is tested on a real Postgres (e2e).
describe("the list of databases that must never be created again empty (D115)", () => {
  const roots: string[] = [];
  afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));
  const withList = (content?: string) => {
    const root = mkdtempSync(join(tmpdir(), "bivouac-known-"));
    roots.push(root);
    const path = join(root, KNOWN_DATABASES_FILE);
    mkdirSync(dirname(path), { recursive: true });
    if (content !== undefined) writeFileSync(path, content);
    return root;
  };

  it("is empty on a new server", () => {
    expect(readKnownDatabases(withList())).toEqual([]);
  });

  it("never reads a damaged list as an empty one", () => {
    expect(readKnownDatabases(withList('["recettes"]\n'))).toEqual(["recettes"]);
    for (const damaged of ["", '["recettes"', "{}", "[1]"]) expect(() => readKnownDatabases(withList(damaged))).toThrow(/cannot be read/);
  });
});
