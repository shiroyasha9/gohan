import {
  buildDashboardData,
  currentWakeDay,
  loadDaysInRange,
  loadDietCharts,
  loadFoods,
  loadProfile,
  shiftDate,
} from "@gohan/core";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) {
  const flag = process.argv[i];
  if (!flag) {
    break;
  }
  args.set(flag.replace(/^--/, ""), process.argv[i + 1] ?? "");
}

const profile = await loadProfile("data");
// At 01:30 the day still being lived is yesterday's date.
const today = currentWakeDay(profile.timezone, profile.wakeDayCutoffHour);
const to = args.get("to") ?? today;
const from = args.get("from") ?? shiftDate(to, -29);

const days = await loadDaysInRange("data", from, to);
const foods = await loadFoods("data").catch(() => ({ foods: [] }));
const charts = await loadDietCharts("data");

const data = buildDashboardData(days, charts, foods.foods, profile, {
  from,
  to,
});

console.log(JSON.stringify({ ...data, generatedAt: today }, null, 2));
