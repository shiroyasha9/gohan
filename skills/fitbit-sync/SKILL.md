---
name: fitbit-sync
description: Pull steps, resting heart rate, sleep, and active zone minutes from the owner's Fitbit (Google Health API) into a day-file. Use for "sync fitbit", "fitbit", or when a check-in needs a day's steps.
---

The `fitbit-sync` script does the work; this skill runs it, commits, and replies. Day-file shapes: `.gohan/packages/core/src/schemas.ts`. Conventions are in `AGENTS.md`.

## Steps

1. **Date.** The wake-day by default (no argument). "sync fitbit yesterday" or a named date → that date as `YYYY-MM-DD`.
2. **Run** `bun .gohan/apps/scripts/src/fitbit-sync.ts [date]`. It prints one line of JSON with `status`, and a hint on stderr when it fails:
   - `synced` (exit 0): `metrics` holds what the day-file now has; `changed` says whether the file was written.
   - `not-configured` (exit 2): the owner has not signed in yet.
   - `auth-expired` (exit 3): the Google sign-in ended (every 7 days while the OAuth app is in Testing mode) or was revoked.
   - `no-data` (exit 4): the band has not synced anything for that day yet.
   - `not-linked` (exit 5): the Google account has no Google Health profile.
   - exit 1: anything else; pass on the stderr message in one line.
3. **Commit** only when `changed` is true: `bun .gohan/apps/scripts/src/validate.ts <file>`, then commit with prefix `body` (`body: <date> fitbit`) per the commit protocol in `AGENTS.md`.
4. **Reply** in one line from `metrics`, leaving out what is missing:

   ```
   Fitbit 18 Dec: 6,412 steps · sleep 7h 18m · resting HR 68 · 25 AZM
   ```

   Sleep is `sleepMin` as hours and minutes. Failures:
   - `not-configured`: "Fitbit isn't set up yet. The steps are in fitbit-setup.md in the gohan v2 runbook." Say this once in a thread; never repeat it or nag.
   - `auth-expired`: "Fitbit sign-in expired. Run `bun .gohan/apps/scripts/src/fitbit-auth.ts` in a terminal from the data repo root."
   - `no-data`: "No Fitbit data for 18 Dec yet. Open the Google Health app on the phone so the band syncs, then ask again."
   - `not-linked`: "The Google account isn't linked to Google Health. Sign in to the Google Health app on the phone, then rerun fitbit-auth."

## Rules

- Fitbit values replace earlier Fitbit values for the same day. Steps the owner typed are kept in the day's `notes`, and steps the owner pinned (notes say "steps entered by hand") are never replaced; the script handles both.
- Fitbit's calorie-burn estimate is never fetched or used. Active zone minutes and steps are activity facts, not calories to eat back.
- When called from `checkin`, follow that skill's instructions for when to stay silent.

Done when the day-file validates, any change is committed and pushed, and the owner has the one-line reply (or the check-in carries on).
