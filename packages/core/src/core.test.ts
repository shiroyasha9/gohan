import { describe, expect, test } from "bun:test";
import {
  adherenceStats,
  buildDashboardData,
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
  type FoodEntry,
  foodEntrySchema,
  labsFileSchema,
  type Measure,
  type Profile,
  profileSchema,
  recomputeDay,
  resolveGrams,
  scaleTo,
  shiftDate,
  summarize,
  type Targets,
  targetsForDate,
  targetsSchema,
  wakeDay,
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
          { ...must(makeDay().meals[0]), adherence: "cheat" },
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
    expect(stats.counts).toEqual({ "on-plan": 1, variation: 1, cheat: 1 });
    expect(stats.onPlanPct).toBe(33);
    expect(stats.cheatPct).toBe(33);
  });
});

describe("summarize", () => {
  test("averages, weight change, workouts, treatment annotations", () => {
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
    expect(summary.averages.kcal).toBe(559);
    expect(summary.weight).toEqual({ first: 82.4, last: 82.1, changeKg: -0.3 });
    expect(summary.workouts).toEqual({
      sessions: 1,
      totalMin: 60,
      totalEstimatedBurnKcal: 300,
    });
    expect(summary.treatmentSessions).toEqual(["2026-07-05"]);
  });

  test("empty input yields zeroes", () => {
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

describe("buildDashboardData", () => {
  test("empty window pads every date and nulls derived metrics", () => {
    const data = buildDashboardData([], [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-03",
    });
    expect(data.from).toBe("2026-07-01");
    expect(data.days.map((d) => d.date)).toEqual([
      "2026-07-01",
      "2026-07-02",
      "2026-07-03",
    ]);
    expect(data.days.every((d) => !d.logged)).toBe(true);
    expect(data.envelopes).toEqual([]);
    expect(data.derived.tdee).toBeNull();
    expect(data.derived.weightTrend).toEqual([]);
    expect(data.derived.changeRateKgPerWeek).toBeNull();
    expect(data.derived.weekend).toBeNull();
    expect(data.derived.proteinGap).toBeNull();
    expect(data.derived.consistency.daysLogged).toBe(0);
    expect(data.derived.consistency.totalDays).toBe(3);
  });

  test("maps logged days into the series", () => {
    const day = makeDay({
      body: { weightKg: 82.4, treatment: "session 4" },
      activity: [{ type: "gym", durationMin: 45 }],
    });
    const data = buildDashboardData([day], [], [], baseProfile, {
      from: "2026-07-03",
      to: "2026-07-04",
    });
    const unlogged = must(data.days[0]);
    expect(unlogged.logged).toBe(false);
    expect(unlogged.totals).toBeNull();
    const logged = must(data.days[1]);
    expect(logged.logged).toBe(true);
    expect(logged.totals?.kcal).toBe(559);
    expect(logged.meals).toBe(1);
    expect(logged.weightKg).toBe(82.4);
    expect(logged.treatment).toBe("session 4");
    expect(logged.workoutMin).toBe(45);
    expect(logged.kcalByConfidence).toEqual({ high: 559, medium: 0, low: 0 });
  });

  test("segments envelopes by active chart version", () => {
    const chartV1: DietChart = {
      effectiveFrom: "2026-06-01",
      slots: [
        {
          slot: "lunch",
          options: [
            { id: "1", description: "paneer", foodIds: [paneer.id] },
            { id: "2", description: "rotis", foodIds: [roti.id] },
          ],
        },
      ],
    };
    const chartV2: DietChart = {
      effectiveFrom: "2026-07-03",
      slots: [
        {
          slot: "lunch",
          options: [{ id: "1", description: "paneer", foodIds: [paneer.id] }],
        },
      ],
    };
    const data = buildDashboardData(
      [],
      [chartV1, chartV2],
      [paneer, roti],
      baseProfile,
      { from: "2026-07-01", to: "2026-07-04" }
    );
    expect(data.envelopes).toEqual([
      {
        from: "2026-07-01",
        to: "2026-07-02",
        effectiveFrom: "2026-06-01",
        kcal: { min: 120, max: 320 },
        protein: { min: 3, max: 14 },
        unresolvedOptions: [],
      },
      {
        from: "2026-07-03",
        to: "2026-07-04",
        effectiveFrom: "2026-07-03",
        kcal: { min: 320, max: 320 },
        protein: { min: 14, max: 14 },
        unresolvedOptions: [],
      },
    ]);
  });

  test("no chart active means no envelope segment", () => {
    const data = buildDashboardData([], [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-02",
    });
    expect(data.envelopes).toEqual([]);
  });

  test("smooths weight with 0.1 EMA over raw weigh-ins", () => {
    const days = [
      simpleDay("2026-07-01", 1800, { body: { weightKg: 80 } }),
      simpleDay("2026-07-02", 1800, { body: { weightKg: 81 } }),
      simpleDay("2026-07-03", 1800, { body: { weightKg: 80 } }),
    ];
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-03",
    });
    expect(data.derived.weightTrend).toEqual([
      { date: "2026-07-01", kg: 80 },
      { date: "2026-07-02", kg: 80.1 },
      { date: "2026-07-03", kg: 80.09 },
    ]);
    expect(data.profile.latestWeightKg).toBe(80);
  });

  test("interpolates missing days before smoothing", () => {
    const days = [
      simpleDay("2026-07-01", 1800, { body: { weightKg: 80 } }),
      simpleDay("2026-07-03", 1800, { body: { weightKg: 82 } }),
    ];
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-03",
    });
    expect(data.derived.weightTrend).toEqual([
      { date: "2026-07-01", kg: 80 },
      { date: "2026-07-02", kg: 80.1 },
      { date: "2026-07-03", kg: 80.29 },
    ]);
  });

  test("change rate is the trend delta normalized per week", () => {
    const days = [
      simpleDay("2026-07-01", 1800, { body: { weightKg: 80 } }),
      simpleDay("2026-07-02", 1800, { body: { weightKg: 81 } }),
      simpleDay("2026-07-03", 1800, { body: { weightKg: 80 } }),
    ];
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-03",
    });
    expect(data.derived.changeRateKgPerWeek).toBeCloseTo(0.31, 2);
  });

  test("single weigh-in yields a one-point trend and no change rate", () => {
    const days = [simpleDay("2026-07-01", 1800, { body: { weightKg: 80 } })];
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-02",
    });
    expect(data.derived.weightTrend).toEqual([{ date: "2026-07-01", kg: 80 }]);
    expect(data.derived.changeRateKgPerWeek).toBeNull();
  });

  test("tdee back-calculates from intake and flat trend after 14 paired days", () => {
    const days = Array.from({ length: 15 }, (_, i) =>
      simpleDay(shiftDate("2026-07-01", i), 1800, { body: { weightKg: 80 } })
    );
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-15",
    });
    expect(data.derived.tdee).toBe(1800);
  });

  test("tdee accounts for trend weight change", () => {
    const days = Array.from({ length: 15 }, (_, i) =>
      simpleDay(shiftDate("2026-07-01", i), 1800, {
        body: { weightKg: 80 - i * 0.1 },
      })
    );
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-15",
    });
    expect(data.derived.tdee).toBeGreaterThan(1800);
  });

  test("tdee stays null below 14 paired days", () => {
    const days = Array.from({ length: 13 }, (_, i) =>
      simpleDay(shiftDate("2026-07-01", i), 1800, { body: { weightKg: 80 } })
    );
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-15",
    });
    expect(data.derived.tdee).toBeNull();
  });

  test("splits weekend vs weekday averages", () => {
    const days = [
      simpleDay("2026-07-03", 1500),
      simpleDay("2026-07-04", 2000),
      simpleDay("2026-07-05", 2200),
      simpleDay("2026-07-06", 1500),
    ];
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-03",
      to: "2026-07-06",
    });
    expect(data.derived.weekend).toEqual({
      weekendAvgKcal: 2100,
      weekdayAvgKcal: 1500,
      deltaKcal: 600,
    });
  });

  test("weekend split needs both kinds of days", () => {
    const data = buildDashboardData(
      [simpleDay("2026-07-04", 2000)],
      [],
      [],
      baseProfile,
      { from: "2026-07-04", to: "2026-07-05" }
    );
    expect(data.derived.weekend).toBeNull();
  });

  test("clusters cheats by slot and weekday", () => {
    const cheatMeal = (slot: string) => ({
      ...must(makeDay().meals[0]),
      slot,
      adherence: "cheat" as const,
    });
    const days = [
      simpleDay("2026-07-04", 2000, {
        meals: [cheatMeal("dinner"), must(simpleDay("x", 500).meals[0])],
      }),
      simpleDay("2026-07-05", 2200, { meals: [cheatMeal("dinner")] }),
    ];
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-04",
      to: "2026-07-05",
    });
    expect(data.derived.cheats).toEqual({
      total: 2,
      bySlot: { dinner: 2 },
      byWeekday: { Saturday: 1, Sunday: 1 },
    });
  });

  test("consistency counts logging and streaks", () => {
    const days = [
      simpleDay("2026-07-01", 1800),
      simpleDay("2026-07-02", 1800),
      simpleDay("2026-07-04", 1800),
      simpleDay("2026-07-05", 1800),
    ];
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-05",
    });
    expect(data.derived.consistency).toEqual({
      daysLogged: 4,
      totalDays: 5,
      pctLogged: 80,
      avgMealsPerLoggedDay: 1,
      currentStreak: 2,
      longestStreak: 2,
    });
  });

  test("current streak is zero when the last day is unlogged", () => {
    const data = buildDashboardData(
      [simpleDay("2026-07-01", 1800)],
      [],
      [],
      baseProfile,
      { from: "2026-07-01", to: "2026-07-02" }
    );
    expect(data.derived.consistency.currentStreak).toBe(0);
    expect(data.derived.consistency.longestStreak).toBe(1);
  });

  test("avgKcal7d covers only the last seven dates", () => {
    const days = [
      simpleDay("2026-07-01", 1000),
      simpleDay("2026-07-09", 2000),
      simpleDay("2026-07-10", 1600),
    ];
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-10",
    });
    expect(data.derived.avgKcal7d).toBe(1800);
  });

  test("protein per kg uses the latest weigh-in", () => {
    const days = [
      simpleDay("2026-07-01", 1800, { body: { weightKg: 80 } }),
      simpleDay("2026-07-02", 1800),
    ];
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-02",
    });
    expect(data.derived.proteinPerKgAvg).toBe(0.38);
  });

  test("protein per kg is null without any weight reference", () => {
    const data = buildDashboardData(
      [simpleDay("2026-07-01", 1800)],
      [],
      [],
      baseProfile,
      { from: "2026-07-01", to: "2026-07-01" }
    );
    expect(data.derived.proteinPerKgAvg).toBeNull();
  });

  test("mifflin tdee derives from a complete profile", () => {
    const profile: Profile = {
      ...baseProfile,
      heightCm: 175,
      birthYear: 1996,
      gender: "male",
    };
    const days = [simpleDay("2026-07-01", 1800, { body: { weightKg: 80 } })];
    const data = buildDashboardData(days, [], [], profile, {
      from: "2026-07-01",
      to: "2026-07-01",
    });
    expect(data.derived.mifflinTdee).toBe(2448);
  });

  test("mifflin tdee is null when profile fields are missing", () => {
    const days = [simpleDay("2026-07-01", 1800, { body: { weightKg: 80 } })];
    const data = buildDashboardData(days, [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-01",
    });
    expect(data.derived.mifflinTdee).toBeNull();
  });

  test("protein gap mines foods common to target-hit days", () => {
    const chart: DietChart = {
      effectiveFrom: "2026-06-01",
      slots: [
        {
          slot: "lunch",
          options: [{ id: "1", description: "paneer", foodIds: [paneer.id] }],
        },
      ],
    };
    const missDay: DayFile = {
      date: "2026-07-05",
      meals: [
        {
          slot: "lunch",
          adherence: "on-plan",
          items: [
            {
              input: "plain rice",
              food: "rice",
              qty: { amount: 1, unit: "katori", grams: 150, basis: "measures" },
              nutrients: { kcal: 200, protein: 4, carbs: 44, fat: 1, fiber: 1 },
              source: "llm-estimate",
              confidence: "medium",
            },
          ],
        },
      ],
    };
    const data = buildDashboardData(
      [makeDay(), missDay],
      [chart],
      [paneer],
      baseProfile,
      { from: "2026-07-04", to: "2026-07-05" }
    );
    expect(data.derived.proteinGap).toEqual({
      targetSource: "envelope-min",
      targetG: 14,
      hitDays: 1,
      missDays: 1,
      topFoods: ["paneer tikka masala", "roti"],
    });
  });

  test("protein gap is null without an envelope", () => {
    const data = buildDashboardData(
      [simpleDay("2026-07-01", 1800)],
      [],
      [],
      baseProfile,
      { from: "2026-07-01", to: "2026-07-01" }
    );
    expect(data.derived.proteinGap).toBeNull();
  });

  test("carries per-day adherence counts", () => {
    const day = simpleDay("2026-07-04", 2000, {
      meals: [
        must(simpleDay("x", 500).meals[0]),
        { ...must(simpleDay("x", 500).meals[0]), adherence: "cheat" },
        { ...must(simpleDay("x", 500).meals[0]), adherence: "variation" },
      ],
    });
    const data = buildDashboardData([day], [], [], baseProfile, {
      from: "2026-07-04",
      to: "2026-07-04",
    });
    expect(must(data.days[0]).adherence).toEqual({
      "on-plan": 1,
      variation: 1,
      cheat: 1,
    });
  });

  test("calibration bias is mifflin minus back-calculated tdee", () => {
    const profile: Profile = {
      ...baseProfile,
      heightCm: 175,
      birthYear: 1996,
      gender: "male",
    };
    const days = Array.from({ length: 15 }, (_, i) =>
      simpleDay(shiftDate("2026-07-01", i), 1800, { body: { weightKg: 80 } })
    );
    const data = buildDashboardData(days, [], [], profile, {
      from: "2026-07-01",
      to: "2026-07-15",
    });
    expect(data.derived.tdee).toBe(1800);
    expect(data.derived.mifflinTdee).toBe(2448);
    expect(data.derived.calibrationBiasKcalPerDay).toBe(648);
  });

  test("calibration bias is null when either estimate is missing", () => {
    const data = buildDashboardData(
      [simpleDay("2026-07-01", 1800, { body: { weightKg: 80 } })],
      [],
      [],
      baseProfile,
      { from: "2026-07-01", to: "2026-07-01" }
    );
    expect(data.derived.calibrationBiasKcalPerDay).toBeNull();
  });

  test("splits kcal by item confidence", () => {
    const day = simpleDay("2026-07-01", 500);
    const data = buildDashboardData([day], [], [], baseProfile, {
      from: "2026-07-01",
      to: "2026-07-01",
    });
    expect(must(data.days[0]).kcalByConfidence).toEqual({
      high: 0,
      medium: 500,
      low: 0,
    });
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
  test("day file accepts photo items, metrics, completion and weigh-in time", () => {
    const day = makeDay({
      complete: true,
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
    expect(report.complete).toBe(false);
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

  test("a finished day reports complete", () => {
    const report = buildToday({
      date: "2026-12-19",
      days: [{ ...today, complete: true }],
      charts: [],
      targets: [],
      labs: [],
    });
    expect(report.complete).toBe(true);
  });
});
