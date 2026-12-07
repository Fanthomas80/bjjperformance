// TODAY screen: today's workout, set logging, substitutions, skipping and finishing.
// Every input is saved to IndexedDB (debounced 400 ms, flushed on blur, navigation and
// page hide); completing a set saves immediately.

import { h, append, toast, showDialog, confirmAction, field, checkboxRow, progressBar, setProgress } from '../dom.js';
import { getSettings, getExerciseMap, saveSettings } from '../store.js';
import {
  getActiveBlock, getBlock, dayEntriesForDate, dayDate, resolvePrescriptions, setSubstitution, weekIndexOfDay,
  calendarIndexOfDate, isRescheduled,
} from '../program.js';
import {
  findInProgressSession, getAllSessions, latestSessionForDay, getSetsForSession, startSession, saveSession, saveSet,
  addSet, deleteSet, substituteInSession, finishSession, discardSession, sessionProgress, exerciseSnapshot,
} from '../workout.js';
import { getExerciseHistory, summarizeSets, suggestNextLoad } from '../progression.js';
import {
  onTick, startRest, stopRest, startWorkoutTimer, stopWorkoutTimer, pauseWorkoutTimer, resumeWorkoutTimer, workoutTimerSessionId,
} from '../timer-engine.js';
import { chips, chooseExerciseDialog, emptyState, newBlockDialog } from './shared.js';
import {
  todayISO, formatLongDate, formatDate, formatClock, formatDuration, formatWeight, weightInputValue, parseNumber, unitToKg,
  nowISO, trimNumber,
} from '../util.js';

