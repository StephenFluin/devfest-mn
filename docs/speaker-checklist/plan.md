# Speaker checklist: plan

How to build [the spec](spec.md). Each step leaves the site working, so the PR can be reviewed commit by
commit.

## 1. Checklist rules (pure, tested)

New `src/app/speaker-invite/speaker-checklist.ts`, with `speaker-checklist.spec.ts` beside it.

- `speakerChecklist(speaker, sessions, confirmations, { showSchedule })` returns the profile group and one
  group per session. Each item has an id (for scroll-to and tests), a label, `done`, and a kind
  (`required` or `later`). It also returns `ready` and the counts for "4 of 7 done".
- `timeConfirmationDue(session, showSchedule)`: the schedule is shown, the session is published and has a
  start time and a room.
- `confirmationMatches(confirmation, session)`: start time, room and `blocks` match. The end time is not
  compared (see ADR 0002).
- Title done = not empty and not `placeholderSessionTitle` of any presenter's name (the rule Session
  planning already uses).
- `organizerTodos(speaker, invite)`: publish the speaker, email the speaker link if `emailedAt` is unset.
- Session planning's `todosFor` reuses the title and description rules from here instead of its own copy.

Tests cover: an invited speaker with nothing filled in; the placeholder title; one link is enough; a
co-presented session (shared title, separate confirmations); the confirmation hidden until the schedule is
shown and the session published, with a time and room; a confirmation undone by a new start time, room or
length but not by a moved end time; later items not counting against `ready`.

## 2. Storing time confirmations

- Data at `devfest<year>/timeConfirmations/<session>/<speaker>`:
  `{ startTime, room, blocks, at, via: 'speaker' | 'admin' }`.
- `database.rules.json`: readable by anyone, like the schedule it describes (nothing in it is secret).
  Writable by admins only. Speakers write through the server.
- `DataService`: `timeConfirmations()` signal, and `confirmTime(session, speakerKey)` for admins.
- Server, in `src/server.ts`: `POST /api/speaker-edit/:token/sessions/:session/confirm-time`. It checks the
  invite token and that the speaker presents the session, then checks `timeConfirmationDue` against
  the schedule and the `showSchedule` setting. It writes the session's **current** start time, room and
  length, not values sent by the browser, so a stale page can't confirm an old slot.
- Edit log: record the confirmation on the session (`path: 'schedule'`), labelled with the speaker, from
  the browser that made it, as profile and session saves do now. Check that the `editLog` rules accept the
  entry; if they don't, extend them in this step.
- README: deploy the database rules (new `timeConfirmations`).

## 3. The speaker's page

`speaker-invite-edit.component.ts` and `speaker-sessions.component.ts`:

- New `speaker-checklist.component.ts`: the checklist card (progress line, groups, rows that scroll to and
  focus their field, "Not saved yet" for items with unsaved form changes, "You're all set" once ready).
- Reorder the page: checklist, profile, sessions, then the share kit.
- In each session: the time confirmation block (text from the spec, **Confirm** button, "Your time changed.
  Please confirm again." when it no longer matches, co-presenters' states).
- Sticky unsaved-changes bar on narrow screens, wired to the existing `hasUnsavedChanges()`.
- Restyle the page in the site's existing tokens: mobile-first, larger touch targets, clear section
  headings.
- Copy pass with `design:ux-copy`, then `design:design-critique` and `design:accessibility-review` on the
  running page at phone and desktop widths.

## 4. Speaker planning (admin)

- New `src/app/admin/speaker-planning.component.ts` at `/admin/speakers`, modelled on
  `session-planning.component.ts`: count tiles, filter chips, search, table (columns in the spec).
- Route in `admin.routes.ts`; nav entry "Speaker planning" below "Session planning" in
  `admin.component.ts`.
- The admin speaker editor (`speaker-edit.component.*`): a read-only checklist card, **Mark time confirmed**
  per session, and Back to Speaker planning when opened from there (as Session planning does with
  `returnTo`).

## 5. `/speakers` clean-up

- Remove the Tables view and its sorting code from `speakers.component.*` and
  `speaker-management.component.*`.
- Add a "Speaker planning" link to the admin management toolbar.

## 6. Docs and checks

- README: describe the speaker checklist under "Inviting speakers", Speaker planning, and the new
  `timeConfirmations` rules deploy.
- Run `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`.
- Check the speaker's page and Speaker planning with `npm start` at phone and desktop widths. Saves and
  confirmations go through the server, so try them against the Realtime Database emulator
  (`FIREBASE_DATABASE_EMULATOR_HOST`), never against the live data.

## Follow-ups (not in this PR)

- Slides link becomes a required item from 5 days before the event.
- Reminder emails to speakers who aren't ready.
- Autosave, if needed.
