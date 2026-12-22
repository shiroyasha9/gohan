# gohan

Personal calorie tracker and coach. Agent threads in T3 Code (or any agent that reads skills) are the interface; plain JSON in the owner's private data repo is the database. gohan counts and coaches within guardrails; the dietitian's chart and targets always win. Design: `specs/gohan-v2.md`, with `specs/gohan-v2.1.md` on top (v2.1 wins where they differ; older specs are history).

This repo holds the logic and the skills. User data never lives here.

## Repo map

- `packages/core` holds zod schemas and pure logic. `packages/core/src/schemas.ts` is the authoritative shape of every data file.
- `apps/scripts` holds the CLIs (validate, today, photo, summary, review, render-review, usda, recompute, import-indb, fitbit-auth, fitbit-sync). They resolve `data/` relative to cwd, i.e. the data repo root, and run from source: `bun .gohan/apps/scripts/src/<name>.ts`.
- `packages/core/src/fitbit.ts` holds the Google Health API parsing and the day-file merge for Fitbit sync; `apps/scripts/src/google-health.ts` holds the credentials file (`~/.config/gohan/google-health.json`) and the HTTP calls.
- `packages/core/src/coach.ts` is the coach engine (measured maintenance, target and step proposals, honesty check); `review.ts` assembles the weekly review from it.
- `skills/<name>/SKILL.md` holds the agent skills. Edit them here. `skills/review/template.html` is the chart page; `render-review` fills it, so agents never edit HTML.

## How the data repo uses this repo

- The data repo (`~/Coding/Personal/gohan-data`) has a git-ignored symlink `.gohan -> ~/Coding/Personal/gohan`, and committed relative symlinks `.claude/skills` and `.agents/skills` pointing at `../.gohan/skills`. A change here is live there at once; no build step.
- The rules every agent follows (data map, wake-day, confidence, source discipline, commit protocol, coach rules, reply formats) live in the data repo's `AGENTS.md`. Edit them there, not here. Skills reference those rules instead of repeating them.
- Skill `description:` frontmatter never contains angle brackets: some skill importers silently drop such skills.

## Quality gates

After code changes: `bun test && bun run typecheck && bun run fix`.
