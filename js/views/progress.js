// PROGRESS screen: summary stats, body weight, exercise progression, PRs and history.

import { h, toast, field, confirmAction } from '../dom.js';
import { getSettings, getBodyWeightRecords, logBodyWeight, deleteBodyWeight, saveProfile } from '../store.js';
import { getBlocks } from '../program.js';
import { getAllSessions } from '../workout.js';
import { getAll } from '../db.js';
import { computeSummary, personalRecords, exerciseProgression, weeklyVolume, filterSessions, setVolumeKg } from '../progress-calc.js';
import { lineChart, barChart } from '../charts.js';
import {
  formatDate, formatNumber, formatWeight, kgToUnit, trimNumber, todayISO, isISODate, parseNumber, unitToKg, parseISODate,
  formatDuration, sumBy,
} from '../util.js';

const filters = { blockId: 'all', week: 'all', exerciseId: 'all' };

export async function render(root, params, app) {
  const [settings, blocks, sessions, sets, bodyWeights] = await Promise.all([
    getSettings(), getBlocks(), getAllSessions(), getAll('exerciseSets'), getBodyWeightRecords(),
  ]);
  const unit = settings.weightUnit;
  const sessionsById = new Map(sessions.map((s) => [s.id, s]));
  if (filters.blockId !== 'all' && !blocks.some((b) => b.id === filters.blockId)) filters.blockId = 'all';

  const usedExercises = new Map();
  for (const set of sets) if (set.completed) usedExercises.set(set.exerciseId, set.exerciseName);
  if (filters.exerciseId !== 'all' && !usedExercises.has(filters.exerciseId)) filters.exerciseId = 'all';

  // ----- Filters -----
  const maxWeeks = Math.max(3, ...blocks.map((b) => b.weeks.length));
  const onFilter = (key) => (e) => { filters[key] = e.target.value; app.refresh(); };
  const blockSel = h('select', { class: 'input', onchange: onFilter('blockId') },
    h('option', { value: 'all' }, 'All blocks'), blocks.map((b) => h('option', { value: b.id }, b.name)));
  blockSel.value = filters.blockId;
  const weekSel = h('select', { class: 'input', onchange: onFilter('week') },
    h('option', { value: 'all' }, 'All weeks'), Array.from({ length: maxWeeks }, (_, i) => h('option', { value: String(i) }, `Week ${i + 1}`)));
  weekSel.value = filters.week;
  const exSel = h('select', { class: 'input', onchange: onFilter('exerciseId') },
    h('option', { value: 'all' }, 'All exercises'),
    [...usedExercises.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => h('option', { value: id }, name)));
  exSel.value = filters.exerciseId;

  root.append(h('h1', { class: 'page-title' }, 'Progress'),
    h('section', { class: 'card filters', 'aria-label': 'Filters' }, field('Block', blockSel), field('Week', weekSel), field('Exercise', exSel)));

  // ----- Summary -----
  const summary = computeSummary({ sessions, sets, blocks, filters });
  const tile = (label, value, sub) => h('div', { class: 'stat' }, h('span', { class: 'stat__value' }, value), h('span', { class: 'stat__label' }, label), sub ? h('span', { class: 'stat__sub' }, sub) : null);
  root.append(h('section', { class: 'stat-grid', 'aria-label': 'Summary' },
    tile('Completed workouts', String(summary.completedWorkouts), `${summary.completedPlanned}/${summary.plannedWorkouts} planned`),
    tile('Program completion', `${summary.programCompletionPct}%`),
    tile('Training sessions', String(summary.totalSessions), `${summary.completedSets} sets`),
    tile('Resistance volume', `${formatNumber(kgToUnit(summary.volumeKg, unit))}`, `${unit} · weight × reps`),
    tile('Cardio minutes', formatNumber(summary.cardioMin, 1)),
    tile('Bodyweight reps', formatNumber(summary.bodyweightReps)),
    tile('Carries', `${formatNumber(summary.carryDistanceM)} m`, summary.carryLoadKgM ? `${formatNumber(kgToUnit(summary.carryLoadKgM, unit))} ${unit}·m` : null),
    tile('Timed holds', `${formatNumber(summary.timedSec / 60, 1)} min`)));

  // ----- Weekly volume -----
  const scopedIds = new Set(filterSessions(sessions, filters).map((s) => s.id));
  const scopedSets = sets.filter((s) => scopedIds.has(s.sessionId) && (filters.exerciseId === 'all' || s.exerciseId === filters.exerciseId));
  const weekly = weeklyVolume(scopedSets, sessionsById).slice(-8);
  root.append(h('section', { class: 'card' },
    h('h2', { class: 'card__title card__title--sm' }, `Weekly resistance volume (${unit})`),
    barChart({
      bars: weekly.map((w) => ({ label: formatDate(w.weekStart, { day: 'numeric', month: 'numeric' }), value: kgToUnit(w.volumeKg, unit) })),
      formatY: (v) => formatNumber(v), ariaLabel: 'Weekly resistance volume', emptyMessage: 'Complete weighted sets to see weekly volume.',
    })));

  // ----- Exercise progression -----
  root.append(exerciseSection(scopedSets, sessionsById, unit));

  // ----- Body weight -----
  root.append(bodyWeightSection(bodyWeights, unit, app));

  // ----- PRs -----
  const prs = personalRecords(scopedSets, sessionsById);
  root.append(h('section', { class: 'card' },
    h('h2', { class: 'card__title card__title--sm' }, 'Personal records'),
    prs.length ? h('ul', { class: 'pr-list' }, prs.map((r) => h('li', { class: 'pr-list__item' },
      h('span', { class: 'strong' }, r.name),
      h('span', { class: 'small' }, prText(r, unit))))) : h('p', { class: 'muted' }, 'No completed sets yet.'),
    h('p', { class: 'muted small' }, 'e1RM = estimated one-rep max (Epley: weight × (1 + reps / 30)). It is an estimate, not a tested maximum.')));

  // ----- History -----
  const history = filterSessions(sessions, filters)
    .filter((s) => filters.exerciseId === 'all' || scopedSets.some((x) => x.sessionId === s.id && x.completed))
    .sort((a, b) => `${b.date}${b.startedAt}`.localeCompare(`${a.date}${a.startedAt}`));
  root.append(h('section', { class: 'card' },
    h('h2', { class: 'card__title card__title--sm' }, 'Workout history'),
    history.length ? h('ul', { class: 'history' }, history.map((s) => {
      const done = sets.filter((x) => x.sessionId === s.id && x.completed);
      const volume = sumBy(done, setVolumeKg);
      return h('li', {}, h('a', { class: 'history__item', href: `#/today?session=${encodeURIComponent(s.id)}` },
        h('span', { class: 'history__main' }, h('span', { class: 'strong' }, s.title), h('span', { class: 'muted small' }, `${formatDate(s.date)} · ${s.blockName || ''} · W${(s.weekIndex ?? 0) + 1}`)),
        h('span', { class: 'history__meta small' },
          s.status === 'completed' ? h('span', { class: 'badge badge--success' }, 'Done') : h('span', { class: 'badge badge--warn' }, 'In progress'),
          h('span', {}, `${done.length} sets${volume ? ` · ${formatNumber(kgToUnit(volume, unit))} ${unit}` : ''}`),
          s.durationMs ? h('span', {}, formatDuration(s.durationMs)) : null)));
    })) : h('p', { class: 'muted' }, 'No workouts logged yet.')));
}

