# Volunteers sign up through the server, not by writing to the database

A Volunteer's Sign-up has to respect three rules: a Shift can't go over the number of Volunteers it needs,
a Volunteer can't take two Shifts that overlap, and a Shift can't be joined once it has started. Firebase
Realtime Database rules can't count children or compare one record's time window with another's, so
browsers can't be trusted to write Sign-ups directly the way they save agendas. Volunteers' Sign-ups go
through a server endpoint instead: the browser sends the signed-in user's ID token, the server checks the
three rules, and it writes with its own service account, which the database rules don't apply to. The rules
refuse every browser write to Sign-ups except an Admin's.

Admins still write Sign-ups directly, because they're allowed to overfill a Shift or double-book someone
who they know can manage it. The admin pages warn instead of refusing.

## Considered options

- **A counter kept in a transaction**, validated by the rules on each Sign-up. It can stop overfilling, but
  not overlaps or late sign-ups, and the rules it needs are hard to read and easy to get wrong.

## Consequences

- Off Google Cloud the server has no service account, so `npm start` on a laptop can show the sign-up page
  but can't save a Volunteer's Sign-up. The speaker edit endpoints have the same limit. Test sign-ups after
  deploying.
- The public page can't read Sign-ups (they hold Volunteers' names and contact details), so how full each
  Shift is comes from the server too.
