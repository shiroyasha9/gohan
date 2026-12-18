---
name: resolve-food
description: Resolve a food's per-100g nutrition into the personal food cache. Use when a logged food has no foods.json entry, or when correcting an existing entry's values.
---

Ground every food in real data before it enters `data/foods.json`. A cached food is canon: every future log of it reuses these numbers, so resolve carefully once. Shapes: `.gohan/packages/core/src/schemas.ts`.

## Steps

1. **Context first.** Home unless the owner said outside; ask "home or outside?" only when the answer changes the numbers a lot (restaurant curries, fried snacks, sweets). They cache separately: id slug `<food-name>-<context>` (e.g. `paneer-tikka-masala-home`). Outside versions bias oil/fat upward; note the assumption in `notes`.
2. **Grounded lookup, first solid hit wins:**
   - `data/reference/indb.json`: Indian cooked recipes; search name + synonyms (dal fry/dal tadka, chapati/roti). Missing? Offer `bun .gohan/apps/scripts/src/import-indb.ts` to generate it.
   - USDA: `bun --env-file=.env .gohan/apps/scripts/src/usda.ts "<name>"` prints the top generic matches (Foundation, SR Legacy, FNDDS; never branded) as JSON, each with `source` (`usda:<fdcId>`), `description` and per-100g core five. Pick the match whose description fits the food as eaten (cooked vs raw), copy its numbers and `source`. A `null` nutrient means USDA has no value: take it from the next best match or say so in `notes`. Without `USDA_API_KEY` in `.env` it falls back to DEMO_KEY (30 requests an hour).
   - Compose from raw ingredients (`data/reference/` tables plus the owner's recipe; ask for main ingredients and oil/ghee amount).
   - LLM estimate, last resort: derive from ingredients, cross-check magnitude against the closest INDB/USDA neighbor, record the neighbor in `notes`, `source: "llm-estimate"`.
3. **Set `servingG`** when a natural serving exists (the owner's katori, one piece, one glass).
4. **Append the entry**: id, name, context, per100g (core five always; micros when the source has them), servingG, aliases (include the owner's exact phrasing), source (`indb:<id>`, `usda:<fdcId>`, `composed`, `llm-estimate`), resolvedAt (today), `assumptions` for oil/ghee and portion assumptions the receipt should show (e.g. `"2 tsp oil per katori"`), notes for everything else. `bun .gohan/apps/scripts/src/validate.ts data/foods.json` must pass, then commit with prefix `food`.
5. **If this corrected an existing entry** → run the `recompute` skill.

Done when the entry validates with provenance recorded and all core-five values present.
