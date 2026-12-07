// Headless Chrome end-to-end smoke test over the DevTools protocol (no dependencies).
// 1) Serve the app:   python -m http.server 8765 --bind 127.0.0.1
// 2) Run:             node --experimental-websocket tools/e2e-smoke.mjs <outDir>
// Env: CHROME_PATH (default: Windows Chrome path), APP_URL (default http://localhost:8765/).
// Prints each step's result plus every console error/exception; writes screenshots to <outDir>.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });
const PORT = 9333;
const APP = process.env.APP_URL || 'http://localhost:8765/';
const chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${OUT}/profile`, '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (targets.length) break; } catch { /* starting */ }
  await sleep(200);
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const problems = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) problems.push(`console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  if (msg.method === 'Runtime.exceptionThrown') problems.push(`exception: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') problems.push(`log: ${msg.params.entry.text} ${msg.params.entry.url || ''}`);
});
const send = (method, params = {}) => new Promise((resolve) => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params })); });
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(`eval failed: ${r.result.exceptionDetails.exception?.description} :: ${expression.slice(0, 120)}`);
  return r.result?.result?.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64'));
}
const log = (...a) => console.log(...a);

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: APP });
await sleep(2500);

const waitFor = async (expr, label, timeout = 6000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (await evaluate(expr)) return; await sleep(150); }
  throw new Error(`timeout waiting for ${label}`);
};
const clickText = (selector, text) => evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.textContent.trim().startsWith(${JSON.stringify(text)})); if (!el) throw new Error('not found: ' + ${JSON.stringify(text)}); el.click(); return true; })()`);
const go = async (hash) => { await evaluate(`location.hash = ${JSON.stringify(hash)}`); await sleep(700); };

