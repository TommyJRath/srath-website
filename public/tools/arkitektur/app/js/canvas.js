// The drawing: shows the model as SVG, with moving requests on a canvas on top, and turns mouse, touch and keys into
// changes. It never changes the model by itself: it calls the functions it is given in "on".
import { TYPES, CATEGORIES } from './components.js';
import { project, unproject, lying, object, aim, near, front, START, DEPTH, FOOT } from './iso.js';
import { NODE_W as W, NODE_H as H, GRID, nodeOf, isBroker, waits } from './model.js';

// "screen" is the site's dark look. "paper" is for exported pictures, which end up in documents.
const THEMES = {
  paper: { bg: '#ffffff', grid: '#ddd8ce', ink: '#221f1b', soft: '#665f53', card: '#ffffff', line: '#2f6299', msg: '#b4622f', bound: '#a39b8b', boundfill: '#f6f3ec', track: '#e6e0d4', ok: '#3f8f3a', warn: '#e0c000', bad: '#cf3a26', select: '#2f6299' },
  screen: { bg: '#171512', grid: '#38332b', ink: '#ece6d8', soft: '#ada595', card: '#24201b', line: '#7aa7d6', msg: '#dd9468', bound: '#6e6557', boundfill: '#1e1b17', track: '#423d35', ok: '#86c06f', warn: '#f4dc4e', bad: '#ff6a55', select: '#ffffff' },
};
export const CATEGORY_COLOURS = { source: '#6f675b', compute: '#3d6da3', routing: '#33807a', data: '#8d5286', messaging: '#b4622f', external: '#80743a' };
const CSS = `
.bg{fill:var(--c-bg)}.dot{fill:var(--c-grid)}.mesh{fill:none;stroke:var(--c-grid);stroke-width:1;opacity:.75}
text{font-family:Overpass,"Segoe UI",sans-serif;fill:var(--c-ink)}
.bound .box{fill:var(--c-boundfill);stroke:var(--c-bound);stroke-width:1.5;stroke-dasharray:7 5}.bound text{font-size:14px;font-weight:600;fill:var(--c-soft)}
.edge .rail{fill:none;stroke:var(--c-line);stroke-width:4;stroke-linejoin:round}.edge.msg .rail{stroke:var(--c-msg);stroke-dasharray:9 6}.edge .tip{fill:var(--c-line)}.edge.msg .tip{fill:var(--c-msg)}
.edge.cut .rail{stroke:var(--c-bad);stroke-dasharray:3 7}.edge.cut .tip{fill:var(--c-bad)}
.edge .hit{fill:none;stroke:transparent;stroke-width:22}.edge .halo{fill:none;stroke:none;stroke-width:13;opacity:.28}
.edge text{font-size:13.5px;font-weight:600;paint-order:stroke;stroke:var(--c-bg);stroke-width:5px;stroke-linejoin:round;text-anchor:middle}
.node .card,.node .copy{fill:var(--c-card);stroke:var(--c-ink);stroke-width:2}.node .name{font-size:16px;font-weight:700}.node .sub{font-size:14.5px;fill:var(--c-soft)}
.node .icon{fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.node .track{fill:var(--c-track)}.node .use{fill:var(--c-ok)}.node .lamp{fill:var(--c-track);stroke:var(--c-ink);stroke-width:1.5}
.node.good .lamp{fill:var(--c-ok)}.node.busy .lamp,.node.busy .use{fill:var(--c-warn)}.node.full .lamp,.node.full .use{fill:var(--c-bad)}
.node.off .card{fill:var(--c-track);stroke-dasharray:5 4}.node.off .lamp{fill:var(--c-bg);stroke:var(--c-bad);stroke-width:3}.node.off .block{opacity:.45}.node.off .use{display:none}
.node .plate{fill:var(--c-card);stroke:var(--c-ink);stroke-width:1.5}.node .post{stroke:var(--c-ink);stroke-width:2}.node.off .plate{stroke-dasharray:5 4}.iso .node .name{font-size:15px}.iso .node .sub{font-size:13.5px}.iso .node .card{stroke:var(--c-bound)}.iso .node.good .card{stroke:var(--c-ok)}.iso .node.busy .card{stroke:var(--c-warn);stroke-width:3.5}.iso .node.full .card{stroke:var(--c-bad);stroke-width:4}.iso .node.off .card{stroke:var(--c-bad)}.iso .edge .rail{stroke-width:5}
.node .tag rect{fill:var(--c-ink)}.node .tag text{font-size:12.5px;font-weight:600;fill:var(--c-bg)}
`;
const UI = `
#stage.iso .bg,#stage.iso #gridfill{cursor:grab}.node,.bound .grab,.edge .hit{cursor:pointer}.node:focus,.edge:focus,.bound:focus{outline:none}
.node:focus-visible .card,.node.sel .card,.iso .node:focus-visible .card,.iso .node.sel .card{stroke:var(--c-select);stroke-width:5}.edge.sel .halo,.edge:focus-visible .halo,.edge.look .halo{stroke:var(--c-select)}.bound.sel .box,.bound:focus-visible .box{stroke:var(--c-select);stroke-width:3}
.node.look .card,.iso .node.look .card{stroke:var(--c-warn);stroke-width:5}.node.target .card,.iso .node.target .card{stroke:var(--c-ok);stroke-width:5}
.port{opacity:0;cursor:crosshair}.node:hover .port,.node.sel .port,.node:focus-visible .port{opacity:1}.port circle.p{fill:var(--c-select);stroke:var(--c-bg);stroke-width:2}.port path{stroke:var(--c-bg);stroke-width:2}.port .phit{fill:transparent}
.sizer{fill:var(--c-select);cursor:nwse-resize;opacity:0}.bound:hover .sizer,.bound.sel .sizer{opacity:1}
.guide{stroke:var(--c-bad);stroke-width:1;stroke-dasharray:4 3}.marquee{fill:var(--c-select);fill-opacity:.1;stroke:var(--c-select)}.draft{fill:none;stroke:var(--c-select);stroke-width:4;stroke-dasharray:6 6}
#stage.viewing{touch-action:pan-y}.viewing.iso .node .name{font-size:21px}.viewing.iso .node .sub{font-size:17px}.viewing .bound text{font-size:19px}.viewing .port,.viewing .sizer{display:none}.viewing .grab,.viewing .bound{pointer-events:none}.viewing .node .block,.viewing .node .post,.viewing .edge{transition:opacity .25s}
.touring .node:not(.look) .block{opacity:.28}.touring .node:not(.look) text,.touring .node:not(.look) .post,.touring .node:not(.look) .plate{opacity:.45}.touring .edge:not(.look){opacity:.3}
.viewing.iso .node.look .card,.viewing.iso .node.sel .card{stroke:#e8a33d;stroke-width:4}.viewing .edge.look .halo,.viewing .edge.sel .halo{stroke:#ece6d8;opacity:.16}.viewing #cars [id^=r-]{stroke-width:20}.viewing #cars [id^=f-]{stroke-width:15}
@media (hover:none){.port{opacity:.75}}`;
const vars = (t) => Object.entries(THEMES[t]).map(([k, v]) => `--c-${k}:${v}`).join(';');
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 100 ? Math.round(n).toLocaleString('en') : n >= 10 ? n.toFixed(0) : n > 0 ? n.toFixed(1).replace(/\.0$/, '') : '0');

