// Application bootstrap: database, seeding, hash router, global timer alerts, rest bar,
// service-worker registration and update flow.

import { openDatabase } from './db.js';
import { ensureSeedData } from './seed.js';
import { getSettings } from './store.js';
import { on } from './events.js';
import { initTimers, onTick, onTimerAlert, adjustRest, stopRest } from './timer-engine.js';
import { unlockAudio, beep } from './sound.js';
import { h, toast } from './dom.js';
import { formatClock } from './util.js';
import * as todayView from './views/today.js';
import * as programView from './views/program.js';
import * as timerView from './views/timer.js';
import * as progressView from './views/progress.js';
import * as settingsView from './views/settings.js';

const ROUTES = { today: todayView, program: programView, timer: timerView, progress: progressView, settings: settingsView };
const TITLES = { today: 'Today', program: 'Program', timer: 'Timer', progress: 'Progress', settings: 'Settings' };

const viewEl = document.getElementById('view');
let currentRoute = null;
let renderChain = Promise.resolve();
let offline = { ready: false, text: 'Checking…' };
let soundOn = true;
let reloadRequested = false;

// ---------------- Routing ----------------
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const name = Object.hasOwn(ROUTES, path) ? path : 'today';
  return { name, params: Object.fromEntries(new URLSearchParams(query)) };
}

function renderRoute({ preserveScroll = false } = {}) {
  renderChain = renderChain.then(() => doRender(preserveScroll)).catch(() => {});
  return renderChain;
}

async function doRender(preserveScroll) {
  const { name, params } = parseHash();
  await todayView.flushPendingSaves().catch(() => {});
  if (currentRoute) ROUTES[currentRoute].teardown?.();
  const scrollY = window.scrollY;
  const container = h('div', { class: 'view-inner' });
  try {
    await ROUTES[name].render(container, params, appApi);
  } catch (error) {
    container.replaceChildren(h('section', { class: 'card card--error', role: 'alert' },
      h('h2', { class: 'card__title' }, 'Something went wrong'),
      h('p', {}, error?.message || String(error)),
      h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => location.reload() }, 'Reload app')));
  }
  viewEl.replaceChildren(container);
  const changed = currentRoute !== name;
  currentRoute = name;
  document.title = `${TITLES[name]} · BJJ Performance`;
  for (const link of document.querySelectorAll('.tabbar__link')) {
    const active = link.dataset.route === name;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  updateRestBar();
  if (preserveScroll) window.scrollTo(0, scrollY);
  else {
    window.scrollTo(0, 0);
    if (changed) viewEl.focus({ preventScroll: true });
  }
}

const appApi = {
  navigate(hash, { replace = false } = {}) {
    if (replace) {
      history.replaceState(null, '', hash);
      renderRoute({ preserveScroll: true });
    } else if (location.hash === hash) {
      renderRoute({ preserveScroll: true });
    } else {
      location.hash = hash;
    }
  },
  refresh: () => renderRoute({ preserveScroll: true }),
  flush: () => todayView.flushPendingSaves(),
  offlineStatus: () => offline,
  applyTheme,
};

// ---------------- Theme ----------------
function applyTheme(theme) {
  const value = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = value;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', value === 'light' ? '#F8FAFC' : '#0B0F14');
}

// ---------------- Rest bar & alerts ----------------
const restBar = document.getElementById('rest-bar');
const restTime = document.getElementById('rest-bar-time');
const restLabel = document.getElementById('rest-bar-label');
let lastRest = null;

function updateRestBar(rest = lastRest) {
  lastRest = rest;
  const visible = Boolean(rest) && currentRoute !== 'timer';
  restBar.hidden = !visible;
  document.body.classList.toggle('has-rest-bar', visible);
  if (!visible) return;
  restTime.textContent = rest.done ? 'Go' : formatClock(rest.remainingMs);
  restLabel.textContent = rest.done ? 'Rest complete' : rest.paused ? `Paused · ${rest.label}` : `Rest · ${rest.label}`;
  restBar.classList.toggle('is-done', rest.done);
}

