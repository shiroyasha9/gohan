# gohan v2: a coach you log to from T3 Code

Status: in progress (decided 2026-12-19 in a grilling session with the owner)
Replaces: `gohan-prd.md` (where they conflict), `plugin-prd.md`, `open-source-prd.md`, `remote-mode.md`, `mobile-access-research.md`, `dashboard-prd.md`. Those stay as history.

## Why v2

The owner stopped logging in August 2026. Logging needed an open terminal session and nothing reminded them, so the habit faded. Since then:

- T3 Code runs agent threads on the always-on Mac mini, and the owner reaches it from their phones (native app, photo attachments, scheduled tasks that ping the phone, HTML rendered inside a thread).
- Agent skills are an open standard (`SKILL.md` folders). Codex, Gemini, opencode and Copilot read `.agents/skills`; Claude Code reads `.claude/skills`.
- The owner had dengue, stopped the gym, and gained weight (about 112 to 113 kg at 164 cm, BMI about 42). They want to lose weight fast but safely, diet first, with walking.

So gohan changes from "counts only" to "counts and coaches", and from a Claude plugin to plain skills driven by T3 Code.

## Decisions

### Product

- **Coach with guardrails.** gohan sets targets, adjusts them weekly from data, and suggests meals. The dietitian's chart and targets always win over gohan's. Never below the floor. Red flags (chest pain, fainting, blood in stool or vomit, rapid unexplained loss, signs of disordered eating) mean "see a doctor", not advice. Rapid loss is the trend weight falling faster than 1.5% of body weight a week over 14 days; the first 14 days of a diet are left out of that window (early loss is mostly water), and it needs at least 7 days after them.
- **Starting target** (effective 2026-12-19, source gohan): 1,800 kcal, 110 g protein, floor 1,500 kcal, pace 0.75 to 1% of trend weight per week. The first 14 days after a target starts are not used to cut further, because early loss is mostly water.
- **Weekly adjustment:** from about week 5 (the first Sunday whose 14-day window starts 14 days after the diet began; 2027-01-17 for the 2026-12-19 start), the Sunday review measures maintenance (see "Coach engine") and moves the target toward "maintenance minus the deficit that gives 0.75 to 1% a week", by at most 150 kcal per week, never under the floor.
- **Interim chart** (effective 2026-12-19, source gohan, based on the dietitian's 2026-06-24 chart). Only these trims:
  - Smoothie: nuts to about 10 g of one kind (almonds), no dates, oats halved; Greek yogurt, protein powder, milk, chia stay.
  - Gym slot becomes a walk slot: 20 to 30 min walk, growing with the step goal.
  - Post-workout shake + fruit becomes an afternoon protein snack (same foods).
  - Mid-meal: makhana bhel and sandwich first; nut granola and roasted nuts "once or twice a week".
  - Omelette option removed (owner eats no eggs).
  - Everything else verbatim, including the morning thyroid tablet, dinner and the permitted/restricted food lists.
- **Weight display:** show today's number, then the trend: "Weight 112.4 kg · trend 112.1 kg (-0.4 kg this week)".
- **Blood tests:** the Monday morning check-in nudges until a lab report exists in the last 90 days. The owner sends the PDF; gohan files it and extracts the key values. The weekly review takes them into account.
- **Steps:** a step target in the targets file. Until Fitbit sync works, the nightly recap asks for steps.

### Interface: T3 Code

- A T3 project on the Mac mini rooted at the data repo `~/Coding/Personal/gohan-data`.
- **One thread per day**, opened by the morning task. The owner logs text, photos and weight there. Any thread in the project can log; skills do not depend on the thread.
- **Scheduled tasks (IST):**
  - 11:30 daily, morning check-in: opens the day's thread. Weigh in before eating; today's target; one line on yesterday; Monday labs nudge.
  - 17:00 daily, gap check: pings only if nothing is logged today.
  - 01:30 daily, nightly recap: totals vs target, missing slots, forgotten-foods check (sugar in chai, snacks, cooking oil, drinks), steps, then mark the day complete.
  - Sunday 13:00, weekly review: its own thread, chart rendered in the thread.
- **Models:** Opus 5.5 for daily threads and photo reading; Fable 5.2 for the weekly review and planning.

### Logging: write first, fix after

- Text and photo logs write immediately. No confirm step.
- Reply with a receipt:

  ```
  Logged lunch: ~640 kcal (520-800) · P 21g
  Assumed: dal makhani 1 katori, 2 tsp ghee, roti dry
  Today: 1,310 / 1,800 · 490 left · P 58 / 110g
  ```

  - The range comes from each item's confidence: high ±10%, medium ±20%, low ±35%, summed per meal and rounded to 10.
  - "Assumed:" names the portions and the oil/ghee assumption, the main source of error.
  - The "Today" line comes from the `today` script, never from mental math.
- Fixes are short replies ("oil 1 tbsp", "roti had ghee"). Added oil or ghee is logged as its own item (for example `ghee (added)`), so it stays visible.
- **First time an oil-heavy dish appears** (curries, sabzi, dal makhani, parathas, restaurant food) and its food entry has no `assumptions`: ask one question ("about how much oil/ghee?"), then save the answer into the food entry's `assumptions` and per-100g values. Later logs reuse it silently.
- "Home or outside?" is asked only when it changes the numbers a lot; default home.
- **Photos** are kept: WebP, 768 px on the long side, quality 60, at `data/photos/YYYY/MM/YYYY-MM-DD-<slot>-<n>.webp` (about 50 KB each). Each item from a photo stores `photo` (the path) and `seen` (what gohan saw, for example "2 roti, ~1 katori dal makhani with visible butter").
- Source discipline is unchanged: every value traces to a `source`, LLM estimates are flagged `low`.

### Packaging: plain skills for any agent

- The code repo keeps the logic and skills; the data repo keeps data and rules. They stay separate.
- **Skills** live at `skills/<name>/SKILL.md` in the code repo. The data repo has a git-ignored symlink `.gohan -> ~/Coding/Personal/gohan`, and committed relative symlinks `.claude/skills -> ../.gohan/skills` and `.agents/skills -> ../.gohan/skills`.
- **Scripts** run from source: `bun .gohan/apps/scripts/src/<name>.ts` from the data repo root. No bundles.
- **Rules** move from the SessionStart hook into the data repo's `AGENTS.md`. The data repo's `CLAUDE.md` imports it (`@AGENTS.md`) and keeps the owner's personal notes.
- **Removed:** `plugin/` (hook, bundles, schema copy, manifest), `.claude-plugin/marketplace.json`, `build:plugin`, the CI bundle and manifest steps, every "Remote mode (claude.ai)" section, the `setup` skill, and the claude.ai artifact path in the dashboard.

### Skills (v2 set)

| Skill | Job |
| --- | --- |
| `log-meal` | Write-first meal logging, receipt, photos, first-time oil question |
| `log-body` | Weight (number + trend reply), walks and workouts, manual steps, treatment |
| `resolve-food` | Cache-miss lookup ladder (unchanged, minus remote mode) |
| `recompute` | Propagate food corrections (unchanged) |
| `calibrate` | Household units to grams (unchanged) |
| `diet-chart` | Import a dietitian chart, or write a gohan-authored revision of one (was `import-diet-chart`) |
| `checkin` | Scheduled-task modes: `morning`, `gap`, `night` |
| `review` | Weekly review: numbers, measured maintenance, target change, chart in the thread (replaces `dashboard`) |
| `summarize` | Numbers in chat for any range |
| `labs` | File a lab report PDF and extract values |
| `fitbit-sync` | Phase D: pull steps, resting heart rate, sleep |

### Data format changes

All shapes in `packages/core/src/schemas.ts`. Old files must still validate.

- `profile`: add optional `allergies: string[]`, `dietPreferences: string[]`, `medications: string[]`. (The live profile already has the first two, which currently fail the strict schema.)
- **New** `data/targets/<effectiveFrom>.json`: `{ effectiveFrom, source: "gohan" | "dietitian", kcal, proteinG, floorKcal, pacePctPerWeek?: [min, max], stepsTarget?, reason, notes? }`. Active target = latest `effectiveFrom` on or before the date. A dietitian target later than a gohan one wins; gohan never writes a target that overrides an active dietitian target.
- `dietChart`: add optional `source: "dietitian" | "gohan"`, `basedOn` (effectiveFrom of the parent chart), `unresolvedOptions: string[]`.
- `foodEntry`: add optional `assumptions: string[]` (human-readable, shown in receipts).
- `item`: add optional `photo` (repo-relative path) and `seen` (string).
- `dayFile`: add optional `complete: boolean` (set by the nightly recap when the owner says the day is fully logged) and `metrics: { steps?, restingHr?, sleepMin?, activeZoneMin?, source }` (source `manual` or `fitbit`).
- `body`: add optional `time` (HH:MM).
- **New** `data/labs/`: the PDF as `YYYY-MM-DD-<slug>.pdf` and `YYYY-MM-DD.json`: `{ date, lab?, results: [{ test, value, unit, refRange?, flag?: "low" | "high" | "normal" }], notes? }`.

### Scripts

- `validate` (covers the new files), `summary`, `recompute`, `import-indb` stay.
- **New** `today [date]`: JSON with the wake-day date, totals (kcal, protein, carbs, fat, fiber), per-meal kcal ranges, active target, kcal left, protein left, logged and missing chart slots, latest weight and trend. The receipt and check-ins read it.
- **New** `photo <input> <date> <slot>`: converts with `sips` (HEIC to JPEG, EXIF orientation baked into the pixels, read dimensions) and `cwebp` (resize long side to 768, q 60; it ignores EXIF orientation, hence the `sips` rotate) into `data/photos/...` with the next free `<n>`, prints the path.
- `dashboard` became `review [--week | --from D --to D]` (Phase C): JSON for the weekly review. `render-review [out.html] [range] [--insight "..."]...` fills `skills/review/template.html` and prints the path.
- **New** `usda "<query>"`: FoodData Central search (Foundation, SR Legacy, FNDDS), per-100g core five as JSON; run with `bun --env-file=.env` so `USDA_API_KEY` loads, DEMO_KEY otherwise.
- Phase D: `fitbit-auth`, `fitbit-sync`.

### Coach engine (Phase C, pure functions in `packages/core`)

- **Weight trend:** linear interpolation between weigh-ins, then exponential moving average, alpha 0.1 (as in the old dashboard).
- **Measured maintenance:** over the last 14 to 28 days, using only days marked `complete` with at least one meal logged (or with at least 3 meals when `complete` is absent): average intake minus (trend change in kg × 7,700) / span days. Null unless there are at least 10 usable days and 6 weigh-ins in the window, and the window starts at least 14 days after the active target began.
  - Settled in the build: "began" means the start of the current diet, i.e. the first of the run of gohan targets ending at the active one. gohan's own weekly tweaks do not restart the 14-day clock (otherwise no week would ever qualify); a dietitian target does. The span and the usable days run from the first to the last trend point inside the window, and the EMA is warmed up on 28 days of weigh-ins before the chart.
- **Proposed target:** maintenance minus (trend weight × pace / 100 × 7,700 / 7), with pace the middle of the range, rounded to 10 kcal; move from the current target by at most 150 kcal, except that the target never implies losing faster than the top of the pace range (the safety rule beats the step); never under the floor; no change when maintenance is null or a dietitian target is active (or scheduled before the new start).
- **Protein** stays unless trend weight moved more than 5 kg since protein last changed (weekly kcal tweaks that copy protein forward do not reset the count); then about 1.0 g per kg of trend weight, rounded to 5 g, never under 100 g.
- **Step target:** when the last 7 days have steps on at least 5 days and their average reaches `stepsTarget`, propose +500 (cap 10,000); else keep. A steps-only change still writes a new target, even while maintenance is null.
- The new target starts the Monday after the reviewed week. The script returns it without `reason`; the review skill writes the reason in plain words from the numbers.
- **Logging honesty check:** when the formula maintenance (Mifflin-St Jeor × 1.3) exceeds measured maintenance by more than 400 kcal, the review says logging may be missing food, and asks the forgotten-foods questions.
- The review writes a new gohan target file only when the proposal differs from the active target, with the reason in plain words.

### Fitbit (Phase D)

- The owner's Fitbit Air is paired with their Android phone through the Google Health app. The Fitbit Web API was shut down on 2026-11-02; use the Google Health API (`https://health.googleapis.com/v4`, Google OAuth 2.0, a personal Google Cloud project).
- `fitbit-auth` runs once by hand; the refresh token is stored outside the repo (`~/.config/gohan/google-health.json`, mode 600).
- `fitbit-sync [date]` writes `metrics` into the day-file with `source: "fitbit"`. Fitbit's calorie-burn estimate is stored nowhere in the energy math.
- If Google keeps the app in Testing mode, tokens expire every 7 days. Fallback: a Health Connect webhook app on the Android phone.
- Built (Phase D): a "Web Server" OAuth client with the documented `https://www.google.com` redirect; `fitbit-auth` takes the pasted address, asks for the three read-only scopes (`activity_and_fitness`, `health_metrics_and_measurements`, `sleep`), and checks `users/me/identity`. It refuses a pasted address without this run's `state` and a token missing any of the three scopes, and writes the credentials file owner-only from the start (folder 700, file created 600 and renamed into place).
- What counts toward wake-day D (cutoff 04:00, profile time zone): steps and active zone minutes from `rollUp` over D 04:00 to D+1 04:00 (or now); sleep is `minutesAsleep` summed over the reconciled sessions that ended in that span (the night that ended on D's morning, plus naps); resting heart rate is Google Health's daily value for calendar date D.
- Typed steps never overwrite Fitbit's unless the owner says so (then "steps entered by hand" in the day's notes pins them); Fitbit steps that replace typed ones keep the typed number in the notes.
- Night check-in syncs D before asking for steps; morning check-in syncs D-1 once.

## Build order

1. This plan.
2. **Phase A:** packaging, rules (`AGENTS.md`), schemas, `today` and `photo` scripts, rewritten skills, targets file, interim chart, profile fix.
3. **Phase B:** the T3 project and scheduled tasks.
4. **Phase C:** coach engine, `review` skill, chart in the thread.
5. **Phase D:** Fitbit sync.

Quality gate after each phase: `bun test && bun run typecheck && bun run fix`, then commit straight to `main` (owner's choice for this personal repo).

## Unresolved questions

1. Whether Google lets a single-user unverified Health API app run in Production mode (no 7-day token expiry).
2. The step target before any step data exists: start at 6,000. The build only raises it (+500 once 5 logged days average above it); whether a review should also lower it to a real baseline is still open.
3. Whether a T3 scheduled task can pick its model per task; if not, the weekly review thread switches to Fable by hand.
