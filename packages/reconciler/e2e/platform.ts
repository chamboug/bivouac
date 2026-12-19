/**
 * The miniature platform: the real reconciler image, run against a
 * throwaway instance repo, creates the real base services (Postgres, Pocket
 * ID, Caddy) and a small test app on the local Docker engine. Used by the
 * end-to-end tests and by `npm run platform:up` (D43).
 *
 * Nothing here is secret: the age key and the master secret are generated
 * for each run and thrown away with it.
 *
 * Every container, network and volume it touches is named `bivouac…`: it
 * must not run on a machine that hosts a real Bivouac instance.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PLATFORM_IMAGES } from "../../manifest/src/platform.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(here, "..", "..", "..");

export const RECONCILER_IMAGE = "bivouac-reconciler:dev";
export const MAIL_PASSWORD = "e2e-mail-password-not-a-secret";
/**
 * The same image under the names platform.yml accepts: the "running"
 * version, a "newer" one, and a "broken" one (the test app, which cannot
 * run the reconciler's self-test).
 */
export const RECONCILER_RUNNING = "ghcr.io/example/bivouac-reconciler:sha-e2e0000";
export const RECONCILER_NEWER = "ghcr.io/example/bivouac-reconciler:sha-e2e0001";
export const RECONCILER_BROKEN = "ghcr.io/example/bivouac-reconciler:sha-e2ebad0";
/** A reconciler whose Caddy image never becomes healthy: the test app stands in for it (D109). */
export const RECONCILER_BAD_CADDY = "ghcr.io/example/bivouac-reconciler:sha-e2ebad1";
/** A reconciler whose Pocket ID is "newer" and works: the same image under a later version (D115, part 5). */
export const RECONCILER_NEW_POCKET_ID = "ghcr.io/example/bivouac-reconciler:sha-e2e0002";
export const NEW_POCKET_ID = "ghcr.io/example/pocket-id:v9.0.0";
/** One whose Pocket ID changes the database, then never becomes healthy. */
export const RECONCILER_BAD_POCKET_ID = "ghcr.io/example/bivouac-reconciler:sha-e2ebad2";
/** A new Pocket ID and a Caddy that does not start, in one jump. */
export const RECONCILER_BAD_BOTH = "ghcr.io/example/bivouac-reconciler:sha-e2ebad3";
export const BAD_POCKET_ID = "ghcr.io/example/pocket-id:v9.9.9";
export const TEST_APP_IMAGE = "bivouac-test-app:dev";
/** A version of the test app that never becomes healthy. */
export const BROKEN_APP_IMAGE = "bivouac-test-app:broken";
/** A version Docker cannot even start: its command does not exist. */
export const UNSTARTABLE_APP_IMAGE = "bivouac-test-app:unstartable";
/** The test app, standing in for the status page (only a `bivouac-status` image is accepted there). */
export const STATUS_IMAGE = "ghcr.io/example/bivouac-status:sha-e2e0000";
export const DOMAIN = "apps.bivouac.localhost";
/** Caddy's fixed address on the internal network (see PLATFORM_NETWORKS). */
export const CADDY_ADDRESS = "10.209.1.10";
export const INTERNAL_NETWORK = "bivouac-internal";
const SOPS_IMAGE = "ghcr.io/getsops/sops:v3.13.3";
const ALPINE_IMAGE = "alpine:3.24";
const CURL_IMAGE = "curlimages/curl:8.23.0";

export interface CommandResult {
  status: number;
  stdout: string;
  stderr: string;
}

