// JSON backup/restore and CSV export.
// Imported files are parsed with JSON.parse only (never evaluated), validated record by record,
// stripped of prototype-polluting keys, and written in ONE transaction so a failure leaves the
// database untouched.

import { transaction, reqP, DB_VERSION, setMeta } from './db.js';
import { APP_VERSION } from './version.js';
import { isISODate, isPlainObject, nowISO, todayISO } from './util.js';
import { epley1RM } from './progress-calc.js';

export const BACKUP_FORMAT = 'bjj-performance-backup';
export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
const BACKUP_STORES = ['athleteProfile', 'settings', 'exercises', 'programTemplates', 'trainingBlocks', 'workoutSessions', 'exerciseSets', 'bodyWeightRecords'];
const MAX_RECORDS = 100000;
const MAX_STRING = 10000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const EXERCISE_TYPES = new Set(['weighted', 'bodyweight', 'timed', 'carry', 'cardio']);
const SESSION_STATUS = new Set(['in_progress', 'completed']);

export async function buildBackup() {
  const data = await transaction(BACKUP_STORES, 'readonly', async (s) => {
    const out = {};
    for (const name of BACKUP_STORES) out[name] = await reqP(s[name].getAll());
    return out;
  });
  const exerciseSubstitutions = [];
  for (const block of data.trainingBlocks) {
    for (const [dayIndex, map] of Object.entries(block.substitutions || {})) {
      for (const [slot, exerciseId] of Object.entries(map)) exerciseSubstitutions.push({ blockId: block.id, dayIndex: Number(dayIndex), slot, exerciseId });
    }
  }
  return {
    format: BACKUP_FORMAT,
    schemaVersion: DB_VERSION,
    appVersion: APP_VERSION,
    exportedAt: nowISO(),
    data,
    exerciseSubstitutions,
  };
}

// ---------- validation ----------

/** Deep copy that keeps only JSON data and drops dangerous keys. */
function sanitize(value, depth = 0) {
  if (depth > 20) throw new Error('Backup is nested too deeply.');
  if (value === null || typeof value === 'number' || typeof value === 'boolean') {
    if (typeof value === 'number' && !Number.isFinite(value)) return null;
    return value;
  }
  if (typeof value === 'string') {
    if (value.length > MAX_STRING) throw new Error('Backup contains an unexpectedly long text value.');
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => sanitize(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [key, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      out[key] = sanitize(v, depth + 1);
    }
    return out;
  }
  return null;
}

const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200;
const numOrNull = (v, min, max) => v == null || (typeof v === 'number' && v >= min && v <= max);

const RECORD_CHECKS = {
  athleteProfile: (r) => r.id === 'me' || 'id must be "me"',
  settings: (r) => r.id === 'app' || 'id must be "app"',
  exercises: (r) => (isId(r.id) && typeof r.name === 'string' && r.name.length <= 120 && EXERCISE_TYPES.has(r.type)) || 'invalid exercise',
  programTemplates: (r) => (isId(r.id) && Array.isArray(r.days)) || 'invalid template',
  trainingBlocks: (r) => (isId(r.id) && isISODate(r.startDate) && Array.isArray(r.days) && r.days.length > 0 && r.days.length <= 366 && Array.isArray(r.weeks)) || 'invalid training block',
  workoutSessions: (r) => (isId(r.id) && isId(r.blockId) && Number.isInteger(r.dayIndex) && SESSION_STATUS.has(r.status) && isISODate(r.date) && Array.isArray(r.exercises)) || 'invalid workout session',
  exerciseSets: (r) => (isId(r.id) && isId(r.sessionId) && isId(r.exerciseId) && Number.isInteger(r.setIndex) &&
    numOrNull(r.weightKg, 0, 1000) && numOrNull(r.reps, 0, 1000) && numOrNull(r.seconds, 0, 86400) &&
    numOrNull(r.distanceM, 0, 100000) && numOrNull(r.minutes, 0, 1440) && numOrNull(r.rpe, 0, 10) &&
    typeof r.completed === 'boolean') || 'invalid set',
  bodyWeightRecords: (r) => (isId(r.id) && isISODate(r.date) && typeof r.weightKg === 'number' && r.weightKg >= 20 && r.weightKg <= 400) || 'invalid body-weight record',
};

/** Upgrade older backup formats step by step. Version 1 is current. */
function migrateBackup(backup) {
  return backup;
}

/**
 * Returns { ok, errors, warnings, backup, counts }. Only a sanitized copy is ever imported.
 */
export function validateBackup(raw) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(raw)) return { ok: false, errors: ['The file is not a backup object.'], warnings };
  if (raw.format !== BACKUP_FORMAT) errors.push('This file is not a BJJ Performance backup.');
  if (!Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) errors.push('Missing or invalid schema version.');
  else if (raw.schemaVersion > DB_VERSION) errors.push(`Backup was created by a newer app version (schema ${raw.schemaVersion}). Update the app first.`);
  if (!isPlainObject(raw.data)) errors.push('Backup has no data section.');
  if (errors.length) return { ok: false, errors, warnings };

  let backup;
  try {
    backup = migrateBackup(sanitize(raw));
  } catch (error) {
    return { ok: false, errors: [error.message], warnings };
  }

  const counts = {};
  for (const store of BACKUP_STORES) {
    const list = backup.data[store] ?? [];
    if (!Array.isArray(list)) { errors.push(`"${store}" must be a list.`); continue; }
    if (list.length > MAX_RECORDS) { errors.push(`"${store}" has too many records.`); continue; }
    const seen = new Set();
    list.forEach((record, i) => {
      if (!isPlainObject(record)) { errors.push(`${store} #${i + 1}: not an object.`); return; }
      const result = RECORD_CHECKS[store](record);
      if (result !== true) errors.push(`${store} #${i + 1}: ${result}.`);
      if (seen.has(record.id)) errors.push(`${store} #${i + 1}: duplicate id.`);
      seen.add(record.id);
    });
    backup.data[store] = list;
    counts[store] = list.length;
  }
  if (errors.length > 20) errors.splice(20, errors.length - 20, `…and more problems.`);
  if (errors.length) return { ok: false, errors, warnings };

  const sessionIds = new Set(backup.data.workoutSessions.map((s) => s.id));
  const orphans = backup.data.exerciseSets.filter((s) => !sessionIds.has(s.sessionId));
  if (orphans.length) {
    warnings.push(`${orphans.length} set(s) without a matching workout will be skipped.`);
    backup.data.exerciseSets = backup.data.exerciseSets.filter((s) => sessionIds.has(s.sessionId));
    counts.exerciseSets = backup.data.exerciseSets.length;
  }

  if (Array.isArray(backup.exerciseSubstitutions)) {
    const blocks = new Map(backup.data.trainingBlocks.map((b) => [b.id, b]));
    for (const sub of backup.exerciseSubstitutions) {
      if (!isPlainObject(sub) || !blocks.has(sub.blockId) || !Number.isInteger(sub.dayIndex) || !isId(sub.slot) || !isId(sub.exerciseId)) continue;
      const block = blocks.get(sub.blockId);
      block.substitutions = isPlainObject(block.substitutions) ? block.substitutions : {};
      const day = isPlainObject(block.substitutions[sub.dayIndex]) ? block.substitutions[sub.dayIndex] : {};
      if (!day[sub.slot]) day[sub.slot] = sub.exerciseId;
      block.substitutions[sub.dayIndex] = day;
    }
  }
  return { ok: true, errors, warnings, backup, counts };
}

