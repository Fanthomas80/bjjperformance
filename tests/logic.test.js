// Unit tests for pure logic. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseNumber, addDays, sundayOnOrBefore, isISODate, formatClock, roundToStep } from '../js/util.js';
import { buildHiitPhases, hiitPosition, hiitTotalSec, validateHiitConfig } from '../js/hiit.js';
import { buildDefaultTemplate, BUILTIN_EXERCISES } from '../js/program-data.js';
import { createBlockRecord, dayDate, dayEntriesForDate, resolvePrescriptions } from '../js/program.js';
import { epley1RM, computeSummary, personalRecords, exerciseProgression } from '../js/progress-calc.js';
import { suggestNextLoad } from '../js/progression.js';
import { validateBackup, buildCsv, BACKUP_FORMAT } from '../js/backup.js';
import { sessionProgress } from '../js/workout.js';

test('util: number parsing accepts comma decimals and rejects junk', () => {
  assert.equal(parseNumber('62,5'), 62.5);
  assert.equal(parseNumber(' 80 '), 80);
  assert.equal(parseNumber(''), null);
  assert.ok(Number.isNaN(parseNumber('12kg')));
  assert.ok(Number.isNaN(parseNumber('1e3')));
});

test('util: dates', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(sundayOnOrBefore('2026-12-09'), '2026-12-06');
  assert.equal(sundayOnOrBefore('2026-12-06'), '2026-12-06');
  assert.ok(isISODate('2026-02-28'));
  assert.ok(!isISODate('2026-02-30'));
  assert.equal(formatClock(61000), '01:01');
  assert.equal(formatClock(3661000, { roundUp: false }), '1:01:01');
  assert.equal(roundToStep(61.5, 2.5), 62.5);
});

test('hiit: phases and position from elapsed time', () => {
  const cfg = { warmup: 60, work: 30, recovery: 90, rounds: 3, cooldown: 60 };
  const phases = buildHiitPhases(cfg);
  assert.deepEqual(phases.map((p) => p.kind), ['warmup', 'work', 'recovery', 'work', 'recovery', 'work', 'cooldown']);
  assert.equal(hiitTotalSec(cfg), 60 + 30 * 3 + 90 * 2 + 60);
  let pos = hiitPosition(cfg, 0);
  assert.equal(pos.phase.kind, 'warmup');
  assert.equal(pos.roundsRemaining, 3);
  pos = hiitPosition(cfg, 70_000); // 10 s into round 1 work
  assert.equal(pos.phase.kind, 'work');
  assert.equal(pos.currentRound, 1);
  assert.equal(pos.phaseRemainingMs, 20_000);
  pos = hiitPosition(cfg, 100_000); // first recovery
  assert.equal(pos.phase.kind, 'recovery');
  assert.equal(pos.roundsRemaining, 2);
  pos = hiitPosition(cfg, 10_000_000); // long after suspension
  assert.equal(pos.done, true);
  assert.equal(pos.totalRemainingMs, 0);
  assert.deepEqual(Object.keys(validateHiitConfig({ ...cfg, work: 2, rounds: 1.5 })).sort(), ['rounds', 'work']);
});

test('template: 21 days, Sunday start pattern, taper and aerobic replacement', () => {
  const t = buildDefaultTemplate();
  assert.equal(t.days.length, 21);
  assert.deepEqual(t.days.slice(0, 7).map((d) => d.short), ['Push A', 'Pull A', 'HIIT', 'Rest', 'Push B', 'Pull B', 'Rest']);
  assert.equal(t.days[16].key, 'aerobic', 'final HIIT replaced with aerobic work');
  const ids = new Set(BUILTIN_EXERCISES.map((e) => e.id));
  for (const day of t.days) for (const p of day.exercises) assert.ok(ids.has(p.exerciseId), `${p.exerciseId} exists`);
  for (const [normal, taper] of [[4, 18], [5, 19]]) {
    const before = t.days[normal].exercises.reduce((s, p) => s + p.sets, 0);
    const after = t.days[taper].exercises.reduce((s, p) => s + p.sets, 0);
    const reduction = 1 - after / before;
    assert.ok(reduction >= 0.3 && reduction <= 0.4, `taper reduction ${reduction}`);
  }
  assert.equal(t.days[0].exercises[1].rpe, 7);
  assert.equal(t.days[7].exercises[1].rpe, 8);
  for (const day of t.days) assert.ok(day.durationMin <= 60);
});

