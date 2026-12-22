import {
  type AdherenceStats,
  adherenceStats,
  dayTotals,
  isFullDay,
} from "./aggregate.ts";
import { targetsForDate } from "./chart.ts";
import {
  dietStart,
  type HonestyCheck,
  honestyCheck,
  kcalStart,
  type Maintenance,
  measureMaintenance,
  measureWeightPace,
  mifflinMaintenance,
  proposeSteps,
  proposeTarget,
  proteinStart,
  type RapidLossCheck,
  rapidLossCheck,
  type StepsProposal,
  type TargetProposal,
  type TrendPoint,
} from "./coach.ts";
import type {
  DayFile,
  LabResult,
  LabsFile,
  Profile,
  Targets,
} from "./schemas.ts";
import { labsStatus } from "./today.ts";
import { datesBetween, shiftDate } from "./wake-day.ts";
import { weightAnalysis } from "./weight.ts";

const CHART_DAYS = 28;
// Weigh-ins this far before the chart warm up the EMA, so the trend at the
// start of the maintenance window is not just the first raw weigh-in.
const TREND_WARMUP_DAYS = 28;
// A protein start older than this is not traced back for the protein check.
const MAX_LOOKBACK_DAYS = 365;

export interface ReviewWindow {
  from: string;
  to: string;
}

export interface ReviewDay {
  adherence: AdherenceStats["counts"];
  date: string;
  full: boolean;
  kcal: number | null;
  meals: number;
  proteinG: number | null;
  steps: number | null;
  target: {
    floorKcal: number;
    kcal: number;
    proteinG: number;
    steps: number | null;
  } | null;
  trendKg: number | null;
  weightKg: number | null;
}

export interface ReviewReport {
  adherence: AdherenceStats;
  averages: {
    // Food averages cover full days only; steps cover every synced day.
    kcal: number | null;
    proteinG: number | null;
    steps: number | null;
  };
  counts: {
    // Full days eaten under that day's target floor.
    belowFloor: number;
    days: number;
    logged: number;
    full: number;
    weighIns: number;
  };
  days: ReviewDay[];
  honesty: HonestyCheck;
  labs: {
    latestDate: string | null;
    due: boolean;
    outOfRange: LabResult[];
  };
  maintenance: Maintenance;
  proposal: TargetProposal;
  rapidLoss: RapidLossCheck;
  // At least the last 28 days, for the chart.
  series: ReviewDay[];
  steps: StepsProposal;
  target: Targets | null;
  vsTarget: { kcal: number | null; proteinG: number | null } | null;
  weight: {
    latestKg: number;
    latestDate: string;
    trendKg: number;
    // Trend change from the day before the window (or its first weigh-in)
    // to its last weigh-in.
    changeKg: number | null;
  } | null;
  window: ReviewWindow;
}

export interface ReviewInput {
  // Day-files from reviewLoadFrom(...) up to window.to.
  days: DayFile[];
  // Where a proposed target would start: the Monday after the window.
  effectiveFrom: string;
  labs: LabsFile[];
  profile: Profile;
  targets: Targets[];
  window: ReviewWindow;
}

function minDate(...dates: string[]): string {
  return dates.reduce((a, b) => (a < b ? a : b));
}

function chartFrom(window: ReviewWindow): string {
  return minDate(window.from, shiftDate(window.to, 1 - CHART_DAYS));
}

// The earliest day-file the review needs: the chart, a warm-up for the
// weight trend, and where the active protein began for the protein check.
export function reviewLoadFrom(
  window: ReviewWindow,
  targets: Targets[]
): string {
  const active = targetsForDate(targets, window.to);
  const warm = shiftDate(chartFrom(window), -TREND_WARMUP_DAYS);
  const start = active ? minDate(warm, proteinStart(targets, active)) : warm;
  const floor = shiftDate(window.to, -MAX_LOOKBACK_DAYS);
  return start < floor ? floor : start;
}

// The Monday on or after the date.
export function nextMonday(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return shiftDate(date, (8 - weekday) % 7);
}

function reviewDay(
  date: string,
  day: DayFile | undefined,
  trendKg: number | null,
  target: Targets | null
): ReviewDay {
  const logged = day !== undefined && day.meals.length > 0;
  const totals = logged ? dayTotals(day) : null;
  return {
    date,
    kcal: totals?.kcal ?? null,
    proteinG: totals?.protein ?? null,
    meals: day?.meals.length ?? 0,
    full: day !== undefined && isFullDay(day),
    adherence: adherenceStats(day ? [day] : []).counts,
    weightKg: day?.body?.weightKg ?? null,
    trendKg,
    steps: day?.metrics?.steps ?? null,
    target: target
      ? {
          kcal: target.kcal,
          floorKcal: target.floorKcal,
          proteinG: target.proteinG,
          steps: target.stepsTarget ?? null,
        }
      : null,
  };
}

function average(values: Array<number | null>, digits = 0): number | null {
  const present = values.filter((v): v is number => v !== null);
  if (present.length === 0) {
    return null;
  }
  const scale = 10 ** digits;
  const avg = present.reduce((a, b) => a + b, 0) / present.length;
  return Math.round(avg * scale) / scale;
}

