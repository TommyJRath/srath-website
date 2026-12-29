// The page: holds the state, listens to clicks and keys, and connects the drawing, the panel and the simulation.
import { TYPES, CATEGORIES, PARAMS, EDGE_PARAMS, FAULTS, faultsFor } from './components.js';
import { NODE_W, NODE_H, LIMITS, clone, normalise, emptyDesign, makeNode, makeEdge, nodeOf, isSource, newId, cleanValue, cleanFault, connectProblem, autoLayout, fitGroup, freeSpot } from './model.js';
import { createCanvas, esc } from './canvas.js';
import { EXAMPLES } from './examples.js';
import { review, suggestFaults } from './review.js';
import { toJSON, toMermaid, toDocument, toHealth, fileName } from './export.js';
import { otto } from './mascot.js';
import { STRETCHED } from './traffic.js';
import { fromHash, isShared } from './share.js';
import { shareBox, isShort, fromShort } from './sharebox.js';
import * as P from './panels.js';
import * as AI from './assistant.js';

const $ = (id) => document.getElementById(id);
const KEY = 'srath-arkitektur', SAVED = 'srath-arkitektur-designs', VIEW = 'srath-arkitektur-view';
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };
const idle = () => ({ status: 'idle', seconds: [], snap: null, recent: null, summary: null, bands: [], duration: 60, shape: '', lag: false });

const S = { d: emptyDesign(), undo: [], redo: [], mark: 0, selection: [], tab: 'settings', sim: idle(), off: new Set(), comparison: null, batch: null, talk: [], draft: '', asking: false, ai: undefined, health: null, checking: null };

// ---- Changing the drawing
const shape = (d) => JSON.stringify([d.nodes.map((n) => [n.id, n.type]), d.edges.map((e) => [e.id, e.from, e.to])]);
const matters = (d) => JSON.stringify([d.nodes.map((n) => [n.id, n.type, n.params]), d.edges.map((e) => [e.from, e.to, e.params]), d.scenario]);
/** What a health check depends on: everything but the planned failures and the places. */
S.healthKey = (d) => matters({ ...d, scenario: { ...d.scenario, faults: [] } });
let before = null, joined = '';
function begin() { before = JSON.stringify(S.d); }
function commit({ panel = true, join = '' } = {}) {
  if (before === null || before === JSON.stringify(S.d)) { before = null; return; }
  if (!join || join !== joined) { S.undo.push(before); if (S.undo.length > 100) S.undo.shift(); }
  joined = join; S.redo = []; S.mark++; before = null; changed(panel);
}
function edit(change, how) { begin(); change(S.d); commit(how); }
function changed(panel = true) {
  S.selection = S.selection.filter((id) => nodeOf(S.d, id) || S.d.edges.some((e) => e.id === id) || S.d.groups.some((g) => g.id === id));
  canvas.render(S.d); syncSim(); if (panel) paintPanel(); paintBar(); save();
}
function travel(from, to) { if (!S[from].length) return; S[to].push(JSON.stringify(S.d)); S.d = JSON.parse(S[from].pop()); joined = ''; S.mark++; changed(); }
let saving = 0; function save() { clearTimeout(saving); saving = setTimeout(() => store.set(KEY, S.d), 300); }
function open(design, problems = []) {
  stop(); stopCheck(); S.health = null; begin(); S.d = design; S.selection = []; S.off.clear(); S.comparison = null; commit(); canvas.select([]); canvas.fit(); paintPanel();
  if (problems.length) say(problems.slice(0, 2).join(' ') + (problems.length > 2 ? ` And ${problems.length - 2} more.` : ''));
}
let quiet = 0; function say(text) { $('toast').textContent = text; clearTimeout(quiet); quiet = setTimeout(() => { $('toast').textContent = ''; }, 3500 + text.length * 45); }

function addNode(type, at, from) {
  if (S.d.nodes.length >= LIMITS.nodes) return say(`An architecture can have up to ${LIMITS.nodes} components.`);
  let made;
  edit((d) => { const p = at ? { x: Math.round((at.x - NODE_W / 2) / 20) * 20, y: Math.round((at.y - NODE_H / 2) / 20) * 20 } : null, c = canvas.centre(), spot = p || freeSpot(d, c.x - NODE_W / 2, c.y - NODE_H / 2);
    made = makeNode(d, type, spot.x, spot.y); d.nodes.push(made); home(d, [made.id]); if (from && !connectProblem(d, from, made.id)) d.edges.push(makeEdge(d, from, made.id)); });
  canvas.select([made.id]); setTab('settings'); return made;
}
/** Components belong to the boundary they are dropped in. */
function home(d, ids) { for (const id of ids) { const n = nodeOf(d, id), x = n.x + NODE_W / 2, y = n.y + NODE_H / 2, inside = d.groups.filter((g) => x > g.x && x < g.x + g.w && y > g.y && y < g.y + g.h).sort((a, b) => a.w * a.h - b.w * b.h); n.group = inside[0]?.id || ''; } }
function connect(from, to) { const why = connectProblem(S.d, from, to); if (why) return say(why); let e; edit((d) => { e = makeEdge(d, from, to); d.edges.push(e); }); canvas.select([e.id]); }
function remove(ids) {
  const gone = new Set(ids); if (!gone.size) return;
  edit((d) => { d.nodes = d.nodes.filter((n) => !gone.has(n.id)); d.edges = d.edges.filter((e) => !gone.has(e.id) && !gone.has(e.from) && !gone.has(e.to)); d.groups = d.groups.filter((g) => !gone.has(g.id)); d.nodes.forEach((n) => { if (gone.has(n.group)) n.group = ''; }); d.scenario.faults = d.scenario.faults.filter((f) => !gone.has(f.node)); });
  canvas.select([]);
}
function duplicate() {
  const picked = S.d.nodes.filter((n) => S.selection.includes(n.id)); if (!picked.length || S.d.nodes.length + picked.length > LIMITS.nodes) return; const map = new Map();
  edit((d) => { for (const n of picked) { const spot = freeSpot(d, n.x + (picked.length > 1 ? 40 : 0), n.y + NODE_H + 28), c = makeNode(d, n.type, spot.x, spot.y, { name: n.name, params: n.params, group: n.group }); d.nodes.push(c); map.set(n.id, c.id); }
    // A copy gets the same connections, so it can share the work.
    for (const e of [...d.edges]) if ((map.has(e.from) || map.has(e.to)) && d.edges.length < LIMITS.edges) { const from = map.get(e.from) || e.from, to = map.get(e.to) || e.to; if (!connectProblem(d, from, to)) d.edges.push(makeEdge(d, from, to, e.params)); }
    d.groups.forEach((g) => { if (picked.some((n) => n.group === g.id)) fitGroup(d, g); }); });
  canvas.select([...map.values()]);
}
function boundary() {
  let g; edit((d) => { const inside = d.nodes.filter((n) => S.selection.includes(n.id)), c = canvas.centre(); g = { id: newId(d, 'boundary'), name: 'Boundary', x: Math.round(c.x / 20) * 20 - 160, y: Math.round(c.y / 20) * 20 - 100, w: 320, h: 200 }; d.groups.push(g); inside.forEach((n) => { n.group = g.id; }); if (inside.length) fitGroup(d, g); else home(d, d.nodes.filter((n) => !n.group).map((n) => n.id)); });
  canvas.select([g.id]); setTab('settings'); setTimeout(() => $('f-name')?.select(), 0);
}

