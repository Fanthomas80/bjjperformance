// TIMER screen: rest, HIIT and workout timers. All displays are derived from the timer
// engine's absolute-timestamp snapshots.

import { h, toast, field, progressBar, setProgress, confirmAction } from '../dom.js';
import { getSettings, saveSettings } from '../store.js';
import {
  onTick, snapshot, startRest, pauseRest, resumeRest, adjustRest, stopRest, startHiit, pauseHiit, resumeHiit, stopHiit,
  startWorkoutTimer, pauseWorkoutTimer, resumeWorkoutTimer, stopWorkoutTimer,
} from '../timer-engine.js';
import { HIIT_LIMITS, hiitTotalSec, validateHiitConfig } from '../hiit.js';
import { formatClock, parseNumber } from '../util.js';
import { getSession } from '../workout.js';

const REST_PRESETS = [30, 60, 90, 120, 180];
let mode = 'rest';
let disposers = [];

export function teardown() {
  for (const dispose of disposers) dispose();
  disposers = [];
}

export async function render(root, params, app) {
  teardown();
  const settings = await getSettings();
  const snap = snapshot();
  if (['rest', 'hiit', 'workout'].includes(params.mode)) mode = params.mode;
  else if (snap.hiit && !snap.hiit.done) mode = 'hiit';

  const tabs = h('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Timer mode' },
    [['rest', 'Rest'], ['hiit', 'HIIT'], ['workout', 'Workout']].map(([key, label]) => h('button', {
      type: 'button', role: 'tab', class: 'segmented__btn', 'aria-selected': String(mode === key), id: `tab-${key}`, 'aria-controls': 'timer-panel',
      onclick: () => { mode = key; app.navigate(`#/timer?mode=${key}`, { replace: true }); },
    }, label)));
  const panel = h('section', { class: 'card timer-panel', id: 'timer-panel', role: 'tabpanel', 'aria-labelledby': `tab-${mode}` });
  root.append(h('h1', { class: 'page-title' }, 'Timer'), tabs, panel);

  if (mode === 'rest') renderRest(panel, settings);
  else if (mode === 'hiit') renderHiit(panel, settings);
  else await renderWorkout(panel, app);

  root.append(h('p', { class: 'muted small note' },
    'Timers use absolute timestamps and recalculate when you reopen the app. iOS may suspend the app in the background, so sounds and alerts are only reliable while the app is open on screen.'));
}

// ---------------- Rest ----------------
function renderRest(panel, settings) {
  const time = h('div', { class: 'timer-display', role: 'timer', 'aria-live': 'off' }, '00:00');
  const label = h('p', { class: 'muted center' }, 'Choose a duration');
  const bar = progressBar(0, 'Rest progress');
  const pause = h('button', { type: 'button', class: 'btn btn--ghost', onclick: async () => { if (snapshot().rest?.paused) await resumeRest(); else await pauseRest(); } }, 'Pause');
  const plus = h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => adjustRest(15) }, '+15 s');
  const minus = h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => adjustRest(-15) }, '−15 s');
  const stop = h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => stopRest() }, 'Reset');
  const controls = h('div', { class: 'btn-row btn-row--center btn-row--wrap' }, minus, pause, plus, stop);

  const presets = h('div', { class: 'preset-grid' }, REST_PRESETS.map((sec) =>
    h('button', { type: 'button', class: 'btn btn--ghost preset', onclick: () => startRest(sec, 'Rest') }, `${sec} s`)));
  const defaultBtn = h('button', { type: 'button', class: 'btn btn--ghost preset', onclick: () => startRest(settings.defaultRestSec, 'Rest') }, `Default ${settings.defaultRestSec}s`);
  presets.append(defaultBtn);

  const minutes = h('input', { type: 'text', inputmode: 'numeric', class: 'input input--num', value: '1', 'aria-label': 'Custom minutes' });
  const seconds = h('input', { type: 'text', inputmode: 'numeric', class: 'input input--num', value: '30', 'aria-label': 'Custom seconds' });
  const custom = h('form', {
    class: 'custom-row',
    onsubmit: (e) => {
      e.preventDefault();
      const m = parseNumber(minutes.value) ?? 0;
      const s = parseNumber(seconds.value) ?? 0;
      const total = m * 60 + s;
      const valid = Number.isInteger(m) && Number.isInteger(s) && m >= 0 && s >= 0 && s < 60 && total >= 1 && total <= 3600;
      minutes.setAttribute('aria-invalid', String(!valid));
      seconds.setAttribute('aria-invalid', String(!valid));
      if (!valid) { toast('Custom rest must be between 1 s and 60 min (seconds 0–59).', { variant: 'warn' }); return; }
      startRest(total, 'Rest');
    },
  }, field('Min', minutes), field('Sec', seconds), h('button', { type: 'submit', class: 'btn btn--primary' }, 'Start'));

  panel.append(time, label, bar, controls, h('h2', { class: 'section-title' }, 'Presets'), presets, h('h2', { class: 'section-title' }, 'Custom'), custom);

  disposers.push(onTick((s) => {
    const r = s.rest;
    controls.hidden = !r;
    if (!r) {
      time.textContent = '00:00';
      time.className = 'timer-display';
      label.textContent = 'Choose a duration';
      setProgress(bar, 0);
      return;
    }
    time.textContent = formatClock(r.remainingMs);
    time.className = ['timer-display', r.done && 'is-done', r.paused && 'is-paused'].filter(Boolean).join(' ');
    label.textContent = r.done ? 'Rest complete — next set' : r.paused ? `Paused · ${r.label}` : r.label;
    setProgress(bar, r.progress * 100);
    pause.textContent = r.paused ? 'Resume' : 'Pause';
    pause.disabled = r.done;
  }));
}