function prText(r, unit) {
  const parts = [];
  if (r.type === 'weighted' && r.bestWeight) parts.push(`Top ${formatWeight(r.bestWeight.weightKg, unit)} × ${r.bestWeight.reps}`);
  if (r.bestE1rm) parts.push(`e1RM ≈ ${formatWeight(Math.round(r.bestE1rm.value * 10) / 10, unit)}`);
  if (r.type === 'bodyweight' && r.bestReps) parts.push(`${r.bestReps.reps} reps${r.bestReps.weightKg ? ` (+${formatWeight(r.bestReps.weightKg, unit)})` : ''}`);
  if (r.type === 'timed' && r.bestSeconds) parts.push(`${r.bestSeconds.seconds} s`);
  if (r.type === 'carry' && r.bestDistance) parts.push(`${r.bestDistance.distanceM} m @ ${formatWeight(r.bestDistance.weightKg || 0, unit)}`);
  if (r.type === 'cardio' && r.bestMinutes) parts.push(`${trimNumber(r.bestMinutes.minutes, 1)} min`);
  return parts.join(' · ') || '—';
}

function exerciseSection(scopedSets, sessionsById, unit) {
  const card = h('section', { class: 'card' }, h('h2', { class: 'card__title card__title--sm' }, 'Exercise progression'));
  if (filters.exerciseId === 'all') {
    card.append(h('p', { class: 'muted' }, 'Choose an exercise in the filter above to see its weight and estimated 1RM over time.'));
    return card;
  }
  const points = exerciseProgression(scopedSets, sessionsById, filters.exerciseId);
  const x = (p) => parseISODate(p.date).getTime();
  const fmtX = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const type = scopedSets.find((s) => s.exerciseId === filters.exerciseId)?.exerciseType;
  if (type === 'weighted' || type === 'carry') {
    card.append(lineChart({
      series: [
        { label: 'Top weight', className: 'series-a', points: points.filter((p) => p.topWeightKg).map((p) => ({ x: x(p), y: kgToUnit(p.topWeightKg, unit) })) },
        type === 'weighted' ? { label: 'Estimated 1RM', className: 'series-b', points: points.filter((p) => p.bestE1rm).map((p) => ({ x: x(p), y: kgToUnit(p.bestE1rm, unit) })) } : null,
      ].filter(Boolean),
      formatY: (v) => trimNumber(v, 1), formatX: fmtX, ariaLabel: `Weight progression in ${unit}`,
    }));
  } else {
    const key = type === 'timed' ? 'bestSeconds' : type === 'cardio' ? 'minutes' : 'bestReps';
    const label = type === 'timed' ? 'Longest hold (s)' : type === 'cardio' ? 'Minutes' : 'Best reps';
    card.append(lineChart({
      series: [{ label, className: 'series-a', points: points.filter((p) => p[key]).map((p) => ({ x: x(p), y: p[key] })) }],
      formatY: (v) => trimNumber(v, 1), formatX: fmtX, ariaLabel: label,
    }));
  }
  if (points.length) {
    card.append(h('table', { class: 'data-table' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col' }, 'Top'), h('th', { scope: 'col' }, 'e1RM'), h('th', { scope: 'col' }, 'Volume'))),
      h('tbody', {}, points.slice(-10).reverse().map((p) => h('tr', {},
        h('td', {}, formatDate(p.date)),
        h('td', {}, p.topWeightKg ? formatWeight(p.topWeightKg, unit) : p.bestReps ? `${p.bestReps} reps` : p.bestSeconds ? `${p.bestSeconds} s` : '—'),
        h('td', {}, p.bestE1rm ? formatWeight(Math.round(p.bestE1rm * 10) / 10, unit) : '—'),
        h('td', {}, p.volumeKg ? `${formatNumber(kgToUnit(p.volumeKg, unit))}` : '—'))))));
  }
  return card;
}

function bodyWeightSection(records, unit, app) {
  const date = h('input', { type: 'date', class: 'input', value: todayISO(), max: todayISO() });
  const weight = h('input', { type: 'text', inputmode: 'decimal', class: 'input', placeholder: unit, 'aria-label': `Body weight in ${unit}` });
  const form = h('form', {
    class: 'inline-form',
    onsubmit: async (e) => {
      e.preventDefault();
      const value = parseNumber(weight.value);
      const kg = Number.isFinite(value) ? unitToKg(value, unit) : NaN;
      const ok = isISODate(date.value) && kg >= 20 && kg <= 400;
      weight.setAttribute('aria-invalid', String(!ok));
      if (!ok) { toast(`Enter a body weight between ${unit === 'lb' ? '44 and 880 lb' : '20 and 400 kg'}.`, { variant: 'warn' }); return; }
      const rounded = Math.round(kg * 100) / 100;
      await logBodyWeight(date.value, rounded);
      if (date.value === todayISO()) await saveProfile({ bodyWeightKg: rounded });
      toast('Body weight saved', { variant: 'success' });
      app.refresh();
    },
  }, field('Date', date), field(`Weight (${unit})`, weight), h('button', { type: 'submit', class: 'btn btn--primary' }, 'Log'));

  const latest = records[records.length - 1];
  const first = records[0];
  const delta = latest && first && records.length > 1 ? latest.weightKg - first.weightKg : null;
  return h('section', { class: 'card' },
    h('h2', { class: 'card__title card__title--sm' }, 'Body weight'),
    latest ? h('p', {}, h('span', { class: 'big-number big-number--sm' }, formatWeight(latest.weightKg, unit)),
      delta != null ? h('span', { class: 'muted small' }, `  ${delta >= 0 ? '+' : ''}${trimNumber(kgToUnit(delta, unit), 1)} ${unit} since ${formatDate(first.date)}`) : null) : null,
    lineChart({
      series: [{ label: 'Body weight', className: 'series-a', points: records.map((r) => ({ x: parseISODate(r.date).getTime(), y: kgToUnit(r.weightKg, unit) })) }],
      formatY: (v) => trimNumber(v, 1), formatX: (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
      ariaLabel: `Body weight trend in ${unit}`, emptyMessage: 'Log your body weight to see the trend.',
    }),
    form,
    records.length ? h('details', { class: 'howto' }, h('summary', {}, `All entries (${records.length})`),
      h('ul', { class: 'bw-list' }, [...records].reverse().map((r) => h('li', {},
        h('span', {}, `${formatDate(r.date)} · ${formatWeight(r.weightKg, unit)}`),
        h('button', {
          type: 'button', class: 'icon-btn', 'aria-label': `Delete body weight entry ${formatDate(r.date)}`,
          onclick: async () => {
            if (!(await confirmAction({ title: 'Delete entry?', message: `${formatDate(r.date)} · ${formatWeight(r.weightKg, unit)}`, confirmLabel: 'Delete', danger: true }))) return;
            await deleteBodyWeight(r.id);
            app.refresh();
          },
        }, '×'))))) : null);
}