export function run(command: string, args: string[], options: { cwd?: string; input?: string } = {}): CommandResult {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  return { status: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
}

export function docker(...args: string[]): string {
  const result = run("docker", args);
  if (result.status !== 0) throw new Error(`docker ${args.slice(0, 2).join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

function build(tag: string, dockerfile: string): void {
  const built = run("docker", ["build", "--quiet", "--tag", tag, "-"], { input: dockerfile });
  if (built.status !== 0) throw new Error(`could not build ${tag}: ${built.stderr}`);
}

/** The same reconciler, naming `other` in place of one of its base images. */
function reconcilerWith(tag: string, image: string, other: string): void {
  const file = "packages/manifest/dist/platform.js";
  build(tag, `FROM ${RECONCILER_IMAGE}\nRUN grep -q '${image}' ${file} && sed -i 's|${image}|${other}|' ${file}\n`);
}

/** Builds the reconciler image from this checkout and the test app. */
export function buildImages(): void {
  docker("build", "--quiet", "--file", join(REPO_ROOT, "packages/reconciler/Dockerfile"), "--tag", RECONCILER_IMAGE, REPO_ROOT);
  docker("build", "--quiet", "--tag", TEST_APP_IMAGE, join(here, "test-app"));
  build(BROKEN_APP_IMAGE, `FROM ${TEST_APP_IMAGE}\nENV TEST_FAIL_HEALTH=1\nCMD ["sh", "-c", "echo broken on purpose; exec node /app/server.mjs"]\n`);
  build(UNSTARTABLE_APP_IMAGE, `FROM ${TEST_APP_IMAGE}\nCMD ["/no/such/command"]\nENTRYPOINT []\n`);
  docker("tag", RECONCILER_IMAGE, RECONCILER_RUNNING);
  docker("tag", RECONCILER_IMAGE, RECONCILER_NEWER);
  docker("tag", TEST_APP_IMAGE, RECONCILER_BROKEN);
  // The same reconciler, with the test app as its Caddy image: it runs, but
  // never answers Caddy's health check.
  reconcilerWith(RECONCILER_BAD_CADDY, PLATFORM_IMAGES.caddy, TEST_APP_IMAGE);
  if (run("docker", ["image", "inspect", PLATFORM_IMAGES.pocketId]).status !== 0) docker("pull", "--quiet", PLATFORM_IMAGES.pocketId);
  docker("tag", PLATFORM_IMAGES.pocketId, NEW_POCKET_ID);
  reconcilerWith(RECONCILER_NEW_POCKET_ID, PLATFORM_IMAGES.pocketId, NEW_POCKET_ID);
  const both = "packages/manifest/dist/platform.js";
  build(RECONCILER_BAD_BOTH, `FROM ${RECONCILER_NEW_POCKET_ID}\nRUN grep -q '${PLATFORM_IMAGES.caddy}' ${both} && sed -i 's|${PLATFORM_IMAGES.caddy}|${TEST_APP_IMAGE}|' ${both}\n`);
  // The Postgres image is published for x86 only (D25), which a Mac has to be told.
  build(BAD_POCKET_ID, `FROM --platform=linux/amd64 ${PLATFORM_IMAGES.postgres}\nENTRYPOINT ["sh", "-c", "psql \\"$(cat /run/secrets/bivouac/db_connection_string)\\" -c 'CREATE TABLE IF NOT EXISTS public.migrated_by_new(step int)'; sleep 3600"]\n`);
  reconcilerWith(RECONCILER_BAD_POCKET_ID, PLATFORM_IMAGES.pocketId, BAD_POCKET_ID);
  docker("tag", TEST_APP_IMAGE, STATUS_IMAGE);
}

/**
 * Removes everything the reconciler creates: containers, networks, volumes.
 * Refuses to run on a machine that holds a real instance's age key.
 */
export function destroyPlatform(): void {
  if (existsSync("/etc/bivouac/age.key")) {
    throw new Error("/etc/bivouac/age.key exists: this looks like a real Bivouac server, refusing to remove anything");
  }
  const containers = docker("ps", "--all", "--quiet", "--filter", "label=bivouac.managed=true");
  if (containers) docker("rm", "--force", "--volumes", ...containers.split("\n"));
  run("docker", ["rm", "--force", "bivouac-reconciler"]);
  run("docker", ["network", "rm", "bivouac", INTERNAL_NETWORK]);
  const volumes = docker("volume", "ls", "--quiet", "--filter", "name=^bivouac-");
  if (volumes) docker("volume", "rm", "--force", ...volumes.split("\n"));
}

export interface Platform {
  /** Temporary folder holding everything below. */
  root: string;
  /** The instance repo (a local Git repo the reconciler clones). */
  repo: string;
  /** The reconciler's state directory, mounted at the same path. */
  state: string;
  ageKey: string;
  masterSecret: string;
  staticApiKey: string;
  /** Writes a file in the instance repo and commits it. */
  commit(files: Record<string, string | null>, message: string): void;
}

export const ALERT_TOKEN = "fake-pushover-token-for-tests";
export const RESTIC_PASSWORD = "fake-restic-password-for-tests";

/**
 * A fresh instance repo, created from `template/` like `bivy init` will do,
 * with an encrypted secrets file. The real path is used everywhere: on a
 * Mac, tmpdir() is a symbolic link Docker would not resolve the same way.
 */
export function createPlatform(): Platform {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "bivouac-e2e-")));
  const repo = join(root, "instance");
  const state = join(root, "state");
  const keys = join(root, "keys");
  mkdirSync(state);
  mkdirSync(keys, { mode: 0o700 });
  cpSync(join(REPO_ROOT, "template"), repo, { recursive: true });

  run("docker", ["run", "--rm", "--volume", `${keys}:/keys`, ALPINE_IMAGE, "sh", "-c",
    "apk add -q age >/dev/null && age-keygen -o /keys/age.key 2>/dev/null && chmod 644 /keys/age.key"]);
  const ageKey = join(keys, "age.key");
  const recipient = /age1[0-9a-z]+/.exec(readFileSync(ageKey, "utf8"))?.[0];
  if (!recipient) throw new Error("could not generate a test age key");

  const masterSecret = randomBytes(32).toString("hex");
  const staticApiKey = randomBytes(24).toString("hex");
  const plain = [
    `master_secret: ${masterSecret}`,
    "pocket_id:",
    `  encryption_key: ${randomBytes(32).toString("base64")}`,
    `  static_api_key: ${staticApiKey}`,
    "mail:",
    `  password: ${MAIL_PASSWORD}`,
    "backup:",
    `  restic_password: ${RESTIC_PASSWORD}`,
    "  b2_key_id: fake-id",
    "  b2_application_key: fake-key",
    "alerts:",
    `  pushover_token: ${ALERT_TOKEN}`,
    "  pushover_user: fake-user",
    "  healthchecks:",
    "    heartbeat: https://hc-ping.invalid/heartbeat",
    "    backup: https://hc-ping.invalid/backup",
    "    restore: https://hc-ping.invalid/restore",
    "",
  ].join("\n");
  mkdirSync(join(repo, "secrets"), { recursive: true });
  writeFileSync(join(repo, ".sops.yaml"), `creation_rules:\n  - age: ${recipient}\n`);
  writeFileSync(join(root, "platform.yaml"), plain);
  const encrypted = run("docker", ["run", "--rm", "--volume", `${root}:/work`, "--workdir", "/work", SOPS_IMAGE,
    "encrypt", "--age", recipient, "--input-type", "yaml", "--output-type", "yaml", "platform.yaml"]);
  rmSync(join(root, "platform.yaml"));
  if (encrypted.status !== 0) throw new Error(`sops encrypt failed: ${encrypted.stderr}`);
  writeFileSync(join(repo, "secrets", "platform.sops.yaml"), encrypted.stdout);

  const sshKey = readFileSync(join(REPO_ROOT, "packages/manifest/fixtures/ssh-key.pub"), "utf8").trim();
  writeFileSync(join(repo, "platform.yml"), [
    `domain: ${DOMAIN}`,
    "repository: git@github.com:example/bivouac-platform.git",
    "reconciler:",
    `  image: ${RECONCILER_RUNNING}`,
    "mail:",
    "  host: smtp.example.invalid",
    "  from: contact@example.invalid",
    "  user: contact@example.invalid",
    "",
  ].join("\n"));
  writeFileSync(join(repo, "ssh-keys.yml"), `keys:\n  - name: fixture\n    key: ${sshKey}\n`);
  const git = (...args: string[]) => {
    const result = run("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { cwd: repo });
    if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr}`);
  };
  git("init", "--quiet", "--initial-branch=main");
  const commit = (files: Record<string, string | null>, message: string) => {
    for (const [file, content] of Object.entries(files)) {
      if (content === null) rmSync(join(repo, file), { force: true });
      else {
        mkdirSync(dirname(join(repo, file)), { recursive: true });
        writeFileSync(join(repo, file), content);
      }
    }
    git("add", "--all");
    git("commit", "--quiet", "--allow-empty", "--message", message);
  };
  commit({}, "initial");
  return { root, repo, state, ageKey, masterSecret, staticApiKey, commit };
}

