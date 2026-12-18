// Pull one wake-day's Fitbit numbers from the Google Health API into its
// day-file's `metrics` (source "fitbit"). Run from the data repo root:
//   bun .gohan/apps/scripts/src/fitbit-sync.ts [YYYY-MM-DD]
// Default date: the current wake-day. Never commits; the calling skill does.
//
// What counts toward wake-day D (cutoff 04:00, profile time zone):
// - steps and active zone minutes: from D 04:00 to D+1 04:00 (or now);
// - sleep: minutes asleep in every session that ended in that span, so the
//   night that ended on D's morning plus any naps that day;
// - resting heart rate: Google Health's daily value for calendar date D.
//
// Prints one line of JSON, `status` first. Exit codes: 0 synced, 2 not
// configured, 3 sign-in expired or revoked, 4 no data yet, 5 Google Health
// account not linked, 1 anything else.
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  activeZoneMinFromRollUp,
  currentWakeDay,
  dayFileRelativePath,
  dayFileSchema,
  type FitbitMetrics,
  loadDayFile,
  loadProfile,
  mergeFitbitMetrics,
  type RestingHrResponse,
  type RollUpResponse,
  restingHrFilter,
  restingHrForDate,
  rollUpBody,
  type SleepResponse,
  shiftDate,
  sleepFilter,
  sleepMinFromSessions,
  stepsFromRollUp,
  wakeDayRange,
} from "@gohan/core";
import {
  AuthError,
  accessToken,
  CONFIG_PATH,
  healthRequest,
  loadConfig,
  NotLinkedError,
} from "./google-health.ts";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SETUP_HINT =
  "Run fitbit-auth once: bun .gohan/apps/scripts/src/fitbit-auth.ts (setup steps in the gohan v2 runbook, fitbit-setup.md).";

function finish(code: number, summary: Record<string, unknown>): never {
  console.log(JSON.stringify(summary));
  process.exit(code);
}

async function fetchMetrics(
  token: string,
  date: string,
  timeZone: string,
  cutoffHour: number
): Promise<FitbitMetrics> {
  const range = wakeDayRange(date, timeZone, cutoffHour);
  const now = new Date();
  // The current wake-day is still running: roll up to the last full minute.
  now.setUTCSeconds(0, 0);
  const end =
    Date.parse(range.endTime) > now.getTime()
      ? now.toISOString()
      : range.endTime;
  // In the wake-day's first minute there is nothing to roll up, and rollUp
  // refuses a window under 1 second.
  if (Date.parse(end) <= Date.parse(range.startTime)) {
    return {};
  }
  const rollUp = (type: string) =>
    healthRequest<RollUpResponse>(
      token,
      `/dataTypes/${type}/dataPoints:rollUp`,
      rollUpBody(range.startTime, end)
    );
  const list = <T>(path: string, filter: string) =>
    healthRequest<T>(
      token,
      `${path}?filter=${encodeURIComponent(filter)}&pageSize=25`
    );
  const [steps, azm, sleep, restingHr] = await Promise.all([
    rollUp("steps"),
    rollUp("active-zone-minutes"),
    // reconcile, not list: it removes overlapping sessions from several
    // sources (https://developers.google.com/health/data-types/sleep).
    list<SleepResponse>(
      "/dataTypes/sleep/dataPoints:reconcile",
      sleepFilter(range)
    ),
    list<RestingHrResponse>(
      "/dataTypes/daily-resting-heart-rate/dataPoints",
      restingHrFilter(date, shiftDate(date, 1))
    ),
  ]);
  const values = {
    steps: stepsFromRollUp(steps),
    restingHr: restingHrForDate(restingHr, date),
    sleepMin: sleepMinFromSessions(sleep),
    activeZoneMin: activeZoneMinFromRollUp(azm),
  };
  // Fields Fitbit had nothing for are left out, not written as undefined.
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined)
  );
}

async function main() {
  const arg = process.argv[2];
  if (arg !== undefined && !ISO_DATE.test(arg)) {
    console.error("Usage: fitbit-sync.ts [YYYY-MM-DD]");
    process.exit(1);
  }
  const profile = await loadProfile("data");
  const date =
    arg ?? currentWakeDay(profile.timezone, profile.wakeDayCutoffHour);
  if (
    Date.parse(
      wakeDayRange(date, profile.timezone, profile.wakeDayCutoffHour).startTime
    ) > Date.now()
  ) {
    console.error(`${date} has not started yet.`);
    process.exit(1);
  }

  const config = await loadConfig();
  if (!(config.clientId && config.clientSecret && config.refreshToken)) {
    console.error(
      `Fitbit is not set up: no sign-in in ${CONFIG_PATH}. ${SETUP_HINT}`
    );
    finish(2, { status: "not-configured", date });
  }

  let fetched: FitbitMetrics;
  try {
    const token = await accessToken({
      ...config,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    });
    fetched = await fetchMetrics(
      token,
      date,
      profile.timezone,
      profile.wakeDayCutoffHour
    );
  } catch (error) {
    if (error instanceof AuthError) {
      console.error(
        `The Google sign-in has expired or was revoked (${error.message}). While the OAuth app is in Testing mode, Google ends it every 7 days. Rerun fitbit-auth: bun .gohan/apps/scripts/src/fitbit-auth.ts`
      );
      finish(3, { status: "auth-expired", date });
    }
    if (error instanceof NotLinkedError) {
      console.error(
        "The Google account has no linked Google Health profile. Sign in to the Google Health app on the phone with the same account, then rerun fitbit-auth."
      );
      finish(5, { status: "not-linked", date });
    }
    throw error;
  }

  if (Object.keys(fetched).length === 0) {
    console.error(
      `No Fitbit data for ${date} yet. The band syncs through the Google Health app on the phone; open it and try again later.`
    );
    finish(4, { status: "no-data", date });
  }

  const path = dayFileRelativePath(date);
  const before = existsSync(path) ? await loadDayFile(path) : null;
  const after = dayFileSchema.parse(mergeFitbitMetrics(before, date, fetched));
  const changed = JSON.stringify(before) !== JSON.stringify(after);
  if (changed) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(after, null, 2)}\n`);
  }
  finish(0, {
    status: "synced",
    date,
    file: path,
    changed,
    metrics: after.metrics,
  });
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
