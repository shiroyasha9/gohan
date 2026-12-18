import type { DayFile, Metrics } from "./schemas.ts";

// In a day's notes, pins steps the owner chose over Fitbit's count (log-body,
// "use my number"). A Fitbit sync keeps pinned steps instead of replacing them.
export const PINNED_STEPS_NOTE = "steps entered by hand";

export type FitbitMetrics = Omit<Metrics, "source">;

const FIELDS = ["steps", "restingHr", "sleepMin", "activeZoneMin"] as const;

function appendNote(notes: string | undefined, note: string): string {
  if (!notes) {
    return note;
  }
  return notes.includes(note) ? notes : `${notes}; ${note}`;
}

// Merges a day's Fitbit values into its day-file, or into a new one when
// `day` is null. Only `metrics` and `notes` change. Fitbit values replace
// earlier ones field by field; fields Fitbit did not return are kept. Steps
// the owner typed are never lost: pinned steps stay, and other manual steps
// are kept in the notes.
export function mergeFitbitMetrics(
  day: DayFile | null,
  date: string,
  fetched: FitbitMetrics
): DayFile {
  const base: DayFile = day ?? { date, meals: [] };
  const existing = base.metrics;
  const merged: Metrics = { source: "fitbit" };
  for (const field of FIELDS) {
    const value = fetched[field] ?? existing?.[field];
    if (value !== undefined) {
      merged[field] = value;
    }
  }
  let notes = base.notes;
  const pinned = notes?.includes(PINNED_STEPS_NOTE) ?? false;
  if (pinned && existing?.steps !== undefined) {
    merged.steps = existing.steps;
  } else if (existing?.source === "manual" && existing.steps !== undefined) {
    // The block is now Fitbit's, so the note keeps where the number came from.
    notes = appendNote(notes, `manual steps ${existing.steps}`);
  }
  return { ...base, metrics: merged, ...(notes !== undefined && { notes }) };
}

// Google Health API (https://health.googleapis.com/v4) request bodies and
// response parsing. Shapes follow https://developers.google.com/health; int64
// values arrive as strings.

export const HEALTH_SCOPES = [
  "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
  "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
  "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
];

export interface WakeDayRange {
  // Local wall-clock bounds, "YYYY-MM-DDTHH:MM:SS", for civil-time filters.
  civilEnd: string;
  civilStart: string;
  // UTC instants for rollUp.
  endTime: string;
  startTime: string;
}

const LOCAL_PARTS = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/;

// Milliseconds the time zone is ahead of UTC at the instant.
function zoneOffsetMs(instant: number, timeZone: string): number {
  const local = new Date(instant).toLocaleString("sv-SE", {
    timeZone,
    hourCycle: "h23",
  });
  const [, y, mo, d, h, mi, s] = local.match(LOCAL_PARTS) ?? [];
  const asUtc = Date.UTC(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(s)
  );
  return asUtc - Math.floor(instant / 1000) * 1000;
}

// The UTC instant of a wall-clock time in the time zone.
export function zonedToUtc(civil: string, timeZone: string): Date {
  const guess = Date.parse(`${civil}Z`);
  const first = guess - zoneOffsetMs(guess, timeZone);
  return new Date(guess - zoneOffsetMs(first, timeZone));
}

const pad = (n: number) => String(n).padStart(2, "0");

// A wake-day runs from the cutoff hour on its date to the cutoff hour on the
// next date, in the profile's time zone.
export function wakeDayRange(
  date: string,
  timeZone: string,
  cutoffHour: number
): WakeDayRange {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const civilStart = `${date}T${pad(cutoffHour)}:00:00`;
  const civilEnd = `${next.toISOString().slice(0, 10)}T${pad(cutoffHour)}:00:00`;
  return {
    civilStart,
    civilEnd,
    startTime: zonedToUtc(civilStart, timeZone).toISOString(),
    endTime: zonedToUtc(civilEnd, timeZone).toISOString(),
  };
}

