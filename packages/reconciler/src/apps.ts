import { AUTH_SUBDOMAIN, PLATFORM_NETWORKS, appContainerName, envReferences, type AppManifest } from "@bivouacjs/core";
import type { Runtime } from "./base.js";
import { readAppRecord, writeAppRecord, type AppRecord } from "./app-record.js";
import { createBody, ensureContainer, fingerprint, waitFor, type ContainerSpec, type EnsureResult } from "./containers.js";
import { appBeingRestored, interruptedRestore } from "./lock.js";
import { PocketId } from "./pocket-id.js";
import { MissingDatabaseError, ensureKnownDatabase } from "./known-databases.js";
import { connectionString, databaseName, type PostgresServer } from "./postgres.js";
import { decryptAppSecrets, deriveSecret, registryLogin, type PlatformSecrets } from "./secrets.js";

/**
 * Where an `oidc` app receives the user back from Pocket ID, on each of its
 * hosts. A platform convention, to be followed by the app template (layer 4).
 * Third-party apps with a fixed path will need a manifest field.
 */
export const OIDC_CALLBACK_PATH = "/auth/callback";

export interface AppResult {
  name: string;
  /** True when the app is running and healthy: only then does Caddy route to it. */
  routed: boolean;
  changes: string[];
  failure?: string;
}

export interface AppContext {
  runtime: Runtime;
  secrets: PlatformSecrets;
  domain: string;
  postgres: PostgresServer;
  pocketId: PocketId;
  /** The instance repo and the age key, for the apps' own secrets (D97). */
  checkout: string;
  ageKey: string;
}

/**
 * Every app's ceilings, so that one app (a leak, a runaway job, an attack)
 * cannot take the 4 GB server, Postgres or Pocket ID down with it: 1 GiB of
 * memory, 512 processes. Fixed for now; a manifest field when an app needs more.
 */
export const APP_LIMITS = { memoryBytes: 1024 ** 3, pids: 512 };

/** Sessions one app may hold in Postgres (the shared layer opens at most 5). */
export const APP_CONNECTION_LIMIT = 20;

/**
 * What only the platform's own apps get: the status page lives on the
 * internal network, out of the apps' reach, and receives the API token.
 */
export interface PlatformAppOptions {
  networks: string[];
  env: Record<string, string>;
}

/**
 * One app: its database, its OIDC client, then its container. A new
 * container must pass its health check before Caddy routes to it. If it does
 * not, it is refused until its manifest changes (D21), and the last image that
 * worked comes back meanwhile (D115, part 3): migrations only add, so it runs
 * on the migrated database. With no such image, or if it fails too, the app
 * stays stopped.
 */
