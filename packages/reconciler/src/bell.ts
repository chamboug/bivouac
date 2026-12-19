import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { newerRelease, readReleases, readVersionLine, releasesUrl } from "@bivouacjs/core";
import { type Observation, redact } from "./alerts.js";
import { writeIfChanged } from "./base.js";

/**
 * The server rings, a workflow of the instance repo updates it (D115, part 2).
 *
 * Once a day, on a weekday between 9:00 and 17:00, the reconciler reads the
 * list of releases the monorepo publishes. When it offers a newer one, not
 * refused here nor held (`bivy pin`), and the last backup succeeded, it
 * starts the workflow `update.yml` of the instance repo. It never writes to
 * the repo: the workflow checks the configuration and commits the version,
 * which this server then reads like any other.
 *
 * Its token can only start workflows of that one repo (Actions: write). It is
 * tried every day, so a token that stopped working is said at once and not
 * the day a release comes out.
 */

/** The workflow's file in the instance repo (template/.github/workflows/update.yml). */
export const UPDATE_WORKFLOW = "update.yml";
export const BELL_FILE = join("reconciler", "bell.json");
/** GitHub not answering is not worth an alert, nor a call every minute. */
const RETRY_MS = 10 * 60_000;
const EXPIRY_WARNING_DAYS = 14;

export interface BellTarget {
  /** Fine-grained token, Actions: write on the instance repo alone. */
  token: string;
  /** `owner/name` of the instance repo. */
  repository: string;
}

export interface BellOptions {
  stateDir: string;
  /** The image this reconciler runs: its owner publishes the list. */
  current: string;
  log: (message: string, fields?: Record<string, unknown>) => void;
  /** Whether this server refused that version of the reconciler (its digest). */
  refused: (digest: string) => boolean;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

interface BellState {
  /** The day already looked at, as YYYY-MM-DD. */
  day?: string;
  /** What GitHub refused, reported until a later day works. */
  problem?: string;
  /** What was asked for, and the image named in platform.yml at that moment: still named the next day, the workflow did not take it. */
  asked?: { version: string; from: string };
  /** A version asked for that did not come. */
  stuck?: string;
  /** When the token stops working, when GitHub says so. */
  expiresAt?: number;
}

/** GitHub answered, and said no: a retry in ten minutes would not change it. */
class Refused extends Error {}

/** Weekday, day and hour in Paris, as the monthly updates have always been scheduled (D109). */
function parisTime(now: number): { day: string; open: boolean } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = Number(get("hour"));
  return { day: `${get("year")}-${get("month")}-${get("day")}`, open: !["Sat", "Sun"].includes(get("weekday")) && hour >= 9 && hour < 17 };
}

export class Bell {
  private state: BellState;
  private retryAt = 0;

  constructor(private readonly options: BellOptions) {
    this.state = this.load();
  }

  /** At the end of a pass. `backupOk` is false while the last backup is a failure, or too old. */
  async tick(target: BellTarget | undefined, platformYml: string, backupOk: boolean): Promise<void> {
    if (!target) {
      // Not set up, or taken out: nothing left to report.
      if (Object.keys(this.state).length > 0) this.save({});
      return;
    }
    const now = (this.options.now ?? Date.now)();
    const { day, open } = parisTime(now);
    if (!open || this.state.day === day || now < this.retryAt) return;
    try {
      const expiresAt = await this.checkToken(target);
      const rung = await this.ringIfNewer(target, platformYml, backupOk);
      this.save({ day, ...rung, ...(expiresAt === undefined ? {} : { expiresAt }) });
    } catch (error) {
      const message = redact((error as Error).message);
      if (error instanceof Refused) this.save({ ...this.state, day, problem: message });
      else this.retryAt = now + RETRY_MS;
      this.options.log("updates: could not look for a newer version", { error: message });
    }
  }