function weightSummary(
  trend: TrendPoint[],
  rows: ReviewDay[],
  window: ReviewWindow
): ReviewReport["weight"] {
  const latest = rows.findLast((d) => d.weightKg !== null);
  const latestTrend = trend.findLast((p) => p.date <= window.to);
  if (!(latest && latestTrend) || latest.weightKg === null) {
    return null;
  }
  const start =
    trend.findLast((p) => p.date < window.from) ??
    trend.find((p) => p.date >= window.from);
  const changed =
    start !== undefined &&
    latestTrend.date >= window.from &&
    start.date < latestTrend.date;
  return {
    latestKg: latest.weightKg,
    latestDate: latest.date,
    trendKg: Math.round(latestTrend.kg * 10) / 10,
    changeKg: changed
      ? Math.round((latestTrend.kg - start.kg) * 10) / 10
      : null,
  };
}

function labsSummary(labs: LabsFile[], to: string): ReviewReport["labs"] {
  const status = labsStatus(to, labs);
  const latest = labs.find((l) => l.date === status.latestDate);
  return {
    ...status,
    outOfRange: (latest?.results ?? []).filter(
      (r) => r.flag === "low" || r.flag === "high"
    ),
  };
}

export function buildReview(input: ReviewInput): ReviewReport {
  const { window, targets } = input;
  const byDate = new Map(input.days.map((d) => [d.date, d]));
  const loadFrom = reviewLoadFrom(window, targets);
  const weights = weightAnalysis(
    datesBetween(loadFrom, window.to).map((date) => ({
      date,
      weightKg: byDate.get(date)?.body?.weightKg ?? null,
    }))
  );
  const trend = weights.trend.map((p, i) => ({
    date: p.date,
    kg: weights.trendRaw[i] ?? p.kg,
  }));
  const trendByDate = new Map(weights.trend.map((p) => [p.date, p.kg]));
  const row = (date: string) =>
    reviewDay(
      date,
      byDate.get(date),
      trendByDate.get(date) ?? null,
      targetsForDate(targets, date)
    );
  const series = datesBetween(chartFrom(window), window.to).map(row);
  const rows = series.filter((d) => d.date >= window.from);

  const target = targetsForDate(targets, window.to);
  const weight = weightSummary(trend, series, window);
  const trendKg = trend.findLast((p) => p.date <= window.to)?.kg ?? null;
  const diet = target ? dietStart(targets, target) : null;
  const maintenance = measureMaintenance({
    days: input.days,
    trend,
    to: window.to,
    dietStart: diet,
  });
  const steps = proposeSteps(
    target?.stepsTarget ?? null,
    series.slice(-7).map((d) => d.steps)
  );
  const proteinFrom = target ? proteinStart(targets, target) : null;
  const trendAtProteinStart =
    proteinFrom === null
      ? null
      : (trend.find((p) => p.date >= proteinFrom)?.kg ?? null);
  const dietitianActive =
    target?.source === "dietitian" ||
    targets.some(
      (t) =>
        t.source === "dietitian" &&
        t.effectiveFrom > window.to &&
        t.effectiveFrom <= input.effectiveFrom
    );
  const proposal = proposeTarget({
    current: target,
    dietitianActive,
    effectiveFrom: input.effectiveFrom,
    maintenance,
    proposedSteps: steps.proposed,
    trendKg,
    trendAtProteinStartKg: trendAtProteinStart,
    weightPace:
      target && diet
        ? measureWeightPace({
            current: target,
            days: input.days,
            dietStart: diet,
            kcalStart: kcalStart(targets, target),
            to: window.to,
          })
        : null,
  });

  const full = rows.filter((d) => d.full);
  const averages = {
    kcal: average(full.map((d) => d.kcal)),
    proteinG: average(
      full.map((d) => d.proteinG),
      1
    ),
    steps: average(rows.map((d) => d.steps)),
  };
  const windowDays = rows.flatMap((d) => {
    const day = byDate.get(d.date);
    return day ? [day] : [];
  });
  return {
    window,
    target,
    days: rows,
    counts: {
      days: rows.length,
      logged: rows.filter((d) => d.kcal !== null).length,
      full: full.length,
      weighIns: rows.filter((d) => d.weightKg !== null).length,
      belowFloor: full.filter(
        (d) =>
          d.kcal !== null && d.target !== null && d.kcal < d.target.floorKcal
      ).length,
    },
    averages,
    vsTarget: target
      ? {
          kcal: averages.kcal === null ? null : averages.kcal - target.kcal,
          proteinG:
            averages.proteinG === null
              ? null
              : Math.round((averages.proteinG - target.proteinG) * 10) / 10,
        }
      : null,
    adherence: adherenceStats(windowDays),
    weight,
    maintenance,
    proposal,
    steps,
    honesty: honestyCheck(
      mifflinMaintenance(input.profile, trendKg, window.to),
      maintenance.kcal
    ),
    labs: labsSummary(input.labs, window.to),
    rapidLoss: rapidLossCheck(trend, window.to, diet),
    series,
  };
}