function wrap(name) {
  const max = [13, 15], lines = ['', ''];
  let l = 0;
  for (const w of name.split(/\s+/)) {
    if (!lines[l]) lines[l] = w;
    else if ((lines[l] + ' ' + w).length <= max[l]) lines[l] += ' ' + w;
    else if (l === 0) lines[++l] = w;
    else { lines[1] += ' ' + w; }
  }
  return lines.map((t, i) => (t.length > max[i] ? t.slice(0, max[i] - 1).trimEnd() + '…' : t)).filter(Boolean);
}
/** What a component says under its name when nothing runs. */
function standing(n) {
  const p = n.params;
  if (p.rps !== undefined) return `${short(p.rps)} req/s`;
  if (p.every !== undefined) return `${short(p.burst)} jobs / ${p.every} s`;
  if (p.capacity !== undefined) return `holds ${short(p.capacity)}`;
  if (p.hitRate !== undefined) return `${p.hitRate}% hits`;
  return `${short(p.latency)} ms${p.instances > 1 ? ` · ×${p.instances}` : ''}`;
}

/** The middle of a component on the ground. */
const ground = (n, iso) => [n.x + W / 2, (n.y + H / 2) * (iso ? DEPTH : 1)];
/** Corner points of a connection: straight, 45 degrees, straight, as on a map of railway lines. */
export function route(d, e, iso = false) {
  const a = nodeOf(d, e.from), b = nodeOf(d, e.to), s = 18, hw = iso ? FOOT : W / 2, hh = iso ? FOOT : H / 2;
  const [acx, acy] = ground(a, iso), [bcx, bcy] = ground(b, iso), pile = iso ? 0 : Math.min(2, (a.params.instances || 1) - 1) * 5;
  const ax = acx + hw + pile, ay = acy, bx = bcx - hw - 7, by = bcy;
  const bend = (x1, y1, x2, y2, near) => {
    const dx = x2 - x1, dy = y2 - y1, v = Math.abs(dy), g = Math.sign(dy);
    if (v < 1) return [[x1, y1], [x2, y2]];
    if (v <= dx - 2 * s) { const x = near === 'start' ? x1 + s : near === 'end' ? x2 - s - v : (x1 + x2 - v) / 2; return [[x1, y1], [x, y1], [x + v, y2], [x2, y2]]; }
    const k = Math.min(16, Math.max(0, (dx - 2 * s) / 2)), x = near === 'start' ? x1 + 8 + k : near === 'end' ? x2 - s - k : (x1 + x2) / 2;
    return [[x1, y1], [x - k, y1], [x, y1 + g * k], [x, y2 - g * k], [x + k, y2], [x2, y2]];
  };
  if (bx - ax >= 2 * s) {
    const outs = d.edges.filter((x) => x.from === e.from).length, ins = d.edges.filter((x) => x.to === e.to).length;
    return bend(ax, ay, bx, by, outs > 1 ? 'start' : ins > 1 ? 'end' : 'middle');
  }
  const down = bcy > acy, y1 = down ? acy + hh + pile : acy - hh, y2 = down ? bcy - hh - 7 : bcy + hh + 7;
  if (Math.abs(bcy - acy) >= 2 * hh + 2 * s) { const f = down ? 1 : -1; return bend(y1 * f, acx, y2 * f, bcx, 'middle').map(([p, q]) => [q, p * f]); }
  const low = Math.max(acy, bcy) + hh + 36;
  return [[acx, acy + hh], [acx, low], [bcx, low], [bcx, bcy + hh + 7]];
}
function pathOf(p, r = 12) {
  let o = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [x, y] = p[i], [ax, ay] = p[i - 1], [bx, by] = p[i + 1], la = Math.hypot(x - ax, y - ay), lb = Math.hypot(bx - x, by - y), q = Math.min(r, la / 2, lb / 2);
    if (!la || !lb) continue;
    o += `L${x - (x - ax) / la * q} ${y - (y - ay) / la * q}Q${x} ${y} ${x + (bx - x) / lb * q} ${y + (by - y) / lb * q}`;
  }
  return o + `L${p.at(-1)[0]} ${p.at(-1)[1]}`;
}
function tipOf(p, k) {
  const [x, y] = p.at(-1), [px, py] = p.at(-2), l = Math.hypot(x - px, y - py) || 1, u = (x - px) / l, v = (y - py) / l, X = x + u * 6, Y = y + v * 6;
  return [[X, Y], [X - u * k - v * k * 0.58, Y - v * k + u * k * 0.58], [X - u * k + v * k * 0.58, Y - v * k - u * k * 0.58]];
}
/** Beside the arrow of a level line, or half-way along any other. */
function labelSpot(p) {
  const [x, y] = p.at(-1), [px, py] = p.at(-2);
  return y === py ? { x: x - 13, y: y - 10, end: true } : { x: (x + px) / 2, y: (y + py) / 2 + 4, end: false };
}
const edgeText = (e) => [e.params.share < 100 ? `${e.params.share}%` : '', e.params.calls > 1 ? `${e.params.calls}×` : ''].filter(Boolean).join(' · ');

