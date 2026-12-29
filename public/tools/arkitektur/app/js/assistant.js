// The assistant's side of the page: describes the model as text, asks, and applies the answer to the model.
import { TYPES, PARAMS, EDGE_PARAMS } from './components.js';
import { clone, nodeOf, makeNode, makeEdge, cleanValue, edgeDefaults, connectProblem, cleanFault, autoLayout, fitGroup, freeSpot, newId, emptyDesign, LIMITS, NODE_W } from './model.js';

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const RELAY = LOCAL ? 'http://127.0.0.1:8787/architect' : 'https://trails-relay.tommyjon.workers.dev/architect';
const ON_SITE = LOCAL || /(^|\.)srath\.dk$/.test(location.hostname);

const pairs = (params, defaults) => Object.entries(params).filter(([k, v]) => v !== defaults[k]).map(([k, v]) => `${k}=${v}`).join(' ');
/** The design as short lines: only settings that differ from the usual ones. */
export function describe(d) {
  if (!d.nodes.length) return '';
  const base = edgeDefaults();
  return [`Name: ${d.name}`, `Traffic: ${d.scenario.traffic}x, ${d.scenario.duration} s`,
    ...d.groups.map((g) => `boundary ${g.id} "${g.name}"`),
    ...d.nodes.map((n) => `${n.id} [${n.type}] "${n.name}"${n.group ? ` in ${n.group}` : ''} ${pairs(n.params, TYPES[n.type].params)}`.trim()),
    ...d.edges.map((e) => `${e.from}>${e.to} ${pairs(e.params, base)}`.trim())].join('\n').slice(0, 14000);
}
export function describeResults(s, design) {
  if (!s) return '';
  const r = (v) => (v === null || v === undefined ? '-' : Math.round(v));
  const rows = Object.entries(s.nodes).filter(([id]) => nodeOf(design, id)).sort((a, b) => b[1].peak - a[1].peak).slice(0, 25)
    .map(([id, n]) => `${id}: ${r(n.rps)} req/s, busy ${r(n.use * 100)}% (peak ${r(n.peak * 100)}%), waiting for others ${r(n.held * 100)}%, most in line ${n.mostWait}, turned away ${n.turned}, failed ${n.bad}`);
  return [`${r(s.seconds)} s, ${r(s.rps)} req/s, availability ${s.availability === null ? '-' : (s.availability * 100).toFixed(2)}%, avg ${r(s.avg)} ms, p95 ${r(s.p95)} ms, p99 ${r(s.p99)} ms`,
    `Failures: ${Object.entries(s.reasons).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`, s.bottleneck ? `Bottleneck: ${s.bottleneck.id}` : 'No bottleneck', ...rows].join('\n').slice(0, 4000);
}

/** The worst of the last health check, short: the relay takes 5000 characters in all. */
export function describeHealth(h) {
  if (!h) return '';
  const p = (v) => `${Math.floor(v * 1000) / 10}%`;
  return `\n\nHealth check, one part broken at a time, goal ${p(h.goal)}, normally ${p(h.normal.good ?? 0)}:\n${h.results.filter((r) => !r.ok || r.dead).slice(0, 12).map((r) => `${r.title}: ${p(r.good ?? 1)} answered${r.dead ? `, ${r.dead} messages lost` : ''}`).join('\n') || 'everything held'}`;
}

function readSettings(textual, specs, allowed, problems, where) {
  const out = {};
  for (const part of String(textual || '').split(/[\s,;]+/).filter(Boolean)) {
    const [k, v] = part.split('=');
    if (!Object.hasOwn(allowed, k)) { problems.push(`${where} has no setting "${k}"`); continue; }
    const value = cleanValue(specs[k], v);
    if (value === undefined) problems.push(`${where}: "${v}" is not possible for ${k}`); else out[k] = value;
  }
  return out;
}

