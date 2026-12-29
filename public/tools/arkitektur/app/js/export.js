// Turns a design into text formats: Mermaid and a Markdown document.
import { share, story, quietLoss } from './health.js';
import { TYPES, PARAMS, EDGE_PARAMS, FAULTS } from './components.js';
import { nodeOf, isBroker, waits, clone } from './model.js';
import { review } from './review.js';

export const fileName = (d, ext) => `${d.name.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || 'architecture'}.${ext}`;
export const toJSON = (d) => JSON.stringify({ app: 'srath-architecture-simulator', ...clone(d) }, null, 2);

const SHAPES = { client: ['([', '])'], cron: ['([', '])'], sql: ['[(', ')]'], nosql: ['[(', ')]'], storage: ['[(', ')]'], cache: ['{{', '}}'], queue: ['[[', ']]'], broker: ['[[', ']]'], gateway: ['[/', '\\]'], lb: ['[/', '\\]'], external: ['>', ']'] };
export function toMermaid(d) {
  // Mermaid reads some words as commands, so ids get a prefix. Quotes and brackets in names become entities.
  const id = (x) => 'n_' + x.replace(/[^a-z0-9]/gi, '_') + (d.nodes.filter((n) => n.id.replace(/[^a-z0-9]/gi, '_') === x.replace(/[^a-z0-9]/gi, '_')).length > 1 ? '_' + d.nodes.findIndex((n) => n.id === x) : '');
  const say = (t) => t.replace(/&/g, '#amp;').replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;').replace(/[\r\n]+/g, ' ');
  const node = (n) => { const [a, b] = SHAPES[n.type] || ['[', ']']; return `${id(n.id)}${a}"${say(n.name)}${n.params.instances > 1 ? ` ×${n.params.instances}` : ''}"${b}`; };
  const out = ['flowchart LR'];
  d.groups.forEach((g, i) => { const inside = d.nodes.filter((n) => n.group === g.id); if (inside.length) out.push(`  subgraph g${i}["${say(g.name)}"]`, ...inside.map((n) => '    ' + node(n)), '  end'); });
  for (const n of d.nodes) if (!d.groups.some((g) => g.id === n.group)) out.push('  ' + node(n));
  for (const e of d.edges) {
    const label = [e.params.share < 100 ? `${e.params.share}%` : '', e.params.calls > 1 ? `${e.params.calls} calls` : '', e.params.breaker === 'on' ? 'circuit breaker' : ''].filter(Boolean).join(', ');
    out.push(`  ${id(e.from)} ${waits(d, e) ? '-->' : '-.->'}${label ? `|"${label}"|` : ''} ${id(e.to)}`);
  }
  return out.join('\n') + '\n';
}

