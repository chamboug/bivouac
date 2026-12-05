// Files a published package needs that live elsewhere in the monorepo (D111).
// Run by npm in the package's folder, before and after `npm pack` and
// `npm publish`:
//   node ../../scripts/pack-files.ts copy [--template]
//   node ../../scripts/pack-files.ts clean
// `copy` puts the root LICENSE in the package and, with --template, the
// instance repo template that `bivy init` copies. npm never packs a file named
// `.gitignore`, so the template's travels as `gitignore` and `bivy init` puts
// the dot back. `clean` removes both, so the monorepo keeps a single copy.

import { cpSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const here = process.cwd();
const [action, ...flags] = process.argv.slice(2);

// Only the two published packages: elsewhere `clean` would delete a LICENSE
// or a template folder that is not ours.
if (![join(root, "packages", "bivy"), join(root, "packages", "manifest")].includes(here)) {
  console.error("pack-files: run me from packages/bivy or packages/manifest, as npm's prepack does");
  process.exit(1);
}

function clean(): void {
  rmSync(join(here, "LICENSE"), { force: true });
  rmSync(join(here, "template"), { recursive: true, force: true });
}

if (action === "copy") {
  clean();
  cpSync(join(root, "LICENSE"), join(here, "LICENSE"));
  if (flags.includes("--template")) {
    cpSync(join(root, "template"), join(here, "template"), { recursive: true });
    renameSync(join(here, "template", ".gitignore"), join(here, "template", "gitignore"));
  }
} else if (action === "clean") {
  clean();
} else {
  console.error("usage: pack-files.ts copy [--template] | clean");
  process.exit(1);
}
