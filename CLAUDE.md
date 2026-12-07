# CLAUDE.md: BJJ Performance

An offline-first PWA for tracking strength and conditioning for a BJJ athlete (46 y, 86 kg), built for iPhone Safari. Deploy it as static files on GitHub Pages.

## Hard constraints (never violate)
- **No build step, frameworks, npm runtime dependencies, CDNs, external fonts, analytics or network APIs.** Use only vanilla ES modules, CSS and IndexedDB. `package.json` exists only so Node can run the tests.
- **All data stays local** in IndexedDB. Never add fetch or XHR calls to remote hosts. The CSP in `index.html` enforces `'self'`.
- **Never use `innerHTML`** or build markup from strings. Build every node with `h()` / `svg()` / `append()` from `js/dom.js`. Note that native `Element.append()` turns `null` into the text "null" and does not flatten arrays, so use `append()` from `dom.js` when children can be null or arrays.
- **Use relative paths everywhere** (`./…`), because the app is hosted in a GitHub Pages subdirectory.
- **Protect user data:**
  - Do not delete or rename object stores or indexes. Migrations are additive: add `MIGRATIONS[n]` in `js/db.js` and bump `DB_VERSION`.
  - Never rename built-in exercise ids (`ex-*`) or template slot keys (`pushA-1` …), because history and substitutions reference them.
  - The service worker must never touch IndexedDB.
  - Destructive actions need explicit confirmation (typed `DELETE` / `REPLACE`).
- **Keep history immutable:** sessions snapshot their prescriptions, and sets store exercise id, name and type. Program edits (blocks, substitutions, reschedules) affect only days that have not started.
- **Load suggestions are advisory only.** Never write a weight unless the user taps a button.
- **Timers use absolute timestamps** persisted in `activeTimers`. `setInterval` only repaints. Do not promise background alarms on iOS.

## Release procedure
1. Bump `APP_VERSION` in `js/version.js` **and** `VERSION` in `sw.js`, keeping the two identical.
2. If you add, rename or remove a file, update `ASSETS` in `sw.js`. The offline indicator compares the cached count to `ASSETS.length`.
3. Run `npm test` and the E2E smoke test (see README). Both must pass with zero console errors.
4. If you change the default program, bump `TEMPLATE_VERSION` in `js/program-data.js`. Existing blocks keep their own copy of the days.

## Conventions
- Each module has one responsibility (see the README architecture list). Pure logic (`hiit.js`, `progress-calc.js`, `progression.js#suggestNextLoad`, `backup.js#validateBackup`) must stay DOM-free so it remains unit-testable in Node.
- Inside `transaction()` callbacks, await **only** IDB requests (`reqP`). Awaiting anything else lets Safari auto-commit the transaction.
- Dates are local `YYYY-MM-DD` strings (`util.js`) and timestamps are ISO strings. Weights are always stored in kg.
- Views export `render(root, params, app)` and an optional `teardown()`. They must unsubscribe tick listeners in `teardown`.
- Today-screen inputs auto-save with a 400 ms debounce. `flushPendingSaves()` runs on navigation, `pagehide` and `visibilitychange`.
- Design tokens live in `:root` in `css/app.css`. Keep touch targets at least 44 px and input font size at least 16 px (which prevents iOS zoom). Do not use decorative gradients, and keep animation minimal.
- Use meaningful names and no `console.log` noise. Surface errors with `toast()`.

## Training rules (keep consistent with `progression.js`)
- Week 1 is RPE 7 (3 RIR), week 2 is RPE 8 (+2.5% upper, +2.5–5% lower), and week 3 is RPE 8 (maintain or nudge, final strength sessions at −35% sets, final HIIT replaced by Zone 2).
- Suggest an increase only when all sets are completed, all targets are reached, RPE is recorded and ≤ target + 0.5, and no pain or fatigue is flagged.
- Volume is weight × reps for completed **weighted** sets only. Bodyweight, carry, timed and cardio work are tracked separately. e1RM uses Epley and is labelled as an estimate.
