// First-run seeding and idempotent post-update top-ups. Never overwrites user data:
// built-in exercises are only added when missing; settings only gain missing keys.

import { transaction, reqP, DB_VERSION } from './db.js';
import { BUILTIN_EXERCISES, buildDefaultTemplate, DEFAULT_TEMPLATE_ID, TEMPLATE_VERSION } from './program-data.js';
import { DEFAULT_SETTINGS, DEFAULT_PROFILE, mergeDefaults } from './store.js';
import { createBlockRecord } from './program.js';
import { nowISO, todayISO, sundayOnOrBefore, uid } from './util.js';
import { APP_VERSION } from './version.js';

const SEED_STORES = ['exercises', 'programTemplates', 'settings', 'athleteProfile', 'metadata', 'trainingBlocks', 'bodyWeightRecords'];

export function ensureSeedData() {
  const now = nowISO();
  const today = todayISO();
  return transaction(SEED_STORES, 'readwrite', async (s) => {
    const existingIds = new Set(await reqP(s.exercises.getAllKeys()));
    for (const exercise of BUILTIN_EXERCISES) {
      if (!existingIds.has(exercise.id)) s.exercises.put({ ...exercise, createdAt: now, updatedAt: now });
    }

    const storedTemplate = await reqP(s.programTemplates.get(DEFAULT_TEMPLATE_ID));
    const template = buildDefaultTemplate();
    if (!storedTemplate || (storedTemplate.version || 0) < TEMPLATE_VERSION) {
      s.programTemplates.put({ ...template, createdAt: storedTemplate?.createdAt || now, updatedAt: now });
    }

    const settings = mergeDefaults(DEFAULT_SETTINGS, await reqP(s.settings.get('app')));
    const storedProfile = await reqP(s.athleteProfile.get('me'));
    const profile = mergeDefaults(DEFAULT_PROFILE, storedProfile);
    if (!storedProfile) s.athleteProfile.put({ ...profile, updatedAt: now });

    if ((await reqP(s.trainingBlocks.count())) === 0) {
      const block = createBlockRecord(template, { name: 'Block 1 · Off-mat strength', startDate: sundayOnOrBefore(today) });
      s.trainingBlocks.put(block);
      settings.activeBlockId = block.id;
    }
    s.settings.put(settings);

    if ((await reqP(s.bodyWeightRecords.count())) === 0 && profile.bodyWeightKg > 0) {
      s.bodyWeightRecords.put({ id: uid(), date: today, weightKg: profile.bodyWeightKg, createdAt: now, updatedAt: now });
    }

    if (!(await reqP(s.metadata.get('installedAt')))) s.metadata.put({ key: 'installedAt', value: now, updatedAt: now });
    s.metadata.put({ key: 'schemaVersion', value: DB_VERSION, updatedAt: now });
    s.metadata.put({ key: 'appVersion', value: APP_VERSION, updatedAt: now });
  });
}
