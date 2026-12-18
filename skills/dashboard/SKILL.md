---
name: dashboard
description: Render a visual HTML dashboard of calorie, weight, and adherence trends. Use for "dashboard", "visualize my calories", "show my trends", or "how does my month look". For numbers in chat instead of a visual, use summarize.
---

Read-only: no writes to `data/`, no commit. Renders `.gohan/skills/dashboard/template.html` with real data. (Phase C replaces this skill with `review`.)

## Steps

1. `bun .gohan/apps/scripts/src/dashboard.ts --from <date> --to <date>` (defaults to the last 30 days). Resolve a named period ("this week", "since June", "since the new chart") to explicit dates first.
2. Write insight prose: 2-5 short sentences derived ONLY from the blob's `derived` block, each an observation ("your data shows..."), never an instruction. Cover whichever apply:
   - Calibration: if `calibrationBiasKcalPerDay` exceeds ~300 in magnitude, say the food estimates likely carry systematic bias (positive bias = logged intake reads lower than the weight trend supports) and that weighing frequent foods via `resolve-food` corrects the cache entries behind it.
   - Energy balance: `tdee` vs recent intake, the implied surplus or deficit per day, converted to kg/week at 7700 kcal/kg.
   - Weekend drift (`weekend.deltaKcal`), cheat clustering (`cheats.bySlot`/`byWeekday`), logging consistency (`consistency` vs the 3-days-per-week research threshold), and the protein-gap fact (`proteinGap.topFoods`: "most days you hit protein included X"; the foods appear on at least half the hit days, so never claim "all").
   - Skip any insight whose inputs are null. Never moralize.
3. Read the template, replace `__GOHAN_DATA__` with the script's JSON output and `__GOHAN_INSIGHTS__` with a JSON array of the insight strings.
4. Show it: with the `html_render` tool available, render the HTML in the thread. Otherwise write it to a scratch file outside `data/` and give the owner its path.

Done when the owner sees the dashboard (or has its path) and the window it covers.
