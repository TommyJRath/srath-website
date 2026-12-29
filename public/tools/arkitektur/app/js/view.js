// A drawing of how a project is built, for any page on the site: turn it, click a part, or follow a tour.
//   mountView(element, drawing)   drawing: see architectures.js
import { TYPES, PARAMS } from './components.js';
import { cleanParams, edgeDefaults, fitGroup } from './model.js';
import { createCanvas, esc } from './canvas.js';
import { otto } from './mascot.js';

const COL = 205, ROW = 118;
/** Turns the short form into a model the canvas can draw. */
export function design(a) {
  const d = { name: a.name, nodes: a.parts.map(([id, type, name, sub, col, row, about, group = '', count = 1]) => ({ id, type, name, sub, about, group, x: col * COL, y: row * ROW, params: { ...cleanParams(TYPES[type].params, PARAMS), instances: count } })),
    edges: a.lines.map(([from, to, about, how = '']) => ({ id: `${from}>${to}`, from, to, about, params: { ...edgeDefaults(), mode: how === 'later' ? 'async' : 'sync' } })), groups: (a.groups || []).map(([id, name]) => ({ id, name, x: 0, y: 0, w: 200, h: 200 })) };
  d.groups.forEach((g) => fitGroup(d, g));
  return d;
}

export function mountView(el, first) {
  el.classList.add('archview');
  el.innerHTML = `<div class="av-top"><div class="av-stage"></div><div class="av-key" hidden><span><i></i>going out</span><span><i class="back"></i>coming back</span></div></div><div class="av-tools"><button type="button" data-v="left" aria-label="Turn left">⟲</button><button type="button" data-v="right" aria-label="Turn right">⟳</button><button type="button" data-v="out" aria-label="Zoom out">−</button><button type="button" data-v="in" aria-label="Zoom in">+</button></div>
<div class="av-talk"><span class="av-otto">${otto('calm', 64)}</span><div class="av-text" aria-live="polite"></div><div class="av-steps"><button type="button" data-v="prev">Back</button><button type="button" data-v="next" class="av-main"></button></div></div><details class="av-list"><summary>Read it as text</summary><div></div></details>`;
  const q = (s) => el.querySelector(s); let a, d, at = -1;
  const canvas = createCanvas(q('.av-stage'), { select: pick, problem: () => '' }, true, true);
  const say = (title, text, count = '') => { q('.av-text').innerHTML = `<strong>${esc(title)}</strong>${count ? ` <span>${count}</span>` : ''}<p>${esc(text)}</p>`; };
  function buttons() { q('[data-v=prev]').hidden = at < 0; q('[data-v=next]').textContent = at < 0 ? 'Show me' : at === a.tour.length - 1 ? 'Finish' : 'Next'; }
  function step(i) {
    at = i; canvas.select([], true); buttons(); q('.av-key').hidden = true;
    if (i < 0) { canvas.step([]); q('.av-otto').innerHTML = otto('calm', 64); return say(a.title, a.intro); }
    const [title, text, parts, moving] = a.tour[i], lines = moving.map((m) => m.replace('<', ''));
    canvas.step([...parts, ...lines], moving); q('.av-key').hidden = !moving.some((m) => m[0] === '<') || matchMedia('(prefers-reduced-motion:reduce)').matches; q('.av-otto').innerHTML = otto(a.tour[i][4] || 'good', 64); say(title, text, `${i + 1} of ${a.tour.length}`);
  }
  function pick(ids) {
    const n = d.nodes.find((x) => x.id === ids[0]), e = d.edges.find((x) => x.id === ids[0]);
    if (!n && !e) { if (at >= 0) step(-1); else { canvas.step([]); say(a.title, a.intro); } return; }
    at = -1; buttons(); canvas.step([]); q('.av-key').hidden = true;
    if (n) say(n.name, n.about); else say(`${d.nodes.find((x) => x.id === e.from).name} → ${d.nodes.find((x) => x.id === e.to).name}`, e.about);
  }
  el.onclick = (ev) => { const v = ev.target.closest('[data-v]')?.dataset.v; if (!v) return; if (v === 'left') canvas.turnBy(45); if (v === 'right') canvas.turnBy(-45); if (v === 'in') canvas.zoom(1.25); if (v === 'out') canvas.zoom(0.8); if (v === 'prev') step(at - 1); if (v === 'next') step(at === a.tour.length - 1 ? -1 : at + 1); };
  function show(drawing) {
    a = drawing; d = design(a); canvas.render(d); canvas.fit(); step(-1);
    q('.av-list div').innerHTML = `<ol>${a.tour.map(([t, x]) => `<li><strong>${esc(t)}.</strong> ${esc(x)}</li>`).join('')}</ol><ul>${d.nodes.map((n) => `<li><strong>${esc(n.name)}:</strong> ${esc(n.about)}</li>`).join('')}</ul>`;
  }
  new ResizeObserver(() => d && canvas.fit()).observe(q('.av-stage'));
  document.fonts?.ready.then(() => canvas.fit());
  show(first);
  return { show };
}
