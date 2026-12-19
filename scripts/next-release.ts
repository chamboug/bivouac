// What the workflow update-instance.yml asks (D115, part 2): is there a
// newer release for this instance? Run after `npm run build`:
//   node scripts/next-release.ts <platform.yml> <releases.json>
// Writes the new version in platform.yml (a copy the workflow only checks)
// and prints the outputs the next steps read; prints nothing when there is
// nothing to do.

import { readFileSync, writeFileSync } from "node:fs";
import { newerRelease, readReleases, readVersionLine } from "@bivouacjs/core";

const [platformPath, listPath] = process.argv.slice(2);
if (!platformPath || !listPath) throw new Error("usage: node scripts/next-release.ts <platform.yml> <releases.json>");

const text = readFileSync(platformPath, "utf8");
const releases = readReleases(readFileSync(listPath, "utf8"));
const line = readVersionLine(text);
if (!line) throw new Error("platform.yml has no reconciler.image line");
const release = newerRelease(releases, line);
if (!release) {
  console.error(line.held ? `Held at ${line.image}: nothing to do.` : `${line.image}: nothing newer to take.`);
} else {
  const name = line.image.replace(/@sha256:[0-9a-f]{64}$/, "").replace(/:[^/:]*$/, "");
  const image = `${name}:v${release.version}@${release.digest}`;
  writeFileSync(platformPath, text.replace(line.image, image));
  // The version the server runs must read the new file too, to move (D109).
  const running = releases.find((entry) => line.image.endsWith(`@${entry.digest}`));
  console.error(`${line.image}\n→ ${image}`);
  console.log(`version=${release.version}\ndigest=${release.digest}\ncommits=${[running?.commit, release.commit].filter(Boolean).join(" ")}`);
}
