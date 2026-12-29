// Small line charts for the results: one axis each, a line for every series, and the figures under the pointer.
import { esc } from './canvas.js';

const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v || 1)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= v) || 1; };
/** series: [{ name, colour, values }], one value per simulated second (null: no line there). bands: [[from, to]] in seconds. */
export function lineChart(el, { title, series, seconds, unit, bands = [] }) {
  const w = Math.max(200, el.clientWidth || 340), h = 130, L = 46, R = 8, T = 8, B = 20, n = Math.max(0, ...series.map((s) => s.values.length));
  const top = nice(Math.max(1e-9, ...series.flatMap((s) => s.values.filter((v) => v !== null)))), x = (i) => L + (w - L - R) * (i + 0.5) / seconds, y = (v) => T + (h - T - B) * (1 - v / top);
  const line = (vals) => { let o = '', pen = false; vals.forEach((v, i) => { if (v === null) { pen = false; return; } o += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; if (!pen && (vals[i + 1] === null || vals[i + 1] === undefined)) o += 'h1'; pen = true; }); return o; };
  const edge = (s) => L + (w - L - R) * Math.min(1, s / seconds);
  el.innerHTML = `<h3>${esc(title)}</h3>${series.length > 1 ? `<div class="keys">${series.map((s) => `<span><i style="--k:${s.colour}"></i>${esc(s.name)}</span>`).join('')}</div>` : ''}
<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}: ${esc(series.map((s) => { const v = s.values.filter((q) => q !== null); return `${s.name}, highest ${v.length ? unit(Math.max(...v)) : 'none'}`; }).join('; '))}">
${bands.map(([a, b]) => `<rect class="band" x="${edge(a)}" y="${T}" width="${Math.max(2, edge(b) - edge(a))}" height="${h - T - B}"/>`).join('')}
${[0, top / 2, top].map((v) => `<path class="grid" d="M${L} ${y(v)}H${w - R}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${esc(unit(v))}</text>`).join('')}
<text x="${L}" y="${h - 4}">0 s</text><text x="${w - R}" y="${h - 4}" text-anchor="end">${seconds} s</text>
${series.map((s) => `<path class="ln" style="stroke:${s.colour}" d="${line(s.values)}"/>`).join('')}<path class="grid hair" style="stroke:var(--ink)" visibility="hidden"/></svg><div class="tip" hidden></div>`;
  const svg = el.querySelector('svg'), tip = el.querySelector('.tip'), hair = el.querySelector('.hair');
  svg.onpointermove = (ev) => {
    const r = svg.getBoundingClientRect(), i = Math.floor(((ev.clientX - r.left) * w / r.width - L) / (w - L - R) * seconds);
    if (i < 0 || i >= n) return svg.onpointerleave();
    hair.setAttribute('d', `M${x(i)} ${T}V${h - B}`); hair.setAttribute('visibility', 'visible');
    tip.innerHTML = `${i}–${i + 1} s<br>${series.map((s) => `${esc(s.name)}: <b>${s.values[i] === null || s.values[i] === undefined ? '–' : esc(unit(s.values[i]))}</b>`).join('<br>')}`; tip.hidden = false;
    const left = x(i) / w * r.width; tip.style.left = left > r.width / 2 ? '' : `${left + 10}px`; tip.style.right = left > r.width / 2 ? `${r.width - left + 10}px` : '';
  };
  svg.onpointerleave = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); };
}
