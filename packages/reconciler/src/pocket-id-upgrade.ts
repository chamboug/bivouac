import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PLATFORM_CONTAINERS } from "@bivouacjs/core";
import { POCKET_ID_USERS, POCKET_ID_USERS_IS_TABLE, RESTIC_HOST, UPGRADE_CONTAINERS, dumpDatabase, dumpsFit, lastLine, runRestic, type BackupPlan } from "./backup.js";
import { POCKET_ID_DATABASE, pocketIdUrl, postgresServer, writeIfChanged, type Runtime } from "./base.js";
import { waitFor, type EnsureResult } from "./containers.js";
import { POCKET_ID_RESTORE, acquireLock, interruptedFile, interruptedRestore, markInterrupted, pocketIdHeld, releaseLock } from "./lock.js";
import { countIn, createRestoreTarget, databasesBytes, swapDatabases } from "./postgres.js";
import { dumpExtensions } from "./rebuild.js";
import { POCKET_ID_TAG, PRE_UPGRADE_TAG, freeDisk, listSnapshots, loadDump, previousName, restoringName } from "./restore.js";
import { deriveSecret, type PlatformSecrets } from "./secrets.js";

/**
 * Moving Pocket ID to another image (D115, part 5). An older Pocket ID refuses
 * a database a newer one migrated (D109), so going back needs a copy:
 *
 *   1. the new image is downloaded, then the door is closed: Caddy answers
 *      "back in a few minutes" on the sign-in address, so nobody adds an
 *      account or a passkey that a return would lose. The apps keep running;
 *   2. Pocket ID is stopped and its database dumped, kept here until the end
 *      and sent to restic, tagged `pre-upgrade`. No copy, no upgrade: the old
 *      Pocket ID starts again and the door opens;
 *   3. the new image starts. Healthy, and serving its OIDC discovery: the door
 *      opens. This is the normal end;
 *   4. never healthy: the copy is put back, and the caller brings back the
 *      previous reconciler, which creates the previous Pocket ID and opens the
 *      door (PocketIdUpgradeError).
 *
 * Each step is written down, so a restart in the middle carries on from there.
 * Nothing else is ever restored by itself: once Pocket ID came up, going back
 * is `bivy restore pocket-id --pre-upgrade`, by a person.
 */

/**
 * How long a new Pocket ID may take, in health timeouts (9 minutes with the
 * default): migrating must not be taken for failing. A working upgrade stays under
 * the 15 minutes the heartbeat may be silent; one that is undone may go over,
 * and the "silent server" alert then clears by itself.
 */
const HEALTH_TIMEOUTS = 3;
const DUMP_TIMEOUT = 10 * 60_000;
/** After a copy that failed, when there is no previous version to go back to. */
const RETRY_AFTER = 3_600_000;
const [DUMP_CONTAINER, RESTIC_CONTAINER, LOAD_CONTAINER] = UPGRADE_CONTAINERS;

export const UPGRADE_FILE = join("pocket-id", "upgrade.json");
const dumpDirectory = (stateDir: string) => join(stateDir, "pocket-id", "pre-upgrade");

export interface UpgradeRecord {
  from: string;
  to: string;
  startedAt: number;
  /**
   * `no-copy`: nothing changed, the copy failed. `started`: the new image runs
   * or is about to. `restoring`: its copy is being put back. `undone`: it is
   * back. `done`: the new image works.
   */
  step: "no-copy" | "started" | "restoring" | "undone" | "done";
  /** The copy in the backup repository, when backups are configured. */
  snapshot?: string;
  reason?: string;
}

export function readUpgrade(stateDir: string): UpgradeRecord | undefined {
  const path = join(stateDir, UPGRADE_FILE);
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, "utf8")) as UpgradeRecord;
}

function write(stateDir: string, record: UpgradeRecord): void {
  writeIfChanged(join(stateDir, UPGRADE_FILE), JSON.stringify(record), 0o600);
}

/**
 * The upgrade did not happen or was undone, and only the previous reconciler
 * knows the Pocket ID that works: the caller goes back to it.
 */
