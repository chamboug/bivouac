import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  AUTH_SUBDOMAIN,
  CADDY_INTERNAL_ADDRESS,
  PLATFORM_CONTAINERS,
  PLATFORM_IMAGES,
  PLATFORM_NETWORKS,
  POCKET_ID_PORT,
  type PlatformConfig,
} from "@bivouacjs/core";
import { MANAGED_LABEL, ensureContainer, waitHealthy, type ContainerSpec, type EnsureResult } from "./containers.js";
import type { Docker } from "./docker.js";
import { MissingDatabaseError, ensureKnownDatabase } from "./known-databases.js";
import { closePlatformDatabases, connectionString, type PostgresServer } from "./postgres.js";
import { SecretsError, deriveSecret, type PlatformSecrets, type RegistryLogin } from "./secrets.js";

type MailConfig = NonNullable<PlatformConfig["mail"]>;

/**
 * Everything the reconciler needs to know about where it runs. In
 * production these come from the systemd unit placed by Ignition.
 */
export interface Runtime {
  docker: Docker;
  /**
   * Generated files (Caddyfile, secret files). Must be mounted at the SAME
   * path on the host and in the reconciler's container: the containers it
   * creates name host paths. Checked at startup by `checkStateMount`.
   */
  stateDir: string;
  /** The reconciler's own container, joined to both platform networks. Unset when not in a container. */
  self?: string;
  /** Ports Caddy publishes on the host, e.g. `{ "443/tcp": ["443"] }`. */
  caddyPorts: Record<string, string[]>;
  /** Pulls an image, with the registry login when one is given. */
  pull: (image: string, login?: RegistryLogin) => Promise<void>;
  /** Seconds to wait for a base service or an app to become healthy. */
  healthTimeout: number;
  /** Apps stopped on purpose by a running backup: a pass must leave them alone (D20). */
  pausedApps: Set<string>;
  /** `host:port` of the metadata service, which must be out of reach (D7); unset: not checked. */
  metadataCheck?: string;
}

export const POSTGRES_PORT = 5432;
const SECRETS_TARGET = "/run/secrets/bivouac";

/** Pocket ID's own database, outside the app namespace (app names cannot start with `bivouac`). */
export const POCKET_ID_DATABASE = "bivouac_pocket_id";

export function postgresServer(secrets: PlatformSecrets): PostgresServer {
  return {
    host: PLATFORM_CONTAINERS.postgres,
    port: POSTGRES_PORT,
    superuserPassword: deriveSecret(secrets.master_secret, "postgres:superuser"),
  };
}

export function pocketIdUrl(): string {
  return `http://${PLATFORM_CONTAINERS.pocketId}:${POCKET_ID_PORT}`;
}

/** One passkey a month per browser, not one per app per day (D102). */
export const POCKET_ID_SESSION_DAYS = 30;

/**
 * Pocket ID reads its application settings from the environment only with
 * `UI_CONFIG_DISABLED` (verified, v2.19.2): Git stays the source of truth,
 * and the settings screen becomes read-only. `SMTP_TLS` defaults to `none`,
 * so it is always set; `starttls` refuses a server that does not offer it.
 */
export function pocketIdConfigEnv(mail: MailConfig | undefined): Record<string, string> {
  return {
    UI_CONFIG_DISABLED: "true",
    // Invitations only: open signup stays refused, and the pages that create
    // and use invitation links are hidden unless this is set (verified).
    ALLOW_USER_SIGNUPS: "withToken",
    // How long a sign-in at Pocket ID lasts, in minutes (default 60, verified
    // v2.19.2). An app's own session lasts a day; past it, the app sends the
    // browser back here and the round trip is silent while this one is valid.
    // The token is not extended on use; a disabled or deleted account is
    // refused at once, since Pocket ID reloads the user on every request.
    SESSION_DURATION: String(POCKET_ID_SESSION_DAYS * 24 * 60),
    ...(mail && {
      SMTP_HOST: mail.host,
      SMTP_PORT: String(mail.port),
      SMTP_FROM: mail.from,
      SMTP_USER: mail.user,
      SMTP_TLS: "starttls",
      SMTP_PASSWORD_FILE: `${SECRETS_TARGET}/smtp_password`,
    }),
  };
}

function mailPassword(secrets: PlatformSecrets): string {
  const password = secrets.mail?.password;
  if (!password) throw new SecretsError("platform.yml names a mail account, but mail.password is missing from the secrets file");
  return password;
}

/** The reconciler reaches Postgres, Pocket ID and the apps by name, on both platform networks. */
export async function joinPlatformNetworks(runtime: Runtime): Promise<void> {
  if (!runtime.self) return;
  const self = await runtime.docker.inspectContainer(runtime.self);
  if (!self) throw new Error(`the reconciler's own container '${runtime.self}' does not exist`);
  for (const network of Object.values(PLATFORM_NETWORKS)) {
    if (!self.NetworkSettings.Networks[network.name]) await runtime.docker.connectNetwork(network.name, runtime.self);
  }
}

