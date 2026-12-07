// Dialogs and small UI pieces shared between screens.

import { h, field, checkboxRow, showDialog, toast } from '../dom.js';
import { getExercises, saveExercise, getSettings } from '../store.js';
import { getBlocks, getTemplates, createBlock, blockEndDate } from '../program.js';
import { addDays, formatDate, isISODate, sundayOnOrAfter, sundayOnOrBefore, todayISO, parseNumber, trimNumber } from '../util.js';

export const CATEGORY_LABELS = { lower: 'Lower body', push: 'Push', pull: 'Pull', power: 'Power', grip: 'Grip', core: 'Core', cardio: 'Cardio', other: 'Other' };
export const TYPE_LABELS = { weighted: 'Weighted (load × reps)', bodyweight: 'Bodyweight (reps, optional added load)', timed: 'Timed hold (seconds)', carry: 'Carry (load × distance)', cardio: 'Cardio (minutes)' };

export function prescriptionText(ex) {
  const side = ex.perSide ? '/side' : '';
  let target = '';
  if (ex.reps != null) target = `${ex.reps}${side} reps`;
  else if (ex.seconds != null) target = `${ex.seconds}s${side}`;
  else if (ex.distanceM != null) target = `${ex.distanceM} m`;
  else if (ex.minutes != null) target = `${ex.minutes} min`;
  const sets = ex.sets > 1 || ex.reps != null || ex.seconds != null || ex.distanceM != null ? `${ex.sets} × ` : '';
  return `${sets}${target}`.trim();
}

export function chips(ex) {
  return h('div', { class: 'chips' },
    h('span', { class: 'chip chip--strong' }, prescriptionText(ex)),
    ex.rpe != null ? h('span', { class: 'chip' }, `RPE ${ex.rpe}`) : null,
    ex.rest ? h('span', { class: 'chip' }, `Rest ${ex.rest}s`) : null,
    ex.intent === 'power' ? h('span', { class: 'chip chip--accent' }, 'Power') : null,
    ex.substitutedFrom ? h('span', { class: 'chip chip--warn' }, 'Substituted') : null);
}

/** Pick a replacement exercise. Returns { exerciseId, applyToRemaining } or null. */
export async function chooseExerciseDialog({ currentId, category, allowApplyToRemaining = true, title = 'Substitute exercise' }) {
  const exercises = await getExercises({ includeHidden: false });
  const sameCategory = exercises.filter((e) => e.category === category);
  const others = exercises.filter((e) => e.category !== category);
  const select = h('select', { class: 'input' },
    h('optgroup', { label: `Same category (${CATEGORY_LABELS[category] || category || 'Other'})` },
      sameCategory.map((e) => h('option', { value: e.id, selected: e.id === currentId }, e.name))),
    h('optgroup', { label: 'All other exercises' },
      others.map((e) => h('option', { value: e.id, selected: e.id === currentId }, `${e.name} · ${CATEGORY_LABELS[e.category] || e.category}`))));
  select.value = currentId;
  const applyAll = h('input', { type: 'checkbox' });
  return showDialog({
    title,
    content: [
      field('Replacement exercise', select),
      allowApplyToRemaining ? checkboxRow(applyAll, 'Also use for the remaining planned workouts', 'Past and started workouts are never changed.') : null,
    ],
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'Substitute', variant: 'primary', value: () => ({ exerciseId: select.value, applyToRemaining: applyAll.checked }) },
    ],
  });
}

