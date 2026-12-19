import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeIfChanged } from "./base.js";
import { MissingDatabaseError, ensureDatabase, type DatabaseSpec, type PostgresServer } from "./postgres.js";

/**
 * The databases this server has had (D115, part 12). Creating a missing one
 * is right for a new app and wrong for an old one: the app would start empty,
 * and the nightly copies would slowly fill with emptiness. A database on this
 * list is never created again: it comes back from a copy. A rebuilt server
 * starts with no list, and its databases enter it as they are restored.
 *
 * To start an app again with an empty database on purpose, its name is taken
 * out of the file by hand (runbook section 14).
 */
export const KNOWN_DATABASES_FILE = join("postgres", "known-databases.json");

/** A list that cannot be read is an error, never an empty list: it would open the door again. */
export function readKnownDatabases(stateDir: string): string[] {
  const path = join(stateDir, KNOWN_DATABASES_FILE);
  if (!existsSync(path)) return [];
  let names: unknown;
  try {
    names = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    names = undefined;
  }
  if (!Array.isArray(names) || names.some((name) => typeof name !== "string")) {
    throw new Error(`${path} cannot be read: it lists the databases that must never be created again empty`);
  }
  return names as string[];
}

/** `ensureDatabase`, except that a database this server already had is never created again: MissingDatabaseError. */
export async function ensureKnownDatabase(stateDir: string, server: PostgresServer, spec: DatabaseSpec): Promise<string[]> {
  const known = readKnownDatabases(stateDir);
  const listed = known.includes(spec.name);
  const changes = await ensureDatabase(server, spec, { mayCreate: !listed });
  if (!listed) writeIfChanged(join(stateDir, KNOWN_DATABASES_FILE), `${JSON.stringify([...known, spec.name].sort())}\n`, 0o600);
  return changes;
}

export { MissingDatabaseError };
