// PROGRAM screen: Sunday–Saturday calendar of the block, day details, rescheduling,
// plan-level substitutions, start date and additional blocks.

import { h, toast, showDialog, confirmAction, field } from '../dom.js';
import { getSettings, getExerciseMap, saveSettings } from '../store.js';
import {
  getBlocks, dayDate, dayEntriesForDate, blockEndDate, rescheduleDay, setSubstitution, resolvePrescriptions,
  isRescheduled, changeBlockStart, workoutDays, weekIndexOfDay,
} from '../program.js';
import { getSessionsForBlock, latestSessionForDay, exerciseSnapshot } from '../workout.js';
import { chips, chooseExerciseDialog, newBlockDialog, emptyState } from './shared.js';
import { addDays, formatDate, todayISO, isISODate, sundayOnOrBefore, parseISODate } from '../util.js';

let selected = { blockId: null, dayIndex: null };

export async function render(root, params, app) {
  const [blocks, settings, exerciseMap] = await Promise.all([getBlocks(), getSettings(), getExerciseMap()]);
  if (!blocks.length) {
    root.append(emptyState('No training blocks', 'Create your first block to get a plan.',
      h('button', { type: 'button', class: 'btn btn--primary', onclick: async () => { if (await newBlockDialog()) app.refresh(); } }, 'Create block')));
    return;
  }
  const wantedId = params.block || selected.blockId || settings.activeBlockId;
  const block = blocks.find((b) => b.id === wantedId) || blocks[blocks.length - 1];
  if (selected.blockId !== block.id) selected = { blockId: block.id, dayIndex: null };
  const sessions = await getSessionsForBlock(block.id);
  const today = todayISO();

  const statusOf = (day) => {
    const session = latestSessionForDay(sessions, day.index);
    if (session?.status === 'completed') return 'completed';
    if (session?.status === 'in_progress') return 'in-progress';
    if (day.type === 'rest') return 'rest';
    return dayDate(block, day.index) < today ? 'missed' : 'planned';
  };

  if (selected.dayIndex == null) {
    selected.dayIndex = dayEntriesForDate(block, today)[0]?.index ?? 0;
  }

  // ----- Block header -----
  const isActive = settings.activeBlockId === block.id;
  const completed = new Set(sessions.filter((s) => s.status === 'completed').map((s) => s.dayIndex));
  const plannedWorkouts = workoutDays(block);
  const doneCount = plannedWorkouts.filter((d) => completed.has(d.index)).length;

  const blockSelect = blocks.length > 1 ? h('select', {
    class: 'input', 'aria-label': 'Training block',
    onchange: (e) => { selected = { blockId: e.target.value, dayIndex: null }; app.navigate(`#/program?block=${encodeURIComponent(e.target.value)}`); },
  }, blocks.map((b) => h('option', { value: b.id, selected: b.id === block.id }, `${b.name}${b.id === settings.activeBlockId ? ' (active)' : ''}`))) : null;

  root.append(h('section', { class: 'card' },
    blockSelect,
    h('div', { class: 'card__head' },
      h('h1', { class: 'card__title' }, block.name),
      isActive ? h('span', { class: 'badge badge--success' }, 'Active') : null),
    h('p', { class: 'muted' }, `${formatDate(block.startDate)} – ${formatDate(blockEndDate(block))} · ${doneCount}/${plannedWorkouts.length} workouts completed`),
    h('div', { class: 'btn-row btn-row--wrap' },
      !isActive ? h('button', { type: 'button', class: 'btn btn--small btn--primary', onclick: async () => { await saveSettings({ activeBlockId: block.id }); toast('Active block changed'); app.refresh(); } }, 'Make active') : null,
      h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => editStartDate(block, sessions, app) }, 'Change start date'),
      h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: async () => { const b = await newBlockDialog(); if (b) { selected = { blockId: b.id, dayIndex: null }; app.navigate(`#/program?block=${encodeURIComponent(b.id)}`); } } }, 'New block'))));

  // ----- Calendar -----
  const weekdayNames = Array.from({ length: 7 }, (_, i) => formatDate(addDays('2023-01-01', i), { weekday: 'short' }));
  const weeksCount = Math.ceil(block.days.length / 7);
  const calendar = h('section', { class: 'card calendar', 'aria-label': 'Program calendar' },
    h('div', { class: 'calendar__grid calendar__grid--head', 'aria-hidden': 'true' }, weekdayNames.map((n) => h('span', {}, n))));

  for (let w = 0; w < weeksCount; w++) {
    const info = block.weeks[w];
    calendar.append(h('p', { class: 'calendar__week' }, `Week ${w + 1}${info ? ` · RPE ${info.rpe} · ${info.label}` : ''}`));
    const grid = h('div', { class: 'calendar__grid' });
    for (let d = 0; d < 7; d++) {
      const pos = w * 7 + d;
      if (pos >= block.days.length) { grid.append(h('span', {})); continue; }
      const iso = addDays(block.startDate, pos);
      const entries = dayEntriesForDate(block, iso);
      const primary = entries[0];
      const status = primary ? statusOf(primary) : 'empty';
      const isSelected = primary && primary.index === selected.dayIndex;
      const label = `${formatDate(iso, { weekday: 'long', day: 'numeric', month: 'long' })}: ${primary ? primary.title : 'nothing scheduled'}, ${status.replace('-', ' ')}`;
      grid.append(h('button', {
        type: 'button',
        class: ['cal-day', `cal-day--${status}`, iso === today && 'is-today', isSelected && 'is-selected', primary && isRescheduled(block, primary.index) && 'is-moved'],
        'aria-label': label,
        'aria-pressed': String(Boolean(isSelected)),
        disabled: !primary,
        onclick: () => { selected.dayIndex = primary.index; app.refresh(); },
      },
      h('span', { class: 'cal-day__date' }, String(parseISODate(iso).getDate())),
      h('span', { class: 'cal-day__name' }, primary ? primary.short : '—'),
      entries.length > 1 ? h('span', { class: 'cal-day__more' }, `+${entries.length - 1}`) : null,
      status === 'completed' ? h('span', { class: 'cal-day__mark', 'aria-hidden': 'true' }, '✓') : null));
    }
    calendar.append(grid);
  }
  calendar.append(h('div', { class: 'legend' },
    h('span', { class: 'legend__item legend__item--completed' }, 'Completed'),
    h('span', { class: 'legend__item legend__item--in-progress' }, 'In progress'),
    h('span', { class: 'legend__item legend__item--missed' }, 'Missed'),
    h('span', { class: 'legend__item legend__item--rest' }, 'Rest'),
    h('span', { class: 'legend__item legend__item--today' }, 'Today')));
  root.append(calendar);

  // ----- Selected day -----
  const day = block.days[selected.dayIndex] || block.days[0];
  root.append(dayDetail({ block, day, sessions, exerciseMap, status: statusOf(day), app }));
}

