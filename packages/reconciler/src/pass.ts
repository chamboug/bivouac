import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PLATFORM_CONTAINERS,
  appContainerName,
  PLATFORM_IMAGES,
  CADDY_INTERNAL_ADDRESS,
  PLATFORM_NETWORKS,
  generateCaddyfile,
  loadInstance,
  type AppManifest,
  type Instance,
  type ValidationError,
  API_PORT,
  statusApp,
  withStatusApp,
} from "@bivouacjs/core";
import { saveAlertCredentials } from "./alerts.js";
import { apiToken } from "./api.js";
import type { BellTarget } from "./bell.js";
import { ensureApp, type AppResult } from "./apps.js";
import { backupPlan, type BackupPlan } from "./backup.js";
import { ensureBase, ensureService, pocketIdUrl, postgresServer, writeIfChanged, type PocketIdGuard, type Runtime } from "./base.js";
import { syncRepository, type GitSource } from "./git.js";
import { PocketId } from "./pocket-id.js";
import { PLATFORM_SECRETS_FILE, decryptSecrets } from "./secrets.js";
import type { SelfUpdater } from "./self-update.js";
import { sshKeysProblem, writeSshKeys } from "./ssh-keys.js";
import { isReachable } from "./metadata-check.js";
import { readRebuildState, type RebuildState } from "./rebuild.js";
import { pocketIdHeld } from "./lock.js";
import { brokenByUpdate, recordHealthBefore } from "./update-check.js";
import { readUpgrade, upgradeCutShort, upgradeHint, upgradeNeeded, upgradePocketId } from "./pocket-id-upgrade.js";

export interface PassConfig {
  source: GitSource;
  /** Local checkout of the instance repo. */
  checkout: string;
  /** The age key that decrypts the instance's secrets (D7). */
  ageKey: string;
  /** Replaces platform.yml's backup destination, for the tests. */
  backupRepository?: string;
  /** Placed by `bivy rebuild` (D91); absent on a server that is not being rebuilt. */
  rebuildMarker: string;
  log?: (message: string, fields?: Record<string, unknown>) => void;
  /** The status page built with this reconciler, by digest (D115, part 8). Without one, platform.yml names it. */
  statusImage?: string;
}

export type Prepared =
  | { status: "valid"; commit: string; instance: Instance & { platform: NonNullable<Instance["platform"]> } }
  | { status: "invalid"; commit: string; errors: ValidationError[] };

export interface PassFailure {
  app: string;
  message: string;
  /** Which version of the app, and whether it still answers: when it changes, it is another problem, alerted anew. */
  about?: string;
}

export type PassResult =
  | {
      status: "applied" | "unchanged";
      commit: string;
      changes: string[];
      failures: PassFailure[];
      backup?: BackupPlan;
      /** On a server being rebuilt (D91). */
      rebuild?: RebuildState;
      /** The status page's token for the internal API, from the secrets of this pass. */
      apiToken?: string;
      /** Where to ask for updates, when the instance has the token for it (D115). */
      updates?: BellTarget;
      /**
       * Pocket ID held stopped by a restore of its database: the pass stopped
       * after Postgres, so the apps were not checked, and must not count as healthy.
       */
      pocketIdHeld?: true;
    }
  | { status: "invalid"; commit: string; errors: ValidationError[] }
  /** platform.yml names a new reconciler version, ready to run: exit so systemd restarts on it. */
  | { status: "restart"; commit: string; image: string };

/**
 * Reads the desired state: brings the checkout to the tip of the branch and
 * validates it with the same rules as the instance repo's CI. An invalid
 * commit applies nothing: the server keeps the last valid state. CI blocks
 * invalid changes before merge; this is the safety net.
 */
export function prepare(config: Pick<PassConfig, "source" | "checkout" | "statusImage">): Prepared {
  const commit = syncRepository(config.source, config.checkout);
  const instance = loadInstance(config.checkout);
  const errors = [...instance.errors];
  if (!instance.platform) {
    return { status: "invalid", commit, errors };
  }
  if (instance.platform.status) {
    const image = config.statusImage ?? instance.platform.status.image;
    if (image) instance.platform.status.image = image;
    else errors.push({ file: "platform.yml", message: "status.image is needed: this reconciler was built without its status page" });
  }
  errors.push(...generateCaddyfile(instance.platform, withStatusApp(instance.platform, instance.apps), instance.sites).errors);
  if (errors.length > 0) {
    return { status: "invalid", commit, errors };
  }
  return { status: "valid", commit, instance: { ...instance, platform: instance.platform } };
}

