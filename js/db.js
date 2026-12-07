// Versioned IndexedDB wrapper. Migrations are additive: never drop a store that holds user data.
// Inside transaction() callbacks, await ONLY IndexedDB requests (via reqP) — awaiting anything
// else lets Safari auto-commit the transaction.

export const DB_NAME = 'bjj-performance';
export const DB_VERSION = 1;

export const STORE_NAMES = [
  'athleteProfile', 'settings', 'exercises', 'programTemplates', 'trainingBlocks',
  'workoutSessions', 'exerciseSets', 'bodyWeightRecords', 'activeTimers', 'metadata',
];

/** MIGRATIONS[n] upgrades a database from version n-1 to n. */
const MIGRATIONS = {
  1(db) {
    db.createObjectStore('athleteProfile', { keyPath: 'id' });
    db.createObjectStore('settings', { keyPath: 'id' });
    db.createObjectStore('exercises', { keyPath: 'id' }).createIndex('category', 'category');
    db.createObjectStore('programTemplates', { keyPath: 'id' });
    db.createObjectStore('trainingBlocks', { keyPath: 'id' }).createIndex('startDate', 'startDate');
    const sessions = db.createObjectStore('workoutSessions', { keyPath: 'id' });
    sessions.createIndex('blockId', 'blockId');
    sessions.createIndex('date', 'date');
    sessions.createIndex('status', 'status');
    const sets = db.createObjectStore('exerciseSets', { keyPath: 'id' });
    sets.createIndex('sessionId', 'sessionId');
    sets.createIndex('exerciseId', 'exerciseId');
    db.createObjectStore('bodyWeightRecords', { keyPath: 'id' }).createIndex('date', 'date');
    db.createObjectStore('activeTimers', { keyPath: 'id' });
    db.createObjectStore('metadata', { keyPath: 'key' });
  },
};

let dbPromise = null;

export function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('IndexedDB is not available. Private browsing mode may block local storage.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      for (let version = event.oldVersion + 1; version <= DB_VERSION; version++) {
        MIGRATIONS[version]?.(db, request.transaction);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Another tab is upgrading: release our connection so it is not blocked.
      db.onversionchange = () => { db.close(); dbPromise = null; };
      db.onclose = () => { dbPromise = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error('Could not open the database.'));
    request.onblocked = () => {
      globalThis.dispatchEvent?.(new CustomEvent('db-blocked'));
    };
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

export function reqP(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Run work(stores, tx) in one transaction. Resolves with work's return value after the
 * transaction commits; rejects (and aborts) if work throws or any request fails.
 */
export async function transaction(storeNames, mode, work) {
  const db = await openDatabase();
  const names = [].concat(storeNames);
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(names, mode);
    } catch (error) {
      reject(error);
      return;
    }
    let result;
    let failed = false;
    const fail = (error) => {
      if (failed) return;
      failed = true;
      try { tx.abort(); } catch { /* already finished */ }
      reject(error);
    };
    tx.oncomplete = () => { if (!failed) resolve(result); };
    tx.onerror = () => fail(tx.error || new Error('Database transaction failed.'));
    tx.onabort = () => fail(tx.error || new Error('Database transaction was aborted.'));
    try {
      const stores = Object.fromEntries(names.map((name) => [name, tx.objectStore(name)]));
      const value = work(stores, tx);
      if (value && typeof value.then === 'function') value.then((v) => { result = v; }, fail);
      else result = value;
    } catch (error) {
      fail(error);
    }
  });
}

export const get = (store, key) => transaction(store, 'readonly', (s) => reqP(s[store].get(key)));
export const getAll = (store) => transaction(store, 'readonly', (s) => reqP(s[store].getAll()));
export const getAllByIndex = (store, index, query) =>
  transaction(store, 'readonly', (s) => reqP(s[store].index(index).getAll(query)));
export const put = (store, value) => transaction(store, 'readwrite', (s) => { s[store].put(value); return value; });
export const remove = (store, key) => transaction(store, 'readwrite', (s) => { s[store].delete(key); });

export async function getMeta(key) {
  const record = await get('metadata', key);
  return record ? record.value : undefined;
}

export const setMeta = (key, value) => put('metadata', { key, value, updatedAt: new Date().toISOString() });

export function countAll() {
  return transaction(STORE_NAMES, 'readonly', async (s) => {
    const counts = {};
    for (const name of STORE_NAMES) counts[name] = await reqP(s[name].count());
    return counts;
  });
}

export function clearAllStores() {
  return transaction(STORE_NAMES, 'readwrite', (s) => { for (const name of STORE_NAMES) s[name].clear(); });
}