test('program: reschedule offsets and substitutions', () => {
  const block = createBlockRecord(buildDefaultTemplate(), { name: 'B', startDate: '2026-12-06' });
  assert.equal(dayDate(block, 4), '2026-12-10');
  block.reschedules = { 4: 3 };
  assert.equal(dayDate(block, 4), '2026-12-09');
  assert.equal(dayEntriesForDate(block, '2026-12-09')[0].key, 'pushB', 'workout listed before rest day');
  block.startDate = '2026-12-13';
  assert.equal(dayDate(block, 4), '2026-12-16', 'reschedule follows start date change');
  const map = new Map(BUILTIN_EXERCISES.map((e) => [e.id, e]));
  block.substitutions = { 0: { 'pushA-2': 'ex-front-squat' } };
  const resolved = resolvePrescriptions(block, block.days[0], map);
  assert.equal(resolved[1].exerciseId, 'ex-front-squat');
  assert.equal(resolved[1].substituted, true);
  assert.equal(block.days[0].exercises[1].exerciseId, 'ex-back-squat', 'plan copy unchanged');
});

test('progress: Epley and volume only for weighted sets', () => {
  assert.equal(epley1RM(100, 1), 100);
  assert.ok(Math.abs(epley1RM(100, 5) - 116.6667) < 0.001);
  assert.equal(epley1RM(0, 5), null);
  const sessions = [{ id: 's1', blockId: 'b', dayIndex: 0, weekIndex: 0, status: 'completed', date: '2026-12-06', exercises: [] }];
  const sets = [
    { sessionId: 's1', exerciseId: 'sq', exerciseName: 'Squat', exerciseType: 'weighted', weightKg: 100, reps: 5, completed: true },
    { sessionId: 's1', exerciseId: 'sq', exerciseName: 'Squat', exerciseType: 'weighted', weightKg: 100, reps: 5, completed: false },
    { sessionId: 's1', exerciseId: 'dip', exerciseName: 'Dips', exerciseType: 'bodyweight', weightKg: null, reps: 8, completed: true },
    { sessionId: 's1', exerciseId: 'fc', exerciseName: 'Carry', exerciseType: 'carry', weightKg: 30, distanceM: 40, completed: true },
    { sessionId: 's1', exerciseId: 'bike', exerciseName: 'Bike', exerciseType: 'cardio', minutes: 26, completed: true },
  ];
  const block = createBlockRecord(buildDefaultTemplate(), { name: 'B', startDate: '2026-12-06' });
  block.id = 'b';
  const s = computeSummary({ sessions, sets, blocks: [block] });
  assert.equal(s.volumeKg, 500);
  assert.equal(s.bodyweightReps, 8);
  assert.equal(s.carryDistanceM, 40);
  assert.equal(s.cardioMin, 26);
  assert.equal(s.completedWorkouts, 1);
  assert.equal(s.plannedWorkouts, 15);
  assert.equal(s.programCompletionPct, 7);
  const byId = new Map(sessions.map((x) => [x.id, x]));
  const prs = personalRecords(sets, byId);
  assert.equal(prs.find((r) => r.exerciseId === 'sq').bestWeight.weightKg, 100);
  assert.equal(exerciseProgression(sets, byId, 'sq')[0].volumeKg, 500);
});

function lastEntry({ weight = 100, reps = [5, 5, 5, 5], rpe = [7, 7, 7, 7], targetRpe = 7, pain = false }) {
  return {
    session: { date: '2026-12-06', targetRpe, painFlag: pain, fatigueFlag: false },
    prescription: { sets: 4, reps: 5, rpe: targetRpe },
    sets: reps.map((r, i) => ({ weightKg: weight, reps: r, rpe: rpe[i] ?? null, completed: true })),
  };
}
const weeks = buildDefaultTemplate().weeks;
const squat = { exerciseType: 'weighted', region: 'lower', increment: 2.5, sets: 4, reps: 5 };
const bench = { exerciseType: 'weighted', region: 'upper', increment: 2.5, sets: 4, reps: 5 };