/**
 * The reconciler container's options: the Docker socket, the instance repo
 * (read through `file://`), the state directory at the same path and the
 * age key, exactly as the systemd unit will mount them in production.
 */
function reconcilerOptions(platform: Platform, ageKey: string, ports: string): string[] {
  return [
    "--name", "bivouac-reconciler",
    "--volume", "/var/run/docker.sock:/var/run/docker.sock",
    "--volume", `${platform.repo}:${platform.repo}:ro`,
    "--volume", `${platform.state}:${platform.state}`,
    "--volume", `${ageKey}:/etc/bivouac/age.key:ro`,
    "--env", `BIVOUAC_REPOSITORY=file://${platform.repo}`,
    "--env", `BIVOUAC_STATE_DIR=${platform.state}`,
    "--env", `BIVOUAC_CADDY_PORTS=${ports}`,
    "--env", "BIVOUAC_HEALTH_TIMEOUT=60",
    "--env", `BIVOUAC_RECONCILER_IMAGE=${RECONCILER_RUNNING}`,
    // No metadata service to protect here; on CI runners, the cloud's own
    // is reachable at that address. Tested on its own (see the tests).
    "--env", "BIVOUAC_METADATA_CHECK=off",
  ];
}

export interface PassOutput {
  status: number;
  /** The JSON lines the reconciler logged. */
  logs: { message: string; [key: string]: unknown }[];
}

