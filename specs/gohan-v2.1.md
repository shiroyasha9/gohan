# gohan v2.1: less asking, better guesses

Status: agreed with the owner on 2026-12-23. Built the same day, except measuring food from photos (it waits for the dish sizes) and closing lookup tabs. Builds on `gohan-v2.md`; where they differ, this file wins.

## Why

- Between 19 and 22 December the owner logged little. Food from outside and food served by their mom was hard to measure, and off-plan meals felt shameful to log.
- The coach had 0 full days and 1 weigh-in in that time. It needs 10 and 6.
- Reminders came in three separate threads a day.

The owner wants accuracy to come from gohan's work, with as little asked of them as possible. gohan must not nag.

## Decisions

1. **One thread per day.** The morning run creates and names the day's thread, then points the gap and night tasks at it: `schedule_task` with the task's `scheduledTaskId` and `bindToCurrentThread: true`. The Sunday review posts in that day's thread too. Rebinding was tested with a disabled task; a bound run arriving in the thread was not.
2. **Quiet check-ins.** 17:00 speaks only when nothing is logged. Night is one short line, with no checklist. "Skip" from the owner silences the rest of that day; it does not stop a day that is logged anyway from counting.
3. **No "done".** gohan decides from the logged meals whether a day is full enough to count: 3 or more meals, one of them dinner. On the July and August logs this left out exactly the days that were visibly half-logged. Other days are left out without asking.
4. **"cheat" becomes "off-plan"** in the schema, skills, summaries and the 20 existing day-files that use it. Replies keep plain numbers, use no guilt words, and never suggest eating less to make up for a meal.
5. **Rough entries count** for the coach when the day is full enough.
6. **The scale covers skipped days.** With regular weigh-ins, the coach may adjust the target from the weight trend when logs are patchy. This needs about a month of weights and cannot say what a single day contained. As built: 10 weigh-ins spread over at least 21 days and 3 different weeks, all after the first 14 days of the diet and under the same calorie target; a line through the raw weigh-ins gives the pace, and a pace within 0.2 points of the goal range changes nothing. The owner is open to a smart scale; check that it syncs with Google Health before recommending one.
7. **Dishes as rulers.** See below.
8. **Eating out.** See below. At most one question back.
9. **Delivery orders.** When the owner says they ordered in, read the matching Swiggy or Zomato email in their Gmail. Only those senders, only when they say so. Not checked yet: whether those emails list the items.
10. **The weekly review** says how many days it is based on. No streaks, no scores.

Rejected by the owner: one-word day sizes (light, heavy), asking about yesterday, planning outings, a weekly allowance for outside meals, and logging 19-20 December afterwards.

## Dishes as rulers

The size of a known dish sets the scale of a photo. In the 22 December nankhatai photo, a 10 cm bowl gives about 220 kcal and a 13 cm bowl about 490; the log says 452.

The owner measures each plate, bowl and katori, and sends for each one:

- a photo
- the width across the rim, in cm
- the empty weight, in g
- for bowls and katoris, the weight filled with water to the rim, in g (full minus empty = volume in ml)

Then:

- Save each dish with a name, its photo and its measurements, so later photos can be matched to it.
- Measure from the original upload (1500 x 2000 px). The saved photo is only 768 px on its long side, and uploads arrive without camera data.
- Test against food the owner has weighed. Keep the method only if it beats the current guesses.
- Photos cannot show oil or ghee. Keep using the saved assumptions for those.

## Eating out

The owner names the place and the dish. Use the first source that answers, and name it in the receipt:

1. The restaurant's Zomato menu. Dish descriptions can carry "Serving Size: 250gms Energy: 547.5 Kcal". On the Truffles Koramangala page, about 90 dishes listed a serving size. Some give energy per 100 g instead of per serving, and long descriptions are cut off behind "read more". Smaller restaurants may list nothing.
2. The chain's own published nutrition data.
3. Photos of the dish from Google Images, to judge the portion.
4. A typical restaurant portion, leaning high.

Save what is found in `data/foods.json` with its source, so the next visit needs no lookup.

### Browser

Use Zap with the owner's own Helium, in the purple profile, which is "Work" in Helium's list and `Profile 1` on disk. Never use the green Memorang profile. Zap opens new tabs in the last used profile, so open the page in the right one first, then hand the tab to Zap:

```sh
open -g -n -a Helium --args --profile-directory="Profile 1" "<url>"
```

```js
const tab = await computer.browser({ attach: true }).lend("<part of the url>");
```

- This stayed in the background when tested on the Mac mini.
- Use Google Search and Google Images, not Google Maps.
- Find a restaurant's Zomato page through Google. Guessed addresses return a 404 page.
- Zomato refuses `agent-browser`.
- Only read. Never order, sign in or change the delivery address.
- Open: how to close the tab afterwards. Zap refuses to close a tab that was handed to it, and AppleScript is not authorized for Helium on the Mac mini. Until that is solved, use one tab per lookup and tell the owner it is still open.
