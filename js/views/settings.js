// SETTINGS screen: profile, preferences, nutrition, exercises, blocks, backup/restore and status.

import { h, toast, field, checkboxRow, showDialog, confirmAction } from '../dom.js';
import {
  getSettings, saveSettings, getProfile, saveProfile, getExercises, logBodyWeight, invalidateCaches,
} from '../store.js';
import { getActiveBlock, changeBlockStart, getBlocks } from '../program.js';
import { getAllSessions } from '../workout.js';
import { getAll, getMeta, countAll, clearAllStores, DB_VERSION } from '../db.js';
import { exportJsonBackup, exportCsv, validateBackup, importBackup, MAX_IMPORT_BYTES } from '../backup.js';
import { ensureSeedData } from '../seed.js';
import { initTimers } from '../timer-engine.js';
import { exerciseEditorDialog, newBlockDialog, CATEGORY_LABELS } from './shared.js';
import { APP_VERSION } from '../version.js';
import {
  formatDate, formatDateTime, isISODate, parseNumber, sundayOnOrBefore, todayISO, unitToKg, weightInputValue, formatNumber,
} from '../util.js';

/** Build a validated, auto-saving text/number input. */
function autoInput({ value, inputmode = 'text', parse = (v) => v, onSave, label, hint, maxlength }) {
  const input = h('input', { type: 'text', inputmode, class: 'input', value: value ?? '', maxlength });
  let timer = null;
  const commit = async () => {
    clearTimeout(timer);
    const parsed = parse(input.value);
    if (parsed === undefined) { input.setAttribute('aria-invalid', 'true'); return; }
    input.setAttribute('aria-invalid', 'false');
    try { await onSave(parsed); } catch (error) { toast(`Could not save: ${error.message}`, { variant: 'error' }); }
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(commit, 600); });
  input.addEventListener('change', commit);
  return field(label, input, hint);
}

const numberParser = (min, max, { integer = false, allowEmpty = false } = {}) => (raw) => {
  const value = parseNumber(raw);
  if (value === null) return allowEmpty ? null : undefined;
  if (Number.isNaN(value) || value < min || value > max || (integer && !Number.isInteger(value))) return undefined;
  return value;
};

function section(title, ...children) {
  return h('section', { class: 'card' }, h('h2', { class: 'card__title card__title--sm' }, title), children);
}

