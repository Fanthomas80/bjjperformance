// Workout sessions and individual sets: the actual-training side of the data model.
// A session stores a full snapshot of its prescriptions when started, so later program
// edits never alter history. Sets carry the exercise id/name/type they were performed with.

import { transaction, reqP, get, getAll, getAllByIndex, put, remove } from './db.js';
import { emit } from './events.js';
import { uid, nowISO, todayISO } from './util.js';
import { dayDate, weekIndexOfDay } from './program.js';

export const getSession = (id) => get('workoutSessions', id);
export const getAllSessions = () => getAll('workoutSessions');
export const getSessionsForBlock = (blockId) => getAllByIndex('workoutSessions', 'blockId', blockId);

export async function findInProgressSession() {
  const list = await getAllByIndex('workoutSessions', 'status', 'in_progress');
  return list.sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''))[0] || null;
}

/** Most relevant session for a block day: completed beats in-progress, newest first. */
export function latestSessionForDay(sessions, dayIndex) {
  const matching = sessions.filter((s) => s.dayIndex === dayIndex);
  const rank = (s) => (s.status === 'completed' ? 2 : s.status === 'in_progress' ? 1 : 0);
  return matching.sort((a, b) => rank(b) - rank(a) || (b.startedAt || '').localeCompare(a.startedAt || ''))[0] || null;
}

export async function getSetsForSession(sessionId) {
  const sets = await getAllByIndex('exerciseSets', 'sessionId', sessionId);
  return sets.sort((a, b) => a.exerciseOrder - b.exerciseOrder || a.setIndex - b.setIndex);
}

/** Turn a resolved prescription into the shape stored inside a session. */
export function exerciseSnapshot(p, order) {
  const e = p.exercise;
  return {
    key: p.slot,
    order,
    exerciseId: e.id,
    exerciseName: e.name,
    exerciseType: e.type,
    category: e.category,
    region: e.region || 'none',
    increment: e.increment ?? 2.5,
    instructions: e.instructions || '',
    sets: p.sets,
    reps: p.reps ?? null,
    perSide: Boolean(p.perSide),
    seconds: p.seconds ?? null,
    distanceM: p.distanceM ?? null,
    minutes: p.minutes ?? null,
    rest: p.rest ?? e.rest ?? null,
    rpe: p.rpe ?? null,
    intent: p.intent || null,
    note: p.note || '',
    hiit: p.hiit || null,
    skipped: false,
    substitutedFrom: p.substituted ? p.originalExerciseId : null,
  };
}

function newSetRecord(session, ex, setIndex) {
  const now = nowISO();
  return {
    id: uid(),
    sessionId: session.id,
    blockId: session.blockId,
    date: session.date,
    exerciseKey: ex.key,
    exerciseOrder: ex.order,
    exerciseId: ex.exerciseId,
    exerciseName: ex.exerciseName,
    exerciseType: ex.exerciseType,
    setIndex,
    weightKg: null,
    reps: null,
    seconds: null,
    distanceM: null,
    minutes: null,
    rpe: null,
    completed: false,
    completedAt: null,
    notes: '',
    createdAt: now,
    updatedAt: now,
  };
}

export async function startSession(block, day, prescriptions) {
  const now = nowISO();
  const weekIndex = weekIndexOfDay(day.index);
  const session = {
    id: uid(),
    blockId: block.id,
    blockName: block.name,
    dayIndex: day.index,
    weekIndex,
    plannedDate: dayDate(block, day.index),
    date: todayISO(),
    title: day.title,
    short: day.short,
    kind: day.kind,
    objective: day.objective,
    durationMin: day.durationMin,
    targetRpe: block.weeks[weekIndex]?.rpe ?? null,
    status: 'in_progress',
    startedAt: now,
    completedAt: null,
    durationMs: null,
    notes: '',
    painFlag: false,
    fatigueFlag: false,
    exercises: prescriptions.map((p, i) => exerciseSnapshot(p, i)),
    createdAt: now,
    updatedAt: now,
  };
  const sets = session.exercises.flatMap((ex) => Array.from({ length: ex.sets }, (_, i) => newSetRecord(session, ex, i)));
  await transaction(['workoutSessions', 'exerciseSets'], 'readwrite', (s) => {
    s.workoutSessions.put(session);
    for (const set of sets) s.exerciseSets.put(set);
  });
  emit('data-changed');
  return { session, sets };
}

export async function saveSession(session) {
  session.updatedAt = nowISO();
  await put('workoutSessions', session);
  emit('data-changed');
  return session;
}

export async function saveSet(set) {
  set.updatedAt = nowISO();
  await put('exerciseSets', set);
  return set;
}

export async function addSet(session, exerciseKey, existingSets) {
  const ex = session.exercises.find((e) => e.key === exerciseKey);
  if (!ex) throw new Error('Exercise not found in this workout.');
  const indexes = existingSets.filter((s) => s.exerciseKey === exerciseKey).map((s) => s.setIndex);
  const record = newSetRecord(session, ex, indexes.length ? Math.max(...indexes) + 1 : 0);
  await put('exerciseSets', record);
  return record;
}

export const deleteSet = (setId) => remove('exerciseSets', setId);

/** Swap the exercise for this session only. Completed sets keep the exercise they were done with. */
export async function substituteInSession(session, exerciseKey, exercise, sets) {
  const ex = session.exercises.find((e) => e.key === exerciseKey);
  if (!ex) throw new Error('Exercise not found in this workout.');
  const original = ex.substitutedFrom || ex.exerciseId;
  Object.assign(ex, {
    exerciseId: exercise.id,
    exerciseName: exercise.name,
    exerciseType: exercise.type,
    category: exercise.category,
    region: exercise.region || 'none',
    increment: exercise.increment ?? 2.5,
    instructions: exercise.instructions || '',
    substitutedFrom: exercise.id === original ? null : original,
  });
  const now = nowISO();
  const changed = sets.filter((s) => s.exerciseKey === exerciseKey && !s.completed);
  for (const set of changed) Object.assign(set, { exerciseId: exercise.id, exerciseName: exercise.name, exerciseType: exercise.type, updatedAt: now });
  session.updatedAt = now;
  await transaction(['workoutSessions', 'exerciseSets'], 'readwrite', (s) => {
    s.workoutSessions.put(session);
    for (const set of changed) s.exerciseSets.put(set);
  });
  emit('data-changed');
}

export async function finishSession(session, { notes, painFlag, fatigueFlag, durationMs }) {
  Object.assign(session, {
    status: 'completed',
    completedAt: nowISO(),
    notes: String(notes || '').slice(0, 1000),
    painFlag: Boolean(painFlag),
    fatigueFlag: Boolean(fatigueFlag),
    durationMs: Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs) : null,
  });
  return saveSession(session);
}

export async function discardSession(sessionId) {
  await transaction(['workoutSessions', 'exerciseSets'], 'readwrite', async (s) => {
    const keys = await reqP(s.exerciseSets.index('sessionId').getAllKeys(sessionId));
    for (const key of keys) s.exerciseSets.delete(key);
    s.workoutSessions.delete(sessionId);
  });
  emit('data-changed');
}

export function sessionProgress(session, sets) {
  const active = new Set(session.exercises.filter((e) => !e.skipped).map((e) => e.key));
  const relevant = sets.filter((s) => active.has(s.exerciseKey));
  const done = relevant.filter((s) => s.completed).length;
  return { done, total: relevant.length, pct: relevant.length ? Math.round((done / relevant.length) * 100) : 0 };
}