export async function ensureApp(context: AppContext, app: AppManifest, platformApp?: PlatformAppOptions): Promise<AppResult> {
  const changes: string[] = [];
  const { runtime } = context;
  if (runtime.pausedApps.has(app.name)) return { name: app.name, routed: true, changes };
  // Stopped on purpose by a restore of its data (restore.ts): left alone meanwhile.
  if (appBeingRestored(runtime.stateDir) === app.name) return { name: app.name, routed: true, changes };
  if (interruptedRestore(runtime.stateDir, app.name)) {
    return { name: app.name, routed: false, changes, failure: "a restore of its data was interrupted: it stays stopped until it is restored again (runbook section 14)" };
  }
  let appSecrets: Record<string, string>;
  try {
    appSecrets = decryptAppSecrets(context.checkout, app, context.ageKey);
  } catch (error) {
    // Its running version keeps its route: a secret that cannot be read
    // must not take a working app off line. Reported, and nothing changes.
    const running = (await runtime.docker.inspectContainer(appContainerName(app.name)))?.State?.Running === true;
    return { name: app.name, routed: running, changes, failure: (error as Error).message };
  }
  const container = appContainerName(app.name);
  let values: Record<string, string>;
  try {
    values = await appValues(context, app, changes);
  } catch (error) {
    if (!(error instanceof MissingDatabaseError)) throw error;
    // Removed rather than stopped: a stopped container means a failed
    // deployment (D21), and this app must start by itself once its data is back.
    if (await runtime.docker.inspectContainer(container)) {
      await runtime.docker.stopContainer(container);
      await runtime.docker.removeContainer(container);
      changes.push(`container ${container} removed`);
    }
    return {
      name: app.name,
      routed: false,
      changes,
      failure: `its database has disappeared, and is not created again empty: the app is stopped. Bring its data back with: bivy restore ${app.name}`,
    };
  }

  const { docker } = runtime;
  const spec = (image: string): ContainerSpec => ({
    name: container,
    image,
    networks: Object.fromEntries((platformApp?.networks ?? [PLATFORM_NETWORKS.apps.name]).map((network) => [network, null])),
    // The app's own secrets first: they cannot use the platform's names
    // (checked twice), and the platform's values would win anyway.
    env: { ...appSecrets, ...appEnvironment(app, values), ...platformApp?.env },
    limits: APP_LIMITS,
    mounts: Object.entries(app.volumes).map(([volume, target]) => ({
      type: "volume" as const,
      // `_` appears in neither an app nor a volume name: two apps can
      // never end up with the same volume.
      source: `${container}_${volume}`,
      target,
    })),
  });
  // App images may be private (D17): pulled with the GHCR token.
  const pull = async (image: string) => {
    const login = registryLogin(context.secrets, image);
    try {
      await runtime.pull(image, login);
    } catch (error) {
      // Say which secret to renew: a rejected token stops every GHCR app.
      const message = (error as Error).message;
      if (login && /denied|unauthorized/i.test(message)) {
        throw new Error(`${message} (GHCR refused the token in the secrets file: expired, revoked, or no access to this image?)`);
      }
      throw error;
    }
  };
  const healthy = () => waitFor(() => checkHealth(container, app), runtime.healthTimeout, `${app.name}'s health check`);
  const ensure = async (image: string) => {
    const result = await ensureContainer(docker, spec(image), pull, { restartStopped: false });
    if (result !== "unchanged" && result !== "left-stopped") changes.push(`container ${container} ${result}`);
    return result;
  };

  const wanted = fingerprint(createBody(spec(app.image)));
  const record = readAppRecord(runtime.stateDir, app.name);
  // Anything that changes the container (image, settings, secrets) gets a new try.
  const refused = record.refused?.spec === wanted ? record.refused : undefined;
  const wentBack = (entry: NonNullable<AppRecord["refused"]>) =>
    `the version ${entry.image} did not start (${entry.reason}): the previous one, ${entry.back}, is back until the manifest changes`;

  // Set when Docker itself could not start the new image, now or in a pass cut short.
  let notStarted: string | undefined;
  let result: EnsureResult;
  try {
    result = await ensure(refused?.back ?? app.image);
  } catch (error) {
    const made = await docker.inspectContainer(container);
    // Before that point (a failed download), the version that runs is untouched.
    if (refused || made?.Config.Image !== app.image || made.State.Running) throw error;
    notStarted = (error as Error).message;
    result = "left-stopped";
  }
  const elsewhere = !refused && record.good !== undefined && record.good !== app.image;
  if (result === "left-stopped" && elsewhere) notStarted ??= "Docker could not start it";
  else if (result === "left-stopped") {
    if (notStarted) return { name: app.name, routed: false, changes, failure: notStarted };
    return { name: app.name, routed: false, changes, failure: "failed its health check earlier: fix the image and change the manifest" };
  }
  if (result === "unchanged") {
    if (refused) return { name: app.name, routed: true, changes, failure: wentBack(refused) };
    // On a server from before this record, or after a check cut short: only an image seen working is one to go back to.
    // And a version refused before is tried again if the manifest returns to it later.
    if ((record.good !== app.image || record.refused) && (await checkHealth(container, app)) === true) writeAppRecord(runtime.stateDir, app.name, { good: app.image });
    return { name: app.name, routed: true, changes };
  }
  try {
    if (notStarted) throw new Error(notStarted);
    await healthy();
    if (refused) return { name: app.name, routed: true, changes, failure: wentBack(refused) };
    writeAppRecord(runtime.stateDir, app.name, { good: app.image });
    return { name: app.name, routed: true, changes };
  } catch (error) {
    const reason = (error as Error).message;
    const back = record.good;
    if (refused || !back || back === app.image) {
      await docker.stopContainer(container);
      return { name: app.name, routed: false, changes, failure: refused ? `${wentBack(refused)}, but does not start either: ${reason}` : reason };
    }
    // Its container is about to be replaced: what it said is the only trace of why.
    const said = await docker.logs(container, { lines: 100 }).catch(() => "");
    const entry = { spec: wanted, image: app.image, back, reason };
    writeAppRecord(runtime.stateDir, app.name, { good: back, refused: entry }, said);
    try {
      await ensure(back);
      await healthy();
      return { name: app.name, routed: true, changes, failure: wentBack(entry) };
    } catch (second) {
      if (await docker.inspectContainer(container)) await docker.stopContainer(container);
      return { name: app.name, routed: false, changes, failure: `${wentBack(entry)}, but does not start either: ${(second as Error).message}` };
    }
  }
}

