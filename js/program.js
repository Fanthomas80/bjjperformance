// Training blocks: the planned side of the data model.
// A block holds its own copy of the template's days, so editing templates never rewrites
// a running block. Reschedules are stored as day offsets from the start date, so changing
// the start date shifts the whole plan consistently. Substitutions only affect planned days;
// started sessions keep their own snapshot.

import { get, getAll, put } from './db.js';
import { emit } from './events.js';
import { uid, nowISO, addDays, daysBetween, todayISO, deepClone } from './util.js';
import { getSettings, saveSettings } from './store.js';

export function createBlockRecord(template, { name, startDate }) {
  const now = nowISO();
  return {
    id: uid(),
    name,
    templateId: template.id,
    templateVersion: template.version,
    templateName: template.name,
    startDate,
    weeks: deepClone(template.weeks),
    days: deepClone(template.days),
    reschedules: {},
    substitutions: {},
    createdAt: now,
    updatedAt: now,
  };
}

export async function getBlocks() {
  return (await getAll('trainingBlocks')).sort((a, b) => a.startDate.localeCompare(b.startDate));
}

export const getBlock = (id) => (id ? get('trainingBlocks', id) : Promise.resolve(undefined));
export const getTemplates = () => getAll('programTemplates');

export async function getActiveBlock() {
  const settings = await getSettings();
  let block = await getBlock(settings.activeBlockId);
  if (!block) {
    const blocks = await getBlocks();
    const today = todayISO();
    block = blocks.find((b) => b.startDate <= today && blockEndDate(b) >= today) || blocks[blocks.length - 1];
    if (block) await saveSettings({ activeBlockId: block.id });
  }
  return block || null;
}

export async function saveBlock(block) {
  block.updatedAt = nowISO();
  await put('trainingBlocks', block);
  emit('data-changed');
  return block;
}

export async function createBlock({ name, startDate, templateId }) {
  const template = await get('programTemplates', templateId);
  if (!template) throw new Error('Program template not found.');
  const block = createBlockRecord(template, { name, startDate });
  await put('trainingBlocks', block);
  await saveSettings({ activeBlockId: block.id });
  emit('data-changed');
  return block;
}

export const blockLength = (block) => block.days.length;
export const blockEndDate = (block) => addDays(block.startDate, block.days.length - 1);
export const weekIndexOfDay = (index) => Math.floor(index / 7);

export function dayDate(block, index) {
  const offset = block.reschedules?.[index];
  return addDays(block.startDate, Number.isInteger(offset) ? offset : index);
}

export const isRescheduled = (block, index) => Number.isInteger(block.reschedules?.[index]);

/** Days scheduled on a date, workouts first. */
export function dayEntriesForDate(block, iso) {
  return block.days
    .filter((day) => dayDate(block, day.index) === iso)
    .sort((a, b) => (a.type === b.type ? a.index - b.index : a.type === 'workout' ? -1 : 1));
}

/** 0-based position of a date inside the block calendar, or null when outside. */
export function calendarIndexOfDate(block, iso) {
  const n = daysBetween(block.startDate, iso);
  return n >= 0 && n < block.days.length ? n : null;
}

/** Planned prescriptions with substitutions applied and library details attached. */
export function resolvePrescriptions(block, day, exerciseMap) {
  return day.exercises.map((p) => {
    const substituteId = block.substitutions?.[day.index]?.[p.slot];
    const exercise = exerciseMap.get(substituteId) || exerciseMap.get(p.exerciseId) || {
      id: p.exerciseId, name: 'Unknown exercise', type: 'weighted', category: 'other', region: 'none', increment: 2.5, rest: 90, instructions: '',
    };
    return {
      ...p,
      exerciseId: exercise.id,
      originalExerciseId: p.exerciseId,
      substituted: Boolean(substituteId && substituteId !== p.exerciseId && exercise.id === substituteId),
      exercise,
    };
  });
}

export async function rescheduleDay(block, index, iso) {
  const offset = daysBetween(block.startDate, iso);
  if (offset < 0 || offset >= block.days.length) throw new Error('The new date must be inside this training block.');
  block.reschedules = { ...(block.reschedules || {}) };
  if (offset === index) delete block.reschedules[index];
  else block.reschedules[index] = offset;
  return saveBlock(block);
}

/**
 * Substitute an exercise in the plan. With applyToRemaining, every later day using the same
 * slot (e.g. "pushA-2") that has not been started yet gets the substitution too.
 */
export async function setSubstitution(block, index, slot, exerciseId, { applyToRemaining = false, startedDayIndexes = new Set() } = {}) {
  block.substitutions = deepClone(block.substitutions || {});
  const targets = applyToRemaining
    ? block.days.filter((d) => d.index >= index && !startedDayIndexes.has(d.index) && d.exercises.some((p) => p.slot === slot))
    : [block.days[index]];
  for (const day of targets) {
    const prescription = day.exercises.find((p) => p.slot === slot);
    if (!prescription) continue;
    const map = { ...(block.substitutions[day.index] || {}) };
    if (exerciseId === prescription.exerciseId) delete map[slot];
    else map[slot] = exerciseId;
    if (Object.keys(map).length) block.substitutions[day.index] = map;
    else delete block.substitutions[day.index];
  }
  return saveBlock(block);
}

export async function changeBlockStart(block, startDate) {
  block.startDate = startDate;
  return saveBlock(block);
}

export const workoutDays = (block) => block.days.filter((d) => d.type === 'workout');