export class PocketIdUpgradeError extends Error {}

const version = (image: string) => /:v(\d+)\.(\d+)\.(\d+)/.exec(image)?.slice(1).map(Number);

/** Whether `to` is an earlier version than `from`: a return, chosen by a person, never an upgrade. */
export function isOlder(to: string, from: string): boolean {
  const [a, b] = [version(to), version(from)];
  if (!a || !b) return false;
  for (const index of [0, 1, 2]) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference < 0;
  }
  return false;
}

/**
 * Whether the record is an upgrade of this very container, cut short. Once the
 * container is back on the image before, someone or something went back since:
 * the record and its copy are from another time, and the upgrade starts afresh.
 * A missing container after "undone" is the same upgrade too, stopped between
 * putting the copy back and leaving for the previous version.
 */
export function cutShort(current: string | undefined, to: string, record: UpgradeRecord | undefined): boolean {
  if (record?.to !== to) return false;
  if (record.step === "undone") return current === undefined;
  return (record.step === "started" || record.step === "restoring") && (current === undefined || current === to);
}

/**
 * Whether the images call for the steps above: `current` is what Pocket ID's
 * container runs (undefined without one), `to` what this version names.
 */
export function upgradeNeeded(current: string | undefined, to: string, record: UpgradeRecord | undefined): boolean {
  if (cutShort(current, to, record)) return true;
  return current !== undefined && current !== to && !isOlder(to, current);
}

/**
 * Whether the marker of an interrupted restore is this version's own upgrade,
 * stopped while putting the copy back: it carries on instead of holding Pocket
 * ID. Any other version leaves it stopped: its own would refuse the database.
 */
export function upgradeCutShort(stateDir: string, image: string): boolean {
  const record = readUpgrade(stateDir);
  return record?.step === "restoring" && record.to === image && pocketIdHeld(stateDir) === "interrupted";
}

/** What to add to "Pocket ID does not start", when an upgrade may be the cause. */
export function upgradeHint(image: string, record: UpgradeRecord | undefined): string {
  // "started" seen by another version: its first start was cut short for good, and it may have moved the database.
  if (!record || !(record.step === "done" || (record.step === "started" && record.to !== image))) return "";
  const tag = (name: string) => name.replace(/@sha256:.*$/, "").replace(/^.*:/, "");
  if (record.to !== image) {
    return `. Its database was moved to ${tag(record.to)}, which ${tag(image)} may refuse. To bring back the copy taken before that: bivy restore pocket-id --pre-upgrade`;
  }
  return `. If its upgrade from ${tag(record.from)} is the cause: go back to the version of Bivouac before it (bivy pin), then bivy restore pocket-id --pre-upgrade`;
}

export interface UpgradeContext {
  runtime: Runtime;
  secrets: PlatformSecrets;
  /** Without backups configured, the copy stays on this server only. */
  plan?: BackupPlan;
  /**
   * The sign-in address answers "back in a few minutes", or Pocket ID again.
   * Closing also brings Caddy to this version's image: one that does not start
   * fails there, while nothing of Pocket ID has been touched.
   */
  door: { close: () => Promise<void>; open: () => Promise<void> };
  /** Whether a previous reconciler is known: without one, nothing is put back by itself. */
  canGoBack: boolean;
  log: (message: string, fields?: Record<string, unknown>) => void;
  now?: () => number;
}

