---
name: review
description: Weekly review - the week in numbers, measured maintenance, the target decision, a chart page in the thread, and a few concrete suggestions. Use when the Sunday scheduled task says "Run the gohan review skill", for "review" or "weekly review", and for on-demand charts such as "dashboard", "dashboard last month", "show my trends", or "how does my month look". For numbers in chat without a chart, use summarize.
---

The coach's weekly step. Every number comes from the `review` script, never from mental math. The coach rules in `AGENTS.md` apply throughout: the dietitian wins, never under the floor, red flags get "please see a doctor", no moralizing, lab values get "discuss with your doctor".

Two modes:

- **Weekly review**: the Sunday task, "review", "weekly review". May write a new target.
- **Trends**: "dashboard [range]", "show my trends", "how does my month look". Read-only: never writes a target.

## Weekly review

1. **Run** `bun .gohan/apps/scripts/src/review.ts --week`. It covers the 7 wake-days ending yesterday. Key fields:
   - `averages`, `vsTarget`, `counts` (`logged`, `full` = days with 3 or more meals including dinner, `weighIns`, `belowFloor` = full days eaten under the floor), `weight` (`trendKg`, `changeKg`).
     The food averages cover the full days only, so a half-logged day does not pull them down.
   - `maintenance`: measured maintenance in kcal, or `null` with `reason` naming what is missing.
   - `proposal`: `target` is a new gohan target ready to write except for `reason`, or `null` with `reason`. `basis` holds the numbers behind it (`from`: `logs` = measured from full days and weight, `weight` = too few full days, so judged from about a month of weigh-ins alone; `maintenanceKcal`, `deficitKcal`, `pacePctPerWeek`, `capped`: `step` = held to 150 kcal of change, `pace` = raised past the 150 kcal step so the loss stays within the top of the pace range, `floor` = held at the floor).
   - `steps`: the 7-day step average and whether the step target goes up.
   - `honesty`: `flagged` when the Mifflin-St Jeor estimate is more than 400 kcal above measured maintenance.
   - `labs`: the latest report's out-of-range values, and `due`.
   - `rapidLoss`: `flagged` when the trend weight fell faster than 1.5% of body weight a week over the 14 days ending at the window's end (`pctPerWeek`, `from`, `to`). The first 14 days of a diet are left out (early loss is mostly water), so it never fires before day 22.
2. **Write the target** only when `proposal.target` is not null. The script has already applied the 150 kcal step, the floor, the dietitian check and the 14-day water-weight rule; do not adjust its numbers.
   - Path: `data/targets/<proposal.target.effectiveFrom>.json` (the Monday after the week). If that file exists with `source: "dietitian"`, write nothing and say the dietitian's target stands. If it exists with `source: "gohan"` (a rerun this week), replace it.
   - Add `reason`: 1-3 plain sentences from `basis`, `steps` and `proposal.reason`, for example "Measured maintenance is about 2,700 kcal over the last 4 weeks. Losing 0.875% a week means a deficit of about 1,050 kcal, so the target moves 150 kcal down, the most one week allows. Steps averaged 6,590, above the 6,000 target, so the step target rises to 6,500."
   - With `basis.from: "weight"`, say that the change comes from the weight trend because few days were fully logged, and leave out the maintenance number: it assumes the target was eaten.
   - JSON style per `AGENTS.md`. `bun .gohan/apps/scripts/src/validate.ts <file>`, then commit with prefix `target` (`target: <effectiveFrom> 1,650 kcal, 6,500 steps`).
   - A steps-only proposal (calories unchanged) is written the same way.
