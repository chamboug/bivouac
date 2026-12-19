import { readFileSync } from "node:fs";
import { join } from "node:path";
import { writeIfChanged } from "./base.js";

/** What the server remembers of an app's deployments, to go back to a version that worked (D115, part 3). */
export interface AppRecord {
  /** The last image that passed its health check here. */
  good?: string;
  /** A version that did not start, not tried again while the manifest asks for the very same container. */
  refused?: { spec: string; image: string; back: string; reason: string };
}

const recordFile = (stateDir: string, app: string) => join(stateDir, "apps", `${app}.json`);
/** The last lines of the version that did not start. They may hold anything: readable by root only. */
export const failedLogFile = (stateDir: string, app: string) => join(stateDir, "apps", `${app}-failed.log`);

/** An unreadable record only costs the way back, until the next healthy deployment writes another. */
export function readAppRecord(stateDir: string, app: string): AppRecord {
  try {
    return JSON.parse(readFileSync(recordFile(stateDir, app), "utf8")) as AppRecord;
  } catch {
    return {};
  }
}

export function writeAppRecord(stateDir: string, app: string, record: AppRecord, failedLog?: string): void {
  writeIfChanged(recordFile(stateDir, app), JSON.stringify(record), 0o600);
  if (failedLog) writeIfChanged(failedLogFile(stateDir, app), failedLog, 0o600);
}