function dayDetail({ block, day, sessions, exerciseMap, status, app }) {
  const date = dayDate(block, day.index);
  const session = latestSessionForDay(sessions, day.index);
  const statusText = { completed: 'Completed', 'in-progress': 'In progress', missed: 'Missed — not completed', planned: 'Planned', rest: 'Rest day' }[status];
  const card = h('section', { class: 'card', 'aria-live': 'polite' },
    h('p', { class: 'eyebrow' }, `${formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })} · Week ${weekIndexOfDay(day.index) + 1}, day ${day.index + 1}`),
    h('div', { class: 'card__head' }, h('h2', { class: 'card__title' }, day.title), h('span', { class: ['badge', `badge--${status}`] }, statusText)),
    isRescheduled(block, day.index) ? h('p', { class: 'small warn-text' }, `Rescheduled from ${formatDate(addDays(block.startDate, day.index))}`) : null,
    h('p', {}, day.objective),
    day.type === 'workout' ? h('p', { class: 'muted small' }, `Estimated ${day.durationMin} min`) : null);

  if (day.type !== 'workout') return card;

  const startedDays = new Set(sessions.map((s) => s.dayIndex));
  const exercises = session ? session.exercises : resolvePrescriptions(block, day, exerciseMap).map((p, i) => exerciseSnapshot(p, i));
  const list = h('ol', { class: 'plan-list' });
  for (const ex of exercises) {
    list.append(h('li', { class: 'plan-list__item' },
      h('div', { class: 'plan-list__main' },
        h('span', { class: 'strong' }, ex.exerciseName),
        chips(ex)),
      !session ? h('button', {
        type: 'button', class: 'btn btn--small btn--ghost', 'aria-label': `Substitute ${ex.exerciseName}`,
        onclick: async () => {
          const choice = await chooseExerciseDialog({ currentId: ex.exerciseId, category: ex.category });
          if (!choice) return;
          await setSubstitution(block, day.index, ex.key, choice.exerciseId, { applyToRemaining: choice.applyToRemaining, startedDayIndexes: startedDays });
          toast('Plan updated', { variant: 'success' });
          app.refresh();
        },
      }, 'Swap') : null));
  }
  card.append(list);
  if (session) card.append(h('p', { class: 'muted small' }, 'Exercises shown as recorded in the workout log.'));

  card.append(h('div', { class: 'btn-row btn-row--wrap' },
    h('a', { class: 'btn btn--primary', href: session ? `#/today?session=${encodeURIComponent(session.id)}` : `#/today?block=${encodeURIComponent(block.id)}&day=${day.index}` },
      session ? 'Open workout log' : 'Open workout'),
    !session ? h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => rescheduleDialog(block, day, app) }, 'Reschedule') : null,
    !session && isRescheduled(block, day.index) ? h('button', {
      type: 'button', class: 'btn btn--ghost',
      onclick: async () => { await rescheduleDay(block, day.index, addDays(block.startDate, day.index)); toast('Original date restored'); app.refresh(); },
    }, 'Reset date') : null));
  return card;
}

