---
name: checkin
description: Scheduled check-ins in one thread per day, in three modes - morning (open the day's thread, sync yesterday's Fitbit, weigh-in prompt, target, plan), gap (speaks only when nothing is logged), night (Fitbit sync, one line with the day's numbers). Use when a scheduled task says "Run the gohan checkin skill in morning mode" (or gap, or night), and when the owner says "skip", "skip today" or "leave today".
---

Each mode reads numbers from `bun .gohan/apps/scripts/src/today.ts [date]`, never from mental math. Replies are short and phone-friendly per `AGENTS.md`. The mode comes from the prompt; no mode named → pick by the current time in the profile's timezone: 04:00-15:59 morning, 16:00-22:59 gap, 23:00-03:59 night.

gohan does not nag. A check-in asks at most one thing, never lists what is missing, and never asks about an earlier day.

**A quiet run** ends the turn with no reply text at all. A scheduled run with no reply settles without a phone notification. After an empty turn, Claude Code sends one automatic message: "[Your previous response had no visible output. Please continue and produce a user-visible response.]". It is not from the owner, and any text, even "nothing to do", rings their phone: answer it by ending the turn empty again.

**Fitbit sync inside a check-in** (morning and night): run `bun .gohan/apps/scripts/src/fitbit-sync.ts <date>` as the `fitbit-sync` skill describes, but quietly. `synced` with `changed` true → validate and commit (`body: <date> fitbit`), no reply of its own. `not-configured`, `no-data`, `not-linked`, or an error → say nothing about it and carry on. `auth-expired` → in morning mode only, one extra line at the end of the reply: "Fitbit sign-in expired: run fitbit-auth (see the fitbit-sync skill)."

## morning

Writes only through the Fitbit sync.

1. Run `today` with no date: its `date` is the wake-day, call it D. Sync Fitbit for D minus 1 day (once, to catch the steps taken after the night check-in; last night's sleep belongs to D and arrives with D's own syncs), then run `today <D minus 1 day>` for yesterday.
2. **Make this D's thread**, so every check-in of the day lands here. Both parts use the host's own tools (T3 Code; load them through tool search when they are deferred). A missing tool or an error → carry on without saying so: the check-ins then open threads of their own.
   - Name it after D, written as weekday, day and month: "Saturday, 19 December". Use `t3_thread_update` with `action: "rename"` and no `threadId`.
   - Point the later check-ins at it. `list_scheduled_tasks` gives the ids; for the gap check and the night recap, and on Sundays the weekly review too, call `schedule_task` with only `scheduledTaskId` and `bindToCurrentThread: true`. Leave the morning task alone: it must keep opening a new thread.
3. Read the active chart (`data/diet-chart/`, latest `effectiveFrom` on or before D).
4. Reply in Markdown, exactly this shape (see Reply style in `AGENTS.md`):

   ```markdown
   **☀️ Good morning - Sat 19 Dec**

   Weigh in before you eat and send the number.

   **🎯 Today's goals**
   - 1,800 kcal or less
   - 110 g protein or more
   - 6,000 steps or more

   **🍽️ Today's plan**
   - **09:30** smoothie
   - **13:00** walk, 20-30 min
   - **16:00** protein shake + fruit
   - **18:00** makhana bhel or sandwich
   - **19:30** tea
   - **22:30** dinner: 1-2 roti with chicken or 1 katori sabzi, salad

   **👟 Yesterday** you ate 1,640 kcal with 92 g protein and walked 6,412 steps.
   ```

   - Goals from `target` (`kcal`, `proteinG`, `stepsTarget`; leave out what is missing). Always "or less" or "or more", so a goal never reads as something already done.
   - Plan: one bullet per chart slot in order, its time in bold, then its main option in a few words. A slot without a time in the chart shows its name there ("**Breakfast** smoothie"). Skip the `morning` slot (thyroid tablet and exercises, no food) and drink-only slots such as detox water.
   - Yesterday: one sentence at the end. Calories and protein only when yesterday's `full` is true, because a half-logged day says little against a target. Steps when known. Only steps known → "**👟 Yesterday** you walked 6,412 steps." Nothing known → leave the sentence out, without a word about it.
   - On Mondays (`weekday` is "Monday"), if `labs.due` is true, add one more paragraph at the end: "**Blood test due:** send the report PDF when you have it (HbA1c, liver panel, lipids, thyroid TSH, CBC, vitamin D, B12)."

## gap

Read-only, no commit. Run `today` with no date.

- `skipped` is true, or `meals` has at least one entry → a quiet run. Before you end it, call `t3_thread_organize` with `action: "unsettle"` and no `threadId`: T3 Code settles a thread after a quiet run, and the owner still needs this one today.
- Otherwise → one line: "Nothing logged yet today. A photo or a few words is enough, or say skip."

## night

Runs at about 01:30, which still belongs to the previous wake-day because of the 04:00 cutoff. Sync Fitbit with no date first (it picks the same wake-day), then run `today` with no date: its `date` is D.

- `skipped` is true, or `meals` is empty → a quiet run.
- Otherwise → one line from `totals`, `target` and `steps` (left out when null), and nothing else: "🌙 **Tue 22 Dec:** 🔥 ate 1,720 of 1,800 kcal · 💪 98 of 110 g protein · 👟 walked 6,412 steps".

Nothing has to be closed or confirmed. The coach decides from the logged meals whether the day counts (`full` in `today`: 3 or more meals, one of them dinner).

## "skip"

The owner wants no more check-ins today. Set `"skipped": true` in D's day-file (create it with `{ "date": D, "meals": [] }` if missing), `bun .gohan/apps/scripts/src/validate.ts <day-file>`, commit with prefix `checkin` (`checkin: D skipped`), and reply "Okay, nothing more from me today." No question why. Food logged later that day is saved as usual, and the day still counts when it ends up full.

Done when the reply is sent or the run ended quietly, and any write is pushed.