/** Applies an answer to a copy of the design. Returns { design, changes, problems }. Problems can be sent back for another try. */
export function applyAnswer(current, a) {
  const problems = [], changes = [], fresh = a.action === 'new';
  const d = fresh ? { ...emptyDesign(String(a.title || 'New architecture').slice(0, 80)), variants: clone(current.variants), scenario: { ...clone(current.scenario), faults: [] } } : clone(current);
  const arr = (v) => (Array.isArray(v) ? v : []);
  if (a.action === 'new' || a.action === 'edit') {
    for (const r of arr(a.remove)) {
      const [from, to] = String(r).split('>').map((x) => x.trim());
      const before = d.nodes.length + d.edges.length;
      if (to) d.edges = d.edges.filter((e) => !(e.from === from && e.to === to));
      else { const n = nodeOf(d, from); if (n) changes.push(`Removed ${n.name}`); d.nodes = d.nodes.filter((x) => x.id !== from); d.edges = d.edges.filter((e) => e.from !== from && e.to !== from); d.scenario.faults = d.scenario.faults.filter((f) => f.node !== from); }
      if (before === d.nodes.length + d.edges.length) problems.push(`remove: "${r}" does not exist`);
      else if (to) changes.push(`Removed the connection ${nodeOf(d, from)?.name || from} → ${nodeOf(d, to)?.name || to}`);
    }
    const ids = new Map();
    for (const g of arr(a.groups).slice(0, LIMITS.groups)) {
      const old = d.groups.find((x) => x.id === g.id), name = String(g.name || 'Boundary').slice(0, 40);
      if (old) { old.name = name; continue; }
      const id = newId(d, g.id || name); ids.set('g:' + g.id, id); d.groups.push({ id, name, x: 0, y: 0, w: 200, h: 160 });
    }
    const added = [];
    for (const n of arr(a.nodes)) {
      const old = nodeOf(d, ids.get(n.id) || n.id);
      const group = ids.get('g:' + n.group) || (d.groups.some((g) => g.id === n.group) ? n.group : '');
      if (old) {
        const got = readSettings(n.settings, PARAMS, old.params, problems, old.id);
        for (const [k, v] of Object.entries(got)) if (old.params[k] !== v) { changes.push(`${old.name}: ${PARAMS[k].label.toLowerCase()} ${shown(PARAMS[k], old.params[k])} → ${shown(PARAMS[k], v)}`); old.params[k] = v; }
        if (n.name && n.name !== old.name) { changes.push(`Renamed ${old.name} to ${n.name}`); old.name = String(n.name).slice(0, 48); }
        if (group && group !== old.group) old.group = group;
        continue;
      }
      if (!TYPES[n.type]) { problems.push(`${n.id}: unknown type "${n.type}"`); continue; }
      if (d.nodes.length >= LIMITS.nodes) break;
      const node = makeNode(d, n.type, 0, 0, { name: String(n.name || TYPES[n.type].label).slice(0, 48), group, params: readSettings(n.settings, PARAMS, TYPES[n.type].params, problems, n.id) });
      node.id = newId(d, n.id || node.name); ids.set(n.id, node.id);
      d.nodes.push(node); added.push(node); changes.push(`Added ${node.name}`);
    }
    for (const e of arr(a.edges).slice(0, LIMITS.edges)) {
      const from = ids.get(e.from) || e.from, to = ids.get(e.to) || e.to, old = d.edges.find((x) => x.from === from && x.to === to);
      const got = readSettings(e.settings, EDGE_PARAMS, EDGE_PARAMS, problems, `${e.from}>${e.to}`), label = () => `${nodeOf(d, from).name} → ${nodeOf(d, to).name}`;
      if (old) { for (const [k, v] of Object.entries(got)) if (old.params[k] !== v) { changes.push(`${label()}: ${EDGE_PARAMS[k].label.toLowerCase()} ${shown(EDGE_PARAMS[k], old.params[k])} → ${shown(EDGE_PARAMS[k], v)}`); old.params[k] = v; } continue; }
      const why = connectProblem(d, from, to);
      if (why) { problems.push(`${e.from}>${e.to}: ${why}`); continue; }
      d.edges.push(makeEdge(d, from, to, got)); if (!fresh) changes.push(`Connected ${label()}`);
    }
    if (fresh) autoLayout(d);
    else for (const n of added) place(d, n, added);
    d.groups.forEach((g) => { if (fresh || added.some((n) => n.group === g.id)) fitGroup(d, g); });
    if (fresh) d.groups = d.groups.filter((g) => d.nodes.some((n) => n.group === g.id));
    if (fresh && !d.nodes.length) problems.push('The new architecture has no components');
  }
  for (const f of arr(a.faults)) {
    const c = cleanFault(d, { ...f, amount: f.amount || undefined });
    if (!c) { problems.push(`fault ${f.kind} on ${f.node} is not possible`); continue; }
    if (c.at >= d.scenario.duration) c.at = Math.round(d.scenario.duration / 3);
    if (d.scenario.faults.length < LIMITS.faults) { d.scenario.faults.push(c); changes.push(`Failure added: ${nodeOf(d, c.node).name}, from ${c.at} s`); }
  }
  return { design: d, changes, problems };
}
const shown = (spec, v) => (spec.options ? spec.options[v].toLowerCase() : `${v}${spec.unit ? ' ' + spec.unit : ''}`);
/** Puts a new component between the ones it is connected to. */
function place(d, n, added) {
  const around = (list) => list.map((id) => nodeOf(d, id)).filter((x) => x && (!added.includes(x) || x.x || x.y));
  const before = around(d.edges.filter((e) => e.to === n.id).map((e) => e.from)), after = around(d.edges.filter((e) => e.from === n.id).map((e) => e.to));
  const mean = (l, k) => l.reduce((s, x) => s + x[k], 0) / l.length;
  let x, y;
  if (before.length && after.length) { x = (mean(before, 'x') + mean(after, 'x')) / 2; y = (mean(before, 'y') + mean(after, 'y')) / 2; }
  else if (before.length) { x = Math.max(...before.map((b) => b.x)) + NODE_W + 100; y = mean(before, 'y'); }
  else if (after.length) { x = Math.min(...after.map((b) => b.x)) - NODE_W - 100; y = mean(after, 'y'); }
  else { x = 60; y = Math.max(0, ...d.nodes.filter((o) => o !== n).map((o) => o.y)) + 120; }
  const rest = { nodes: d.nodes.filter((o) => o !== n && (!added.includes(o) || o.x || o.y)) };
  Object.assign(n, freeSpot(rest, x, y));
}