/**
 * One reconciler pass: compare the desired state (Git) with what runs on
 * the server and correct the difference, in order:
 *
 *   0. a new reconciler version in platform.yml stops the pass there;
 *   1. the SSH keys, applied on the host by a path unit (D12);
 *   2. secrets decrypted, network, Postgres, Pocket ID (each healthy first);
 *      while Pocket ID's database is being restored, the pass stops after Postgres;
 *   3. for each app: database, role and extensions; OIDC client; container;
 *   4. Caddyfile with the routes of the healthy apps, then Caddy.
 *
 * Idempotent: a second pass with the same commit changes nothing. One app
 * failing does not stop the others.
 */
export async function runPass(config: PassConfig, runtime: Runtime, selfUpdater?: SelfUpdater): Promise<PassResult> {
  const prepared = prepare(config);
  // Before anything else, even for an invalid commit: an older version may
  // not understand a newer instance repo, but must still move on (D50).
  const image = await selfUpdater?.check(config.checkout);
  if (image) return { status: "restart", commit: prepared.commit, image };
  if (prepared.status === "invalid") return prepared;
  const { commit, instance } = prepared;
  const { domain } = instance.platform;

  const changes: string[] = [];
  // First, and independent of the secrets: a broken secrets file must not
  // keep a key change from reaching the server.
  if (instance.sshKeys && writeSshKeys(runtime.stateDir, instance.sshKeys)) changes.push("SSH keys");
  const rebuild = readRebuildState(config.rebuildMarker, runtime.stateDir);
  const test = rebuild?.mode === "test";
  const secrets = decryptSecrets(join(config.checkout, PLATFORM_SECRETS_FILE), config.ageKey);
  let alertsProblem: string | undefined;
  try {
    // A test server never alerts anyone (D91): it does not even keep the credentials.
    if (!test) saveAlertCredentials(runtime.stateDir, secrets.alerts);
  } catch (error) {
    alertsProblem = `the alert credentials could not be saved: ${(error as Error).message}`;
  }
  // Stopped on purpose by a restore of its database (restore-pocket-id): left alone meanwhile.
  const watched = withStatusApp(instance.platform, instance.apps);
  if (selfUpdater?.onTrial()) await recordHealthBefore(runtime, selfUpdater.version, watched);
  const pocketId = upgradeCutShort(runtime.stateDir, PLATFORM_IMAGES.pocketId) ? undefined : pocketIdHeld(runtime.stateDir);
  // A test server never backs up: the repository is the real server's (D91).
  const backup = test ? undefined : backupPlan(instance.platform, instance.apps, secrets, config.backupRepository);
  const doorCaddyfile = async (authClosed: boolean): Promise<string> =>
    generateCaddyfile(instance.platform, await runningApps(runtime, withStatusApp(instance.platform, instance.apps)), instance.sites, { authClosed }).caddyfile;
  const guard: PocketIdGuard = {
    hint: (image) => upgradeHint(image, readUpgrade(runtime.stateDir)),
    upgrade: async (image, ensure) => {
      const current = (await runtime.docker.inspectContainer(PLATFORM_CONTAINERS.pocketId))?.Config.Image;
      if (!upgradeNeeded(current, image, readUpgrade(runtime.stateDir))) return undefined;
      return upgradePocketId({
        runtime,
        secrets,
        ...(backup ? { plan: backup } : {}),
        door: { close: async () => ensureCaddy(runtime, await doorCaddyfile(true), changes), open: async () => reloadCaddy(runtime, await doorCaddyfile(false)) },
        canGoBack: selfUpdater?.previous() !== undefined,
        log: config.log ?? (() => undefined),
      }, image, ensure);
    },
  };
  // A test server sends no mail: it is a copy of the platform, not the platform.
  await ensureBase(runtime, secrets, domain, test ? undefined : instance.platform.mail, changes, {
    postgresOnly: rebuild?.waiting === true || pocketId !== undefined,
    // A test server is a copy, thrown away: it upgrades nothing and writes no backup.
    ...(test ? {} : { pocketId: guard }),
  });
  if (rebuild?.waiting) {
    // Nothing else until restore-platform has brought the data back: no
    // Pocket ID, no app, no Caddy, no backup.
    return { status: changes.length > 0 ? "applied" : "unchanged", commit, changes, failures: await platformChecks(runtime, alertsProblem), rebuild };
  }
  if (pocketId) {
    // Without Pocket ID the apps' OIDC clients cannot be checked: the apps and
    // Caddy are left as they run, as when Pocket ID fails to start. The nightly
    // backup still runs.
    const failures = await platformChecks(runtime, alertsProblem);
    if (pocketId === "interrupted") {
      failures.push({ app: "(platform)", message: "a restore of Pocket ID's database was interrupted: Pocket ID stays stopped until: bivy restore pocket-id (runbook section 22)" });
    }
    return { status: changes.length > 0 ? "applied" : "unchanged", commit, changes, failures, ...(backup ? { backup } : {}), ...(rebuild ? { rebuild } : {}), apiToken: apiToken(secrets), pocketIdHeld: true };
  }

  const context = {
    runtime,
    secrets,
    domain,
    postgres: postgresServer(secrets),
    pocketId: new PocketId(pocketIdUrl(), secrets.pocket_id.static_api_key),
    checkout: config.checkout,
    ageKey: config.ageKey,
  };
  const results: AppResult[] = [];
  for (const app of instance.apps) {
    try {
      results.push(await ensureApp(context, app));
    } catch (error) {
      results.push({ name: app.name, routed: await isRunning(runtime, app), changes: [], failure: (error as Error).message });
    }
  }
  const status = statusApp(instance.platform);
  if (status) {
    try {
      results.push(
        await ensureApp(context, status, {
          networks: [PLATFORM_NETWORKS.internal.name],
          env: {
            BIVOUAC_API_URL: `http://${runtime.self ?? "bivouac-reconciler"}:${API_PORT}`,
            BIVOUAC_API_TOKEN: apiToken(secrets),
            BIVOUAC_STATUS_GROUPS: status.groups.join(","),
          },
        }),
      );
    } catch (error) {
      results.push({ name: status.name, routed: await isRunning(runtime, status), changes: [], failure: (error as Error).message });
    }
  }
  for (const result of results) changes.push(...result.changes);

  const routed = withStatusApp(instance.platform, instance.apps).filter((app) => results.find((result) => result.name === app.name)?.routed);
  const { caddyfile } = generateCaddyfile(instance.platform, routed, instance.sites, { localCerts: test });
  await ensureCaddy(runtime, caddyfile, changes);

  const failures: PassFailure[] = results.flatMap((result) => (result.failure
    ? [{ app: result.name, message: result.failure, about: `${watched.find((app) => app.name === result.name)?.image}:${result.routed ? "up" : "down"}` }]
    : []));
  // An app that already failed on its own is said once.
  failures.push(...(await brokenByUpdate(runtime, watched)).filter((entry) => !failures.some((failure) => failure.app === entry.app)));
  failures.push(...(await platformChecks(runtime, alertsProblem)));
  if (instance.platform.backup && !secrets.backup) {
    failures.push({ app: "(platform)", message: "platform.yml names a backup destination, but 'backup' is missing from the secrets file" });
  }
  return {
    status: changes.length > 0 ? "applied" : "unchanged",
    commit,
    changes,
    failures,
    ...(backup ? { backup } : {}),
    ...(rebuild ? { rebuild } : {}),
    apiToken: apiToken(secrets),
    ...(secrets.updates ? { updates: { token: secrets.updates.github_token, repository: instance.platform.repository.replace(/^git@github\.com:|\.git$/g, "") } } : {}),
  };
}

