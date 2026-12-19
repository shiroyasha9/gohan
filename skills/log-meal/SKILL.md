---
name: log-meal
description: Log food into the day-file, write first and fix after. Use when the owner describes something they ate ("log:", "I had", "just ate"), sends a meal photo, says "had option 2 of lunch"-style shorthand, or corrects a logged meal ("oil 1 tbsp", "roti had ghee").
---

Write the meal immediately, then reply with a receipt. No confirm step, for text or photos: the owner fixes what is wrong with a short reply. Every value keeps a resolution trail grounded in the personal food cache. Shapes: `.gohan/packages/core/src/schemas.ts`. Conventions (wake-day, confidence, source discipline, commit protocol, reply style) are in `AGENTS.md`.

## Steps

1. **Date, slot, file.** Date is the wake-day: `date` from `bun .gohan/apps/scripts/src/today.ts`, unless the owner names a day or the thread is a night check-in for an earlier date. Slot from the owner's words, else the active chart's slot that fits (`data/diet-chart/`, latest `effectiveFrom` on or before the date; use its slot names such as `mid-meal` or `protein-snack`), else time of day. Day-file `data/days/YYYY/MM/YYYY-MM-DD.json`; create it with `{ "date": "...", "meals": [] }` if missing.
2. **Photos first.** Save each attached photo: `bun .gohan/apps/scripts/src/photo.ts <attachment path> <date> <slot>` prints the repo-relative path. Look at the photo and name each item with a concrete portion (counts, katori fractions, visible oil or butter). Every item from a photo carries `photo` (that path) and `seen` (what you saw, e.g. `"2 roti, ~1 katori dal makhani with visible butter"`).
3. **Items and cache.** Split the input into food items. Look each up in `data/foods.json` by name and aliases. Context defaults to home. Ask "home or outside?" only when the answer changes the numbers a lot (restaurant curries, fried snacks, sweets); otherwise assume home and name it under "Assumed". Every cache miss runs the `resolve-food` skill first.
4. **Added fat is its own item.** Ghee on roti, butter on pav, extra tadka, oil poured at the table: log it as a separate item such as `ghee (added)` with its own grams, so it stays visible.
5. **Grams.** Weighed → `basis: "weighed"`. Unit in `data/measures.json` → multiply out, `basis: "measures"`. Otherwise estimate, `basis: "estimate"`, and name the portion under "Assumed".
6. **Nutrients.** Per-100g from the cache entry × grams: kcal integer, macros to 1 decimal, `micros` when the cache has them.
7. **Adherence.** Matches an option of the active chart → `on-plan`; within its spirit → `variation`; off-plan indulgence → `cheat`. No chart → `on-plan` unless the owner calls it a cheat.
8. **Write the trail.** Each item: `input` (owner's words verbatim, or "photo" plus any caption), `food`, `foodId`, `qty { amount, unit, grams, basis }`, `nutrients`, `source` (from the cache entry), `confidence`, and `photo`/`seen` for photo items. Meal gets `time` (HH:MM, profile timezone) when known.
9. **Validate and commit.** `bun .gohan/apps/scripts/src/validate.ts <day-file>` must pass. Commit with prefix `log`.
10. **Receipt.** Run `bun .gohan/apps/scripts/src/today.ts <date>` after the write and build the reply from its JSON, never from mental math:

    ```markdown
    **Logged lunch:** ~640 kcal (520-800) · P 21g

    - **Assumed:** dal makhani 1 katori, 2 tsp ghee, roti dry
    - **Today:** 1,310 / 1,800 kcal · 490 left · P 58 / 110g
    ```

    - Logged paragraph: this meal's `meals[]` entry: `kcal`, `kcalRange.min`-`kcalRange.max`, `protein` rounded.
    - Assumed bullet: the portions you estimated and the oil/ghee assumption, the main source of error. Drop it when everything was weighed or calibrated.
    - Today bullet: `totals.kcal` / `target.kcal` kcal · `left.kcal` left (or "N over" when negative) · P `totals.protein` / `target.proteinG`g. No target → `**Today:** 1,310 kcal · P 58g`.
    - Several meals in one message: one Logged paragraph per meal, each followed by a blank line, then one Assumed bullet and one Today bullet.

Done when the day-file validates, the commit is pushed, and the owner has the receipt.

## First time an oil-heavy dish appears

Curries, sabzi, dal makhani, parathas, restaurant food: if its food entry has no `assumptions`, log it now with the cache values, then add one question under the receipt: "About how much oil/ghee went in?" When the owner answers:

1. Save the answer in the food entry's `assumptions` (e.g. `"2 tsp oil per katori, home"`). If it differs from what the per-100g values assume, update `per100g` and say why in `notes`; `source` keeps the original provenance.
2. `bun .gohan/apps/scripts/src/validate.ts data/foods.json`, then run the `recompute` skill if past items use this food.
3. Commit with prefix `food`, then send a fresh receipt.

Later logs reuse `assumptions` silently and list them under "Assumed".

## Fixes

Short replies ("oil 1 tbsp", "roti had ghee", "that was 3 roti", "it was outside") change the meal already logged: adjust `qty` and `nutrients`, or add the `(added)` fat item, or switch to the outside cache entry. Validate, commit with prefix `log` (`log: <date> <slot> fix`), and send a fresh receipt.
