# Speaker checklist: spec

Settled in a grilling session on 2026-12-07. Terms are defined in [GLOSSARY.md](../../GLOSSARY.md).

## Problem

A speaker's link opens one long page: the share kit, then the profile form, then a form for each session.
Nothing on the page tells the speaker what's still missing, so organizers find out by reading every profile,
then chase speakers by email. Invited sessions start with a placeholder title that looks finished at a
glance. Speakers never commit to their time slot, so a schedule change can go unnoticed until the day.

## Goals

- A speaker can see at a glance what's left to do, and get to it in one click.
- Organizers can see, for every speaker, what the speaker still owes and what we still owe them.
- Each speaker confirms the time, room and length of each of their sessions, and has to confirm again if
  that slot changes.

## Non-goals

- Gating: finishing the checklist doesn't publish, notify or unlock anything. Organizers still publish by
  hand.
- Reminder emails to speakers who aren't ready (follow-up).
- Making the slides link required close to the event (follow-up, see below).
- Autosave.

## The speaker checklist

The checklist is worked out from **saved** data only. An item with unsaved changes in its form shows
"Not saved yet" and isn't counted as done.

### Profile (one group)

| Item         | Done when                                                                                       | Kind     |
| ------------ | ----------------------------------------------------------------------------------------------- | -------- |
| Headshot     | A photo is saved                                                                                | Required |
| Name         | A name is saved (always true for invited speakers; shown ticked so they can check the spelling) | Required |
| Bio          | The bio isn't empty                                                                             | Required |
| Social links | At least one of website, LinkedIn, X, Bluesky or Mastodon is saved                              | Required |

Company stays optional and isn't on the checklist. There's no minimum bio length.

### Each session (one group per session)

| Item              | Done when                                                                             | Kind                                       |
| ----------------- | ------------------------------------------------------------------------------------- | ------------------------------------------ |
| Title             | The title isn't empty and isn't the session's placeholder title                       | Required                                   |
| Description       | The description isn't empty                                                           | Required                                   |
| Time confirmation | This speaker's confirmation matches the session's current start time, room and length | Required, only when shown (below)          |
| Slides link       | A slides link is saved                                                                | Later item, in an "Around your talk" group |

Title and description belong to the session, so on a co-presented session they count as done for every
presenter once anyone fills them in. The time confirmation is personal: each presenter confirms for
themselves, and the session group shows each co-presenter's state ("You've confirmed · Alex hasn't yet").

**Ready** means every required item is done. Later items never count against it, so a speaker who has done
everything else sees "You're all set".

### When the time confirmation is shown

Only when all of these are true:

- **Show the schedule** is on (Site settings).
- The session is published.
- The session has a start time and a room.

Before that, the session's "When and where" says, as it does today, that we'll let them know.

### What a speaker confirms

The confirmation reads, for example:

> **Thursday, Oct 8 · 10:00–10:50 AM · Room A.** I'll be in the room 10 minutes early to set up, and I'll
> finish by 10:50.

The end time is the session's current end, which already allows for the Travel time setting. "10 minutes
early" is fixed text, not a setting.

A confirmation records the start time, room and length (`blocks`) the speaker agreed to. It no longer
counts once an organizer changes any of those three: the checklist item says "Your time changed since you
confirmed it", and the talk's time slot asks them to confirm the new time. It does **not** reset when only the end time moves because Travel time changed or a
neighbouring session moved: the page always shows the current end time, so the speaker sees it. See
[ADR 0002](../adr/0002-time-confirmation-records-the-slot.md).

Organizers can also mark a speaker's time as confirmed from the admin speaker editor (for a speaker who
replied by email). Every confirmation, by a speaker or an admin, is in the edit log and in the History
card. A reset isn't logged separately, because the session's own time change already is.

Confirmations are readable by anyone in the database, like the schedule they describe. No public page
shows them, and the only thing they add to the public schedule is whether and when a speaker confirmed.
This lets a speaker's page show co-presenters' confirmations without a server route of its own. Only
admins can write them directly; speakers confirm through the server.

## The speaker's page

Behind the speaker link, one page, top to bottom:

1. **Checklist card**: "4 of 7 done" (or "You're all set"), then a Profile group and one group per
   session, each item a row with a done/not-done mark. Clicking a row scrolls to the field and focuses
   it. Later items sit in an "Around your talk" group below, visibly separate.
2. **Profile** form, with its own Save button (as today).
3. **Each session**: its form with its own Save button, its "When and where", and its time confirmation
   when shown.
4. **Share your session** kit, moved below the forms, since it matters only once the speaker is published.

Saves stay explicit: the profile and each session have their own Save button, as today. On phones, a
sticky "You have unsaved changes · Save" bar keeps the save in reach. Leaving with unsaved changes still
asks first (`warnOnPageUnload`).

The locks stay as they are: the bio, a session's title and its slides link lock 1 day after the talk. A
locked item that's done stays ticked. A locked item that isn't done says to email info@devfest.mn.

Built mobile-first and checked for accessibility (keyboard, focus, contrast, screen reader names for the
done/not-done marks), with copy reviewed for plain, direct language like the rest of the site.

## Speaker planning (admin)

A new admin page at `/admin/speakers`, listed as **Speaker planning** directly below Session planning in
the Program group of the admin nav. It mirrors Session planning:

- **Count tiles** for each open item across all speakers, e.g. "Need a photo 4 · Time not confirmed 3 ·
  Unpublished 6". Clicking a tile filters the table to those speakers.
- **Filter chips** (All, Ready, Not ready, Unpublished) and a search box.
- **A table**, one row per speaker: photo thumbnail, name, sessions, **Speaker to do** (their open required
  items), **Organizers to do** (publish the speaker, email the speaker link if it was never sent), time
  confirmed (per session), last edited, and the speaker link.
- Clicking a speaker opens the admin speaker editor, whose Back button returns to Speaker planning.

The admin speaker editor shows the same checklist (read-only), plus **Mark time confirmed** on each session
that has a time confirmation to give.

### Changes to `/speakers`

- The **Tables** view is removed. Speaker planning replaces it.
- Admins keep the Add and Invite buttons and the published/unpublished filters, and see a link to Speaker
  planning.

## One set of rules

The checklist rules live in one module, used by the speaker's page, the admin speaker editor, Speaker
planning, and Session planning's own to-do list (for title and description), so a speaker and an
organizer never disagree about what's missing.

## Follow-ups

- **Slides become required near the event.** From 5 days before the event date (Minneapolis time), the
  slides link becomes a required item: it moves out of "Around your talk", shows as missing when empty,
  and counts against Ready. The rule needs the event date and the current time from `serverAgreedClock`,
  so the server and browser agree.
- Reminder emails from Speaker planning to speakers who aren't ready.
- Autosave, if speakers still lose edits with the sticky save bar.