export async function render(root, params, app) {
  const [settings, profile, block, exercises, lastBackup, counts] = await Promise.all([
    getSettings(), getProfile(), getActiveBlock(), getExercises(), getMeta('lastBackupAt'), countAll().catch(() => null),
  ]);
  const unit = settings.weightUnit;
  root.append(h('h1', { class: 'page-title' }, 'Settings'));

  // ----- Athlete -----
  root.append(section('Athlete',
    autoInput({ label: 'Name', value: profile.name, maxlength: 60, onSave: (v) => saveProfile({ name: v.trim().slice(0, 60) }) }),
    autoInput({ label: 'Age', value: String(profile.age ?? ''), inputmode: 'numeric', parse: numberParser(10, 100, { integer: true, allowEmpty: true }), onSave: (v) => saveProfile({ age: v }) }),
    autoInput({
      label: `Body weight (${unit})`, value: weightInputValue(profile.bodyWeightKg, unit), inputmode: 'decimal',
      hint: 'Also logs today’s body-weight entry.',
      parse: (raw) => { const v = numberParser(unit === 'lb' ? 44 : 20, unit === 'lb' ? 880 : 400)(raw); return v === undefined ? undefined : Math.round(unitToKg(v, unit) * 100) / 100; },
      onSave: async (kg) => { await saveProfile({ bodyWeightKg: kg }); await logBodyWeight(todayISO(), kg); toast('Body weight saved', { duration: 1500 }); },
    })));

  // ----- Training -----
  const startDate = h('input', { type: 'date', class: 'input', value: block?.startDate || '', disabled: !block });
  startDate.addEventListener('change', async () => {
    if (!block || !isISODate(startDate.value)) return;
    const chosen = startDate.value;
    const sunday = sundayOnOrBefore(chosen);
    await changeBlockStart(block, sunday);
    startDate.value = sunday;
    toast(`Program starts ${formatDate(sunday)}${sunday !== chosen ? ' (moved to Sunday)' : ''}`, { variant: 'success' });
  });
  const unitSel = h('select', { class: 'input', onchange: async (e) => { await saveSettings({ weightUnit: e.target.value }); app.refresh(); } },
    h('option', { value: 'kg' }, 'Kilograms (kg)'), h('option', { value: 'lb' }, 'Pounds (lb)'));
  unitSel.value = unit;
  const autoRest = h('input', { type: 'checkbox', checked: settings.autoRestTimer, onchange: (e) => saveSettings({ autoRestTimer: e.target.checked }) });
  const sound = h('input', { type: 'checkbox', checked: settings.sound, onchange: (e) => saveSettings({ sound: e.target.checked }) });
  const theme = h('select', { class: 'input', onchange: (e) => saveSettings({ theme: e.target.value }) },
    h('option', { value: 'dark' }, 'Dark'), h('option', { value: 'light' }, 'Light'));
  theme.value = settings.theme;

  root.append(section('Training & app',
    field('Program start date (active block)', startDate, 'Weeks start on Sunday. Logged workouts keep their dates.'),
    field('Weight unit', unitSel, 'Data is stored in kg; display converts.'),
    autoInput({ label: 'Default rest (seconds)', value: String(settings.defaultRestSec), inputmode: 'numeric', parse: numberParser(10, 900, { integer: true }), onSave: (v) => saveSettings({ defaultRestSec: v }) }),
    checkboxRow(autoRest, 'Start rest timer automatically', 'After each completed set.'),
    checkboxRow(sound, 'Sound', 'Beeps for rest end, HIIT intervals and the 55/60-minute alerts (app must be open).'),
    field('Theme', theme)));

  // ----- Nutrition -----
  const n = settings.nutrition;
  const saveNutrition = (key) => async (v) => saveSettings({ nutrition: { ...(await getSettings()).nutrition, [key]: v } });
  root.append(section('Daily nutrition targets',
    h('div', { class: 'grid-2' },
      autoInput({ label: 'Calories (kcal)', value: n.calories ?? '', inputmode: 'numeric', parse: numberParser(0, 10000, { integer: true, allowEmpty: true }), onSave: saveNutrition('calories') }),
      autoInput({ label: 'Protein (g)', value: n.proteinG ?? '', inputmode: 'numeric', parse: numberParser(0, 1000, { integer: true, allowEmpty: true }), onSave: saveNutrition('proteinG') }),
      autoInput({ label: 'Carbohydrate (g)', value: n.carbsG ?? '', inputmode: 'numeric', parse: numberParser(0, 2000, { integer: true, allowEmpty: true }), onSave: saveNutrition('carbsG') }),
      autoInput({ label: 'Fat (g)', value: n.fatG ?? '', inputmode: 'numeric', parse: numberParser(0, 1000, { integer: true, allowEmpty: true }), onSave: saveNutrition('fatG') }),
      autoInput({ label: 'Water (L)', value: n.waterL ?? '', inputmode: 'decimal', parse: numberParser(0, 15, { allowEmpty: true }), onSave: saveNutrition('waterL') })),
    h('p', { class: 'muted small' }, 'Targets are shown on the Today screen. Defaults are rough starting points, not medical advice.')));

  // ----- Exercises -----
  const exList = h('ul', { class: 'ex-list' }, exercises.map((ex) => h('li', {},
    h('button', {
      type: 'button', class: ['ex-list__item', ex.hidden && 'is-hidden'],
      onclick: async () => { if (await exerciseEditorDialog(ex)) app.refresh(); },
    },
    h('span', { class: 'strong' }, ex.name),
    h('span', { class: 'muted small' }, `${CATEGORY_LABELS[ex.category] || ex.category} · ${ex.type}${ex.hidden ? ' · hidden' : ''}${ex.builtIn ? '' : ' · custom'}`)))));
  root.append(section('Exercise library',
    h('button', { type: 'button', class: 'btn btn--ghost', onclick: async () => { if (await exerciseEditorDialog(null)) app.refresh(); } }, '+ New exercise'),
    h('details', { class: 'howto' }, h('summary', {}, `All exercises (${exercises.length})`), exList)));

  // ----- Blocks -----
  root.append(section('Training blocks',
    h('p', { class: 'muted small' }, 'Start another block from the template after this one. Past blocks and their workouts are kept.'),
    h('button', { type: 'button', class: 'btn btn--ghost', onclick: async () => { if (await newBlockDialog()) app.refresh(); } }, 'Create new training block')));

  // ----- Data -----
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
  fileInput.addEventListener('change', () => { const file = fileInput.files?.[0]; fileInput.value = ''; if (file) handleImport(file, app); });
  root.append(section('Backup & data',
    h('p', { class: 'small' }, 'Last backup: ', h('span', { class: 'strong' }, lastBackup ? formatDateTime(lastBackup) : 'never')),
    h('div', { class: 'btn-col' },
      h('button', {
        type: 'button', class: 'btn btn--primary',
        onclick: async () => {
          try {
            const result = await exportJsonBackup();
            if (result !== 'cancelled') { toast('Backup created', { variant: 'success' }); app.refresh(); }
          } catch (error) { toast(`Backup failed: ${error.message}`, { variant: 'error' }); }
        },
      }, 'Export JSON backup'),
      h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => fileInput.click() }, 'Import JSON backup'),
      h('button', {
        type: 'button', class: 'btn btn--ghost',
        onclick: async () => {
          try {
            const [sessions, sets, blocks] = await Promise.all([getAllSessions(), getAll('exerciseSets'), getBlocks()]);
            const result = await exportCsv(sessions, sets, new Map(blocks.map((b) => [b.id, b])));
            if (result !== 'cancelled') toast('CSV exported', { variant: 'success' });
          } catch (error) { toast(`CSV export failed: ${error.message}`, { variant: 'error' }); }
        },
      }, 'Export workouts as CSV'),
      fileInput),
    h('p', { class: 'muted small' }, 'On iPhone the share sheet opens: choose “Save to Files”. Keep a recent backup outside the app.'),
    h('hr', { class: 'divider' }),
    h('button', { type: 'button', class: 'btn btn--danger-ghost', onclick: () => deleteAllData(app) }, 'Delete all data')));

  // ----- Status -----
  const offline = app.offlineStatus();
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted().catch(() => false) : false;
  let usage = '';
  if (navigator.storage?.estimate) {
    const est = await navigator.storage.estimate().catch(() => null);
    if (est?.usage != null) usage = `${formatNumber(est.usage / 1024, 0)} KB used`;
  }
  const records = counts ? `${counts.workoutSessions} workouts · ${counts.exerciseSets} sets · ${counts.bodyWeightRecords} weigh-ins` : 'unavailable';
  root.append(section('Status',
    h('dl', { class: 'status-list' },
      h('dt', {}, 'App version'), h('dd', {}, `${APP_VERSION} (data schema v${DB_VERSION})`),
      h('dt', {}, 'Offline availability'), h('dd', { class: offline.ready ? 'ok-text' : 'warn-text' }, offline.text),
      h('dt', {}, 'Local database'), h('dd', { class: counts ? 'ok-text' : 'error-text' }, counts ? `OK · ${records}` : 'Not available'),
      h('dt', {}, 'Persistent storage'), h('dd', {}, persisted ? 'Granted' : 'Not guaranteed'),
      usage ? h('dt', {}, 'Storage') : null, usage ? h('dd', {}, usage) : null,
      h('dt', {}, 'Last backup'), h('dd', {}, lastBackup ? formatDateTime(lastBackup) : 'Never')),
    h('p', { class: 'muted small' },
      'All data stays on this device. Nothing is sent anywhere. iOS can remove website data — for example after a long time without use, when storage is low, or if you clear Safari website data. Adding the app to your Home Screen and exporting regular backups protects your records.')));
}

