import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { readVersionLine, reconcilerImageSchema } from "@bivouacjs/core";
import { writeIfChanged } from "./base.js";
import type { Observation } from "./alerts.js";
import type { Docker } from "./docker.js";

/**
 * The reconciler moves itself to the version named in the instance repo's
 * `platform.yml` (D50):
 *
 *   1. the systemd unit placed by Ignition runs the image named by
 *      `BIVOUAC_RECONCILER_IMAGE`: the version installed with the server,
 *      overridden by `image.env` in the state directory once written;
 *   2. when `platform.yml` names another version, the reconciler pulls it,
 *      checks that it starts (`main.js selftest`, without network or
 *      mounts), writes `image.env` and exits;
 *   3. systemd starts it again (`Restart=always`), on the new image.
 *
 * The version is read on its own, BEFORE the rest of the instance is
 * validated: an older reconciler that does not understand a newer field
 * would otherwise refuse every commit, including its own update.
 *
 * A new version is on trial until its first pass that applies cleanly
 * (D61). Before writing `image.env`, the reconciler writes `trial.env`
 * (the new version and the one it leaves). The host script
 * `/opt/bivouac/reconciler-trial`, run by systemd before each start, counts
 * the starts of a version on trial; at the fourth, it writes the previous
 * version back to `image.env` and the failed one to `refused.env`. The
 * previous version reads `refused.env` and does not move to that version
 * again until `platform.yml` names another one. A version that crashes after
 * its first pass is not rolled back: the heartbeat reports it (D45).
 *
 * A version on trial whose first pass leaves a base service it changed
 * unhealthy (a new Caddy, Postgres or Pocket ID image that does not start)
 * goes back the same way, by itself (`rollBack`, D109): it writes the
 * previous version to `image.env`, itself to `refused.env`, and exits. The
 * previous version then brings its own base images back.
 */

/** Read by the systemd unit (`EnvironmentFile=`), relative to the state directory. */
export const IMAGE_ENV_FILE = join("reconciler", "image.env");
/** The version on trial and the one it replaced, written before `image.env`. */
export const TRIAL_FILE = join("reconciler", "trial.env");
/** The version the running one replaced, kept once the trial is over: an upgrade of Pocket ID may end later (D115). */
export const PREVIOUS_FILE = join("reconciler", "previous.env");
/** Starts of the version on trial, counted by the host script. */
export const TRIAL_STARTS_FILE = join("reconciler", "trial.starts");
/** A version the host script rolled back from, written by that script. */
export const REFUSED_FILE = join("reconciler", "refused.env");

const DIGEST = /@sha256:[a-f0-9]{64}$/;

/** The value of `KEY=value` in an env file, without sourcing it. */
function envValue(path: string, key: string): string | undefined {
  if (!existsSync(path)) return undefined;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (line.startsWith(`${key}=`)) return line.slice(key.length + 1).trim();
  }
  return undefined;
}

/** The repository part of an image reference, without tag or digest. */
export function imageRepository(image: string): string {
  return image.replace(/@sha256:[a-f0-9]{64}$/, "").replace(/:[^/:]*$/, "");
}

/**
 * The reconciler image named in `platform.yml`, read on its own. Undefined
 * when absent or invalid: validation of the whole instance reports why.
 */
