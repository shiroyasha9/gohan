---
name: labs
description: File a blood test or lab report PDF and extract its key values. Use when the owner attaches a lab report, says "here are my blood tests", or answers the Monday blood test nudge.
---

Keep the PDF and a structured copy of its key values, so the weekly review can take them into account. Never diagnose, never suggest treatment or supplements. Shapes: `labsFileSchema` in `.gohan/packages/core/src/schemas.ts`.

## Steps

1. **Read the report.** Find the report date (the date the lab reported it; fall back to the sample collection date) and the lab's name.
2. **Save the PDF** as `data/labs/YYYY-MM-DD-<slug>.pdf`, with the report date and a short slug for the lab or panel (`metropolis-full-body`, `thyroid`). Create `data/labs/` if missing. Never rename or edit an earlier PDF.
3. **Extract key values** into `data/labs/YYYY-MM-DD.json`:

   ```json
   {
     "date": "2026-12-22",
     "lab": "Metropolis",
     "results": [
       { "test": "HbA1c", "value": 6.1, "unit": "%", "refRange": "4.0-5.6", "flag": "high" }
     ],
     "notes": "Fasting sample."
   }
   ```

   - Cover whatever the report has of: HbA1c and fasting glucose; liver panel (AST/SGOT, ALT/SGPT, ALP, GGT, bilirubin); lipids (total cholesterol, LDL, HDL, triglycerides); thyroid (TSH, T3, T4); CBC (haemoglobin, WBC, platelets); vitamin D; vitamin B12; creatinine and uric acid.
   - Copy test names, values, units, and reference ranges as printed. `value` is a number when the report prints one, else the text ("Negative", "<0.5").
   - `flag` is `low`, `high`, or `normal` against the printed range; leave it out when the report prints no range.
   - A second report on the same date adds its results to the same JSON file.
4. **Validate and commit.** `bun .gohan/apps/scripts/src/validate.ts data/labs/<date>.json`, then commit the PDF and the JSON with prefix `labs` (`labs: <date> <lab>`).
5. **Reply.** List each `low` or `high` value in plain words, one line each: "HbA1c 6.1% is above the lab's range (4.0-5.6)." Then: "Discuss these with your doctor." When everything is in range, say so in one line and still add the doctor line. No interpretation of what a value means.

Done when the PDF and JSON are committed, the JSON validates, and the owner has the out-of-range list.
