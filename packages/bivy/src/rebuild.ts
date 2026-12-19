import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { AUTH_SUBDOMAIN, loadInstance, type AppManifest, type PlatformConfig, type SshKeys } from "@bivouacjs/core";
import type { CodeReport } from "./app-code.js";
import { GitHub, repositoryPath } from "./github.js";
import { Hetzner, orderableTypes, type FirewallRule, type Image, type Labels } from "./hetzner.js";
import { HOST_KEY_PATH, keyPart, withHostKey, type HostKeyPair } from "./hostkey.js";
import { buildButane, compileButane, firstAddress } from "./ignition.js";
import type { Remote } from "./remote.js";
import { sentenceFor, type Choice, type Guide, type Progress } from "./guide.js";

/**
 * `bivy rebuild --test` (D91): a temporary copy of the platform, rebuilt
 * from the latest nightly copy on a server billed by the hour, checked, then
 * destroyed. It never touches the real server, its IPs, the DNS, or the
 * backup repository other than to read.
 *
 * It runs in steps recorded in a state file, so an interruption is resumed,
 * or cleaned up with `--cleanup`. The server's SSH host key is known in
 * advance: `bivy` places a provisional one with the Ignition config, and the
 * server replaces it with its own over the first, verified, connection,
 * before anything else is sent (hostkey.ts).
 */

/** Every resource a test creates carries it; only resources carrying it are ever deleted. */
export const TEST_LABEL = "bivouac-rebuild-test";
/** Tried in this order when no location is given: the server type decides. */
export const LOCATIONS = ["fsn1", "nbg1", "hel1"];
export const DEFAULT_SERVER_TYPE = "cx23";
const MINIMUM = { memory: 4, disk: 40 };
const RECONCILER = "docker exec bivouac-reconciler node packages/reconciler/dist/main.js";

/** What a test and a real rebuild both record, step by step. */
export interface RunState {
  run: string;
  startedAt: string;
  ipv6Network?: string;
  ipv4?: string;
  /** The provisional host key placed with the Ignition config (public part only). */
  provisionalKey?: string;
  /** The host key the server made itself, recorded over a verified connection. */
  hostKey?: string;
  done: string[];
  timings: Record<string, number>;
  /** The backup copy to bring back, when it is not the latest nightly one. */
  snapshot?: string;
  /** The owner wants an older copy, to choose from the list once the server can read the backups. */
  olderCopy?: boolean;
}

export interface TestState extends RunState {
  location: string;
  serverType: string;
  hourly: number;
  image: number;
  firewallId?: number;
  ipv6Id?: number;
  serverId?: number;
  ipv4Id?: number;
  deployKeyId?: number;
}

/** What the steps shared by a test and a real rebuild need. */
export type CommonDependencies = Pick<RebuildDependencies, "remote" | "scanHostKey" | "ageKey" | "stateFile" | "knownHosts" | "log" | "sleep" | "now" | "guide" | "progress" | "prepareAgeKey">;