  observation(now = (this.options.now ?? Date.now)()): Observation {
    const incidents: Observation["incidents"] = [];
    const fix = "Make a new one, then: bivy secret set updates.github_token";
    if (this.state.problem) incidents.push({ key: "updates:bell", message: `The server cannot ask for its own updates: ${this.state.problem}. If the token is the cause: ${fix.charAt(0).toLowerCase()}${fix.slice(1)}` });
    if (this.state.stuck) {
      incidents.push({ key: "updates:stuck", message: `The server asked its instance repo for Bivouac ${this.state.stuck}, and it did not come. On GitHub, the repo's Actions tab, the last run of Update says why: most often, the new version refuses something in the configuration` });
    }
    const days = this.state.expiresAt === undefined ? Infinity : Math.floor((this.state.expiresAt - now) / 86_400_000);
    if (!this.state.problem && days <= EXPIRY_WARNING_DAYS) {
      incidents.push({ key: "updates:expiry", message: `The GitHub token the server asks for its updates with stops working on ${new Date(this.state.expiresAt as number).toISOString().slice(0, 10)}. ${fix}` });
    }
    return { incidents, checked: ["updates"] };
  }

  /** Reads the workflow with the token: proves both are there. Returns when the token expires, if it does. */
  private async checkToken(target: BellTarget): Promise<number | undefined> {
    const response = await this.github(target, "GET", "");
    const header = response.headers.get("github-authentication-token-expiration");
    // "2027-01-31 10:00:00 UTC", or with an offset.
    const expiresAt = header ? Date.parse(header.replace(" UTC", "Z").replace(/^(\S+) (\S+?)( ?[+-]\d{4})?$/, (_all, date: string, time: string, offset?: string) => `${date}T${time}${offset?.trim() ?? ""}`)) : Number.NaN;
    return Number.isNaN(expiresAt) ? undefined : expiresAt;
  }

  private async ringIfNewer(target: BellTarget, platformYml: string, backupOk: boolean): Promise<Pick<BellState, "asked" | "stuck">> {
    const { current, log } = this.options;
    const owner = current.split("/")[1] ?? "";
    const response = await this.fetch(releasesUrl(owner), { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`the list of releases answered HTTP ${response.status}`);
    const line = readVersionLine(platformYml);
    const release = line ? newerRelease(readReleases(await response.text()), line) : undefined;
    if (!line || !release) return {};
    if (this.options.refused(release.digest)) {
      log("updates: the newest version was refused by this server", { version: release.version });
      return {};
    }
    const asked = this.state.asked?.from === line.image ? this.state.asked : undefined;
    const before = asked ? { asked, stuck: asked.version } : {};
    if (!backupOk) {
      log("updates: a newer version waits for a backup that succeeds", { version: release.version });
      return before;
    }
    await this.github(target, "POST", "/dispatches", { ref: "main" });
    log("updates: asked the instance repo for a newer version", { version: release.version });
    return { asked: { version: release.version, from: line.image }, ...(asked ? { stuck: release.version } : {}) };
  }

  private async github(target: BellTarget, method: string, path: string, body?: unknown): Promise<Response> {
    const response = await this.fetch(`https://api.github.com/repos/${target.repository}/actions/workflows/${UPDATE_WORKFLOW}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${target.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) return response;
    const why: Record<number, string> = {
      401: "GitHub no longer accepts its token (expired or deleted)",
      403: "its token may not start workflows there (it needs Actions: write)",
      404: `GitHub shows it no ${UPDATE_WORKFLOW} in ${target.repository}: the file is missing, or the token does not reach that repository`,
      422: `GitHub refuses to start ${UPDATE_WORKFLOW} in ${target.repository}`,
    };
    const reason = why[response.status];
    // A rate limit is a 403 too, and passes.
    if (!reason || response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after")) throw new Error(`GitHub answered HTTP ${response.status}`);
    throw new Refused(reason);
  }

  private get fetch(): typeof globalThis.fetch {
    return this.options.fetch ?? ((...args) => globalThis.fetch(...args));
  }

  private load(): BellState {
    const path = join(this.options.stateDir, BELL_FILE);
    if (!existsSync(path)) return {};
    try {
      return JSON.parse(readFileSync(path, "utf8")) as BellState;
    } catch {
      return {};
    }
  }

  private save(state: BellState): void {
    this.state = state;
    writeIfChanged(join(this.options.stateDir, BELL_FILE), JSON.stringify(state), 0o600);
  }
}
