// Timer engine based on absolute timestamps. Every value shown is recomputed from
// Date.now() and the persisted start/end timestamps, so timers stay correct after iOS
// suspends the app, the screen locks, or the app is closed and reopened.
// setInterval only drives repainting; it is never used to count time.

import { getAll, put, remove } from './db.js';
import { hiitPosition, normalizeHiitConfig } from './hiit.js';

export const WORKOUT_WARNING_MS = 55 * 60 * 1000;
export const WORKOUT_LIMIT_MS = 60 * 60 * 1000;
const REST_AUTO_CLEAR_MS = 30 * 1000;

const timers = { rest: null, hiit: null, workout: null };
const tickListeners = new Set();
const alertListeners = new Set();
let lastHiitPhaseIndex = null;
let ticker = null;

function emitAlert(alert) {
  for (const fn of alertListeners) {
    try { fn(alert); } catch { /* listener errors must not stop timers */ }
  }
}

function persist(id) {
  const record = timers[id];
  const op = record ? put('activeTimers', { ...record }) : remove('activeTimers', id);
  return op.catch(() => emitAlert({ type: 'error', message: 'Timer state could not be saved.' }));
}

const elapsedOf = (t, now) => Math.max(0, (t.pausedAt ?? now) - t.startedAt - (t.pausedTotalMs || 0));

function restSnapshot(t, now) {
  if (!t) return null;
  const paused = t.pausedRemainingMs != null;
  const remainingMs = paused ? t.pausedRemainingMs : Math.max(0, t.endsAt - now);
  return {
    label: t.label, durationMs: t.durationMs, remainingMs, paused, done: remainingMs <= 0,
    progress: t.durationMs > 0 ? 1 - remainingMs / t.durationMs : 1,
  };
}

function hiitSnapshot(t, now) {
  if (!t) return null;
  const elapsedMs = elapsedOf(t, now);
  return { ...hiitPosition(t.config, elapsedMs), config: t.config, paused: t.pausedAt != null, elapsedMs };
}

function workoutSnapshot(t, now) {
  if (!t) return null;
  const elapsedMs = elapsedOf(t, now);
  return {
    elapsedMs, paused: t.pausedAt != null, sessionId: t.sessionId || null,
    warning: elapsedMs >= WORKOUT_WARNING_MS, overLimit: elapsedMs >= WORKOUT_LIMIT_MS,
  };
}

export function snapshot(now = Date.now()) {
  return {
    now,
    rest: restSnapshot(timers.rest, now),
    hiit: hiitSnapshot(timers.hiit, now),
    workout: workoutSnapshot(timers.workout, now),
  };
}

function checkAlerts(snap) {
  const rest = timers.rest;
  if (rest && snap.rest?.done) {
    if (!rest.notified) {
      rest.notified = true;
      persist('rest');
      emitAlert({ type: 'rest-done', label: rest.label });
    } else if (rest.pausedRemainingMs == null && snap.now - rest.endsAt > REST_AUTO_CLEAR_MS) {
      timers.rest = null;
      persist('rest');
    }
  }

  const hiit = timers.hiit;
  if (hiit && snap.hiit) {
    if (snap.hiit.done) {
      if (!hiit.doneNotified) {
        hiit.doneNotified = true;
        persist('hiit');
        emitAlert({ type: 'hiit-done' });
      }
    } else if (lastHiitPhaseIndex !== null && snap.hiit.phaseIndex !== lastHiitPhaseIndex) {
      emitAlert({ type: 'hiit-phase', phase: snap.hiit.phase });
    }
    lastHiitPhaseIndex = snap.hiit.phaseIndex;
  }

  const workout = timers.workout;
  if (workout && snap.workout) {
    if (snap.workout.overLimit && !workout.warned60) {
      workout.warned60 = true;
      workout.warned55 = true;
      persist('workout');
      emitAlert({ type: 'workout-limit' });
    } else if (snap.workout.warning && !workout.warned55) {
      workout.warned55 = true;
      persist('workout');
      emitAlert({ type: 'workout-warning' });
    }
  }
}

function tick() {
  let snap = snapshot();
  checkAlerts(snap);
  if (!timers.rest && snap.rest) snap = { ...snap, rest: null };
  for (const fn of tickListeners) {
    try { fn(snap); } catch { /* keep ticking */ }
  }
}