async function handleImport(file, app) {
  if (file.size > MAX_IMPORT_BYTES) { toast('File is too large to be a backup.', { variant: 'error' }); return; }
  let raw;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    toast('This file is not valid JSON.', { variant: 'error' });
    return;
  }
  const result = validateBackup(raw);
  if (!result.ok) {
    await showDialog({
      title: 'Backup not imported',
      content: [h('p', {}, 'The file did not pass validation. Nothing was changed.'), h('ul', { class: 'small' }, result.errors.map((e) => h('li', {}, e)))],
      buttons: [{ label: 'OK', value: true, variant: 'primary' }],
    });
    return;
  }
  const c = result.counts;
  const replace = h('input', { type: 'radio', name: 'import-mode', value: 'replace' });
  const merge = h('input', { type: 'radio', name: 'import-mode', value: 'merge', checked: true });
  const mode = await showDialog({
    title: 'Import backup',
    content: [
      h('p', {}, `Exported ${formatDateTime(raw.exportedAt)} · app ${String(raw.appVersion || '?')}`),
      h('p', { class: 'small' }, `${c.workoutSessions} workouts, ${c.exerciseSets} sets, ${c.trainingBlocks} blocks, ${c.bodyWeightRecords} weigh-ins, ${c.exercises} exercises.`),
      result.warnings.length ? h('ul', { class: 'small warn-text' }, result.warnings.map((w) => h('li', {}, w))) : null,
      checkboxRow(merge, 'Merge', 'Add records from the backup; newer versions of existing records win.'),
      checkboxRow(replace, 'Replace', 'Delete all current data and restore exactly this backup.'),
    ],
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'Import', variant: 'primary', value: () => (replace.checked ? 'replace' : 'merge') },
    ],
  });
  if (!mode) return;
  if (mode === 'replace') {
    const ok = await confirmAction({
      title: 'Replace all data?',
      message: 'Current workouts, settings and history on this device will be replaced by the backup. Export a backup first if unsure.',
      confirmLabel: 'Replace data', danger: true, requireText: 'REPLACE',
    });
    if (!ok) return;
  }
  try {
    await app.flush();
    const stats = await importBackup(result.backup, mode);
    invalidateCaches();
    await ensureSeedData();
    invalidateCaches();
    await initTimers();
    app.applyTheme((await getSettings()).theme);
    toast(`Import complete: ${stats.written} records written${stats.skipped ? `, ${stats.skipped} unchanged` : ''}.`, { variant: 'success', duration: 5000 });
    app.navigate('#/today');
  } catch (error) {
    toast(`Import failed, nothing was changed: ${error.message}`, { variant: 'error', sticky: true });
  }
}

async function deleteAllData(app) {
  const ok = await confirmAction({
    title: 'Delete all data?',
    message: 'This permanently deletes every workout, set, body-weight entry, setting and training block on this device. This cannot be undone.',
    confirmLabel: 'Delete everything', danger: true, requireText: 'DELETE',
  });
  if (!ok) return;
  try {
    await app.flush();
    await clearAllStores();
    invalidateCaches();
    await ensureSeedData();
    invalidateCaches();
    await initTimers();
    app.applyTheme((await getSettings()).theme);
    toast('All data deleted. A fresh block was created.', { variant: 'success' });
    app.navigate('#/today');
  } catch (error) {
    toast(`Delete failed: ${error.message}`, { variant: 'error' });
  }
}
