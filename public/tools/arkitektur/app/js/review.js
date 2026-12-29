// Looks for weak spots in a design by reading the model. No simulation and no AI: rules a reviewer would use.
import { TYPES } from './components.js';
import { highest, average } from './traffic.js';
import { nodeOf, isBroker, isSource, waits } from './model.js';

const ms = (v) => (v >= 10000 ? `${+(v / 1000).toFixed(0)} s` : v >= 1000 ? `${+(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);

/** How many requests a second reach each component when nothing fails, worked out along the connections. times() says how many times the usual traffic a sender is counted with. */
export function expectedLoad(design, traffic = design.scenario.traffic, times = () => 1) {
  const load = new Map(design.nodes.map((n) => [n.id, 0])), order = [], seen = new Set();
  const visit = (id) => { if (seen.has(id)) return; seen.add(id); for (const e of design.edges) if (e.from === id) visit(e.to); order.unshift(id); };
  design.nodes.forEach((n) => visit(n.id));
  for (const id of order) {
    const n = nodeOf(design, id), out = design.edges.filter((e) => e.from === id), p = n.params;
    if (p.rps !== undefined) load.set(id, p.rps * traffic * times(p));
    if (p.every !== undefined) load.set(id, p.burst / p.every);
    let rate = load.get(id); if (p.hitRate !== undefined) rate *= 1 - p.hitRate / 100;
    const shares = out.reduce((s, e) => s + e.params.share, 0);
    out.forEach((e, i) => {
      let f;
      if (isBroker(n)) f = TYPES[n.type].fanout ? 1 : 1 / out.length;
      else if (p.routing === 'one') f = 1 / out.length;
      else if (p.routing === 'weighted') f = shares ? e.params.share / shares : 0;
      else if (p.routing === 'failover') f = i === 0 ? 1 : 0;
      else f = e.params.share / 100 * e.params.calls;
      load.set(e.to, load.get(e.to) + rate * f);
    });
  }
  return load;
}

/** Average time a component takes to answer, including the components it waits for, when nothing is busy. */
export function quietTime(design, id, memo = new Map()) {
  if (memo.has(id)) return memo.get(id);
  const n = nodeOf(design, id), p = n.params;
  let t = p.latency || 0;
  if (!isBroker(n)) {
    const out = design.edges.filter((e) => e.from === id), shares = out.reduce((s, e) => s + e.params.share, 0) || 1;
    const each = out.map((e) => ({ e, t: e.params.mode === 'async' && !isBroker(nodeOf(design, e.to)) ? 0 : 2 * e.params.network + quietTime(design, e.to, memo) }));
    let sum = 0;
    if (p.routing === 'one') sum = each.reduce((s, x) => s + x.t, 0) / (each.length || 1);
    else if (p.routing === 'weighted') sum = each.reduce((s, x) => s + x.t * x.e.params.share / shares, 0);
    else if (p.routing === 'failover') sum = each[0]?.t || 0;
    else if (p.routing === 'parallel') sum = Math.max(0, ...each.map((x) => x.t));
    else sum = each.reduce((s, x) => s + x.t * x.e.params.calls * x.e.params.share / 100, 0);
    t += sum * (p.hitRate !== undefined ? 1 - p.hitRate / 100 : 1);
  }
  memo.set(id, t);
  return t;
}

/** Requests a second a component can handle, counting the time it waits for others. */
export function capacityOf(design, id) {
  const n = nodeOf(design, id), p = n.params;
  if (p.concurrency === undefined) return Infinity;
  const time = quietTime(design, id), byPlaces = time > 0 ? p.instances * p.concurrency * 1000 / time : Infinity;
  return Math.min(byPlaces, p.throughput > 0 ? p.throughput * p.instances : Infinity);
}

/** Returns findings: { level: 'high' | 'medium' | 'low', nodes, edges, title, text, fix? }. fix is a change the page can make. */
export function review(design) {
  const out = [], add = (level, title, text, where = {}, fix) => out.push({ level, title, text, nodes: where.nodes || [], edges: where.edges || [], fix });
  const { nodes, edges } = design;
  if (!nodes.length) return out;
  const top = expectedLoad(design, undefined, highest), mean = expectedLoad(design, undefined, average), sources = nodes.filter((n) => TYPES[n.type].behaviour === 'source');
  if (!sources.length) add('high', 'Nothing sends requests', 'Add Clients and connect them, so there is traffic to simulate.');
  const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
  for (const n of nodes) if (!linked.has(n.id) && nodes.length > 1) add('low', `${n.name} is not connected`, 'It takes no part in the simulation.', { nodes: [n.id] });

  // Behind a queue, the peaks are evened out.
  const direct = new Set(nodes.filter(isSource).map((n) => n.id));
  for (const id of direct) for (const e of edges) if (e.from === id && !isBroker(nodeOf(design, id))) direct.add(e.to);
  const uneven = sources.some((s) => highest(s.params) > 1);

  for (const n of nodes) {
    const p = n.params, r = (direct.has(n.id) ? top : mean).get(n.id);
    if (p.instances !== undefined && r > 0) {
      const cap = capacityOf(design, n.id);
      if (Number.isFinite(cap) && r > cap * 0.75) {
        const need = Math.ceil(r / (cap / p.instances) / 0.6);
        add(r > cap ? 'high' : 'medium', r > cap ? `${n.name} can’t keep up` : `${n.name} has little room to spare`,
          `About ${Math.round(r)} requests a second reach it${!uneven ? '' : direct.has(n.id) ? ' when the traffic is highest' : ' on average'}, and it can handle about ${Math.round(cap)} when nothing goes wrong.`, { nodes: [n.id] },
          n.type === 'external' || n.type === 'sql' ? undefined : { label: `Use ${need} instances`, set: [[n.id, 'instances', need]] });
      }
    }
    if (isBroker(n)) {
      const to = edges.filter((e) => e.from === n.id);
      if (!to.length) add('high', `Nobody reads from ${n.name}`, 'Its messages pile up until it is full. Connect it to a worker.', { nodes: [n.id] });
    }
  }

  // Single points of failure: one instance, on the way from a client, with no other way round.
  const reached = new Set(sources.map((n) => n.id));
  for (let i = 0, size = -1; i < nodes.length && size !== reached.size; i++) { size = reached.size; for (const e of edges) if (reached.has(e.from) && waits(design, e) && e.params.optional === 'no') reached.add(e.to); }
  for (const n of nodes) {
    if (!reached.has(n.id) || isSource(n) || isBroker(n) || n.type === 'external' || !(n.params.instances === 1)) continue;
    const into = edges.filter((e) => e.to === n.id);
    const needed = into.some((e) => {
      const from = nodeOf(design, e.from), siblings = edges.filter((x) => x.from === e.from).length;
      return waits(design, e) && e.params.optional === 'no' && !(siblings > 1 && ['one', 'weighted', 'failover'].includes(from.params.routing));
    });
    if (needed) {
      const db = n.type === 'sql';
      add(db ? 'medium' : 'high', `${n.name} is a single point of failure`, db ? 'There is one copy. If it stops, everything that needs it fails. A second database behind a load balancer set to “the first that answers” gives it a stand-in.' : 'There is one instance. If it stops, everything that needs it fails.', { nodes: [n.id] },
        db ? undefined : { label: 'Use 2 instances', set: [[n.id, 'instances', 2]] });
    }
  }

  const time = new Map(); const quiet = (id) => quietTime(design, id, time);
  for (const e of edges) {
    const a = nodeOf(design, e.from), b = nodeOf(design, e.to), p = e.params, at = { edges: [e.id], nodes: [e.from, e.to] };
    if (isBroker(a)) { if (p.timeout > 0 && p.timeout < 3 * quiet(b.id)) add('medium', `${a.name} may hand out the same message twice`, `${b.name} needs about ${ms(quiet(b.id))}, and the message is handed out again after ${ms(p.timeout)}.`, at, { label: `Set the timeout to ${ms(niceUp(10 * quiet(b.id)))}`, set: [[e.id, 'timeout', niceUp(10 * quiet(b.id))]] }); continue; }
    if (!waits(design, e)) continue;
    const need = quiet(b.id);
    if (p.timeout === 0) add('high', `${a.name} waits for ever on ${b.name}`, 'Without a timeout, one slow component fills up everything in front of it.', at, { label: `Set the timeout to ${ms(niceUp(Math.max(500, 5 * need)))}`, set: [[e.id, 'timeout', niceUp(Math.max(500, 5 * need))]] });
    else if (p.timeout < 2 * need) add('high', `${a.name} gives up on ${b.name} too soon`, `${b.name} normally needs about ${ms(need)}, and the timeout is ${ms(p.timeout)}. Many good answers will come too late.`, at, { label: `Set the timeout to ${ms(niceUp(4 * need))}`, set: [[e.id, 'timeout', niceUp(4 * need)]] });
    // Inner calls that may take longer than the outer one waits.
    const worst = p.timeout * (p.retries + 1);
    for (const o of edges.filter((x) => x.to === a.id && waits(design, x) && x.params.timeout > 0)) {
      if (worst > o.params.timeout && !isSource(nodeOf(design, o.from))) { add('medium', `${nodeOf(design, o.from).name} stops waiting before ${a.name} does`, `${a.name} may spend ${ms(worst)} on ${b.name}, but its own caller gives up after ${ms(o.params.timeout)}. The rest of that work is wasted.`, { edges: [o.id, e.id], nodes: [a.id] }); break; }
    }
    if (p.retries > 0 && p.strategy === 'fixed') add('medium', `Retries from ${a.name} come at a fixed pace`, 'After an outage, everyone tries again at the same moment. Growing pauses with some randomness spread them out.', at, { label: 'Let the pause grow', set: [[e.id, 'strategy', 'exponential']] });
    if (p.retries > 3) add('medium', `${a.name} retries ${b.name} ${p.retries} times`, `When ${b.name} struggles, it gets up to ${p.retries + 1} times the calls.`, at, { label: 'Use 2 retries', set: [[e.id, 'retries', 2]] });
    if (b.type === 'external' && p.breaker === 'off') add('medium', `${a.name} has no circuit breaker towards ${b.name}`, 'Someone else runs it, so it will have bad days. A circuit breaker keeps them from filling your own services.', at, { label: 'Turn it on', set: [[e.id, 'breaker', 'on']] });
  }

  // Retries on several levels multiply.
  const stack = (id, times, path) => {
    for (const e of edges.filter((x) => x.from === id && waits(design, x))) {
      const t = times * (e.params.retries + 1), way = e.params.retries ? [...path, e] : path;
      if (way.length > 1 && t >= 6 && e.params.retries) return { t, way };
      const deeper = stack(e.to, t, way); if (deeper) return deeper;
    }
    return null;
  };
  for (const s of sources) { const f = stack(s.id, 1, []); if (f) { add('high', 'Retries multiply', `Retries on ${f.way.length} levels can turn one request into ${f.t} calls to ${nodeOf(design, f.way.at(-1).to).name}, just when it is struggling. Retry in one place only.`, { edges: f.way.map((e) => e.id) }, { label: 'Keep only the last level', set: f.way.slice(0, -1).map((e) => [e.id, 'retries', 0]) }); break; } }

  // Long chains of components that wait for each other.
  const chain = (id) => { const next = edges.filter((e) => e.from === id && waits(design, e) && nodeOf(design, id).params.hitRate === undefined).map((e) => chain(e.to)); return [id, ...(next.sort((a, b) => b.length - a.length)[0] || [])]; };
  for (const s of sources) {
    const c = chain(s.id).slice(1).filter((id) => nodeOf(design, id).type !== 'lb');
    if (c.length >= 5) { const each = 0.999; add('low', `${c.length} components in a row wait for each other`, `If each works ${each * 100}% of the time, the whole chain works ${(each ** c.length * 100).toFixed(1)}%. Work that can wait could go through a queue.`, { nodes: c }); break; }
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
function niceUp(v) { const p = 10 ** Math.floor(Math.log10(Math.max(1, v))); for (const m of [1, 2, 3, 5, 10]) if (m * p >= v) return m * p; return v; }

/** Tests worth running on this design, made from its own components. */
export function suggestFaults(design) {
  const load = expectedLoad(design), mid = Math.round(design.scenario.duration / 3), len = Math.max(5, Math.round(design.scenario.duration / 4)), out = [];
  const by = (f) => design.nodes.filter((n) => load.get(n.id) > 0 && f(n)).sort((a, b) => load.get(b.id) - load.get(a.id))[0];
  const add = (title, text, node, kind, amount) => node && out.push({ title, text, fault: { node: node.id, kind, at: mid, duration: len, ...(amount ? { amount } : {}) } });
  const db = by((n) => ['sql', 'nosql'].includes(n.type)), ext = by((n) => n.type === 'external'), behind = (n) => Math.max(0, ...design.edges.filter((e) => e.from === n.id).map((e) => load.get(n.id) / capacityOf(design, e.to))),
    cache = design.nodes.filter((n) => n.type === 'cache' && load.get(n.id) > 0).sort((a, b) => behind(b) - behind(a))[0], client = by((n) => n.type === 'client');
  const svc = by((n) => ['service', 'webapp'].includes(n.type)), worker = by((n) => n.type === 'worker');
  add(`${ext?.name} gets slow`, 'Does waiting for it fill up your own services?', ext, 'slow', 20);
  add(`${db?.name} gets slow`, 'A heavy query, a backup or a missing index.', db, 'slow', 20);
  add(`${db?.name} goes down`, 'What still works without it, and how fast does it recover?', db, 'down');
  add(`${cache?.name} is emptied`, 'Can what lies behind it take all the traffic?', cache, 'coldcache');
  add('Three times the traffic', 'A campaign, or everyone at once.', client, 'surge', 3);
  add(`${worker?.name} stops`, 'Do the messages wait safely, and how long to catch up?', worker, 'down');
  if (svc && svc.params.instances > 1) add(`${svc.name} loses half its instances`, 'A bad deployment, or one data centre gone.', svc, 'instances', Math.floor(svc.params.instances / 2));
  else add(`${svc?.name} goes down`, 'It has one instance.', svc, 'down');
  return out;
}