/**
 * Runs one reconciler pass (`main.js once`), or another command of
 * main.js, and returns its exit code and logs.
 */
export function runOnce(
  platform: Platform,
  options: { ageKey?: string; ports?: string; env?: Record<string, string>; args?: string[]; command?: string; image?: string } = {},
): PassOutput {
  const result = run("docker", [
    "run", "--rm",
    ...reconcilerOptions(platform, options.ageKey ?? platform.ageKey, options.ports ?? ""),
    ...Object.entries(options.env ?? {}).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
    ...(options.image ? ["--env", `BIVOUAC_RECONCILER_IMAGE=${options.image}`] : []),
    options.image ?? RECONCILER_IMAGE, "node", "packages/reconciler/dist/main.js", options.command ?? "once", ...(options.args ?? []),
  ]);
  const logs = result.stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as PassOutput["logs"][number]);
  if (logs.length === 0) throw new Error(`the reconciler printed nothing: ${result.stderr}`);
  return { status: result.status, logs };
}

/**
 * A reconciler container that does nothing on its own, for commands run in it
 * with `docker exec`, as bivy restore does on the server (D101).
 */
export function startIdleReconciler(platform: Platform, env: Record<string, string> = {}): void {
  docker("run", "--detach",
    ...reconcilerOptions(platform, platform.ageKey, ""),
    ...Object.entries(env).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
    "--entrypoint", "sleep", RECONCILER_IMAGE, "infinity");
}

/**
 * Runs the reconciler's loop on `image`, as systemd would start a version on
 * trial, until it exits by itself (at most `seconds`). Its JSON lines.
 */
export function runLoopUntilExit(platform: Platform, image: string, env: Record<string, string>, seconds: number): PassOutput {
  startLoop(platform, image, env);
  return waitLoop(seconds);
}

export function startLoop(platform: Platform, image: string, env: Record<string, string>): void {
  docker("run", "--detach",
    ...reconcilerOptions(platform, platform.ageKey, ""),
    "--env", `BIVOUAC_RECONCILER_IMAGE=${image}`,
    "--env", "BIVOUAC_INTERVAL_SECONDS=10",
    "--env", "BIVOUAC_ALERTS=off",
    ...Object.entries(env).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
    image);
}

/** Waits for the loop to exit by itself, then removes it. */
export function waitLoop(seconds: number): PassOutput {
  try {
    const waited = spawnSync("docker", ["wait", "bivouac-reconciler"], { encoding: "utf8", timeout: seconds * 1000 });
    const logs = run("docker", ["logs", "bivouac-reconciler"]).stdout
      .split("\n")
      .filter((line) => line.startsWith("{"))
      .map((line) => JSON.parse(line) as { message: string });
    return { status: waited.status === 0 ? Number(waited.stdout.trim()) : -1, logs };
  } finally {
    run("docker", ["rm", "--force", "bivouac-reconciler"]);
  }
}

/** Starts the reconciler in the background, passing every 10 s (local platform). */
export function startReconciler(platform: Platform, ports: string, env: Record<string, string> = {}): void {
  docker("run", "--detach", "--restart", "unless-stopped",
    ...reconcilerOptions(platform, platform.ageKey, ports),
    ...Object.entries(env).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
    "--env", "BIVOUAC_INTERVAL_SECONDS=10",
    // Fake credentials: the local platform must never try to alert anyone.
    "--env", "BIVOUAC_ALERTS=off",
    RECONCILER_IMAGE);
}

