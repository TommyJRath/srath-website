// The health check: lets the parts fail one at a time, runs the simulation for each, and measures what the senders notice.
// No page and no AI. The worker runs it, and panels.js and export.js show what it finds.
import { TYPES, FAULTS } from './components.js';
import { clone, nodeOf, isBroker, isSource, waits } from './model.js';
import { simulate } from './engine.js';

const LONGEST = 120;   // seconds; long runs are cut to this, so a check never takes for ever

/** When the failure happens: a third into the run, for a quarter of it. */
export function when(design) { const length = Math.min(LONGEST, design.scenario.duration), at = Math.round(length / 3); return { length, at, duration: Math.max(2, Math.round(length / 4)) }; }

/** The tests for a design. every: true when all instances of a part fail at once, which is rarer than losing one. */
export function tests(design) {
  const out = [], { at, duration } = when(design), used = new Set(), todo = design.nodes.filter((n) => isSource(n)).map((n) => n.id);
  while (todo.length) { const id = todo.pop(); if (used.has(id)) continue; used.add(id); for (const e of design.edges) if (e.from === id) todo.push(e.to); }
  const add = (n, kind, title, every = false, amount) => out.push({ node: n.id, title, every, fault: { node: n.id, kind, at, duration, ...(amount ? { amount } : {}) } });
  for (const n of design.nodes) {
    if (isSource(n) || !used.has(n.id)) continue;
    const copies = n.params.instances ?? 1;
    if (n.type === 'external') { add(n, 'down', `${n.name} is away`); add(n, 'slow', `${n.name} is 10 times slower`, false, 10); continue; }
    if (copies > 1) { add(n, 'instances', `${n.name} loses 1 of ${copies} instances`, false, 1); add(n, 'down', `Every instance of ${n.name} goes down`, true); } else add(n, 'down', `${n.name} goes down`);
    if (n.type === 'cache') add(n, 'coldcache', `${n.name} is emptied`);
    if (n.type === 'sql') add(n, 'slow', `${n.name} is 10 times slower`, false, 10);
  }
  return out;
}

/** What the senders noticed in some seconds of a run. */
function look(run, from, to) {
  const l = run.timeline.slice(from, to), sum = (k) => l.reduce((s, x) => s + x[k], 0), ok = sum('ok'), failed = sum('failed'), slow = l.map((x) => x.p95).filter((v) => v !== null).sort((a, b) => a - b);
  return { good: ok + failed ? ok / (ok + failed) : null, p95: slow.length ? slow[Math.floor(slow.length / 2)] : null };
}
function measure(design, test, normal, goal) {
  const { length, at, duration } = when(design), run = simulate(design, { ...design.scenario, duration: length, faults: test ? [test.fault] : [] }), end = at + duration, s = run.summary;
  const during = look(run, at, end), out = { good: during.good, p95: during.p95, all: s.availability };
  if (!test) return { ...out, turned: Object.fromEntries(Object.entries(s.nodes).map(([id, n]) => [id, n.turned])), dead: Object.fromEntries(Object.entries(s.nodes).map(([id, n]) => [id, n.dead])), stopped: s.stopped };
  // Well again: three seconds in a row at the goal, or as good as it normally is.
  const want = Math.min(goal, normal.good ?? 1) - 0.005; let back = null;
  for (let t = end; t + 2 <= length && back === null; t++) { const g = look(run, t, t + 3).good; if (g === null || g >= want) back = t - end; }
  out.back = back;
  out.spread = Object.entries(s.nodes).filter(([id, n]) => id !== test.node && n.kind !== 'source' && n.kind !== 'cron' && n.turned > (normal.turned[id] || 0) + 5).sort((a, b) => b[1].turned - a[1].turned).slice(0, 4).map(([id]) => id);
  out.waiting = Object.entries(s.nodes).filter(([, n]) => n.kind === 'broker' && n.mostWait > 50).map(([id, n]) => ({ id, most: n.mostWait, left: n.waitNow })).sort((a, b) => b.most - a.most).slice(0, 1)[0] || null;
  out.dead = Object.entries(s.nodes).reduce((sum, [id, n]) => sum + Math.max(0, n.dead - (normal.dead[id] || 0)), 0);
  return out;
}

/** Does a component choose between several receivers, so another can take over? */
const sharing = (design, n) => ['one', 'weighted', 'failover'].includes(n.params.routing) && design.edges.filter((e) => e.from === n.id).length > 1;

/** Changes that may help, as { label, set } like in review.js. Each is tried in the simulator before it is suggested. */
function remedies(design, test) {
  const n = nodeOf(design, test.node), out = [], into = design.edges.filter((e) => e.to === n.id && waits(design, e)), k = test.fault.kind, copies = n.params.instances;
  if (n.type !== 'external' && !isBroker(n) && !test.every) {
    if (k === 'down' && copies === 1 && n.type !== 'sql') out.push({ label: `Use 2 instances of ${n.name}, so one can fail`, set: [[n.id, 'instances', 2]], then: { ...test, fault: { ...test.fault, kind: 'instances', amount: 1 } } });
    if (k === 'instances') out.push({ label: `Use ${copies + 1} instances of ${n.name}`, set: [[n.id, 'instances', copies + 1]] });
  }
  const slowToSee = [...new Set(into.map((e) => e.from))].map((id) => nodeOf(design, id)).filter((c) => c.params.health > 1 && sharing(design, c));
  if (k === 'down' && slowToSee.length) out.push({ label: `Let ${slowToSee.map((c) => c.name).join(' and ')} notice after 1 s`, set: slowToSee.map((c) => [c.id, 'health', 1]) });
  const bare = into.filter((e) => e.params.breaker === 'off' && !isSource(nodeOf(design, e.from)));
  if (bare.length && ['down', 'slow'].includes(k)) out.push({ label: `Turn on the circuit breaker towards ${n.name}`, set: bare.map((e) => [e.id, 'breaker', 'on']) });
  return out;
}
export function change(design, set) { const d = clone(design); for (const [id, k, v] of set) (nodeOf(d, id) || d.edges.find((e) => e.id === id)).params[k] = v; return d; }