// ---------------- HIIT ----------------
const HIIT_FIELDS = [
  ['warmup', 'Warm-up (s)'], ['work', 'Work (s)'], ['recovery', 'Recovery (s)'], ['rounds', 'Rounds'], ['cooldown', 'Cool-down (s)'],
];

function renderHiit(panel, settings) {
  const phaseLabel = h('p', { class: 'phase-label' }, 'Ready');
  const time = h('div', { class: 'timer-display', role: 'timer', 'aria-live': 'off' }, '00:00');
  const roundInfo = h('p', { class: 'center strong' }, '');
  const stats = {
    rounds: h('span', { class: 'mini-stat__value' }, '–'),
    total: h('span', { class: 'mini-stat__value' }, '–'),
  };
  const bar = progressBar(0, 'HIIT progress');
  const inputs = {};
  const config = settings.hiitConfig;
  const totalText = h('p', { class: 'muted small' }, '');
  const updateTotal = () => {
    const values = readConfig();
    totalText.textContent = Object.keys(validateHiitConfig(values)).length ? 'Check the highlighted values.' : `Total ${formatClock(hiitTotalSec(values) * 1000)}`;
  };
  const form = h('div', { class: 'hiit-form' }, HIIT_FIELDS.map(([key, label]) => {
    const [min, max] = HIIT_LIMITS[key];
    inputs[key] = h('input', { type: 'text', inputmode: 'numeric', class: 'input input--num', value: String(config[key]), 'aria-describedby': `hint-${key}`, oninput: updateTotal });
    return h('label', { class: 'field' }, h('span', { class: 'field__label' }, label), inputs[key], h('span', { class: 'field__hint', id: `hint-${key}` }, `${min}–${max}`));
  }));
  function readConfig() {
    const out = {};
    for (const [key] of HIIT_FIELDS) out[key] = parseNumber(inputs[key].value);
    return out;
  }
  updateTotal();

  const start = h('button', {
    type: 'button', class: 'btn btn--primary btn--lg',
    onclick: async () => {
      const values = readConfig();
      const errors = validateHiitConfig(values);
      for (const [key] of HIIT_FIELDS) inputs[key].setAttribute('aria-invalid', String(Boolean(errors[key])));
      if (Object.keys(errors).length) { toast('Please fix the highlighted HIIT settings.', { variant: 'warn' }); return; }
      await saveSettings({ hiitConfig: values });
      await startHiit(values);
    },
  }, 'Start HIIT');
  const pause = h('button', { type: 'button', class: 'btn btn--ghost', onclick: async () => { if (snapshot().hiit?.paused) await resumeHiit(); else await pauseHiit(); } }, 'Pause');
  const stop = h('button', {
    type: 'button', class: 'btn btn--ghost',
    onclick: async () => { if (snapshot().hiit?.done || await confirmAction({ title: 'Stop HIIT?', message: 'The interval session will be reset.', confirmLabel: 'Stop' })) await stopHiit(); },
  }, 'Stop');
  const running = h('div', { class: 'btn-row btn-row--center' }, pause, stop);

  panel.append(phaseLabel, time, roundInfo, bar,
    h('div', { class: 'mini-stats' },
      h('div', { class: 'mini-stat' }, stats.rounds, h('span', { class: 'mini-stat__label' }, 'Rounds remaining')),
      h('div', { class: 'mini-stat' }, stats.total, h('span', { class: 'mini-stat__label' }, 'Total remaining'))),
    running, h('h2', { class: 'section-title' }, 'Intervals'), form, totalText, start);

  disposers.push(onTick((s) => {
    const hi = s.hiit;
    const active = Boolean(hi && !hi.done);
    running.hidden = !hi;
    start.hidden = active;
    for (const input of Object.values(inputs)) input.disabled = active;
    if (!hi) {
      phaseLabel.textContent = 'Ready';
      phaseLabel.dataset.kind = '';
      time.textContent = formatClock(hiitTotalSec(settings.hiitConfig) * 1000);
      roundInfo.textContent = '';
      stats.rounds.textContent = String(settings.hiitConfig.rounds);
      stats.total.textContent = formatClock(hiitTotalSec(settings.hiitConfig) * 1000);
      setProgress(bar, 0);
      return;
    }
    if (hi.done) {
      phaseLabel.textContent = 'Done';
      phaseLabel.dataset.kind = 'done';
      time.textContent = '00:00';
      roundInfo.textContent = `${hi.rounds} rounds completed`;
      stats.rounds.textContent = '0';
      stats.total.textContent = '00:00';
      setProgress(bar, 100);
      stop.textContent = 'Reset';
      return;
    }
    stop.textContent = 'Stop';
    phaseLabel.textContent = hi.paused ? `${hi.phase.label} · paused` : hi.phase.label;
    phaseLabel.dataset.kind = hi.phase.kind;
    time.textContent = formatClock(hi.phaseRemainingMs);
    roundInfo.textContent = hi.phase.kind === 'warmup' ? `${hi.rounds} rounds ahead` : `Round ${hi.currentRound} of ${hi.rounds}`;
    stats.rounds.textContent = String(hi.roundsRemaining);
    stats.total.textContent = formatClock(hi.totalRemainingMs);
    setProgress(bar, (1 - hi.totalRemainingMs / hi.totalMs) * 100);
    pause.textContent = hi.paused ? 'Resume' : 'Pause';
  }));
}