export function readDesiredImage(checkout: string): string | undefined {
  const path = join(checkout, "platform.yml");
  if (!existsSync(path)) return undefined;
  let document: unknown;
  try {
    document = parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
  const image = (document as { reconciler?: { image?: unknown } } | null)?.reconciler?.image;
  const parsed = reconcilerImageSchema.safeParse(image);
  return parsed.success ? parsed.data : undefined;
}

export interface SelfUpdateOptions {
  docker: Docker;
  stateDir: string;
  /** The image this reconciler runs, given by the systemd unit. */
  current: string;
  /** Pulls an image, with registry credentials when needed. */
  pull: (image: string) => Promise<void>;
  log: (message: string, fields?: Record<string, unknown>) => void;
  now?: () => number;
}

/**
 * Age of the running version past which the updates are taken to be stuck: the
 * project releases at least once a month (D115), plus two weeks of slack.
 */
export const STALE_AFTER_DAYS = 45;

/** A registry that does not answer is not asked again every minute, nor reported for a short outage. */
export const DOWNLOAD_RETRY_MS = 10 * 60_000;
export const DOWNLOAD_ALERT_MS = 24 * 3_600_000;

/** Name of the throwaway container that runs a new version's self-test. */
export const SELFTEST_CONTAINER = "bivouac-reconciler-selftest";

export class SelfUpdater {
  /** Versions that failed, with why, not retried until platform.yml names another one (like D21). */
  private readonly refused = new Map<string, string>();
  /** The version platform.yml named on the last check. */
  private desired: string | undefined;
  /** platform.yml keeps that version on purpose (`bivy pin`, D115). */
  private held = false;
  /** When the running version was built, once known. */
  private builtAt: Date | undefined;
  /** The new version whose download fails, and since when. Forgotten at a restart, which tries at once. */
  private failing: { image: string; since: number; lastTry: number; reason: string } | undefined;

  constructor(private readonly options: SelfUpdateOptions) {
    const path = join(options.stateDir, REFUSED_FILE);
    const image = envValue(path, "BIVOUAC_REFUSED_IMAGE");
    if (image === options.current) {
      // Moved back by hand to the version once rolled back from: nothing to report.
      rmSync(path, { force: true });
    } else if (image) {
      // The host script writes no reason: its versions crashed at start.
      const why = envValue(path, "BIVOUAC_REFUSED_REASON") ?? "it crashed at start";
      const reason = `${why}, and the server went back to ${options.current}`;
      this.refused.set(image, reason);
      options.log("a new reconciler version failed its trial: rolled back", { current: options.current, refused: image, reason: why });
    }
  }

  /**
   * Returns the new image once `image.env` names it: the caller must then
   * exit so systemd restarts it. Returns undefined when there is nothing to
   * do or the new version was refused (logged once).
   */
  async check(checkout: string): Promise<string | undefined> {
    const { current, log, stateDir } = this.options;
    const desired = readDesiredImage(checkout);
    this.desired = desired;
    this.held = desired !== undefined && readVersionLine(readFileSync(join(checkout, "platform.yml"), "utf8"))?.held === true;
    // platform.yml moved on from a version rolled back by the host: forget it.
    const rolledBack = envValue(join(stateDir, REFUSED_FILE), "BIVOUAC_REFUSED_IMAGE");
    if (desired && rolledBack !== undefined && rolledBack !== desired) rmSync(join(stateDir, REFUSED_FILE), { force: true });
    if (!desired || desired === current || this.refused.has(desired)) return undefined;

    // Whoever can merge into the instance repo chooses this image, which
    // gets the Docker socket: never move to another publisher's image.
    if (imageRepository(desired) !== imageRepository(current)) {
      this.refuse(desired, `it is not published as ${imageRepository(current)}`);
      return undefined;
    }
    // Once pinned by digest, never unpinned (D61): `bivy validate` requires
    // the digest, but a push to main can skip CI (D64). Tags alone stay
    // accepted from a version that has none (older servers, tests).
    if (DIGEST.test(current) && !DIGEST.test(desired)) {
      this.refuse(desired, "it is not pinned by digest (…@sha256:<digest>)");
      return undefined;
    }

    if (!(await this.download(desired))) return undefined;
    log("moving to a new reconciler version", { from: current, to: desired });
    try {
      await this.selftest(desired);
    } catch (error) {
      this.refuse(desired, (error as Error).message);
      return undefined;
    }
    // The trial first: if the new version never gets through a pass, the
    // host script knows where to go back to. A stale count never carries over.
    // A version still on trial is not a version to go back to: keep the
    // one that last proved itself.
    const trialFile = join(stateDir, TRIAL_FILE);
    const unproven = envValue(trialFile, "BIVOUAC_TRIAL_IMAGE") === current;
    const previous = (unproven && envValue(trialFile, "BIVOUAC_PREVIOUS_IMAGE")) || current;
    rmSync(join(stateDir, TRIAL_STARTS_FILE), { force: true });
    writeIfChanged(join(stateDir, PREVIOUS_FILE), `BIVOUAC_IMAGE=${desired}\nBIVOUAC_PREVIOUS_IMAGE=${previous}\n`, 0o600);
    writeIfChanged(trialFile, `BIVOUAC_TRIAL_IMAGE=${desired}\nBIVOUAC_PREVIOUS_IMAGE=${previous}\n`, 0o600);
    writeIfChanged(join(stateDir, IMAGE_ENV_FILE), `BIVOUAC_RECONCILER_IMAGE=${desired}\n`, 0o600);
    return desired;
  }

  /**
   * A download cut short says nothing about the version: it is tried again
   * on later passes, and reported if it lasts (D115, part 12).
   */
  private async download(image: string): Promise<boolean> {
    const now = (this.options.now ?? Date.now)();
    if (this.failing && this.failing.image !== image) this.failing = undefined;
    if (this.failing && now - this.failing.lastTry < DOWNLOAD_RETRY_MS) return false;
    try {
      if (!(await this.options.docker.imageExists(image))) await this.options.pull(image);
      this.failing = undefined;
      return true;
    } catch (error) {
      const reason = (error as Error).message;
      this.failing = { image, since: this.failing?.since ?? now, lastTry: now, reason };
      this.options.log("the new reconciler version could not be downloaded: trying again later", { image, reason });
      return false;
    }
  }

  /**
   * Called after a pass that did not end in a move: the running version
   * started and got through a pass without crashing, and the host no longer
   * counts its starts. Passes that fail are reported by the alerts (D45);
   * the trial only covers versions that cannot stay up.
   */
  confirm(): void {
    const { stateDir, current, log } = this.options;
    const trial = join(stateDir, TRIAL_FILE);
    if (!existsSync(trial)) return;
    const image = envValue(trial, "BIVOUAC_TRIAL_IMAGE");
    rmSync(trial, { force: true });
    rmSync(join(stateDir, TRIAL_STARTS_FILE), { force: true });
    if (image === current) log("new reconciler version confirmed", { image: current });
  }

  /** Whether this server refused the version with that digest. */
  hasRefused(digest: string): boolean {
    return [...this.refused.keys()].some((image) => image.endsWith(`@${digest}`));
  }

  /** The version this reconciler runs. */
  get version(): string {
    return this.options.current;
  }

  /** Whether the running version is on trial: it has not got through a pass yet (D61). */
  onTrial(): boolean {
    return envValue(join(this.options.stateDir, TRIAL_FILE), "BIVOUAC_TRIAL_IMAGE") === this.options.current;
  }

  /**
   * Called when a pass of this version failed because a base service it
   * changed did not become healthy. On trial, it goes back to the version it
   * replaced and returns it: the caller must then exit so systemd starts that
   * one. Once proven, or with nothing to go back to, it returns undefined:
   * the alert reports the failure, as for any pass (D45). An upgrade of
   * Pocket ID that was undone goes back even past the trial (`proven`): a
   * first pass cut short by GitHub ends the trial before Pocket ID's turn.
   */
  rollBack(reason: string, options: { proven?: boolean } = {}): string | undefined {
    const { stateDir, current, log } = this.options;
    const trialFile = join(stateDir, TRIAL_FILE);
    const previous = options.proven ? this.previous() : this.trialPrevious();
    if (!previous) return undefined;
    const oneLine = reason.replace(/\s+/g, " ").slice(0, 600);
    // The refused version first: the previous one must never start without knowing why.
    writeIfChanged(join(stateDir, REFUSED_FILE), `BIVOUAC_REFUSED_IMAGE=${current}\nBIVOUAC_REFUSED_REASON=${oneLine}\n`, 0o600);
    writeIfChanged(join(stateDir, IMAGE_ENV_FILE), `BIVOUAC_RECONCILER_IMAGE=${previous}\n`, 0o600);
    rmSync(trialFile, { force: true });
    rmSync(join(stateDir, TRIAL_STARTS_FILE), { force: true });
    log("new reconciler version failed its first pass: going back", { current, previous, reason: oneLine });
    return previous;
  }

  private trialPrevious(): string | undefined {
    const previous = this.onTrial() ? envValue(join(this.options.stateDir, TRIAL_FILE), "BIVOUAC_PREVIOUS_IMAGE") : undefined;
    return previous === this.options.current ? undefined : previous;
  }

  /** The version the running one replaced on this server, on trial or not. */
  previous(): string | undefined {
    const path = join(this.options.stateDir, PREVIOUS_FILE);
    const kept = envValue(path, "BIVOUAC_IMAGE") === this.options.current ? envValue(path, "BIVOUAC_PREVIOUS_IMAGE") : undefined;
    return this.trialPrevious() ?? (kept === this.options.current ? undefined : kept);
  }

  /** When the running version was built (its image's `Created`), for `observation`. */
  setBuiltAt(builtAt: Date | undefined): void {
    this.builtAt = builtAt;
  }

  /**
   * A version platform.yml names but this server refused: reported until
   * platform.yml changes. And a running version older than STALE_AFTER_DAYS:
   * the monthly update stopped somewhere, silently (D44, D109).
   */
  observation(now = new Date()): Observation {
    const incidents: Observation["incidents"] = [];
    const reason = this.desired ? this.refused.get(this.desired) : undefined;
    if (reason) incidents.push({ key: `reconciler:${this.desired}`, message: `The new reconciler version ${this.desired} was refused: ${reason}` });
    if (this.failing && this.failing.image === this.desired && now.getTime() - this.failing.since >= DOWNLOAD_ALERT_MS) {
      incidents.push({
        key: `reconciler:download:${this.desired}`,
        message: `The new reconciler version ${this.desired} could not be downloaded for a day, and is still being tried: ${this.failing.reason}`,
      });
    }
    const days = this.builtAt ? Math.floor((now.getTime() - this.builtAt.getTime()) / 86_400_000) : 0;
    if (days > STALE_AFTER_DAYS) {
      incidents.push({
        key: "reconciler:stale",
        message: this.held
          ? `Bivouac is held at ${this.options.current.replace(/@sha256:.*$/, "")}, built ${days} days ago: no fix reaches this server. To take the newest version again: bivy pin latest`
          : `The reconciler running here was built ${days} days ago: no release of Bivouac was made since, or it does not reach this server. Look at the releases, then at the runs of the workflow Update in the instance repo (runbook section 21).`,
      });
    }
    return { incidents, checked: ["reconciler"] };
  }

  private refuse(image: string, reason: string): void {
    this.refused.set(image, reason);
    this.options.log("new reconciler version refused: staying on the current one", {
      current: this.options.current,
      refused: image,
      reason,
    });
  }

  /**
   * Starts the new image once with `main.js selftest`: no network, no
   * mount, no capability. It proves the image runs and finds its tools,
   * not that a whole pass works.
   */
  private async selftest(image: string): Promise<void> {
    const { docker } = this.options;
    await docker.removeContainer(SELFTEST_CONTAINER);
    await docker.createContainer(SELFTEST_CONTAINER, {
      Image: image,
      Cmd: ["node", "packages/reconciler/dist/main.js", "selftest"],
      HostConfig: { NetworkMode: "none", CapDrop: ["ALL"], SecurityOpt: ["no-new-privileges"] },
    });
    try {
      await docker.startContainer(SELFTEST_CONTAINER);
      const exitCode = await docker.waitContainer(SELFTEST_CONTAINER);
      if (exitCode !== 0) {
        const output = (await docker.logs(SELFTEST_CONTAINER)).trim().split("\n").pop() ?? "";
        throw new Error(`its self-test failed (exit code ${exitCode}): ${output.slice(0, 300)}`);
      }
    } finally {
      await docker.removeContainer(SELFTEST_CONTAINER);
    }
  }
}
