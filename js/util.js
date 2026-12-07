// Pure helpers: ids, local-date arithmetic, number parsing and unit conversion.
// Dates are stored as local calendar strings (YYYY-MM-DD); timestamps as ISO strings.

const pad = (n) => String(n).padStart(2, '0');

export function uid() {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const nowISO = () => new Date().toISOString();

export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const todayISO = () => toISODate(new Date());

/** Parse YYYY-MM-DD as local noon (avoids DST edge cases). */
export function parseISODate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function isISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = parseISODate(value);
  return !Number.isNaN(date.getTime()) && toISODate(date) === value;
}

export function addDays(iso, days) {
  const date = parseISODate(iso);
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

export function daysBetween(fromIso, toIso) {
  return Math.round((parseISODate(toIso) - parseISODate(fromIso)) / 86400000);
}

export const dayOfWeek = (iso) => parseISODate(iso).getDay();
export const sundayOnOrBefore = (iso) => addDays(iso, -dayOfWeek(iso));
export function sundayOnOrAfter(iso) {
  const dow = dayOfWeek(iso);
  return dow === 0 ? iso : addDays(iso, 7 - dow);
}

export function formatDate(iso, options = { weekday: 'short', day: 'numeric', month: 'short' }) {
  if (!isISODate(iso)) return '—';
  return parseISODate(iso).toLocaleDateString(undefined, options);
}

export const formatLongDate = (iso) =>
  formatDate(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export function formatDateTime(timestamp) {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** mm:ss or h:mm:ss. Countdowns round up, elapsed times round down. */
export function formatClock(ms, { roundUp = true } = {}) {
  const total = Math.max(0, roundUp ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return '< 1 min';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export const KG_PER_LB = 0.45359237;
export const kgToUnit = (kg, unit) => (unit === 'lb' ? kg / KG_PER_LB : kg);
export const unitToKg = (value, unit) => (unit === 'lb' ? value * KG_PER_LB : value);

export function trimNumber(value, maxDecimals = 2) {
  if (value == null || !Number.isFinite(value)) return '';
  return String(Number(value.toFixed(maxDecimals)));
}

export function formatWeight(kg, unit = 'kg') {
  if (kg == null || !Number.isFinite(kg)) return '—';
  return `${trimNumber(kgToUnit(kg, unit), unit === 'lb' ? 1 : 2)} ${unit}`;
}

export function weightInputValue(kg, unit = 'kg') {
  return kg == null ? '' : trimNumber(kgToUnit(kg, unit), unit === 'lb' ? 1 : 2);
}

export const roundToStep = (value, step) => (step > 0 ? Math.round(value / step) * step : value);

/** Accepts "62,5" and "62.5". Returns null for empty input, NaN for invalid input. */
export function parseNumber(raw) {
  if (raw == null) return null;
  const text = String(raw).trim().replace(',', '.');
  if (text === '') return null;
  if (!/^-?\d*\.?\d+$/.test(text) && !/^-?\d+\.$/.test(text)) return NaN;
  const value = Number(text);
  return Number.isFinite(value) ? value : NaN;
}

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function sumBy(items, fn) {
  let total = 0;
  for (const item of items) {
    const value = fn(item);
    if (Number.isFinite(value)) total += value;
  }
  return total;
}

export function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

export function formatNumber(value, maxDecimals = 0) {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString(undefined, { maximumFractionDigits: maxDecimals });
}

export function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export const deepClone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
