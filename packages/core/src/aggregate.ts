import type { Adherence, DayFile, Nutrients } from "./schemas.ts";

export type MacroTotals = Pick<
  Nutrients,
  "kcal" | "protein" | "carbs" | "fat" | "fiber"
>;

const FULL_DAY_MIN_MEALS = 3;

const EMPTY_TOTALS: MacroTotals = {
  kcal: 0,
  protein: 0,
  carbs: 0,
  fat: 0,
  fiber: 0,
};

function addTotals(a: MacroTotals, b: MacroTotals): MacroTotals {
  return {
    kcal: a.kcal + b.kcal,
    protein: a.protein + b.protein,
    carbs: a.carbs + b.carbs,
    fat: a.fat + b.fat,
    fiber: a.fiber + b.fiber,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function roundTotals(t: MacroTotals): MacroTotals {
  return {
    kcal: Math.round(t.kcal),
    protein: round1(t.protein),
    carbs: round1(t.carbs),
    fat: round1(t.fat),
    fiber: round1(t.fiber),
  };
}

export function dayTotals(day: DayFile): MacroTotals {
  const total = day.meals
    .flatMap((meal) => meal.items)
    .reduce((acc, item) => addTotals(acc, item.nutrients), EMPTY_TOTALS);
  return roundTotals(total);
}

// Whether enough is logged to read the day's total as what was eaten. A day
// without dinner is half a day, however many snacks it has.
export function isFullDay(day: DayFile): boolean {
  return (
    day.meals.length >= FULL_DAY_MIN_MEALS &&
    day.meals.some((m) => m.slot === "dinner")
  );
}

export interface AdherenceStats {
  counts: Record<Adherence, number>;
  meals: number;
  offPlanPct: number;
  onPlanPct: number;
}

export function adherenceStats(days: DayFile[]): AdherenceStats {
  const counts: Record<Adherence, number> = {
    "on-plan": 0,
    variation: 0,
    "off-plan": 0,
  };
  let meals = 0;
  for (const day of days) {
    for (const meal of day.meals) {
      counts[meal.adherence] += 1;
      meals += 1;
    }
  }
  const pct = (n: number) => (meals === 0 ? 0 : Math.round((n / meals) * 100));
  return {
    meals,
    counts,
    onPlanPct: pct(counts["on-plan"]),
    offPlanPct: pct(counts["off-plan"]),
  };
}

export interface PeriodSummary {
  adherence: AdherenceStats;
  // Over the full days only; null without one.
  averages: MacroTotals | null;
  daysLogged: number;
  from: string;
  fullDays: number;
  to: string;
  treatmentSessions: string[];
  weight: { first: number; last: number; changeKg: number } | null;
  workouts: {
    sessions: number;
    totalMin: number;
    totalEstimatedBurnKcal: number;
  };
}

export function summarize(days: DayFile[]): PeriodSummary {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const full = sorted.filter(isFullDay);
  const totalOfTotals = full.reduce(
    (acc, day) => addTotals(acc, dayTotals(day)),
    EMPTY_TOTALS
  );
  const averages =
    full.length === 0
      ? null
      : roundTotals({
          kcal: totalOfTotals.kcal / full.length,
          protein: totalOfTotals.protein / full.length,
          carbs: totalOfTotals.carbs / full.length,
          fat: totalOfTotals.fat / full.length,
          fiber: totalOfTotals.fiber / full.length,
        });

  const weighIns = sorted.flatMap((d) =>
    d.body?.weightKg === undefined ? [] : [d.body.weightKg]
  );
  const firstWeighIn = weighIns[0];
  const lastWeighIn = weighIns.at(-1);
  const weight =
    firstWeighIn === undefined || lastWeighIn === undefined
      ? null
      : {
          first: firstWeighIn,
          last: lastWeighIn,
          changeKg: round1(lastWeighIn - firstWeighIn),
        };

  const workoutList = sorted.flatMap((d) => d.activity ?? []);
  const workouts = {
    sessions: workoutList.length,
    totalMin: workoutList.reduce((acc, w) => acc + w.durationMin, 0),
    totalEstimatedBurnKcal: workoutList.reduce(
      (acc, w) => acc + (w.estimatedBurnKcal ?? 0),
      0
    ),
  };

  const treatmentSessions = sorted
    .filter((d) => d.body?.treatment !== undefined)
    .map((d) => d.date);

  return {
    from: sorted[0]?.date ?? "",
    to: sorted.at(-1)?.date ?? "",
    daysLogged: sorted.filter((d) => d.meals.length > 0).length,
    fullDays: full.length,
    averages,
    adherence: adherenceStats(sorted),
    weight,
    workouts,
    treatmentSessions,
  };
}