/** What every pass checks about the platform itself, whatever else it did. */
async function platformChecks(runtime: Runtime, alertsProblem: string | undefined): Promise<{ app: string; message: string }[]> {
  const failures: { app: string; message: string }[] = [];
  if (alertsProblem) failures.push({ app: "(platform)", message: alertsProblem });
  const keysProblem = sshKeysProblem(runtime.stateDir);
  if (keysProblem) failures.push({ app: "(platform)", message: keysProblem });
  if (runtime.metadataCheck && (await isReachable(runtime.metadataCheck))) {
    failures.push({
      app: "(platform)",
      message: `containers can reach the metadata service (${runtime.metadataCheck}): its block is missing (D7)`,
    });
  }
  return failures;
}

/**
 * Caddy reads the Caddyfile from the state directory. A new container reads
 * it at startup; a running one is reloaded through `docker exec` (its admin
 * API only listens inside the container, D53). If Caddy refuses the new
 * file, it keeps running its previous config, and the previous file is put
 * back so a restart cannot pick up the refused one and the next pass tries
 * again.
 */
async function ensureCaddy(runtime: Runtime, caddyfile: string, changes: string[]): Promise<void> {
  const directory = join(runtime.stateDir, "caddy");
  const { path, previous, changed } = writeCaddyfile(runtime, caddyfile);
  if (changed) changes.push("Caddyfile");
  const result = await ensureService(runtime, changes, {
    name: PLATFORM_CONTAINERS.caddy,
    image: PLATFORM_IMAGES.caddy,
    networks: { [PLATFORM_NETWORKS.apps.name]: null, [PLATFORM_NETWORKS.internal.name]: CADDY_INTERNAL_ADDRESS },
    ports: runtime.caddyPorts,
    mounts: [
      { type: "bind", source: directory, target: "/etc/caddy", readOnly: true },
      // Certificates and Caddy's own state: losing them only means asking
      // for new certificates.
      { type: "volume", source: "bivouac-caddy-data", target: "/data" },
      { type: "volume", source: "bivouac-caddy-config", target: "/config" },
    ],
    // 127.0.0.1, not localhost: in Caddy's image `localhost` is ::1, where
    // the admin API does not listen (observed on caddy:2.11.9).
    healthCheck: { test: ["wget", "-qO-", "http://127.0.0.1:2019/config/"], intervalSeconds: 30, startPeriodSeconds: 30 },
  });
  if (changed && result === "unchanged") await applyCaddyfile(runtime, path, previous);
}

