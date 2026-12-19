import { appBeingRestored } from "./lock.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { appContainerName, type AppManifest } from "@bivouacjs/core";
import { checkHealth } from "./apps.js";
import { joinPlatformNetworks, writeIfChanged, type Runtime } from "./base.js";

/**
 * Each app's health before and after the platform moves to another version
 * (D115, part 6). Passes only check an app when they deploy it: without this,
 * a new Postgres, Pocket ID or Caddy that breaks a running app would stay
 * unseen. It only reports: nothing is undone.
 */
export const UPDATE_CHECK_FILE = join("reconciler", "update-check.json");
/** How long the apps are watched; past it, only those still failing are. */
export const WATCH_MS = 15 * 60_000;

interface UpdateCheck {
  /** The version moved to. */
  image: string;
  at: number;
  /** The apps that were healthy before. */
  apps: string[];
}

type Check = typeof checkHealth;

function read(stateDir: string): UpdateCheck | undefined {
  const path = join(stateDir, UPDATE_CHECK_FILE);
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as UpdateCheck;
  } catch {
    return undefined;
  }
}

/** On the first pass of a new version, before it changes anything. */
export async function recordHealthBefore(runtime: Runtime, image: string, apps: AppManifest[], now = Date.now(), check: Check = checkHealth): Promise<void> {
  if (read(runtime.stateDir)?.image === image) return;
  const running: AppManifest[] = [];
  for (const app of apps) {
    if (app.health !== false && (await runtime.docker.inspectContainer(appContainerName(app.name)))?.State.Running) running.push(app);
  }
  if (running.length > 0) await joinPlatformNetworks(runtime);
  const healthy: string[] = [];
  for (const app of running) if ((await check(appContainerName(app.name), app)) === true) healthy.push(app.name);
  writeIfChanged(join(runtime.stateDir, UPDATE_CHECK_FILE), JSON.stringify({ image, at: now, apps: healthy } satisfies UpdateCheck), 0o600);
}

/** At the end of every pass: the apps that were healthy before the update and are not any more. */
export async function brokenByUpdate(runtime: Runtime, apps: AppManifest[], now = Date.now(), check: Check = checkHealth): Promise<{ app: string; message: string }[]> {
  const record = read(runtime.stateDir);
  if (!record || record.apps.length === 0) return [];
  const broken: { app: string; message: string }[] = [];
  for (const name of record.apps) {
    const app = apps.find((entry) => entry.name === name);
    // Stopped on purpose meanwhile: its backup, or a restore.
    if (!app || runtime.pausedApps.has(name) || appBeingRestored(runtime.stateDir) === name) continue;
    const state = await check(appContainerName(name), app);
    if (state !== true) broken.push({ app: name, message: `it was healthy before the update of Bivouac to ${record.image.replace(/@sha256:.*$/, "")}, and is not since: ${state}. Nothing was undone` });
  }
  if (now - record.at >= WATCH_MS) {
    const path = join(runtime.stateDir, UPDATE_CHECK_FILE);
    // The file stays, with fewer apps: it also says this version was already looked at.
    if (existsSync(path)) writeIfChanged(path, JSON.stringify({ ...record, apps: broken.map((entry) => entry.app) }), 0o600);
  }
  return broken;
}
