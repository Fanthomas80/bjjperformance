# Test checklist

## Automated

| Check | Command | Covers |
|---|---|---|
| Logic unit tests | `npm test` | Date and number parsing, HIIT phase maths after long suspensions, template structure (21 days, taper volume −30–40%, aerobic replacement), reschedule and substitution logic, Epley, volume, PRs, every progression rule, skipped-exercise progress, backup validation (bad formats, newer schema, out-of-range values, prototype pollution, orphan sets), CSV escaping and formula neutralisation |
| Browser smoke test | `python -m http.server 8765 --bind 127.0.0.1` then `node --experimental-websocket tools/e2e-smoke.mjs ./e2e-out` | Starting a workout, logging and auto-filling sets, invalid-input flagging, persistence across navigation and reload, skip and substitute, rest/HIIT/workout timers, finishing a workout, calendar status and rescheduling, progress filters, backup round trip (merge and replace), light theme, service-worker caching, **offline reload**, and zero console errors |

## Manual checks on iPhone (Safari)

### Install and offline
- [ ] The URL opens in Safari. The header shows "Offline ready" within a few seconds.
- [ ] Share → Add to Home Screen. The icon looks right and the app opens full screen with the dark status bar.
- [ ] Turn on airplane mode, force-quit the app and reopen it. All five screens load.
- [ ] The safe areas are respected: nothing sits under the notch or the home indicator, in portrait and landscape.

### Today
- [ ] The date, week (1–3) and day (1–21) are correct for the start date.
- [ ] Start workout. The elapsed timer runs.
- [ ] Enter weight with a comma (`62,5`). It is accepted and saved.
- [ ] Enter `abc`. The field turns red and nothing is saved.
- [ ] Tick a set. The row turns green, the progress % updates, the rest bar starts, and an Undo toast appears.
- [ ] Undo restores the previous values and cancels the rest timer.
- [ ] Tick set 2 with weight left empty. It copies set 1's weight. Empty reps take the target.
- [ ] Untick a completed set, edit it and tick it again. The change is saved.
- [ ] Add a note to a set, switch screens and come back. The note is still there.
- [ ] Force-quit mid-workout and reopen. All values remain, and the timer shows the correct elapsed time.
- [ ] Substitute an exercise. Completed sets keep the old exercise in history.
- [ ] Skip an exercise. The completion % ignores it.
- [ ] Flag pain. The next week's suggestion for that exercise does not increase.
- [ ] Finish the workout. Notes and flags are saved, and the status shows "Completed".
- [ ] A suggestion only fills weights after tapping "Use … for empty sets".

### Program
- [ ] The calendar runs Sunday to Saturday, with today ringed.
- [ ] A completed day is green, a past day without a workout shows dashed red ("Missed"), and rest days are plain.
- [ ] A missed workout is never shown as completed.
- [ ] Open a future day and swap an exercise. The future plan changes and past logs do not.
- [ ] Reschedule a workout onto a rest day. It shows ↻, and "Reset date" restores it.
- [ ] Change the start date to a Wednesday. It moves to that week's Sunday.
- [ ] Create a new block. It becomes the active block, and the old block stays selectable.

### Timer
- [ ] Each rest preset (30/60/90/120/180) and a custom 1:30 run. +15 s works.
- [ ] Lock the phone during a 60 s rest and unlock after 90 s. The display shows "Rest complete" (no beep is expected while the phone was locked).
- [ ] Run HIIT with 10 s work and 10 s recovery. Phase labels, round count and total remaining are correct, and beeps play while the app is open.
- [ ] Workout timer: pause for 1 minute and resume. Elapsed time excludes the pause.
- [ ] Workout timer at 55 min shows a warning (amber). At 60 min a sticky in-app alert appears (red). To test quickly, temporarily edit the thresholds in `js/timer-engine.js`.

### Progress
- [ ] Volume equals the sum of weight × reps over completed weighted sets only.
- [ ] Log body weight. The chart updates and today's entry also updates the profile.
- [ ] Choosing an exercise shows the top weight and e1RM chart, plus a table.
- [ ] The block, week and exercise filters change the tiles and history.
- [ ] Tapping a history entry opens that workout log.

### Settings and data
- [ ] Export the JSON backup. The share sheet opens, Save to Files works, and "Last backup" updates.
- [ ] Export CSV. The file opens in Numbers or Excel with correct columns.
- [ ] Import the same backup in **Merge** mode. Nothing is duplicated.
- [ ] Import in **Replace** mode. You must type REPLACE, and the data matches the backup.
- [ ] Import a corrupted or edited JSON file. It is rejected with reasons and nothing changes.
- [ ] Delete all data. You must type DELETE, after which a fresh block is created.
- [ ] Switch to the light theme, then lb units. Displays convert, and the kg values are stored unchanged.
- [ ] The status section shows version, offline, database and last backup.

### Updates
- [ ] Bump `VERSION` in `sw.js` and `js/version.js`, then deploy. The "new version" banner appears, Update reloads, and all data remains.

### Accessibility
- [ ] VoiceOver reads the set rows ("Back Squat, set 1"), the checkboxes and the tab bar.
- [ ] With an external keyboard, Tab reaches every control and the focus ring is visible.
- [ ] Every touch target is at least 44 × 44 pt.