// ---------------- Workout ----------------
async function renderWorkout(panel, app) {
  const time = h('div', { class: 'timer-display', role: 'timer', 'aria-live': 'off' }, '00:00');
  const status = h('p', { class: 'muted center' }, '');
  const linkInfo = h('p', { class: 'center small' }, '');
  const start = h('button', { type: 'button', class: 'btn btn--primary btn--lg', onclick: () => startWorkoutTimer(null) }, 'Start timer');
  const pause = h('button', { type: 'button', class: 'btn btn--ghost', onclick: async () => { if (snapshot().workout?.paused) await resumeWorkoutTimer(); else await pauseWorkoutTimer(); } }, 'Pause');
  const stop = h('button', {
    type: 'button', class: 'btn btn--ghost',
    onclick: async () => {
      const w = snapshot().workout;
      if (!w) return;
      const message = w.sessionId
        ? 'This stops the timer only. Finish the workout on the Today screen to save its duration.'
        : `Elapsed time ${formatClock(w.elapsedMs, { roundUp: false })} will be cleared.`;
      if (await confirmAction({ title: 'Stop workout timer?', message, confirmLabel: 'Stop timer' })) await stopWorkoutTimer();
    },
  }, 'Stop');
  const openWorkout = h('a', { class: 'btn btn--ghost', href: '#/today', hidden: true }, 'Open workout');
  const controls = h('div', { class: 'btn-row btn-row--center btn-row--wrap' }, pause, stop, openWorkout);

  panel.append(time, status, linkInfo, controls, start,
    h('p', { class: 'muted small center' }, 'Warning at 55 minutes · alert at 60 minutes (session cap).'));

  let linkedId = null;
  disposers.push(onTick((s) => {
    const w = s.workout;
    start.hidden = Boolean(w);
    controls.hidden = !w;
    if (!w) {
      time.textContent = '00:00';
      time.classList.remove('is-warn', 'is-error');
      status.textContent = 'Starts automatically with a workout, or start it manually.';
      linkInfo.textContent = '';
      return;
    }
    time.textContent = formatClock(w.elapsedMs, { roundUp: false });
    time.classList.toggle('is-warn', w.warning && !w.overLimit);
    time.classList.toggle('is-error', w.overLimit);
    status.textContent = w.paused ? 'Paused' : w.overLimit ? '60 minutes reached — finish the session' : w.warning ? '55 minutes — start wrapping up' : 'Running';
    pause.textContent = w.paused ? 'Resume' : 'Pause';
    openWorkout.hidden = !w.sessionId;
    if (w.sessionId !== linkedId) {
      linkedId = w.sessionId;
      linkInfo.textContent = '';
      if (linkedId) {
        openWorkout.setAttribute('href', `#/today?session=${encodeURIComponent(linkedId)}`);
        getSession(linkedId).then((session) => { if (session && linkedId === session.id) linkInfo.textContent = `Linked to ${session.title}`; }).catch(() => {});
      }
    }
  }));
  void app;
}
