// Dependency-free SVG charts built with createElementNS (no markup strings).

import { svg, h } from './dom.js';

const W = 340;
const PAD = { top: 12, right: 12, bottom: 26, left: 44 };

function niceStep(range, ticks = 4) {
  const raw = range / ticks || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
}

function yScale(values, height) {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const step = niceStep(max - min);
  min = Math.floor(min / step) * step;
  max = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Number(v.toFixed(6)));
  const inner = height - PAD.top - PAD.bottom;
  return { ticks, map: (v) => PAD.top + inner - ((v - min) / (max - min)) * inner };
}

function emptyChart(message) {
  return h('p', { class: 'chart-empty' }, message);
}

/**
 * series: [{ label, className, points: [{ x: number, y: number }] }]
 */
export function lineChart({ series, height = 190, formatY = String, formatX = String, ariaLabel, emptyMessage = 'No data yet.' }) {
  const all = series.flatMap((s) => s.points).filter((p) => Number.isFinite(p.y));
  if (!all.length) return emptyChart(emptyMessage);
  const xs = all.map((p) => p.x);
  let xMin = Math.min(...xs);
  let xMax = Math.max(...xs);
  if (xMin === xMax) { xMin -= 86400000; xMax += 86400000; }
  const innerW = W - PAD.left - PAD.right;
  const mapX = (x) => PAD.left + ((x - xMin) / (xMax - xMin)) * innerW;
  const y = yScale(all.map((p) => p.y), height);

  const root = svg('svg', { viewBox: `0 0 ${W} ${height}`, class: 'chart', role: 'img', 'aria-label': ariaLabel, preserveAspectRatio: 'xMidYMid meet' });
  for (const tick of y.ticks) {
    const yy = y.map(tick);
    root.append(
      svg('line', { x1: PAD.left, x2: W - PAD.right, y1: yy, y2: yy, class: 'chart__grid' }),
      svg('text', { x: PAD.left - 6, y: yy + 4, class: 'chart__label', 'text-anchor': 'end' }, formatY(tick)),
    );
  }
  root.append(
    svg('text', { x: PAD.left, y: height - 6, class: 'chart__label', 'text-anchor': 'start' }, formatX(Math.min(...xs))),
    svg('text', { x: W - PAD.right, y: height - 6, class: 'chart__label', 'text-anchor': 'end' }, formatX(Math.max(...xs))),
  );
  for (const s of series) {
    const pts = s.points.filter((p) => Number.isFinite(p.y)).sort((a, b) => a.x - b.x);
    if (!pts.length) continue;
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${mapX(p.x).toFixed(1)},${y.map(p.y).toFixed(1)}`).join(' ');
    root.append(svg('path', { d, class: ['chart__line', s.className].filter(Boolean).join(' ') }));
    for (const p of pts) {
      root.append(svg('circle', { cx: mapX(p.x).toFixed(1), cy: y.map(p.y).toFixed(1), r: 3.5, class: ['chart__dot', s.className].filter(Boolean).join(' ') },
        svg('title', {}, `${formatX(p.x)}: ${formatY(p.y)}`)));
    }
  }
  const legend = series.length > 1
    ? h('div', { class: 'chart-legend' }, series.map((s) => h('span', { class: ['chart-legend__item', s.className] }, s.label)))
    : null;
  return h('figure', { class: 'chart-figure' }, root, legend);
}

/** bars: [{ label, value }] */
export function barChart({ bars, height = 170, formatY = String, ariaLabel, emptyMessage = 'No data yet.' }) {
  if (!bars.length || bars.every((b) => !b.value)) return emptyChart(emptyMessage);
  const y = yScale([0, ...bars.map((b) => b.value)], height);
  const innerW = W - PAD.left - PAD.right;
  const slot = innerW / bars.length;
  const barW = Math.min(36, slot * 0.6);
  const root = svg('svg', { viewBox: `0 0 ${W} ${height}`, class: 'chart', role: 'img', 'aria-label': ariaLabel });
  for (const tick of y.ticks) {
    const yy = y.map(tick);
    root.append(
      svg('line', { x1: PAD.left, x2: W - PAD.right, y1: yy, y2: yy, class: 'chart__grid' }),
      svg('text', { x: PAD.left - 6, y: yy + 4, class: 'chart__label', 'text-anchor': 'end' }, formatY(tick)),
    );
  }
  bars.forEach((bar, i) => {
    const cx = PAD.left + slot * i + slot / 2;
    const top = y.map(bar.value);
    const base = y.map(0);
    root.append(
      svg('rect', { x: (cx - barW / 2).toFixed(1), y: top.toFixed(1), width: barW.toFixed(1), height: Math.max(0, base - top).toFixed(1), rx: 3, class: 'chart__bar' },
        svg('title', {}, `${bar.label}: ${formatY(bar.value)}`)),
      svg('text', { x: cx.toFixed(1), y: height - 6, class: 'chart__label', 'text-anchor': 'middle' }, bar.label),
    );
  });
  return h('figure', { class: 'chart-figure' }, root);
}
