# DevFestMN

This is the website for [DevFestMN](https://devfest.mn), the annual Twin Cities developer conference run by
GDG Twin Cities. The site is how attendees, speakers, and sponsors find and take part in the event:

- **Attendees** see the date, venue, schedule, and speakers, and buy tickets through Eventbrite.
- **Speakers** read the call for papers and submit sessions.
- **Sponsors** learn about sponsorship and see who already supports the event.
- **Organizers** use the admin pages to manage speakers, sessions, and the schedule, and to track ticket sales.

Follow DevFestMN on [Bluesky](https://bsky.app/profile/devfestmn.bsky.social) and
[Mastodon](https://developers.live/@devfestmn).

**Lead maintainer:** [Stephen Fluin](https://github.com/StephenFluin)
([Mastodon](https://developers.live/@StephenFluin)). Questions about the event go to
[info@devfest.mn](mailto:info@devfest.mn).

## Quick start

```bash
npm install
npm start
```

Then open http://localhost:4200/. The app reloads automatically when you change a source file.

There's one Firebase project per year and no separate development database, so the app you run locally reads
and writes the live site's data. Signed in as an admin, a save on your machine is a save on the live
site. On `main` that's the 2027 site, https://2027.devfest.mn; on the `2026` branch it's https://devfest.mn.

## Contributing

Every change reaches `main` through a pull request, reviewed by the other active developer. Today that's
[Stephen Fluin](https://github.com/StephenFluin) and [Lloyd Lentz](https://github.com/lloydlentz).

1. Start from an up-to-date `main`: `git fetch`, then create a branch from `origin/main`. Run `npm ci` so
   `node_modules` matches the lockfile; when it's behind, the tests fail with "vitest not found" or "a DOM
   environment is required".
2. Make your changes, and check anything visible with `npm start` at both phone and desktop widths. Some
   pages, such as the schedule, have a separate phone layout.
3. Run what CI runs (see [Tests and CI](#tests-and-ci)), and `npm run format` to fix formatting:

   ```bash
   npm run lint && npm run format:check && npm test -- --watch=false && npm run build
   ```

4. Commit with a [Conventional Commits](https://www.conventionalcommits.org) message with a scope, such as
   `feat(schedule): …` or `fix(admin): …`, saying what changed for the people using the site.
5. Push and open a pull request against `main`, titled the same way. Say in the description what changed,
   why, and how you tested it. Assign it to the other developer: Lloyd's pull requests go to Stephen, and
   Stephen's go to Lloyd.

   ```bash
   gh pr create --base main --assignee StephenFluin   # or lloydlentz
   ```

6. Once it's approved and merged, https://2027.devfest.mn deploys automatically. There's no staging site, so
   once 2027 launches on https://devfest.mn, `main` is production.

### Tests and CI

Unit tests are the `*.spec.ts` files next to the code they test, run by [Vitest](https://vitest.dev) through
the Angular CLI:

```bash
npm test
```

That watches for changes; add `-- --watch=false` to run once. The tests cover logic that doesn't need a
browser or the database, such as session end times, calendar files, campaign links and the UTM funnel. Add
a spec beside any new logic of that kind.

Every push and pull request is built by the [`devfest-mn` Buildkite
pipeline](https://buildkite.com/stephen-fluin/devfest-mn), which runs three steps in parallel: lint and
formatting, the unit tests, and a production build. On `main`, a fourth step then deploys the security rules (see
[How the site is built and deployed](#how-the-site-is-built-and-deployed)). The steps are in
`.buildkite/pipeline.yml`. The agents have no Java or Chrome, so they can't run the Firebase emulators or
browser tests.

### Things to know when changing the code

- **Server-side rendering.** Pages are rendered on the server first, then take over in the browser. Code
  that needs the browser (`document`, `window`, scrolling, event listeners) runs in `afterNextRender` or
  `afterRenderEffect`, with `DOCUMENT` injected. Anything that depends on the current time, such as
  whether the CFP is open, comes from `tickingClock` in `src/app/shared/server-clock.ts`, so the
  server and the browser render the same page.
- **Minneapolis time.** Every time on the site is Minneapolis time, whatever the time zone of the computer
  running the code. Use the helpers in `src/app/shared/event-data.ts`: `eventUtcOffset`,
  `centralUtcOffset`, and `withOffset` for session start times, since older sessions were saved without a
  time zone.
- **Published or not.** Admins see unpublished speakers and sessions; everyone else sees only published
  ones. The database rules enforce it: a public read of either list must ask for only published ones, as
  `DataService` and `publishedItems()` on the server do. Speaker links get their unpublished data from the
  server. In components, public pages read `publishedSchedule()`, while `schedule()` includes unpublished
  sessions for admin views.
- **Where settings live.** What's fixed for the year (Firebase config, venue, Eventbrite event)
  is in `src/environments/environment.ts`, whose top comment says why each stays there (see
  [Yearly updates](#yearly-updates)). What admins change during the year (the event date, the call for speakers, ticket
  sales, volunteer and survey links, the schedule, the Sponsor link, travel time) is set on the admin's Site
  settings page and stored in the database at `devfest<year>/settings`.
- **Comments and copy.** Comments explain why, in plain language, and exported functions and non-obvious
  members get doc comments. Text on the site is plain and direct, like the copy already there.

## How the site is built and deployed

The site is an Angular app with server-side rendering. Data such as sessions, speakers, and the schedule lives in
the Firebase Realtime Database, and speaker photos live in Firebase Storage.

It's served by **Firebase App Hosting** (backend `devfestmn-<year>-webapp`, configured in `firebase.json` and
`apphosting.yaml`), which rolls out a branch by itself when it changes, so there's no manual deploy step for
the website. Each year has its own Firebase project and backend:

- **`main`** is the 2027 site, at https://2027.devfest.mn until it launches on https://devfest.mn. The
  `devfestmn-2027-webapp` backend deploys every merge.
- **`2026`** is the DevFestMN 2026 site, live at https://devfest.mn and https://2026.devfest.mn. The
  `devfestmn-2026-webapp` backend deploys from this branch, so a fix to the live site is a PR into `2026`. The tag
  `2026-final` marks the site as it was when the branch was cut.

`node scripts/new-year.mts status --year <year>` shows which branch a year's backend deploys, its latest
rollouts, and the state of its domain.

App Hosting doesn't deploy the Database and Storage security rules (`database.rules.json` and `storage.rules`).
Buildkite does: after a merge to `main` passes its checks, the **Deploy rules** step runs
`scripts/deploy-rules.mts`, which deploys whichever rules differ from the live ones. So edit the rules in the
repository, not in the Firebase console, where the next merge would replace them. No key is stored: Google trusts that
one step, on `main` only, which `node scripts/new-year.mts ci` sets up.

The rules and the site go live separately, a few minutes apart and in either order. When a change needs both, make the
new rules work with the old code too, or expect errors in between.

To see whether the live rules match your checkout, without changing them (needs `gcloud auth login`):

```bash
node scripts/deploy-rules.mts --check
```

The `2026` branch has no such step. Deploy its rules by hand, from a checkout of that branch, after
`npx firebase login`:

```bash
npx firebase deploy --only database,storage
```

## Yearly updates

We keep the same codebase every year but move to a new Firebase project, served at
`https://<year>.devfest.mn` until it takes over https://devfest.mn. `scripts/new-year.mts` does most of it.
Each step prints what it would do until you add `--apply`, and skips what's already done, so it can be run
again after a problem.

### Start a new year

You need to be an owner of both years' projects and of `fluindotio` (which holds the devfest.mn DNS), signed
in with `gcloud auth login` and `npx firebase login`. The examples set up 2028.

1. **Freeze last year.** Tag `main` as `2027-final`, cut the branch `2027` from it, and push both. Then have
   last year's backend deploy that branch, so changes to `main` stop reaching the live site:

   ```bash
   node scripts/new-year.mts backend --year 2027 --branch 2027 --apply
   ```

2. **Create the project** `devfestmn-2028` in the [Firebase console](https://console.firebase.google.com), and
   put it on the Blaze plan. Then set up its database, storage, sign-in, security rules, and first admin (you):

   ```bash
   node scripts/new-year.mts project --year 2028 --apply
   ```

3. **Point the code at it.** This edits the config files and adds last year's ticket sales to
   `data/burndown-history.json`. Review the changes, and get them ready to merge into `main`:

   ```bash
   node scripts/new-year.mts code --year 2028 --apply
   ```

4. **Create the backend**, which deploys `main`. The first run prints a link to authorize GitHub, which has to
   be done by a person in a browser. Open it, then run the same command again:

   ```bash
   node scripts/new-year.mts backend --year 2028 --apply
   ```

5. **Copy the secrets** (Eventbrite and Resend) from last year's project. Deploys fail without them:

   ```bash
   node scripts/new-year.mts secrets --year 2028 --apply
   ```

6. **Let Buildkite deploy the security rules** when `main` changes. Do this before step 8, or its **Deploy rules**
   step fails:

   ```bash
   node scripts/new-year.mts ci --year 2028 --apply
   ```

7. **Connect `2028.devfest.mn`** and add its DNS records:

   ```bash
   node scripts/new-year.mts domain --year 2028 --apply
   ```

8. **Merge the changes from step 3** into `main`, which deploys the site. Check on it, and the domain, with:

   ```bash
   node scripts/new-year.mts status --year 2028
   ```

9. **Set up the year** on the admin's Site settings page (see
   [Site settings through the year](#site-settings-through-the-year)), starting with the event date. A new year
   starts with the date to be announced, the preview banner on, ticket sales off, the call for speakers
   unannounced, volunteer sign-ups closed, no survey link, the schedule hidden, and the Sponsor
   link on. Add the other organizers on the Admins page.

10. **Turn on error reporting**: open Crashlytics for the web app in the Firebase console, and finish its setup.
    Until then, errors in visitors' browsers aren't recorded.

Some things can't be scripted, because they need deciding first:

- The venue, parking, and rooms in `src/environments/environment.ts`.
- `eventbriteEventId` in the same file, once the Eventbrite event exists. Until then, leave ticket sales off;
  promo codes and the ticket burndown say there's no event yet.
- `sponsorPacket` in the same file, once there's a new information sheet in `src/a/`. The Sponsors page leaves
  out the download until then.
- The share image, which has the date drawn on it. Run this whenever the date changes, and commit the result:

  ```bash
  scripts/og-image.sh 'Saturday, December 4th, 2027'
  ```

- The topics on the home page and the call for speakers page, which describe the year's program.

If you copy speakers or sessions over from an older year (before the **Published** flag), run
`node scripts/publish-flag.mts --flags --sessions --year <year>` to see what it would change, then again with
`--apply`. It renames speakers' old `confirmed` flag to `published`, publishes sessions saved before the flag
existed, and gives each speaker without a session an unpublished "<Name>'s session".

### Launch it on devfest.mn

1. Point last year's archive at its own subdomain (see [Archiving a past year](#archiving-a-past-year)).
2. Switch the site's own address over, which updates links, the sitemap, and emails, and merge it:

   ```bash
   node scripts/new-year.mts code --year 2028 --site https://devfest.mn --apply
   ```

3. In the Firebase console, remove `devfest.mn` from last year's App Hosting backend and add it to the new
   one, then replace its `fah-claim` TXT record in the `devfest-mn` DNS zone (project `fluindotio`) with the one
   the console gives. Leave the zone's other records alone: they run email. The script won't touch
   `devfest.mn` itself, so this can't happen by accident.
4. Switch off the preview banner in Site settings.

## Archiving a past year

Each past year stays online at `https://<year>.devfest.mn` (for example the `2025` branch and `2025-final` tag).
Before the new year launches on https://devfest.mn, update the archive so search engines don't mix the two:

- In the archive's `src/environments/environment.ts`, set `siteUrl` to `https://<year>.devfest.mn` and `year`
  to the archived year. Canonical links, `og:url`, and `sitemap.xml` are all built from `siteUrl`, so pages
  then point at the archive instead of claiming to be the current site.
- Check that canonical links are absolute URLs on the subdomain, e.g. `https://2025.devfest.mn/speakers/…`,
  not relative paths like `/2025/speakers/…` or `https://devfest.mn/…`.
- Spot-check the deployed archive with `curl -s https://<year>.devfest.mn/sitemap.xml` and the canonical tag on
  a speaker page.

If this is skipped, Google finds last year's speaker and session URLs on devfest.mn, where they don't exist, and
reports them as duplicates in Search Console. (The current site now answers those with a 404, but the archive's
links should still be fixed.)

Each archive lives on a `<year>` branch, cut from that year's `<year>-final` tag, and deploys to that year's
Firebase project. Commit fixes to the branch, push it, then deploy:

- **2025 and later (App Hosting):** roll out the branch to the year's backend, e.g.

  ```bash
  npx firebase apphosting:rollouts:create devfest-mn --git-branch 2025 --project devfestmn-2025
  ```

- **2024 (static Firebase Hosting):** install with Yarn (`yarn install --frozen-lockfile`), run `npx ng build`,
  then from the branch checkout run `npx firebase deploy --only hosting --project devfestmn-2024`.

## Photo gallery

Gallery photos go in `src/a/images/gallery/<year>/`. Before adding them, compress each photo to 50% quality
and resize it to fit within 1024x768 while keeping the aspect ratio. This command does that for every image
under the current directory and keeps a `.original` backup of each one (it needs ImageMagick):

```bash
find . -type f \( -iname "*.jpg" -o -iname "*.jpeg" -o -iname "*.png" -o -iname "*.gif" -o -iname "*.webp" \) -exec sh -c '
    echo "Processing: $1"
    # Create backup with .original extension if it doesn'\''t exist
    if [ ! -f "$1.original" ]; then
        cp "$1" "$1.original"
        echo "Created backup: $1.original"
    fi

    # Compress and resize the image
    convert "$1" -quality 50 -resize "1024x768>" "$1.compressed"

    # Replace original with compressed version
    mv "$1.compressed" "$1"

    echo "Compressed: $1"
    echo "---"
' _ {} \;
```

Then generate the small WebP previews the gallery grid uses (existing ones are skipped):

```bash
scripts/gallery-thumbnails.sh
```

## Ticket burndown

The admin burndown page (`/admin/burndown`) charts ticket sales over time. It reads anonymous order data
(day, time, tickets, price, and the Eventbrite affiliate code the order was placed with) from
`burndown/<year>` in the Realtime Database, plus promo code usage under `burndown/<year>/discounts`.

"Update from Eventbrite" (on the burndown and Campaigns pages) rewrites the current year only. It uses the
`eventbriteToken` App Hosting secret in production, or `EVENTBRITE_TOKEN` in a local `.env` file during
development.

Past years are kept in `data/burndown-history.json`. When the site moves to a new Firebase project, copy the
current year into that file and load it into the new project:

```bash
npx firebase database:update /burndown data/burndown-history.json --project <new-project>
```

## Selling tickets with Stripe

The site can sell tickets itself in place of Eventbrite's widget. "Sell tickets with" on the admin Site
settings page switches between the two, for everyone, right away; it stays on Eventbrite until someone
switches it.

How an order goes:

1. The buyer picks tickets in the form on `/tickets` or the home page. Ticket types and prices are
   `ticketTypes` in `src/environments/environment.ts`, including early prices that end on a set day.
2. The server (`src/stripe-routes.ts`) works out today's prices and creates a
   [Stripe Checkout](https://docs.stripe.com/payments/checkout) session. The buyer pays on Stripe's page, so
   card details never touch this site. Stripe's page also asks "How did you hear about DevFestMN?" from a
   fixed list, and takes promo codes.
3. Stripe tells the server the order is paid, through the webhook `/api/stripe/webhook`. The server keeps the
   order at `orders/<year>/<Stripe session id>` (admins can read it, only the server can write it), and emails
   the buyer one check-in code and QR code link per ticket.
4. Stripe sends the buyer back to `/tickets/thanks`, which shows the same tickets.

Every order records where it came from, which Eventbrite orders mostly didn't:

- `source`: the campaign's code when the buyer arrived through a `/go/` link or UTM tags in the past 30 days,
  otherwise `ref-<site that linked here>`, otherwise `direct`. The burndown and Campaigns pages count Stripe
  orders by this, with no "Update from Eventbrite" step.
- `attribution`: the UTM tags, referring site, landing page, and visit id (so the order shows in the UTM
  funnel), plus where on the site checkout started. `form` is `home` or `tickets`, and `via` is `header` (the
  header's Tickets button), `home-hero` or `home-speakers` (the home page's buttons), the path of the page
  whose link they followed, `landed`, or `scrolled`.
- `heard`: their answer to "How did you hear about DevFestMN?".

### Setting it up

1. In Stripe, create a webhook endpoint for `/api/stripe/webhook` on the address in `siteUrl` (update it when `siteUrl` changes) with the events
   `checkout.session.completed` and `checkout.session.async_payment_succeeded`.
2. Store the secret key and the endpoint's signing secret, then uncomment the Stripe entries in
   `apphosting.yaml`:

   ```bash
   npx firebase apphosting:secrets:set stripeSecretKey
   ```

   ```bash
   npx firebase apphosting:secrets:set stripeWebhookSecret
   ```

3. Deploy the database rules, which add `orders` and the `ticketProvider` setting
   (`npx firebase deploy --only database`).
4. Start with Stripe's test keys (`sk_test_…`), switch Site settings to Stripe, and buy a ticket with the
   test card `4242 4242 4242 4242`. Test orders are kept with `live: false` and left out of the burndown.
   Then swap in the live keys.

Promo codes are Stripe promotion codes (Stripe dashboard → Product catalog → Coupons). A campaign link's
`promo` is applied by itself when Stripe has a code of that name. The "Create promo code" button on the
Campaigns page still creates the code in Eventbrite only.

Sales tax is not added unless `STRIPE_AUTOMATIC_TAX=true` is set, which needs
[Stripe Tax](https://docs.stripe.com/tax) set up on the account and a Minnesota registration. Eventbrite
collected tax on every 2026 ticket, so settle this before selling.

Not built yet: a check-in page for the door (the codes are on each order under `tickets`), comp tickets for
speakers and volunteers, and refunds from the admin pages (refund in the Stripe dashboard).

To try it locally, put `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and
`STRIPE_RETURN_BASE=http://localhost:4200` in `.env`, and forward webhooks with the Stripe CLI
(`stripe listen --forward-to localhost:4200/api/stripe/webhook`). Remember that the local app uses the live
database.

## UTM funnel

The admin UTM funnel page (`/admin/utm-funnel`) tables visits, engaged visits, ticket sales, and clicks through
to the session submission form by UTM source, medium, and campaign. A visit is credited to the last campaign
the visitor arrived from in the past 30 days (the same attribution passed to Eventbrite checkout), or to the linking site when there's no campaign.

The site records this itself rather than through Google Analytics. The browser sends small events to
`/api/visit` (`src/app/visit-tracker.ts`), and the server writes them to `analytics/<year>/sessions`
(`src/visit-analytics.ts`). Visits are anonymous: no IP address, user agent, or ID that links visits together
is stored.

Browsers can't write to `analytics`, so the server writes with its own identity, the App Hosting compute
service account. If visits don't show up after a deploy, check the server logs for permission errors and grant
that account (`firebase-app-hosting-compute@<project>.iam.gserviceaccount.com`) the **Firebase Realtime
Database Admin** role. Locally, events are dropped unless `FIREBASE_DATABASE_EMULATOR_HOST` points at the
Realtime Database emulator.

## Growing attendance

Most people who'd enjoy DevFestMN have never heard of it. The site has two loops for reaching them, both
measured in the admin so effort and money go where tickets come from.

### Campaigns: short links, QR codes and promo codes

The admin Campaigns page (`/admin/campaigns`) creates one short link per place the event is promoted: a
meetup listing, a partner company, a sponsor's newsletter, a poster, an ad. Pick a preset (it prefills the
UTM source and medium and says where to put the link), give it a name, and the page shows:

- `https://devfest.mn/go/<slug>`, which 302-redirects to the landing page tagged with `utm_source`,
  `utm_medium`, `utm_campaign` and `aff=<slug>`. The site remembers the campaign for 30 days (like the UTM
  funnel) and passes the slug to Eventbrite checkout as its **affiliate code**, so Eventbrite records which
  campaign each order came from, even on a later visit or another device.
- `https://devfest.mn/go/<slug>.png`, a printable QR code of the link, for posters, slides and flyers.
- Optionally a **promo code**: the server creates it in Eventbrite as a coded discount (percent off, with an
  optional number of uses) and the link pre-applies it in checkout. This is how partners, communities and
  companies get a deal of their own to pass along, and how you see how many used it.
- Visits, engaged visits and on-site sales (from the UTM funnel), plus tickets and revenue Eventbrite credits
  to the slug, and cost per ticket once spend is entered. Click **Update from Eventbrite** to refresh the
  Eventbrite numbers.

The page's **Word of mouth** table measures the two links the site hands out on its own: the share prompt
shown after someone buys a ticket (`utm_source=attendee`) and speakers' `/s/` links (`utm_source=speaker`).

Campaigns live in two halves under `marketing/<year>` in the Realtime Database: `links/<slug>` is public
(the server reads it to redirect) and holds only what the redirect needs; `campaigns/<slug>` is admin-only
(name, notes, spend, Eventbrite discount id). Deleting a campaign doesn't delete its promo code from
Eventbrite.

For paid campaigns, also set `adConversions.googleAds` in `src/environments/environment.ts` to the Google
Ads conversion id so completed orders are reported as conversions and Google Ads learns which clicks sold
tickets.

### Share prompts for attendees and speakers

When an Eventbrite order completes on the site, a **"You're in!"** panel offers ready-made posts for
LinkedIn, Bluesky and X, an email, a copy-to-clipboard version for Slack and Mastodon, and the day as a
calendar entry (`/calendar/devfestmn-<year>.ics`). Each post links back tagged with the network, so the
funnel shows which networks attendees' posts convert on.

Published speakers see a **Share your session** kit on their edit page (`/speaker-edit/<token>/edit`): their
share card, their `/s/<name>` link and a post per network. The same kit appears in the admin speaker editor,
with **Email their share kit**, which sends it to an invited speaker. The `/s/` link takes `?m=<network>`
so the funnel splits speaker traffic by network too.

Setup: deploy the database rules (`marketing` is new). Emailing share kits uses Resend, as described under
[Inviting speakers](#inviting-speakers-to-edit-their-own-profile).

## Announcing speakers

Speakers are added in the admin (`/admin/speakers/new/edit`) and only appear publicly once marked
**Published**. Each speaker page sets its own title, description (leading with the session), share image, and
`Person` structured data, and the home page lists published speakers as the event's `performer`s.

1. Mark speakers **Published** in the admin. Once at least one is, the site adds the Speakers nav link, the
   home page's speakers section, and `/speakers` plus every published speaker in `/sitemap.xml`, with no
   deploy. Publishing a speaker makes them public, so publish everyone together to announce the lineup at once.
2. Each published speaker's share image is a 1200x630 card (photo, name, company, session) rendered by the server
   at `/og/speakers/<key>.png` (`src/speaker-card.ts`). Nothing to generate: cards update when the speaker or
   their sessions are saved, since the image URL carries their `updatedAt`.
3. Give each speaker their short link, `https://devfest.mn/s/<name-slug>` (shown in the speaker editor). It
   302-redirects to their page with `utm_source=speaker&utm_medium=social&utm_campaign=speaker_<name-slug>`, so
   the UTM funnel shows which speakers drive visits, ticket sales, and CFP clicks.
4. In Google Search Console, submit `https://devfest.mn/sitemap.xml` (it replaces `sitemap.txt`, which still
   works) and request indexing for the new speaker pages. Each page's `lastmod` is when it was last saved in
   the admin.

Sessions have the same **Published** checkbox (in the session editor). Unpublished sessions are left out of the
schedule, session pages, speaker pages, share cards, calendar files, the sitemap and `llms.txt`. New sessions start
unpublished.

The public lists (`/speakers`, `/schedule` and `/sessions`) show admins exactly what visitors see; everything is
managed in the admin, on **Speakers**, **Sessions** and **Schedule**. An admin can still open an unpublished
speaker's or session's own page as a preview, marked **Not published**. The database rules keep unpublished sessions and speakers to admins, and to anyone holding the speaker's
link.

### Markdown for AI assistants (llms.txt)

AI assistants and other tools that read text rather than pages get the event as Markdown, built by the server
on each request from the same public data as the site (`src/llms-routes.ts`, written by
`src/app/shared/llms.ts`):

- `https://devfest.mn/llms.txt` is the index, in the [llms.txt](https://llmstxt.org) format: what the event
  is, the pages that are switched on, and a link to every published session and speaker.
- Every published speaker and session has a Markdown copy at its page's address plus `.md`, such as
  `/speakers/<key>/<name-slug>.md` and `/schedule/<key>/<title-slug>.md`.

Only what's live appears, with nothing to turn on: unpublished speakers and sessions are left out (their `.md`
addresses answer 404), times and rooms appear once the schedule is announced, and the Tickets, Schedule, Call
for speakers, and Sponsors links follow their Site settings switches. A change in the admin shows up within a
few minutes.

Pages say where these are in their `<head>`: every page has a `<link rel="alternate" type="text/markdown">` to
`/llms.txt` (in `src/index.html`), and speaker and session pages add one to their own Markdown copy
(`OurMeta.setMarkdown`). The `.md` responses name their page as canonical in a `Link` header, so search engines
index the page and not the copy.

### Site settings through the year

**Event date**, on the admin's Site settings page, is the day of the conference
(`devfest<year>/settings/eventDate`). The whole site follows it: pages, calendar files, emails, data for search
engines, and when tickets and volunteer sign-ups stop. Until it's set, the site says the date is to be announced,
and new sessions are put on the first Saturday in December (`src/app/shared/event-date.ts`). Changing it doesn't
move sessions that already have a time; Site settings says how many are left on another day. The share image needs
redrawing too (see [Yearly updates](#yearly-updates)).

The admin's Site settings page (`/admin/settings`) holds what changes during the year, with no deploy. Each
setting is stored at `devfest<year>/settings/<name>` (anyone can read them, only admins can write them), so the
page needs the database rules deployed (see
[How the site is built and deployed](#how-the-site-is-built-and-deployed)) once per year's project. Until a
setting is saved it has its new-year default.

- **Call for speakers** (`cfpOpens`, `cfpCloses`): the open and close dates. The call for speakers shows while the close date is set and hasn't passed, until 11:59pm Central on that day,
  then closes by itself. Leave the close date empty until the year's call for speakers is announced. People
  submit sessions on the site (see [Managing the call for speakers](#managing-the-call-for-speakers)).
- **Volunteer sign-ups** (`volunteerSignUpsOpen`): links the site to `/volunteer` (see
  [Managing volunteers](#managing-volunteers)). While it's off, the site says sign-ups are coming soon.
- **Directions and venue details** (`venueDetailsFrom`): the day the home page starts showing the map, parking, and
  how to find the rooms. Until it's set, that's the Monday of the event's week
  (`src/app/shared/venue-details.ts`). The venue's name and map link are at the top of the page all year.
- **Attendee survey** (`surveyLink`): linked from the home page's day-of details.

The schedule, Sponsor link, ticket sales and travel time are covered below.

### What appears by itself

The admin menu leaves out pages until there's something to see on them. They still open for anyone with the
address. The rules are in `src/app/admin/page-stages.ts`:

- **Ticket sales**: once `eventbriteEventId` is set, or while the site sells tickets through Stripe. `/admin`
  opens on it until the event, and otherwise on Site settings.
- **Proposals**: once the call for speakers has a close date.
- **Campaigns** and **UTM funnel**: while ticket sales are on.
- **Rooms**, **Schedule** and the **View schedule** link: once there's a session, published or not.
- **Feedback** and **Session scores**: from the event day on.

### Arranging the schedule

Admins lay out the day on **Schedule** (`/admin/schedule`), a grid of start times and rooms with the **Available
sessions** (those without a time or room yet) at the side. Every change saves right away and has an **Undo**.

- Drag a session into a slot, or back to Available sessions to take it off the schedule. Dropping it on another
  talk swaps the two; if it came from Available sessions, the talk it replaces goes there.
- On a phone or with a keyboard, use **Move** on the session, then choose the slot.
- Add a start time below the grid. Empty start times are remembered in that browser only; once a session is in
  one, every admin sees it. Rooms come from `/admin/rooms`.
- A session shows a warning when it overlaps another in its room, its speaker is also in another talk then, a
  session for everyone hides it, or it's on a different day from the event.

Drafts can be placed too, and stay off the public schedule until they're published.

### Announcing the schedule

The schedule is announced with the **Show the schedule** switch on the admin Site settings page
(`/admin/settings`), with no deploy. It takes effect for everyone right away, and can be switched back off. The
card also says how many published sessions still have no time or room.

Until it's on, the site has no Schedule link, and session pages, speakers' edit pages, calendar files, the
sitemap and the data for search engines leave out times and rooms. The switch doesn't hide the `/schedule` page
itself: anyone who knows the address sees every published session that has a time, which is what lets
organizers check the layout first. To keep a session's slot private until the announcement, leave the session
unpublished.

The switch is stored at `devfest<year>/settings/showSchedule` (anyone can read it, only admins can write it), so
it needs the database rules deployed (see
[How the site is built and deployed](#how-the-site-is-built-and-deployed)), once per year's project. Until they
are, or while the setting is unset, the schedule stays hidden.

### Getting the site ready for the day of the event

More switches on Site settings (`/admin/settings`) prepare the site for the day, also with no deploy.

**Show the preview banner** puts a line at the top of every page saying the site is a preview and details may
change, for a new year's site before it's announced. It's off until someone switches it on, which
`scripts/new-year.mts` does for a new project. It's stored at `devfest<year>/settings/showPreviewBanner`.

**Show the Sponsor link**: switch it off once it's too late to sponsor. The Sponsor link leaves the menu, the
home page stops saying sponsorships are available, and `/sponsors` leaves the sitemap. Sponsors' logos stay on
the home page, and the `/sponsors` page still opens for anyone with the address. It's on until someone switches
it off. It's stored beside the schedule's switch, at `devfest<year>/settings/showSponsor`, so it needs the same
database rules deployed.

**Sell tickets** works the same way, at `devfest<year>/settings/showRegister`: switch it off to stop selling
tickets before the event day ends. The Tickets link leaves the menu, the home page loses its ticket buttons and
Eventbrite checkout, speaker pages lose their ticket links, and the data for search engines stops offering
tickets. The `/tickets` page still opens for anyone with the address. It's on until someone switches it off, and
tickets stop by themselves after 11:59pm Minneapolis time on the event date either way.

### Travel time between talks

Site settings also has **Travel time**: how many minutes a talk ends before another talk that starts right as it
would end, in any room, so attendees have time to get there. Session pages, calendar files and the data for
search engines all use it. Breaks (sessions with no speakers, like registration and lunch) keep their times, and
a talk that runs into a break isn't shortened. It's 5 minutes until someone changes it, from 0 (no gap) to 30.
It's stored at `devfest<year>/settings/travelMinutes`, so it also needs the database rules deployed.

Two things happen by themselves, with nothing to switch:

- **Session reviews** open for each session the moment it starts (by its start time, so a session with no time
  can't be reviewed) and stay open. Sessions with no speakers, like registration and lunch, aren't reviewed. Signed-in attendees can then give up to three star ratings (speaker,
  content, and whether they'd recommend it) and a comment, from the session's page.
- **Venue, parking, and survey details** on the home page show by date, from the day before the event to a few
  days after (`src/app/shared/day-of.ts`).

Read reviews in the admin under **Feedback** (`/admin/reports`: every rating and comment, by session) and
**Session scores** (`/admin/session-report`: sessions ranked by their averages). A rating an attendee skipped or
cleared is left out of that average rather than counted as zero.

### Managing the call for speakers

Set a close date on Site settings (`/admin/settings`) to open the call for speakers. While it's open, people
submit sessions at `/speaker-cfp/submit`. It takes a Google sign-in, so they can come back to change or withdraw
what they sent until submissions close, and still read it afterwards. One person can have up to 5 sessions in at once, each with
up to 2 co-speakers. Nobody can see anyone else's. The form asks for a LinkedIn profile (or another one, for people not on LinkedIn), where they live,
and links to past talks and other work. Location and past work are for reviewers only, and never go on the site.

**Proposals** in the admin has three steps. Admins recommend, then one of them decides, then someone sends the emails:

1. **My review** (`/admin/proposals`): each admin marks proposals **Recommend accept**, **Maybe**, or **Recommend
   reject**, with an optional comment, and drags the first two groups into their own ranking. It shows only your
   own opinions, and decides nothing.
2. **Results** (`/admin/proposals/results`, or **View results**): everyone's reviews together, strongest first (by
   recommendations, then rankings). Here an admin makes the final decision:
   - **Accept** adds an unpublished speaker and session, copied from the proposal, and a private speaker link. A
     person's later proposals go to the same speaker, and so do those of someone already invited at that email.
     Co-speakers each get their own speaker and link.
   - **Waitlist** and **Reject** only record the decision.
   - Until the email goes out, a decision can change. Taking back an acceptance deletes the session it made, and
     the speakers it made if nothing else uses them.
3. **Send decisions** (`/admin/proposals/send`): read the exact emails, then send them. Each person gets one email
   about all their proposals, so it waits until every one of theirs is decided. After that the decision stays,
   except that a waitlisted proposal can still be accepted or rejected, which sends a second email. If sending
   fails partway, sending again skips anyone who already got theirs.

Accepted speakers answer **Yes, I'll be there** or **I can't make it** on their speaker link. Results shows the answers,
and the team is emailed when someone can't make it.

- The proposal as it was when decided is kept with the decision. Later edits don't change it, or the session.
- Submitters see **Accepted**, **Waitlisted**, or **Not selected** on `/speaker-cfp/submit` only once they've been emailed.
- They can withdraw until they've been told a final answer, even after submissions close.
- Admins can't review or decide on proposals they'd be a speaker on, and the page hides those reviews from them.
  They could still read them in the database.

Submissions go through the server (`src/proposal-routes.ts`), and so do decisions and their emails
(`src/decision-routes.ts`), which save with its own service account. So with `npm start` locally, they fail unless
`FIREBASE_DATABASE_EMULATOR_HOST` points at the Realtime Database emulator. The data lives under `devfest<year>`:
`proposals` (admins and each submitter, their own), and `proposalReviews`, `proposalDecisions`, and
`speakerResponses` (admins only). This needs the database rules deployed (see
[How the site is built and deployed](#how-the-site-is-built-and-deployed)).

### Managing volunteers

Open **Volunteers** at `/admin/volunteers`. Any admin can manage them. The words used here (Volunteer, Role,
Shift, Sign-up) are defined in [GLOSSARY.md](GLOSSARY.md), and why it works the way it does is in
[docs/volunteering-design.md](docs/volunteering-design.md).

- **Shifts** (`/admin/volunteers/shifts`): add the Roles you need people for (Check In, Clean Up, …), then each
  Role's Shifts: a day, start and end times in Minneapolis time, and how many people are needed. The day starts
  on the event date, but a Shift can be on any day (setup the night before, for example). Each Role has **Copy
  emails** for everyone on its Shifts. Changing a Shift's time warns you but keeps everyone on it; deleting a
  Shift or Role asks first and removes its sign-ups.
- **Schedule** (`/admin/volunteers/schedule`): every Shift in time order, grouped by day, with who's on it.
  Shifts still short of people are marked. Add someone by email and name (their phone is optional), or remove
  them. You're warned, but not stopped, when a Shift is full or the person is on another Shift at the same time.
  **Copy all emails** copies a comma-separated list ready to paste into Bcc. **Print** gives a day-of sign-in
  sheet, one page per day, with an Arrived box for each person and blank lines for open places.
- **Roster** (`/admin/volunteers/roster`): one row per volunteer with their contact details, Shifts, note and
  when they signed up, sortable by name or date, with **Copy all emails** and **Print**.

**Volunteers sign up themselves** at `/volunteer` once an admin switches on **Open volunteer sign-ups** on Site
settings (`/admin/settings`). It's off until someone switches it on, and sign-ups close by themselves after
11:59pm Minneapolis time on the event date. While it's on, the home page, the ticket page and the call for speakers
link to `/volunteer`, and it's in the sitemap. Anyone can see the Roles, their Shifts and how full each is ("2 of
4 filled"), but never who's on them. Signing up takes a Google sign-in. The first time, people give their name,
an optional phone and an optional note; after that, a Shift takes one tap. A Shift stops taking sign-ups when
it starts or is full, and nobody can take two Shifts that overlap. Volunteers see their own Shifts at the top
of the page, with links to add each to Google Calendar or Apple Calendar and Outlook, and can cancel until the
Shift starts. Someone an admin added by hand sees those Shifts as theirs when they sign in with that email.

Volunteers' sign-ups go through the server (`src/volunteer-routes.ts`), which checks all that and saves with
its own service account, because the database rules can't count sign-ups or compare times (see
[docs/adr/0001-volunteer-sign-ups-through-the-server.md](docs/adr/0001-volunteer-sign-ups-through-the-server.md)).
So with `npm start` locally, `/volunteer` shows the Shifts but can't load the counts or save a sign-up unless
`FIREBASE_DATABASE_EMULATOR_HOST` points at the Realtime Database emulator.

The data lives at `devfest<year>/volunteerRoles`, `volunteerShifts`, `volunteerSignups` and `volunteerProfiles`.
Anyone can read Roles and Shifts; only admins can read the sign-ups and profiles, and each volunteer their own
profile. Admins write it all from the admin. This needs the database rules deployed (see
[How the site is built and deployed](#how-the-site-is-built-and-deployed)). Those rules also remove the old
volunteer access list (`devfest<year>/volunteers` and `volunteerEmails`), which let volunteers edit the schedule;
its leftover data can be deleted by hand from the Firebase console.

### Managing sponsors

Open **Sponsors** at `/admin/sponsors` to add or edit a sponsor. Enter the sponsor name,
sponsorship level, and the destination URL for its logo. Upload a PNG, JPEG, or WebP smaller
than 5 MB, or enter the URL of an existing image. The home page groups visible logos by level.
New sponsors start hidden. To show or hide a sponsor, change **Visible on home page** and save.

Sponsor records live at `devfest<year>/sponsors` in the Realtime Database. The public reads only
visible records. Logo files use Firebase Storage's public image bucket, and uploads require the
same Firebase `admin` custom claim as admin speaker photo uploads.

The first 2026 rollout needs the Firebase rules and the existing sponsor records in place before
the app deploys. Follow the [sponsor admin installation note](docs/sponsor-admin-rollout.md).

### Inviting speakers to edit their own profile

On the admin **Speakers** page (`/admin/speakers`), click **Invite speaker** and enter a name and email. That creates an unpublished
speaker and emails them a private link, `https://devfest.mn/speaker-edit/<token>/edit`.
The token is random (not the speaker's database key, which is public), and anyone with the link can edit that
one speaker's name, bio, company, links, and photo, but can't publish, create, or delete speakers. The
speaker editor shows the link again, with an **Email it again** button, for invited speakers.

For a speaker created without an invite, open their admin editor, enter their email under **Links**,
and click **Create invite link**. This adds a private edit link to the existing speaker without changing
their profile or sessions. Copy the link or click **Email invite** to send it.

Inviting a speaker also creates an unpublished session for them, titled "<Name>'s session", for them to fill in. The
speaker editor's **Sessions** card lists their sessions and has **Add a session** for a speaker giving more than one.

Every speaker also gets a promo code when they're created, by invite or in the admin, for their audience: their
name in capitals (`JANE-DOE`), 20% off every ticket type, unlimited uses. Their `/s/` link pre-applies it, their share
kit mentions it, and the Campaigns page's **Word of mouth** table counts the uses after **Update from Eventbrite**. The
code stays the same if they're renamed, and deleting a speaker doesn't delete it from Eventbrite. If Eventbrite is
down the admin sees an alert, and saving the speaker in the admin tries again. For speakers from before codes existed:

```bash
node scripts/speaker-promo-codes.mts --apply
```

The speaker and session forms, for both admins and invited speakers, ask for confirmation before someone leaves with
unsaved changes (`src/app/shared/unsaved-changes.ts`). Add a form to this with the route's `canDeactivate` and
`warnOnPageUnload`.

Email goes through [Resend](https://resend.com) from the server (`src/mailer.ts`, behind a small `Mailer`
interface so the provider can be swapped). Setup, once:

- Verify the `devfest.mn` domain in Resend, so it can send as `MAIL_FROM` in `apphosting.yaml`.
- Store the API key as an App Hosting secret, and let the backend read it if the command doesn't offer to:

```bash
npx firebase apphosting:secrets:set resendApiKey
```

```bash
npx firebase apphosting:secrets:grantaccess resendApiKey --backend devfestmn-2027-webapp
```

Locally, emails are printed to the server log instead of sent, unless `.env` has `RESEND_API_KEY` (and
optionally `MAIL_FROM`). `MAIL_PROVIDER=console` or `MAIL_PROVIDER=resend` forces one or the other.

The edit page signs visitors in with Firebase **anonymous auth** and records a grant under `speakerGrants` so
their changes can be logged in `editLog`. Profile saves (`POST /api/speaker-edit/<token>/profile`), photo
uploads (`POST /api/speaker-edit/<token>/photo`), and session saves
(`POST /api/speaker-edit/<token>/sessions/<key>`) all go through the server, which checks the invite token and
writes with its App Hosting service account. This lets the server lock a speaker's **bio** and each session's
**title** and **slides link** starting 1 day after the talk concludes (admins can still edit them anytime), while leaving session
descriptions and other profile fields editable. So this needs:

- Anonymous sign-in, which `scripts/new-year.mts` turns on for each year's project.
- The database rules deployed (see [How the site is built and deployed](#how-the-site-is-built-and-deployed)).

For photo uploads, the App Hosting service account also needs permission to create objects in the Storage
bucket, which `scripts/new-year.mts` gives it. If uploads fail with a Storage 403 in the App Hosting logs, grant it:

```bash
gcloud storage buckets add-iam-policy-binding gs://devfestmn-2027.firebasestorage.app --member=serviceAccount:firebase-app-hosting-compute@devfestmn-2027.iam.gserviceaccount.com --role=roles/storage.objectCreator
```

Locally there are no Google credentials, so to try profile saves, session saves, or photo uploads, run the
server with `FIREBASE_DATABASE_EMULATOR_HOST` (and `FIREBASE_STORAGE_EMULATOR_HOST` for photos) pointing at
the emulators.

To revoke a link, delete its entry under `devfest<year>/speakerInvites` in the Realtime Database console;
subsequent server saves are rejected right away.

### The speaker checklist and the admin Speakers page

A speaker's link opens on their **speaker checklist**: how much is done, and a row per item that takes them
to its field. The words are defined in [GLOSSARY.md](GLOSSARY.md), and the decisions behind it are in
[docs/speaker-checklist/spec.md](docs/speaker-checklist/spec.md).

- **Profile:** headshot, name, bio, and at least one link (website, LinkedIn, X, Bluesky or Mastodon).
- **Each talk:** a title (the placeholder "<Name>'s session" doesn't count) and a description, shared by
  everyone presenting it.
- **Time slot:** once **Show the schedule** is on and a published talk has a time and a room, each speaker
  confirms they'll be there and finish on time. A confirmation is for the start time, room and length it was
  given, so moving the talk asks the speaker to confirm again; a different end time from Travel time doesn't
  ([ADR 0002](docs/adr/0002-time-confirmation-records-the-slot.md)).
- **Slides link:** shown under "Around your talk", but not required.

Items count as done once they're saved. A speaker with every required item done is **ready**; being ready
doesn't publish or unlock anything. On phones, a bar at the bottom saves everything that isn't saved yet.

Organizers see every speaker's checklist on **Speakers** (`/admin/speakers`): counts of what's
missing (click one to see those speakers), what each speaker still has to do, what we still owe them
(publishing them, creating or emailing their speaker link), whether they've confirmed their time, and their
speaker link to copy. The admin speaker editor shows the same checklist and has **Mark time confirmed** for a
speaker who confirmed some other way. Time confirmations show in the session's edit log.

Speakers confirm through the server (`POST /api/speaker-edit/<token>/sessions/<key>/confirm-time`), which
records the talk's current slot at `devfest<year>/timeConfirmations/<session>/<speaker>`. Anyone can read
these, like the schedule; only admins can write them from the browser. This needs the database rules
deployed (see [How the site is built and deployed](#how-the-site-is-built-and-deployed)).

### Edit log: who changed a speaker or session

Every change to a speaker or session is noted in the edit log: when, who, and each changed field's value before
and after. See all of it at `/admin/edit-log`, or one item's in the **History** card of its editor. It answers
"did the speaker fill in their profile, or did one of us?" and keeps the old text of a bio or description that
was overwritten, and everything a deleted speaker or session had.

"Who" is one of two things:

- **An admin**, by name and Google account, for a change made while signed in as one. That includes an admin
  who opens a speaker's edit link while signed in.
- **A speaker's edit link**, for a change made by someone holding that speaker's link and not signed in as an
  admin. That is normally the speaker, but anyone they (or we) gave the link to looks the same. The entry
  shows the start of the browser's anonymous user ID, so edits from the same browser can be told apart from
  another's, and the Google account if the person happened to be signed in with one.

How it works (`src/app/shared/edit-log.ts`, and `DataService.recordEdit`): right after a change is saved, the
browser that made it adds an entry under `devfest<year>/editLog`. The database rules (`editLog` in
`database.rules.json`) only accept an entry carrying the writer's own user ID, the server's time and, for an
admin, their own email; a speaker's link can only log changes as that speaker; and entries can't be edited or
deleted. Only admins can read the log. What isn't logged:

- Anything from before the edit log existed.
- Changes made outside the site: the scripts in `scripts/`, the Firebase console, the Firebase CLI.
- A save that changes nothing, and fields nobody edits (`updatedAt`, the rendered HTML, internal notes).
- A change whose log entry failed to save. Logging never blocks the edit itself, so until the rules are deployed
  edits work as before and simply aren't logged.

The log needs the database rules deployed (see
[How the site is built and deployed](#how-the-site-is-built-and-deployed)), once per year's project.
