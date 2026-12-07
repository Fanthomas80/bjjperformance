// Conservative progressive-overload suggestions. Suggestions are advisory only:
// nothing here writes a weight; the UI applies one only when the user taps it.

import { getAllByIndex } from './db.js';
import { groupBy, roundToStep, formatWeight, trimNumber } from './util.js';

const LOADED_TYPES = new Set(['weighted', 'carry']);

/** Completed sets of an exercise grouped per session, newest first. */
export async function getExerciseHistory(exerciseId, sessionsById, { excludeSessionId } = {}) {
  const sets = (await getAllByIndex('exerciseSets', 'exerciseId', exerciseId))
    .filter((s) => s.completed && s.sessionId !== excludeSessionId);
  const entries = [];
  for (const [sessionId, list] of groupBy(sets, (s) => s.sessionId)) {
    const session = sessionsById.get(sessionId);
    if (!session) continue;
    list.sort((a, b) => a.setIndex - b.setIndex);
    entries.push({ session, sets: list, prescription: session.exercises.find((e) => e.key === list[0].exerciseKey) || null });
  }
  return entries.sort((a, b) =>
    `${b.session.date}${b.session.startedAt || ''}`.localeCompare(`${a.session.date}${a.session.startedAt || ''}`));
}

export function summarizeSets(sets, type, unit) {
  if (!sets.length) return '';
  const rpes = sets.map((s) => s.rpe).filter(Number.isFinite);
  const rpeText = rpes.length ? ` · RPE ${trimNumber(Math.max(...rpes), 1)}` : '';
  const w = (kg) => formatWeight(kg, unit);
  switch (type) {
    case 'cardio':
      return `${trimNumber(sets.reduce((t, s) => t + (s.minutes || 0), 0), 1)} min${rpeText}`;
    case 'timed':
      return `${sets.map((s) => `${s.seconds ?? 0}s`).join(', ')}${rpeText}`;
    case 'carry':
      return `${sets.map((s) => `${s.distanceM ?? 0} m${s.weightKg ? ` @ ${w(s.weightKg)}` : ''}`).join(', ')}${rpeText}`;
    case 'bodyweight': {
      const reps = sets.map((s) => `${s.reps ?? 0}${s.weightKg ? ` (+${w(s.weightKg)})` : ''}`).join(', ');
      return `${reps} reps${rpeText}`;
    }
    default: {
      const sameWeight = sets.every((s) => s.weightKg === sets[0].weightKg);
      const sameReps = sets.every((s) => s.reps === sets[0].reps);
      if (sameWeight && sameReps) return `${sets.length}×${sets[0].reps ?? 0} @ ${w(sets[0].weightKg)}${rpeText}`;
      return `${sets.map((s) => `${trimNumber(s.weightKg ?? 0)}×${s.reps ?? 0}`).join(', ')} ${unit}${rpeText}`;
    }
  }
}

function guidanceForUnloaded(type, intent, week) {
  if (intent === 'power') return 'Power work: keep reps fast and crisp; do not chase fatigue.';
  switch (type) {
    case 'bodyweight': return `When every set hits the target at ≤ RPE ${week.rpe}, add 1 rep per set or a small added load.`;
    case 'timed': return `When every hold is solid at ≤ RPE ${week.rpe}, add ~5 seconds per set.`;
    case 'cardio': return 'Follow the prescribed intervals; record total minutes.';
    default: return '';
  }
}

/**
 * Decide a suggested load for the next performance.
 * Increase only when: all prescribed sets were completed, all target reps/distance achieved,
 * RPE recorded and within range, and no pain/excessive fatigue flagged.
 * Returns { action: 'establish'|'maintain'|'increase'|'reduce'|'guide', weightKg, pct, headline, reasons }.
 */