const canvas = createCanvas($('host'), {
  select(ids) { S.selection = ids; if (ids.length && S.tab !== 'settings') setTab('settings'); else if (S.tab === 'settings') paintPanel(); paintChip(); canvas.look([]); },
  start: begin, cancel() { if (before) S.d = JSON.parse(before); before = null; canvas.render(S.d); },
  moved(ids, withGroups) { if (!withGroups) home(S.d, ids); commit(); },
  sized(id) { const g = S.d.groups.find((x) => x.id === id); home(S.d, S.d.nodes.filter((n) => !n.group || n.group === g.id).map((n) => n.id)); commit(); },
  connect, problem: (a, b) => connectProblem(S.d, a, b),
  dropped(from, at, cx, cy) { picker(cx, cy, 'Add and connect', (type) => addNode(type, { x: at.x + NODE_W / 2, y: at.y }, from)); },
  view: paintChip, place: () => paintChip(),
}, store.get(VIEW) !== 'flat');

// ---- Simulation
let worker = null, plain = null;
function engine() {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => heard(e.data);
  worker.onerror = () => { say('The simulation could not start in this browser. Try a newer version of it.'); S.sim = idle(); worker = null; paintAll(); };
  return worker;
}
const post = (m) => engine().postMessage(m);
function run(fresh) {
  const st = S.sim.status;
  if (!fresh && st === 'running') return post({ do: 'pause' });
  if (!fresh && st === 'paused') { S.sim.status = 'running'; S.sim.summary = null; post({ do: 'resume' }); canvas.setMoving(true); return paintAll(); }
  if (!S.d.nodes.some((n) => isSource(n) && S.d.edges.some((e) => e.from === n.id))) return say(S.d.nodes.length ? 'Nothing sends requests yet. Add Clients and connect them to something.' : 'The drawing is empty. Start with an example, or add Clients and a Service.');
  const sc = clone(S.d.scenario);
  canvas.showLive(null);
  S.sim = { ...idle(), status: 'running', shape: shape(S.d), ran: matters(S.d), duration: sc.duration, bands: sc.faults.map((f) => [f.at, f.duration ? f.at + f.duration : sc.duration]), faults: sc.faults };
  post({ do: 'start', design: clone({ ...S.d, variants: [] }), scenario: sc, speed: Number($('speed').value) });
  for (const id of S.off) post({ do: 'power', id, off: true });
  canvas.setMoving(true); canvas.look([]); paintAll();
  if (S.tab === 'failures') setTab('results');
}
function stop() { if (worker) post({ do: 'stop' }); S.sim = idle(); canvas.showLive(null); canvas.setMoving(false); paintAll(); }
function syncSim() {
  if (S.sim.status === 'idle') return;
  if (S.sim.shape !== shape(S.d)) { if (S.sim.status === 'running') { run(true); say('The drawing changed, so the run started over.'); } else stop(); return; }
  if (S.sim.status !== 'done') post({ do: 'update', design: clone({ ...S.d, variants: [] }), traffic: S.d.scenario.traffic });
}
let lastPaint = 0;
function heard(m) {
  const sim = S.sim; if (m.is === 'error') { say(`The simulation stopped: ${m.message}`); return stop(); }
  if (sim.status === 'idle') return;
  if (m.is === 'frame') { sim.snap = m.snap; sim.recent = m.recent; sim.seconds.push(...m.fresh); sim.lag = m.lag; const sp = Number($('speed').value); canvas.showLive(m.snap, sp === 0 ? 1 : sp); paintDeck(); const t = performance.now(); if (S.tab === 'results' && t - lastPaint > 500) { lastPaint = t; if (!$('panel').contains(document.activeElement) || document.activeElement === $('panel')) paintPanel(); else P.drawCharts(S); } }
  if (m.is === 'paused') { sim.status = 'paused'; sim.summary = m.summary; canvas.setMoving(false); paintAll(); }
  if (m.is === 'done') { sim.status = 'done'; sim.summary = m.summary; canvas.setMoving(false); showWhole(); paintAll(); if (m.summary.stopped) say(m.summary.stopped); }
}
/** After a run, the drawing shows the run as a whole instead of its last moment. */
function showWhole() {
  const s = S.sim.summary, T = s.seconds, nodes = {}, edges = {};
  for (const [id, n] of Object.entries(s.nodes)) nodes[id] = { use: n.use, wait: n.waitNow, in: n.rps * T, bad: n.bad, off: S.off.has(id), ill: n.peak > 0.95, dead: n.dead };
  canvas.showLive(null); canvas.showLive({ t: T * 1000, dt: T * 1000, nodes, edges }, 1, true);
}
function power(id) { const off = !isOff(id); if (off) S.off.add(id); else S.off.delete(id); if (['running', 'paused'].includes(S.sim.status)) { if (S.sim.snap?.nodes[id]) S.sim.snap.nodes[id].off = off; post({ do: 'power', id, off }); } else say(off ? `${nodeOf(S.d, id).name} will be off when you press Run.` : `${nodeOf(S.d, id).name} is on again.`); paintChip(); }
const isOff = (id) => (['running', 'paused'].includes(S.sim.status) && S.sim.snap?.nodes[id] ? S.sim.snap.nodes[id].off : S.off.has(id));
function setTraffic(v) { edit((d) => { d.scenario.traffic = v; }, { panel: false, join: 'traffic' }); }