function setupGlobalTimers() {
  document.getElementById('rest-bar-plus').addEventListener('click', () => adjustRest(15));
  document.getElementById('rest-bar-skip').addEventListener('click', () => stopRest());
  onTick((snap) => updateRestBar(snap.rest));
  onTimerAlert((alert) => {
    const sound = (opts) => { if (soundOn && document.visibilityState === 'visible') beep(opts); };
    switch (alert.type) {
      case 'rest-done':
        sound({ count: 2, frequency: 880 });
        toast('Rest complete — next set', { variant: 'success' });
        break;
      case 'hiit-phase':
        if (alert.phase?.kind === 'work') sound({ count: 3, frequency: 1046, duration: 0.12, gap: 0.08 });
        else sound({ count: 1, frequency: 523, duration: 0.3 });
        break;
      case 'hiit-done':
        sound({ count: 3, frequency: 784, duration: 0.25 });
        toast('HIIT complete. Log your minutes.', { variant: 'success', duration: 6000 });
        break;
      case 'workout-warning':
        sound({ count: 2, frequency: 660 });
        toast('55 minutes — start wrapping up the session.', { variant: 'warn', duration: 10000 });
        break;
      case 'workout-limit':
        sound({ count: 3, frequency: 523, duration: 0.3 });
        toast('60 minutes reached. Time to finish the workout.', { variant: 'error', sticky: true });
        break;
      case 'error':
        toast(alert.message, { variant: 'error' });
        break;
      default:
        break;
    }
  });
}

// ---------------- Service worker ----------------
const offlineDot = document.getElementById('offline-indicator');

function setOffline(ready, text) {
  offline = { ready, text };
  offlineDot.classList.toggle('is-ready', ready);
  offlineDot.title = text;
  offlineDot.querySelector('.visually-hidden').textContent = text;
  offlineDot.querySelector('.status-pill__text').textContent = ready ? 'Offline ready' : 'Online only';
}

function askWorker(worker, message, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), timeoutMs);
    channel.port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data); };
    worker.postMessage(message, [channel.port2]);
  });
}

async function checkOfflineStatus() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const worker = navigator.serviceWorker.controller || reg?.active;
    if (!worker) { setOffline(false, 'Installing offline support…'); return; }
    const status = await askWorker(worker, { type: 'GET_STATUS' });
    if (status && status.cached === status.total) setOffline(true, `Available offline (cache v${status.version}, ${status.total} files)`);
    else if (status) setOffline(false, `Caching files ${status.cached}/${status.total}…`);
    else setOffline(false, 'Offline status unknown');
  } catch {
    setOffline(false, 'Offline status unknown');
  }
}

function showUpdateBanner(reg) {
  const banner = document.getElementById('update-banner');
  banner.hidden = false;
  document.getElementById('update-now').onclick = async () => {
    await todayView.flushPendingSaves().catch(() => {});
    reloadRequested = true;
    if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    else location.reload();
  };
  document.getElementById('update-later').onclick = () => { banner.hidden = true; };
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) { setOffline(false, 'Offline mode is not supported in this browser'); return; }
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    if (reg.waiting && navigator.serviceWorker.controller) showUpdateBanner(reg);
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed') {
          if (navigator.serviceWorker.controller) showUpdateBanner(reg);
          else toast('App saved for offline use', { variant: 'success' });
        }
        if (worker.state === 'activated') checkOfflineStatus();
      });
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadRequested) location.reload();
      else checkOfflineStatus();
    });
    await navigator.serviceWorker.ready;
    checkOfflineStatus();
    let lastCheck = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck > 30 * 60 * 1000) {
        lastCheck = Date.now();
        reg.update().catch(() => {});
      }
    });
  } catch (error) {
    setOffline(false, `Offline support unavailable (${error.message})`);
  }
}

// ---------------- Boot ----------------
function fatal(error) {
  viewEl.replaceChildren(h('section', { class: 'card card--error', role: 'alert' },
    h('h1', { class: 'card__title' }, 'Local storage unavailable'),
    h('p', {}, error?.message || String(error)),
    h('p', { class: 'muted small' }, 'BJJ Performance stores everything on this device using IndexedDB. Private browsing or disabled website data can block it. Open the app in normal Safari mode or from the Home Screen.'),
    h('button', { type: 'button', class: 'btn btn--primary', onclick: () => location.reload() }, 'Try again')));
}

async function boot() {
  try {
    await openDatabase();
    await ensureSeedData();
  } catch (error) {
    fatal(error);
    registerServiceWorker();
    return;
  }
  const settings = await getSettings();
  applyTheme(settings.theme);
  soundOn = settings.sound;
  on('settings-changed', (s) => { applyTheme(s.theme); soundOn = s.sound; });

  await initTimers();
  setupGlobalTimers();

  window.addEventListener('hashchange', () => renderRoute());
  document.addEventListener('pointerdown', unlockAudio, { passive: true });
  document.addEventListener('keydown', unlockAudio);
  const flush = () => { todayView.flushPendingSaves().catch(() => {}); };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('unhandledrejection', (event) => {
    event.preventDefault();
    toast(`Unexpected error: ${event.reason?.message || event.reason}`, { variant: 'error' });
  });
  window.addEventListener('db-blocked', () => toast('Close other open tabs of this app to finish the update.', { variant: 'warn', sticky: true }));

  if (!location.hash) history.replaceState(null, '', '#/today');
  await renderRoute();
  registerServiceWorker();
  navigator.storage?.persist?.().catch(() => {});
}

boot();