function writeCaddyfile(runtime: Runtime, caddyfile: string): { path: string; previous: string | undefined; changed: boolean } {
  const path = join(runtime.stateDir, "caddy", "Caddyfile");
  const previous = existsSync(path) ? readFileSync(path, "utf8") : undefined;
  return { path, previous, changed: writeIfChanged(path, caddyfile) };
}

async function applyCaddyfile(runtime: Runtime, path: string, previous: string | undefined): Promise<void> {
  // Whatever goes wrong, a timeout included, the file must not say what Caddy may not serve.
  const putBack = () => previous !== undefined && writeIfChanged(path, previous);
  let reload: Awaited<ReturnType<Runtime["docker"]["exec"]>>;
  try {
    reload = await runtime.docker.exec(PLATFORM_CONTAINERS.caddy, [
      "caddy", "reload", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile",
    ]);
  } catch (error) {
    putBack();
    throw error;
  }
  if (reload.exitCode !== 0) {
    putBack();
    throw new Error(`Caddy refused the new Caddyfile: ${reload.stderr.trim().split("\n").pop()}`);
  }
}

/** Another Caddyfile for the Caddy that runs, in the middle of a pass. Without one, nobody can come in anyway. */
async function reloadCaddy(runtime: Runtime, caddyfile: string): Promise<void> {
  const { path, previous, changed } = writeCaddyfile(runtime, caddyfile);
  if (!changed || !(await runtime.docker.inspectContainer(PLATFORM_CONTAINERS.caddy))?.State.Running) return;
  await applyCaddyfile(runtime, path, previous);
}

/** The apps Caddy should keep serving in the middle of a pass: those that run (a failed one is stopped, D21). */
async function runningApps(runtime: Runtime, apps: AppManifest[]): Promise<AppManifest[]> {
  const running: AppManifest[] = [];
  for (const app of apps) if (await isRunning(runtime, app)) running.push(app);
  return running;
}

/**
 * Whether an app that met an error keeps its route: a registry or Pocket ID
 * that does not answer must not take off line a version that still runs (a
 * version that failed its health check is stopped, D21).
 */
async function isRunning(runtime: Runtime, app: AppManifest): Promise<boolean> {
  return (await runtime.docker.inspectContainer(appContainerName(app.name)).catch(() => undefined))?.State.Running === true;
}
