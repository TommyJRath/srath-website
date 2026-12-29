// What the panel on the right shows. Each function turns state into HTML; app.js handles the clicks and changes.
import { TYPES, PARAMS, EDGE_PARAMS, FAULTS, faultsFor } from './components.js';
import { nodeOf, isBroker, isSource, connectProblem, edgeDefaults } from './model.js';
import { esc, CATEGORY_COLOURS } from './canvas.js';
import { review, suggestFaults, expectedLoad, capacityOf } from './review.js';
import { factor, highest, STRETCHED } from './traffic.js';
import { share, story, quietLoss } from './health.js';
import { otto, remark } from './mascot.js';
import { lineChart } from './charts.js';

export const ms = (v) => (v === null || v === undefined ? '–' : v >= 9950 ? `${(v / 1000).toFixed(0)} s` : v >= 999.5 ? `${(v / 1000).toFixed(1)} s` : v >= 10 || v === 0 ? `${v.toFixed(0)} ms` : `${v.toFixed(1)} ms`);
export const whole = (v) => (v === null || v === undefined ? '–' : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e5 ? `${Math.round(v / 1000)}k` : Math.round(v).toLocaleString('en'));
export const pct = (v, d = 0) => (v === null || v === undefined ? '–' : `${(v * 100).toFixed(d)}%`);
/** Availability is never rounded up to 100% when something failed. */
export const avail = (v) => (v === null || v === undefined ? '–' : v === 1 ? '100%' : `${(Math.floor(v * 10000) / 100).toFixed(2)}%`);
const rate = (v) => (v >= 100 ? whole(v) : v.toFixed(1));
export const icon = (type) => `<span class="ico" style="--k:${CATEGORY_COLOURS[TYPES[type].category]}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${TYPES[type].icon}"/></svg></span>`;
const REASONS = { down: 'component was off', overloaded: 'turned away, no room', timeout: 'timed out', error: 'returned an error', breaker: 'stopped by a circuit breaker', 'queue full': 'queue was full', loop: 'called in circles' };

const options = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('');
function field(key, spec, value, owner) {
  const id = `f-${owner}-${key}`;
  if (spec.options) return `<div class="f wide"><label for="${id}">${spec.label}</label><select id="${id}" data-set="${key}" data-owner="${owner}">${options(spec.options, value)}</select>${spec.help ? `<p class="help">${spec.help}</p>` : ''}</div>`;
  return `<div class="f"><label for="${id}">${spec.label}${spec.per ? `<small>${spec.per}</small>` : ''}</label><span class="unit" style="--u:${(spec.unit || '').length}"><input id="${id}" type="number" inputmode="decimal" min="${spec.min}" max="${spec.max}" step="${spec.int ? 1 : 'any'}" value="${value}" data-set="${key}" data-owner="${owner}">${spec.unit ? `<span>${spec.unit}</span>` : ''}</span>${spec.help ? `<p class="help">${spec.help}</p>` : ''}</div>`;
}
/** A small curve of the traffic from one sender through the run. */
function curve(p, sc) {
  const top = highest(p), n = 96, at = (i) => factor(p.pattern, i / n * sc.duration, sc.duration, p.peak), line = Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${(i / n * 300).toFixed(1)} ${(58 - at(i) / top * 52).toFixed(1)}`).join('');
  const usual = p.rps * sc.traffic; return `<figure class="curve"><svg viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true"><path class="fill" d="${line}L300 60L0 60Z"/><path d="${line}"/></svg><figcaption>${Object.hasOwn(STRETCHED, p.pattern) ? `Usually ${rate(usual)} a second, ${rate(usual * top)} at most. Stretched over the run of ${sc.duration} s.` : `Up to ${rate(usual * top)} a second.`}</figcaption></figure>`;
}
/** Every client at once, when nothing is selected. */
function shapeOfAll(d) {
  const list = d.nodes.filter((n) => n.params.pattern !== undefined); if (!list.length) return '';
  const p = list[0].params, same = list.every((n) => n.params.pattern === p.pattern && n.params.peak === p.peak);
  return `<div class="f wide"><label for="f-all-pattern">${PARAMS.pattern.label}</label><select id="f-all-pattern" data-all="pattern">${same ? '' : '<option value="" selected>Different for each</option>'}${options(PARAMS.pattern.options, same ? p.pattern : '')}</select></div>${same && Object.hasOwn(STRETCHED, p.pattern) ? field('peak', PARAMS.peak, p.peak, 'all').replace(/data-set="peak" data-owner="all"/, 'data-all="peak"') : ''}${same && p.pattern !== 'steady' && list.length === 1 ? curve(p, d.scenario) : ''}`;
}
const link = (d, e, other) => `<li><button type="button" data-act="select" data-id="${esc(e.id)}">${esc(nodeOf(d, other).name)}</button><button type="button" class="x" data-act="delete" data-id="${esc(e.id)}" aria-label="Remove the connection with ${esc(nodeOf(d, other).name)}">×</button></li>`;