/**
 * mode 'replace': wipe backed-up stores and write the backup.
 * mode 'merge': add new records; replace existing ones only when the backup copy is newer.
 */
export async function importBackup(backup, mode) {
  if (mode !== 'replace' && mode !== 'merge') throw new Error('Unknown import mode.');
  const stores = [...BACKUP_STORES, 'activeTimers'];
  const stats = { written: 0, skipped: 0 };
  await transaction(stores, 'readwrite', async (s) => {
    if (mode === 'replace') {
      for (const name of stores) s[name].clear();
    }
    for (const name of BACKUP_STORES) {
      for (const record of backup.data[name]) {
        if (mode === 'merge') {
          const existing = await reqP(s[name].get(record.id));
          if (existing && String(existing.updatedAt || '') >= String(record.updatedAt || '')) { stats.skipped++; continue; }
        }
        s[name].put(record);
        stats.written++;
      }
    }
  });
  return stats;
}

// ---------- files ----------

/** Share sheet (iOS Files / AirDrop) when available, download otherwise. */
export async function saveFile(blob, filename) {
  try {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    }
  } catch (error) {
    if (error && error.name === 'AbortError') return 'cancelled';
    // NotAllowedError etc.: fall through to download
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'downloaded';
}

export async function exportJsonBackup() {
  const backup = await buildBackup();
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const result = await saveFile(blob, `bjj-performance-backup-${todayISO()}.json`);
  if (result !== 'cancelled') await setMeta('lastBackupAt', backup.exportedAt);
  return result;
}

// ---------- CSV ----------

function csvCell(value) {
  if (value == null) return '';
  let text = String(value);
  // Neutralise spreadsheet formula injection in text cells.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildCsv(sessions, sets, blocksById) {
  const sessionsById = new Map(sessions.map((s) => [s.id, s]));
  const header = ['date', 'block', 'week', 'day', 'workout', 'status', 'exercise', 'exercise_type', 'set', 'weight_kg', 'reps', 'seconds', 'distance_m', 'minutes', 'rpe', 'completed', 'est_1rm_kg', 'set_notes', 'session_notes'];
  const rows = [header];
  const sorted = sets
    .filter((set) => sessionsById.has(set.sessionId))
    .sort((a, b) => {
      const sa = sessionsById.get(a.sessionId);
      const sb = sessionsById.get(b.sessionId);
      return sa.date.localeCompare(sb.date) || (sa.startedAt || '').localeCompare(sb.startedAt || '') ||
        a.exerciseOrder - b.exerciseOrder || a.setIndex - b.setIndex;
    });
  for (const set of sorted) {
    const session = sessionsById.get(set.sessionId);
    const est = set.exerciseType === 'weighted' && set.completed ? epley1RM(set.weightKg, set.reps) : null;
    rows.push([
      session.date,
      blocksById.get(session.blockId)?.name || session.blockName || '',
      (session.weekIndex ?? 0) + 1,
      (session.dayIndex ?? 0) + 1,
      session.title,
      session.status,
      set.exerciseName,
      set.exerciseType,
      set.setIndex + 1,
      set.weightKg,
      set.reps,
      set.seconds,
      set.distanceM,
      set.minutes,
      set.rpe,
      set.completed ? 'yes' : 'no',
      est ? est.toFixed(1) : '',
      set.notes || '',
      session.notes || '',
    ]);
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export async function exportCsv(sessions, sets, blocksById) {
  const csv = buildCsv(sessions, sets, blocksById);
  const blob = new Blob(['﻿', csv], { type: 'text/csv' });
  return saveFile(blob, `bjj-performance-workouts-${todayISO()}.csv`);
}
