// The architecture model: plain data, no DOM and no simulation.
//   { version, name, notes, nodes: [{ id, type, name, x, y, group, params }], edges: [{ id, from, to, params }],
//     groups: [{ id, name, x, y, w, h }], scenario: { seed, duration, traffic, goal, faults }, variants: [{ name, design }] }
import { TYPES, PARAMS, EDGE_PARAMS, FAULTS, faultsFor } from './components.js';

export const NODE_W = 190, NODE_H = 80, GRID = 20;
export const LIMITS = { nodes: 150, edges: 500, groups: 40, faults: 40, variants: 12 };

export const clone = (o) => JSON.parse(JSON.stringify(o));
const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max, def = '') => (typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max) : def);
const num = (v, def) => (v !== '' && v !== null && Number.isFinite(Number(v)) ? Number(v) : def);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function emptyDesign(name = 'New architecture') {
  return { version: 1, name, notes: '', nodes: [], edges: [], groups: [], scenario: defaultScenario(), variants: [] };
}
export const defaultScenario = () => ({ seed: 1, duration: 60, traffic: 1, goal: 99, faults: [] });

/** One setting, forced into its allowed range. undefined when it can't be read. */
export function cleanValue(spec, value) {
  if (spec.options) return Object.hasOwn(spec.options, value) ? value : undefined;
  const n = num(value, NaN);
  if (!Number.isFinite(n)) return undefined;
  return clamp(spec.int ? Math.round(n) : n, spec.min, spec.max);
}
export function cleanParams(defaults, specs, given) {
  const out = {};
  for (const key of Object.keys(defaults)) out[key] = (isObject(given) ? cleanValue(specs[key], given[key]) : undefined) ?? defaults[key];
  return out;
}
export const edgeDefaults = () => Object.fromEntries(Object.entries(EDGE_PARAMS).map(([k, s]) => [k, s.def]));

export function newId(design, base) {
  const stem = String(base).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'x';
  const used = new Set([...design.nodes, ...design.edges, ...design.groups].map((o) => o.id));
  if (!used.has(stem)) return stem;
  for (let i = 2; ; i++) if (!used.has(`${stem}-${i}`)) return `${stem}-${i}`;
}

export function makeNode(design, type, x, y, extra = {}) {
  const t = TYPES[type];
  const names = new Set(design.nodes.map((n) => n.name));
  let name = extra.name || t.label;
  for (let i = 2; names.has(name); i++) name = `${extra.name || t.label} ${i}`;
  return { id: extra.id || newId(design, name), type, name, x, y, group: extra.group || '', params: cleanParams(t.params, PARAMS, extra.params) };
}
export function makeEdge(design, from, to, params = {}) {
  return { id: newId(design, `${from}--${to}`), from, to, params: cleanParams(edgeDefaults(), EDGE_PARAMS, params) };
}

export const nodeOf = (design, id) => design.nodes.find((n) => n.id === id);
export const isBroker = (n) => !!n && TYPES[n.type].behaviour === 'broker';
export const isSource = (n) => !!n && ['source', 'cron'].includes(TYPES[n.type].behaviour);
/** Does the caller wait along this connection? Handing a message to a queue, and a queue handing it on, never make it wait for the work. */
export const waits = (design, e) => e.params.mode === 'sync' && !isBroker(nodeOf(design, e.from)) && !isBroker(nodeOf(design, e.to));

/** Why two components can't be connected, or '' when they can. */
export function connectProblem(design, from, to, ignoreEdge) {
  const a = nodeOf(design, from), b = nodeOf(design, to);
  if (!a || !b) return 'That component does not exist.';
  if (from === to) return 'A component can’t be connected to itself.';
  if (isSource(b)) return `${b.name} only sends requests, so nothing can lead to it.`;
  if (design.edges.some((e) => e.id !== ignoreEdge && e.from === from && e.to === to)) return `${a.name} is already connected to ${b.name}.`;
  // A circle would send requests round and round for ever.
  const seen = new Set([to]), todo = [to];
  while (todo.length) {
    const id = todo.pop();
    if (id === from) return `That would make a circle: ${b.name} already leads back to ${a.name}.`;
    for (const e of design.edges) if (e.id !== ignoreEdge && e.from === id && !seen.has(e.to)) { seen.add(e.to); todo.push(e.to); }
  }
  return '';
}

export function cleanFault(design, f) {
  if (!isObject(f)) return null;
  const node = nodeOf(design, f.node);
  if (!node || !faultsFor(node.type).includes(f.kind)) return null;
  const amount = FAULTS[f.kind].amount;
  return { node: node.id, kind: f.kind, at: clamp(num(f.at, 20), 0, 3600), duration: clamp(num(f.duration, 15), 0, 3600),
    ...(amount ? { amount: clamp(num(f.amount, amount.def), amount.min, amount.max) } : {}) };
}

