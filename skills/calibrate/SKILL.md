---
name: calibrate
description: Record a weighed portion unit into measures.json, or a measured plate, bowl or katori into dishes.json. Use when the owner reports weighing something reusable ("my katori holds 150g", "each roti came to 40g") or sends the size or weight of a dish they eat from.
---

Every calibrated unit makes future vague logs precise.

## A portion unit

1. Upsert into `data/measures.json`: `{ unit, grams, weighedOn: today, notes? }`. Unit names lowercase and unambiguous (`katori`, `roti (homemade)`, `protein scoop`).
2. When updating an existing unit, tell the owner old → new. Past day-files keep the grams they were logged with; recalibration is forward-only. If the correction is large and the owner wants history fixed, update `qty.grams` in the affected day-files by hand, then run the `recompute` skill to re-derive their nutrients.
3. `bun .gohan/apps/scripts/src/validate.ts data/measures.json`, then commit with prefix `calibrate`.

## A dish

The rim width of a known dish gives the scale of a photo, and a bowl's volume caps what is in it.

1. For each dish the owner sends a photo, the width across the rim in cm, and the empty weight in g; for bowls and katoris also the weight filled with water to the rim. Something missing → save what is complete and ask for the rest of all dishes in one message.
2. Save the photo: `bun .gohan/apps/scripts/src/photo.ts <attachment path> <today> dish-<id>` prints its path.
3. Upsert into `data/dishes.json` (create it with `{ "dishes": [] }`): `{ id, name, photo, rimCm, emptyG, volumeMl?, measuredOn: today, notes? }`. `id` is lowercase words joined by hyphens (`steel-katori-small`). `volumeMl` is the filled weight minus the empty weight (1 g of water = 1 ml). The `name` says what tells it apart in a photo: "steel katori, small", "white dinner plate, blue rim".
4. `bun .gohan/apps/scripts/src/validate.ts data/dishes.json`, then commit with prefix `calibrate`.
5. Reply with one bullet per dish: name, width, volume.

Done when the changed file validates and the commit is pushed.
