import { dayTotals, isFullDay, type MacroTotals } from "./aggregate.ts";
import { chartForDate, targetsForDate } from "./chart.ts";
import type {
  DayFile,
  DietChart,
  Item,
  LabsFile,
  Meal,
  Targets,
} from "./schemas.ts";
import { datesBetween, shiftDate } from "./wake-day.ts";
import { weightAnalysis } from "./weight.ts";

const RANGE_PCT: Record<Item["confidence"], number> = {
  high: 0.1,
  medium: 0.2,
  low: 0.35,
};
// A break longer than this restarts the trend instead of interpolating
// across months without weigh-ins.
export const TREND_WINDOW_DAYS = 60;
const TREND_CHANGE_DAYS = 7;
const LABS_DUE_AFTER_DAYS = 90;

export interface MealReport {
  kcal: number;
  kcalRange: { min: number; max: number };
  protein: number;
  slot: string;
  time: string | null;
}

export interface TodayReport {
  date: string;
  // Enough is logged for the day to count (see isFullDay).
  full: boolean;
  labs: { latestDate: string | null; due: boolean };
  left: { kcal: number; proteinG: number } | null;
  meals: MealReport[];
  skipped: boolean;
  slots: { logged: string[]; missing: string[] } | null;
  steps: number | null;
  target: Targets | null;
  totals: MacroTotals;
  weekday: string;
  weight: {
    latestKg: number;
    latestDate: string;
    trendKg: number;
    trendChange7dKg: number | null;
  } | null;
}

export interface TodayInput {
  charts: DietChart[];
  date: string;
  // Day-files from at least TREND_WINDOW_DAYS before the date up to it.
  days: DayFile[];
  labs: LabsFile[];
  targets: Targets[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function roundTo10(n: number): number {
  return Math.round(n / 10) * 10;
}

function mealReport(meal: Meal): MealReport {
  let kcal = 0;
  let protein = 0;
  let min = 0;
  let max = 0;
  for (const item of meal.items) {
    const pct = RANGE_PCT[item.confidence];
    kcal += item.nutrients.kcal;
    protein += item.nutrients.protein;
    min += item.nutrients.kcal * (1 - pct);
    max += item.nutrients.kcal * (1 + pct);
  }
  return {
    slot: meal.slot,
    time: meal.time ?? null,
    kcal: Math.round(kcal),
    kcalRange: { min: roundTo10(min), max: roundTo10(max) },
    protein: round1(protein),
  };
}

function slotCoverage(
  chart: DietChart | null,
  day: DayFile | undefined
): TodayReport["slots"] {
  if (!chart) {
    return null;
  }
  const done = new Set([
    ...(day?.meals ?? []).map((m) => m.slot),
    ...(day?.activity ?? []).map((a) => a.type),
  ]);
  const slots = chart.slots.map((s) => s.slot);
  return {
    logged: slots.filter((s) => done.has(s)),
    missing: slots.filter((s) => !done.has(s)),
  };
}

function weightReport(date: string, days: DayFile[]): TodayReport["weight"] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const series = datesBetween(shiftDate(date, -TREND_WINDOW_DAYS), date).map(
    (d) => ({ date: d, weightKg: byDate.get(d)?.body?.weightKg ?? null })
  );
  const { trend, trendRaw } = weightAnalysis(series);
  const latest = trend.at(-1);
  const latestTrend = trendRaw.at(-1);
  const latestKg = series.findLast((d) => d.weightKg !== null)?.weightKg;
  if (!latest || latestTrend === undefined || latestKg == null) {
    return null;
  }
  // trend holds one point per day, so a week back is 7 points back
  const weekAgoTrend = trendRaw.at(-1 - TREND_CHANGE_DAYS);
  return {
    latestKg,
    latestDate: latest.date,
    trendKg: round1(latestTrend),
    trendChange7dKg:
      weekAgoTrend === undefined ? null : round1(latestTrend - weekAgoTrend),
  };
}

export function labsStatus(
  date: string,
  labs: LabsFile[]
): TodayReport["labs"] {
  const latestDate =
    labs
      .map((l) => l.date)
      .filter((d) => d <= date)
      .sort()
      .at(-1) ?? null;
  const due =
    latestDate === null || latestDate <= shiftDate(date, -LABS_DUE_AFTER_DAYS);
  return { latestDate, due };
}

function weekdayOf(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
}

export function buildToday(input: TodayInput): TodayReport {
  const { date } = input;
  const day = input.days.find((d) => d.date === date);
  const totals = day
    ? dayTotals(day)
    : { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
  const target = targetsForDate(input.targets, date);
  return {
    date,
    weekday: weekdayOf(date),
    totals,
    meals: (day?.meals ?? []).map(mealReport),
    target,
    left: target
      ? {
          kcal: target.kcal - totals.kcal,
          proteinG: round1(target.proteinG - totals.protein),
        }
      : null,
    slots: slotCoverage(chartForDate(input.charts, date), day),
    weight: weightReport(date, input.days),
    steps: day?.metrics?.steps ?? null,
    full: day !== undefined && isFullDay(day),
    skipped: day?.skipped ?? false,
    labs: labsStatus(date, input.labs),
  };
}