3. **Read context for suggestions**: `data/profile.json` (`allergies`, `dietPreferences`, `medications`) and the active chart (`data/diet-chart/`, latest `effectiveFrom` on or before today).
4. **Write 2-4 suggestions**, each one concrete action for the coming week, tied to a number from the review. Every food named must pass the allergy and preference lists and fit the chart's slots. Examples: protein short by 15 g a day → "add 150 g hung curd to the afternoon snack" (no dals from the allergy list, no eggs, soy only in small amounts); steps under target → "add a 10 minute walk after dinner"; few weigh-ins → "weigh in before eating on 6 days". Never suggest logging more, planning around an outing, or eating less to make up for a meal.
5. **Render the chart page**: `bun .gohan/apps/scripts/src/render-review.ts --week --insight "<suggestion 1>" --insight "<suggestion 2>"`. It prints the HTML file's path. Never edit the HTML by hand.
6. **Show it**: with T3 Code's `html_preview` and `html_render` tools, run `html_preview` with the path and `width` 390, then `html_render` with the path, title `gohan review <from> to <to>`, and `height` = the preview's `contentHeight`, capped at 2000. Without those tools, give the owner the path.
7. **Reply** in Markdown, exactly this shape:

   ```markdown
   **Week 10-16 Jan**

   - **Food:** 1,790 kcal a day vs 1,800 · P 99 / 110g
   - **Based on:** 5 full days and 3 weigh-ins
   - **Weight:** 109.0 kg · trend 109.5 kg (-0.7 kg this week)
   - **Steps:** 6,590 a day

   **Changes**
   - **Target:** 1,800 -> 1,650 kcal from Mon 18 Jan. Maintenance measured at ~2,700 kcal; one week moves at most 150 kcal.
   - **Steps target:** 6,000 -> 6,500

   **This week**
   - add 150 g hung curd to the afternoon snack (+15 g protein)
   - weigh in before eating on 6 days
   ```

   - Based on bullet: `counts.full` and `counts.weighIns`, as plain facts: no "of 7", no praise, no score. No full days → drop the Food bullet.
   - The extra lines below (floor, honesty, labs, rapid loss) each go in their own paragraph after **Changes**, with a blank line before each.
   - Target bullet: the change and why in one sentence, or "Target stays at 1,800 kcal:" with `proposal.reason` in plain words.
   - `counts.belowFloor` above 0: one line, "N full days were under the 1,500 kcal floor; aim for at least the floor every day." (the floor is `target.floorKcal`) Then make the first suggestion a concrete way to reach it from the chart.
   - `honesty.flagged`: one line, "Your logs show less food than your weight trend implies. Anything going unlogged?", then the usual suspects in the same line: sugar in chai, snacks, cooking oil or ghee, drinks, sweets.
   - `labs.outOfRange` not empty: one line naming the values, then "Discuss these with your doctor." `labs.due` on its own adds nothing here; the Monday check-in nudges.
   - `rapidLoss.flagged`: one line, "Trend weight is falling 2.1% a week over the last 14 days, faster than 1.5%: please see a doctor." (the rate is `rapidLoss.pctPerWeek`, one decimal), and no suggestions this week.
   - Other red flags in the data or the owner's messages (fainting, chest pain) replace the suggestions with "please see a doctor".

### First weeks and thin data

When `maintenance.kcal` is null, the script falls back to the weigh-ins alone once it has 10 of them spread over at least 21 days under the same calorie target. Weight falling at about the goal pace → calories stay; put `proposal.reason` in plain words. Too little data for that as well → calories stay; say what is missing in one line from `maintenance.reason` and `counts` ("Not enough data yet to change the calories: 2 weigh-ins so far, 6 needed"). The first 14 days of a diet never count, so the first measured maintenance comes about 4 weeks after the target starts. Do not invent a maintenance number or a new calorie target.

When the diet started inside the reviewed week (`target.effectiveFrom` after `window.from`), the days before it are not missed days: say "Diet started <weekday day month>". When `weight.changeKg` is null (fewer than two weigh-ins so far), leave the change out of the weight line.

## Trends

1. Resolve the range to dates ("last month", "since the new chart", "this week"). No range given → the last 28 days ending today.
2. `bun .gohan/apps/scripts/src/render-review.ts --from <date> --to <date> --insight "<observation>" ...` with 2-4 short observations from `review.ts --from <date> --to <date>` (averages vs target, full days, weight trend change, step average). Observations, not instructions; never moralize.
3. Show the page as in step 6 above, then reply in a few lines with the same numbers. No target writes, no commit.

Done when the owner has the page (or its path) and the reply, and in a weekly review, when any new target is validated and pushed.