// ---- Comparing
function compareWith(i) {
  const v = S.d.variants[i], now = clone({ ...S.d, variants: [] }), old = clone(v.design), sc = now.scenario; let note = '';
  // Identical workloads: the copy gets the traffic settings, length and failures of the drawing.
  for (const n of old.nodes) if (isSource(n)) { const m = nodeOf(now, n.id); if (m && m.type === n.type) n.params = clone(m.params); else note = 'The two designs have different senders, so the traffic is not quite the same.'; }
  if (now.nodes.some((n) => isSource(n) && nodeOf(old, n.id)?.type !== n.type)) note = 'The two designs have different senders, so the traffic is not quite the same.';
  const faults = sc.faults.filter((f) => nodeOf(old, f.node)?.type === nodeOf(now, f.node).type); if (faults.length < sc.faults.length) note += ' Failures in components that only one design has were used there only.';
  plain?.terminate(); plain = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const seeds = [0, 1, 2, 3, 4].map((k) => sc.seed + k); S.batch = { done: 0, total: 10 }; S.comparison = null; paintPanel();
  plain.onmessage = ({ data: m }) => { if (m.is === 'progress') { S.batch = { done: m.done, total: m.total }; if (S.tab === 'compare') paintPanel(); } if (m.is === 'batch') { S.batch = null; S.comparison = { results: m.results, duration: sc.duration, diff: P.differences(old, now), note: note.trim() }; plain.terminate(); plain = null; if (S.tab === 'compare') paintPanel(); } if (m.is === 'error') { S.batch = null; say(m.message); paintPanel(); } };
  plain.postMessage({ do: 'batch', seeds, designs: [{ name: v.name, design: old, scenario: { ...sc, faults } }, { name: 'The drawing', design: now, scenario: sc }] });
}

// ---- The health check
let checker = null;
function stopCheck() { checker?.terminate(); checker = null; S.checking = null; }
function healthCheck() {
  stopCheck(); const design = clone({ ...S.d, variants: [] }), key = S.healthKey(S.d); S.health = null; S.checking = { done: 0, total: 1 }; paintPanel();
  checker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  checker.onerror = () => { stopCheck(); say('The health check could not start in this browser. Try a newer version of it.'); paintPanel(); };
  checker.onmessage = ({ data: m }) => {
    if (m.is === 'progress') { S.checking = m; const bar = $('panel').querySelector('.row progress'); if (S.tab === 'failures' && bar) { bar.max = m.total; bar.value = m.done; bar.nextElementSibling.textContent = `${m.done} of ${m.total}`; } }
    if (m.is === 'health') { stopCheck(); S.health = { key, report: m.report }; if (S.tab === 'failures') paintPanel(); else say('The health check is done. See Failures.'); }
    if (m.is === 'error') { stopCheck(); say(`The health check stopped: ${m.message}`); paintPanel(); }
  };
  checker.postMessage({ do: 'health', design, goal: S.d.scenario.goal / 100 });
}

// ---- The assistant
let asking = null;
async function ask(text) {
  text = text.trim(); if (!text || S.asking) return;
  const history = S.talk.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text })); S.talk.push({ role: 'user', text }); S.draft = ''; S.asking = true; asking = new AbortController(); paintPanel(); toEnd();
  const put = (m) => S.talk.push({ role: 'assistant', ...m });
  try {
    const send = (t) => AI.ask({ text: t, design: AI.describe(S.d), results: AI.describeResults(S.sim.summary, S.d) + AI.describeHealth(S.health?.key === S.healthKey(S.d) ? S.health.report : null), history }, asking.signal);
    let a = await send(text), r = AI.applyAnswer(S.d, a);
    if (r.problems.length) { const again = await send(`${text}\n\n[The program could not use all of your last answer: ${r.problems.slice(0, 8).join('; ')}. Give the whole answer again without these mistakes.]`), q = AI.applyAnswer(S.d, again); if (q.problems.length <= r.problems.length) { a = again; r = q; } }
    if (r.changes.length) { const fresh = a.action === 'new'; if (fresh) stop(); begin(); S.d = r.design; commit({ panel: false }); if (fresh) { S.off.clear(); S.comparison = null; canvas.select([], true); S.selection = []; paintChip(); } if (fresh || a.nodes?.length) canvas.fit(); }
    put({ text: String(a.reply || 'Done.').slice(0, 2000) + (r.problems.length ? `\n\nNot everything could be used: ${r.problems.slice(0, 2).join('; ')}.` : ''), changes: r.changes, mark: S.mark });
  } catch (e) { if (e?.name === 'AbortError' || asking.signal.aborted) put({ text: 'Stopped.', error: true }); else { if (e?.code === 'not_granted') S.ai = ''; put({ text: AI.ERRORS[e?.message] || 'All eight arms are busy right now. Try again in a moment.', error: true }); } }
  S.asking = false; paintPanel(); toEnd();
}
const toEnd = () => { if (S.tab === 'advice') $('talk')?.lastElementChild?.scrollIntoView({ block: 'nearest' }); };

