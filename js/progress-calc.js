// Pure progress calculations (no DOM, no database) so they can be unit-tested in Node.

import { sundayOnOrBefore } from './util.js';

/** Epley estimate. An estimate only — not a measured maximum. */
export function epley1RM(weightKg, reps) {
  if (!(weightKg > 0) || !(reps > 0)) return null;
  if (reps === 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

export function filterSessions(sessions, { blockId = 'all', week = 'all' } = {}) {
  return sessions.filter((s) =>
    (blockId === 'all' || s.blockId === blockId) &&
    (week === 'all' || s.weekIndex === Number(week)));
}

export const setVolumeKg = (set) => (set.exerciseType === 'weighted' && set.weightKg > 0 && set.reps > 0 ? set.weightKg * set.reps : 0);

/**
 * Summary statistics for the filtered sessions.
 * Resistance volume = weight × reps for completed *weighted* sets only; bodyweight reps,
 * carries, timed holds and cardio minutes are tracked separately.
 */
export function computeSummary({ sessions, sets, blocks, filters = {} }) {
  const scoped = filterSessions(sessions, filters);
  const ids = new Set(scoped.map((s) => s.id));
  const doneSets = sets.filter((s) => s.completed && ids.has(s.sessionId) &&
    (!filters.exerciseId || filters.exerciseId === 'all' || s.exerciseId === filters.exerciseId));
  const sessionsWithWork = new Set(doneSets.map((s) => s.sessionId));

  const summary = {
    completedWorkouts: scoped.filter((s) => s.status === 'completed').length,
    totalSessions: scoped.filter((s) => s.status === 'completed' || sessionsWithWork.has(s.id)).length,
    completedSets: doneSets.length,
    volumeKg: 0,
    bodyweightReps: 0,
    timedSec: 0,
    carryDistanceM: 0,
    carryLoadKgM: 0,
    cardioMin: 0,
    programCompletionPct: 0,
    plannedWorkouts: 0,
    completedPlanned: 0,
  };
  for (const set of doneSets) {
    switch (set.exerciseType) {
      case 'weighted': summary.volumeKg += setVolumeKg(set); break;
      case 'bodyweight': summary.bodyweightReps += set.reps || 0; break;
      case 'timed': summary.timedSec += set.seconds || 0; break;
      case 'carry':
        summary.carryDistanceM += set.distanceM || 0;
        summary.carryLoadKgM += (set.weightKg || 0) * (set.distanceM || 0);
        break;
      case 'cardio': summary.cardioMin += set.minutes || 0; break;
      default: break;
    }
  }

  const scopedBlocks = blocks.filter((b) => !filters.blockId || filters.blockId === 'all' || b.id === filters.blockId);
  for (const block of scopedBlocks) {
    const planned = block.days.filter((d) => d.type === 'workout' &&
      (filters.week == null || filters.week === 'all' || Math.floor(d.index / 7) === Number(filters.week)));
    const plannedIdx = new Set(planned.map((d) => d.index));
    const doneIdx = new Set(sessions.filter((s) => s.blockId === block.id && s.status === 'completed' && plannedIdx.has(s.dayIndex)).map((s) => s.dayIndex));
    summary.plannedWorkouts += planned.length;
    summary.completedPlanned += doneIdx.size;
  }
  summary.programCompletionPct = summary.plannedWorkouts ? Math.round((summary.completedPlanned / summary.plannedWorkouts) * 100) : 0;
  return summary;
}

/** Best performances per exercise. */
export function personalRecords(sets, sessionsById) {
  const records = new Map();
  for (const set of sets) {
    if (!set.completed) continue;
    const date = sessionsById.get(set.sessionId)?.date || set.date;
    let r = records.get(set.exerciseId);
    if (!r) {
      r = { exerciseId: set.exerciseId, name: set.exerciseName, type: set.exerciseType, bestWeight: null, bestE1rm: null, bestReps: null, bestSeconds: null, bestDistance: null, bestMinutes: null };
      records.set(set.exerciseId, r);
    }
    if (set.weightKg > 0 && set.reps > 0 && (!r.bestWeight || set.weightKg > r.bestWeight.weightKg || (set.weightKg === r.bestWeight.weightKg && set.reps > r.bestWeight.reps))) {
      r.bestWeight = { weightKg: set.weightKg, reps: set.reps, date };
    }
    if (set.exerciseType === 'weighted') {
      const est = epley1RM(set.weightKg, set.reps);
      if (est && (!r.bestE1rm || est > r.bestE1rm.value)) r.bestE1rm = { value: est, weightKg: set.weightKg, reps: set.reps, date };
    }
    if (set.reps > 0 && (!r.bestReps || set.reps > r.bestReps.reps)) r.bestReps = { reps: set.reps, weightKg: set.weightKg, date };
    if (set.seconds > 0 && (!r.bestSeconds || set.seconds > r.bestSeconds.seconds)) r.bestSeconds = { seconds: set.seconds, date };
    if (set.distanceM > 0 && (!r.bestDistance || (set.weightKg || 0) > (r.bestDistance.weightKg || 0) ||
      ((set.weightKg || 0) === (r.bestDistance.weightKg || 0) && set.distanceM > r.bestDistance.distanceM))) {
      r.bestDistance = { distanceM: set.distanceM, weightKg: set.weightKg, date };
    }
    if (set.minutes > 0 && (!r.bestMinutes || set.minutes > r.bestMinutes.minutes)) r.bestMinutes = { minutes: set.minutes, date };
  }
  return [...records.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** One point per session for an exercise: top weight, best estimated 1RM, volume, best reps. */
export function exerciseProgression(sets, sessionsById, exerciseId) {
  const bySession = new Map();
  for (const set of sets) {
    if (!set.completed || set.exerciseId !== exerciseId) continue;
    const session = sessionsById.get(set.sessionId);
    if (!session) continue;
    let p = bySession.get(session.id);
    if (!p) {
      p = { sessionId: session.id, date: session.date, topWeightKg: null, bestE1rm: null, volumeKg: 0, bestReps: null, bestSeconds: null, minutes: 0 };
      bySession.set(session.id, p);
    }
    if (set.weightKg > 0) p.topWeightKg = Math.max(p.topWeightKg ?? 0, set.weightKg);
    const est = set.exerciseType === 'weighted' ? epley1RM(set.weightKg, set.reps) : null;
    if (est) p.bestE1rm = Math.max(p.bestE1rm ?? 0, est);
    p.volumeKg += setVolumeKg(set);
    if (set.reps > 0) p.bestReps = Math.max(p.bestReps ?? 0, set.reps);
    if (set.seconds > 0) p.bestSeconds = Math.max(p.bestSeconds ?? 0, set.seconds);
    if (set.minutes > 0) p.minutes += set.minutes;
  }
  return [...bySession.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Resistance volume per Sunday-starting calendar week. */
export function weeklyVolume(sets, sessionsById) {
  const weeks = new Map();
  for (const set of sets) {
    if (!set.completed) continue;
    const session = sessionsById.get(set.sessionId);
    if (!session) continue;
    const key = sundayOnOrBefore(session.date);
    weeks.set(key, (weeks.get(key) || 0) + setVolumeKg(set));
  }
  return [...weeks.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([weekStart, volumeKg]) => ({ weekStart, volumeKg }));
}
