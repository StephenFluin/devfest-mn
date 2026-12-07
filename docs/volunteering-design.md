# Volunteering: design decisions

How volunteer sign-ups on devfest.mn were designed, and why. These decisions came out of a question-by-question
design review held before any code was written (December 2026). Organizers proposed the feature, and the
answers below are theirs. The terms (Volunteer, Role, Shift, Sign-up, Admin) are defined in
[GLOSSARY.md](../GLOSSARY.md), and the one hard-to-reverse technical choice has its own record,
[ADR 0001](adr/0001-volunteer-sign-ups-through-the-server.md). How to use the result is in the README, under
**Managing volunteers**.

The feature shipped in two pull requests: the admin side first, then the public sign-up page.

## The request

Volunteers should be able to sign up on the site. First comes a volunteer management section, where Admins
define the Roles volunteers are needed for (Check-in, Clean-up, and so on) and the times people can sign up
for. Admins need a roster of volunteers, a volunteer schedule, and an easy way to copy volunteers' emails to
write to them.

## What we found first

- **"Volunteer" already meant something else.** `/admin/volunteers` was an access list: an Admin added
  someone's Google email, and once they signed in they could edit any session in the schedule. Only the
  database rules used it.
- Public sign-up went through an external **SignUp.com** link (`environment.showVolunteer`), shown on the home
  page, the call for speakers and the ticket page ("Volunteer for a free ticket").
- Sign-in is Google only, and every time on the site is Minneapolis time.
- There's no development database, so local testing writes to the live site.

## Decisions

### What things are

1. **A Volunteer is someone on at least one Shift.** Being a Volunteer gives no access to edit the site. The
   old access list is removed; anyone who really needs to edit the schedule is made an Admin. _Why:_ only the
   rules used the list, and letting anyone signed up edit sessions would be a security hole.
2. **Role → Shift → Sign-up.** A Role is a kind of help with a name and short description ("Check-in: greet
   attendees and hand out badges"). A Shift is one Role in one time window with a number of people needed
   (Check-in, 7–9am, needs 4). A Sign-up is one Volunteer on one Shift. A Role can have many Shifts, each
   needing a different number of people.
3. **Shifts can be on any date and time**, in Minneapolis time, with the event date filled in by default.
   _Why:_ the setup crew works the night before.

### Signing up

4. **Volunteers sign in with Google.** _Why:_ the email is verified, volunteers can see and cancel their own
   Shifts, and there's no open form to attract spam or typo'd emails. Someone without a Google account emails
   the organizers instead.
5. **`/volunteer` replaces SignUp.com.** The existing links keep their places and point to it.
6. **Anyone can browse before signing in**: every Role, its description, the Shifts and how full they are.
   Sign-in is asked for only when someone picks a Shift. _Why:_ people decide whether to help after seeing
   what's needed, and asking for sign-in first loses them.
7. **The public sees counts only** ("2 of 4 filled"), never names. Names and emails are for Admins.
8. **The first Sign-up asks for details; later ones take one tap.** Name comes from Google and can be
   changed. **Phone is optional**, and so is a note ("I can only stay until noon"). Nothing else is collected:
   no T-shirt size, no emergency contact. Volunteers can change their details at any time.
9. **Volunteers can't double-book themselves or join a full Shift.** Admins adding someone by hand get a
   warning instead and can go ahead. _Why:_ Admins sometimes know better, for example that a Shift ends
   early. There's no waitlist.
10. **Volunteers can cancel until the Shift starts.** After that only Admins can change it. A cancelled place
    opens up straight away.
11. **Sign-ups an Admin adds by hand become the Volunteer's own** when they sign in with that Google-verified
    email. _Why:_ otherwise the same person would appear twice on the roster.
12. **No confirmation emails.** Instead, **Your shifts** on `/volunteer` lists a Volunteer's Shifts with
    add-to-calendar links. _Why:_ the calendar entry is the reminder people actually use, and copying emails
    covers anything else Admins need to send.
13. **A Site settings switch opens sign-ups**, like Sell tickets. While it's off, the page says sign-ups aren't
    open yet, but Volunteers still see their own Shifts and can cancel. Each Shift closes to sign-ups when it
    starts, and the whole page stops taking sign-ups after the event day. The links to `/volunteer` show only
    while sign-ups are open.

### Managing volunteers

14. **Every Admin manages volunteers** and sees phone numbers. There's no separate coordinator permission.
    _Why:_ there are a handful of Admins, already trusted with attendee data.
15. **One Volunteers item in the admin sidebar, with three tabs**: Shifts (Roles and their Shifts), Schedule
    and Roster.
16. **Copy emails for all Volunteers, each Role and each Shift**, as addresses separated by commas with
    duplicates removed, ready to paste into To or Bcc.
17. **The roster** has one row per Volunteer: name, email, phone, note, Shifts, and when they signed up. It
    sorts by name or sign-up date and prints. No CSV export.
18. **The schedule is a list, not a grid**: Shifts in time order, grouped by day, each with how full it is and
    who's on it, with Shifts still needing people highlighted. _Why:_ it reads well on a phone on the day, and
    a grid falls apart when Shifts have uneven times.
19. **Both pages print from the browser.** The schedule prints as a sheet for the day of the event: a block
    per Shift with each person's name and phone, a box to tick when they arrive, and a page per day. The
    roster prints as a plain table.
20. **Changing a Shift warns and removes nobody.** That covers moving its time or lowering the number needed
    below the people already on it. **Deleting a Shift or Role asks first**, saying how many people it affects,
    then removes their Sign-ups. The Admin then copies their emails to let them know.

### Where the rules are enforced

21. **Volunteers' sign-ups go through the server.** Three rules have to hold even against someone writing to
    the database directly: a Shift can't go over the number needed, a Volunteer can't overlap their own
    Shifts, and nobody can join a Shift once it has started. Firebase database rules can't count Sign-ups or
    compare times. So the browser sends the signed-in person's ID token, and the server checks the three rules
    and writes with its own service account. The alternative, a counter kept in a transaction, could enforce
    the number needed but not overlaps or start times. See
    [ADR 0001](adr/0001-volunteer-sign-ups-through-the-server.md).

### Out of scope

- Getting Volunteers their free ticket (an Admin does it by hand from the roster; it could later be automated
  the way `scripts/speaker-promo-codes.mts` does for speakers).
- Confirmation emails, waitlists, and CSV export.

## Settled while building it

These came up during the work rather than in the review.

- **Fill counts are worked out by the server when the page asks**, not stored in the database. Roles and
  Shifts are readable by anyone; Sign-ups and profiles stay readable only by Admins.
- **The server checks who's calling through the database itself.** It reads the caller's own profile with
  their ID token, and a rule lets a Google-verified email read only its own profile. If Firebase accepts the
  token, the email in it is genuine.
- **Two people taking a Shift's last place at the same moment.** Changes run one at a time on each server, but
  separate server instances could still let a Shift go one over. An Admin can sort that out on the Schedule
  tab.
- **The switch is called "Open volunteer sign-ups"** on Site settings, stored as `volunteerSignUpsOpen`, and it
  starts off in a new year's project.
- **Volunteer sign-ups can't be tested with `npm start`**, since the server has no service account off Google
  Cloud. They were tested against the Firebase emulators instead.