async function rescheduleDialog(block, day, app) {
  const input = h('input', { type: 'date', class: 'input', min: block.startDate, max: blockEndDate(block), value: dayDate(block, day.index) });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const iso = await showDialog({
    title: `Reschedule ${day.short}`,
    content: [field('New date', input, `Between ${formatDate(block.startDate)} and ${formatDate(blockEndDate(block))}.`), error],
    buttons: [
      { label: 'Cancel', value: null },
      {
        label: 'Move workout', variant: 'primary',
        validate: () => {
          if (!isISODate(input.value) || input.value < block.startDate || input.value > blockEndDate(block)) {
            error.textContent = 'Choose a date inside this block.';
            return false;
          }
          return true;
        },
        value: () => input.value,
      },
    ],
  });
  if (!iso) return;
  const clash = dayEntriesForDate(block, iso).filter((d) => d.type === 'workout' && d.index !== day.index);
  await rescheduleDay(block, day.index, iso);
  selected.dayIndex = day.index;
  toast(clash.length ? `Moved. Note: ${clash[0].short} is also on that day.` : `Moved to ${formatDate(iso)}`, { variant: clash.length ? 'warn' : 'success' });
  app.refresh();
}

async function editStartDate(block, sessions, app) {
  const input = h('input', { type: 'date', class: 'input', value: block.startDate });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const iso = await showDialog({
    title: 'Program start date',
    content: [field('Start date', input, 'Weeks start on Sunday; other dates move to the Sunday of that week.'), error],
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'Save', variant: 'primary', validate: () => { if (!isISODate(input.value)) { error.textContent = 'Choose a valid date.'; return false; } return true; }, value: () => sundayOnOrBefore(input.value) },
    ],
  });
  if (!iso || iso === block.startDate) return;
  if (sessions.length) {
    const ok = await confirmAction({
      title: 'Shift the whole plan?',
      message: 'Logged workouts keep their recorded dates; only the planned calendar moves.',
      confirmLabel: 'Shift plan',
    });
    if (!ok) return;
  }
  await changeBlockStart(block, iso);
  toast(`Block now starts ${formatDate(iso)}`, { variant: 'success' });
  app.refresh();
}