export function settings(S) {
  const { d } = S, ids = S.selection;
  if (ids.length > 1) return `<section><h2>${ids.length} selected</h2><p class="soft">Drag one of them to move them all.</p><div class="row" style="margin-top:12px"><button type="button" data-act="bound">Put a boundary around them</button><button type="button" data-act="duplicate">Duplicate</button><button type="button" data-act="delete">Delete</button></div></section>`;
  const n = nodeOf(d, ids[0]), e = d.edges.find((x) => x.id === ids[0]), g = d.groups.find((x) => x.id === ids[0]);
  if (n) {
    const t = TYPES[n.type], out = d.edges.filter((x) => x.from === n.id), into = d.edges.filter((x) => x.to === n.id), to = d.nodes.filter((x) => !connectProblem(d, n.id, x.id));
    const load = expectedLoad(d).get(n.id), cap = capacityOf(d, n.id);
    return `<section><div class="head">${icon(n.type)}<div><input id="f-name" value="${esc(n.name)}" maxlength="48" data-name="${esc(n.id)}" aria-label="Name"><small>${t.label}. ${t.about}.</small></div></div>
${Object.keys(n.params).filter((k) => !(k === 'peak' && !Object.hasOwn(STRETCHED, n.params.pattern)) && !(['routing', 'health'].includes(k) && out.length < 2) && !(k === 'health' && !['one', 'weighted', 'failover'].includes(n.params.routing))).map((k) => field(k, PARAMS[k], n.params[k], n.id)).join('')}${n.params.pattern && n.params.pattern !== 'steady' ? curve(n.params, d.scenario) : ''}
${Number.isFinite(cap) && load > 0 ? `<p class="soft" style="margin-top:8px">On paper: about ${rate(load)} requests a second reach it, and it can handle about ${rate(cap)}.</p>` : ''}
${d.groups.length ? `<div class="f wide"><label for="f-group">Boundary</label><select id="f-group" data-group="${esc(n.id)}"><option value="">None</option>${d.groups.map((x) => `<option value="${esc(x.id)}"${x.id === n.group ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>` : ''}</section>
<section><h2>Connections</h2>${into.length ? `<h3 class="soft">Called by</h3><ul class="lines">${into.map((x) => link(d, x, x.from)).join('')}</ul>` : ''}${out.length ? `<h3 class="soft" style="margin-top:8px">${isBroker(n) ? 'Hands messages to' : 'Calls'}</h3><ul class="lines">${out.map((x) => link(d, x, x.to)).join('')}</ul>` : ''}
${to.length ? `<div class="f wide" style="margin-top:8px"><label for="f-connect">Connect it to</label><select id="f-connect" data-connect="${esc(n.id)}"><option value="">Choose…</option>${to.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></div>` : ''}</section>
<section><h2>Try something now</h2><p class="soft">${S.sim.status === 'running' || S.sim.status === 'paused' ? 'Each lasts 10 simulated seconds.' : 'Press Run first. Each lasts 10 simulated seconds.'}</p><div class="row" style="margin-top:8px">${faultsFor(n.type).map((k) => `<button type="button" data-act="now" data-kind="${k}" data-id="${esc(n.id)}"${S.sim.status === 'running' || S.sim.status === 'paused' ? '' : ' disabled'}>${FAULTS[k].label}${FAULTS[k].amount && k !== 'instances' && k !== 'errors' ? ` ×${FAULTS[k].amount.def}` : ''}</button>`).join('')}</div></section>
<section><div class="row"><button type="button" data-act="duplicate">Duplicate</button><button type="button" data-act="delete">Delete</button></div></section>`;
  }
  if (e) {
    const a = nodeOf(d, e.from), b = nodeOf(d, e.to), siblings = d.edges.filter((x) => x.from === a.id).length, how = siblings > 1 ? a.params.routing : 'sequence';
    let keys = Object.keys(e.params);
    if (isBroker(a)) keys = ['network', 'timeout', 'backoff']; else if (isBroker(b)) keys = keys.filter((k) => k !== 'mode');
    if (['one', 'failover'].includes(how)) keys = keys.filter((k) => !['share', 'calls'].includes(k)); if (how === 'weighted') keys = keys.filter((k) => k !== 'calls');
    const spec = (k) => (isBroker(a) && k === 'timeout' ? { ...EDGE_PARAMS.timeout, label: 'Handed out again after', help: 'If the receiver has not finished by then, the message is tried again. 0 means never.' } : isBroker(a) ? { ...EDGE_PARAMS[k], help: k === 'backoff' ? `It doubles each time. After ${a.params.attempts} attempts the message goes to the dead letters.` : '' } : EDGE_PARAMS[k]);
    return `<section><h2>${esc(a.name)} → ${esc(b.name)}</h2><p class="soft">${isBroker(a) ? 'Messages are handed on when the receiver has room.' : isBroker(b) ? 'Waits only until the message is stored.' : 'What happens on each call.'}</p>${keys.map((k) => field(k, spec(k), e.params[k], e.id)).join('')}</section>
<section><div class="row"><button type="button" data-act="insert" data-id="${esc(e.id)}">Put a component in between</button><button type="button" data-act="delete">Delete</button></div></section>`;
  }
  if (g) return `<section><h2>Boundary</h2><div class="f wide"><label for="f-name">Name</label><input id="f-name" value="${esc(g.name)}" maxlength="40" data-name="${esc(g.id)}"></div><p class="soft" style="margin:8px 0 12px">Drop components inside it and they move along. It changes nothing in the simulation.</p><div class="row"><button type="button" data-act="delete">Remove the boundary</button></div></section>`;
  return `<section><h2>About this architecture</h2><textarea id="f-notes" rows="12" data-notes aria-label="Notes" placeholder="What is it for? What do you want to find out?">${esc(d.notes)}</textarea></section>
<section><h2>Traffic in</h2>${d.nodes.filter(isSource).map((n) => field(n.params.rps !== undefined ? 'rps' : 'burst', { ...PARAMS[n.params.rps !== undefined ? 'rps' : 'burst'], label: esc(n.name), unit: n.params.rps !== undefined ? '/s' : 'jobs', help: '' }, n.params.rps ?? n.params.burst, n.id)).join('') || '<p class="soft">Nothing sends requests yet. Add Clients.</p>'}${shapeOfAll(d)}</section>
<section><h2>Getting around</h2><p class="soft">Click a component or a line to change it. Drag from the + on a component to connect it. In 3D, drag the ground to turn the drawing and up or down to tilt it, drag with the right mouse button to move it, and double-click the ground to turn it back. In the flat view, drag the background to move. Scroll to zoom, and hold Shift to select several. Ctrl+Z undoes, Delete deletes, Space runs and pauses.</p></section>`;
}

const host = (S, important) => { const [mood, text] = remark(S, important); return `<div class="host">${otto(mood, 78)}<p>${esc(text)}</p></div>`; };

// ---- Results
export function results(S) {
  const { sim } = S;
  if (sim.status === 'idle' || !sim.seconds.length) return `<section><h2>No results yet</h2><p>Press Run and watch the figures here while the requests move through the drawing.</p><p style="margin-top:12px"><button type="button" class="main" data-act="run">Run</button></p></section>`;
  const s = sim.summary, live = !s || sim.status === 'running', r = sim.recent, sn = sim.snap;
  const v = live ? { rps: r.rps, avg: r.avg, p95: r.p95, p99: r.p99, ok: sn.ok, failed: sn.failed, good: sn.ok + sn.failed ? sn.ok / (sn.ok + sn.failed) : null } : { rps: s.rps, avg: s.avg, p95: s.p95, p99: s.p99, ok: s.ok, failed: s.failed, good: s.availability };
  let hit = 0, miss = 0; for (const x of sim.seconds) for (const n of Object.values(x.nodes)) { hit += n.hit; miss += n.miss; }
  const tile = (k, x, bad) => `<div><dt>${k}</dt><dd${bad ? ' class="alarm"' : ''}>${x}</dd></div>`;
  return `<section>${live ? host(S) : ''}<h2>${live ? 'Right now' : 'The whole run'}</h2>${live ? '<p class="soft" style="margin:-4px 0 8px">Rates and times cover the last 5 seconds, counts the whole run.</p>' : ''}<dl class="tiles">${tile('Requests/s', rate(v.rps))}${tile('Average', ms(v.avg))}${tile('P95', ms(v.p95))}${tile('P99', ms(v.p99))}${tile('Answered', whole(v.ok))}${tile('Failed', whole(v.failed), v.failed > 0)}${tile('Available', avail(v.good), v.good !== null && v.good < 0.99)}${tile('Cache hits', hit + miss ? pct(hit / (hit + miss)) : '–')}</dl>${sim.lag ? '<p class="soft" style="margin-top:8px">There is so much going on that the simulation runs slower than the speed you chose.</p>' : ''}</section>
${!live ? `<section>${verdict(S)}</section>` : ''}
<section><div class="chart" id="c-req"></div><div class="chart" id="c-ms"></div><div class="chart" id="c-wait"></div><p class="soft" style="margin-top:6px">${sim.bands.length ? 'Shaded: a failure you planned. ' : ''}Response times are of answered requests.</p></section>
<section><h2>Components</h2>${componentTable(S)}<p class="soft" style="margin-top:8px">The paler part of a bar is places taken up by waiting for others.</p></section>
${!live ? traces(s) : ''}`;
}
function verdict({ sim, d }) {
  const s = sim.summary, b = s.bottleneck, name = (id) => `<button type="button" class="quiet" data-act="show" data-ids="${esc(id)}">${esc(s.nodes[id].name)}</button>`;
  const why = Object.entries(s.reasons).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${whole(v)} ${REASONS[k] || k}`).join(', ');
  let t = s.stopped ? `<b>The run was stopped.</b> ${esc(s.stopped)}` : !b ? 'No component came close to its limit.' : b.via.length ? `${name(b.via[0])} filled up, but mostly with waiting. The cause is ${name(b.id)}${b.full >= 0.6 ? `, which reached ${pct(b.full)}` : ', which answers slowly'}.` : `The bottleneck is ${name(b.id)}. It reached ${pct(b.full)} of what it can handle.`;
  if (s.failed) t += ` Failed requests: ${why}.`;
  const dead = Object.values(s.nodes).reduce((a, n) => a + n.dead, 0), left = Object.entries(s.nodes).filter(([, n]) => n.kind === 'broker' && n.waitNow > 20).map(([id, n]) => `${name(id)} still holds ${whole(n.waitNow)} messages`);
  if (left.length) t += ` ${left.join(', ')}.`; if (dead) t += ` ${whole(dead)} messages ended as dead letters.`;
  return `<div class="host">${otto(s.stopped || (s.failed && s.availability < 0.995) ? 'bad' : b ? 'busy' : 'good', 78)}<p>${t}</p></div>`;
}
function componentTable({ sim, d }) {
  const s = sim.summary, live = sim.status === 'running' || !s, last = sim.seconds.at(-1);
  const rows = d.nodes.filter((n) => !isSource(n)).map((n) => { const a = s && !live ? s.nodes[n.id] : null, l = last?.nodes[n.id], sn = sim.snap?.nodes[n.id]; if (!l) return null; const broker = isBroker(n);
    return { n, broker, use: a ? a.use : l.use, held: a ? a.held : sn?.held || 0, peak: a?.peak, wait: a ? a.mostWait : sn?.wait || 0, bad: a ? a.bad : l.bad }; }).filter(Boolean).sort((x, y) => (y.peak ?? y.use) - (x.peak ?? x.use));
  return `<table><thead><tr><th>${live ? 'Busy, last second' : 'Busy, on average'}</th><th class="n">${live ? '' : 'Peak'}</th><th class="n">${live ? 'Waiting' : 'Most waiting'}</th><th class="n">Failed</th></tr></thead><tbody>${rows.map((r) => { const held = Math.min(r.held, r.use), own = r.use - held; return `<tr><td><button type="button" class="quiet" data-act="select" data-id="${esc(r.n.id)}">${esc(r.n.name)}</button>${r.broker ? '' : ` <span class="soft">${pct(r.use)}</span><div class="meter" style="--m:var(--${(r.peak ?? r.use) > 0.95 ? 'bad' : (r.peak ?? r.use) > 0.7 ? 'warn' : 'ok'})"><i style="width:${own * 100}%"></i><i class="held" style="width:${held * 100}%"></i></div>`}</td><td class="n">${r.broker || live ? '' : pct(r.peak)}</td><td class="n">${whole(r.wait)}</td><td class="n">${whole(r.bad)}</td></tr>`; }).join('')}</tbody></table>`;
}
function traces(s) {
  const one = (t, title) => { if (!t) return ''; const all = Math.max(1, t.ms), max = 14; return `<h3 style="margin-top:14px">${title}: ${ms(t.ms)}${t.why ? `, ${REASONS[t.why] || t.why}` : ''}</h3><div class="fall">${t.spans.slice(1, max + 1).map((x) => `<span style="padding-left:${Math.min(5, x.depth - 1) * 8}px" title="${esc(x.name)}">${esc(x.name)}${x.retry ? ` (retry ${x.retry})` : ''}</span><div><i${x.ok ? '' : ' class="bad"'} style="left:${Math.min(99, x.t0 / all * 100)}%;width:${Math.max(0.5, Math.min(100 - x.t0 / all * 100, (x.t1 - x.t0) / all * 100))}%"></i></div><b>${ms(x.t1 - x.t0)}</b>`).join('')}</div>${t.spans.length > max + 1 ? `<p class="soft">and ${t.spans.length - max - 1} more calls</p>` : ''}`; };
  const T = s.traces; if (!T.typical && !T.failed) return '';
  return `<section><h2>Follow one request</h2><p class="soft">Each bar is a call, from start to answer.</p>${one(T.typical, 'An ordinary one')}${T.slow && T.slow.ms > 1.5 * (T.typical?.ms || 0) ? one(T.slow, 'A slow one') : ''}${one(T.failed, 'One that failed')}</section>`;
}
const lineColours = new Map();
export function drawCharts(S) {
  const { sim, d } = S, el = (id) => document.getElementById(id); if (!el('c-req') || !sim.seconds.length) return;
  const t = sim.seconds, base = { seconds: sim.duration, bands: sim.bands };
  const put = (id, o) => { const e = el(id); if (sim.status === 'running' && e.matches(':hover') && e.innerHTML) return; lineChart(e, { ...base, ...o }); };
  put('c-req', { title: 'Requests per second', unit: whole, series: [{ name: 'Answered', colour: 'var(--s1)', values: t.map((x) => x.ok) }, { name: 'Failed', colour: 'var(--bad)', values: t.map((x) => x.failed) }] });
  put('c-ms', { title: 'Response time', unit: ms, series: [{ name: 'Average', colour: 'var(--a1)', values: t.map((x) => x.avg) }, { name: 'P95', colour: 'var(--a2)', values: t.map((x) => x.p95) }, { name: 'P99', colour: 'var(--a3)', values: t.map((x) => x.p99) }] });
  // The three longest lines. A component keeps its colour for as long as this run is shown.
  const most = d.nodes.filter((n) => !isSource(n)).map((n) => ({ n, m: Math.max(0, ...t.map((x) => x.nodes[n.id]?.wait || 0)) })).filter((x) => x.m >= 1).sort((a, b) => b.m - a.m).slice(0, 3);
  if (sim.seconds.length < 3) lineColours.clear();
  for (const x of most) if (!lineColours.has(x.n.id) ) { const used = new Set(most.map((y) => lineColours.get(y.n.id))); lineColours.set(x.n.id, ['var(--s1)', 'var(--s2)', 'var(--s3)'].find((c) => !used.has(c)) || 'var(--s1)'); }
  if (most.length) put('c-wait', { title: most.length === 1 ? `Waiting at ${most[0].n.name}` : 'Waiting in line', unit: whole, series: most.map((x) => ({ name: x.n.name, colour: lineColours.get(x.n.id), values: t.map((q) => q.nodes[x.n.id]?.wait ?? null) })) }); else el('c-wait').innerHTML = '';
}

// ---- Failures
function health(S) {
  const { d } = S, h = S.health, run = S.checking, r = h?.report, old = h && h.key !== S.healthKey(d);
  const top = `<section><h2>Health check</h2><p class="soft">Breaks one part at a time, and measures how many requests still get an answer meanwhile. Failures you have planned below are left out.</p>
<div class="f" style="margin-top:6px"><label for="f-goal">Must still get an answer</label><span class="unit" style="--u:1"><input id="f-goal" type="number" min="1" max="100" step="any" value="${d.scenario.goal}" data-scenario="goal"><span>%</span></span></div>
<div class="row" style="margin-top:10px">${run ? `<progress max="${run.total}" value="${run.done}" aria-label="Health check"></progress><span class="soft">${run.done} of ${run.total}</span><button type="button" data-act="stopcheck">Stop</button>` : `<button type="button" class="${r && !old ? '' : 'main'}" data-act="check">${r ? 'Check again' : 'Run the health check'}</button>${r ? '<button type="button" data-act="report">Save the report</button>' : ''}`}</div></section>`;
  if (!r || run) return top;
  const once = r.results.filter((x) => !x.every), every = r.results.filter((x) => x.every), bad = once.filter((x) => !x.ok), badAll = every.filter((x) => !x.ok), lost = r.results.filter(quietLoss), fine = r.results.filter((x) => x.ok && !quietLoss(x)), goal = `${+(r.goal * 100).toFixed(2)}%`;
  const weak = r.normal.good !== null && r.normal.good < r.goal, held = once.length - bad.length;
  const [mood, words] = !r.results.length ? ['calm', 'There is nothing to break yet. Connect some clients to a few components first.'] : weak ? ['bad', `Only ${share(r.normal.good)} get an answer when nothing is broken. Solve that first, and then check again.`] : !bad.length && !badAll.length && !lost.length ? ['good', 'I pulled every plug in here, and it held each time. Well built.'] : !bad.length ? ['good', `It holds when one thing fails.${badAll.length ? ` ${badAll.length === 1 ? 'One part' : `${badAll.length} parts`} must never go down completely.` : ''}${lost.length ? ' But look at the work that got lost.' : ''}`] : ['busy', `${held} of ${once.length} single failures meet the goal. I would start with this one: ${bad[0].title}.`];
  const card = (x) => { const i = r.results.indexOf(x); return `<div class="card"><h3>${esc(x.title)}</h3><p>${esc(story(d, x, r.normal))}</p>${x.fix ? `<p><b>Tried:</b> ${esc(x.fix.label)}. Then ${share(x.fix.after)} got an answer.</p>` : ''}${x.idea ? `<p class="soft">${esc(x.idea)}</p>` : ''}<div class="row">${x.fix && !old ? `<button type="button" data-act="healthfix" data-i="${i}">Make that change</button>` : ''}<button type="button" data-act="watch" data-i="${i}">Watch it happen</button></div></div>`; };
  return `${top}<section>${old ? '<p class="note">The drawing has changed since this check. Check again to see where it stands.</p>' : ''}<div class="host">${otto(mood, 78)}<p>${esc(words)}</p></div>
${bad.length ? `<h2>${bad.length === 1 ? 'One failure misses' : `${bad.length} failures miss`} the goal of ${goal}</h2>${bad.map(card).join('')}` : ''}
${lost.length ? `<h2 class="next">Visitors noticed nothing, but work was held up or lost</h2>${lost.map(card).join('')}` : ''}
${badAll.length ? `<details class="more"><summary>When every instance fails at once: ${badAll.length} of ${every.length} miss the goal</summary><p class="soft">Rarer, but it happens: a bad deployment, or a data centre that goes dark.</p>${badAll.map(card).join('')}</details>` : ''}
${fine.length ? `<details class="more"><summary>${fine.length} that hold</summary><ul class="lines">${fine.map((x) => `<li><span>${esc(x.title)}</span><span class="soft">${share(x.good)}</span></li>`).join('')}</ul></details>` : ''}
<p class="soft" style="margin-top:12px">Each part was broken from second ${r.at} to second ${r.at + r.duration} of a run of ${r.length} s. Estimates from your settings, not a promise about a real system.</p></section>`;
}
export function failures(S) {
  const { d } = S, sc = d.scenario, targets = d.nodes.filter((n) => faultsFor(n.type).length);
  return `${health(S)}<section><h2>The test run</h2>
<div class="f"><label for="f-duration">Length</label><span class="unit" style="--u:1"><input id="f-duration" type="number" min="10" max="600" value="${sc.duration}" data-scenario="duration"><span>s</span></span></div>
<div class="f"><label for="f-seed">Random seed</label><input id="f-seed" type="number" min="0" max="999999999" value="${sc.seed}" data-scenario="seed"><p class="help">The same seed gives exactly the same run. Change it to see other luck.</p></div></section>
<section><h2>Planned failures</h2><p class="soft">They happen in every run, at the time you choose.</p>${sc.faults.map((f, i) => { const n = nodeOf(d, f.node), F = FAULTS[f.kind]; return `<div class="card fault"><label class="two">Component<select id="q-node-${i}" data-fault="${i}" data-key="node">${targets.map((x) => `<option value="${esc(x.id)}"${x.id === f.node ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><label>&nbsp;<button type="button" style="width:100%" data-act="nofault" data-i="${i}" aria-label="Remove this failure">Remove</button></label>
<label class="all">What happens<select id="q-kind-${i}" data-fault="${i}" data-key="kind">${faultsFor(n.type).map((k) => `<option value="${k}"${k === f.kind ? ' selected' : ''}>${FAULTS[k].label}: ${FAULTS[k].about.toLowerCase()}</option>`).join('')}</select></label>
<label>From second<input id="q-at-${i}" type="number" min="0" max="600" value="${f.at}" data-fault="${i}" data-key="at"></label><label>For seconds<input id="q-duration-${i}" type="number" min="0" max="600" value="${f.duration}" data-fault="${i}" data-key="duration"></label>${F.amount ? `<label>${F.amount.label}<input id="q-amount-${i}" type="number" min="${F.amount.min}" max="${F.amount.max}" step="any" value="${f.amount}" data-fault="${i}" data-key="amount"></label>` : ''}</div>`; }).join('')}
<div class="row" style="margin-top:12px"><button type="button" data-act="addfault"${targets.length ? '' : ' disabled'}>Add a failure</button>${sc.faults.length ? '<button type="button" class="main" data-act="rerun">Run with these</button>' : ''}</div></section>
<section><h2>Worth trying on this architecture</h2>${suggestFaults(d).map((x, i) => `<div class="card"><h3>${esc(x.title)}</h3><p class="soft">${esc(x.text)}</p><div class="row"><button type="button" data-act="try" data-i="${i}">Run only this one</button></div></div>`).join('') || '<p class="soft">Connect some components first.</p>'}</section>`;
}

// ---- Compare
export function differences(a, b) {
  const out = [], show = (s, v) => (s.options ? s.options[v] : `${v}${s.unit ? ' ' + s.unit : ''}`), key = (d, e) => `${nodeOf(d, e.from).id}>${nodeOf(d, e.to).id}`;
  for (const n of b.nodes) { const o = nodeOf(a, n.id); if (!o || o.type !== n.type) { out.push(`${n.name} is new`); continue; } for (const k of Object.keys(n.params)) if (o.params[k] !== n.params[k]) out.push(`${n.name}, ${PARAMS[k].label.toLowerCase()}: ${show(PARAMS[k], o.params[k])} → ${show(PARAMS[k], n.params[k])}`); }
  for (const n of a.nodes) if (nodeOf(b, n.id)?.type !== n.type) out.push(`${n.name} is gone`);
  const A = new Map(a.edges.map((e) => [key(a, e), e])), B = new Map(b.edges.map((e) => [key(b, e), e]));
  for (const [k, e] of B) { const o = A.get(k), l = `${nodeOf(b, e.from).name} → ${nodeOf(b, e.to).name}`; if (!o) { out.push(`${l} is a new connection`); continue; } for (const p of Object.keys(e.params)) if (o.params[p] !== e.params[p]) out.push(`${l}, ${EDGE_PARAMS[p].label.toLowerCase()}: ${show(EDGE_PARAMS[p], o.params[p])} → ${show(EDGE_PARAMS[p], e.params[p])}`); }
  for (const [k, e] of A) if (!B.has(k)) out.push(`${nodeOf(a, e.from).name} → ${nodeOf(a, e.to).name} is gone`);
  return out;
}
const middle = (l) => { const s = l.filter((v) => v !== null && v !== undefined).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
export function compare(S) {
  const { d } = S, c = S.comparison;
  let table = '';
  if (c?.results) {
    const [A, B] = c.results, rows = [['Available', (r) => r.availability, avail, 1, 0.0005], ['Failed requests', (r) => r.failed, whole, -1, 1], ['Average', (r) => r.avg, ms, -1], ['P95', (r) => r.p95, ms, -1], ['P99', (r) => r.p99, ms, -1]];
    table = `<section><h2>Same traffic, both designs</h2><table><thead><tr><th></th><th class="n">${esc(A.name)}</th><th class="n">${esc(B.name)}</th></tr></thead><tbody>${rows.map(([t, get, show, up, min = 0]) => { const a = A.runs.map(get), b = B.runs.map(get), x = middle(a), y = middle(b);
      // Only call it better when it is so in nearly every pair of runs, and by more than a hair.
      const wins = a.reduce((k, v, i) => k + (v === null || b[i] === null ? 0 : Math.sign((b[i] - v) * up)), 0), big = x !== null && y !== null && Math.abs(y - x) > Math.max(min, Math.abs(x) * (min ? 0 : 0.03)), w = big && Math.abs(wins) >= a.length - 1 ? Math.sign(wins) : 0;
      const span = (l) => { const s = l.filter((v) => v !== null); return s.length ? `<br><span class="soft">${show(Math.min(...s))} to ${show(Math.max(...s))}</span>` : ''; };
      return `<tr><td>${t}</td><td class="n">${show(x)}${span(a)}</td><td class="n${w > 0 ? ' better' : w < 0 ? ' worse' : ''}">${show(y)}${w ? (w > 0 ? ' (better)' : ' (worse)') : ''}${span(b)}</td></tr>`; }).join('')}<tr><td>Bottleneck</td>${c.results.map((r) => { const names = r.runs.map((x) => (x.bottleneck ? x.nodes[x.bottleneck.id].name : 'none')), top = names.sort((p, q) => names.filter((x) => x === q).length - names.filter((x) => x === p).length)[0]; return `<td class="n" style="white-space:normal">${esc(top)}</td>`; }).join('')}</tr></tbody></table>
<p class="soft" style="margin-top:8px">The middle of ${A.runs.length} runs, with the lowest and highest below. Both got the same random seeds, traffic and failures, over ${c.duration} s.</p>${c.note ? `<p class="soft" style="margin-top:6px">${esc(c.note)}</p>` : ''}</section><section><h2>What is different</h2>${c.diff.length ? `<ul class="soft" style="padding-left:18px">${c.diff.slice(0, 30).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${c.diff.length > 30 ? `<p class="soft">and ${c.diff.length - 30} more</p>` : ''}` : '<p class="soft">Nothing that matters to the simulation.</p>'}</section>`;
  }
  return `<section><h2>Compare two designs</h2><p>Keep a copy, change the drawing, and send exactly the same traffic through both.</p><div class="row" style="margin-top:12px"><button type="button" ${d.variants.length ? '' : 'class="main" '}data-act="keep"${d.nodes.length ? '' : ' disabled'}>Keep a copy of this drawing</button></div>
${d.variants.map((v, i) => `<div class="card"><input value="${esc(v.name)}" maxlength="60" data-variant="${i}" aria-label="Name of the copy" id="v-${i}"><div class="row"><button type="button" class="main" data-act="compare" data-i="${i}"${S.batch ? ' disabled' : ''}>Compare with the drawing</button><button type="button" data-act="swap" data-i="${i}">Open</button><button type="button" data-act="dropcopy" data-i="${i}">Delete</button></div></div>`).join('')}${S.batch ? `<p style="margin-top:12px" role="status">Running: ${S.batch.done} of ${S.batch.total}</p><progress max="${S.batch.total}" value="${S.batch.done}"></progress>` : ''}</section>${table}`;
}

// ---- Advice
export const HINTS = [['What are the weakest points here, and what would you do first?', 1], ['Make this survive if any single component goes down', 1], ['Add a queue where the caller does not need to wait', 1], ['Plan three failures that would really test this', 1], ['A ticket shop that must survive the minute sales open', 0], ['A webshop with search, basket, card payments and email', 0], ['When is a queue better than a direct call?', 0]];
export function advice(S) {
  const found = review(S.d), has = S.d.nodes.length > 0;
  const chat = S.ai === '' ? '<p>Otto answers on srath.dk. His review below runs in your browser and works everywhere.</p>' : `<p class="soft">Describe a system and he draws a first version. Or ask for changes, weak spots and tests to run.</p>
<div class="talk" id="talk" aria-live="polite">${S.talk.map((m, i) => (m.role === 'user' ? `<div class="me">${esc(m.text)}</div>` : `<div class="ai">${esc(m.text)}${m.changes?.length ? `<ul>${m.changes.slice(0, 8).map((c) => `<li>${esc(c)}</li>`).join('')}${m.changes.length > 8 ? `<li>and ${m.changes.length - 8} more changes</li>` : ''}</ul><div class="row"><button type="button" data-act="rerun">Run it</button>${m.mark === S.mark && S.undo.length ? '<button type="button" data-act="undo">Undo the changes</button>' : ''}</div>` : ''}</div>`)).join('')}${S.asking ? '<div class="ai">Otto is thinking…</div>' : ''}</div>
<label for="ask" hidden>Ask Otto</label><textarea id="ask" rows="3" maxlength="800" placeholder="${has ? 'Put a cache in front of the database' : 'A booking system for a dentist chain, with reminders by text message'}">${esc(S.draft)}</textarea><div class="row" style="margin-top:8px"><button type="button" class="main" data-act="ask"${S.asking ? ' disabled' : ''}>Ask</button>${S.asking ? '<button type="button" data-act="stopask">Stop</button>' : ''}${S.talk.length && !S.asking ? '<button type="button" data-act="cleartalk">Clear</button>' : ''}</div>
${S.talk.length ? '' : `<div class="hints">${HINTS.filter((h) => has || !h[1]).slice(0, 5).map(([t]) => `<button type="button" data-act="hint">${esc(t)}</button>`).join('')}</div>`}
<p class="soft" style="margin-top:10px">Otto is an AI and can be wrong. Your text, the drawing and the latest results are sent to Claude, by Anthropic, when you ask.</p>`;
  return `<section><h2>Ask Otto</h2>${host(S, found.filter((f) => f.level === 'high').length)}${chat}</section><section><h2>What Otto noticed</h2><p class="soft">Fixed rules of thumb, without AI, checked in your browser as you draw.</p>${found.map((f, i) => `<div class="card"><span class="level ${f.level}">${{ high: 'Important', medium: 'Worth a look', low: 'Minor' }[f.level]}</span><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p><div class="row">${f.nodes.length || f.edges.length ? `<button type="button" data-act="show" data-ids="${esc([...f.nodes, ...f.edges].join(' '))}">Show me</button>` : ''}${f.fix ? `<button type="button" data-act="fix" data-i="${i}">${esc(f.fix.label)}</button>` : ''}</div></div>`).join('') || `<p style="margin-top:8px">${has ? 'Nothing to remark on. Try some failures on it.' : 'There is nothing to review yet.'}</p>`}</section>`;
}