export function suggestNextLoad({ ex, targetWeekIndex, weeks, last, unit = 'kg' }) {
  const week = weeks[targetWeekIndex] || weeks[weeks.length - 1] || { rpe: 8, rir: 2 };
  if (!LOADED_TYPES.has(ex.exerciseType)) {
    return { action: 'guide', weightKg: null, headline: guidanceForUnloaded(ex.exerciseType, ex.intent, week), reasons: [] };
  }
  const weights = last ? last.sets.map((s) => s.weightKg).filter((v) => v > 0) : [];
  if (!last || !weights.length) {
    return {
      action: 'establish', weightKg: null, reasons: [],
      headline: `Establish: choose a load you could lift for ~${week.rir} more reps (RPE ${week.rpe}).`,
    };
  }

  const lastWeight = Math.max(...weights);
  const lp = last.prescription || {};
  const prevTargetRpe = lp.rpe ?? last.session.targetRpe ?? week.rpe;
  const metric = ex.exerciseType === 'carry' ? 'distanceM' : 'reps';
  const target = lp[metric] ?? ex[metric];
  const prescribedSets = lp.sets ?? ex.sets;
  const reasons = [];

  const allSets = last.sets.length >= prescribedSets;
  if (!allSets) reasons.push(`${last.sets.length} of ${prescribedSets} sets completed last time.`);
  const allReps = target == null || last.sets.every((s) => (s[metric] ?? 0) >= target);
  if (!allReps) reasons.push(`Not every set reached the target ${metric === 'reps' ? `${target} reps` : `${target} m`}.`);
  const rpes = last.sets.map((s) => s.rpe).filter(Number.isFinite);
  const maxRpe = rpes.length ? Math.max(...rpes) : null;
  const rpeOk = maxRpe != null && (prevTargetRpe == null || maxRpe <= prevTargetRpe + 0.5);
  if (maxRpe == null) reasons.push('No RPE recorded, so effort cannot be confirmed.');
  else if (!rpeOk) reasons.push(`RPE ${trimNumber(maxRpe, 1)} was above the intended ${prevTargetRpe}.`);
  const flagged = last.session.painFlag || last.session.fatigueFlag;
  if (flagged) reasons.push('Pain or excessive fatigue was recorded.');

  const step = ex.increment > 0 ? ex.increment : 2.5;
  const fmt = (kg) => formatWeight(kg, unit);

  if (flagged || (maxRpe != null && maxRpe >= 9.5)) {
    const reduced = roundToStep(lastWeight * 0.95, step);
    return {
      action: 'reduce', weightKg: reduced > 0 && reduced < lastWeight ? reduced : lastWeight, reasons,
      headline: `Hold ${fmt(lastWeight)} or reduce ~5%. Prioritise pain-free technique.`,
    };
  }
  if (!(allSets && allReps && rpeOk)) {
    return { action: 'maintain', weightKg: lastWeight, reasons, headline: `Repeat ${fmt(lastWeight)} until all sets and reps are completed at the target effort.` };
  }

  let pct = 0;
  if (targetWeekIndex === 1) {
    if (ex.region === 'lower') pct = maxRpe <= prevTargetRpe - 1 ? 0.05 : 0.025;
    else if (ex.region === 'upper') pct = 0.025;
  } else if (targetWeekIndex >= 2) {
    if (ex.region !== 'none' && maxRpe <= prevTargetRpe - 0.5) pct = 0.025;
  }
  if (pct === 0) {
    const why = targetWeekIndex === 0 ? 'Week 1 re-establishes loads — start near your last weight.'
      : ex.region === 'none' ? 'Keep this load; quality matters more than load here.'
        : 'Maintain this load and own the reps.';
    return { action: 'maintain', weightKg: lastWeight, reasons: ['All criteria met last time.'], headline: `${fmt(lastWeight)} — ${why}` };
  }
  const candidate = roundToStep(lastWeight * (1 + pct), step);
  const pctText = `${trimNumber(pct * 100, 1)}%`;
  if (candidate <= lastWeight) {
    return {
      action: 'maintain', weightKg: lastWeight, reasons: ['All criteria met last time.'],
      headline: `+${pctText} is smaller than your ${fmt(step)} increment — repeat ${fmt(lastWeight)} and aim for crisper reps.`,
    };
  }
  return {
    action: 'increase', weightKg: candidate, pct, reasons: ['All sets and reps completed', `RPE ≤ ${prevTargetRpe}`, 'No pain or excessive fatigue'],
    headline: `Consider ${fmt(candidate)} (+${pctText} from ${fmt(lastWeight)}).`,
  };
}