try {
  await waitFor(`!!document.querySelector('.hero__title')`, 'today render');
  log('Today title:', await evaluate(`document.querySelector('.hero__title').textContent`));
  await shot('01-today');

  // Start workout
  await clickText('button', 'Start workout');
  await waitFor(`!!document.querySelector('.set-row:not(.set-row--head)')`, 'set rows');
  await sleep(500);
  log('Session hash:', await evaluate('location.hash'));

  // Fill the first squat set (exercise 2) and complete it
  const r = await evaluate(`(async () => {
    const cards = [...document.querySelectorAll('article.exercise')];
    const squat = cards[1];
    const row = squat.querySelector('.set-row:not(.set-row--head)');
    const [w, reps] = row.querySelectorAll('input.input--num');
    w.value = '100'; w.dispatchEvent(new Event('input', { bubbles: true }));
    reps.value = '5'; reps.dispatchEvent(new Event('input', { bubbles: true }));
    const rpe = row.querySelector('select'); rpe.value = '7'; rpe.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 600));
    const cb = row.querySelector('input[type=checkbox]'); cb.click();
    await new Promise(r => setTimeout(r, 800));
    // Second set: leave weight empty, should copy from previous; reps empty -> target
    const row2 = squat.querySelectorAll('.set-row:not(.set-row--head)')[1];
    row2.querySelector('input[type=checkbox]').click();
    await new Promise(r => setTimeout(r, 800));
    return { done1: row.classList.contains('is-done'), done2: row2.classList.contains('is-done'), w2: row2.querySelector('input.input--num').value,
      progress: document.querySelector('.progress-wrap .muted').textContent, restBar: !document.getElementById('rest-bar').hidden };
  })()`);
  log('Set logging:', JSON.stringify(r));
  await shot('02-workout');
  await evaluate(`document.querySelectorAll('.toast__close').forEach(b => b.click()); [...document.querySelectorAll('article.exercise')][1].scrollIntoView(); window.scrollBy(0, -60)`);
  await sleep(300);
  await shot('02b-sets');

  // Invalid input is flagged and not saved
  const inv = await evaluate(`(async () => {
    const row = [...document.querySelectorAll('article.exercise')][2].querySelector('.set-row:not(.set-row--head)');
    const w = row.querySelector('input.input--num'); w.value = 'abc'; w.dispatchEvent(new Event('input', { bubbles: true }));
    return w.getAttribute('aria-invalid');
  })()`);
  log('Invalid flagged:', inv);

  // Navigate away and back: state persists
  await go('#/progress');
  await go('#/today');
  const persisted = await evaluate(`(() => { const row = [...document.querySelectorAll('article.exercise')][1].querySelector('.set-row:not(.set-row--head)'); return { w: row.querySelector('input.input--num').value, done: row.classList.contains('is-done') }; })()`);
  log('Persisted after navigation:', JSON.stringify(persisted));

  // Reload: state persists via IndexedDB, timer continues
  await send('Page.reload');
  await sleep(2000);
  const afterReload = await evaluate(`(() => { const row = [...document.querySelectorAll('article.exercise')][1]?.querySelector('.set-row:not(.set-row--head)'); return { w: row?.querySelector('input.input--num').value, done: row?.classList.contains('is-done'), elapsed: document.querySelector('.big-number')?.textContent }; })()`);
  log('Persisted after reload:', JSON.stringify(afterReload));

  // Skip an exercise, substitute another
  await evaluate(`(() => { const card = [...document.querySelectorAll('article.exercise')][5]; [...card.querySelectorAll('button')].find(b => b.textContent === 'Skip').click(); })()`);
  await sleep(700);
  log('Skipped:', await evaluate(`[...document.querySelectorAll('article.exercise')][5].classList.contains('is-skipped')`));
  await evaluate(`(() => { const card = [...document.querySelectorAll('article.exercise')][3]; [...card.querySelectorAll('button')].find(b => b.textContent === 'Substitute').click(); })()`);
  await sleep(400);
  await evaluate(`(() => { const sel = document.querySelector('dialog select'); sel.value = 'ex-landmine-press'; [...document.querySelectorAll('dialog button')].find(b => b.textContent === 'Substitute').click(); })()`);
  await sleep(800);
  log('Substituted name:', await evaluate(`[...document.querySelectorAll('article.exercise')][3].querySelector('.exercise__name').textContent`));

  // Timer screens
  await go('#/timer?mode=rest');
  await shot('03-timer-rest');
  await go('#/timer?mode=hiit');
  await clickText('button', 'Start HIIT');
  await sleep(1200);
  log('HIIT phase:', await evaluate(`document.querySelector('.phase-label').textContent + ' ' + document.querySelector('.timer-display').textContent`));
  await shot('04-timer-hiit');
  await go('#/timer?mode=workout');
  await shot('05-timer-workout');

  // Finish workout
  await go('#/today');
  await clickText('button', 'Finish workout');
  await sleep(400);
  if (await evaluate(`!!document.querySelector('dialog') && document.querySelector('dialog h2').textContent.startsWith('Some sets')`)) {
    await clickText('dialog button', 'Continue');
    await sleep(400);
  }
  await clickText('dialog button', 'Finish & save');
  await sleep(1000);
  log('Status after finish:', await evaluate(`document.querySelector('.card--workout .badge')?.textContent`));

  // Program
  await go('#/program');
  log('Calendar cells:', await evaluate(`document.querySelectorAll('.cal-day').length`), 'completed:', await evaluate(`document.querySelectorAll('.cal-day--completed').length`));
  await shot('06-program');
  // Reschedule Push B (day index 4) to day 3 (rest)
  await evaluate(`[...document.querySelectorAll('.cal-day')][4].click()`);
  await sleep(600);
  await clickText('button', 'Reschedule');
  await sleep(300);
  await evaluate(`(() => { const i = document.querySelector('dialog input[type=date]'); i.value = i.min.slice(0,8) + String(Number(i.min.slice(8)) + 3).padStart(2,'0'); [...document.querySelectorAll('dialog button')].find(b => b.textContent === 'Move workout').click(); })()`);
  await sleep(800);
  log('Moved cell 3 label:', await evaluate(`[...document.querySelectorAll('.cal-day')][3].getAttribute('aria-label')`));

  // Progress
  await go('#/progress');
  await evaluate(`(() => { const s = [...document.querySelectorAll('.filters select')][2]; s.value = 'ex-back-squat'; s.dispatchEvent(new Event('change')); })()`);
  await sleep(800);
  log('Volume tile:', await evaluate(`[...document.querySelectorAll('.stat')].map(s => s.querySelector('.stat__label').textContent + '=' + s.querySelector('.stat__value').textContent).join(' | ')`));
  await shot('07-progress');

  // Settings + backup round trip in page context
  await go('#/settings');
  await shot('08-settings');
  const backup = await evaluate(`(async () => {
    const m = await import('./js/backup.js');
    const b = await m.buildBackup();
    const v = m.validateBackup(JSON.parse(JSON.stringify(b)));
    const stats = await m.importBackup(v.backup, 'merge');
    const stats2 = await m.importBackup(v.backup, 'replace');
    return { ok: v.ok, counts: v.counts, merge: stats, replace: stats2 };
  })()`);
  log('Backup round trip:', JSON.stringify(backup));
  log('Status list:', await evaluate(`document.querySelector('.status-list').innerText.replace(/\\n/g,' | ')`));

  // Light theme screenshot
  await evaluate(`(() => { const s = [...document.querySelectorAll('select')].find(x => [...x.options].some(o => o.value === 'light')); s.value = 'light'; s.dispatchEvent(new Event('change')); })()`);
  await sleep(500);
  await go('#/today');
  await shot('09-today-light');
  await go('#/settings');
  await evaluate(`(() => { const s = [...document.querySelectorAll('select')].find(x => [...x.options].some(o => o.value === 'light')); s.value = 'dark'; s.dispatchEvent(new Event('change')); })()`);
  await sleep(500);

  // Offline: SW must serve the app shell
  const swState = await evaluate(`(async () => { const r = await navigator.serviceWorker.ready; return { active: !!r.active, controlled: !!navigator.serviceWorker.controller, caches: await caches.keys() }; })()`);
  log('Service worker:', JSON.stringify(swState));
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await send('Page.navigate', { url: APP + '#/program' });
  await sleep(2500);
  log('Offline render:', await evaluate(`document.querySelector('.card__title')?.textContent || 'NOTHING'`), '| indicator:', await evaluate(`document.getElementById('offline-indicator').title`));
  await shot('10-offline-program');
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
} catch (error) {
  problems.push(`TEST FAILURE: ${error.message}`);
  await shot('zz-failure').catch(() => {});
}

log('\nPROBLEMS (' + problems.length + '):');
for (const p of problems) log(' - ' + p);
ws.close();
chrome.kill();
process.exit(0);