export interface RebuildDependencies {
  /** The instance repo, read and validated (by default from the directory given). */
  instance?: () => { platform: PlatformConfig; sshKeys: SshKeys; apps: AppManifest[] };
  hetzner: Hetzner;
  /** Created when first needed: the token is only asked for then. */
  github: () => GitHub;
  remote: (host: string) => Remote;
  scanHostKey: (host: string) => { line: string; fingerprint: string } | undefined;
  /** A provisional host key for the server; its private part is only ever sent as user-data. */
  newHostKey: () => HostKeyPair;
  /** The Mac's public IPv4, the only address the test server lets in. */
  publicIpv4: () => Promise<string>;
  /** The Ignition config, for a server whose IPv6 is this address. */
  ignition: (ipv6: string) => string;
  /** The age key's content, read only when it is placed. */
  ageKey: () => Buffer;
  /** Finds the age key before anything is created, asking for it if need be: a wrong key is caught early. */
  prepareAgeKey?: () => Promise<void>;
  /** Present when a person is at the terminal: the questions are asked. Absent, flags and defaults decide. */
  guide?: Guide | undefined;
  /** How the steps are shown; absent, one line per step. */
  progress?: Progress | undefined;
  /** An HTTPS request to the test server, under a name of the platform. */
  probe: (host: string, address: string, path: string) => { status: number; body: string };
  /** The same request to the real platform, read only. */
  probeReal: (host: string, path: string) => { status: number; body: string };
  /** What is worth a look in the code of an app, from its image's name (app-code.ts). */
  appCode?: ((image: string) => CodeReport) | undefined;
  stateFile: string;
  knownHosts: string;
  log: (message: string) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

export interface TestOptions {
  root: string;
  location?: string | undefined;
  serverType?: string | undefined;
  keep: boolean;
  /** The backup copy to bring back (restic's ID); the latest nightly one by default. */
  snapshot?: string | undefined;
  /** Rent the server without asking (a person at the terminal is asked otherwise). */
  yes?: boolean;
}

export class RebuildError extends Error {}

export function readState<T extends RunState = TestState>(path: string): T | undefined {
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function saveState(path: string, state: RunState): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(`${path}.new`, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${path}.new`, path);
}

export function instanceOf(root: string): { platform: PlatformConfig; sshKeys: SshKeys; apps: AppManifest[] } {
  const instance = loadInstance(root);
  if (instance.errors.length > 0 || !instance.platform || !instance.sshKeys) {
    throw new RebuildError(`the instance repo is invalid: run 'bivy validate ${root}' first`);
  }
  if (!instance.platform.backup) throw new RebuildError("platform.yml names no backup: there is nothing to rebuild from");
  return { platform: instance.platform, sshKeys: instance.sshKeys, apps: instance.apps };
}

/** The newest Flatcar snapshot (D65): x86, available, the highest version. */
export function newestFlatcar(images: Image[]): Image {
  const version = (image: Image) => (image.labels["flatcar-version"] ?? "0").split(".").map(Number);
  const usable = images
    .filter((image) => image.status === "available" && image.architecture === "x86" && image.labels.os === "flatcar")
    .sort((a, b) => {
      const [x, y] = [version(a), version(b)];
      for (let index = 0; index < Math.max(x.length, y.length); index++) {
        const difference = (x[index] ?? 0) - (y[index] ?? 0);
        if (difference !== 0) return difference;
      }
      return a.id - b.id;
    });
  const newest = usable.at(-1);
  if (!newest) throw new RebuildError("no Flatcar snapshot is available in the Hetzner project (runbook section 4)");
  return newest;
}

/**
 * Only the age identity the instance's secrets are encrypted for, not every
 * key in the file (it may hold others). SOPS key files carry each key's
 * public key in a comment just above it (`# public key: age1…`).
 */
export function instanceIdentity(keyFile: string, sopsConfig: string): Buffer {
  const recipients: string[] = sopsConfig.match(/age1[0-9a-z]{58}/g) ?? [];
  const lines = keyFile.split("\n");
  for (const [index, line] of lines.entries()) {
    const recipient = /^# public key: (age1[0-9a-z]{58})$/.exec(line.trim())?.[1];
    const secret = lines[index + 1]?.trim();
    if (recipient && recipients.includes(recipient) && secret && /^AGE-SECRET-KEY-1[0-9A-Z]+$/.test(secret)) {
      return Buffer.from(`# public key: ${recipient}\n${secret}\n`);
    }
  }
  throw new RebuildError("the age key file holds no key for the recipients of .sops.yaml (each key needs its '# public key:' line)");
}

const RUN_PATTERN = /^\d{12}-[0-9a-f]{4}$/;
const SNAPSHOT_PATTERN = /^[0-9a-f]{8,64}$/;

/** Only the Mac may reach the test server: it holds a full copy of the data. */
export function testFirewallRules(ipv4: string): FirewallRule[] {
  const octets = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ipv4)?.slice(1).map(Number);
  if (!octets || octets.some((octet) => octet > 255)) throw new RebuildError(`'${ipv4}' is not an IPv4 address`);
  const source = [`${ipv4}/32`];
  return [
    { description: "SSH", direction: "in", protocol: "tcp", port: "22", source_ips: source },
    { description: "HTTP", direction: "in", protocol: "tcp", port: "80", source_ips: source },
    { description: "HTTPS", direction: "in", protocol: "tcp", port: "443", source_ips: source },
    { description: "HTTP/3", direction: "in", protocol: "udp", port: "443", source_ips: source },
  ];
}

export const step = async (deps: CommonDependencies, state: RunState, name: string, work: () => Promise<void>) => {
  if (state.done.includes(name)) return;
  const begin = deps.now();
  const sentence = sentenceFor(name);
  if (deps.progress) deps.progress.start(sentence);
  else deps.log(`· ${name}`);
  try {
    await work();
  } catch (error) {
    deps.progress?.fail(sentence);
    throw error;
  }
  state.done.push(name);
  state.timings[name] = Math.round((deps.now() - begin) / 1000);
  deps.progress?.stop(sentence, state.timings[name]);
  saveState(deps.stateFile, state);
};

/** A restic snapshot ID, as the reconciler prints it and accepts it. */
export function checkedSnapshot(id: string): string;
export function checkedSnapshot(id: string | undefined): string | undefined;
export function checkedSnapshot(id: string | undefined): string | undefined {
  if (id === undefined) return undefined;
  if (!SNAPSHOT_PATTERN.test(id)) throw new RebuildError(`'${id}' is not a backup copy ID (8 to 64 hexadecimal characters, as the list of copies shows them)`);
  return id;
}

/** Text from the server or a state file, shown in the terminal: no control characters that could redraw it (rule 6 review). */
export const printable = (value: unknown): string => String(value).replace(/[\x00-\x1f\x7f-\x9f]/g, "?").slice(0, 200);

/** A date from a state file, for a person; the raw text when it is not one. */
export function shownDate(value: string): string {
  const time = Date.parse(value);
  return Number.isNaN(time) ? printable(value) : `${new Date(time).toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

/** Which data comes back: asked before anything is created or erased. */
export async function askWhichCopy(guide: Guide, real: boolean): Promise<boolean> {
  const older = await guide.select("Which data should come back?", [
    { value: "latest", label: real ? "The latest copy, made just before erasing (recommended)" : "The latest nightly copy (recommended)" },
    { value: "older", label: "An older copy", hint: real ? "everything written since that copy is LOST; you choose it from a list later" : "you choose it from a list once the test server is up" },
  ]);
  return older === "older";
}

/** The copies the server can read, newest first, as arrow-key choices. */
export function copyChoices(lines: { message: string; [key: string]: unknown }[]): Choice<string>[] {
  return lines
    .filter((line) => line.message === "copy" && typeof line.id === "string" && SNAPSHOT_PATTERN.test(line.id) && typeof line.time === "string")
    .map((line) => ({ id: line.id as string, time: line.time as string, tags: Array.isArray(line.tags) ? (line.tags as unknown[]).map(printable) : [] }))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
    .map((copy) => {
      const when = shownDate(copy.time).replace(/ UTC$/, "");
      const hint = copy.tags.includes("incomplete") ? "incomplete: something is missing from it" : copy.tags.includes("pre-restore") ? "one app only, taken before a restore" : copy.tags.includes("nightly") ? undefined : copy.tags.join(", ") || undefined;
      return { value: copy.id, label: `${when} UTC (${copy.id.slice(0, 8)})`, ...(hint ? { hint } : {}) };
    });
}

/** Runs a command on the server and fails loudly, without ever printing what was sent to it. */
export function must(remote: Remote, what: string, command: string, options: { input?: string | Buffer; timeoutMs?: number } = {}): string {
  const result = remote.run(command, options);
  if (result.status !== 0) throw new RebuildError(`${what} failed (exit ${result.status}): ${result.stderr.trim().split("\n").pop() ?? ""}`);
  return result.stdout;
}

export async function waitUntil(deps: Pick<CommonDependencies, "now" | "sleep">, what: string, timeoutMs: number, check: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = deps.now() + timeoutMs;
  while (!(await check())) {
    if (deps.now() > deadline) throw new RebuildError(`${what}: still not there after ${Math.round(timeoutMs / 60_000)} minutes`);
    await deps.sleep(10_000);
  }
}

/** JSON lines a reconciler command printed. */
export function jsonLines(output: string): { message: string; [key: string]: unknown }[] {
  return output
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as { message: string }];
      } catch {
        return [];
      }
    });
}

/** Where a test server can go: the wanted type first, where it can be ordered, then the cheapest others. */
export function testServerChoices(types: Parameters<typeof orderableTypes>[0], wanted: string, locations: string[]): Choice<string>[] {
  const offers = locations.flatMap((location) => orderableTypes(types, location, MINIMUM).map((type) => ({ location, ...type })));
  const first = offers.filter((offer) => offer.name === wanted);
  const others = offers.filter((offer) => offer.name !== wanted).sort((a, b) => a.hourly - b.hourly).slice(0, 6);
  return [...first, ...others].map((offer, index) => ({
    value: `${offer.location}/${offer.name}`,
    label: `${offer.name} in ${offer.location} (${LOCATION_NAMES[offer.location] ?? offer.location}), €${offer.hourly}/hour${index === 0 ? " (recommended)" : ""}`,
  }));
}

const LOCATION_NAMES: Record<string, string> = { fsn1: "Falkenstein", nbg1: "Nuremberg", hel1: "Helsinki" };

/** Chooses where the test server goes, and records it before anything is created. */
async function newState(deps: RebuildDependencies, options: TestOptions): Promise<TestState> {
  const { hetzner, guide } = deps;
  (deps.instance ?? (() => instanceOf(options.root)))();
  const snapshot = checkedSnapshot(options.snapshot);
  const image = newestFlatcar(await hetzner.snapshots("os=flatcar"));
  const wanted = options.serverType ?? DEFAULT_SERVER_TYPE;
  const types = await hetzner.serverTypes();
  const locations = options.location ? [options.location] : LOCATIONS;
  let choice = locations
    .map((location) => ({ location, type: orderableTypes(types, location, MINIMUM).find((entry) => entry.name === wanted) }))
    .find((entry) => entry.type);
  if (guide && !options.location && !options.serverType) {
    // A person chooses, the type that can be ordered first (D93).
    const choices = testServerChoices(types, wanted, locations);
    if (choices.length === 0) throw new RebuildError(`no server type of ${MINIMUM.memory} GB or more can be ordered in ${locations.join(", ")}`);
    const [location, name] = (await guide.select("Where should the test server go?", choices)).split("/") as [string, string];
    choice = { location, type: orderableTypes(types, location, MINIMUM).find((entry) => entry.name === name) };
  }
  if (!choice?.type) {
    const offers = locations.map((location) => `${location}: ${orderableTypes(types, location, MINIMUM).slice(0, 3).map((entry) => `${entry.name} €${entry.hourly}/h`).join(", ") || "none"}`);
    throw new RebuildError(`${wanted} cannot be ordered in ${locations.join(", ")}; choose --server-type and --location among:\n  ${offers.join("\n  ")}`);
  }
  const olderCopy = !snapshot && guide ? await askWhichCopy(guide, false) : false;
  // A wrong age key is found now, not after renting a server.
  await deps.prepareAgeKey?.();
  if (guide && !options.yes) {
    const go = await guide.confirm(`Rent a ${choice.type.name} in ${choice.location} now, at €${choice.type.hourly}/hour? The test takes about ten minutes, and the household's apps may send their notifications twice (D91).`);
    if (!go) throw new RebuildError("not confirmed: nothing was rented");
  }
  const stamp = new Date(deps.now()).toISOString().replace(/[-:T]/g, "").slice(0, 12);
  const state: TestState = {
    run: `${stamp}-${randomBytes(2).toString("hex")}`,
    startedAt: new Date(deps.now()).toISOString(),
    location: choice.location,
    serverType: choice.type.name,
    hourly: choice.type.hourly,
    image: image.id,
    done: [],
    timings: {},
    ...(snapshot ? { snapshot } : {}),
    ...(olderCopy ? { olderCopy } : {}),
  };
  saveState(deps.stateFile, state);
  deps.log(`Test ${state.run}: ${state.serverType} in ${state.location} (€${state.hourly}/hour incl. VAT), Flatcar ${image.labels["flatcar-version"]}.`);
  return state;
}

/** Creates the temporary resources, each step once, up to a server whose SSH answers. */
async function create(deps: RebuildDependencies, state: TestState): Promise<void> {
  const { hetzner } = deps;
  const labels: Labels = { [TEST_LABEL]: state.run };
  const name = `${TEST_LABEL}-${state.run}`;

  await step(deps, state, "firewall, open to this Mac only", async () => {
    const firewall = await hetzner.createFirewall(name, testFirewallRules(await deps.publicIpv4()), labels);
    state.firewallId = firewall.id;
  });
  await step(deps, state, "temporary IPv6", async () => {
    const ip = await hetzner.createPrimaryIpv6(name, state.location, labels);
    state.ipv6Id = ip.id;
    state.ipv6Network = ip.ip;
  });
  await step(deps, state, "server", async () => {
    if (!state.ipv6Network || state.ipv6Id === undefined || state.firewallId === undefined) throw new RebuildError("the state file is incomplete: run --cleanup");
    if (state.serverId !== undefined) {
      // Created by an interrupted run: wait for it rather than create another.
      await waitUntil(deps, "the server", 10 * 60_000, async () => (await hetzner.server(state.serverId as number))?.status === "running");
      if (state.ipv4Id !== undefined) await hetzner.labelPrimaryIp(state.ipv4Id, labels);
      return;
    }
    // The only secret ever sent as user-data: a host key replaced at the first connection (D91).
    const hostKey = deps.newHostKey();
    const userData = withHostKey(deps.ignition(firstAddress(state.ipv6Network)), hostKey);
    state.provisionalKey = keyPart(hostKey.publicKey);
    const { server, action } = await hetzner.createServer({
      name,
      server_type: state.serverType,
      location: state.location,
      image: String(state.image),
      user_data: userData,
      labels,
      firewalls: [{ firewall: state.firewallId }],
      public_net: { enable_ipv4: true, enable_ipv6: true, ipv6: state.ipv6Id },
    });
    state.serverId = server.id;
    if (!server.public_net.ipv4) throw new RebuildError("the server was created without an IPv4");
    state.ipv4 = server.public_net.ipv4.ip;
    state.ipv4Id = server.public_net.ipv4.id;
    saveState(deps.stateFile, state);
    await hetzner.waitAction(action);
    // The IPv4 Hetzner created with the server: labelled too, so a cleanup finds it.
    if (state.ipv4Id !== undefined) await hetzner.labelPrimaryIp(state.ipv4Id, labels);
  });
  await step(deps, state, "SSH answers", async () => {
    const ipv4 = state.ipv4;
    if (!ipv4) throw new RebuildError("the server has no IPv4");
    let seen: string | undefined;
    await waitUntil(deps, "the server's SSH", 5 * 60_000, () => {
      const scanned = deps.scanHostKey(ipv4);
      if (scanned) seen = scannedKey(scanned.line);
      return scanned !== undefined;
    });
    // Not a proof (anyone on the path could answer), only an early, clear
    // failure: the proof is the verified connection that follows.
    if (seen !== state.provisionalKey) throw new RebuildError("the server does not present the host key placed with its Ignition config: nothing was sent");
  });
}

/** `<host> ssh-ed25519 AAAA…` as ssh-keyscan prints it → `ssh-ed25519 AAAA…`. */
export function scannedKey(line: string): string {
  return keyPart(line.slice(line.indexOf(" ") + 1));
}

function writeKnownHosts(deps: CommonDependencies, state: RunState, key: string): void {
  const address = firstAddress(state.ipv6Network as string).replace(/\/64$/, "");
  mkdirSync(dirname(deps.knownHosts), { recursive: true, mode: 0o700 });
  writeFileSync(deps.knownHosts, `${state.ipv4},${address} ${key}\n`, { mode: 0o600 });
}

/** How a test and a real rebuild differ while the platform comes back. */
export interface BringBack {
  /** "init": a new platform, no data to bring back (bivy init): no marker, no restore. */
  mode: "test" | "rebuild" | "init";
  apps: AppManifest[];
  /** Makes the server's deploy key readable by GitHub: through the API for a test, by the owner for a real rebuild. */
  deployKey: (remote: Remote, title: string, publicKey: string) => Promise<void>;
  /** The deploy key's title on GitHub. */
  deployKeyTitle: string;
}

/**
 * From a server presenting its provisional host key to a restored, running
 * copy of the platform: the steps a test and a real rebuild share.
 */
export async function bringBack(deps: CommonDependencies, state: RunState, how: BringBack): Promise<void> {
  const { apps } = how;
  const ipv4 = state.ipv4;
  if (!ipv4 || !state.ipv6Network) throw new RebuildError("the state file is incomplete");
  if (!RUN_PATTERN.test(state.run)) throw new RebuildError(`the state file names an odd run '${state.run}'`);
  const remote = deps.remote(ipv4);

  await step(deps, state, "host key replaced", async () => {
    const provisional = state.provisionalKey;
    if (!provisional) throw new RebuildError("no provisional host key was recorded");
    // Interrupted once the new key was recorded: only that key is trusted
    // from then on. Never fall back to the provisional key, which the
    // user-data still holds: whoever reads it could make the new key's
    // connection fail on purpose and pose as the server (rule 6 review).
    if (state.hostKey) {
      writeKnownHosts(deps, state, state.hostKey);
      if (remote.run("true").status !== 0) {
        throw new RebuildError("the server does not answer with the host key recorded for it: nothing more was sent. Do not run again: find out why first (D91)");
      }
      return;
    }
    // Every connection below is checked against the provisional key, which
    // only this Mac and the user-data know, until the swap.
    writeKnownHosts(deps, state, provisional);
    const key = HOST_KEY_PATH;
    const fresh = keyPart(must(remote, "making the server's own host key", `sudo rm -f ${key}.new ${key}.new.pub && sudo ssh-keygen -q -t ed25519 -N '' -C bivouac-server -f ${key}.new && sudo cat ${key}.new.pub`));
    if (fresh === provisional) throw new RebuildError("the server's new host key is the provisional one");
    state.hostKey = fresh;
    saveState(deps.stateFile, state);
    // sshd is started per connection on Flatcar (sshd.socket, Accept=yes):
    // the next connection reads the new key, no restart needed.
    must(remote, "putting the server's own host key in place", `sudo mv -f ${key}.new.pub ${key}.pub && sudo mv -f ${key}.new ${key}`);
    writeKnownHosts(deps, state, fresh);
    must(remote, "connecting with the server's own host key", "true");
    const seen = deps.scanHostKey(ipv4);
    if (!seen || scannedKey(seen.line) !== fresh) throw new RebuildError("the server still presents another host key");
    deps.log("  the server replaced its provisional host key");
  });
  await step(deps, state, "first-boot checks", async () => {
    const out = must(remote, "first-boot checks", "grep -E '^(ID|VERSION)=' /etc/os-release; sudo test -d /etc/bivouac && echo bivouac-dir; systemctl is-active bivouac-reconciler; sudo nft list table inet bivouac_metadata >/dev/null && echo metadata-block; sudo sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication|allowusers) '");
    // os-release quotes its values (`ID="flatcar"`, seen on the first real run).
    const lines = out.split("\n").map((line) => line.trim().replace(/^(ID|VERSION)="(.*)"$/, "$1=$2"));
    // sshd's own settings as it applies them: a new Flatcar that stopped reading our drop-in
    // would otherwise leave port 22, open to all on the real server, less strict without a word.
    const ssh = lines.map((line) => line.toLowerCase());
    for (const expected of ["permitrootlogin no", "passwordauthentication no", "kbdinteractiveauthentication no", "allowusers core"]) {
      if (!ssh.includes(expected)) throw new RebuildError(`first-boot check: sshd does not apply '${expected}'`);
    }
    for (const expected of ["ID=flatcar", "bivouac-dir", "metadata-block"]) {
      if (!lines.includes(expected)) throw new RebuildError(`first-boot check: '${expected}' missing`);
    }
  });
  const marker = JSON.stringify({ mode: how.mode });
  if (how.mode !== "init") await step(deps, state, `rebuild marker (${how.mode} mode)`, async () => {
    // Before the deploy key and the age key: the first pass that can read Git must see it.
    must(remote, "placing the marker", "sudo sh -c 'umask 077; cat > /etc/bivouac/rebuild.json.tmp && mv /etc/bivouac/rebuild.json.tmp /etc/bivouac/rebuild.json'", { input: `${marker}\n` });
    if (must(remote, "reading the marker", "sudo cat /etc/bivouac/rebuild.json").trim() !== marker) throw new RebuildError("the marker did not arrive intact");
  });
  await step(deps, state, "deploy key", async () => {
    const title = how.deployKeyTitle;
    if (!/^[A-Za-z0-9._-]+$/.test(title)) throw new RebuildError(`odd deploy key title '${title}'`);
    const key = must(remote, "creating the deploy key", `sudo test -e /etc/bivouac/deploy_key || sudo ssh-keygen -q -t ed25519 -N '' -C ${title} -f /etc/bivouac/deploy_key; sudo cat /etc/bivouac/deploy_key.pub`).trim();
    if (!/^ssh-ed25519 [A-Za-z0-9+/=]+ /.test(key)) throw new RebuildError("the server gave no public deploy key");
    await how.deployKey(remote, title, key);
  });
  await step(deps, state, "age key", async () => {
    const key = deps.ageKey();
    if (!key.includes("AGE-SECRET-KEY-")) throw new RebuildError("the age key file holds no age key");
    const local = createHash("sha256").update(key).digest("hex");
    // Already there from an interrupted run: only the same key is accepted.
    const present = remote.run("sudo test -e /etc/bivouac/age.key").status === 0;
    if (!present) {
      must(remote, "placing the age key", 'sudo test -e /etc/bivouac/age.key && exit 3; sudo sh -c "umask 077; cat > /etc/bivouac/age.key.tmp && mv /etc/bivouac/age.key.tmp /etc/bivouac/age.key"', { input: key });
    }
    const there = must(remote, "checking the age key", "sudo sha256sum /etc/bivouac/age.key").split(" ")[0];
    if (local !== there) {
      remote.run("sudo rm -f /etc/bivouac/age.key");
      throw new RebuildError("the age key on the server differs from this one: removed");
    }
  });
  if (how.mode !== "init") await step(deps, state, "Postgres, alone", async () => {
    await waitUntil(deps, "Postgres", 10 * 60_000, () => remote.run("docker inspect -f '{{.State.Health.Status}}' bivouac-postgres").stdout.trim() === "healthy");
    const others = remote.run("docker ps --format '{{.Names}}' --filter label=bivouac.managed=true").stdout.split("\n").filter(Boolean);
    if (others.some((name) => name !== "bivouac-postgres")) throw new RebuildError(`containers started before the data was back: ${others.join(", ")}`);
  });
  if (how.mode !== "init") await step(deps, state, "restore the latest nightly copy", async () => {
    if (!state.snapshot && state.olderCopy) {
      if (!deps.guide) throw new RebuildError("an older copy was asked for, and nobody is at a terminal to choose it: run again in a terminal, or with --snapshot <id>");
      const choices = copyChoices(jsonLines(must(remote, "listing the backup copies", `${RECONCILER} restore-platform --list`, { timeoutMs: 10 * 60_000 })));
      if (choices.length === 0) throw new RebuildError("the server lists no backup copy");
      state.snapshot = checkedSnapshot(await deps.guide.select("Which copy should come back?", choices));
      saveState(deps.stateFile, state);
    }
    const chosen = checkedSnapshot(state.snapshot);
    const plan = jsonLines(must(remote, "restore-platform (plan)", `${RECONCILER} restore-platform${chosen ? ` --snapshot ${chosen}` : ""}`, { timeoutMs: 10 * 60_000 }));
    const described = plan.find((line) => line.message === "rebuild plan");
    if (!described || typeof described.copy !== "string" || !SNAPSHOT_PATTERN.test(described.copy)) throw new RebuildError(`restore-platform gave no plan: ${JSON.stringify(plan.at(-1))}`);
    deps.log(`  copy ${described.copy} taken ${printable(described.taken)}, ${printable(described.size)}`);
    const result = remote.run(`${RECONCILER} restore-platform --yes --snapshot ${described.copy}`, { timeoutMs: 120 * 60_000 });
    const lines = jsonLines(result.stdout);
    for (const line of lines) if (line.message !== "rebuild plan") deps.log(`  ${JSON.stringify(line)}`);
    if (result.status !== 0 || !lines.some((line) => line.message === "platform restored")) {
      throw new RebuildError(`restore-platform failed: ${JSON.stringify(lines.at(-1) ?? result.stderr.trim())}`);
    }
  });
  await step(deps, state, "Pocket ID and the apps", async () => {
    const platform = ["bivouac-pocket-id", "bivouac-caddy"];
    const expected = [...platform, ...apps.map((app) => `bivouac-app-${app.name}`)];
    const running = (wanted: string[]) => {
      const lines = remote.run("docker ps --format '{{.Names}} {{.Status}}' --filter label=bivouac.managed=true").stdout.split("\n");
      return wanted.every((name) => lines.some((line) => line.startsWith(`${name} Up`) && !/\(health: starting\)|\(unhealthy\)/.test(line)));
    };
    try {
      await waitUntil(deps, "Pocket ID and the apps", 15 * 60_000, () => running(expected));
    } catch (error) {
      // A test goes on to its verdict, which names every app that does not start.
      if (how.mode !== "test" || !running(platform)) throw error;
      deps.log(`  ${(error as Error).message}: going on, the verdict below says which`);
    }
  });
}

/** The test's own steps around the shared ones. */
async function restore(deps: RebuildDependencies, state: TestState, options: TestOptions): Promise<void> {
  const { platform, apps } = (deps.instance ?? (() => instanceOf(options.root)))();
  const ipv4 = state.ipv4;
  if (!ipv4) throw new RebuildError("the state file is incomplete: run --cleanup");
  try {
    await bringBack(deps, state, {
      mode: "test",
      apps,
      deployKeyTitle: `${TEST_LABEL}-${state.run}`,
      deployKey: async (_remote, title, key) => {
        const added = await deps.github().addDeployKey(title, key);
        state.deployKeyId = added.id;
      },
    });
  } catch (error) {
    if (error instanceof RebuildError && !/--cleanup/.test(error.message)) throw new RebuildError(`${error.message}\nThe test server can be deleted with --cleanup.`);
    throw error;
  }
  await step(deps, state, "checks against the real platform", async () => {
    const auth = `${AUTH_SUBDOMAIN}.${platform.domain}`;
    const jwks = "/.well-known/jwks.json";
    const test = deps.probe(auth, ipv4, jwks);
    const real = deps.probeReal(auth, jwks);
    const keys = (body: string) => JSON.stringify((JSON.parse(body) as { keys: { kid: string; n?: string; x?: string }[] }).keys.map((key) => [key.kid, key.n ?? key.x]).sort());
    if (test.status !== 200 || real.status !== 200 || keys(test.body) !== keys(real.body)) {
      throw new RebuildError("Pocket ID on the test server does not publish the real signing keys: its data or ENCRYPTION_KEY did not come back");
    }
    deps.log("  Pocket ID publishes the same signing keys as the real server");
    const broken: string[] = [];
    // Without a health address, what Docker says is all there is.
    const started = deps.remote(ipv4).run("docker ps --format '{{.Names}} {{.Status}}' --filter label=bivouac.managed=true").stdout;
    deps.log("");
    deps.log("Verdict, app by app:");
    for (const app of apps) {
      const running = new RegExp(`^bivouac-app-${app.name} Up`, "m").test(started);
      const { status } = app.health === false ? { status: running ? 200 : 0 } : deps.probe(`${app.name}.${platform.domain}`, ipv4, app.health);
      if (app.health === false && !running) {
        broken.push(app.name);
        deps.log(`  ✗ ${app.name}: not running`);
      } else if (status !== 200) {
        broken.push(app.name);
        // Failing on both sides, it is the app; on the test server only, it is what came back, or the new versions.
        const there = deps.probeReal(`${app.name}.${platform.domain}`, app.health as string).status;
        deps.log(`  ✗ ${app.name}: ${status === 0 ? "does not answer" : `answers ${status}`} on ${app.health} (the real one: ${there === 0 ? "no answer" : there})`);
      }
      const toJudge = deps.appCode?.(app.image).toJudge ?? [];
      if (status === 200) deps.log(`  ${toJudge.length === 0 ? "✓" : "!"} ${app.name}: ${app.health === false ? "started, it has no health address" : "answers"}${toJudge.length === 0 ? "" : ", to look at:"}`);
      for (const line of toJudge) deps.log(`      ${line}`);
    }
    if (broken.length > 0) throw new RebuildError(`${broken.join(", ")} did not come back on the test server. Run the test again to check once more, or delete the server with --cleanup.`);
  });
}

/** Deletes what the test created: only what carries its label, never anything protected. */
export async function cleanup(deps: RebuildDependencies, githubToken: boolean): Promise<string[]> {
  const { hetzner } = deps;
  const state = readState(deps.stateFile);
  const problems: string[] = [];
  const selector = TEST_LABEL;
  const ours = (labels: Labels) => typeof labels[TEST_LABEL] === "string" && labels[TEST_LABEL] !== "";

  for (const server of await hetzner.servers(selector)) {
    if (!ours(server.labels) || server.protection.delete || server.name === "bivouac") {
      problems.push(`server ${server.id} (${server.name}) left alone: not a test server`);
      continue;
    }
    deps.log(`· deleting server ${server.name}`);
    await hetzner.waitAction(await hetzner.deleteServer(server.id));
  }
  for (const ip of await hetzner.primaryIps(selector)) {
    if (!ours(ip.labels) || ip.protection.delete) {
      problems.push(`Primary IP ${ip.id} left alone: not a test IP`);
      continue;
    }
    if (ip.assignee_id !== null) {
      problems.push(`Primary IP ${ip.ip} is still assigned to server ${ip.assignee_id}`);
      continue;
    }
    deps.log(`· deleting Primary IP ${ip.ip}`);
    await hetzner.deletePrimaryIp(ip.id);
  }
  for (const firewall of await hetzner.firewalls(selector)) {
    if (!ours(firewall.labels)) continue;
    deps.log(`· deleting firewall ${firewall.name}`);
    // Detached by the server's deletion, which may take a moment to show.
    for (let attempt = 0; ; attempt++) {
      try {
        await hetzner.deleteFirewall(firewall.id);
        break;
      } catch (error) {
        if (attempt >= 5) {
          problems.push(`firewall ${firewall.id}: ${(error as Error).message}`);
          break;
        }
        await deps.sleep(5000);
      }
    }
  }
  if (state?.deployKeyId !== undefined) {
    if (githubToken) {
      const github = deps.github();
      const key = (await github.deployKeys()).find((entry) => entry.id === state.deployKeyId);
      if (key && !key.title.startsWith(`${TEST_LABEL}-`)) problems.push(`deploy key ${key.id} (${key.title}) left alone: not a test key`);
      else if (key) {
        deps.log(`· removing deploy key ${key.title}`);
        await github.removeDeployKey(key.id);
      }
    } else {
      problems.push(`the deploy key '${TEST_LABEL}-${state.run}' is still on GitHub: remove it (repo Settings → Deploy keys), or run --cleanup with the GitHub token`);
    }
  }
  const left = [
    ...(await hetzner.servers(selector)).map((entry) => `server ${entry.name}`),
    ...(await hetzner.primaryIps(selector)).map((entry) => `Primary IP ${entry.ip}`),
    ...(await hetzner.firewalls(selector)).map((entry) => `firewall ${entry.name}`),
  ];
  problems.push(...left.map((entry) => `still there: ${entry}`));
  if (problems.length === 0) {
    rmSync(deps.knownHosts, { force: true });
    rmSync(deps.stateFile, { force: true });
  }
  return problems;
}

/** What to do with a test that did not finish: asked when a person is at the terminal, carried on otherwise. */
export async function unfinishedTest(deps: Pick<RebuildDependencies, "stateFile" | "guide">): Promise<"carry on" | "clean up" | "quit" | "none"> {
  const state = readState(deps.stateFile);
  if (!state) return "none";
  if (!deps.guide) return "carry on";
  const started = shownDate(state.startedAt);
  return deps.guide.select(`A test started on ${started} did not finish (${state.done.length} steps done). Its server may still be running, billed.`, [
    { value: "carry on", label: "Carry on from where it stopped (recommended)" },
    { value: "clean up", label: "Delete what it created", hint: "the server, its addresses, its firewall and its deploy key" },
    { value: "quit", label: "Quit, and decide later" },
  ]);
}

export async function rebuildTest(deps: RebuildDependencies, options: TestOptions): Promise<TestState> {
  const found = readState(deps.stateFile);
  if (found && options.snapshot && checkedSnapshot(options.snapshot) !== found.snapshot) {
    throw new RebuildError(`this test already started with ${found.snapshot ? `copy ${found.snapshot}` : "the latest copy"}: carry on without --snapshot, or --cleanup first`);
  }
  if (found && !found.done.includes("age key")) await deps.prepareAgeKey?.();
  const state = found ?? (await newState(deps, options));
  try {
    await create(deps, state);
  } catch (error) {
    throw new RebuildError(`${(error as Error).message}\nRun again to carry on, or --cleanup to delete what was created.`);
  }
  await restore(deps, state, options);
  return state;
}

/** curl through the system, so a name of the platform can be sent to another address. */
export function curlProbe(host: string, address: string | undefined, path: string, insecure: boolean): { status: number; body: string } {
  const result = spawnSync("curl", [
    "--silent", "--max-time", "20", "--write-out", "\n%{http_code}",
    ...(insecure ? ["--insecure"] : []),
    ...(address ? ["--resolve", `${host}:443:${address}`] : []),
    `https://${host}${path}`,
  ], { encoding: "utf8" });
  const lines = result.stdout.split("\n");
  return { status: Number(lines.pop()), body: lines.join("\n") };
}

export function ignitionFor(root: string): (ipv6: string) => string {
  return (ipv6) => {
    const { platform, sshKeys } = instanceOf(root);
    return compileButane(buildButane(root, platform, sshKeys, ipv6));
  };
}

export { repositoryPath };
