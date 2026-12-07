// Settings, athlete profile, exercise library and body-weight records.

import { get, getAll, put, remove } from './db.js';
import { emit } from './events.js';
import { uid, nowISO, isPlainObject } from './util.js';
import { DEFAULT_HIIT } from './hiit.js';

export const DEFAULT_SETTINGS = {
  id: 'app',
  weightUnit: 'kg',
  defaultRestSec: 90,
  autoRestTimer: true,
  sound: true,
  theme: 'dark',
  activeBlockId: null,
  hiitConfig: { ...DEFAULT_HIIT },
  nutrition: { calories: 2600, proteinG: 175, carbsG: 280, fatG: 80, waterL: 3 },
  updatedAt: null,
};

export const DEFAULT_PROFILE = { id: 'me', name: '', age: 46, bodyWeightKg: 86, updatedAt: null };

/** Fill missing keys (one level of nested objects) without overwriting user values. */
export function mergeDefaults(defaults, value) {
  const out = { ...defaults, ...(isPlainObject(value) ? value : {}) };
  for (const [key, def] of Object.entries(defaults)) {
    if (isPlainObject(def)) out[key] = { ...def, ...(isPlainObject(value?.[key]) ? value[key] : {}) };
  }
  return out;
}

let settingsCache = null;
let exerciseCache = null;

export function invalidateCaches() {
  settingsCache = null;
  exerciseCache = null;
}

export async function getSettings() {
  if (!settingsCache) settingsCache = mergeDefaults(DEFAULT_SETTINGS, await get('settings', 'app'));
  return settingsCache;
}

export async function saveSettings(patch) {
  const next = { ...(await getSettings()), ...patch, id: 'app', updatedAt: nowISO() };
  await put('settings', next);
  settingsCache = next;
  emit('settings-changed', next);
  return next;
}

export async function getProfile() {
  return mergeDefaults(DEFAULT_PROFILE, await get('athleteProfile', 'me'));
}

export async function saveProfile(patch) {
  const next = { ...(await getProfile()), ...patch, id: 'me', updatedAt: nowISO() };
  await put('athleteProfile', next);
  return next;
}

export async function getExercises({ includeHidden = true } = {}) {
  if (!exerciseCache) {
    exerciseCache = (await getAll('exercises')).sort((a, b) => a.name.localeCompare(b.name));
  }
  return includeHidden ? exerciseCache : exerciseCache.filter((e) => !e.hidden);
}

export async function getExerciseMap() {
  return new Map((await getExercises()).map((e) => [e.id, e]));
}

export async function saveExercise(exercise) {
  const now = nowISO();
  const record = { ...exercise, id: exercise.id || `ex-custom-${uid()}`, createdAt: exercise.createdAt || now, updatedAt: now };
  await put('exercises', record);
  exerciseCache = null;
  emit('data-changed');
  return record;
}

export async function getBodyWeightRecords() {
  return (await getAll('bodyWeightRecords')).sort((a, b) => a.date.localeCompare(b.date));
}

/** One record per date: logging again on the same day updates it. */
export async function logBodyWeight(date, weightKg) {
  const records = await getBodyWeightRecords();
  const existing = records.find((r) => r.date === date);
  const now = nowISO();
  const record = existing
    ? { ...existing, weightKg, updatedAt: now }
    : { id: uid(), date, weightKg, createdAt: now, updatedAt: now };
  await put('bodyWeightRecords', record);
  emit('data-changed');
  return record;
}

export async function deleteBodyWeight(id) {
  await remove('bodyWeightRecords', id);
  emit('data-changed');
}
