import { describe, expect, test } from "bun:test";
import {
  adherenceStats,
  buildReview,
  buildToday,
  chartForDate,
  currentWakeDay,
  type DayFile,
  type DietChart,
  dayFileRelativePath,
  dayFileSchema,
  dayTotals,
  deriveEnvelope,
  dietChartSchema,
  dietStart,
  type FoodEntry,
  foodEntrySchema,
  honestyCheck,
  isFullDay,
  labsFileSchema,
  type Measure,
  measureMaintenance,
  measureWeightPace,
  mifflinMaintenance,
  nextMonday,
  type Profile,
  profileSchema,
  proposeProtein,
  proposeSteps,
  proposeTarget,
  rapidLossCheck,
  recomputeDay,
  resolveGrams,
  scaleTo,
  shiftDate,
  summarize,
  type Targets,
  targetsForDate,
  targetsSchema,
  wakeDay,
  weightAnalysis,
} from "./index.ts";

function must<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error("fixture value missing");
  }
  return value;
}

const paneer: FoodEntry = {
  id: "paneer-tikka-masala-home",
  name: "paneer tikka masala",
  context: "home",
  per100g: { kcal: 178, protein: 7.8, carbs: 6.1, fat: 13.9, fiber: 1.1 },
  servingG: 180,
  source: "indb:paneer_tikka_masala",
  resolvedAt: "2026-07-01",
};

const roti: FoodEntry = {
  id: "roti-home",
  name: "roti",
  context: "home",
  per100g: { kcal: 299, protein: 7.9, carbs: 46.1, fat: 8.7, fiber: 4.9 },
  servingG: 40,
  source: "usda:2343914",
  resolvedAt: "2026-07-01",
};