// One rollUp bucket over [startTime, endTime). `endTime` may be clamped to
// now for the current day.
export function rollUpBody(startTime: string, endTime: string) {
  const seconds = (Date.parse(endTime) - Date.parse(startTime)) / 1000;
  return { range: { startTime, endTime }, windowSize: `${seconds}s` };
}

// Sleep is filtered by end time only; sessions ending inside the wake-day
// count toward it (the night that ended that morning, plus naps).
export function sleepFilter(range: WakeDayRange): string {
  return `sleep.interval.civil_end_time >= "${range.civilStart}" AND sleep.interval.civil_end_time < "${range.civilEnd}"`;
}

export function restingHrFilter(date: string, nextDate: string): string {
  return `daily_resting_heart_rate.date >= "${date}" AND daily_resting_heart_rate.date < "${nextDate}"`;
}

type Int64 = string | number;

export interface RollUpResponse {
  rollupDataPoints?: Array<{
    activeZoneMinutes?: {
      sumInCardioHeartZone?: Int64;
      sumInFatBurnHeartZone?: Int64;
      sumInPeakHeartZone?: Int64;
    };
    endTime?: string;
    startTime?: string;
    steps?: { countSum?: Int64 };
  }>;
}

export interface SleepResponse {
  dataPoints?: Array<{
    sleep?: {
      interval?: { endTime?: string; startTime?: string };
      metadata?: { mainSleep?: boolean; nap?: boolean };
      summary?: { minutesAsleep?: Int64 };
    };
  }>;
}

export interface RestingHrResponse {
  dataPoints?: Array<{
    dailyRestingHeartRate?: {
      beatsPerMinute?: Int64;
      date?: { day: number; month: number; year: number };
    };
  }>;
}

// Sums the values present, or undefined when none is (an unworn day omits
// the value field; a worn day with no activity reports "0").
function sumPresent(values: Array<Int64 | undefined>): number | undefined {
  const present = values.filter((v): v is Int64 => v !== undefined);
  if (present.length === 0) {
    return;
  }
  return present.reduce<number>((acc, v) => acc + Number(v), 0);
}

export function stepsFromRollUp(response: RollUpResponse): number | undefined {
  return sumPresent(
    (response.rollupDataPoints ?? []).map((p) => p.steps?.countSum)
  );
}

// Each zone's sum already counts cardio and peak minutes double, the way
// Fitbit scores Active Zone Minutes.
export function activeZoneMinFromRollUp(
  response: RollUpResponse
): number | undefined {
  return sumPresent(
    (response.rollupDataPoints ?? []).flatMap((p) => [
      p.activeZoneMinutes?.sumInFatBurnHeartZone,
      p.activeZoneMinutes?.sumInCardioHeartZone,
      p.activeZoneMinutes?.sumInPeakHeartZone,
    ])
  );
}

export function sleepMinFromSessions(
  response: SleepResponse
): number | undefined {
  return sumPresent(
    (response.dataPoints ?? []).map((p) => p.sleep?.summary?.minutesAsleep)
  );
}

export function restingHrForDate(
  response: RestingHrResponse,
  date: string
): number | undefined {
  const hit = (response.dataPoints ?? []).find((p) => {
    const d = p.dailyRestingHeartRate?.date;
    return (
      d !== undefined && `${d.year}-${pad(d.month)}-${pad(d.day)}` === date
    );
  });
  const bpm = hit?.dailyRestingHeartRate?.beatsPerMinute;
  return bpm === undefined ? undefined : Number(bpm);
}

export interface HealthErrorBody {
  error?: {
    code?: number;
    details?: Array<{ reason?: string }>;
    message?: string;
    status?: string;
  };
}

export function isAccountNotLinked(body: HealthErrorBody): boolean {
  return (body.error?.details ?? []).some(
    (d) => d.reason === "ACCOUNT_NOT_LINKED"
  );
}
