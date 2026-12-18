import { parseArgs } from "node:util";
import {
  buildReview,
  currentWakeDay,
  loadDaysInRange,
  loadLabs,
  loadProfile,
  loadTargets,
  nextMonday,
  type ReviewReport,
  reviewLoadFrom,
  shiftDate,
} from "@gohan/core";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const USAGE = "Usage: review.ts [--week | --from YYYY-MM-DD --to YYYY-MM-DD]";

export const reviewOptions = {
  week: { type: "boolean" },
  from: { type: "string" },
  to: { type: "string" },
} as const;

export interface ReviewArgs {
  from?: string;
  to?: string;
  week?: boolean;
}

// The 7 wake-days ending yesterday by default, so a Sunday review covers
// Sunday to Saturday. Runs from the data repo root.
export async function runReview(
  args: ReviewArgs
): Promise<ReviewReport & { generatedAt: string }> {
  for (const date of [args.from, args.to]) {
    if (date !== undefined && !ISO_DATE.test(date)) {
      throw new Error(USAGE);
    }
  }
  const profile = await loadProfile("data");
  const today = currentWakeDay(profile.timezone, profile.wakeDayCutoffHour);
  const week = args.week || (args.from === undefined && args.to === undefined);
  const to = week ? shiftDate(today, -1) : (args.to ?? today);
  const from = week ? shiftDate(to, -6) : (args.from ?? shiftDate(to, -6));
  if (from > to) {
    throw new Error(`--from ${from} is after --to ${to}`);
  }
  const window = { from, to };
  const targets = await loadTargets("data");
  const report = buildReview({
    window,
    days: await loadDaysInRange("data", reviewLoadFrom(window, targets), to),
    targets,
    labs: await loadLabs("data"),
    profile,
    effectiveFrom: nextMonday(shiftDate(to, 1)),
  });
  return { ...report, generatedAt: today };
}

if (import.meta.main) {
  const { values } = parseArgs({ options: reviewOptions });
  console.log(JSON.stringify(await runReview(values), null, 2));
}