/** How Pocket ID moves to another image (pocket-id-upgrade.ts), given by the pass. */
export interface PocketIdGuard {
  /** Undefined when nothing but the usual is needed. */
  upgrade: (image: string, ensure: () => Promise<EnsureResult>) => Promise<EnsureResult | undefined>;
  /** Added to the error when it does not start. */
  hint: (image: string) => string;
}

/**
 * The networks, Postgres and Pocket ID, each healthy before the next one
 * starts. Caddy comes last, once the apps' routes are known (see pass.ts).
 */
export async function ensureBase(
  runtime: Runtime,
  secrets: PlatformSecrets,
  domain: string,
  mail: MailConfig | undefined,
  changes: string[],
  options: { postgresOnly?: boolean; pocketId?: PocketIdGuard } = {},
): Promise<void> {
  const { docker } = runtime;
  const both = { [PLATFORM_NETWORKS.apps.name]: null, [PLATFORM_NETWORKS.internal.name]: null };
  for (const network of Object.values(PLATFORM_NETWORKS)) {
    if (!(await docker.networkExists(network.name))) {
      await docker.createNetwork(network.name, network, { [MANAGED_LABEL]: "true" });
      changes.push(`network ${network.name}`);
    }
  }
  await joinPlatformNetworks(runtime);

  const server = postgresServer(secrets);
  const postgresSecrets = join(runtime.stateDir, "secrets", "postgres");
  const postgresInputs = writeSecretFiles(postgresSecrets, { superuser_password: server.superuserPassword }, changes);
  await ensureService(runtime, changes, {
    name: PLATFORM_CONTAINERS.postgres,
    image: PLATFORM_IMAGES.postgres,
    // On both networks: apps and Pocket ID both have a database.
    networks: both,
    inputs: postgresInputs,
    env: { POSTGRES_PASSWORD_FILE: `${SECRETS_TARGET}/superuser_password` },
    // Time to finish a checkpoint when replaced, rather than a crash recovery at the next start.
    stopTimeoutSeconds: 90,
    mounts: [
      { type: "volume", source: "bivouac-postgres-data", target: "/var/lib/postgresql" },
      { type: "bind", source: postgresSecrets, target: SECRETS_TARGET, readOnly: true },
    ],
    // Over TCP: during its first start the image runs a temporary server on
    // the Unix socket only, which pg_isready would wrongly call ready
    // (observed on postgis/postgis:18-3.7).
    healthCheck: { test: ["pg_isready", "-h", "127.0.0.1", "-U", "postgres"], intervalSeconds: 10, startPeriodSeconds: 120 },
  });

  await closePlatformDatabases(server);
  // A rebuilt server waiting for its data (D91): Pocket ID must not create
  // its tables in an empty database before the restore loads them.
  if (options.postgresOnly) return;

  const pocketIdDatabase = {
    name: POCKET_ID_DATABASE,
    password: deriveSecret(secrets.master_secret, `db:${POCKET_ID_DATABASE}`),
    extensions: [],
  };
  try {
    changes.push(...(await ensureKnownDatabase(runtime.stateDir, server, pocketIdDatabase)));
  } catch (error) {
    if (!(error instanceof MissingDatabaseError)) throw error;
    throw new Error(`Pocket ID's database has disappeared, and is not created again empty: nobody could sign in. Bring it back with: bivy restore pocket-id. If every app lost its data too: bivy rebuild`);
  }

  const pocketIdSecrets = join(runtime.stateDir, "secrets", "pocket-id");
  const pocketIdInputs = writeSecretFiles(
    pocketIdSecrets,
    {
      encryption_key: secrets.pocket_id.encryption_key,
      static_api_key: secrets.pocket_id.static_api_key,
      db_connection_string: connectionString(server, pocketIdDatabase),
      ...(mail && { smtp_password: mailPassword(secrets) }),
    },
    changes,
  );
  const spec: ContainerSpec = {
    name: PLATFORM_CONTAINERS.pocketId,
    image: PLATFORM_IMAGES.pocketId,
    // Internal network only: apps never reach Pocket ID except through
    // Caddy, which refuses its first-admin page (D15).
    networks: { [PLATFORM_NETWORKS.internal.name]: null },
    inputs: pocketIdInputs,
    // Settings verified in Pocket ID v2.19.2's source and binary (D52).
    env: {
      APP_URL: `https://${AUTH_SUBDOMAIN}.${domain}`,
      // Only Caddy may tell Pocket ID the client's real IP (D27).
      TRUST_PROXY: CADDY_INTERNAL_ADDRESS,
      ALLOW_INSECURE_CALLBACK_URLS: "false",
      // No heartbeat to analytics.pocket-id.org.
      ANALYTICS_DISABLED: "true",
      // Uploaded logos and pictures go to Postgres, hence into its backups.
      FILE_BACKEND: "database",
      DB_CONNECTION_STRING_FILE: `${SECRETS_TARGET}/db_connection_string`,
      ENCRYPTION_KEY_FILE: `${SECRETS_TARGET}/encryption_key`,
      STATIC_API_KEY_FILE: `${SECRETS_TARGET}/static_api_key`,
      ...pocketIdConfigEnv(mail),
    },
    mounts: [{ type: "bind", source: pocketIdSecrets, target: SECRETS_TARGET, readOnly: true }],
    healthCheck: { test: ["/app/pocket-id", "healthcheck"], intervalSeconds: 30, startPeriodSeconds: 60 },
  };
  const upgraded = await options.pocketId?.upgrade(spec.image, () => ensureContainer(docker, spec, runtime.pull, { restartStopped: true }));
  if (upgraded) {
    if (upgraded !== "unchanged") changes.push(`container ${spec.name} ${upgraded}`);
    return;
  }
  try {
    // An older Pocket ID refuses a database a newer one migrated (verified
    // in v2.19.3: "downgrades are not allowed"): no automatic way back (D109).
    await ensureService(runtime, changes, spec, { rollBack: false });
  } catch (error) {
    throw new Error(`${(error as Error).message}${options.pocketId?.hint(spec.image) ?? ""}`);
  }
}