/**
 * An HTTPS request through Caddy, from a container on the internal network
 * (where Caddy has a fixed address).
 * Caddy serves `*.localhost` names with its own local certificate authority
 * (verified, Caddy 2.11.9), hence `--insecure`.
 */
export function throughCaddy(host: string, path: string, method = "GET", headers: string[] = [], include = false): { status: number; body: string } {
  const result = run("docker", ["run", "--rm", "--network", INTERNAL_NETWORK, CURL_IMAGE,
    "--silent", "--insecure", "--path-as-is", "--max-time", "10", "--write-out", "\n%{http_code}", ...(include ? ["--include"] : []),
    ...headers.flatMap((header) => ["--header", header]),
    "--request", method, "--resolve", `${host}:443:${CADDY_ADDRESS}`, `https://${host}${path}`]);
  const lines = result.stdout.split("\n");
  return { status: Number(lines.pop()), body: lines.join("\n") };
}

export interface Answer {
  status: number;
  /** Header names in lower case; a header sent several times has several values. */
  headers: Record<string, string[]>;
  body: string;
}

/**
 * A browser of sorts, through Caddy as a visitor would come: it keeps the
 * cookies each host sets and sends them back, and never follows redirects
 * (the tests read where they go).
 */
export class Visitor {
  private readonly cookies = new Map<string, Map<string, string>>();

  request(host: string, path: string, options: { method?: string; json?: unknown; form?: Record<string, string>; headers?: string[] } = {}): Answer {
    const jar = this.cookies.get(host) ?? new Map<string, string>();
    const data = options.json !== undefined
      ? ["--header", "Content-Type: application/json", "--data-binary", JSON.stringify(options.json)]
      : options.form ? ["--header", "Content-Type: application/x-www-form-urlencoded", "--data-binary", new URLSearchParams(options.form).toString()] : [];
    const result = run("docker", ["run", "--rm", "--network", INTERNAL_NETWORK, CURL_IMAGE,
      "--silent", "--insecure", "--max-time", "10", "--include",
      "--request", options.method ?? (data.length > 0 ? "POST" : "GET"),
      // As a browser would send them: Pocket ID checks where requests come from.
      "--header", `Origin: https://${host}`,
      ...(jar.size > 0 ? ["--header", `Cookie: ${[...jar].map(([name, value]) => `${name}=${value}`).join("; ")}`] : []),
      ...(options.headers ?? []).flatMap((header) => ["--header", header]),
      ...data,
      "--resolve", `${host}:443:${CADDY_ADDRESS}`, `https://${host}${path}`]);
    if (result.status !== 0) throw new Error(`curl failed for ${host}${path}: ${result.stderr}`);
    const split = result.stdout.indexOf("\r\n\r\n");
    const [statusLine, ...lines] = result.stdout.slice(0, split).split("\r\n");
    const headers: Record<string, string[]> = {};
    for (const line of lines) {
      const colon = line.indexOf(":");
      const name = line.slice(0, colon).trim().toLowerCase();
      (headers[name] ??= []).push(line.slice(colon + 1).trim());
    }
    for (const cookie of headers["set-cookie"] ?? []) {
      const [pair = ""] = cookie.split(";");
      const equals = pair.indexOf("=");
      const name = pair.slice(0, equals);
      const value = pair.slice(equals + 1);
      if (value === "" || /max-age=(0|-)/i.test(cookie)) jar.delete(name);
      else jar.set(name, value);
    }
    this.cookies.set(host, jar);
    return { status: Number(/^HTTP\/\S+ (\d+)/.exec(statusLine ?? "")?.[1]), headers, body: result.stdout.slice(split + 4) };
  }
}

/** YAML encrypted with SOPS for the platform's age key, like `sops encrypt` on the owner's Mac. */
export function encryptForPlatform(platform: Platform, yaml: string): string {
  const recipient = /age1[0-9a-z]+/.exec(readFileSync(join(platform.repo, ".sops.yaml"), "utf8"))?.[0];
  if (!recipient) throw new Error("no age recipient in .sops.yaml");
  const work = mkdtempSync(join(platform.root, "sops-"));
  writeFileSync(join(work, "plain.yaml"), yaml);
  const encrypted = run("docker", ["run", "--rm", "--volume", `${work}:/work`, "--workdir", "/work", SOPS_IMAGE,
    "encrypt", "--age", recipient, "--input-type", "yaml", "--output-type", "yaml", "plain.yaml"]);
  rmSync(work, { recursive: true, force: true });
  if (encrypted.status !== 0) throw new Error(`sops encrypt failed: ${encrypted.stderr}`);
  return encrypted.stdout;
}

