# A time confirmation records the slot it was given for

A speaker's time confirmation stores the start time, room and length they agreed to, not a yes/no flag. It
counts only while those still match the session, so a speaker an organizer reschedules is asked to confirm
again, and nobody has to remember to clear a flag. The end time is deliberately left out: it moves whenever
the Travel time setting or a neighbouring session changes, and resetting every speaker's confirmation for a
five-minute shift would make the confirmation meaningless. The page always shows the current end time
instead.

## Considered options

- **A yes/no flag, cleared by the session editor when the time changes.** Easy to miss: every place that
  changes a session's time (the editor, the schedule grid, scripts, the Firebase console) would have to
  remember to clear it.
- **Store the end time too.** Exact, but changing Travel time would undo every confirmation at once.