/** Turns anything read from a file, a browser or the assistant into a valid design. Returns { design, problems }. */
export function normalise(raw, withVariants = true) {
  const problems = [];
  if (!isObject(raw) || !Array.isArray(raw.nodes)) return { design: null, problems: ['This file is not an architecture from this tool.'] };
  const d = emptyDesign(str(raw.name, 80, 'Untitled'));
  d.notes = typeof raw.notes === 'string' ? raw.notes.slice(0, 4000) : '';
  const idMap = new Map();
  for (const g of (Array.isArray(raw.groups) ? raw.groups : []).slice(0, LIMITS.groups)) {
    if (!isObject(g)) continue;
    const name = str(g.name, 40, 'Boundary'), id = newId(d, typeof g.id === 'string' ? g.id : name);
    idMap.set('g:' + g.id, id);
    d.groups.push({ id, name, x: num(g.x, 0), y: num(g.y, 0), w: clamp(num(g.w, 300), 120, 8000), h: clamp(num(g.h, 200), 100, 8000) });
  }
  if (raw.nodes.length > LIMITS.nodes) problems.push(`Only the first ${LIMITS.nodes} components were opened.`);
  for (const n of raw.nodes.slice(0, LIMITS.nodes)) {
    if (!isObject(n)) continue;
    let type = n.type;
    if (!Object.hasOwn(TYPES, type)) { problems.push(`“${str(n.name, 40, 'A component')}” is of an unknown kind and was opened as a service.`); type = 'service'; }
    const node = { id: newId(d, typeof n.id === 'string' ? n.id : n.name || type), type, name: str(n.name, 48, TYPES[type].label),
      x: clamp(num(n.x, 0), -20000, 20000), y: clamp(num(n.y, 0), -20000, 20000), group: idMap.get('g:' + n.group) || '',
      params: cleanParams(TYPES[type].params, PARAMS, n.params) };
    if (!idMap.has('n:' + n.id)) idMap.set('n:' + n.id, node.id);
    d.nodes.push(node);
  }
  for (const e of (Array.isArray(raw.edges) ? raw.edges : []).slice(0, LIMITS.edges)) {
    if (!isObject(e)) continue;
    const from = idMap.get('n:' + e.from), to = idMap.get('n:' + e.to);
    const why = connectProblem(d, from, to);
    if (why) { problems.push(`A connection was left out. ${why}`); continue; }
    d.edges.push(makeEdge(d, from, to, e.params));
  }
  // A file written by hand or by another program may leave out the places.
  if (d.nodes.length > 1 && new Set(d.nodes.map((n) => `${n.x} ${n.y}`)).size === 1) autoLayout(d);
  const s = isObject(raw.scenario) ? raw.scenario : {};
  d.scenario = { seed: clamp(Math.round(num(s.seed, 1)), 0, 999999999), duration: clamp(Math.round(num(s.duration, 60)), 10, 600), traffic: clamp(num(s.traffic, 1), 0, 100), goal: clamp(num(s.goal, 99), 1, 100),
    faults: (Array.isArray(s.faults) ? s.faults : []).slice(0, LIMITS.faults).map((f) => cleanFault(d, isObject(f) ? { ...f, node: idMap.get('n:' + f.node) } : f)).filter(Boolean) };
  if (withVariants && Array.isArray(raw.variants)) {
    for (const v of raw.variants.slice(0, LIMITS.variants)) {
      const r = isObject(v) ? normalise(v.design, false) : { design: null };
      if (r.design) d.variants.push({ name: str(v.name, 60, 'Version'), design: r.design });
    }
  }
  return { design: d, problems };
}

/** Sizes a boundary so it holds its components. */
export function fitGroup(design, group) {
  const inside = design.nodes.filter((n) => n.group === group.id);
  if (!inside.length) return;
  const x = Math.min(...inside.map((n) => n.x)) - 20, y = Math.min(...inside.map((n) => n.y)) - 40;
  Object.assign(group, { x, y, w: Math.max(...inside.map((n) => n.x + NODE_W)) + 20 - x, h: Math.max(...inside.map((n) => n.y + NODE_H)) + 20 - y });
}

