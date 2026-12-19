---
name: checkin
description: Scheduled check-ins in three modes - morning (Fitbit sync of yesterday, weigh-in prompt, today's target, yesterday in one line), gap (nudge only if nothing is logged), night (Fitbit sync, recap, forgotten foods, steps, close the day). Use when a scheduled task says "Run the gohan checkin skill in morning mode" (or gap, or night), and for the owner's replies in a night check-in thread, including "done".
---

Each mode reads numbers from `bun .gohan/apps/scripts/src/today.ts [date]`, never from mental math. Replies are short and phone-friendly per `AGENTS.md`. The mode comes from the prompt; no mode named → pick by the current time in the profile's timezone: 04:00-15:59 morning, 16:00-22:59 gap, 23:00-03:59 night.

**Fitbit sync inside a check-in** (morning and night): run `bun .gohan/apps/scripts/src/fitbit-sync.ts <date>` as the `fitbit-sync` skill describes, but quietly. `synced` with `changed` true → validate and commit (`body: <date> fitbit`), no reply of its own. `not-configured`, `no-data`, `not-linked`, or an error → say nothing about it and carry on. `auth-expired` → one extra line at the end of the reply: "Fitbit sign-in expired: run fitbit-auth (see the fitbit-sync skill)."

## morning

Writes only through the Fitbit sync.

1. Run `today` with no date: its `date` is the wake-day, call it D. Sync Fitbit for D minus 1 day (once, to catch the steps taken after the night check-in; last night's sleep belongs to D and arrives with D's own syncs), then run `today <D minus 1 day>` for yesterday.
2. Name this thread after D, written as weekday, day and month: "Saturday, 19 December". The owner finds each day's log by that title. Use the host's rename tool for the current thread (T3 Code: `t3_thread_update` with `action: "rename"` and no `threadId`; load it through tool search when it is deferred). No such tool → skip this step silently.
3. Read the active chart (`data/diet-chart/`, latest `effectiveFrom` on or before D).
4. Reply in Markdown, exactly this shape (see Reply style in `AGENTS.md`):

   ```markdown
   **Good morning - Sat 19 Dec**

   Weigh in before you eat and send the number.

   - **Today:** 1,800 kcal · 110 g protein · 6,000 steps
   - **Yesterday:** 1,640 / 1,800 kcal · P 92 / 110g · 6,412 steps · complete

   **Plan**
   - 09:30 smoothie
   - 13:00 walk, 20-30 min
   - 16:00 protein shake + fruit
   - 18:00 makhana bhel or sandwich
   - 19:30 tea
   - 22:30 dinner: 1-2 roti with chicken or 1 katori sabzi, salad
   ```

   - Today bullet from `target` (`kcal`, `proteinG`, `stepsTarget`; leave out what is missing).
   - Yesterday bullet from yesterday's `totals`, `target`, and `steps` (left out when null); end with "complete" when `complete` is true, else "not closed". Nothing logged → "**Yesterday:** nothing logged", plus the steps when known.
   - Plan: one bullet per chart slot in order, its time first when the chart has one, then its main option in a few words. Skip the `morning` slot (thyroid tablet and exercises, no food) and drink-only slots such as detox water.
   - On Mondays (`weekday` is "Monday"), if `labs.due` is true, add one more paragraph at the end: "**Blood test due:** send the report PDF when you have it (HbA1c, liver panel, lipids, thyroid TSH, CBC, vitamin D, B12)."

## gap

Read-only, no commit. Run `today` with no date.

- `meals` has at least one entry → end the turn with no reply text at all. A scheduled run with no reply settles quietly and sends no phone notification.
- `meals` is empty → a short nudge: "Nothing logged yet today. Send what you have eaten so far, text or photo."

## night

Runs at about 01:30, which still belongs to the previous wake-day because of the 04:00 cutoff. Sync Fitbit with no date first (it picks the same wake-day), then run `today` with no date: its `date` is the day being closed, call it D. Every log in this thread goes to D, even after 04:00.

1. Reply in Markdown, exactly this shape:

   ```markdown
   **Day so far:** 1,720 / 1,800 kcal · 80 left · P 98 / 110g

   **Not logged:** protein snack, dinner

   **Anything missed?**
   - sugar in chai or coffee
   - snacks or bites between meals
   - extra cooking oil or ghee
   - drinks (juice, soft drinks, alcohol)
   - sweets or dessert

   **Steps today?**

   Reply **done** when the day is complete.
   ```

   - Totals paragraph from `totals`, `target`, and `left` ("N over" when negative).
   - "Not logged" lists `slots.missing`, skipping the `morning` slot (no food to log). A missing `walk` slot reads "walk". Leave that paragraph out when nothing is missing.
   - "Steps today?" only when `steps` is still null after the Fitbit sync.
2. The owner's replies in this thread: food goes through the `log-meal` skill and steps or walks through `log-body`, both dated D.
3. When the owner replies "done" and D has no meals logged, ask once: "Nothing is logged for D. Send what you ate, or reply done again to close it empty." (An empty closed day is kept out of measured maintenance.)
4. Otherwise, and on that second "done": set `"complete": true` in D's day-file (create it with `{ "date": D, "meals": [] }` if missing), `bun .gohan/apps/scripts/src/validate.ts <day-file>`, commit with prefix `checkin` (`checkin: D complete`). Then run `today D` and reply with one line: "Closed D: 1,760 / 1,800 kcal · P 104 / 110g".

Done when the reply is sent, and in night mode, when D is marked complete and pushed after the owner's "done".