// ---- Asking. On srath.dk the relay answers; in a preview on claude.ai, Claude answers through the page's own link to it.
let sampler;
export async function available() {
  if (ON_SITE) return 'relay';
  if (sampler === undefined) sampler = window.claude?.use ? await window.claude.use('sample') : null;
  return sampler ? 'preview' : '';
}
export async function ask({ text, design, results, history }, signal) {
  const body = { ask: text, design, results, history: history.slice(-6) };
  if (ON_SITE) {
    let r; try { r = await fetch(RELAY, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal }); } catch (e) { if (e.name === 'AbortError') throw e; throw new Error('offline'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'busy');
    return data;
  }
  const { SYSTEM, FORMAT, question } = await import('./prompt.js');
  const turns = body.history.map((h) => ({ role: h.role, content: h.text }));
  while (turns.length && turns[0].role !== 'user') turns.shift();
  const intro = `${SYSTEM}\n\nAnswer with JSON only, following this schema:\n${JSON.stringify(FORMAT.schema)}\n\n`;
  const last = { role: 'user', content: question(body) };
  const messages = turns.length ? [{ role: 'user', content: intro + turns[0].content }, ...turns.slice(1), last] : [{ role: 'user', content: intro + last.content }];
  const clean = messages.reduce((l, m) => { if (l.at(-1)?.role === m.role) l.at(-1).content += '\n\n' + m.content; else l.push({ ...m }); return l; }, []);
  return sampler.json(clean, { modelTier: 'default', cache: false, signal });
}
export const ERRORS = { 'budget day': 'My shift is over for today. I am back tomorrow, and everything else here works without me.', 'budget month': 'I am fully booked for the rest of this month. Everything else here works without me.', 'slow down': 'That was a lot of questions even for eight arms. Give me an hour.', asleep: 'Otto has gone back to his cave for now. Everything else here works without him.', offline: 'I can’t hear you. Check your connection and try again.', 'too long': 'That drawing is more than I can carry. Try a smaller one.' };