/** `ensure` creates Pocket ID's container on the new image, as any pass does. */
export async function upgradePocketId(context: UpgradeContext, to: string, ensure: () => Promise<EnsureResult>): Promise<EnsureResult> {
  const { runtime, log } = context;
  const { docker, stateDir } = runtime;
  const container = PLATFORM_CONTAINERS.pocketId;
  const now = (context.now ?? Date.now)();
  const earlier = readUpgrade(stateDir);
  const from = (await docker.inspectContainer(container))?.Config.Image;
  const resumed = cutShort(from, to, earlier) ? earlier : undefined;
  if (earlier?.to === to && earlier.step === "no-copy" && now - earlier.startedAt < RETRY_AFTER && !context.canGoBack) {
    throw new Error(`Pocket ID was not upgraded: ${earlier.reason}. Tried again an hour after`);
  }

  const lock = { job: "pocket-id upgrade" as const, startedAt: now };
  const holder = acquireLock(stateDir, lock);
  if (holder) throw new Error(`the upgrade of Pocket ID waits: a ${holder.job} is running`);
  try {
    let record: UpgradeRecord;
    if (resumed) {
      record = resumed;
      log("pocket id upgrade resumed", { step: record.step, from: record.from, to });
      if (record.step === "undone") throw undone(record);
      if (record.step === "restoring") {
        // The marker goes away once the copy is in place: only the previous version is missing then.
        if (interruptedRestore(stateDir, POCKET_ID_RESTORE)) await putBack(context, record);
        throw undone(record);
      }
    } else {
      if (!from) throw new Error(`${container} disappeared during the pass`);
      log("pocket id upgrade starting", { from, to });
      // Before anything is closed: a slow or failed download costs nobody their sign-in.
      if (!(await docker.imageExists(to))) await runtime.pull(to);
      record = { from, to, startedAt: now, step: "started" };
      await context.door.close();
      try {
        const snapshot = await copy(context);
        if (snapshot) record.snapshot = snapshot;
      } catch (error) {
        const reason = `no copy of its database could be taken (${(error as Error).message})`;
        write(stateDir, { ...record, step: "no-copy", reason });
        rmSync(dumpDirectory(stateDir), { recursive: true, force: true });
        await docker.startContainer(container);
        await context.door.open();
        log("pocket id upgrade given up: nothing changed", { reason });
        throw new PocketIdUpgradeError(`Pocket ID was not upgraded: ${reason}`);
      }
      // From here on, the new image may have touched the database.
      write(stateDir, record);
    }

    try {
      const result = await ensure();
      await waitFor(() => ready(runtime), runtime.healthTimeout * HEALTH_TIMEOUTS, "the new Pocket ID");
      write(stateDir, { ...record, step: "done" });
      rmSync(dumpDirectory(stateDir), { recursive: true, force: true });
      await context.door.open();
      log("pocket id upgraded", { from: record.from, to, copy: record.snapshot });
      return result;
    } catch (error) {
      if (readUpgrade(stateDir)?.step === "done") throw error; // Only the door: the end of the pass opens it.
      const reason = (error as Error).message;
      if (!context.canGoBack) {
        // It may still come up: later passes treat it as any service that does not start.
        write(stateDir, { ...record, step: "done", reason });
        throw new Error(`${reason}, after its upgrade, and no previous version of Bivouac is known on this server${upgradeHint(to, { ...record, step: "done" })}`);
      }
      log("the new pocket id never became healthy: putting the copy back", { reason });
      record = { ...record, step: "restoring", reason };
      await putBack(context, record);
      throw undone(record);
    }
  } finally {
    releaseLock(stateDir, lock);
  }
}

const undone = (record: UpgradeRecord) =>
  new PocketIdUpgradeError(`the new Pocket ID did not start, and its database was put back as it was before (${record.reason ?? "no reason recorded"})`);