const val = (spec, v) => (spec.options ? spec.options[v] : `${v.toLocaleString('en')}${spec.unit ? ' ' + spec.unit : ''}`);
/** The health check as a document. */
export function toHealth(d, h) {
  const row = (r) => `| ${cell(r.title)} | ${share(r.good)} | ${r.ok ? (quietLoss(r) ? 'yes, but work was lost or left waiting' : 'yes') : '**no**'} |`, bad = h.results.filter((r) => !r.ok), lost = h.results.filter(quietLoss), once = h.results.filter((r) => !r.every);
  const part = (r) => [`### ${r.title}`, '', story(d, r, h.normal), ...(r.fix ? ['', `**Tried in the simulator:** ${r.fix.label}. Then ${share(r.fix.after)} got an answer.`] : []), ...(r.idea ? ['', `**Worth considering:** ${r.idea}`] : []), ''];
  return [`# Health report: ${d.name}`, '', `One part was broken at a time, from second ${h.at} to second ${h.at + h.duration} of a run of ${h.length} s. The goal: at least ${+(h.goal * 100).toFixed(2)}% of the requests still get an answer meanwhile. When nothing is broken, it is ${share(h.normal.good)}.`, '',
    `**${once.filter((r) => r.ok).length} of ${once.length} single failures meet the goal.** When every instance of a part fails at once, ${h.results.filter((r) => r.every && r.ok).length} of ${h.results.length - once.length} do.`, '',
    ...(bad.length ? ['## What misses the goal', '', ...bad.flatMap(part)] : []), ...(lost.length ? ['## Visitors noticed nothing, but work was held up or lost', '', ...lost.flatMap(part)] : []),
    '## Every test', '', '| What failed | Got an answer | Meets the goal |', '| --- | --- | --- |', ...h.results.map(row), '',
    '---', '', 'Made with the architecture simulator at https://srath.dk/tools/arkitektur/. Results are estimates based on the settings in the drawing, not measurements of a real system.', ''].join('\n');
}
const cell = (t) => String(t).replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
const ms = (v) => (v === null || v === undefined ? '–' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v.toFixed(v < 10 ? 1 : 0)} ms`);
export function toDocument(d, run) {
  const o = [`# ${d.name}`, ''];
  if (d.notes.trim()) o.push(d.notes.trim(), '');
  o.push('## Overview', '', '```mermaid', toMermaid(d).trimEnd(), '```', '', 'Solid lines wait for an answer. Dotted lines send and move on.', '');
  o.push('## Components', '', '| Component | Kind | Boundary | Settings |', '| --- | --- | --- | --- |');
  for (const n of d.nodes) o.push(`| ${cell(n.name)} | ${TYPES[n.type].label} | ${cell(d.groups.find((g) => g.id === n.group)?.name || '')} | ${Object.entries(n.params).filter(([k, v]) => !(k === 'throughput' && v === 0) && !(k === 'failure' && v === 0) && !(k === 'routing' && d.edges.filter((e) => e.from === n.id).length < 2) && k !== 'jitter').map(([k, v]) => `${PARAMS[k].label}: ${val(PARAMS[k], v)}`).join('; ')} |`);
  o.push('', '## Connections', '', '| From | To | How | Timeout | Retries | Circuit breaker | Used by |', '| --- | --- | --- | --- | --- | --- | --- |');
  for (const e of d.edges) { const p = e.params, from = nodeOf(d, e.from); o.push(`| ${cell(from.name)} | ${cell(nodeOf(d, e.to).name)} | ${isBroker(from) ? 'Hands messages on' : waits(d, e) ? 'Waits for the answer' : 'Sends and moves on'} | ${p.timeout ? ms(p.timeout) : 'none'} | ${isBroker(from) ? `up to ${from.params.attempts} attempts` : p.retries} | ${p.breaker === 'on' ? 'yes' : 'no'} | ${p.share}%${p.calls > 1 ? `, ${p.calls} calls` : ''} |`); }
  const found = review(d);
  o.push('', '## Points to look at', '');
  if (found.length) for (const f of found) o.push(`- **${f.title}** (${{ high: 'important', medium: 'worth a look', low: 'minor' }[f.level]}). ${f.text}`); else o.push('The automatic review found nothing to remark on.');
  if (d.scenario.faults.length) { o.push('', '## Failure tests', ''); for (const f of d.scenario.faults) o.push(`- ${nodeOf(d, f.node).name}: ${FAULTS[f.kind].label.toLowerCase()}${f.amount !== undefined ? ` (${FAULTS[f.kind].amount.label.toLowerCase()}: ${f.amount})` : ''}, from ${f.at} s, for ${f.duration ? f.duration + ' s' : 'the rest of the run'}`); }
  if (run) {
    o.push('', '## Simulation', '', `${Math.round(run.seconds)} simulated seconds, ${run.sent.toLocaleString('en')} requests, random seed ${run.seed}.`, '', '| Measure | Result |', '| --- | --- |',
      `| Availability | ${run.availability === null ? '–' : (run.availability * 100).toFixed(2) + '%'} |`, `| Requests per second | ${run.rps.toFixed(1)} |`, `| Average response time | ${ms(run.avg)} |`, `| P95 | ${ms(run.p95)} |`, `| P99 | ${ms(run.p99)} |`, `| Failed requests | ${run.failed.toLocaleString('en')} |`);
    if (run.hitRate !== null) o.push(`| Cache hit rate | ${(run.hitRate * 100).toFixed(1)}% |`);
    if (run.bottleneck && nodeOf(d, run.bottleneck.id)) o.push(`| Bottleneck | ${cell(nodeOf(d, run.bottleneck.id).name)} |`);
  }
  o.push('', '---', '', 'Made with the architecture simulator at https://srath.dk/tools/arkitektur/. Results are estimates based on the settings above, not measurements of a real system.', '');
  return o.join('\n');
}
