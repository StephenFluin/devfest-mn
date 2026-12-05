# Working on the DevFestMN site

The [README](README.md) covers what the site is for, setup, deploys and the yearly rollover. This file is
what an agent needs on top of it.

## Checking a change

Run what Buildkite runs (`.buildkite/pipeline.yml`) before calling a change done:

```bash
npm run lint && npm run format:check && npm test -- --watch=false && npm run build
```

- `npm test` alone stays in watch mode and never exits; pass `-- --watch=false`.
- `npm run format` fixes formatting (Prettier, 100 columns, single quotes).
- Run `npm ci` after pulling or switching branches. When `node_modules` is behind the lockfile, the tests
  fail with "vitest not found" or "a DOM environment is required".
- Add a `*.spec.ts` beside any new logic that runs without a browser or the database.
- For anything visible, check it in a browser with `npm start` (http://localhost:4200) at phone and
  desktop widths. The schedule, for one, has a separate phone layout.

## Shipping

- Every merge to `main` deploys automatically to https://devfest.mn. There's no staging site.
- Every change reaches `main` through a pull request. Create a branch off an up-to-date `main`
  (`git fetch` first, since a stale local `main` causes conflicts), commit there, push, and open the PR
  with `gh pr create --base main`.
- Assign each PR to the other active developer, who reviews and merges it. The active developers are
  Stephen Fluin (`StephenFluin`) and Lloyd Lentz (`lloydlentz`): a PR from Lloyd goes to
  `--assignee StephenFluin`, and one from Stephen goes to `--assignee lloydlentz`. The git user name
  tells you which one you're working for.
- Commit messages and PR titles follow Conventional Commits with a scope, e.g. `feat(schedule): …`,
  `fix(admin): …`, explaining what changed for the people using the site. The PR description says what
  changed, why, and how it was tested.
- The site reads the live Firebase project, even from `npm start`. Leave Firebase deploys, rule changes
  and data edits to a person (see the README).

## Gotchas

- **Server-side rendering.** Pages render on the server first, then hydrate in the browser. Browser-only
  work (`document`, `window`, scrolling, event listeners) goes in `afterNextRender` or
  `afterRenderEffect`, with `DOCUMENT` injected. A value that depends on the current time comes from
  `serverAgreedClock` (`src/app/shared/server-clock.ts`), so the server and browser render the same page.
- **Time zone.** Every time is Minneapolis time, whatever the computer's zone. Use the helpers in
  `src/app/shared/event-data.ts`: `eventUtcOffset`, `centralUtcOffset`, and `withOffset` for session start
  times, since older sessions were saved without a zone.
- **Published vs. everything.** Admins see unpublished speakers and sessions; everyone else sees only
  published ones. Public pages read `publishedSchedule()`, and `schedule()` is for admin views.
- **Where settings live.** The event date, CFP dates, venue and feature flags are in
  `src/environments/environment.ts`. Showing the schedule and the Sponsor link are switched from the
  admin's Site settings page, stored in the database.

## Style

- Comments explain why, in plain language. Exported functions and non-obvious members get doc comments,
  as in the existing code.
- User-facing text is plain and direct, matching the copy already on the site.