const RPE_VALUES = [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const LIMITS = { weightKg: [0, 1000], reps: [0, 500], seconds: [0, 7200], distanceM: [0, 10000], minutes: [0, 600] };
const FIELD_DEFS = {
  weighted: [{ key: 'weightKg', kind: 'decimal', label: (u) => u }, { key: 'reps', kind: 'int', label: () => 'Reps', target: 'reps' }],
  bodyweight: [{ key: 'weightKg', kind: 'decimal', optional: true, label: (u) => `+${u}` }, { key: 'reps', kind: 'int', label: () => 'Reps', target: 'reps' }],
  timed: [{ key: 'seconds', kind: 'int', label: () => 'Sec', target: 'seconds' }],
  carry: [{ key: 'weightKg', kind: 'decimal', label: (u) => u }, { key: 'distanceM', kind: 'int', label: () => 'Metres', target: 'distanceM' }],
  cardio: [{ key: 'minutes', kind: 'decimal', label: () => 'Min', target: 'minutes' }],
};

const pending = new Map();
let disposers = [];

export async function flushPendingSaves() {
  const tasks = [...pending.values()];
  await Promise.all(tasks.map((task) => { clearTimeout(task.timer); return task.run(); }));
}

export function teardown() {
  for (const dispose of disposers) dispose();
  disposers = [];
}

function cancelPending(setId) {
  const task = pending.get(setId);
  if (task) { clearTimeout(task.timer); pending.delete(setId); }
}

function queueSave(set) {
  cancelPending(set.id);
  const run = async () => {
    pending.delete(set.id);
    try {
      await saveSet(set);
    } catch (error) {
      toast(`Could not save: ${error.message}`, { variant: 'error' });
    }
  };
  pending.set(set.id, { run, timer: setTimeout(run, 400) });
}

async function flushOne(setId) {
  const task = pending.get(setId);
  if (task) { clearTimeout(task.timer); await task.run(); }
}

function markInvalid(input, invalid) {
  input.setAttribute('aria-invalid', String(invalid));
}

/** Read a numeric field. Returns null (empty), a valid number (kg for weights) or undefined (invalid). */
function readField(input, def, unit) {
  const raw = parseNumber(input.value);
  if (raw === null) { markInvalid(input, false); return null; }
  if (Number.isNaN(raw) || (def.kind === 'int' && !Number.isInteger(raw))) { markInvalid(input, true); return undefined; }
  const value = def.key === 'weightKg' ? Math.round(unitToKg(raw, unit) * 100) / 100 : raw;
  const [min, max] = LIMITS[def.key];
  if (value < min || value > max) { markInvalid(input, true); return undefined; }
  markInvalid(input, false);
  return value;
}

const displayValue = (value, def, unit) => (value == null ? '' : def.key === 'weightKg' ? weightInputValue(value, unit) : trimNumber(value, 2));

// ---------------------------------------------------------------------------

export async function render(root, params, app) {
  teardown();
  const [settings, exerciseMap, activeBlock, inProgress, allSessions] = await Promise.all([
    getSettings(), getExerciseMap(), getActiveBlock(), findInProgressSession(), getAllSessions(),
  ]);
  const sessionsById = new Map(allSessions.map((s) => [s.id, s]));
  const today = todayISO();
  const unit = settings.weightUnit;

  let block = activeBlock;
  let day = null;
  let session = null;
  let explicit = false;
  let todaysEntries = [];

  if (params.session) {
    session = sessionsById.get(params.session) || null;
    if (session) block = (await getBlock(session.blockId)) || null;
    day = block?.days[session?.dayIndex] || null;
    explicit = true;
  } else if (params.block && params.day != null) {
    block = (await getBlock(params.block)) || null;
    day = block?.days[Number(params.day)] || null;
    explicit = true;
  } else if (inProgress) {
    session = inProgress;
    block = (await getBlock(session.blockId)) || activeBlock;
    day = block?.days[session.dayIndex] || null;
  } else if (block) {
    todaysEntries = dayEntriesForDate(block, today);
    day = todaysEntries[0] || null;
  }
  if (block && day && !session) {
    session = latestSessionForDay(allSessions.filter((s) => s.blockId === block.id), day.index);
  }

  // ----- Header -----
  const header = h('section', { class: 'hero' }, h('p', { class: 'eyebrow' }, formatLongDate(today)));
  if (block && day) {
    const week = weekIndexOfDay(day.index);
    header.append(
      h('h1', { class: 'hero__title' }, `Week ${week + 1} of ${block.weeks.length} · Day ${day.index + 1} of ${block.days.length}`),
      h('p', { class: 'muted' }, `${block.name} · ${block.weeks[week]?.label || ''}`),
      h('p', { class: 'hero__focus' }, block.weeks[week]?.focus || ''),
    );
  } else {
    header.append(h('h1', { class: 'hero__title' }, 'Today'));
  }
  root.append(header);

  if (explicit && day && block) {
    const planned = dayDate(block, day.index);
    if (planned !== today) {
      root.append(h('div', { class: 'notice' },
        h('span', {}, session?.status === 'completed' ? `Logged on ${formatDate(session.date)}` : `Planned for ${formatDate(planned)}`),
        h('a', { href: '#/today', class: 'link' }, 'Back to today')));
    }
  }
  if (inProgress && session?.id !== inProgress.id) {
    root.append(h('div', { class: 'notice notice--warn' },
      h('span', {}, `Workout in progress: ${inProgress.title}`),
      h('a', { href: `#/today?session=${encodeURIComponent(inProgress.id)}`, class: 'link' }, 'Open')));
  }

  // ----- Body -----
  if (!block) {
    root.append(emptyState('No training block', 'Create a training block to see your plan here.',
      h('button', { type: 'button', class: 'btn btn--primary', onclick: async () => { if (await newBlockDialog()) app.refresh(); } }, 'Create training block')));
    return;
  }
  if (!day) {
    const position = calendarIndexOfDate(block, today);
    if (position === null && today < block.startDate) {
      root.append(emptyState(`${block.name} starts ${formatDate(block.startDate)}`, 'You can preview the first workout now.',
        h('a', { class: 'btn btn--primary', href: `#/today?block=${encodeURIComponent(block.id)}&day=0` }, 'Preview Day 1')));
    } else if (position === null) {
      root.append(emptyState('Block complete', 'This training block has ended. Review your progress or start a new block.',
        h('div', { class: 'btn-row' },
          h('a', { class: 'btn btn--ghost', href: '#/progress' }, 'View progress'),
          h('button', { type: 'button', class: 'btn btn--primary', onclick: async () => { if (await newBlockDialog()) app.navigate('#/today'); } }, 'New block'))));
    } else {
      root.append(emptyState('Nothing scheduled', 'This day has no planned training (the workout may have been rescheduled).',
        h('a', { class: 'btn btn--ghost', href: '#/program' }, 'Open program')));
    }
    append(root, nutritionCard(settings));
    return;
  }

  if (todaysEntries.length > 1) {
    root.append(h('div', { class: 'notice' }, h('span', {}, 'Also scheduled today:'),
      todaysEntries.slice(1).map((d) => h('a', { class: 'link', href: `#/today?block=${encodeURIComponent(block.id)}&day=${d.index}` }, d.title))));
  }

  if (day.type === 'rest' && !session) {
    append(root, restDayCard(block, day, today), nutritionCard(settings));
    return;
  }

  const sets = session ? await getSetsForSession(session.id) : [];
  const exercises = session
    ? session.exercises
    : resolvePrescriptions(block, day, exerciseMap).map((p, i) => exerciseSnapshot(p, i));

  const histories = await Promise.all(exercises.map((ex) =>
    getExerciseHistory(ex.exerciseId, sessionsById, { excludeSessionId: session?.id })));

  const ctx = {
    app, settings, unit, block, day, session, sets, exerciseMap, allSessions,
    targetWeekIndex: weekIndexOfDay(day.index),
    refresh: () => app.refresh(),
    onProgress: () => {},
  };

  root.append(workoutCard(ctx, exercises, inProgress));
  exercises.forEach((ex, i) => root.append(exerciseCard(ctx, ex, histories[i][0] || null)));
  if (session) root.append(sessionFooter(ctx));
  append(root, nutritionCard(settings));
}

// ---------------------------------------------------------------------------

function restDayCard(block, day, today) {
  const next = block.days
    .filter((d) => d.type === 'workout' && dayDate(block, d.index) > today)
    .sort((a, b) => dayDate(block, a.index).localeCompare(dayDate(block, b.index)))[0];
  return h('section', { class: 'card' },
    h('p', { class: 'eyebrow' }, 'Rest day'),
    h('h2', { class: 'card__title' }, day.title),
    h('p', {}, day.objective),
    next ? h('div', { class: 'next-up' },
      h('div', {}, h('p', { class: 'muted small' }, 'Next workout'), h('p', { class: 'strong' }, `${next.title} · ${formatDate(dayDate(block, next.index))}`)),
      h('a', { class: 'btn btn--ghost', href: `#/today?block=${encodeURIComponent(block.id)}&day=${next.index}` }, 'Preview')) : null);
}

function nutritionCard(settings) {
  const n = settings.nutrition || {};
  const items = [
    ['Calories', n.calories, 'kcal'], ['Protein', n.proteinG, 'g'], ['Carbs', n.carbsG, 'g'], ['Fat', n.fatG, 'g'], ['Water', n.waterL, 'L'],
  ].filter(([, v]) => v > 0);
  if (!items.length) return null;
  return h('section', { class: 'card' },
    h('h2', { class: 'card__title card__title--sm' }, 'Daily nutrition targets'),
    h('div', { class: 'mini-stats' }, items.map(([label, value, u]) =>
      h('div', { class: 'mini-stat' }, h('span', { class: 'mini-stat__value' }, `${trimNumber(value, 1)}`, h('small', {}, ` ${u}`)), h('span', { class: 'mini-stat__label' }, label)))));
}

function workoutCard(ctx, exercises, inProgress) {
  const { session, day, block, sets, app } = ctx;
  const progress = session ? sessionProgress(session, sets) : { done: 0, total: exercises.reduce((t, e) => t + e.sets, 0), pct: 0 };
  const bar = progressBar(progress.pct, 'Workout completion');
  const progressText = h('span', { class: 'muted small' }, `${progress.done}/${progress.total} sets · ${progress.pct}%`);
  ctx.onProgress = () => {
    const p = sessionProgress(session, sets);
    setProgress(bar, p.pct);
    progressText.textContent = `${p.done}/${p.total} sets · ${p.pct}%`;
  };

  const status = !session ? null
    : session.status === 'completed' ? h('span', { class: 'badge badge--success' }, 'Completed')
      : h('span', { class: 'badge badge--warn' }, 'In progress');

  const card = h('section', { class: 'card card--workout' },
    h('div', { class: 'card__head' }, h('p', { class: 'eyebrow' }, isRescheduled(block, day.index) ? 'Today’s workout · rescheduled' : 'Workout'), status),
    h('h2', { class: 'card__title' }, session?.title || day.title),
    h('p', {}, session?.objective || day.objective),
    h('p', { class: 'muted small' }, `Estimated ${session?.durationMin || day.durationMin} min · ${exercises.length} exercises · max 60 min`),
    h('div', { class: 'progress-wrap' }, bar, progressText));

  if (!session) {
    const blocked = inProgress && inProgress.id;
    card.append(h('button', {
      type: 'button', class: 'btn btn--primary btn--block btn--lg', disabled: Boolean(blocked),
      onclick: () => onStart(ctx),
    }, 'Start workout'));
    if (blocked) card.append(h('p', { class: 'muted small' }, 'Finish or discard the workout in progress first.'));
    return card;
  }

  const elapsed = h('span', { class: 'big-number', 'aria-live': 'off' }, '00:00');
  const elapsedLabel = h('span', { class: 'muted small' }, 'Elapsed');
  const pauseBtn = h('button', { type: 'button', class: 'btn btn--ghost' }, 'Pause');
  const timerBtn = h('button', { type: 'button', class: 'btn btn--ghost', hidden: true, onclick: async () => { await startWorkoutTimer(session.id); } }, 'Start timer');
  pauseBtn.addEventListener('click', async () => {
    if (pauseBtn.dataset.state === 'paused') await resumeWorkoutTimer();
    else await pauseWorkoutTimer();
  });

  if (session.status === 'completed') {
    elapsed.textContent = session.durationMs ? formatClock(session.durationMs, { roundUp: false }) : '—';
    elapsedLabel.textContent = `Completed ${formatDate(session.date)}`;
    card.append(h('div', { class: 'timer-row' }, h('div', { class: 'stack' }, elapsed, elapsedLabel)));
  } else {
    card.append(h('div', { class: 'timer-row' }, h('div', { class: 'stack' }, elapsed, elapsedLabel), h('div', { class: 'btn-row' }, pauseBtn, timerBtn)));
    disposers.push(onTick((snap) => {
      const w = snap.workout;
      const linked = w && w.sessionId === session.id;
      pauseBtn.hidden = !linked;
      timerBtn.hidden = Boolean(linked);
      if (!linked) {
        elapsed.textContent = '--:--';
        elapsedLabel.textContent = 'Workout timer not running';
        return;
      }
      elapsed.textContent = formatClock(w.elapsedMs, { roundUp: false });
      elapsed.classList.toggle('is-warn', w.warning && !w.overLimit);
      elapsed.classList.toggle('is-error', w.overLimit);
      elapsedLabel.textContent = w.paused ? 'Paused' : w.overLimit ? '60 min reached — wrap up' : w.warning ? '55 min — start finishing' : 'Elapsed';
      pauseBtn.textContent = w.paused ? 'Resume' : 'Pause';
      pauseBtn.dataset.state = w.paused ? 'paused' : 'running';
    }));
  }

  const pain = h('input', { type: 'checkbox', checked: session.painFlag });
  const fatigue = h('input', { type: 'checkbox', checked: session.fatigueFlag });
  const saveFlags = async () => {
    session.painFlag = pain.checked;
    session.fatigueFlag = fatigue.checked;
    await saveSession(session);
    toast('Saved', { duration: 1500 });
  };
  pain.addEventListener('change', saveFlags);
  fatigue.addEventListener('change', saveFlags);
  card.append(h('div', { class: 'flags' },
    checkboxRow(pain, 'Pain or discomfort'),
    checkboxRow(fatigue, 'Excessive fatigue')),
  h('p', { class: 'muted small' }, 'Flags pause weight-increase suggestions for this workout.'));

  if (session.status === 'in_progress') {
    card.append(h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn btn--primary btn--grow', onclick: () => onFinish(ctx) }, 'Finish workout')));
  }
  void app;
  return card;
}

async function onStart(ctx) {
  const { block, day, exerciseMap, app } = ctx;
  const running = await findInProgressSession();
  if (running) {
    toast('Another workout is already in progress.', { variant: 'warn' });
    app.navigate(`#/today?session=${encodeURIComponent(running.id)}`);
    return;
  }
  const planned = dayDate(block, day.index);
  if (planned !== todayISO()) {
    const ok = await confirmAction({
      title: 'Start this workout today?',
      message: `“${day.title}” is planned for ${formatDate(planned)}. It will be logged with today's date.`,
      confirmLabel: 'Start now',
    });
    if (!ok) return;
  }
  const { session } = await startSession(block, day, resolvePrescriptions(block, day, exerciseMap));
  await startWorkoutTimer(session.id);
  toast('Workout started. Sets save automatically.', { variant: 'success' });
  app.navigate(`#/today?session=${encodeURIComponent(session.id)}`);
}

function notesDialog(session, { finishing }) {
  const notes = h('textarea', { class: 'input', rows: 3, maxlength: 1000, value: session.notes || '' });
  const pain = h('input', { type: 'checkbox', checked: session.painFlag });
  const fatigue = h('input', { type: 'checkbox', checked: session.fatigueFlag });
  return showDialog({
    title: finishing ? 'Finish workout' : 'Workout notes',
    content: [
      field('Session notes', notes),
      checkboxRow(pain, 'Pain or discomfort'),
      checkboxRow(fatigue, 'Excessive fatigue'),
    ],
    buttons: [
      { label: 'Cancel', value: null },
      { label: finishing ? 'Finish & save' : 'Save', variant: 'primary', value: () => ({ notes: notes.value, painFlag: pain.checked, fatigueFlag: fatigue.checked }) },
    ],
  });
}

async function onFinish(ctx) {
  const { session, sets } = ctx;
  await flushPendingSaves();
  const p = sessionProgress(session, sets);
  if (p.done < p.total) {
    const ok = await confirmAction({
      title: 'Some sets are not completed',
      message: `${p.done} of ${p.total} sets are checked. Unchecked sets are kept but do not count toward volume or progression.`,
      confirmLabel: 'Continue',
    });
    if (!ok) return;
  }
  const result = await notesDialog(session, { finishing: true });
  if (!result) return;
  let durationMs = null;
  if (workoutTimerSessionId() === session.id) durationMs = await stopWorkoutTimer();
  else durationMs = Math.min(Date.now() - Date.parse(session.startedAt), 4 * 3600 * 1000);
  await finishSession(session, { ...result, durationMs });
  await stopRest();
  toast(`Workout saved · ${formatDuration(durationMs)}`, { variant: 'success' });
  ctx.refresh();
}

function sessionFooter(ctx) {
  const { session, app } = ctx;
  return h('section', { class: 'card card--plain' },
    session.notes ? h('p', {}, h('span', { class: 'muted' }, 'Notes: '), session.notes) : null,
    h('div', { class: 'btn-row' },
      h('button', {
        type: 'button', class: 'btn btn--ghost',
        onclick: async () => {
          const result = await notesDialog(session, { finishing: false });
          if (!result) return;
          Object.assign(session, { notes: String(result.notes).slice(0, 1000), painFlag: result.painFlag, fatigueFlag: result.fatigueFlag });
          await saveSession(session);
          ctx.refresh();
        },
      }, 'Edit notes'),
      h('button', {
        type: 'button', class: 'btn btn--danger-ghost',
        onclick: async () => {
          const ok = await confirmAction({
            title: 'Delete this workout record?',
            message: `All ${ctx.sets.length} sets of “${session.title}” will be permanently deleted. The planned workout stays in the program.`,
            confirmLabel: 'Delete workout', danger: true,
          });
          if (!ok) return;
          if (workoutTimerSessionId() === session.id) await stopWorkoutTimer();
          await discardSession(session.id);
          toast('Workout record deleted');
          app.navigate('#/today');
        },
      }, session.status === 'completed' ? 'Delete record' : 'Discard workout')));
}

// ---------------------------------------------------------------------------

function exerciseCard(ctx, ex, last) {
  const { session, sets, unit, block, app } = ctx;
  const exSets = sets.filter((s) => s.exerciseKey === ex.key);
  const suggestion = suggestNextLoad({ ex, targetWeekIndex: ctx.targetWeekIndex, weeks: block.weeks, last, unit });
  const originalName = ex.substitutedFrom ? ctx.exerciseMap.get(ex.substitutedFrom)?.name : null;

  const card = h('article', { class: ['card', 'exercise', ex.skipped && 'is-skipped'], 'aria-label': ex.exerciseName },
    h('div', { class: 'exercise__head' },
      h('h3', { class: 'exercise__name' }, ex.exerciseName),
      ex.skipped ? h('span', { class: 'badge' }, 'Skipped') : null),
    originalName ? h('p', { class: 'muted small' }, `Replaces ${originalName}`) : null,
    chips(ex),
    ex.note ? h('p', { class: 'small' }, ex.note) : null,
    ex.instructions ? h('details', { class: 'howto' }, h('summary', {}, 'How to perform'), h('p', {}, ex.instructions)) : null,
    h('p', { class: 'small' }, h('span', { class: 'muted' }, 'Previous: '),
      last ? `${summarizeSets(last.sets, ex.exerciseType, unit)} (${formatDate(last.session.date)})` : 'No record yet'));

  if (suggestion.headline && !ex.skipped) {
    const box = h('div', { class: ['suggestion', `suggestion--${suggestion.action}`] },
      h('p', { class: 'suggestion__title' }, suggestion.action === 'increase' ? 'Suggestion · increase' : suggestion.action === 'reduce' ? 'Suggestion · hold or reduce' : 'Suggestion'),
      h('p', {}, suggestion.headline),
      suggestion.reasons.length && suggestion.action !== 'increase' ? h('ul', { class: 'small muted' }, suggestion.reasons.map((r) => h('li', {}, r))) : null);
    if (session && suggestion.weightKg && exSets.some((s) => !s.completed && s.weightKg == null)) {
      box.append(h('button', {
        type: 'button', class: 'btn btn--small btn--ghost',
        onclick: async () => {
          const targets = exSets.filter((s) => !s.completed && s.weightKg == null);
          for (const s of targets) { s.weightKg = suggestion.weightKg; await saveSet(s); }
          toast(`Applied ${formatWeight(suggestion.weightKg, unit)} to ${targets.length} empty set(s)`);
          ctx.refresh();
        },
      }, `Use ${formatWeight(suggestion.weightKg, unit)} for empty sets`));
    }
    card.append(box);
  }

  if (ex.hiit) {
    card.append(h('button', {
      type: 'button', class: 'btn btn--ghost btn--small',
      onclick: async () => { await saveSettings({ hiitConfig: { ...ex.hiit } }); app.navigate('#/timer?mode=hiit'); },
    }, 'Open HIIT timer with this preset'));
  }

  if (session) card.append(setTable(ctx, ex, exSets));
  card.append(exerciseActions(ctx, ex, exSets));
  return card;
}

function setTable(ctx, ex, exSets) {
  const defs = FIELD_DEFS[ex.exerciseType] || FIELD_DEFS.weighted;
  const table = h('div', { class: ['set-table', `set-table--${defs.length}`] },
    h('div', { class: 'set-row set-row--head', 'aria-hidden': 'true' },
      h('span', {}, 'Set'), defs.map((d) => h('span', {}, d.label(ctx.unit))), h('span', {}, 'RPE'), h('span', {}, 'Done'), h('span', {}, '')));
  for (const set of exSets) table.append(setRow(ctx, ex, set, defs));
  return table;
}

function setRow(ctx, ex, set, defs) {
  const { unit, settings, session, sets } = ctx;
  const n = set.setIndex + 1;
  const inputs = {};
  const row = h('div', { class: ['set-row', set.completed && 'is-done'], role: 'group', 'aria-label': `${ex.exerciseName}, set ${n}` });
  const cells = defs.map((def) => {
    const target = def.target ? ex[def.target] : null;
    const input = h('input', {
      type: 'text', inputmode: def.kind === 'int' ? 'numeric' : 'decimal', class: 'input input--num', autocomplete: 'off',
      enterkeyhint: 'done', disabled: ex.skipped,
      'aria-label': `${def.key === 'weightKg' ? `Weight in ${unit}` : def.label(unit)}, set ${n}`,
      placeholder: target != null ? String(target) : def.optional ? 'BW' : '–',
      value: displayValue(set[def.key], def, unit),
    });
    input.addEventListener('input', () => {
      const value = readField(input, def, unit);
      if (value === undefined) return;
      set[def.key] = value;
      queueSave(set);
    });
    input.addEventListener('blur', () => flushOne(set.id));
    inputs[def.key] = input;
    return input;
  });

  const rpe = h('select', { class: 'input input--rpe', 'aria-label': `RPE, set ${n}`, disabled: ex.skipped },
    h('option', { value: '' }, '–'), RPE_VALUES.map((v) => h('option', { value: String(v) }, String(v))));
  rpe.value = set.rpe == null ? '' : String(set.rpe);
  rpe.addEventListener('change', async () => {
    set.rpe = rpe.value === '' ? null : Number(rpe.value);
    cancelPending(set.id);
    await saveSet(set).catch((e) => toast(`Could not save: ${e.message}`, { variant: 'error' }));
  });

  const check = h('input', { type: 'checkbox', class: 'set-check__input', checked: set.completed, disabled: ex.skipped, 'aria-label': `Set ${n} completed` });
  const notes = h('textarea', { class: 'input set-notes', rows: 2, maxlength: 500, placeholder: 'Notes for this set', value: set.notes || '', 'aria-label': `Notes, set ${n}` });
  const notesWrap = h('div', { class: 'set-notes-wrap', hidden: !set.notes }, notes);
  notes.addEventListener('input', () => { set.notes = notes.value.slice(0, 500); queueSave(set); });
  notes.addEventListener('blur', () => flushOne(set.id));
  const notesBtn = h('button', {
    type: 'button', class: ['icon-btn', set.notes && 'has-note'], 'aria-label': `Notes for set ${n}`, 'aria-expanded': String(Boolean(set.notes)),
    onclick: () => {
      notesWrap.hidden = !notesWrap.hidden;
      notesBtn.setAttribute('aria-expanded', String(!notesWrap.hidden));
      if (!notesWrap.hidden) notes.focus();
    },
  }, '✎︎');

  check.addEventListener('change', async () => {
    const before = { ...set };
    if (check.checked) {
      for (const def of defs) {
        const value = readField(inputs[def.key], def, unit);
        if (value === undefined) {
          check.checked = false;
          inputs[def.key].focus();
          toast('Fix the highlighted value first.', { variant: 'warn' });
          return;
        }
        set[def.key] = value;
      }
      const primary = defs[defs.length - 1];
      if (set[primary.key] == null) {
        const target = primary.target ? ex[primary.target] : null;
        if (target == null) {
          check.checked = false;
          markInvalid(inputs[primary.key], true);
          inputs[primary.key].focus();
          toast(`Enter ${primary.label(unit).toLowerCase()} first.`, { variant: 'warn' });
          return;
        }
        set[primary.key] = target;
        inputs[primary.key].value = String(target);
      }
      const weightDef = defs.find((d) => d.key === 'weightKg' && !d.optional);
      if (weightDef && set.weightKg == null) {
        const previous = sets.filter((s) => s.exerciseKey === set.exerciseKey && s.completed && s.weightKg != null && s.setIndex < set.setIndex).pop();
        if (!previous) {
          check.checked = false;
          markInvalid(inputs.weightKg, true);
          inputs.weightKg.focus();
          toast('Enter the weight used first.', { variant: 'warn' });
          return;
        }
        set.weightKg = previous.weightKg;
        inputs.weightKg.value = weightInputValue(previous.weightKg, unit);
      }
      set.completed = true;
      set.completedAt = nowISO();
    } else {
      set.completed = false;
      set.completedAt = null;
    }
    cancelPending(set.id);
    try {
      await saveSet(set);
    } catch (error) {
      Object.assign(set, before);
      check.checked = before.completed;
      toast(`Could not save: ${error.message}`, { variant: 'error' });
      return;
    }
    row.classList.toggle('is-done', set.completed);
    ctx.onProgress();

    let restStarted = false;
    if (set.completed && session.status === 'in_progress' && settings.autoRestTimer && ex.exerciseType !== 'cardio') {
      const seconds = ex.rest || settings.defaultRestSec;
      if (seconds > 0) { await startRest(seconds, ex.exerciseName); restStarted = true; }
    }
    toast(set.completed ? `Set ${n} saved${restStarted ? ' · rest timer started' : ''}` : `Set ${n} marked not done`, {
      variant: set.completed ? 'success' : 'info',
      actionLabel: 'Undo',
      onAction: async () => {
        Object.assign(set, before);
        await saveSet(set);
        if (restStarted) await stopRest();
        ctx.refresh();
      },
    });
  });

  append(row,
    h('span', { class: 'set-row__n' }, String(n)),
    cells,
    rpe,
    h('label', { class: 'set-check' }, check, h('span', { class: 'set-check__box', 'aria-hidden': 'true' })),
    notesBtn,
    notesWrap);
  return row;
}

function exerciseActions(ctx, ex, exSets) {
  const { session, block, day, sets, exerciseMap, allSessions } = ctx;
  const startedDays = new Set(allSessions.filter((s) => s.blockId === block.id).map((s) => s.dayIndex));

  const substitute = h('button', {
    type: 'button', class: 'btn btn--small btn--ghost',
    onclick: async () => {
      const choice = await chooseExerciseDialog({ currentId: ex.exerciseId, category: ex.category });
      if (!choice) return;
      const exercise = exerciseMap.get(choice.exerciseId);
      if (!exercise) return;
      if (session) {
        if (exercise.id !== ex.exerciseId) await substituteInSession(session, ex.key, exercise, sets);
        if (choice.applyToRemaining) await setSubstitution(block, day.index, ex.key, exercise.id, { applyToRemaining: true, startedDayIndexes: startedDays });
      } else {
        await setSubstitution(block, day.index, ex.key, exercise.id, { applyToRemaining: choice.applyToRemaining, startedDayIndexes: startedDays });
      }
      toast(`${exercise.name} will be used${choice.applyToRemaining ? ' for the remaining plan' : ''}`, { variant: 'success' });
      ctx.refresh();
    },
  }, 'Substitute');

  if (!session) return h('div', { class: 'btn-row btn-row--wrap' }, substitute);

  const skip = h('button', {
    type: 'button', class: 'btn btn--small btn--ghost',
    onclick: async () => {
      ex.skipped = !ex.skipped;
      await saveSession(session);
      toast(ex.skipped ? `${ex.exerciseName} skipped` : `${ex.exerciseName} restored`);
      ctx.refresh();
    },
  }, ex.skipped ? 'Unskip' : 'Skip');

  const add = h('button', {
    type: 'button', class: 'btn btn--small btn--ghost', disabled: ex.skipped,
    onclick: async () => { await addSet(session, ex.key, sets); ctx.refresh(); },
  }, '+ Set');

  const removeLast = h('button', {
    type: 'button', class: 'btn btn--small btn--ghost', disabled: ex.skipped || exSets.length <= 1,
    onclick: async () => {
      const last = exSets[exSets.length - 1];
      if (!last) return;
      if (last.completed) { toast('Uncheck the last set before removing it.', { variant: 'warn' }); return; }
      await deleteSet(last.id);
      toast(`Set ${last.setIndex + 1} removed`, { actionLabel: 'Undo', onAction: async () => { await saveSet(last); ctx.refresh(); } });
      ctx.refresh();
    },
  }, '− Set');

  return h('div', { class: 'btn-row btn-row--wrap' }, add, removeLast, substitute, skip);
}
