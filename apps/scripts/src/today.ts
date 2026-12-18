import {
  buildToday,
  currentWakeDay,
  loadDaysInRange,
  loadDietCharts,
  loadLabs,
  loadProfile,
  loadTargets,
  shiftDate,
  TREND_WINDOW_DAYS,
} from "@gohan/core";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const arg = process.argv[2];
if (arg !== undefined && !ISO_DATE.test(arg)) {
  console.error("Usage: today.ts [YYYY-MM-DD]");
  process.exit(1);
}

const profile = await loadProfile("data");
const date = arg ?? currentWakeDay(profile.timezone, profile.wakeDayCutoffHour);

const report = buildToday({
  date,
  days: await loadDaysInRange(
    "data",
    shiftDate(date, -TREND_WINDOW_DAYS),
    date
  ),
  charts: await loadDietCharts("data"),
  targets: await loadTargets("data"),
  labs: await loadLabs("data"),
});

console.log(JSON.stringify(report, null, 2));
