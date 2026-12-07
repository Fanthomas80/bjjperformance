# BJJ Performance

An offline-first strength and conditioning tracker for a Brazilian Jiu-Jitsu athlete, built as an installable Progressive Web App for iPhone.

It ships with a preloaded **21-day Push/Pull block**: strength, hypertrophy, HIIT, power, grip and core, with sessions of 60 minutes or less and weeks starting on Sunday. You can create more blocks after it.

- **Private:** no backend, accounts, analytics, cookies or network calls. All data stays in the browser's IndexedDB on your device.
- **Offline:** after the first visit, every screen works without a connection.
- **Static:** plain HTML, CSS and JavaScript ES modules. There is no build step and no dependencies, so it runs on GitHub Pages as-is.

---

## Features

| Screen | What it does |
|---|---|
| **Today** | Date, week/day position, workout objective and estimated duration, completion %, start/finish, elapsed timer. Per exercise: prescription, rest, instructions, previous performance and a suggested load. Per set: weight, reps (or seconds, metres or minutes), RPE, a done checkbox and notes. Every input is auto-saved. Undo, add/remove sets, substitute or skip exercises, and flag pain or excessive fatigue. |
| **Program** | A Sunday–Saturday calendar for the 3 weeks. Today is highlighted, completed days are green, missed days are dashed red, and rest days are marked. Open any past or future day, reschedule it, swap exercises in the plan, change the start date, or create new blocks. |
| **Timer** | **Rest:** 30/60/90/120/180 s presets, a custom duration and ±15 s. **HIIT:** warm-up, work, recovery, rounds and cool-down, with the current phase, remaining rounds and total remaining time. **Workout:** elapsed time with pause/resume, a warning at 55 min and an alert at 60 min. |
| **Progress** | Completed workouts, program completion %, sessions, resistance volume (weight × reps), cardio minutes, bodyweight reps, carries, timed holds, body-weight trend, exercise weight and estimated-1RM charts, personal records and workout history. Filter by block, week and exercise. |
| **Settings** | Athlete profile, start date, kg/lb, default rest, auto rest timer, sound, dark/light theme, nutrition targets, exercise library, new block, JSON export/import (merge or replace), CSV export, delete all data, and app/offline/database/backup status. |

### Training intelligence (suggestions only)

- **Week 1:** RPE 7 (about 3 reps in reserve). Establish your working weights.
- **Week 2:** RPE 8 (about 2 RIR). Suggests +2.5% for upper body and +2.5–5% for lower body (5% only when last time felt at least 1 RPE easier than intended).
- **Week 3:** RPE 8. Hold the load or add a little. The final Push B and Pull B sessions cut sets by about 35%, and the final HIIT becomes Zone 2 aerobic work.
- An increase is suggested **only** if all prescribed sets were completed, every target was reached, RPE was recorded and within range, and no pain or excessive fatigue was flagged. Loads are rounded to the exercise's smallest increment.
- The app never changes a weight on its own. You apply a suggestion by tapping **Use … for empty sets**.
- Estimated 1RM uses Epley, `weight × (1 + reps / 30)`, and is labelled as an estimate.

---

## Install on iPhone

1. Open the app URL in **Safari** (for example `https://<user>.github.io/<repo>/`).
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. Open it once from the Home Screen while online. The header shows **Offline ready** when every file is cached.
4. After that, it works in airplane mode.

> **About iOS storage:** iOS can delete website data, for example after weeks without use, when the device is low on storage, or if you clear Safari's website data. The app asks for persistent storage, but iOS may not grant it. **Export a JSON backup regularly** (Settings → Export JSON backup → Save to Files).

> **About timers in the background:** timers are stored as absolute timestamps, so the displayed times are always correct when you return to the app. iOS suspends web apps in the background, though, so **beeps and alerts only fire while the app is open on screen.**

---

## Deploy to GitHub Pages

1. Create a repository and push **all files from this folder** (including `.nojekyll`).
2. In the repository, go to **Settings → Pages → Build and deployment**. Set Source to **Deploy from a branch**, choose `main` and `/ (root)`, and save.
3. After a minute the app is live at `https://<user>.github.io/<repo>/`.

Every path is relative, so the app works in a repository subfolder. It needs no build or configuration.

### Releasing an update