function makeDay(overrides: Partial<DayFile> = {}): DayFile {
  return {
    date: "2026-07-04",
    meals: [
      {
        slot: "lunch",
        time: "13:30",
        adherence: "on-plan",
        items: [
          {
            input: "1 katori paneer tikka masala",
            food: "paneer tikka masala",
            foodId: paneer.id,
            qty: { amount: 1, unit: "katori", grams: 180, basis: "measures" },
            nutrients: { kcal: 320, protein: 14, carbs: 11, fat: 25, fiber: 2 },
            source: "indb:paneer_tikka_masala",
            confidence: "high",
          },
          {
            input: "2 rotis",
            food: "roti",
            foodId: roti.id,
            qty: { amount: 2, unit: "roti", grams: 80, basis: "measures" },
            nutrients: {
              kcal: 239,
              protein: 6.3,
              carbs: 36.9,
              fat: 7,
              fiber: 3.9,
            },
            source: "usda:2343914",
            confidence: "high",
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe("dayFileSchema", () => {
  test("accepts a valid day file", () => {
    expect(dayFileSchema.safeParse(makeDay()).success).toBe(true);
  });

  test("rejects unknown keys loudly", () => {
    const result = dayFileSchema.safeParse({ ...makeDay(), calories: 2000 });
    expect(result.success).toBe(false);
  });

  test("rejects an item missing core nutrients", () => {
    const day = makeDay();
    const item = must(must(day.meals[0]).items[0]) as unknown as Record<
      string,
      unknown
    >;
    item.nutrients = { kcal: 320, protein: 14 };
    expect(dayFileSchema.safeParse(day).success).toBe(false);
  });

  test("rejects a malformed date", () => {
    expect(
      dayFileSchema.safeParse(makeDay({ date: "04-07-2026" })).success
    ).toBe(false);
  });
});

describe("wakeDay", () => {
  test("daytime maps to same date", () => {
    expect(wakeDay("2026-07-04 13:30")).toBe("2026-07-04");
  });

  test("03:59 maps to previous date", () => {
    expect(wakeDay("2026-07-04 03:59")).toBe("2026-07-03");
  });

  test("04:00 maps to same date", () => {
    expect(wakeDay("2026-07-04 04:00")).toBe("2026-07-04");
  });

  test("crosses month boundary", () => {
    expect(wakeDay("2026-07-01 01:00")).toBe("2026-06-30");
  });

  test("honors a non-default cutoff", () => {
    expect(wakeDay("2026-07-04 05:30", 6)).toBe("2026-07-03");
    expect(wakeDay("2026-07-04 06:00", 6)).toBe("2026-07-04");
  });

  test("rejects garbage input", () => {
    expect(() => wakeDay("yesterday evening")).toThrow();
  });
});

describe("profileSchema", () => {
  test("requires timezone", () => {
    expect(profileSchema.safeParse({}).success).toBe(false);
  });

  test("defaults wakeDayCutoffHour to 4", () => {
    const parsed = profileSchema.parse({ timezone: "Asia/Kolkata" });
    expect(parsed.wakeDayCutoffHour).toBe(4);
  });

  test("accepts a custom gender string", () => {
    const parsed = profileSchema.parse({
      timezone: "Asia/Kolkata",
      gender: "non-binary",
    });
    expect(parsed.gender).toBe("non-binary");
  });
});

describe("dayFileRelativePath", () => {
  test("shards by year/month with full date filename", () => {
    expect(dayFileRelativePath("2026-07-04")).toBe(
      "data/days/2026/07/2026-07-04.json"
    );
  });
});

describe("resolveGrams", () => {
  const measures: Measure[] = [
    { unit: "katori", grams: 150 },
    { unit: "roti", grams: 40 },
  ];

  test("grams pass through as weighed", () => {
    expect(resolveGrams(100, "g", measures)).toEqual({
      grams: 100,
      basis: "weighed",
    });
  });

  test("calibrated unit multiplies out", () => {
    expect(resolveGrams(2, "roti", measures)).toEqual({
      grams: 80,
      basis: "measures",
    });
  });

  test("unit lookup is case-insensitive", () => {
    expect(resolveGrams(1, "Katori", measures)).toEqual({
      grams: 150,
      basis: "measures",
    });
  });

  test("unknown unit returns null", () => {
    expect(resolveGrams(1, "bowl", measures)).toBeNull();
  });
});

describe("dayTotals", () => {
  test("sums items across meals", () => {
    expect(dayTotals(makeDay())).toEqual({
      kcal: 559,
      protein: 20.3,
      carbs: 47.9,
      fat: 32,
      fiber: 5.9,
    });
  });
});

describe("adherenceStats", () => {
  test("counts labels and computes percentages", () => {
    const days = [
      makeDay(),
      makeDay({
        date: "2026-07-05",
        meals: [
          { ...must(makeDay().meals[0]), adherence: "off-plan" },
          {
            ...must(makeDay().meals[0]),
            slot: "dinner",
            adherence: "variation",
          },
        ],
      }),
    ];
    const stats = adherenceStats(days);
    expect(stats.meals).toBe(3);
    expect(stats.counts).toEqual({ "on-plan": 1, variation: 1, "off-plan": 1 });
    expect(stats.onPlanPct).toBe(33);
    expect(stats.offPlanPct).toBe(33);
  });
});

describe("summarize", () => {
  test("weight change, workouts, treatment annotations", () => {
    const days = [
      makeDay({
        body: { weightKg: 82.4 },
        activity: [{ type: "gym", durationMin: 60, estimatedBurnKcal: 300 }],
      }),
      makeDay({
        date: "2026-07-05",
        body: { weightKg: 82.1, treatment: "session 4" },
      }),
    ];
    const summary = summarize(days);
    expect(summary.daysLogged).toBe(2);
    expect(summary.weight).toEqual({ first: 82.4, last: 82.1, changeKg: -0.3 });
    expect(summary.workouts).toEqual({
      sessions: 1,
      totalMin: 60,
      totalEstimatedBurnKcal: 300,
    });
    expect(summary.treatmentSessions).toEqual(["2026-07-05"]);
  });

  test("averages cover full days only, so an empty or half day does not count as 0", () => {
    const summary = summarize([
      { date: "2026-12-20", meals: fullDayMeals(1800) },
      { date: "2026-12-21", meals: fullDayMeals(900).slice(0, 2) },
      { date: "2026-12-22", meals: [], skipped: true },
    ]);
    expect(summary.averages?.kcal).toBe(1800);
    expect(summary.fullDays).toBe(1);
    expect(summary.daysLogged).toBe(2);
  });

  test("empty input yields no averages", () => {
    const summary = summarize([]);
    expect(summary.daysLogged).toBe(0);
    expect(summary.weight).toBeNull();
  });
});

describe("chartForDate", () => {
  const chartV1: DietChart = {
    effectiveFrom: "2026-06-01",
    slots: [
      {
        slot: "lunch",
        options: [{ id: "1", description: "grilled chicken + salad" }],
      },
    ],
  };
  const chartV2: DietChart = { ...chartV1, effectiveFrom: "2026-07-01" };

  test("picks the latest chart effective on or before the date", () => {
    expect(chartForDate([chartV2, chartV1], "2026-06-15")).toBe(chartV1);
    expect(chartForDate([chartV2, chartV1], "2026-07-04")).toBe(chartV2);
  });

  test("returns null before any chart", () => {
    expect(chartForDate([chartV1], "2026-05-01")).toBeNull();
  });
});

describe("deriveEnvelope", () => {
  test("sums per-slot min/max across resolved options", () => {
    const chart: DietChart = {
      effectiveFrom: "2026-07-01",
      slots: [
        {
          slot: "lunch",
          options: [
            {
              id: "1",
              description: "paneer tikka masala",
              foodIds: [paneer.id],
            },
            { id: "2", description: "2 rotis worth", foodIds: [roti.id] },
          ],
        },
      ],
    };
    const envelope = deriveEnvelope(chart, [paneer, roti]);
    expect(envelope.kcal.min).toBe(120);
    expect(envelope.kcal.max).toBe(320);
    expect(envelope.unresolvedOptions).toEqual([]);
  });

  test("reports unresolved options instead of guessing", () => {
    const chart: DietChart = {
      effectiveFrom: "2026-07-01",
      slots: [
        {
          slot: "breakfast",
          options: [
            { id: "1", description: "poha" },
            { id: "2", description: "mystery", foodIds: ["not-in-cache"] },
          ],
        },
      ],
    };
    const envelope = deriveEnvelope(chart, [paneer]);
    expect(envelope.unresolvedOptions).toEqual(["breakfast/1", "breakfast/2"]);
    expect(envelope.kcal).toEqual({ min: 0, max: 0 });
  });
});

describe("recomputeDay", () => {
  test("re-derives nutrients from corrected cache entries", () => {
    const correctedPaneer: FoodEntry = {
      ...paneer,
      per100g: { kcal: 200, protein: 8, carbs: 7, fat: 16, fiber: 1 },
    };
    const result = recomputeDay(makeDay(), [correctedPaneer, roti]);
    expect(result.changed).toBe(true);
    expect(result.changedItems).toEqual(["lunch/paneer tikka masala"]);
    expect(result.day.meals[0]?.items[0]?.nutrients.kcal).toBe(360);
    expect(result.day.meals[0]?.items[1]?.nutrients.kcal).toBe(239);
  });

  test("no-op when cache matches logged values", () => {
    const day = makeDay();
    must(must(day.meals[0]).items[0]).nutrients = scaleTo(paneer.per100g, 180);
    must(must(day.meals[0]).items[1]).nutrients = scaleTo(roti.per100g, 80);
    const result = recomputeDay(day, [paneer, roti]);
    expect(result.changed).toBe(false);
    expect(result.day).toBe(day);
  });

  test("items without foodId are untouched", () => {
    const day = makeDay();
    const { foodId: _omitted, ...withoutFoodId } = must(
      must(day.meals[0]).items[0]
    );
    must(day.meals[0]).items[0] = withoutFoodId;
    const result = recomputeDay(day, [
      {
        ...paneer,
        per100g: { kcal: 999, protein: 1, carbs: 1, fat: 1, fiber: 1 },
      },
      roti,
    ]);
    expect(result.day.meals[0]?.items[0]?.nutrients.kcal).toBe(320);
  });
});

const baseProfile: Profile = {
  timezone: "Asia/Kolkata",
  wakeDayCutoffHour: 4,
};

function simpleDay(
  date: string,
  kcal: number,
  overrides: Partial<DayFile> = {}
): DayFile {
  return {
    date,
    meals: [
      {
        slot: "lunch",
        adherence: "on-plan",
        items: [
          {
            input: "meal",
            food: "meal",
            qty: { amount: 1, unit: "plate", grams: 300, basis: "estimate" },
            nutrients: { kcal, protein: 30, carbs: 50, fat: 20, fiber: 5 },
            source: "llm-estimate",
            confidence: "medium",
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe("weightAnalysis", () => {
  const series = (weights: Array<number | null>) =>
    weights.map((weightKg, i) => ({
      date: shiftDate("2026-07-01", i),
      weightKg,
    }));

  test("smooths weigh-ins with a 0.1 EMA", () => {
    expect(weightAnalysis(series([80, 81, 80])).trend).toEqual([
      { date: "2026-07-01", kg: 80 },
      { date: "2026-07-02", kg: 80.1 },
      { date: "2026-07-03", kg: 80.09 },
    ]);
  });

  test("interpolates missing days before smoothing", () => {
    expect(weightAnalysis(series([80, null, 82])).trend).toEqual([
      { date: "2026-07-01", kg: 80 },
      { date: "2026-07-02", kg: 80.1 },
      { date: "2026-07-03", kg: 80.29 },
    ]);
  });

  test("the trend starts at the first weigh-in", () => {
    expect(weightAnalysis(series([null, 80, null])).trend).toEqual([
      { date: "2026-07-02", kg: 80 },
    ]);
  });
});

// Three meals, dinner included, that add up to kcal and 30 g protein.
function fullDayMeals(kcal: number): DayFile["meals"] {
  const meal = must(simpleDay("2026-12-19", kcal / 3).meals[0]);
  const item = must(meal.items[0]);
  const items = [{ ...item, nutrients: { ...item.nutrients, protein: 10 } }];
  return ["breakfast", "tea", "dinner"].map((slot) => ({
    ...meal,
    slot,
    items,
  }));
}

// A full day, with or without a weigh-in, for the coach engine.
function coachDay(date: string, kcal: number, weightKg?: number): DayFile {
  return {
    date,
    meals: fullDayMeals(kcal),
    ...(weightKg !== undefined && { body: { weightKg } }),
  };
}

function straightTrend(from: string, days: number, startKg: number) {
  return Array.from({ length: days }, (_, i) => ({
    date: shiftDate(from, i),
    kg: startKg - i * 0.1,
  }));
}

describe("isFullDay", () => {
  const full = coachDay("2026-12-20", 1800);

  test("three meals with dinner make a full day", () => {
    expect(isFullDay(full)).toBe(true);
  });

  test("a day with many meals but no dinner is not full", () => {
    const meals = full.meals.map((m) => ({ ...m, slot: "snack" }));
    expect(isFullDay({ ...full, meals })).toBe(false);
  });

  test("dinner alone is not a full day", () => {
    expect(isFullDay({ ...full, meals: full.meals.slice(-1) })).toBe(false);
  });

  test("asking for quiet does not discard a day that is logged anyway", () => {
    expect(isFullDay({ ...full, skipped: true })).toBe(true);
  });
});

describe("dietStart", () => {
  test("gohan's weekly tweaks keep the diet's first start", () => {
    const first = makeTarget();
    const tweak = makeTarget({ effectiveFrom: "2027-01-18", kcal: 1650 });
    expect(dietStart([tweak, first], tweak)).toBe("2026-12-19");
  });

  test("a dietitian target starts a new diet", () => {
    const first = makeTarget();
    const dietitian = makeTarget({
      effectiveFrom: "2027-01-05",
      source: "dietitian",
    });
    const tweak = makeTarget({ effectiveFrom: "2027-03-01" });
    expect(dietStart([first, dietitian], dietitian)).toBe("2027-01-05");
    expect(dietStart([first, dietitian, tweak], tweak)).toBe("2027-03-01");
  });
});

describe("measureMaintenance", () => {
  const to = "2027-01-28";
  const from = shiftDate(to, -27);
  const weighInEvery = (n: number) =>
    Array.from({ length: 28 }, (_, i) =>
      coachDay(
        shiftDate(from, i),
        1800,
        i % n === 0 ? 112 - i * 0.1 : undefined
      )
    );

  test("intake minus the trend change, over the last 28 days", () => {
    const result = measureMaintenance({
      days: weighInEvery(2),
      trend: straightTrend(from, 28, 112),
      to,
      dietStart: null,
    });
    // -2.7 kg over 27 days is 770 kcal a day under maintenance
    expect(result.kcal).toBe(2570);
    expect(result.avgIntakeKcal).toBe(1800);
    expect(result.trendChangeKg).toBe(-2.7);
    expect(result.window).toEqual({ from, to });
    expect(result.reason).toBeNull();
  });

  test("needs 6 weigh-ins in the window", () => {
    const result = measureMaintenance({
      days: weighInEvery(6),
      trend: straightTrend(from, 28, 112),
      to,
      dietStart: null,
    });
    expect(result.weighIns).toBe(5);
    expect(result.kcal).toBeNull();
    expect(result.reason).toContain("5 weigh-ins (need 6)");
  });

  test("needs 10 full days; half-logged days do not count", () => {
    const days = weighInEvery(2).map((d, i) =>
      i < 19 ? { ...d, meals: d.meals.slice(0, 2) } : d
    );
    const result = measureMaintenance({
      days,
      trend: straightTrend(from, 28, 112),
      to,
      dietStart: null,
    });
    expect(result.usableDays).toBe(9);
    expect(result.kcal).toBeNull();
    expect(result.reason).toContain("9 full days");
  });

  test("skips the first 14 days of a diet", () => {
    const result = measureMaintenance({
      days: weighInEvery(2),
      trend: straightTrend(from, 28, 112),
      to,
      dietStart: "2026-12-29",
    });
    expect(result.window).toEqual({ from: "2027-01-12", to });
    expect(result.kcal).toBe(2570);
  });

  test("is null until 14 days of data follow the water-weight days", () => {
    const result = measureMaintenance({
      days: weighInEvery(2),
      trend: straightTrend(from, 28, 112),
      to: "2027-01-10",
      dietStart: "2026-12-19",
    });
    expect(result.kcal).toBeNull();
    expect(result.window).toBeNull();
    expect(result.reason).toContain("ready from 2027-01-15");
  });
});

describe("measureWeightPace", () => {
  const to = "2027-02-28";
  const from = shiftDate(to, -27);
  const weighIn = (date: string, weightKg: number): DayFile => ({
    date,
    meals: [],
    body: { weightKg },
  });
  const input = {
    current: makeTarget(),
    days: Array.from({ length: 28 }, (_, i) =>
      weighIn(shiftDate(from, i), 110 - i * 0.1)
    ),
    dietStart: "2026-12-19",
    kcalStart: "2026-12-19",
    to,
  };

  test("reads the pace from weigh-ins alone", () => {
    const pace = measureWeightPace(input);
    // 0.1 kg a day is 770 kcal a day, and 0.64% of 108.65 kg a week
    expect(pace?.impliedMaintenanceKcal).toBe(2570);
    expect(pace?.lossPctPerWeek).toBe(0.64);
  });

  test("water lost in the first 14 days of a diet does not count", () => {
    const water = Array.from({ length: 14 }, (_, i) =>
      weighIn(shiftDate(from, i - 14), 115 - i * 0.35)
    );
    const pace = measureWeightPace({
      ...input,
      days: [...water, ...input.days],
      dietStart: shiftDate(from, -14),
    });
    expect(pace?.lossPctPerWeek).toBe(0.64);
  });

  test("waits 21 days after the calorie target last changed", () => {
    const at = (daysAgo: number) =>
      measureWeightPace({ ...input, kcalStart: shiftDate(to, -daysAgo) });
    expect(at(20)).toBeNull();
    expect(at(21)).not.toBeNull();
  });

  test("needs 10 weigh-ins", () => {
    const days = input.days.filter((_, i) => i % 3 === 0);
    expect(measureWeightPace({ ...input, days })).not.toBeNull();
    expect(measureWeightPace({ ...input, days: days.slice(0, -1) })).toBeNull();
  });

  test("weigh-ins bunched in one stretch are not a month of data", () => {
    const days = input.days.filter((_, i) => i < 14 || i === 27);
    expect(measureWeightPace({ ...input, days })).not.toBeNull();
    const bunched = input.days.filter((_, i) => i < 7 || i > 24);
    expect(measureWeightPace({ ...input, days: bunched })).toBeNull();
  });
});

describe("proposeTarget", () => {
  const maintenance = (kcal: number | null) => ({
    kcal,
    reason: kcal === null ? "Not enough data." : null,
    avgIntakeKcal: null,
    trendChangeKg: null,
    spanDays: 27,
    usableDays: 20,
    weighIns: 14,
    window: null,
  });
  const base = {
    current: makeTarget({ pacePctPerWeek: [0.75, 1], stepsTarget: 6000 }),
    dietitianActive: false,
    effectiveFrom: "2027-02-01",
    maintenance: maintenance(2900),
    proposedSteps: null,
    trendKg: 112,
    trendAtProteinStartKg: 113,
    weightPace: null,
  };

  test("maintenance minus the deficit for the middle of the pace", () => {
    const result = proposeTarget(base);
    // 112 kg x 0.875% x 7,700 / 7 = 1,078 kcal a day
    expect(result.basis).toEqual({
      capped: null,
      deficitKcal: 1078,
      from: "logs",
      idealKcal: 1820,
      maintenanceKcal: 2900,
      pacePctPerWeek: 0.875,
      trendKg: 112,
    });
    expect(result.target).toEqual({
      effectiveFrom: "2027-02-01",
      source: "gohan",
      kcal: 1820,
      proteinG: 110,
      floorKcal: 1500,
      pacePctPerWeek: [0.75, 1],
      stepsTarget: 6000,
    });
  });

  test("moves at most 150 kcal a week", () => {
    const result = proposeTarget({ ...base, maintenance: maintenance(2570) });
    expect(result.target?.kcal).toBe(1650);
    expect(result.basis?.capped).toBe("step");
  });

  test("never goes under the floor", () => {
    const result = proposeTarget({
      ...base,
      current: { ...base.current, kcal: 1600 },
      maintenance: maintenance(2300),
    });
    expect(result.target?.kcal).toBe(1500);
    expect(result.basis?.capped).toBe("floor");
  });

  test("never implies losing faster than the top of the pace range", () => {
    // Ideal is 3,400 - 1,078 = 2,320, but one 150 kcal step would leave
    // 1,950: a 1,450 kcal deficit, 1.2% a week. 1% allows 1,232 at most.
    const result = proposeTarget({ ...base, maintenance: maintenance(3400) });
    expect(result.target?.kcal).toBe(2170);
    expect(result.basis?.capped).toBe("pace");
  });

  test("a step change alone never carries a kcal under the floor", () => {
    const result = proposeTarget({
      ...base,
      current: { ...base.current, kcal: 1400 },
      maintenance: maintenance(null),
      proposedSteps: 6500,
    });
    expect(result.target?.kcal).toBe(1500);
  });

  test("keeps the target when it already matches", () => {
    const result = proposeTarget({ ...base, maintenance: maintenance(2880) });
    expect(result.target).toBeNull();
    expect(result.reason).toContain("already matches");
  });

  test("never touches an active dietitian target", () => {
    const result = proposeTarget({ ...base, dietitianActive: true });
    expect(result.target).toBeNull();
    expect(result.reason).toContain("dietitian");
  });

  test("without measured maintenance, calories stay and the reason says why", () => {
    const result = proposeTarget({ ...base, maintenance: maintenance(null) });
    expect(result.target).toBeNull();
    expect(result.reason).toBe(
      "Calories stay: no measured maintenance yet. Not enough data."
    );
  });

  test("without full days, a weight trend outside the pace range moves calories", () => {
    const noLogs = { ...base, maintenance: maintenance(null) };
    const flat = proposeTarget({
      ...noLogs,
      weightPace: {
        impliedMaintenanceKcal: 1800,
        lossPctPerWeek: 0,
      },
    });
    expect(flat.target?.kcal).toBe(1650);
    expect(flat.basis?.from).toBe("weight");
    // 1.4% a week is 1,725 kcal a day under maintenance, past the 1% top.
    const fast = proposeTarget({
      ...noLogs,
      weightPace: {
        impliedMaintenanceKcal: 3525,
        lossPctPerWeek: 1.4,
      },
    });
    expect(fast.target?.kcal).toBe(2300);
  });

  test("without full days, a weight trend inside the pace range keeps calories", () => {
    const result = proposeTarget({
      ...base,
      maintenance: maintenance(null),
      weightPace: {
        impliedMaintenanceKcal: 2900,
        lossPctPerWeek: 0.9,
      },
    });
    expect(result.target).toBeNull();
    expect(result.reason).toContain("falling 0.9% a week");
  });

  test("a step change alone still makes a new target", () => {
    const result = proposeTarget({
      ...base,
      maintenance: maintenance(null),
      proposedSteps: 6500,
    });
    expect(result.target?.kcal).toBe(1800);
    expect(result.target?.stepsTarget).toBe(6500);
    expect(result.reason).toContain("Calories stay");
  });

  test("protein follows trend weight after a 5 kg change", () => {
    expect(proposeProtein(base.current, 104.3, 110).valueOf()).toBe(105);
    expect(proposeProtein(base.current, 106, 110)).toBe(110);
    expect(proposeProtein(base.current, 90, 97)).toBe(100);
  });
});

describe("proposeSteps", () => {
  test("raises the target by 500 when 5 logged days average above it", () => {
    const result = proposeSteps(6000, [
      6200,
      7000,
      null,
      6100,
      5900,
      6800,
      null,
    ]);
    expect(result).toEqual({
      current: 6000,
      avg7d: 6400,
      daysWithSteps: 5,
      proposed: 6500,
      reason:
        "Average 6,400 steps reached the 6,000 target on 5 logged days; raise it to 6,500.",
    });
  });

  test("keeps the target with too few days or a lower average", () => {
    expect(
      proposeSteps(6000, [9000, 9000, 9000, 9000, null, null, null]).proposed
    ).toBeNull();
    expect(
      proposeSteps(6000, [5000, 5000, 5000, 5000, 5000, 7000, 7000]).proposed
    ).toBeNull();
  });

  test("caps at 10,000", () => {
    expect(proposeSteps(9800, new Array(7).fill(11_000)).proposed).toBe(10_000);
    expect(proposeSteps(10_000, new Array(7).fill(11_000)).proposed).toBeNull();
  });
});

describe("honesty check", () => {
  const profile: Profile = {
    ...baseProfile,
    heightCm: 175,
    birthYear: 1996,
    gender: "male",
  };

  test("Mifflin-St Jeor times 1.3", () => {
    expect(mifflinMaintenance(profile, 80, "2026-07-01")).toBe(2273);
    expect(mifflinMaintenance(baseProfile, 80, "2026-07-01")).toBeNull();
  });

  test("flags a formula maintenance more than 400 kcal above the measured one", () => {
    expect(honestyCheck(2700, 2250)).toEqual({
      formulaKcal: 2700,
      measuredKcal: 2250,
      gapKcal: 450,
      flagged: true,
    });
    expect(honestyCheck(2600, 2250).flagged).toBe(false);
    expect(honestyCheck(2600, null)).toEqual({
      formulaKcal: 2600,
      measuredKcal: null,
      gapKcal: null,
      flagged: false,
    });
  });
});

describe("rapidLossCheck", () => {
  // One trend point a day, falling `perDay` kg from `startKg`.
  const falling = (startKg: number, perDay: number, days = 21) =>
    Array.from({ length: days }, (_, i) => ({
      date: shiftDate("2027-01-01", i),
      kg: startKg - perDay * i,
    }));

  test("flags a trend falling faster than 1.5% of body weight a week over 14 days", () => {
    // 101.2 kg on 01-07 to 97 kg on 01-21: 2.1 kg a week, 2.08%
    const result = rapidLossCheck(falling(103, 0.3), "2027-01-21", null);
    expect(result.flagged).toBe(true);
    expect(result.from).toBe("2027-01-07");
    expect(result.to).toBe("2027-01-21");
    expect(result.pctPerWeek).toBeCloseTo(2.08, 2);
  });

  test("a steady 1.4% a week is not flagged", () => {
    // 98.8 kg to 96 kg over 14 days: 1.4 kg a week, 1.42%
    const result = rapidLossCheck(falling(100, 0.2), "2027-01-21", null);
    expect(result.flagged).toBe(false);
    expect(result.pctPerWeek).toBeCloseTo(1.42, 2);
  });

  test("needs a trend that reaches back 14 days and a weigh-in inside them", () => {
    const short = rapidLossCheck(falling(100, 0.5, 10), "2027-01-10", null);
    expect(short).toEqual({
      flagged: false,
      pctPerWeek: null,
      from: null,
      to: null,
    });
    const stale = rapidLossCheck(falling(100, 0.5, 5), "2027-01-30", null);
    expect(stale.flagged).toBe(false);
    expect(stale.pctPerWeek).toBeNull();
  });

  test("uses the last trend point on or before the review end", () => {
    // Weigh-ins stopped on 01-18; the window still ends on 01-21.
    const result = rapidLossCheck(falling(103, 0.3, 18), "2027-01-21", null);
    expect(result.from).toBe("2027-01-07");
    expect(result.to).toBe("2027-01-18");
    expect(result.flagged).toBe(true);
  });

  test("never fires in the first 14 days of a diet", () => {
    // Diet began 01-08, so 01-21 is its 14th day. The same 2% a week fall
    // that flags above is early water loss here, not a red flag.
    const result = rapidLossCheck(
      falling(103, 0.3),
      "2027-01-21",
      "2027-01-08"
    );
    expect(result).toEqual({
      flagged: false,
      pctPerWeek: null,
      from: null,
      to: null,
    });
  });

  test("leaves the water-weight days out of the rate", () => {
    // Diet began 01-01: 0.8 kg a day of water loss to 01-14, then a slow
    // 0.1 kg a day. Over 01-10..01-24 that is 2.2% a week; counted from
    // 01-15 only, it is 0.7%.
    const trend = Array.from({ length: 24 }, (_, i) => ({
      date: shiftDate("2027-01-01", i),
      kg: i < 14 ? 110 - 0.8 * i : 99.2 - 0.1 * (i - 14),
    }));
    expect(rapidLossCheck(trend, "2027-01-24", null).flagged).toBe(true);
    const result = rapidLossCheck(trend, "2027-01-24", "2027-01-01");
    expect(result.flagged).toBe(false);
    expect(result.from).toBe("2027-01-15");
    expect(result.to).toBe("2027-01-24");
  });

  test("still flags rapid loss that goes on after the water-weight days", () => {
    const result = rapidLossCheck(
      falling(103, 0.3, 24),
      "2027-01-24",
      "2027-01-01"
    );
    expect(result.flagged).toBe(true);
    expect(result.from).toBe("2027-01-15");
  });

  test("needs a week of trend after the water-weight days", () => {
    const result = rapidLossCheck(
      falling(103, 0.5, 20),
      "2027-01-20",
      "2027-01-01"
    );
    expect(result.flagged).toBe(false);
    expect(result.pctPerWeek).toBeNull();
  });
});

describe("nextMonday", () => {
  test("is the Monday on or after the date", () => {
    expect(nextMonday("2027-01-17")).toBe("2027-01-18");
    expect(nextMonday("2027-01-18")).toBe("2027-01-18");
    expect(nextMonday("2027-01-19")).toBe("2027-01-25");
  });
});

describe("buildReview", () => {
  const target = makeTarget({ pacePctPerWeek: [0.75, 1], stepsTarget: 6000 });
  // Six weeks of full days from the target's start, weighing in every
  // other day while the scale falls 0.1 kg a day.
  const days = Array.from({ length: 42 }, (_, i) => ({
    ...coachDay(
      shiftDate("2026-12-19", i),
      1800,
      i % 2 === 0 ? 113 - i * 0.1 : undefined
    ),
    metrics: { steps: 6500, source: "manual" as const },
  }));
  const window = { from: "2027-01-23", to: "2027-01-29" };
  const review = buildReview({
    days,
    targets: [target],
    labs: [
      {
        date: "2027-01-10",
        results: [
          { test: "TSH", value: 6.2, unit: "mIU/L", flag: "high" },
          { test: "HbA1c", value: 5.4, unit: "%", flag: "normal" },
        ],
      },
    ],
    profile: baseProfile,
    window,
    effectiveFrom: "2027-02-01",
  });

  test("covers the week with a 28-day chart series", () => {
    expect(review.days.map((d) => d.date)).toEqual([
      "2027-01-23",
      "2027-01-24",
      "2027-01-25",
      "2027-01-26",
      "2027-01-27",
      "2027-01-28",
      "2027-01-29",
    ]);
    expect(review.series).toHaveLength(28);
    expect(review.series.at(-1)?.date).toBe("2027-01-29");
    expect(review.counts).toEqual({
      belowFloor: 0,
      days: 7,
      logged: 7,
      full: 7,
      weighIns: 3,
    });
    expect(review.averages).toEqual({ kcal: 1800, proteinG: 30, steps: 6500 });
    expect(review.vsTarget).toEqual({ kcal: 0, proteinG: -80 });
  });

  test("weight shows the trend and its change over the week", () => {
    expect(review.weight?.latestKg).toBeCloseTo(109, 5);
    expect(review.weight?.latestDate).toBe("2027-01-28");
    // 01-22 to the last weigh-in on 01-28: six days at 0.1 kg a day
    expect(review.weight?.changeKg).toBe(-0.6);
  });

  test("measures maintenance after the water-weight days and proposes a target", () => {
    expect(review.maintenance.window?.from).toBe("2027-01-02");
    // True maintenance is 2,570; the EMA still lags a steady fall this soon
    // after the first weigh-in, so the measure reads a little low.
    expect(review.maintenance.kcal).toBe(2513);
    expect(review.proposal.target?.kcal).toBe(1650);
    expect(review.proposal.basis?.capped).toBe("step");
    expect(review.proposal.target?.effectiveFrom).toBe("2027-02-01");
    expect(review.proposal.target?.stepsTarget).toBe(6500);
    expect(review.steps.proposed).toBe(6500);
  });

  test("a 0.1 kg a day fall is not a red flag", () => {
    expect(review.rapidLoss.flagged).toBe(false);
    expect(review.rapidLoss.pctPerWeek).not.toBeNull();
  });

  test("lists out-of-range lab values", () => {
    expect(review.labs.latestDate).toBe("2027-01-10");
    expect(review.labs.outOfRange.map((r) => r.test)).toEqual(["TSH"]);
  });

  test("a dietitian target scheduled before the new start blocks the proposal", () => {
    const blocked = buildReview({
      days,
      targets: [
        target,
        makeTarget({ effectiveFrom: "2027-01-31", source: "dietitian" }),
      ],
      labs: [],
      profile: baseProfile,
      window,
      effectiveFrom: "2027-02-01",
    });
    expect(blocked.proposal.target).toBeNull();
    expect(blocked.proposal.reason).toContain("dietitian");
  });

  test("protein counts the 5 kg from its last change, across weekly kcal tweaks", () => {
    // Ten weeks of daily weigh-ins falling 0.1 kg a day from 113 kg, with a
    // gohan kcal tweak a month in that kept protein at 110 g.
    const long = Array.from({ length: 70 }, (_, i) =>
      coachDay(shiftDate("2026-12-19", i), 1800, 113 - i * 0.1)
    );
    const tweak = makeTarget({
      effectiveFrom: "2027-01-18",
      kcal: 1650,
      pacePctPerWeek: [0.75, 1],
    });
    const result = buildReview({
      days: long,
      targets: [target, tweak],
      labs: [],
      profile: baseProfile,
      window: { from: "2027-02-20", to: "2027-02-26" },
      effectiveFrom: "2027-03-01",
    });
    expect(result.proposal.target?.proteinG).toBe(105);
  });

  test("counts full days eaten under the floor", () => {
    const low = days.map((d, i) =>
      i >= 38 ? { ...d, meals: fullDayMeals(1200) } : d
    );
    const result = buildReview({
      days: low,
      targets: [target],
      labs: [],
      profile: baseProfile,
      window,
      effectiveFrom: "2027-02-01",
    });
    expect(result.counts.belowFloor).toBe(4);
  });

  test("averages leave out half-logged days", () => {
    const half = days.map((d, i) =>
      i >= 38 ? { ...d, meals: fullDayMeals(900).slice(0, 2) } : d
    );
    const result = buildReview({
      days: half,
      targets: [target],
      labs: [],
      profile: baseProfile,
      window,
      effectiveFrom: "2027-02-01",
    });
    expect(result.counts.logged).toBe(7);
    expect(result.counts.full).toBe(3);
    expect(result.averages.kcal).toBe(1800);
  });

  test("with no data, nothing is proposed and the reasons say what is missing", () => {
    const empty = buildReview({
      days: [],
      targets: [target],
      labs: [],
      profile: baseProfile,
      window: { from: "2026-12-20", to: "2026-12-26" },
      effectiveFrom: "2026-12-28",
    });
    expect(empty.counts.logged).toBe(0);
    expect(empty.weight).toBeNull();
    expect(empty.averages.kcal).toBeNull();
    expect(empty.proposal.target).toBeNull();
    expect(empty.maintenance.reason).not.toBeNull();
    expect(empty.steps.reason).toContain("0 of the last 7 days");
  });
});

describe("scaleTo", () => {
  test("scales per-100g including micros", () => {
    const scaled = scaleTo(
      {
        kcal: 100,
        protein: 10,
        carbs: 5,
        fat: 2,
        fiber: 1,
        micros: { iron_mg: 4 },
      },
      50
    );
    expect(scaled).toEqual({
      kcal: 50,
      protein: 5,
      carbs: 2.5,
      fat: 1,
      fiber: 0.5,
      micros: { iron_mg: 2 },
    });
  });
});

describe("v2 data shapes", () => {
  test("day file accepts photo items, metrics, a skip and weigh-in time", () => {
    const day = makeDay({
      skipped: true,
      metrics: { steps: 6200, source: "manual" },
      body: { weightKg: 112.4, time: "11:40" },
    });
    const item = must(must(day.meals[0]).items[0]);
    item.photo = "data/photos/2026/12/2026-12-19-lunch-1.webp";
    item.seen = "1 katori paneer tikka masala with visible oil";
    expect(dayFileSchema.safeParse(day).success).toBe(true);
  });

  test("metrics need a known source", () => {
    const day = makeDay({
      metrics: {
        steps: 6200,
        source: "guess",
      } as unknown as DayFile["metrics"],
    });
    expect(dayFileSchema.safeParse(day).success).toBe(false);
  });

  test("profile accepts allergies, diet preferences and medications", () => {
    const parsed = profileSchema.safeParse({
      timezone: "Asia/Kolkata",
      allergies: ["peanut"],
      dietPreferences: ["no eggs"],
      medications: ["thyroid tablet, daily on waking"],
    });
    expect(parsed.success).toBe(true);
  });

  test("food entry accepts assumptions", () => {
    expect(
      foodEntrySchema.safeParse({ ...paneer, assumptions: ["2 tsp oil"] })
        .success
    ).toBe(true);
  });

  test("diet chart accepts gohan revisions and still takes old charts", () => {
    const old: DietChart = {
      effectiveFrom: "2026-06-24",
      slots: [{ slot: "lunch", options: [{ id: "1", description: "dal" }] }],
    };
    expect(dietChartSchema.safeParse(old).success).toBe(true);
    expect(
      dietChartSchema.safeParse({
        ...old,
        effectiveFrom: "2026-12-19",
        source: "gohan",
        basedOn: "2026-06-24",
        unresolvedOptions: ["lunch/1"],
      }).success
    ).toBe(true);
    expect(
      dietChartSchema.safeParse({ ...old, source: "internet" }).success
    ).toBe(false);
  });

  test("targets file requires a reason and floor", () => {
    const target = {
      effectiveFrom: "2026-12-19",
      source: "gohan",
      kcal: 1800,
      proteinG: 110,
      floorKcal: 1500,
      pacePctPerWeek: [0.75, 1],
      stepsTarget: 6000,
      reason: "gentle start",
    };
    expect(targetsSchema.safeParse(target).success).toBe(true);
    const { reason: _reason, ...noReason } = target;
    expect(targetsSchema.safeParse(noReason).success).toBe(false);
  });

  test("labs file takes numeric and text results", () => {
    expect(
      labsFileSchema.safeParse({
        date: "2026-12-20",
        lab: "Metropolis",
        results: [
          {
            test: "HbA1c",
            value: 6.1,
            unit: "%",
            refRange: "4.0-5.6",
            flag: "high",
          },
          { test: "Urine ketones", value: "Negative", unit: "" },
        ],
      }).success
    ).toBe(true);
    expect(
      labsFileSchema.safeParse({ date: "2026-12-20", results: [] }).success
    ).toBe(false);
  });
});

function makeTarget(overrides: Partial<Targets> = {}): Targets {
  return {
    effectiveFrom: "2026-12-19",
    source: "gohan",
    kcal: 1800,
    proteinG: 110,
    floorKcal: 1500,
    reason: "starting target",
    ...overrides,
  };
}

describe("targetsForDate", () => {
  const gohan = makeTarget();
  const dietitian = makeTarget({
    effectiveFrom: "2027-01-05",
    source: "dietitian",
    kcal: 1700,
  });

  test("picks the latest target effective on or before the date", () => {
    expect(targetsForDate([dietitian, gohan], "2026-12-25")).toBe(gohan);
    expect(targetsForDate([dietitian, gohan], "2027-01-05")).toBe(dietitian);
  });

  test("returns null before any target", () => {
    expect(targetsForDate([gohan], "2026-12-18")).toBeNull();
  });

  test("dietitian wins over gohan on the same start date", () => {
    const sameDay = makeTarget({ source: "dietitian", kcal: 1650 });
    expect(targetsForDate([sameDay, gohan], "2026-12-20")).toBe(sameDay);
    expect(targetsForDate([gohan, sameDay], "2026-12-20")).toBe(sameDay);
  });
});

describe("currentWakeDay", () => {
  test("01:30 IST still belongs to the previous wake-day", () => {
    // 2026-12-19 01:30 IST is 2026-12-18 20:00 UTC
    const now = new Date("2026-12-18T20:00:00Z");
    expect(currentWakeDay("Asia/Kolkata", 4, now)).toBe("2026-12-18");
  });

  test("IST midnight and 03:59 stay on the previous wake-day, 04:00 starts a new one", () => {
    expect(
      currentWakeDay("Asia/Kolkata", 4, new Date("2026-12-18T18:30:00Z"))
    ).toBe("2026-12-18");
    expect(
      currentWakeDay("Asia/Kolkata", 4, new Date("2026-12-18T22:29:00Z"))
    ).toBe("2026-12-18");
    expect(
      currentWakeDay("Asia/Kolkata", 4, new Date("2026-12-18T22:30:00Z"))
    ).toBe("2026-12-19");
  });

  test("11:30 IST is the same date", () => {
    const now = new Date("2026-12-19T06:00:00Z");
    expect(currentWakeDay("Asia/Kolkata", 4, now)).toBe("2026-12-19");
  });
});

describe("buildToday", () => {
  const chart: DietChart = {
    effectiveFrom: "2026-12-19",
    slots: [
      { slot: "breakfast", options: [{ id: "1", description: "smoothie" }] },
      { slot: "walk", options: [{ id: "1", description: "20-30 min walk" }] },
      { slot: "lunch", options: [{ id: "1", description: "dal roti" }] },
      { slot: "dinner", options: [{ id: "1", description: "roti sabzi" }] },
    ],
  };

  function itemOf(kcal: number, confidence: "high" | "medium" | "low") {
    return {
      input: "x",
      food: "x",
      qty: { amount: 1, unit: "plate", grams: 100, basis: "estimate" as const },
      nutrients: { kcal, protein: 10, carbs: 0, fat: 0, fiber: 0 },
      source: "llm-estimate",
      confidence,
    };
  }

  const today: DayFile = {
    date: "2026-12-19",
    meals: [
      {
        slot: "breakfast",
        time: "11:45",
        adherence: "on-plan",
        items: [itemOf(400, "high")],
      },
      {
        slot: "lunch",
        adherence: "variation",
        items: [itemOf(500, "medium"), itemOf(140, "low")],
      },
    ],
    activity: [{ type: "walk", durationMin: 25 }],
    metrics: { steps: 4100, source: "manual" },
  };

  test("totals, per-meal ranges and what is left", () => {
    const report = buildToday({
      date: "2026-12-19",
      days: [today],
      charts: [chart],
      targets: [makeTarget()],
      labs: [],
    });
    expect(report.totals.kcal).toBe(1040);
    expect(report.totals.protein).toBe(30);
    expect(report.meals).toEqual([
      {
        slot: "breakfast",
        time: "11:45",
        kcal: 400,
        kcalRange: { min: 360, max: 440 },
        protein: 10,
      },
      {
        slot: "lunch",
        time: null,
        kcal: 640,
        // 500 ±20% plus 140 ±35%: 491 to 789
        kcalRange: { min: 490, max: 790 },
        protein: 20,
      },
    ]);
    expect(report.left).toEqual({ kcal: 760, proteinG: 80 });
    expect(report.target?.kcal).toBe(1800);
    expect(report.steps).toBe(4100);
    expect(report.full).toBe(false);
    expect(report.skipped).toBe(false);
    expect(report.weekday).toBe("Saturday");
  });

  test("slots count as logged by meal or by activity", () => {
    const report = buildToday({
      date: "2026-12-19",
      days: [today],
      charts: [chart],
      targets: [],
      labs: [],
    });
    expect(report.slots).toEqual({
      logged: ["breakfast", "walk", "lunch"],
      missing: ["dinner"],
    });
    expect(report.left).toBeNull();
  });

  test("an unlogged day reports zeroes and every slot missing", () => {
    const report = buildToday({
      date: "2026-12-20",
      days: [today],
      charts: [chart],
      targets: [makeTarget()],
      labs: [],
    });
    expect(report.totals.kcal).toBe(0);
    expect(report.meals).toEqual([]);
    expect(report.left).toEqual({ kcal: 1800, proteinG: 110 });
    expect(report.slots?.missing).toEqual([
      "breakfast",
      "walk",
      "lunch",
      "dinner",
    ]);
  });

  test("no chart means no slot report", () => {
    const report = buildToday({
      date: "2026-12-19",
      days: [today],
      charts: [],
      targets: [],
      labs: [],
    });
    expect(report.slots).toBeNull();
  });

  test("weight shows the latest weigh-in, its trend and the 7-day change", () => {
    const days = Array.from({ length: 10 }, (_, i) =>
      simpleDay(shiftDate("2026-12-10", i), 1800, {
        body: { weightKg: 113 - i * 0.1 },
      })
    );
    const report = buildToday({
      date: "2026-12-19",
      days,
      charts: [],
      targets: [],
      labs: [],
    });
    expect(report.weight?.latestKg).toBe(112.1);
    expect(report.weight?.latestDate).toBe("2026-12-19");
    // EMA lags a steady 0.1 kg/day fall, so the trend sits above the scale
    expect(report.weight?.trendKg).toBe(112.7);
    expect(report.weight?.trendChange7dKg).toBe(-0.3);
  });

  test("weight is null when the last weigh-in is outside the trend window", () => {
    const report = buildToday({
      date: "2026-12-19",
      days: [simpleDay("2026-08-08", 1800, { body: { weightKg: 107.6 } })],
      charts: [],
      targets: [],
      labs: [],
    });
    expect(report.weight).toBeNull();
  });

  test("a short weight history has no 7-day change", () => {
    const report = buildToday({
      date: "2026-12-19",
      days: [simpleDay("2026-12-19", 1800, { body: { weightKg: 112.4 } })],
      charts: [],
      targets: [],
      labs: [],
    });
    expect(report.weight).toEqual({
      latestKg: 112.4,
      latestDate: "2026-12-19",
      trendKg: 112.4,
      trendChange7dKg: null,
    });
  });

  test("labs are due without a report in the last 90 days", () => {
    const labs = (date: string) => [
      { date, results: [{ test: "TSH", value: 2.1, unit: "mIU/L" }] },
    ];
    const run = (labDate: string | null) =>
      buildToday({
        date: "2026-12-21",
        days: [],
        charts: [],
        targets: [],
        labs: labDate ? labs(labDate) : [],
      }).labs;
    expect(run(null)).toEqual({ latestDate: null, due: true });
    expect(run("2026-10-01")).toEqual({ latestDate: "2026-10-01", due: false });
    expect(run("2026-09-01")).toEqual({ latestDate: "2026-09-01", due: true });
  });

  test("a skipped day reports it", () => {
    const report = buildToday({
      date: "2026-12-19",
      days: [{ ...today, skipped: true }],
      charts: [],
      targets: [],
      labs: [],
    });
    expect(report.skipped).toBe(true);
  });
});