/**
 * A base service whose container this pass created or recreated, and which
 * did not become healthy: on a reconciler version on trial, the sign of a
 * base image that does not work, so the version goes back (D109).
 */
export class BaseServiceError extends Error {}

/**
 * A base service: created or updated, restarted if stopped, then waited for.
 * `rollBack: false` for a service whose older image cannot run on what the
 * newer one left (Pocket ID refuses a database a newer version migrated):
 * going back would not bring it back, and would stop a version that was
 * only slow to migrate. Its failure is an ordinary failed pass, with an alert.
 */
export async function ensureService(runtime: Runtime, changes: string[], spec: ContainerSpec, options: { rollBack?: boolean } = {}): Promise<EnsureResult> {
  const result = await ensureContainer(runtime.docker, spec, runtime.pull, { restartStopped: true });
  if (result !== "unchanged") changes.push(`container ${spec.name} ${result}`);
  try {
    await waitHealthy(runtime.docker, spec.name, runtime.healthTimeout);
  } catch (error) {
    if (options.rollBack !== false && (result === "created" || result === "recreated")) {
      throw new BaseServiceError(`${spec.name} (${spec.image}) did not become healthy once ${result}: ${(error as Error).message}`);
    }
    throw error;
  }
  return result;
}

/**
 * Writes one directory of secret files for a container. The parent
 * `secrets/` directory is closed to everyone but root on the host; the
 * container only mounts its own subdirectory (the daemon resolves the bind
 * mount, so the container never crosses the parent), whose files it can
 * read whatever its user. No ownership change: Docker Desktop's file sharing
 * does not let the container's root bypass permissions, so the same code
 * runs on a Mac and on the server.
 *
 * Written without a trailing newline: with `_FILE` variables it would become
 * part of the secret. Returns a fingerprint of the files, for `inputs`.
 */
export function writeSecretFiles(directory: string, files: Record<string, string>, changes: string[]): string {
  mkdirSync(dirname(directory), { recursive: true });
  chmodSync(dirname(directory), 0o700);
  mkdirSync(directory, { recursive: true });
  chmodSync(directory, 0o755);
  let changed = false;
  for (const [name, content] of Object.entries(files)) {
    if (writeIfChanged(join(directory, name), content, 0o444)) changed = true;
  }
  if (changed) changes.push(`secret files ${directory}`);
  return createHash("sha256").update(JSON.stringify(files)).digest("hex");
}

/** Writes atomically (temporary file, then rename), only if the content changed. */
export function writeIfChanged(path: string, content: string, mode = 0o644): boolean {
  if (existsSync(path) && readFileSync(path, "utf8") === content) {
    chmodSync(path, mode);
    return false;
  }
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  rmSync(temporary, { force: true });
  writeFileSync(temporary, content, { mode });
  chmodSync(temporary, mode);
  renameSync(temporary, path);
  return true;
}

/**
 * Refuses to run if the state directory is not mounted at the same path on
 * the host: the containers created by the reconciler would then mount empty
 * host directories instead of the generated files.
 */
export async function checkStateMount(docker: Docker, self: string, stateDir: string): Promise<void> {
  const info = await docker.inspectContainer(self);
  const mount = info?.Mounts.find((entry) => entry.Destination === stateDir);
  if (!mount || mount.Type !== "bind" || mount.Source !== stateDir) {
    throw new Error(
      `${stateDir} must be bind-mounted at the same path on the host (--volume ${stateDir}:${stateDir}): ` +
        `the containers the reconciler creates mount files from it by their host path`,
    );
  }
}