// ---- Saving and exporting
async function saveFile(name, blob) {
  const box = window.claude?.use ? await window.claude.use('downloads') : null;
  if (box) { try { await box.save({ filename: name, data: blob }); } catch { say('The file was not saved.'); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const textFile = (name, text, type = 'text/plain') => saveFile(name, new Blob([text], { type: `${type};charset=utf-8` }));
async function fontCSS() {
  const one = async (w) => { const b = new Uint8Array(await (await fetch(new URL(`../fonts/overpass-${w}.woff2`, import.meta.url))).arrayBuffer()); let s = ''; b.forEach((c) => { s += String.fromCharCode(c); }); return `@font-face{font-family:Overpass;font-weight:${w};src:url(data:font/woff2;base64,${btoa(s)})}`; };
  try { return (await Promise.all([400, 600, 700].map(one))).join(''); } catch { return ''; }
}
async function png() {
  const { text, w, h } = canvas.toSVG(await fontCSS()), k = Math.min(2, 8000 / Math.max(w, h)), img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`; await img.decode();
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('empty'))), 'image/png'));
}
let shownText = null;
function showText(title, name, text, type) { shownText = { name, text, type }; $('th').textContent = title; $('ttext').value = text; $('textout').showModal(); }
const SAVE = {
  link: () => (S.d.nodes.length ? sharing.show() : say('The drawing is empty, so there is nothing to share yet.')),
  browser() { const all = (store.get(SAVED) || []).filter((x) => x.design?.name !== S.d.name); all.unshift({ saved: Date.now(), design: S.d }); say(store.set(SAVED, all.slice(0, 50)) ? `Saved in this browser as “${S.d.name}”. Find it under Examples and files.` : 'This browser does not allow saving here. Save it as a file instead.'); },
  json: () => textFile(fileName(S.d, 'json'), toJSON(S.d), 'application/json'),
  svg: async () => textFile(fileName(S.d, 'svg'), canvas.toSVG(await fontCSS()).text, 'image/svg+xml'),
  png: async () => { try { await saveFile(fileName(S.d, 'png'), await png()); } catch { say('This browser could not make the picture. Try SVG instead.'); } },
  mermaid: () => showText('Mermaid diagram', fileName(S.d, 'mmd'), toMermaid(S.d)),
  doc: () => showText('Documentation', fileName(S.d, 'md'), toDocument(S.d, S.sim.ran === matters(S.d) ? S.sim.summary : null), 'text/markdown'),
};
function mini(d) {
  if (!d.nodes.length) return '<svg></svg>';
  const x = Math.min(...d.nodes.map((n) => n.x)), y = Math.min(...d.nodes.map((n) => n.y)), X = Math.max(...d.nodes.map((n) => n.x + NODE_W)), Y = Math.max(...d.nodes.map((n) => n.y + NODE_H)), c = { source: '#8a8173', compute: '#5b8fc9', routing: '#4a9c95', data: '#ab6fa4', messaging: '#cf7a45', external: '#a3954f' };
  return `<svg viewBox="${x} ${y} ${X - x} ${Y - y}" aria-hidden="true">${d.edges.map((e) => { const a = nodeOf(d, e.from), b = nodeOf(d, e.to); return `<path d="M${a.x + NODE_W / 2} ${a.y + NODE_H / 2}L${b.x + NODE_W / 2} ${b.y + NODE_H / 2}" stroke="#6e6557" stroke-width="7"/>`; }).join('')}${d.nodes.map((n) => `<rect x="${n.x}" y="${n.y}" width="${NODE_W}" height="${NODE_H}" rx="10" fill="${c[TYPES[n.type].category]}"/>`).join('')}</svg>`;
}
function chooser() {
  const mine = (store.get(SAVED) || []).map((x) => normalise(x.design).design).filter(Boolean);
  $('chbody').innerHTML = `<div class="row"><button type="button" data-pick="empty">Start with an empty drawing</button><button type="button" data-pick="file">Open a file</button></div><h3>Examples</h3><div class="pick">${EXAMPLES.map((e, i) => `<button type="button" data-pick="ex" data-i="${i}">${mini(e.make())}<span>${esc(e.name)}</span><small>${esc(e.about)}</small></button>`).join('')}</div>${mine.length ? `<h3>Saved in this browser</h3><ul class="lines">${mine.map((d, i) => `<li><button type="button" data-pick="mine" data-i="${i}">${esc(d.name)}</button><button type="button" class="x" data-pick="forget" data-i="${i}" aria-label="Delete ${esc(d.name)}">×</button></li>`).join('')}</ul>` : ''}<p class="soft" style="margin-top:14px">Opening something replaces the drawing. Undo brings it back.</p>`;
  $('chbody').onclick = (ev) => { const b = ev.target.closest('[data-pick]'); if (!b) return; const i = Number(b.dataset.i);
    if (b.dataset.pick === 'forget') { const all = store.get(SAVED) || []; all.splice(all.findIndex((x) => x.design?.name === mine[i].name), 1); store.set(SAVED, all); return chooser(); }
    $('chooser').close(); if (b.dataset.pick === 'file') return $('file').click();
    if (b.dataset.pick === 'empty') open(emptyDesign()); if (b.dataset.pick === 'ex') { open(EXAMPLES[i].make()); setTab('settings'); } if (b.dataset.pick === 'mine') open(mine[i]); };
  if (!$('chooser').open) $('chooser').showModal();
}
async function readFile(file) { if (!file) return; if (file.size > 5e6) return say('That file is too large.'); let raw; try { raw = JSON.parse(await file.text()); } catch { return say('That file could not be read. Choose a JSON file saved from this tool.'); } const { design, problems } = normalise(raw); if (!design) return say(problems[0]); open(design, problems); }

// ---- Showing things
function setTab(t) { S.tab = t; if (t === 'advice' && S.ai === undefined) { S.ai = 'relay'; AI.available().then((a) => { S.ai = a; if (S.tab === 'advice') paintPanel(); }); } paintPanel(); $('panel').scrollTop = 0; }
function paintPanel() {
  const active = document.activeElement?.id, inside = active && $('panel').contains(document.activeElement), scroll = $('panel').scrollTop;
  if ($('ask')) S.draft = S.asking || !$('ask').value ? S.draft : $('ask').value;
  $('panel').innerHTML = P[S.tab](S); $('panel').setAttribute('aria-labelledby', `t-${S.tab}`); if (S.tab === 'results') P.drawCharts(S);
  document.querySelectorAll('#tabs [role=tab]').forEach((b) => { const on = b.dataset.tab === S.tab; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
  const n = review(S.d).filter((f) => f.level === 'high').length; $('nfound').textContent = n || ''; $('nfound').title = n ? `${n} important points` : '';
  $('panel').scrollTop = scroll; if (inside) $(active)?.focus({ preventScroll: true });
}
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function paintDeck() {
  const m = S.sim, st = m.status, t = (m.snap?.t || 0) / 1000, len = st === 'idle' ? S.d.scenario.duration : m.duration;
  $('run').textContent = st === 'running' ? 'Pause' : st === 'paused' ? 'Go on' : st === 'done' ? 'Run again' : 'Run'; $('again').hidden = st === 'idle' || st === 'done';
  $('clock').textContent = clock(t); $('clockof').textContent = `of ${clock(len)}`; $('bar').value = len ? t / len : 0;
  const s = st === 'done' ? m.summary : null, r = s || m.recent, good = s ? s.availability : m.snap && m.snap.ok + m.snap.failed ? m.snap.ok / (m.snap.ok + m.snap.failed) : null, set = (id, v, bad) => { $(id).textContent = v; $(id).classList.toggle('alarm', !!bad); };
  set('n-rps', r ? P.whole(r.rps) : '–'); set('n-p95', P.ms(r?.p95)); set('n-p99', P.ms(r?.p99)); set('n-bad', m.snap ? P.whole(m.snap.failed) : '–', m.snap?.failed); set('n-up', P.avail(good), good !== null && good < 0.99);
}
function paintBar() {
  if (document.activeElement !== $('name')) $('name').value = S.d.name; $('undo').disabled = !S.undo.length; $('redo').disabled = !S.redo.length;
  $('traffic').value = Math.min(10, S.d.scenario.traffic); $('trafficout').textContent = `${S.d.scenario.traffic}×`; $('empty').hidden = S.d.nodes.length > 0; $('legend').hidden = S.sim.status === 'idle' || matchMedia('(prefers-reduced-motion:reduce)').matches;
  $('hint').hidden = !$('legend').hidden || !S.d.nodes.length; $('hint').textContent = matchMedia('(hover:none)').matches ? (canvas.iso ? 'One finger turns, two fingers move and zoom' : 'One finger moves, two fingers zoom') : canvas.iso ? 'Drag the ground to turn, right-drag to move, scroll to zoom' : 'Drag the background to move, scroll to zoom'; paintDeck();
}
function paintAll() { paintBar(); paintPanel(); paintChip(); }
function paintChip() {
  const c = $('chip'), n = S.selection?.length === 1 ? nodeOf(S.d, S.selection[0]) : null; if (!n) { c.hidden = true; return; }
  const v = canvas?.view; if (!v) return; const w = $('work').clientWidth;
  const html = `${isSource(n) ? '' : `<button type="button" data-chip="power">${isOff(n.id) ? 'Turn on' : 'Turn off'}</button>`}${n.params.instances !== undefined ? `<button type="button" data-chip="less" aria-label="One instance less">−</button><span>${n.params.instances} ${n.params.instances === 1 ? 'instance' : 'instances'}</span><button type="button" data-chip="more" aria-label="One instance more">+</button>` : ''}<button type="button" data-chip="gone" aria-label="Delete ${esc(n.name)}">Delete</button>`;
  if (c.dataset.html !== html) { const f = c.contains(document.activeElement) ? document.activeElement.dataset.chip : ''; c.innerHTML = html; c.dataset.html = html; if (f) c.querySelector(`[data-chip=${f}]`)?.focus(); }
  c.hidden = false; const half = c.offsetWidth / 2, a = canvas.anchor(n), y = a.top - 12, below = y < c.offsetHeight + 8;
  c.style.left = `${Math.max(half + 6, Math.min(w - half - 6, a.x))}px`; c.style.top = `${below ? a.bottom + c.offsetHeight : y}px`;
}
function picker(x, y, title, then, skip = () => false) {
  const p = $('picker'); p.innerHTML = `<p>${title}</p>${Object.values(TYPES).filter((t) => !['source', 'cron'].includes(t.behaviour) && !skip(t)).map((t) => `<button type="button" data-t="${t.type}">${t.label}</button>`).join('')}`;
  p.hidden = false; p.style.left = `${Math.min(x, innerWidth - 262)}px`; p.style.top = `${Math.max(8, Math.min(y, innerHeight - 372))}px`; p.querySelector('button').focus();
  p.onclick = (ev) => { const t = ev.target.closest('[data-t]')?.dataset.t; if (t) { p.hidden = true; then(t); } };
}
addEventListener('pointerdown', (ev) => { if (!$('picker').contains(ev.target)) $('picker').hidden = true; if (!$('savemenu').contains(ev.target)) $('savemenu').open = false; }, true);

// ---- Clicks and changes in the panel
const ACTS = {
  run: () => run(), rerun: () => { run(true); setTab('results'); }, undo: () => travel('undo', 'redo'),
  select: (b) => canvas.select([b.dataset.id]), delete: (b) => remove(b.dataset.id ? [b.dataset.id] : S.selection), duplicate, bound: boundary,
  now: (b) => { const f = cleanFault(S.d, { node: b.dataset.id, kind: b.dataset.kind, at: 0, duration: 10 }); post({ do: 'fault', fault: f }); const t = Math.floor((S.sim.snap?.t || 0) / 1000); S.sim.bands.push([t, t + 10]); say(`${nodeOf(S.d, f.node).name}: ${FAULTS[f.kind].label.toLowerCase()} for 10 seconds.${S.sim.status === 'paused' ? ' Press Go on to see it.' : ''}`); },
  insert: (b) => { const r = b.getBoundingClientRect(), id = b.dataset.id; picker(r.left, r.bottom + 6, 'Put in between', (type) => { let made; edit((d) => { const e = d.edges.find((x) => x.id === id), a = nodeOf(d, e.from), z = nodeOf(d, e.to); let x = (a.x + z.x) / 2; if (Math.abs(z.x - a.x) < 2 * NODE_W + 80) { const push = 2 * NODE_W + 120 - (z.x - a.x), from = z.x; d.nodes.forEach((n) => { if (n.x >= from) n.x += Math.round(push / 20) * 20; }); d.groups.forEach((g) => fitGroup(d, g)); x = (a.x + z.x) / 2; }
      const spot = freeSpot(d, x, (a.y + z.y) / 2); made = makeNode(d, type, spot.x, spot.y); d.nodes.push(made); home(d, [made.id]); d.edges = d.edges.filter((q) => q !== e); d.edges.push(makeEdge(d, a.id, made.id, e.params)); d.edges.push(makeEdge(d, made.id, z.id, { ...e.params, share: 100, calls: 1 })); }); canvas.select([made.id]); canvas.fit(); }); },
  show: (b) => { const ids = b.dataset.ids.split(' '); canvas.look(ids); if (innerWidth <= 900) $('work').scrollIntoView(); setTimeout(() => canvas.look([]), 5000); },
  fix: (b) => { const f = review(S.d)[Number(b.dataset.i)]?.fix; if (f) { edit((d) => { for (const [id, k, v] of f.set) (nodeOf(d, id) || d.edges.find((e) => e.id === id)).params[k] = v; }); say('Changed. Undo brings it back.'); } },
  addfault: () => edit((d) => { const list = d.nodes.filter((n) => faultsFor(n.type).length), n = list.find((x) => S.selection.includes(x.id)) || list.find((x) => !isSource(x)) || list[0]; d.scenario.faults.push(cleanFault(d, { node: n.id, kind: faultsFor(n.type)[0], at: Math.round(d.scenario.duration / 3), duration: Math.round(d.scenario.duration / 4) })); }),
  nofault: (b) => edit((d) => { d.scenario.faults.splice(Number(b.dataset.i), 1); }),
  try: (b) => { const x = suggestFaults(S.d)[Number(b.dataset.i)]; edit((d) => { d.scenario.faults = [cleanFault(d, x.fault)]; }); run(true); setTab('results'); },
  check: healthCheck, stopcheck: () => { stopCheck(); paintPanel(); },
  report: () => showText('Health report', fileName(S.d, 'md').replace(/\.md$/, '-health.md'), toHealth(S.d, S.health.report), 'text/markdown'),
  healthfix: (b) => { const { set } = S.health.report.results[Number(b.dataset.i)].fix; edit((d) => { for (const [id, k, v] of set) (nodeOf(d, id) || d.edges.find((e) => e.id === id)).params[k] = v; }); say('Changed. Check again when you are ready. Undo brings it back.'); },
  watch: (b) => { const f = cleanFault(S.d, S.health.report.results[Number(b.dataset.i)].fault); if (!f) return say('That part is not in the drawing any more.'); edit((d) => { d.scenario.faults = [f]; }); run(true); setTab('results'); },
  keep: () => { if (S.d.variants.length >= LIMITS.variants) return say(`Up to ${LIMITS.variants} copies. Delete one first.`); edit((d) => { d.variants.push({ name: `Copy ${d.variants.length + 1}`, design: clone({ ...d, variants: [] }) }); }); say('Kept. Now change the drawing and compare.'); },
  compare: (b) => compareWith(Number(b.dataset.i)), dropcopy: (b) => { S.comparison = null; edit((d) => { d.variants.splice(Number(b.dataset.i), 1); }); },
  swap: (b) => { S.comparison = null; edit((d) => { const v = d.variants[Number(b.dataset.i)]; S.d = { ...clone(v.design), variants: d.variants }; }); canvas.fit(); say('Opened the copy. Undo brings the other drawing back.'); },
  ask: () => ask($('ask').value), hint: (b) => ask(b.textContent), stopask: () => asking?.abort(), cleartalk: () => { S.talk = []; paintPanel(); },
};
$('panel').addEventListener('click', (ev) => { const b = ev.target.closest('[data-act]'); if (b && !b.disabled) ACTS[b.dataset.act](b); });
/** A shape brings the highest point that suits it. */
const setPattern = (p, v) => { if (v !== p.pattern && STRETCHED[v]) p.peak = STRETCHED[v].peak; p.pattern = v; };
$('panel').addEventListener('change', (ev) => {
  const el = ev.target, k = el.dataset, own = (d) => nodeOf(d, k.owner) || d.edges.find((e) => e.id === k.owner);
  if (k.set) { const v = cleanValue((nodeOf(S.d, k.owner) ? PARAMS : EDGE_PARAMS)[k.set], el.value); if (v === undefined) { el.value = own(S.d).params[k.set]; return; } edit((d) => { const p = own(d).params; if (k.set === 'pattern') setPattern(p, v); else p[k.set] = v; }, { panel: el.tagName === 'SELECT' || ['peak', 'rps'].includes(k.set) }); el.value = v; paintChip(); }
  else if (k.all) { const v = cleanValue(PARAMS[k.all], el.value); if (v !== undefined) edit((d) => { for (const n of d.nodes) if (n.params.pattern !== undefined) { if (k.all === 'pattern') setPattern(n.params, v); else n.params[k.all] = v; } }); else paintPanel(); }
  else if (k.name) { const v = el.value.trim(); if (v) edit((d) => { (nodeOf(d, k.name) || d.groups.find((g) => g.id === k.name)).name = v; }, { panel: false }); else el.value = (nodeOf(S.d, k.name) || S.d.groups.find((g) => g.id === k.name)).name; }
  else if (k.group) edit((d) => { nodeOf(d, k.group).group = el.value; const g = d.groups.find((x) => x.id === el.value); if (g) fitGroup(d, g); });
  else if (k.connect) { if (el.value) connect(k.connect, el.value); }
  else if (k.notes !== undefined) edit((d) => { d.notes = el.value.slice(0, 4000); }, { panel: false });
  else if (k.scenario) { const [lo, hi] = { duration: [10, 600], goal: [1, 100] }[k.scenario] || [0, 999999999], n = Number(el.value), v = Math.max(lo, Math.min(hi, k.scenario === 'goal' ? n : Math.round(n))); if (el.value !== '' && Number.isFinite(v)) edit((d) => { d.scenario[k.scenario] = v; }, { panel: false }); el.value = S.d.scenario[k.scenario]; }
  else if (k.fault) edit((d) => { const i = Number(k.fault), f = { ...d.scenario.faults[i], [k.key]: k.key === 'node' || k.key === 'kind' ? el.value : Number(el.value) }; if (k.key === 'node' && !faultsFor(nodeOf(d, f.node).type).includes(f.kind)) f.kind = faultsFor(nodeOf(d, f.node).type)[0]; if (k.key !== 'amount' && (k.key === 'kind' || k.key === 'node')) delete f.amount; d.scenario.faults[i] = cleanFault(d, f) || d.scenario.faults[i]; el.value = d.scenario.faults[i][k.key]; }, { panel: el.tagName === 'SELECT' });
  else if (k.variant) edit((d) => { d.variants[Number(k.variant)].name = el.value.trim() || 'Copy'; }, { panel: false });
});
$('panel').addEventListener('keydown', (ev) => { if (ev.target.id === 'ask' && ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); ask(ev.target.value); } });
$('tabs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
$('tabs').addEventListener('keydown', (ev) => { const l = [...$('tabs').children], i = l.findIndex((b) => b.dataset.tab === S.tab), j = ev.key === 'ArrowRight' ? i + 1 : ev.key === 'ArrowLeft' ? i - 1 : -1; if (l[j]) { setTab(l[j].dataset.tab); l[j].focus(); } });
$('chip').addEventListener('click', (ev) => { const a = ev.target.closest('[data-chip]')?.dataset.chip, id = S.selection[0]; if (a === 'power') power(id); if (a === 'gone') remove([id]); if (a === 'more' || a === 'less') { edit((d) => { const p = nodeOf(d, id).params; p.instances = cleanValue(PARAMS.instances, p.instances + (a === 'more' ? 1 : -1)); }); paintChip(); } });

// ---- Library, tools, header and deck
$('emptyotto').innerHTML = otto('calm', 130);
$('kinds').innerHTML = Object.entries(CATEGORIES).map(([c, { label }]) => `<section><h3>${label}</h3>${Object.values(TYPES).filter((t) => t.category === c).map((t) => `<button type="button" class="kind" data-type="${t.type}" title="${t.about}">${P.icon(t.type)}${t.label}</button>`).join('')}</section>`).join('');
{ let drag = null, dragged = false;
  $('kinds').addEventListener('pointerdown', (ev) => { const b = ev.target.closest('.kind'); if (!b || ev.button) return; dragged = false; drag = { b, x: ev.clientX, y: ev.clientY, ghost: null }; b.setPointerCapture(ev.pointerId); });
  $('kinds').addEventListener('pointermove', (ev) => { if (!drag) return; if (!drag.ghost && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) > 6) { drag.ghost = document.createElement('div'); drag.ghost.id = 'ghost'; drag.ghost.innerHTML = drag.b.innerHTML; document.body.append(drag.ghost); } if (drag.ghost) { drag.ghost.style.left = `${ev.clientX}px`; drag.ghost.style.top = `${ev.clientY}px`; } });
  const done = (ev) => { if (!drag) return; const { ghost, b } = drag; drag = null; if (!ghost) return; ghost.remove(); dragged = true; const r = $('work').getBoundingClientRect(); if (ev.type === 'pointerup' && ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom) addNode(b.dataset.type, canvas.toWorld(ev.clientX, ev.clientY)); };
  $('kinds').addEventListener('pointerup', done); $('kinds').addEventListener('pointercancel', done);
  $('kinds').addEventListener('click', (ev) => { const b = ev.target.closest('.kind'); if (b && !dragged) { addNode(b.dataset.type); $('library').classList.remove('open'); } dragged = false; }); }
$('showlib').onclick = () => { $('library').classList.toggle('open'); $('library').scrollIntoView(); };
$('zoomin').onclick = () => canvas.zoom(1.25); $('zoomout').onclick = () => canvas.zoom(0.8); $('fit').onclick = () => canvas.fit(); $('bound').onclick = boundary;
const setView = (v) => { if (v !== canvas.iso) { canvas.iso = v; store.set(VIEW, v ? '3d' : 'flat'); } $('v3d').setAttribute('aria-pressed', v); $('vflat').setAttribute('aria-pressed', !v); $('turns').hidden = !v; paintBar(); paintChip(); };
$('tl').onclick = () => canvas.turnBy(45); $('tr').onclick = () => canvas.turnBy(-45);
$('v3d').onclick = () => setView(true); $('vflat').onclick = () => setView(false); setView(canvas.iso);
$('tidy').onclick = () => { if (!S.d.nodes.length) return; edit((d) => autoLayout(d)); canvas.fit(); };
$('undo').onclick = () => travel('undo', 'redo'); $('redo').onclick = () => travel('redo', 'undo'); $('open').onclick = chooser; $('e1').onclick = chooser; $('e2').onclick = () => { setTab('advice'); $('ask')?.focus(); };
$('name').onchange = () => { const v = $('name').value.trim(); if (v) edit((d) => { d.name = v; }, { panel: false }); else $('name').value = S.d.name; };
$('name').onkeydown = (ev) => { if (ev.key === 'Enter') ev.target.blur(); };
$('savemenu').addEventListener('click', (ev) => { const k = ev.target.closest('[data-save]')?.dataset.save; if (k) { $('savemenu').open = false; SAVE[k](); } });
$('tcopy').onclick = async () => { try { await navigator.clipboard.writeText(shownText.text); $('tcopy').textContent = 'Copied'; } catch { $('ttext').select(); $('tcopy').textContent = 'Press Ctrl+C'; } setTimeout(() => { $('tcopy').textContent = 'Copy'; }, 2000); };
const sharing = shareBox({ design: () => S.d, file: () => SAVE.json() }); $('share').onclick = () => SAVE.link();
$('tsave').onclick = () => textFile(shownText.name, shownText.text, shownText.type);
$('file').onchange = (ev) => { readFile(ev.target.files[0]); ev.target.value = ''; };
$('work').addEventListener('dragover', (ev) => ev.preventDefault()); $('work').addEventListener('drop', (ev) => { ev.preventDefault(); readFile(ev.dataTransfer.files[0]); });
$('run').onclick = () => run(); $('again').onclick = () => { S.off.clear(); run(true); };
$('speed').onchange = () => { if (S.sim.status !== 'idle') post({ do: 'speed', speed: Number($('speed').value) }); };
$('traffic').oninput = () => setTraffic(Number($('traffic').value));
addEventListener('keydown', (ev) => {
  if (ev.target.closest('input,textarea,select,dialog')) return;
  if (ev.key === 'Escape') { $('picker').hidden = true; $('savemenu').open = false; canvas.select([]); return; }
  const mod = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase(), onButton = ev.target.closest('button,summary');
  const go = (f) => { ev.preventDefault(); f(); };
  if (mod && k === 'z') return go(() => (ev.shiftKey ? travel('redo', 'undo') : travel('undo', 'redo'))); if (mod && k === 'y') return go(() => travel('redo', 'undo'));
  if (mod && k === 'd') return go(duplicate); if (mod && k === 's') return go(SAVE.json); if (mod && k === 'a') return go(() => canvas.select(S.d.nodes.map((n) => n.id)));
  if (mod || ev.altKey) return;
  if ((ev.key === 'Delete' || ev.key === 'Backspace') && S.selection.length) return go(() => remove(S.selection));
  if (ev.key === ' ' && !onButton && !ev.target.closest('#stage [data-id]')) return go(() => run());
  const step = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[ev.key], picked = S.d.nodes.filter((n) => S.selection.includes(n.id));
  if (step && picked.length && !ev.target.closest('#tabs')) go(() => { begin(); for (const n of picked) { n.x += step[0]; n.y += step[1]; } home(S.d, picked.map((n) => n.id)); commit({ panel: false, join: 'nudge ' + S.selection }); });
});

// ---- Drawings in a link
/** Opens the drawing in the address. What the visitor had is kept: Undo brings it back, and it is saved in the browser. */
async function openLink() {
  const hash = location.hash, clear = () => { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* not allowed in a preview */ } };
  let design, problems;
  if (isShort(hash)) {
    say('Opening the shared drawing…'); const r = await fromShort(hash); if (!r.again) clear();
    if (r.remove) { $('toast').textContent = ''; return sharing.confirm(r.remove); } if (r.problem) return say(r.problem);
    ({ design, problems } = normalise(r.design, false));
  } else if (isShared(hash)) { ({ design, problems } = await fromHash(hash)); clear(); } else return;
  if (!design) return say(problems[0]);
  if (matters(design) === matters(S.d) && design.name === S.d.name) return say(`This is “${design.name}”, the same drawing as in the link.`);
  const own = S.d.nodes.length && !EXAMPLES.some((e) => matters(e.make()) === matters(S.d)); let kept = false;
  if (own) {
    const all = store.get(SAVED) || []; let name = S.d.name;
    if (!all.some((x) => x.design?.name === name && matters(x.design) === matters(S.d))) { for (let i = 2; all.some((x) => x.design?.name === name); i++) name = `${S.d.name} (${i})`; all.unshift({ saved: Date.now(), design: { ...S.d, name } }); kept = store.set(SAVED, all.slice(0, 50)); } else kept = true;
  }
  open(design, problems); setTab('settings');
  if (!problems.length) say(`Opened “${design.name}” from a link.${kept ? ' Your own drawing is under Examples and files.' : own ? ' Undo brings your own drawing back.' : ''}`);
}
addEventListener('hashchange', openLink);

// ---- Start: the drawing from last time, or the first example.
{ const last = normalise(store.get(KEY)); S.d = last.design?.nodes.length ? last.design : EXAMPLES[0].make(); canvas.render(S.d); canvas.fit(); paintAll(); document.fonts?.ready.then(() => canvas.fit()); }
openLink();