export async function newBlockDialog() {
  const [blocks, templates] = await Promise.all([getBlocks(), getTemplates()]);
  const today = todayISO();
  const last = blocks[blocks.length - 1];
  const earliest = last && blockEndDate(last) >= today ? addDays(blockEndDate(last), 1) : today;
  const name = h('input', { type: 'text', class: 'input', maxlength: 80, value: `Block ${blocks.length + 1}` });
  const start = h('input', { type: 'date', class: 'input', value: sundayOnOrAfter(earliest) });
  const template = h('select', { class: 'input' }, templates.map((t) => h('option', { value: t.id }, t.name)));
  const error = h('p', { class: 'form-error', role: 'alert' });
  const result = await showDialog({
    title: 'New training block',
    content: [
      field('Name', name),
      field('Start date', start, 'Training weeks start on Sunday. Other dates move to the Sunday of that week.'),
      field('Program template', template),
      error,
    ],
    buttons: [
      { label: 'Cancel', value: null },
      {
        label: 'Create block', variant: 'primary',
        validate: () => {
          if (!name.value.trim()) { error.textContent = 'Please enter a name.'; return false; }
          if (!isISODate(start.value)) { error.textContent = 'Please choose a valid start date.'; return false; }
          return true;
        },
        value: () => ({ name: name.value.trim().slice(0, 80), startDate: sundayOnOrBefore(start.value), templateId: template.value }),
      },
    ],
  });
  if (!result) return null;
  const block = await createBlock(result);
  toast(`${block.name} created · starts ${formatDate(block.startDate)}`, { variant: 'success' });
  return block;
}

/** Create or edit an exercise in the library. Returns the saved exercise or null. */
export async function exerciseEditorDialog(existing = null) {
  const settings = await getSettings();
  const ex = existing || { name: '', type: 'weighted', category: 'push', region: 'upper', increment: 2.5, rest: settings.defaultRestSec, instructions: '', hidden: false };
  const name = h('input', { type: 'text', class: 'input', maxlength: 80, value: ex.name, required: true });
  const type = h('select', { class: 'input' }, Object.entries(TYPE_LABELS).map(([v, l]) => h('option', { value: v }, l)));
  type.value = ex.type;
  const category = h('select', { class: 'input' }, Object.entries(CATEGORY_LABELS).map(([v, l]) => h('option', { value: v }, l)));
  category.value = ex.category || 'other';
  const region = h('select', { class: 'input' },
    h('option', { value: 'upper' }, 'Upper body (+~2.5%)'),
    h('option', { value: 'lower' }, 'Lower body (+2.5–5%)'),
    h('option', { value: 'none' }, 'No load progression'));
  region.value = ex.region || 'none';
  const increment = h('input', { type: 'text', inputmode: 'decimal', class: 'input', value: trimNumber(ex.increment ?? 2.5) });
  const rest = h('input', { type: 'text', inputmode: 'numeric', class: 'input', value: String(ex.rest ?? 90) });
  const instructions = h('textarea', { class: 'input', rows: 4, maxlength: 1000, value: ex.instructions || '' });
  const hidden = h('input', { type: 'checkbox', checked: Boolean(ex.hidden) });
  const error = h('p', { class: 'form-error', role: 'alert' });

  const result = await showDialog({
    title: existing ? 'Edit exercise' : 'New exercise',
    content: [
      field('Name', name), field('Tracking type', type), field('Category', category), field('Progression', region),
      field('Smallest load increment (kg)', increment), field('Default rest (seconds)', rest),
      field('Instructions', instructions),
      checkboxRow(hidden, 'Hide from substitution lists', 'History is kept. Exercises are never deleted because past workouts reference them.'),
      error,
    ],
    buttons: [
      { label: 'Cancel', value: null },
      {
        label: 'Save', variant: 'primary',
        validate: () => {
          const inc = parseNumber(increment.value);
          const restSec = parseNumber(rest.value);
          if (!name.value.trim()) { error.textContent = 'Name is required.'; return false; }
          if (!(inc >= 0 && inc <= 50)) { error.textContent = 'Increment must be between 0 and 50 kg.'; return false; }
          if (!(Number.isInteger(restSec) && restSec >= 0 && restSec <= 900)) { error.textContent = 'Rest must be 0–900 seconds.'; return false; }
          return true;
        },
        value: () => ({
          ...ex,
          name: name.value.trim().slice(0, 80),
          type: type.value,
          category: category.value,
          region: region.value,
          increment: parseNumber(increment.value),
          rest: parseNumber(rest.value),
          instructions: instructions.value.slice(0, 1000),
          hidden: hidden.checked,
          builtIn: Boolean(ex.builtIn),
        }),
      },
    ],
  });
  if (!result) return null;
  return saveExercise(result);
}

export function emptyState(title, message, action) {
  return h('section', { class: 'card empty' }, h('h2', { class: 'card__title' }, title), h('p', { class: 'muted' }, message), action || null);
}
