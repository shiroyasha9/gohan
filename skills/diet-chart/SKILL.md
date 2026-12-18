---
name: diet-chart
description: Import a dietitian's diet chart into versioned data, or write a gohan-authored revision of the active chart. Use when the owner shares a diet chart (photo or text), says the plan changed, or agrees to a change gohan proposed to the chart.
---

Charts are versioned files `data/diet-chart/<effectiveFrom>.json`; the active chart is the latest `effectiveFrom` on or before a date. Never edit an old version: past days are judged against the chart active then. The dietitian's chart always wins over gohan's. Shapes: `dietChartSchema` and `targetsSchema` in `.gohan/packages/core/src/schemas.ts`.

## Import a dietitian chart

1. Transcribe every slot and every option verbatim from the photo or text; ask only about parts you cannot read. Never paraphrase.
2. Ask for the effective-from date. Write `data/diet-chart/<effectiveFrom>.json` with `"source": "dietitian"`.
3. Resolve each option's foods via the `resolve-food` skill to fill `foodIds`. Options that need the owner's recipe details go in `unresolvedOptions` as `"<slot>/<option id>"`, so they don't get lost.
4. If the dietitian gives calorie or protein numbers, also write `data/targets/<effectiveFrom>.json` with `"source": "dietitian"` and their numbers; keep gohan's `floorKcal` unless they give one, and put their words in `reason`. A dietitian target replaces gohan's from that date.
5. `bun .gohan/apps/scripts/src/validate.ts`, then `bun .gohan/apps/scripts/src/summary.ts` to show the kcal/protein envelope, naming unresolved options.
6. Commit with prefix `chart` (and `target` when a targets file was written).

## Write a gohan revision

Only for a change the owner asked for or agreed to (for example from the weekly review).

1. Start from the active chart, the parent. Copy it whole to a new file `data/diet-chart/<new effectiveFrom>.json` with `"source": "gohan"` and `"basedOn": "<parent effectiveFrom>"`.
2. Apply only the agreed changes. Every slot, option, and note not named in the change stays verbatim. Keep the dietitian's intent: trims, swaps within the same food group, and reorders; never add foods from the profile's `allergies` or against `dietPreferences`.
3. Update `foodIds` for changed options (resolve new foods first) and `unresolvedOptions` for any option left without them.
4. `bun .gohan/apps/scripts/src/validate.ts`, then `bun .gohan/apps/scripts/src/summary.ts` for the new envelope.
5. Commit with prefix `chart`, naming each change in the message (`chart: gohan revision of 2026-06-24 - smoothie trimmed, gym slot to walk`).

Done when the chart validates, the envelope is shown, and unresolved options are listed explicitly.