export async function initTimers() {
  timers.rest = timers.hiit = timers.workout = null;
  try {
    for (const record of await getAll('activeTimers')) {
      if (record && Object.hasOwn(timers, record.id)) timers[record.id] = record;
    }
  } catch { /* start with no timers rather than failing the app */ }
  const snap = snapshot();
  lastHiitPhaseIndex = snap.hiit && !snap.hiit.done ? snap.hiit.phaseIndex : null;
  if (!ticker) {
    ticker = setInterval(tick, 250);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('pageshow', tick);
    window.addEventListener('focus', tick);
  }
  tick();
}

export function onTick(fn) {
  tickListeners.add(fn);
  try { fn(snapshot()); } catch { /* ignore */ }
  return () => tickListeners.delete(fn);
}

export function onTimerAlert(fn) {
  alertListeners.add(fn);
  return () => alertListeners.delete(fn);
}

async function commit(id) {
  await persist(id);
  tick();
}

// ---- Rest timer ----
export async function startRest(seconds, label = 'Rest') {
  const durationMs = Math.min(3600, Math.max(1, Math.round(seconds))) * 1000;
  const now = Date.now();
  timers.rest = { id: 'rest', label, durationMs, startedAt: now, endsAt: now + durationMs, pausedRemainingMs: null, notified: false };
  await commit('rest');
}

export async function pauseRest() {
  const t = timers.rest;
  if (!t || t.pausedRemainingMs != null) return;
  t.pausedRemainingMs = Math.max(0, t.endsAt - Date.now());
  await commit('rest');
}

export async function resumeRest() {
  const t = timers.rest;
  if (!t || t.pausedRemainingMs == null) return;
  t.endsAt = Date.now() + t.pausedRemainingMs;
  t.pausedRemainingMs = null;
  await commit('rest');
}

export async function adjustRest(deltaSec) {
  const t = timers.rest;
  if (!t) return;
  const now = Date.now();
  if (t.pausedRemainingMs != null) t.pausedRemainingMs = Math.max(0, t.pausedRemainingMs + deltaSec * 1000);
  else t.endsAt = Math.max(now, t.endsAt + deltaSec * 1000);
  const remaining = t.pausedRemainingMs ?? t.endsAt - now;
  t.durationMs = Math.max(t.durationMs, remaining);
  if (remaining > 0) t.notified = false;
  await commit('rest');
}

export async function stopRest() {
  timers.rest = null;
  await commit('rest');
}

// ---- Shared pause/resume for elapsed-time timers ----
async function pauseElapsed(id) {
  const t = timers[id];
  if (!t || t.pausedAt != null) return;
  t.pausedAt = Date.now();
  await commit(id);
}

async function resumeElapsed(id) {
  const t = timers[id];
  if (!t || t.pausedAt == null) return;
  t.pausedTotalMs = (t.pausedTotalMs || 0) + (Date.now() - t.pausedAt);
  t.pausedAt = null;
  await commit(id);
}

// ---- HIIT ----
export async function startHiit(config) {
  timers.hiit = { id: 'hiit', config: normalizeHiitConfig(config), startedAt: Date.now(), pausedAt: null, pausedTotalMs: 0, doneNotified: false };
  lastHiitPhaseIndex = 0;
  await commit('hiit');
}
export const pauseHiit = () => pauseElapsed('hiit');
export const resumeHiit = () => resumeElapsed('hiit');
export async function stopHiit() {
  timers.hiit = null;
  lastHiitPhaseIndex = null;
  await commit('hiit');
}

// ---- Workout timer ----
export async function startWorkoutTimer(sessionId = null) {
  timers.workout = { id: 'workout', sessionId, startedAt: Date.now(), pausedAt: null, pausedTotalMs: 0, warned55: false, warned60: false };
  await commit('workout');
}
export const pauseWorkoutTimer = () => pauseElapsed('workout');
export const resumeWorkoutTimer = () => resumeElapsed('workout');

/** Stops the workout timer and returns its elapsed (active) time in ms. */
export async function stopWorkoutTimer() {
  const elapsed = timers.workout ? elapsedOf(timers.workout, Date.now()) : 0;
  timers.workout = null;
  await commit('workout');
  return elapsed;
}

export const workoutTimerSessionId = () => timers.workout?.sessionId || null;
