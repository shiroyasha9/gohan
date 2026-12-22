---
name: log-body
description: Record weight, walks, workouts, steps, or treatment sessions. Use for "weight:", "walk:", "gym:", "steps:", "treatment:", a weigh-in number, a walk or workout mention, a step count, or a session of any weight-affecting treatment.
---

Fast entries into the day-file's `body`, `activity`, and `metrics` sections. Day-files live at `data/days/YYYY/MM/YYYY-MM-DD.json`. Shapes: `.gohan/packages/core/src/schemas.ts`. Conventions are in `AGENTS.md`.

## Steps

1. **Date.** The wake-day (`date` from `bun .gohan/apps/scripts/src/today.ts`); a morning weigh-in belongs to that morning's date. Words that point to another day ("walked 30 min last night") set that day instead. Create the day-file with `{ "date": "...", "meals": [] }` if missing.
2. **Write the entry:**
   - Weight → `body.weightKg` and `body.time` (HH:MM, profile timezone).
   - Walk → append to `activity`: `{ "type": "walk", "durationMin": 25 }`, plus `notes` for distance or pace. Type `walk` is what marks the chart's walk slot done.
   - Workout → append to `activity`: `{ type, durationMin, estimatedBurnKcal?, notes? }`. `estimatedBurnKcal` is display-only: never subtract it from intake anywhere.
   - Steps the owner reports → `metrics.steps` with `metrics.source: "manual"`. When `metrics` came from Fitbit (`source: "fitbit"`), manual steps never overwrite Fitbit's:
     - Fitbit has `steps` → keep them and add "manual steps N" to the day's `notes` (append with "; " when notes exist). Reply "Kept Fitbit's 6,412 steps; noted your 7,000. Say "use my steps" to replace them."
     - Fitbit has no `steps` → set `metrics.steps` to N, keep `source: "fitbit"`, and add "manual steps N" to `notes`. A later Fitbit sync replaces them with the band's count.
     - The owner says to use their number ("use my steps", "my count is right") → set `metrics.steps` to N and add "steps entered by hand" to `notes`. Fitbit syncs then leave those steps alone.
   - Treatment session → `body.treatment` with a short note naming it (e.g. `"lymphatic drainage, session 4"`).
3. **Validate and commit.** `bun .gohan/apps/scripts/src/validate.ts <day-file>`, then commit with prefix `body`.
4. **Reply.** For a weigh-in, run `bun .gohan/apps/scripts/src/today.ts <date>` after the commit and reply from its `weight` block:

   ```
   Weight 112.4 kg · trend 112.1 kg (-0.4 kg this week)
   ```

   `latestKg`, then `trendKg`, then `trendChange7dKg` with its sign. When `trendChange7dKg` is null, end with "(trend starts this week)". One line; add nothing about whether the number is good or bad. For walks, steps, workouts, and treatment, a one-line confirmation.

Done when the day-file validates, the commit is pushed, and the owner has the reply.