/** Healthy for Docker, and serving what the apps read first. */
async function ready(runtime: Runtime): Promise<true | string> {
  const info = await runtime.docker.inspectContainer(PLATFORM_CONTAINERS.pocketId);
  const health = info?.State.Running ? (info.State.Health?.Status ?? "running") : (info?.State.Status ?? "missing");
  if (health !== "healthy") return health;
  try {
    const response = await fetch(`${pocketIdUrl()}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(5000) });
    return response.ok ? true : `healthy, but its OIDC discovery answers HTTP ${response.status}`;
  } catch (error) {
    return `healthy, but its OIDC discovery does not answer (${(error as Error).message})`;
  }
}

/** Pocket ID's accounts, read only from a plain table (D75). */
async function accounts(context: UpgradeContext, database: string): Promise<number> {
  const server = postgresServer(context.secrets);
  if ((await countIn(server, database, POCKET_ID_USERS_IS_TABLE)) !== 1) throw new Error(`${database} has no plain users table`);
  return countIn(server, database, POCKET_ID_USERS);
}

/** Stops Pocket ID and copies its database. Returns the copy's ID in the backup repository, if there is one. */
async function copy(context: UpgradeContext): Promise<string | undefined> {
  const { runtime, plan, log } = context;
  const { docker, stateDir } = runtime;
  const directory = dumpDirectory(stateDir);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // The dump, and the new database beside the live one if it has to come back.
  const bytes = await databasesBytes(postgresServer(context.secrets), [POCKET_ID_DATABASE]);
  if (!dumpsFit(bytes * 2, freeDisk(stateDir))) throw new Error("not enough free disk");
  await docker.stopContainer(PLATFORM_CONTAINERS.pocketId);
  const users = await accounts(context, POCKET_ID_DATABASE);
  await dumpDatabase(runtime, POCKET_ID_DATABASE, directory, DUMP_TIMEOUT, DUMP_CONTAINER);
  if (!plan) {
    log("pocket id copied on this server only: backups are not configured", { users });
    return undefined;
  }
  const sent = await runRestic(
    runtime,
    plan,
    DUMP_TIMEOUT,
    ["backup", "--host", RESTIC_HOST, "--tag", PRE_UPGRADE_TAG, "--tag", POCKET_ID_TAG, "/source"],
    [{ type: "bind", source: directory, target: "/source/dumps", readOnly: true }],
    RESTIC_CONTAINER,
  );
  if (sent.exitCode !== 0) throw new Error(`restic backup failed (exit ${sent.exitCode}): ${lastLine(sent.logs)}`);
  const snapshot = (await listSnapshots(runtime, plan, RESTIC_CONTAINER))
    .filter((entry) => entry.tags?.includes(PRE_UPGRADE_TAG) && entry.tags.includes(POCKET_ID_TAG))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    .at(-1)?.short_id;
  if (!snapshot) throw new Error("the copy cannot be found in the repository");
  log("pocket id copied", { copy: snapshot, users });
  return snapshot;
}

/**
 * The copy back in place, from the dump kept here: it does not depend on the
 * network. The marker of an interrupted restore covers it from the start, so
 * whichever version runs next leaves Pocket ID stopped if this does not end.
 */
async function putBack(context: UpgradeContext, record: UpgradeRecord): Promise<void> {
  const { runtime, secrets, log } = context;
  const { docker, stateDir } = runtime;
  const now = new Date((context.now ?? Date.now)());
  const directory = dumpDirectory(stateDir);
  markInterrupted(stateDir, POCKET_ID_RESTORE, record.startedAt);
  write(stateDir, record);
  try {
    // Removed, not stopped: the previous version creates its own.
    await docker.removeContainer(PLATFORM_CONTAINERS.pocketId);
    const server = postgresServer(secrets);
    const extensions = await dumpExtensions(runtime, directory, POCKET_ID_DATABASE, LOAD_CONTAINER);
    const incoming = restoringName(POCKET_ID_DATABASE);
    const previous = previousName(POCKET_ID_DATABASE, now);
    await createRestoreTarget(server, incoming, POCKET_ID_DATABASE, extensions);
    await loadDump(runtime, POCKET_ID_DATABASE, incoming, directory, deriveSecret(secrets.master_secret, `db:${POCKET_ID_DATABASE}`), LOAD_CONTAINER);
    const users = await accounts(context, incoming);
    await swapDatabases(server, POCKET_ID_DATABASE, incoming, previous);
    rmSync(interruptedFile(stateDir, POCKET_ID_RESTORE), { force: true });
    write(stateDir, { ...record, step: "undone" });
    rmSync(directory, { recursive: true, force: true });
    log("pocket id's copy put back", { kept: previous, users });
  } catch (error) {
    // The marker stays: every version holds Pocket ID stopped and says so.
    throw new PocketIdUpgradeError(
      `the new Pocket ID did not start (${record.reason ?? "no reason recorded"}), and putting its copy back failed: ${(error as Error).message}. Sign-in is closed until: bivy restore pocket-id --pre-upgrade`,
    );
  }
}