/** A call to Pocket ID's API, straight to its container (not through Caddy). */
export function pocketIdApi(platform: Platform, method: string, path: string, json?: unknown): { status: number; body: unknown } {
  const result = run("docker", ["run", "--rm", "--network", INTERNAL_NETWORK, CURL_IMAGE,
    "--silent", "--max-time", "10", "--write-out", "\n%{http_code}", "--request", method,
    ...(json === undefined ? [] : ["--header", "Content-Type: application/json", "--data", JSON.stringify(json)]),
    "--header", `X-API-KEY: ${platform.staticApiKey}`, `http://bivouac-pocket-id:1411${path}`]);
  const lines = result.stdout.split("\n");
  const status = Number(lines.pop());
  const text = lines.join("\n");
  return { status, body: text ? (JSON.parse(text) as unknown) : undefined };
}

/** Pocket ID's token endpoint with a bogus code: `invalid_grant` means the secret is right. */
export function tokenAnswer(clientId: string, secret: string): string {
  const result = run("docker", ["run", "--rm", "--network", INTERNAL_NETWORK, CURL_IMAGE,
    "--silent", "--max-time", "10", "--user", `${clientId}:${secret}`,
    "--data", "grant_type=authorization_code&code=x&redirect_uri=https://invalid",
    "http://bivouac-pocket-id:1411/api/oidc/token"]);
  return (JSON.parse(result.stdout) as { error: string }).error;
}

/**
 * Runs SQL as `user` with a password, through the platform network like an
 * app would. Not through 127.0.0.1: the image trusts local connections
 * without a password (its default pg_hba.conf), which would hide a wrong one.
 */
export function psql(user: string, password: string, database: string, sql: string): CommandResult {
  return run("docker", ["exec", "--env", `PGPASSWORD=${password}`, "bivouac-postgres",
    "psql", "--host", "bivouac-postgres", "--username", user, "--dbname", database,
    "--no-align", "--tuples-only", "--command", sql]);
}

/** A request to the reconciler's internal API from a throwaway container on `network`. */
export function callApi(network: string, method: string, path: string, token?: string): { status: number; body: string } {
  const result = run("docker", ["run", "--rm", "--network", network, CURL_IMAGE,
    "--silent", "--max-time", "10", "--write-out", "\n%{http_code}", "--request", method,
    ...(token ? ["--header", `Authorization: Bearer ${token}`] : []), `http://bivouac-reconciler:8080${path}`]);
  const lines = result.stdout.split("\n");
  return { status: Number(lines.pop()), body: lines.join("\n") };
}

/** Whether a container on the apps network can open a connection to `url`. */
export function reachableFromApps(url: string): boolean {
  return run("docker", ["run", "--rm", "--network", "bivouac", CURL_IMAGE, "--silent", "--max-time", "5", "--output", "/dev/null", url]).status === 0;
}

export function inspect<T = Record<string, unknown>>(name: string): T {
  return (JSON.parse(docker("inspect", name)) as T[])[0] as T;
}

/**
 * A file the reconciler wrote in its state directory, read as root through
 * a container: on Linux it belongs to root, with no access for others.
 * Undefined when it does not exist.
 */
export function readStateFile(platform: Platform, file: string): string | undefined {
  const result = run("docker", ["run", "--rm", "--volume", `${platform.state}:/state:ro`, ALPINE_IMAGE, "cat", `/state/${file}`]);
  return result.status === 0 ? result.stdout : undefined;
}

/** Removes a file from the state directory, as root (see readStateFile). */
export function removeStateFile(platform: Platform, file: string): void {
  docker("run", "--rm", "--volume", `${platform.state}:/state`, ALPINE_IMAGE, "rm", "-f", `/state/${file}`);
}

/** Writes a file in the state directory, as root, the way a host script would. */
export function writeStateFile(platform: Platform, file: string, content: string): void {
  const result = run("docker", ["run", "--rm", "--interactive", "--volume", `${platform.state}:/state`, ALPINE_IMAGE,
    "sh", "-c", `mkdir -p "$(dirname /state/${file})" && cat > /state/${file}`], { input: content });
  if (result.status !== 0) throw new Error(`could not write ${file}: ${result.stderr}`);
}