const nodeSVG = (n) => {
  const lines = wrap(n.name), copies = Math.min(2, (n.params.instances || 1) - 1), c = CATEGORY_COLOURS[TYPES[n.type].category], two = lines.length > 1;
  return `${Array.from({ length: copies }, (_, i) => `<rect class="copy" x="${(copies - i) * 5}" y="${(copies - i) * 5}" width="${W}" height="${H}" rx="7"/>`).join('')}
<rect class="card" width="${W}" height="${H}" rx="7"/><path class="block" fill="${c}" d="M1 7a6 6 0 0 1 6-6h37v${H - 2}H7a6 6 0 0 1-6-6z"/>
<path class="icon" transform="translate(10.5 ${H / 2 - 12})" d="${TYPES[n.type].icon}"/>
<text class="name" x="54" y="${two ? 22 : 32}">${lines.map((t, i) => `<tspan x="54" dy="${i ? 17 : 0}">${esc(t)}</tspan>`).join('')}</text><text class="sub" x="54" y="${two ? 58 : 53}">${esc(standing(n))}</text>
${TYPES[n.type].behaviour === 'source' || TYPES[n.type].behaviour === 'cron' ? '' : `<rect class="track" x="54" y="${H - 11}" width="${W - 68}" height="4" rx="2"/><rect class="use" x="54" y="${H - 11}" width="0" height="4" rx="2"/>`}
<circle class="lamp" cx="${W - 15}" cy="15" r="6"/><g class="tag" transform="translate(54 ${H + 5})" visibility="hidden"><rect width="60" height="19" rx="4"/><text x="7" y="14"></text></g>`;
};

/** How far a tile reaches down on the screen. */
const drop = () => Math.max(...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => project(i * FOOT, j * FOOT)[1]));
/** In 3D: a tile, the object on it, and a sign on a post with the name and the figures. */
const nodeISO = (n, viewing) => {
  const [art, high] = object(n, CATEGORY_COLOURS[TYPES[n.type].category]), name = n.name.length > 22 ? n.name.slice(0, 21).trimEnd() + '…' : n.name, say = viewing ? n.sub || '' : standing(n);
  const w = viewing ? Math.ceil(Math.max(name.length * 11.4, say.length * 9) + 24) : Math.max(92, Math.ceil(Math.max(name.length * 8.3 + 40, say.length * 7 + 22))), tall = viewing ? 54 : 44, y = -high - tall - 14, src = viewing || ['source', 'cron'].includes(TYPES[n.type].behaviour), q = (i, j) => project(i * FOOT, j * FOOT).join(' ');
  return `<path class="card" stroke-linejoin="round" d="M${q(-1, -1)}L${q(1, -1)}L${q(1, 1)}L${q(-1, 1)}Z"/><path class="post" d="M0 ${y + tall}V${-high + 14}"/><g class="block">${art}</g>
<rect class="plate" x="${-w / 2}" y="${y}" width="${w}" height="${tall}" rx="5"/><text class="name" x="${-w / 2 + 10}" y="${y + (viewing ? 24 : 18)}">${esc(name)}</text><text class="sub" x="${-w / 2 + 10}" y="${y + (viewing ? 44 : 33.5)}">${esc(say)}</text>
${src ? '' : `<rect class="track" x="${-w / 2 + 10}" y="${y + 37.5}" width="${w - 20}" height="3.5" rx="1.75"/><rect class="use" x="${-w / 2 + 10}" y="${y + 37.5}" width="0" height="3.5" rx="1.75"/>`}
${viewing ? '' : `<circle class="lamp" cx="${w / 2 - 13}" cy="${y + 13}" r="5.5"/>`}<g class="tag" transform="translate(-30 ${drop() + 4})" visibility="hidden"><rect width="60" height="19" rx="4"/><text x="7" y="14"></text></g>`;
};