/** The values an app may receive, computed from the manifest and the master secret. */
async function appValues(context: AppContext, app: AppManifest, changes: string[]): Promise<Record<string, string>> {
  const { secrets, domain, postgres, pocketId } = context;
  const hosts = [`${app.name}.${domain}`, ...app.domains];
  const values: Record<string, string> = { "app.url": `https://${hosts[0]}` };

  if (app.database) {
    const database = {
      name: databaseName(app.name),
      password: deriveSecret(secrets.master_secret, `db:${databaseName(app.name)}`),
      extensions: app.database.extensions,
      connectionLimit: APP_CONNECTION_LIMIT,
    };
    changes.push(...(await ensureKnownDatabase(context.runtime.stateDir, postgres, database)));
    values["db.url"] = connectionString(postgres, database);
  }

  if (app.auth === "oidc") {
    const secret = deriveSecret(secrets.master_secret, `oidc:${app.name}`);
    changes.push(
      ...(await pocketId.ensureClient({
        id: app.name,
        callbackUrls: hosts.map((host) => `https://${host}${OIDC_CALLBACK_PATH}`),
        logoutCallbackUrls: hosts.map((host) => `https://${host}/`),
        secret,
        groups: app.groups,
      })),
    );
    values["oidc.issuer"] = `https://${AUTH_SUBDOMAIN}.${domain}`;
    values["oidc.clientId"] = app.name;
    values["oidc.clientSecret"] = secret;
  }

  // An app that signs its own users in keeps its sessions with this key
  // (D97): derived, so it survives a rebuild and nobody has to store it.
  if (app.auth === "local") values["session.secret"] = deriveSecret(secrets.master_secret, `session:${app.name}`);

  // Claude's client for the app's MCP (D85), or none. Only oidc apps can
  // have one: other apps never call the identity provider.
  const mcpClient = `${app.name}-mcp`;
  if (app.auth === "oidc" && app.mcp) {
    const resource = `https://${hosts[0]}/mcp`;
    changes.push(...(await pocketId.ensureMcpClient({ id: mcpClient, app: app.name, resource, groups: app.groups })));
    values["mcp.resource"] = resource;
  } else if (app.auth === "oidc") {
    changes.push(...(await pocketId.removeMcpClient(mcpClient)));
  }
  return values;
}

/**
 * The standard variables (D19), then the manifest's `env` block with its
 * `${...}` references replaced. The schema already refused references to
 * values the app does not have; SMTP is not provided yet.
 */
export function appEnvironment(app: AppManifest, values: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = { PORT: String(app.port) };
  if (values["db.url"]) env.DATABASE_URL = values["db.url"];
  if (values["oidc.issuer"]) {
    env.OIDC_ISSUER = values["oidc.issuer"];
    env.OIDC_CLIENT_ID = values["oidc.clientId"] ?? "";
    env.OIDC_CLIENT_SECRET = values["oidc.clientSecret"] ?? "";
  }
  if (values["mcp.resource"]) env.MCP_RESOURCE = values["mcp.resource"];
  if (values["session.secret"]) env.SESSION_SECRET = values["session.secret"];
  for (const [key, template] of Object.entries(app.env)) {
    for (const reference of envReferences(template)) {
      if (values[reference] === undefined) {
        throw new Error(`apps/${app.name}.yml: \${${reference}} is not available yet on this platform`);
      }
    }
    env[key] = template.replace(/\$\{([^}]*)\}/g, (_, reference: string) => values[reference] ?? "");
  }
  return env;
}

/**
 * Called by the reconciler itself over the platform network, so an app
 * image needs no `curl` inside. Any 2xx answer is healthy. An app with
 * `health: false` only has to stay running.
 */
export async function checkHealth(container: string, app: AppManifest): Promise<true | string> {
  if (app.health === false) return true;
  try {
    // No redirects: an app must not send the reconciler elsewhere.
    const response = await fetch(`http://${container}:${app.port}${app.health}`, {
      redirect: "manual",
      signal: AbortSignal.timeout(3000),
    });
    return response.ok ? true : `answering HTTP ${response.status}`;
  } catch (error) {
    return `unreachable (${(error as Error).cause instanceof Error ? ((error as Error).cause as Error).message : (error as Error).message})`;
  }
}