1. Change the code.
2. Bump the version **in both** `js/version.js` (`APP_VERSION`) and `sw.js` (`VERSION`).
3. If you added, renamed or removed a file, update the `ASSETS` list in `sw.js`.
4. Push. Open installs show an **Update** banner. Tapping it activates the new version and reloads. IndexedDB data is never touched by cache updates.

### Run locally

```bash
python -m http.server 8080      # then open http://localhost:8080/
```

Service workers need `http://localhost` or HTTPS. Opening the file directly (`file://`) does not work.

---

## Backup & restore

- **JSON backup** contains the schema version, app version, export timestamp, athlete profile, settings, exercises, program templates, training blocks (with reschedules and substitutions), workout sessions, individual sets, body-weight history, and a flat list of exercise substitutions.
- **Import** parses the file as JSON only and never executes it. It validates every record (types, ranges, dates and duplicates), strips prototype-polluting keys, drops orphaned sets with a warning, and writes everything in a **single transaction**: either everything is imported or nothing changes.
  - **Merge** adds new records and replaces existing ones only when the backup copy is newer (`updatedAt`).
  - **Replace** wipes the current data first. You must type `REPLACE` to confirm.
  - Backups from a newer schema are rejected.
- **CSV export** has one row per set: date, block, week, day, workout, exercise, set, weight, reps, seconds, distance, minutes, RPE, completed, estimated 1RM and notes. Cells that could be read as spreadsheet formulas are neutralised.
- On iPhone, exports open the **share sheet** (Save to Files or AirDrop). Other browsers download the file instead.

---

## Architecture

```
index.html              App shell, CSP, bottom navigation
manifest.webmanifest    PWA manifest (relative scope/start_url)
sw.js                   Versioned precache, cache-first shell, user-confirmed updates
css/app.css             Design tokens (CSS custom properties), components, light theme
js/app.js               Bootstrap, hash router, global rest bar + timer alerts, SW registration
js/db.js                Versioned IndexedDB wrapper + additive migrations
js/seed.js              First-run seed / non-destructive top-ups after updates
js/program-data.js      Exercise library + default 21-day template
js/program.js           Training blocks: dates, reschedules, substitutions
js/workout.js           Sessions & sets (actual training records)
js/progression.js       Load suggestions, previous-performance summaries
js/timer-engine.js      Absolute-timestamp rest / HIIT / workout timers, persisted
js/hiit.js              Pure interval math
js/progress-calc.js     Pure stats: volume, Epley e1RM, PRs, weekly volume
js/charts.js            Dependency-free SVG line/bar charts
js/backup.js            JSON backup/validation/import, CSV export, share/download
js/store.js             Settings, profile, exercises, body weight
js/dom.js               Safe DOM builder (no innerHTML), dialogs, toasts
js/views/*.js           Today, Program, Timer, Progress, Settings screens
icons/                  SVG + PNG icons (tools/generate-icons.py regenerates PNGs)
tests/logic.test.js     Node unit tests for the pure logic
tools/e2e-smoke.mjs     Headless-Chrome end-to-end smoke test
```

**Data model:** IndexedDB `bjj-performance`, schema v1, with stores `athleteProfile`, `settings`, `exercises`, `programTemplates`, `trainingBlocks`, `workoutSessions`, `exerciseSets`, `bodyWeightRecords`, `activeTimers` and `metadata`.

- **Planned and actual training are kept separate.** A training block keeps its own copy of the template days. Reschedules are stored as offsets from the start date, and substitutions are stored per day and slot. When you start a workout, the session saves a **snapshot** of its prescriptions. Each set records the exercise id, name and type it was performed with. Editing the program later never changes history.
- Every record has a stable UUID and `createdAt`/`updatedAt` timestamps. Weights are always stored in kg; lb is a display conversion.
- Migrations live in `MIGRATIONS` in `js/db.js`. They are additive and run in order from the stored version.

---

## Tests

```bash
npm test                          # or: node --test tests/
python -m http.server 8765 --bind 127.0.0.1 &
node --experimental-websocket tools/e2e-smoke.mjs ./e2e-out
```

See [TESTING.md](TESTING.md) for the manual iPhone checklist.

## Disclaimer

This app is a training log with conservative, rule-based suggestions. It is not medical advice. Stop any exercise that causes pain, and get medical clearance where appropriate.