/** viewing: a drawing to look at, for other pages (see view.js). It can be turned and clicked, but not changed. */
export function createCanvas(host, on, start3D = true, viewing = false) {
  const NS = 'http://www.w3.org/2000/svg';
  host.innerHTML = `<style>#stage{${vars('screen')}}${CSS}${UI}</style>
<svg id="stage" role="group" aria-label="Architecture drawing"><defs><pattern id="grid" width="${GRID}" height="${GRID}" patternUnits="userSpaceOnUse"><circle class="dot" cx="1" cy="1" r="1"/></pattern><pattern id="mesh" width="80" height="80" patternUnits="userSpaceOnUse"><path class="mesh" d="M0 0H80M0 0V80"/></pattern></defs>
<rect class="bg" width="100%" height="100%"/><rect id="gridfill" width="100%" height="100%" fill="url(#grid)"/><g id="world"><g id="bounds"></g><g id="edges"></g><g id="cars" fill="none" stroke-linecap="round" pointer-events="none" aria-hidden="true">${['go', 'reply', 'retry', 'bad'].map((k) => `<path id="r-${k}" stroke="var(--c-${k === 'go' || k === 'reply' ? 'bg' : 'ink'})" stroke-width="${k === 'go' ? 11 : 13}"/><path id="f-${k}" stroke="${k === 'reply' ? '#e8a33d' : `var(--c-${{ go: 'ink', retry: 'warn', bad: 'bad' }[k]})`}" stroke-width="${k === 'go' ? 8 : 10}"/>`).join('')}</g><g id="nodes"></g><g id="over"></g></g></svg>`;
  const svg = host.querySelector('#stage'), world = host.querySelector('#world'), G = (id) => host.querySelector('#' + id);
  let d = null, view = { x: 0, y: 0, k: 1 }, sel = new Set(), refs = new Map(), paths = new Map(), live = null, flows = new Map(), moving = [], looked = [], iso = start3D, cam = { ...START };
  const calm = matchMedia('(prefers-reduced-motion:reduce)');
  // From the model to the picture and back. The flat view shows the model as it is.
  const at = (x, y) => (iso ? project(x, y * DEPTH) : [x, y]);
  const line = (l) => 'M' + l.map(([x, y]) => at(x, y).join(' ')).join('L');
  const spotOf = (n) => (iso ? at(n.x + W / 2, n.y + H / 2) : [n.x, n.y]);
  const portOf = (n) => (iso ? at(n.x + W / 2, n.y + H / 2).map((v, i) => v + project(FOOT, 0)[i]) : [n.x + W, n.y + H / 2]);

  const setView = () => { world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`); G('grid').setAttribute('patternTransform', `translate(${view.x} ${view.y}) scale(${view.k})`); G('mesh').setAttribute('patternTransform', `translate(${view.x} ${view.y}) scale(${view.k}) ${lying(0, 0)}`); G('gridfill').style.opacity = view.k < 0.45 ? 0 : 1; on.view?.(view); };
  const toView = (cx, cy) => { const r = svg.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k }; };
  const toWorld = (cx, cy) => { const v = toView(cx, cy); if (!iso) return v; const [x, y] = unproject(v.x, v.y); return { x, y: y / DEPTH }; };
  const zoomAt = (f, cx, cy) => { const r = svg.getBoundingClientRect(), px = cx - r.left, py = cy - r.top, k = Math.max(0.2, Math.min(2.5, view.k * f)); view = { x: px - (px - view.x) * k / view.k, y: py - (py - view.y) * k / view.k, k }; setView(); };
  function box() {
    if (!d || (!d.nodes.length && !d.groups.length)) return null;
    const b = [...d.nodes.map((n) => { const [x, y] = spotOf(n); return iso ? [x - 84, y - (viewing ? 142 : 130), x + 84, y + drop() + 22] : [x, y, x + W + 10, y + H + 26]; }), ...d.groups.flatMap((g) => [[g.x, g.y], [g.x + g.w, g.y], [g.x, g.y + g.h], [g.x + g.w, g.y + g.h]].map(([x, y]) => { const p = at(x, y); return [...p, ...p]; }))];
    return { x: Math.min(...b.map((v) => v[0])), y: Math.min(...b.map((v) => v[1])), X: Math.max(...b.map((v) => v[2])), Y: Math.max(...b.map((v) => v[3])) };
  }
  function fit() {
    const r = svg.getBoundingClientRect(), b = box(); if (!r.width) return;
    if (!b) { view = { x: 0, y: 0, k: 1 }; return setView(); }
    const top = viewing ? 14 : 70, foot = viewing ? 14 : 52, k = Math.max(0.2, Math.min(1.15, (r.width - 48) / (b.X - b.x), (r.height - top - foot) / (b.Y - b.y)));
    view = { k, x: (r.width - (b.X - b.x) * k) / 2 - b.x * k, y: top + (r.height - top - foot - (b.Y - b.y) * k) / 2 - b.y * k }; setView();
  }

  // ---- Turning. The point in the middle of the window stays where it is.
  let due = 0;
  function look(turn, tilt) {
    const r = svg.getBoundingClientRect(), mid = [r.width / 2, r.height / 2], g = unproject((mid[0] - view.x) / view.k, (mid[1] - view.y) / view.k);
    cam = { turn: ((turn % 360) + 360) % 360, tilt: Math.max(15, Math.min(85, tilt)) }; aim(cam);
    const [x, y] = project(...g); view.x = mid[0] - x * view.k; view.y = mid[1] - y * view.k; setView();
    if (!due) due = requestAnimationFrame(() => { due = 0; if (d) render(d); });
  }
  let gliding = 0;
  function glide(turn, tilt) {   // to an angle, the short way round
    cancelAnimationFrame(gliding); const a = { ...cam }, by = ((turn - a.turn + 540) % 360) - 180, t0 = performance.now(), ms = calm.matches ? 1 : 260;
    const step = (t) => { const k = Math.min(1, Math.max(0, (t - t0) / ms)), q = k * (2 - k); look(a.turn + by * q, a.tilt + (tilt - a.tilt) * q); if (k < 1) gliding = requestAnimationFrame(step); };
    gliding = requestAnimationFrame(step);
  }

  function drawEdge(e) {
    const g = refs.get(e.id), q = route(d, e, iso), lay = (l) => (iso ? l.map(([x, y]) => project(x, y)) : l), p = lay(q), path = pathOf(p), spot = iso ? { x: (p.at(-1)[0] + p.at(-2)[0]) / 2, y: (p.at(-1)[1] + p.at(-2)[1]) / 2 - 11, end: false } : labelSpot(p);
    g.querySelectorAll('.rail,.hit,.halo').forEach((x) => x.setAttribute('d', path)); g.querySelector('.tip').setAttribute('d', 'M' + lay(tipOf(q, iso ? 19 : 13)).map((x) => x.join(' ')).join('L') + 'Z');
    const t = g.querySelector('text'); t.setAttribute('x', spot.x); t.setAttribute('y', spot.y); t.style.textAnchor = spot.end ? 'end' : 'middle';
    paths.delete(e.id);
  }
  function drawBound(o) {
    const g = refs.get(o.id), X = o.x + o.w, Y = o.y + o.h, band = Math.min(o.h, iso ? 40 : 34), t = g.querySelector('text');
    g.querySelector('.box').setAttribute('d', line([[o.x, o.y], [X, o.y], [X, Y], [o.x, Y]]) + 'Z'); g.querySelector('.grab').setAttribute('d', line([[o.x, o.y], [X, o.y], [X, o.y + band], [o.x, o.y + band]]) + 'Z');
    const side = front(), { n: [i, j], d: [u, v] } = side;   // the name lies along the edge nearest the eye
    t.setAttribute('transform', iso ? lying((i > 0 || u < 0 ? X : o.x) + u * 6 + i * 20, (j > 0 || v < 0 ? Y : o.y) * DEPTH + v * 6 + j * 20, 0, 1.2, side) : `translate(${o.x + 14} ${o.y + 23})`);
    const [x, y] = at(X, Y); g.querySelector('.sizer').setAttribute('d', iso ? `M${x} ${y}l-16 -9l16 -9l16 9z` : `M${x} ${y}h-14v-14h14z`);
  }
  function render(design) {
    d = design; const focus = svg.getRootNode().activeElement?.closest?.('#stage [data-id]')?.dataset.id;
    refs = new Map(); paths = new Map(); svg.classList.toggle('iso', iso); svg.classList.toggle('viewing', viewing); G('gridfill').setAttribute('fill', iso ? 'url(#mesh)' : 'url(#grid)');
    const order = iso ? [...d.nodes].sort((a, b) => near(a.x, a.y * DEPTH) - near(b.x, b.y * DEPTH)) : d.nodes, [px, py] = iso ? project(FOOT, 0) : [W, H / 2];
    G('bounds').innerHTML = d.groups.map((g) => `<g class="bound" data-id="${esc(g.id)}" data-kind="group" tabindex="0" role="button" aria-label="Boundary ${esc(g.name)}"><path class="box" stroke-linejoin="round"/><path class="grab" style="stroke:none;fill:transparent"/><text>${esc(g.name)}</text><path class="sizer" style="stroke:none"/></g>`).join('');
    G('edges').innerHTML = d.edges.map((e) => `<g class="edge${waits(d, e) ? '' : ' msg'}" data-id="${esc(e.id)}" data-kind="edge" tabindex="0" role="button" aria-label="Connection from ${esc(nodeOf(d, e.from).name)} to ${esc(nodeOf(d, e.to).name)}"><path class="halo"/><path class="rail"/><path class="tip"/><path class="hit"/><text>${esc(edgeText(e))}</text></g>`).join('');
    G('nodes').innerHTML = order.map((n) => `<g class="node" data-id="${esc(n.id)}" data-kind="node" tabindex="0" role="button" aria-label="${esc(TYPES[n.type].label)}: ${esc(n.name)}" transform="translate(${spotOf(n).join(' ')})">${iso ? nodeISO(n, viewing) : nodeSVG(n)}<g class="port" transform="translate(${px} ${py})"><circle class="phit" r="20"/><circle class="p" r="9"/><path d="M-4 0h8M0-4v8"/></g></g>`).join('');
    host.querySelectorAll('#world [data-id]').forEach((g) => refs.set(g.dataset.id, g)); mark(looked);
    d.edges.forEach(drawEdge); d.groups.forEach(drawBound); sel = new Set([...sel].filter((id) => refs.has(id))); paintSelection(); if (live) showLive(live.snap, live.rate, true);
    if (focus && refs.has(focus)) refs.get(focus).focus({ preventScroll: true });
  }
  // What stands out is kept, so it is still there after the drawing has been turned.
  function mark(ids) { looked = ids; refs.forEach((g, id) => g.classList.toggle('look', ids.includes(id))); }
  function paintSelection() { for (const [id, g] of refs) g.classList.toggle('sel', sel.has(id)); on.place?.(); }
  function select(ids, quiet) { sel = new Set(ids); paintSelection(); if (!quiet) on.select([...sel]); }

  // ---- Live figures
  function showLive(snap, perSecond, still) {
    live = snap ? { snap, rate: perSecond } : null;
    for (const n of d.nodes) {
      const g = refs.get(n.id); if (!g) continue;
      const s = snap?.nodes[n.id], sub = g.querySelector('.sub'), use = g.querySelector('.use'), tag = g.querySelector('.tag');
      g.classList.remove('good', 'busy', 'full', 'off');
      if (!s) { sub.textContent = standing(n); use?.setAttribute('width', 0); tag.setAttribute('visibility', 'hidden'); continue; }
      const m = smooth(n.id, s, snap.dt), broker = isBroker(n), fill = broker ? Math.min(1, s.wait / n.params.capacity) : m.use, bad = m.in > 0 ? m.bad / m.in : 0;
      g.classList.add(s.off ? 'off' : fill > 0.95 || bad > 0.2 ? 'full' : fill > 0.7 || bad > 0.02 || s.ill ? 'busy' : 'good');
      use?.setAttribute('width', g.querySelector('.track').getAttribute('width') * fill);
      sub.textContent = s.off ? 'Off' : broker ? `${short(m.in)}/s in` : `${short(m.in)}/s${use ? ` · ${Math.round(m.use * 100)}%` : ''}`;
      const said = s.wait > 0 ? `${short(s.wait)} waiting` : s.dead ? `${short(s.dead)} dead letters` : '';
      tag.setAttribute('visibility', said ? 'visible' : 'hidden');
      if (said) { const t = tag.querySelector('text'); if (t.textContent !== said) { t.textContent = said; tag.querySelector('rect').setAttribute('width', 14 + said.length * 6.9); } }
    }
    for (const e of d.edges) {
      const s = snap?.edges[e.id], g = refs.get(e.id); if (!g) continue; g.classList.toggle('cut', !!s?.cut);
      if (still) continue;
      if (!s) { flows.delete(e.id); continue; }
      const f = flows.get(e.id) || { go: 0, retry: 0, bad: 0, sent: 0, again: 0, fail: 0 }, k = snap.dt > 0 ? 1000 / snap.dt * perSecond : 0, mix = 0.25;
      f.sent += (s.sent * k - f.sent) * mix; f.again += (s.retry * k - f.again) * mix; f.fail += (s.bad * k - f.fail) * mix; flows.set(e.id, f);
    }
    if (!snap) { smoothed.clear(); flows.clear(); moving = []; }
  }
  const smoothed = new Map();
  function smooth(id, s, dt) {
    const m = smoothed.get(id) || { use: s.use, in: 0, bad: 0, first: true }, k = dt > 0 ? Math.min(1, dt / 600) : 0, r = dt > 0 ? 1000 / dt : 0, q = m.first ? 1 : k;
    if (dt > 0) { m.use += (s.use - m.use) * q; m.in += (s.in * r - m.in) * q; m.bad += (s.bad * r - m.bad) * q; m.first = false; }
    smoothed.set(id, m); return m;
  }

  // ---- Moving requests. Dots are a sample: busy lines get more of them, but not one for every request.
  let last = 0, moves = false, drawn = false;
  const seen = (r) => (r <= 0.05 ? 0 : r < 3 ? r : 3 + 1.6 * Math.log2(r / 3));
  function measure(id) { let p = paths.get(id); if (!p) { const el = refs.get(id)?.querySelector('.rail'); if (!el) return null; const l = el.getTotalLength(), n = Math.max(2, Math.ceil(l / 8)), a = []; for (let i = 0; i <= n; i++) { const q = el.getPointAtLength(l * i / n); a.push(q.x, q.y); } p = { l, n, a }; paths.set(id, p); } return p; }
  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min(60, t - last); last = t;
    if (!d || calm.matches || (!moving.length && !flows.size && !drawn)) return;
    if (moves) for (const [id, f] of flows) {
      if (moving.length > 900) break;
      f.go += seen(f.sent - f.again) * dt / 1000; f.retry += seen(f.again) * dt / 1000; f.bad += seen(f.fail) * dt / 1000;
      for (const kind of ['go', 'retry', 'bad']) while (f[kind] >= 1) { f[kind]--; moving.push({ id: f.line || id, kind: f.back ? 'reply' : kind, back: f.back, at: f.line ? 0 : -Math.random() * 20 }); }
    }
    const path = { go: '', reply: '', retry: '', bad: '' };
    moving = moving.filter((m) => {
      const p = measure(m.id); if (!p) return false;
      if (moves) m.at += dt * 0.26;
      if (m.at > p.l) return false; if (m.at < 0) return true;
      const f = (m.kind === 'bad' || m.back ? p.l - m.at : m.at) / p.l * p.n, i = Math.min(p.n - 1, Math.floor(f)), q = f - i, x = p.a[2 * i] + (p.a[2 * i + 2] - p.a[2 * i]) * q, y = p.a[2 * i + 1] + (p.a[2 * i + 3] - p.a[2 * i + 1]) * q;
      path[m.kind] += `M${x.toFixed(1)} ${y.toFixed(1)}h0`; return true;
    });
    drawn = moving.length > 0; for (const k of Object.keys(path)) { G('r-' + k).setAttribute('d', path[k]); G('f-' + k).setAttribute('d', path[k]); }
  }
  requestAnimationFrame(frame);

  // ---- Mouse and touch
  const pointers = new Map(); let act = null;
  const over = (html) => { G('over').innerHTML = html; };
  const kindAt = (cx, cy) => document.elementsFromPoint(cx, cy).map((x) => x.closest?.('#nodes [data-id]')).find(Boolean)?.dataset.id;
  svg.addEventListener('pointerdown', (ev) => {
    if (ev.button > 2) return; cancelAnimationFrame(gliding);
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size === 2) { if (act?.moved) on.cancel(); over(''); act = { is: 'pinch' }; return; }
    svg.setPointerCapture(ev.pointerId);
    const g = ev.target.closest('[data-id]'), at = toWorld(ev.clientX, ev.clientY), id = g?.dataset.id, kind = ev.button ? '' : g?.dataset.kind, base = { x: ev.clientX, y: ev.clientY, at, from: toView(ev.clientX, ev.clientY), moved: false };
    if (viewing && !ev.button) { act = { ...base, is: 'turn', id, cam: { ...cam }, touch: ev.pointerType === 'touch' }; return; }
    g?.focus({ preventScroll: true });
    if (kind === 'node' && ev.target.closest('.port')) act = { ...base, is: 'connect', id };
    else if (kind === 'group' && ev.target.closest('.sizer')) { select([id]); const o = d.groups.find((x) => x.id === id); act = { ...base, is: 'size', id, w: o.w, h: o.h }; }
    else if (kind === 'node' || (kind === 'group' && ev.target.closest('.grab'))) {
      if (ev.shiftKey) { const s = new Set(sel); s.has(id) ? s.delete(id) : s.add(id); select(s); act = null; return; }
      if (!sel.has(id)) select([id]); else act = null;
      const ids = new Set([...sel].filter((x) => nodeOf(d, x))); for (const o of d.groups) if (sel.has(o.id)) d.nodes.forEach((n) => { if (n.group === o.id) ids.add(n.id); });
      act = { ...base, is: 'move', id, nodes: [...ids].map((x) => ({ n: nodeOf(d, x), x: nodeOf(d, x).x, y: nodeOf(d, x).y })), groups: d.groups.filter((o) => sel.has(o.id)).map((o) => ({ o, x: o.x, y: o.y })) };
    } else if (kind === 'edge') { select([id]); act = null; }
    else if (ev.shiftKey && !ev.button) act = { ...base, is: 'marquee' };
    else if (iso && !ev.button) act = { ...base, is: 'turn', cam: { ...cam } };
    else act = { ...base, is: 'pan', vx: view.x, vy: view.y };
  });
  svg.addEventListener('pointermove', (ev) => {
    const was = pointers.get(ev.pointerId); if (!was) return;
    if (act?.is === 'pinch' && pointers.size === 2) {
      const o = [...pointers.entries()].find(([k]) => k !== ev.pointerId)[1], a = Math.hypot(was.x - o.x, was.y - o.y), b = Math.hypot(ev.clientX - o.x, ev.clientY - o.y);
      view.x += (ev.clientX - was.x) / 2; view.y += (ev.clientY - was.y) / 2; if (a > 0) zoomAt(b / a, (ev.clientX + o.x) / 2, (ev.clientY + o.y) / 2);
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); return;
    }
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (!act || act.is === 'pinch') return;
    const dx = ev.clientX - act.x, dy = ev.clientY - act.y; if (!act.moved && Math.hypot(dx, dy) < 4) return;
    if (!act.moved) { act.moved = true; if (act.is === 'move' || act.is === 'size') on.start(); }
    const p = toWorld(ev.clientX, ev.clientY), q = toView(ev.clientX, ev.clientY), wx = p.x - act.at.x, wy = p.y - act.at.y;
    if (act.is === 'turn') { look(act.cam.turn - dx * 0.4, act.cam.tilt + (act.touch ? 0 : dy * 0.3)); return; }
    if (act.is === 'pan') { view.x = act.vx + dx; view.y = act.vy + dy; setView(); }
    if (act.is === 'marquee') over(`<rect class="marquee" x="${Math.min(q.x, act.from.x)}" y="${Math.min(q.y, act.from.y)}" width="${Math.abs(q.x - act.from.x)}" height="${Math.abs(q.y - act.from.y)}"/>`);
    if (act.is === 'connect') {
      const n = nodeOf(d, act.id), to = kindAt(ev.clientX, ev.clientY); act.to = to && to !== act.id ? to : ''; act.p = p;
      for (const [id, g] of refs) g.classList.toggle('target', id === act.to && !on.problem(act.id, id));
      over(`<path class="draft" d="M${portOf(n).join(' ')}L${q.x} ${q.y}"/>`);
    }
    if (act.is === 'size') { const o = d.groups.find((x) => x.id === act.id); o.w = Math.max(120, snap(act.w + wx)); o.h = Math.max(100, snap(act.h + wy)); drawBound(o); }
    if (act.is === 'move') moveBy(wx, wy, ev.altKey);
  });
  const snap = (v) => Math.round(v / GRID) * GRID;
  function moveBy(wx, wy, free) {
    const lead = act.nodes.find((x) => x.n.id === act.id) || act.nodes[0] || act.groups[0]; let lines = '';
    let mx = free ? wx : snap(lead.x + wx) - lead.x, my = free ? wy : snap(lead.y + wy) - lead.y;
    if (!free && act.nodes.length && lead.n) {   // line up with others nearby
      const mine = new Set(act.nodes.map((x) => x.n.id)), near = (k, v) => d.nodes.filter((n) => !mine.has(n.id) && Math.abs(n[k] - v) < 8).sort((a, b) => Math.abs(a[k] - v) - Math.abs(b[k] - v))[0];
      const ax = near('x', lead.x + wx), ay = near('y', lead.y + wy);
      if (ax) { mx = ax.x - lead.x; const x = ax.x + W / 2, y = lead.y + my; lines += `<path class="guide" d="${line([[x, Math.min(ax.y, y) - 20], [x, Math.max(ax.y, y) + H + 20]])}"/>`; }
      if (ay) { my = ay.y - lead.y; const y = ay.y + H / 2, x = lead.x + mx; lines += `<path class="guide" d="${line([[Math.min(ay.x, x) - 20, y], [Math.max(ay.x, x) + W + 20, y]])}"/>`; }
    }
    over(lines);
    for (const { n, x, y } of act.nodes) { n.x = x + mx; n.y = y + my; refs.get(n.id).setAttribute('transform', `translate(${spotOf(n).join(' ')})`); }
    for (const { o, x, y } of act.groups) { o.x = x + mx; o.y = y + my; drawBound(o); }
    const ids = new Set(act.nodes.map((x) => x.n.id)); for (const e of d.edges) if (ids.has(e.from) || ids.has(e.to)) drawEdge(e);
    on.place?.();
  }
  const end = (ev, cancelled) => {
    pointers.delete(ev.pointerId); const a = act; if (pointers.size) return; act = null; over(''); refs.forEach((g) => g.classList.remove('target'));
    if (!a) return;
    if (cancelled) { if (a.moved && (a.is === 'move' || a.is === 'size')) on.cancel(); return; }
    if ((a.is === 'pan' || a.is === 'turn') && !a.moved) select(a.id ? [a.id] : []);
    if (a.is === 'move' && a.moved) on.moved(a.nodes.map((x) => x.n.id), a.groups.length > 0);
    if (a.is === 'size' && a.moved) on.sized(a.id);
    if (a.is === 'connect') { if (!a.moved) select([a.id]); else if (a.to) on.connect(a.id, a.to); else on.dropped(a.id, a.p, ev.clientX, ev.clientY); }
    if (a.is === 'marquee' && a.moved) { const p = toView(ev.clientX, ev.clientY), [x, X] = [a.from.x, p.x].sort((m, n) => m - n), [y, Y] = [a.from.y, p.y].sort((m, n) => m - n); select(d.nodes.filter((n) => { const [l, t] = spotOf(n), [w, h] = iso ? [0, 0] : [W, H]; return l + w >= x && l <= X && t + h >= y && t <= Y; }).map((n) => n.id)); }
  };
  svg.addEventListener('pointerup', (ev) => end(ev, false)); svg.addEventListener('pointercancel', (ev) => end(ev, true));
  svg.addEventListener('contextmenu', (ev) => ev.preventDefault());
  svg.addEventListener('dblclick', (ev) => { if (iso && !ev.target.closest('[data-id]')) glide(START.turn, START.tilt); });
  svg.addEventListener('wheel', (ev) => { if (viewing && !ev.ctrlKey && !ev.metaKey) return; ev.preventDefault(); if (ev.ctrlKey || ev.metaKey || !(ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY))) zoomAt(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : ev.deltaMode ? 0.05 : 0.0015)), ev.clientX, ev.clientY); else { view.x -= ev.deltaX || ev.deltaY; setView(); } }, { passive: false });
  svg.addEventListener('keydown', (ev) => { const g = ev.target.closest('[data-id]'); if (g && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); select(ev.shiftKey ? [...sel, g.dataset.id] : [g.dataset.id]); } });

  /** The drawing as a stand-alone SVG file in light colours. font: a data URI to embed, for pictures. */
  function toSVG(font = '') {
    const b = box() || { x: 0, y: 0, X: 400, Y: 200 }, x = b.x - 30, y = b.y - 30, w = b.X - b.x + 60, h = b.Y - b.y + 60;
    const css = CSS.replace(/var\(--c-(\w+)\)/g, (_, k) => THEMES.paper[k]);
    const keep = live; showLive(null, 0, true);
    const copy = world.cloneNode(true); if (keep) showLive(keep.snap, keep.rate, true);
    copy.removeAttribute('transform'); if (iso) copy.setAttribute('class', 'iso'); copy.querySelectorAll('.port,.sizer,.grab,.hit,.halo,#over,#cars,.tag').forEach((e) => e.remove());
    copy.querySelectorAll('[tabindex]').forEach((e) => { for (const k of ['tabindex', 'role', 'aria-label', 'data-id', 'data-kind']) e.removeAttribute(k); e.classList.remove('sel', 'look'); });
    const inside = new XMLSerializer().serializeToString(copy);
    return { w, h, text: `<svg xmlns="${NS}" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"><title>${esc(d.name)}</title><style>${font ? font : ''}${css}</style><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff"/>${inside}</svg>` };
  }
  new ResizeObserver(() => on.place?.()).observe(host);
  return { render, fit, select, turnBy: (deg) => glide(Math.round((cam.turn + deg) / 45) * 45, cam.tilt), get iso() { return iso; }, set iso(v) { iso = v; if (d) { moving = []; render(d); fit(); } },
    /** Where a component is on the screen, for things that hang on to it. */
    anchor(n) { const [x, y] = spotOf(n), k = view.k, g = refs.get(n.id)?.querySelector('.plate'); return iso ? { x: view.x + x * k, top: view.y + (y + (g ? +g.getAttribute('y') : -100)) * k, bottom: view.y + (y + drop() + 26) * k } : { x: view.x + (x + W / 2) * k, top: view.y + y * k, bottom: view.y + (y + H + 28) * k }; },
    showLive, toSVG, toWorld, setMoving: (v) => { moves = v; }, zoom: (f) => { const r = svg.getBoundingClientRect(); zoomAt(f, r.left + r.width / 2, r.top + r.height / 2); },
    get selection() { return [...sel]; }, get view() { return view; },
    /** Shows a step of a tour: these parts stand out, and dots run along these connections. A "<" in front: what comes back, in amber. */
    step(ids, running = []) { svg.classList.toggle('touring', ids.length > 0); mark(ids); flows.clear(); moving = [];
      for (const id of running) flows.set(id, { go: id[0] === '<' ? 0.45 : 1, retry: 0, bad: 0, sent: 1.4, again: 0, fail: 0, line: id.replace('<', ''), back: id[0] === '<' }); moves = true; },
    look: mark,
    centre() { const r = svg.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); } };
}
