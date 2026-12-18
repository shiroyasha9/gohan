import { describe, expect, test } from "bun:test";
import accountNotLinked from "./fixtures/google-health/account-not-linked.json";
import azmRollUp from "./fixtures/google-health/azm-rollup.json";
import restingHrList from "./fixtures/google-health/resting-hr-list.json";
import sleepReconcile from "./fixtures/google-health/sleep-reconcile.json";
import stepsRollUp from "./fixtures/google-health/steps-rollup.json";
import stepsUnworn from "./fixtures/google-health/steps-rollup-unworn.json";
import {
  activeZoneMinFromRollUp,
  type DayFile,
  isAccountNotLinked,
  mergeFitbitMetrics,
  PINNED_STEPS_NOTE,
  restingHrFilter,
  restingHrForDate,
  rollUpBody,
  sleepFilter,
  sleepMinFromSessions,
  stepsFromRollUp,
  wakeDayRange,
} from "./index.ts";

const meal: DayFile["meals"][number] = {
  slot: "lunch",
  adherence: "on-plan",
  items: [
    {
      input: "2 roti",
      food: "roti",
      qty: { amount: 2, unit: "roti", grams: 80, basis: "measures" },
      nutrients: { kcal: 239, protein: 6.3, carbs: 36.9, fat: 7, fiber: 3.9 },
      source: "usda:2343914",
      confidence: "high",
    },
  ],
};

describe("mergeFitbitMetrics", () => {
  test("creates a day-file when there is none", () => {
    expect(
      mergeFitbitMetrics(null, "2026-12-18", { steps: 6400, sleepMin: 412 })
    ).toEqual({
      date: "2026-12-18",
      meals: [],
      metrics: { steps: 6400, sleepMin: 412, source: "fitbit" },
    });
  });

  test("keeps meals, body and complete; replaces earlier Fitbit values field by field", () => {
    const day: DayFile = {
      date: "2026-12-18",
      meals: [meal],
      body: { weightKg: 108.2, time: "11:40" },
      complete: true,
      metrics: { steps: 3000, restingHr: 71, source: "fitbit" },
    };
    expect(
      mergeFitbitMetrics(day, "2026-12-18", { steps: 6400, activeZoneMin: 22 })
    ).toEqual({
      ...day,
      metrics: {
        steps: 6400,
        restingHr: 71,
        activeZoneMin: 22,
        source: "fitbit",
      },
    });
  });

  test("manual steps Fitbit replaces go into the notes", () => {
    const day: DayFile = {
      date: "2026-12-18",
      meals: [],
      notes: "late dinner",
      metrics: { steps: 5000, source: "manual" },
    };
    const merged = mergeFitbitMetrics(day, "2026-12-18", { steps: 6400 });
    expect(merged.metrics).toEqual({ steps: 6400, source: "fitbit" });
    expect(merged.notes).toBe("late dinner; manual steps 5000");
  });

  test("manual steps stay when Fitbit has none, noted as manual", () => {
    const day: DayFile = {
      date: "2026-12-18",
      meals: [],
      metrics: { steps: 5000, source: "manual" },
    };
    const merged = mergeFitbitMetrics(day, "2026-12-18", { sleepMin: 380 });
    expect(merged.metrics).toEqual({
      steps: 5000,
      sleepMin: 380,
      source: "fitbit",
    });
    expect(merged.notes).toBe("manual steps 5000");
    // A second sync does not repeat the note.
    expect(
      mergeFitbitMetrics(merged, "2026-12-18", { sleepMin: 380 }).notes
    ).toBe("manual steps 5000");
  });

  test("pinned steps survive a sync", () => {
    const day: DayFile = {
      date: "2026-12-18",
      meals: [],
      notes: PINNED_STEPS_NOTE,
      metrics: { steps: 9000, restingHr: 70, source: "fitbit" },
    };
    expect(
      mergeFitbitMetrics(day, "2026-12-18", { steps: 6400, restingHr: 68 })
        .metrics
    ).toEqual({ steps: 9000, restingHr: 68, source: "fitbit" });
  });
});

describe("wakeDayRange", () => {
  test("runs from the cutoff hour to the next day's cutoff hour, local time", () => {
    expect(wakeDayRange("2026-12-18", "Asia/Kolkata", 4)).toEqual({
      civilStart: "2026-12-18T04:00:00",
      civilEnd: "2026-12-19T04:00:00",
      startTime: "2026-12-17T22:30:00.000Z",
      endTime: "2026-12-18T22:30:00.000Z",
    });
  });

  test("follows a daylight-saving change (a 25-hour wake-day)", () => {
    const range = wakeDayRange("2026-10-31", "America/New_York", 4);
    expect(range.startTime).toBe("2026-10-31T08:00:00.000Z");
    expect(range.endTime).toBe("2026-11-01T09:00:00.000Z");
    expect(rollUpBody(range.startTime, range.endTime).windowSize).toBe(
      "90000s"
    );
  });
});

describe("Google Health requests", () => {
  const range = wakeDayRange("2026-12-18", "Asia/Kolkata", 4);

  test("rollUp asks for one bucket over the range", () => {
    expect(rollUpBody(range.startTime, range.endTime)).toEqual({
      range: {
        startTime: "2026-12-17T22:30:00.000Z",
        endTime: "2026-12-18T22:30:00.000Z",
      },
      windowSize: "86400s",
    });
  });

  test("filters use civil end time for sleep and the date for resting heart rate", () => {
    expect(sleepFilter(range)).toBe(
      'sleep.interval.civil_end_time >= "2026-12-18T04:00:00" AND sleep.interval.civil_end_time < "2026-12-19T04:00:00"'
    );
    expect(restingHrFilter("2026-12-18", "2026-12-19")).toBe(
      'daily_resting_heart_rate.date >= "2026-12-18" AND daily_resting_heart_rate.date < "2026-12-19"'
    );
  });
});

describe("Google Health responses", () => {
  test("steps: countSum, or nothing for an unworn day", () => {
    expect(stepsFromRollUp(stepsRollUp)).toBe(6412);
    expect(stepsFromRollUp(stepsUnworn)).toBeUndefined();
    expect(stepsFromRollUp({})).toBeUndefined();
    expect(
      stepsFromRollUp({ rollupDataPoints: [{ steps: { countSum: "0" } }] })
    ).toBe(0);
  });

  test("active zone minutes add the three zones", () => {
    expect(activeZoneMinFromRollUp(azmRollUp)).toBe(25);
    expect(activeZoneMinFromRollUp(stepsUnworn)).toBeUndefined();
  });

  test("sleep adds minutes asleep over the night and naps", () => {
    expect(sleepMinFromSessions(sleepReconcile)).toBe(438);
    expect(sleepMinFromSessions({ dataPoints: [] })).toBeUndefined();
  });

  test("resting heart rate for the date", () => {
    expect(restingHrForDate(restingHrList, "2026-12-18")).toBe(68);
    expect(restingHrForDate(restingHrList, "2026-12-17")).toBeUndefined();
  });

  test("ACCOUNT_NOT_LINKED is recognised", () => {
    expect(isAccountNotLinked(accountNotLinked)).toBe(true);
    expect(isAccountNotLinked({ error: { code: 401 } })).toBe(false);
  });
});