/** In words, when no change of a setting solves it. */
function idea(design, test) {
  const n = nodeOf(design, test.node), k = test.fault.kind;
  if (isBroker(n)) return 'Everyone who sends to it depends on it. Decide what they should do when it is away, for example go on without it.';
  if (n.type === 'external') return 'If the answer can wait, put a queue in front of it. If not, decide what to show visitors when it is away, and let the request go on without it.';
  if (k === 'coldcache') return 'What lies behind the cache can’t take all the traffic. Give it more room, or fill the cache before letting everyone in.';
  if (k === 'slow') return 'A shorter timeout frees the places sooner. A cache in front of it means fewer requests depend on it.';
  const chooser = design.edges.filter((e) => e.to === n.id).map((e) => nodeOf(design, e.from)).find((c) => ['one', 'failover'].includes(c.params.routing) && sharing(design, c));
  if (chooser && !test.every) return `Others can take over, but ${chooser.name} keeps sending requests to it until the health check notices. Shorten that time, or let the caller try once more.`;
  if (n.type === 'sql') return 'Give it a stand-in: a second database behind a load balancer set to “the first that answers”.';
  if (n.type === 'cache') return 'Everything goes through the cache. A second copy keeps it answering when one is gone.';
  if (test.every) return 'This takes a bad deployment, or a whole data centre. Copies in two places, or work that can wait in a queue, are what helps.';
  return 'Give it more instances, or let the others go on without it.';
}

/**
 * Runs everything. goal: the share of requests that must get an answer while something is broken, 0 to 1.
 * progress(done, total) is called after each run.
 */
export function check(design, goal, progress = () => {}) {
  const list = tests(design), normal = measure(design, null, null, goal); let done = 1, total = list.length + 1; progress(done, total);
  const results = list.map((test) => { const r = measure(design, test, normal, goal), ok = r.good === null || r.good >= goal; progress(++done, total); return { ...test, ...r, ok }; });
  const failing = results.filter((r) => !r.ok), plans = failing.map((r) => remedies(design, r)); total += plans.flat().length;
  failing.forEach((r, i) => {
    let best = null;
    for (const p of plans[i]) { const d = change(design, p.set), after = measure(d, p.then || r, normal, goal); progress(++done, total); if (after.good !== null && after.good > r.good + 0.01 && (!best || after.good > best.after)) best = { label: p.label, set: p.set, after: after.good }; }
    r.fix = best; if (!best || best.after < goal) r.idea = idea(design, r);
  });
  results.sort((a, b) => a.ok - b.ok || a.every - b.every || a.good - b.good);
  return { goal, normal: { good: normal.good, p95: normal.p95 }, results, ...when(design), stopped: normal.stopped };
}

/** The share of requests, never rounded up to something it was not. */
export const share = (v) => (v === null ? '–' : v === 1 ? '100%' : `${(Math.floor(v * 1000) / 10).toFixed(1)}%`);
const time = (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const names = (design, ids) => ids.map((id) => nodeOf(design, id)?.name).filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
/** Nobody in front noticed, but work was lost or is still waiting. */
export const quietLoss = (r) => r.ok && (r.dead > 0 || (r.waiting && r.waiting.left > 50));
/** What happened in one test, in words. */
export function story(design, r, normal) {
  const out = [];
  if (!r.ok) out.push(r.good === 0 ? 'No requests got an answer while it lasted.' : `${share(r.good)} of the requests got an answer while it lasted.`);
  if (!r.ok && r.spread.length) out.push(`It also filled up ${names(design, r.spread)}.`);
  if (r.good > 0.5 && r.p95 !== null && normal.p95 !== null && r.p95 > normal.p95 * 1.5 && r.p95 > normal.p95 + 50) out.push(`The slowest 5% took at least ${time(r.p95)}. Normally it is ${time(normal.p95)}.`);
  if (r.waiting) out.push(`Up to ${r.waiting.most.toLocaleString('en')} messages waited in ${nodeOf(design, r.waiting.id)?.name}${r.waiting.left > 50 ? `, and ${r.waiting.left.toLocaleString('en')} were still there at the end` : r.waiting.left <= 5 ? ', and it caught up' : ''}.`);
  if (r.dead) out.push(`${r.dead.toLocaleString('en')} ${r.dead === 1 ? 'message was' : 'messages were'} given up after too many attempts, so that work was never done.`);
  if (!r.ok && r.back === null) out.push('It had not recovered when the run ended.'); else if (!r.ok && r.back >= 2) out.push(`It took ${r.back} s to recover afterwards.`);
  return out.join(' ');
}
