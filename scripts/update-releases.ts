// Adds a release to releases.json (D115), in the job of release-platform.yml
// that may write to the repository. It runs with Node alone, nothing
// installed, and imports nothing but the rules next to it:
//   VERSION=… COMMIT=… RECONCILER_DIGEST=… STATUS_DIGEST=… node scripts/update-releases.ts <releases.json>

import { readFileSync, writeFileSync } from "node:fs";
import { addRelease, parseList } from "./platform-releases.ts";

const path = process.argv[2];
if (!path) throw new Error("usage: node scripts/update-releases.ts <releases.json>");

const { VERSION = "", COMMIT = "", RECONCILER_DIGEST = "", STATUS_DIGEST = "" } = process.env;
const before = parseList(readFileSync(path, "utf8"));
const after = addRelease(before, {
  version: VERSION,
  commit: COMMIT,
  date: new Date().toISOString(),
  images: { reconciler: RECONCILER_DIGEST, status: STATUS_DIGEST },
});
if (after === before) {
  console.log(`${VERSION} is already in the list.`);
} else {
  writeFileSync(path, `${JSON.stringify(after, null, 2)}\n`);
  console.log(`${VERSION} added to the list.`);
}