/** Places components in columns from left to right, following the requests. Boundaries are kept apart. */
export function autoLayout(design) {
  const { nodes, edges, groups } = design, STEP_X = 260, STEP_Y = 120;
  const column = new Map(nodes.map((n) => [n.id, 0]));
  for (let i = 0; i < nodes.length; i++) {
    let moved = false;
    for (const e of edges) if (column.get(e.to) < column.get(e.from) + 1) { column.set(e.to, column.get(e.from) + 1); moved = true; }
    if (!moved) break;
  }
  // Senders stand right before what they call. A small island moves over to the rest of its boundary.
  for (const n of nodes) { const to = edges.filter((e) => e.from === n.id); if (to.length && !edges.some((e) => e.to === n.id)) column.set(n.id, Math.min(...to.map((e) => column.get(e.to))) - 1); }
  const islands = [], done = new Set();
  for (const n of nodes) { if (done.has(n.id)) continue; const part = [n.id]; done.add(n.id); for (const id of part) for (const e of edges) { const o = e.from === id ? e.to : e.to === id ? e.from : null; if (o && !done.has(o)) { done.add(o); part.push(o); } } islands.push(part); }
  islands.sort((a, b) => b.length - a.length);
  for (const part of islands.slice(1)) {
    const mine = part.map((id) => nodeOf(design, id)).filter((n) => n.group), mates = islands[0].map((id) => nodeOf(design, id)).filter((n) => mine.some((m) => m.group === n.group));
    if (mates.length) { const by = Math.min(...mates.map((n) => column.get(n.id))) - Math.min(...mine.map((n) => column.get(n.id))); for (const id of part) column.set(id, column.get(id) + by); }
  }
  const first = Math.min(0, ...column.values());
  for (const n of nodes) { n.x = 60 + (column.get(n.id) - first) * STEP_X; n.y = null; }

  const boxes = [], snap = (v) => Math.round(v / GRID) * GRID;
  const hits = (x, y, w, h, gap) => boxes.some((b) => x < b.x + b.w + gap && x + w + gap > b.x && y < b.y + b.h + gap && y + h + gap > b.y);
  /** The free place nearest to where it would like to be. */
  const settle = (x, y, w, h, gap) => { for (let r = 0; r < 600; r++) for (const s of [1, -1]) { const at = snap(y) + s * r * GRID; if (!hits(x, at, w, h, gap)) return at; } return y; };
  const wish = (list) => { const ids = new Set(list.map((n) => n.id)), ys = edges.filter((e) => ids.has(e.from) !== ids.has(e.to)).map((e) => nodeOf(design, ids.has(e.from) ? e.to : e.from).y).filter((y) => y !== null); return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : null; };
  // Boundaries and single components take turns, in the order requests reach them.
  const units = [...groups.map((g) => nodes.filter((n) => n.group === g.id)).filter((l) => l.length), ...nodes.filter((n) => !groups.some((g) => g.id === n.group)).map((n) => [n])];
  units.sort((a, b) => Math.min(...a.map((n) => n.x)) - Math.min(...b.map((n) => n.x)) || b.length - a.length);
  for (const unit of units) {
    const cols = new Map(); for (const n of unit) cols.set(n.x, [...(cols.get(n.x) || []), n]);
    const tall = Math.max(...[...cols.values()].map((l) => l.length)), rows = new Map();
    for (const x of [...cols.keys()].sort((a, b) => a - b)) {
      const want = (n) => { const from = edges.filter((e) => e.to === n.id && rows.has(e.from)); return from.length ? from.reduce((s, e) => s + rows.get(e.from), 0) / from.length : 0; };
      const list = cols.get(x).map((n) => [n, want(n)]).sort((a, b) => a[1] - b[1]); list.forEach(([n], i) => rows.set(n.id, i + (tall - list.length) / 2));
    }
    const box = unit.length > 1 || groups.some((g) => g.id === unit[0].group), padX = box ? 20 : 0, top = box ? 40 : 0, x = Math.min(...unit.map((n) => n.x)) - padX, w = Math.max(...unit.map((n) => n.x)) + NODE_W + padX - x, h = top + (tall - 1) * STEP_Y + NODE_H + (box ? 20 : 0);
    const w0 = wish(unit), y = settle(x, (w0 === null ? 60 : w0 + NODE_H / 2 - h / 2), w, h, 30);
    boxes.push({ x, y, w, h }); for (const n of unit) n.y = snap(y + top + rows.get(n.id) * STEP_Y);
  }
  const up = 60 - Math.min(60, ...nodes.map((n) => n.y)); for (const n of nodes) n.y += up;
  groups.forEach((g) => fitGroup(design, g));
  return design;
}

/** A free spot near a point, so new components don't cover others. */
export function freeSpot(design, x, y) {
  const taken = (px, py) => design.nodes.some((n) => Math.abs(n.x - px) < NODE_W + 10 && Math.abs(n.y - py) < NODE_H + 14);
  for (let r = 0; r < 40; r++) for (const [dx, dy] of [[0, r], [0, -r], [r, 0], [-r, 0]]) {
    const px = x + dx * 100, py = y + dy * 100;
    if (!taken(px, py)) return { x: Math.round(px / GRID) * GRID, y: Math.round(py / GRID) * GRID };
  }
  return { x, y };
}