test('progression: increase only when every criterion is met', () => {
  let s = suggestNextLoad({ ex: bench, targetWeekIndex: 1, weeks, last: lastEntry({}) });
  assert.equal(s.action, 'increase');
  assert.equal(s.weightKg, 102.5);
  s = suggestNextLoad({ ex: squat, targetWeekIndex: 1, weeks, last: lastEntry({ rpe: [6, 6, 6, 6] }) });
  assert.equal(s.weightKg, 105, 'lower body +5% when clearly easy');
  s = suggestNextLoad({ ex: squat, targetWeekIndex: 1, weeks, last: lastEntry({ reps: [5, 5, 5, 4] }) });
  assert.equal(s.action, 'maintain');
  s = suggestNextLoad({ ex: squat, targetWeekIndex: 1, weeks, last: lastEntry({ reps: [5, 5, 5] }) });
  assert.equal(s.action, 'maintain', 'missing set blocks increase');
  s = suggestNextLoad({ ex: squat, targetWeekIndex: 1, weeks, last: lastEntry({ rpe: [7, 7, 8.5, 9] }) });
  assert.equal(s.action, 'maintain', 'RPE above range blocks increase');
  s = suggestNextLoad({ ex: squat, targetWeekIndex: 1, weeks, last: lastEntry({ rpe: [] }) });
  assert.equal(s.action, 'maintain', 'missing RPE blocks increase');
  s = suggestNextLoad({ ex: squat, targetWeekIndex: 1, weeks, last: lastEntry({ pain: true }) });
  assert.equal(s.action, 'reduce');
  s = suggestNextLoad({ ex: squat, targetWeekIndex: 0, weeks, last: null });
  assert.equal(s.action, 'establish');
  assert.equal(s.weightKg, null);
  s = suggestNextLoad({ ex: bench, targetWeekIndex: 2, weeks, last: lastEntry({ rpe: [8, 8, 8, 8], targetRpe: 8 }) });
  assert.equal(s.action, 'maintain', 'week 3 maintains at target RPE');
  s = suggestNextLoad({ ex: { ...bench, increment: 2.5 }, targetWeekIndex: 1, weeks, last: lastEntry({ weight: 20 }) });
  assert.equal(s.action, 'maintain', 'increment larger than 2.5% → maintain');
});

test('workout: progress ignores skipped exercises', () => {
  const session = { exercises: [{ key: 'a', skipped: false }, { key: 'b', skipped: true }] };
  const sets = [{ exerciseKey: 'a', completed: true }, { exerciseKey: 'a', completed: false }, { exerciseKey: 'b', completed: false }];
  assert.deepEqual(sessionProgress(session, sets), { done: 1, total: 2, pct: 50 });
});

test('backup: validation rejects bad input and strips prototype keys', () => {
  assert.equal(validateBackup(null).ok, false);
  assert.equal(validateBackup({ format: 'other', schemaVersion: 1, data: {} }).ok, false);
  assert.equal(validateBackup({ format: BACKUP_FORMAT, schemaVersion: 99, data: {} }).ok, false);
  const raw = JSON.parse(`{"format":"${BACKUP_FORMAT}","schemaVersion":1,"data":{
    "workoutSessions":[{"id":"s1","blockId":"b","dayIndex":0,"status":"completed","date":"2026-12-06","exercises":[],"__proto__":{"polluted":true}}],
    "exerciseSets":[{"id":"x1","sessionId":"s1","exerciseId":"e","setIndex":0,"weightKg":50,"reps":5,"completed":true},
                    {"id":"x2","sessionId":"missing","exerciseId":"e","setIndex":0,"completed":true}],
    "bodyWeightRecords":[{"id":"w","date":"2026-12-06","weightKg":86}]}}`);
  const result = validateBackup(raw);
  assert.equal(result.ok, true, result.errors.join('; '));
  assert.equal(result.counts.exerciseSets, 1, 'orphan set dropped');
  assert.equal(result.warnings.length, 1);
  assert.equal(Object.hasOwn(result.backup.data.workoutSessions[0], '__proto__'), false);
  assert.equal({}.polluted, undefined);
  const bad = structuredClone(raw);
  bad.data.exerciseSets[0].weightKg = 5000;
  assert.equal(validateBackup(bad).ok, false);
  const badDate = structuredClone(raw);
  badDate.data.bodyWeightRecords[0].date = '2026-13-01';
  assert.equal(validateBackup(badDate).ok, false);
});

test('csv: escapes quotes and neutralises formulas', () => {
  const sessions = [{ id: 's', blockId: 'b', date: '2026-12-06', weekIndex: 0, dayIndex: 0, title: 'Push, "A"', status: 'completed', notes: '=HYPERLINK("x")' }];
  const sets = [{ sessionId: 's', exerciseOrder: 0, setIndex: 0, exerciseName: 'Bench', exerciseType: 'weighted', weightKg: 80, reps: 5, completed: true, notes: '' }];
  const csv = buildCsv(sessions, sets, new Map([['b', { name: 'Block 1' }]]));
  const row = csv.split('\r\n')[1];
  assert.ok(row.includes('"Push, ""A"""'));
  assert.ok(row.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(row.includes('93.3'), 'e1RM column');
});
