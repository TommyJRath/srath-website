// Plumbing for the site's AI characters (duck.js: Inspector Bill, the rubber duck; furniture.js: Bjarne, the beaver).
//
// The API key lives only here, as a Worker secret (ANTHROPIC_API_KEY); browsers never see it.
// Spending is capped in three layers. Characters share one cap, unless one names a cap of its own (Bjarne does):
//   1. Every request reserves its worst-case cost in the Budget Durable Object first, and is refused when
//      today's or this month's spend (DAILY_BUDGET_USD, MONTHLY_BUDGET_USD in wrangler.toml) would go over.
//      After the reply, the reservation is replaced by the real cost from the API's token counts.
//   2. Each address may send RATE_PER_HOUR messages an hour, to all characters together (in memory only, never stored).
//   3. Each character limits message length and conversation length.
// Set a monthly spend limit in the Claude Console too, as a backstop.
//
// Nothing visitors type is stored. The text is sent to Anthropic to write the reply.

import { DurableObject } from 'cloudflare:workers';
import Anthropic from '@anthropic-ai/sdk';

const RATE_PER_HOUR = 40;

// USD per million tokens [input, output]. Unknown models are charged at the highest rate, to be safe.
const PRICES = {
  'claude-fable-5-2': [8, 40],
  'claude-opus-5-6': [4, 20],
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-6': [2, 10],
  'claude-opus-5': [5, 25],
  'claude-opus-4-8': [5, 25],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};
const PRICE_UNKNOWN = [10, 50];
function price(model) {
  return PRICES[model] || PRICE_UNKNOWN;
}

export function json(data, status, cors) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: { 'content-type': 'application/json', ...cors } });
}

// Worst-case cost of one request, reserved before the call.
function worstCase(model, system, messages, maxTokens) {
  // A picture is counted as 3,000 tokens, more than any it can really cost here.
  const size = (c) => typeof c === 'string' ? c.length : c.reduce((n, b) => n + (b.type === 'text' ? b.text.length : 6000), 0);
  const chars = system.length + messages.reduce((n, m) => n + size(m.content), 0);
  const inputTokens = Math.ceil(chars / 2) + 200;  // generous: real text is about 4 characters a token
  const [inP, outP] = price(model);
  return (inputTokens * inP + maxTokens * outP) / 1e6;
}

function actualCost(response, model) {
  const u = response.usage || {};
  // Charged at the dearer of the asked-for and the answering model, in case a fallback model answered.
  const [a, b] = price(model);
  const [c, d] = price(response.model);
  const inP = Math.max(a, c), outP = Math.max(b, d);
  const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) * 1.25 + (u.cache_read_input_tokens || 0) * 0.1;
  return (input * inP + (u.output_tokens || 0) * outP) / 1e6;
}

// Handles one chat request for a character. The character supplies:
//   read(body)         -> { messages, ...state } for the API, or a string saying what is wrong
//   system             the character's instructions
//   format             optional JSON schema for the reply
//   maxTokens          output limit (includes the model's low-effort thinking)
//   mock(state)        a canned reply object for local testing (AI_MOCK=1)
//   cap(env)           optional { name, daily, monthly }: a spending cap of its own, in USD
//   effort             optional, how hard the model thinks ('low' if left out)
//   maxBody            optional size limit for a request, in bytes (32 KB if left out)
//   model(env)         optional model of its own; AI_MODEL if it gives nothing
//   answer(text, state)  -> the reply object sent to the page; text is null after a refusal
export async function handleChat(request, env, character) {
  const origin = request.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return new Response('Forbidden', { status: 403 });
  const cors = { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' };
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '86400' } });
  }
  if (request.method !== 'POST') return json({ error: 'method' }, 405, cors);

  const mock = env.AI_MOCK === '1';
  if (env.AI_ENABLED === '0' || (!mock && !env.ANTHROPIC_API_KEY)) return json({ error: 'asleep' }, 503, cors);

  const raw = await request.text();
  if (raw.length > (character.maxBody || 32 * 1024)) return json({ error: 'too long' }, 413, cors);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: 'bad json' }, 400, cors); }
  const state = character.read(body);
  if (typeof state === 'string') return json({ error: state }, 400, cors);

  const model = (character.model && character.model(env)) || env.AI_MODEL || 'claude-opus-5-5';
  const cap = character.cap ? character.cap(env) : { name: 'budget', daily: Number(env.DAILY_BUDGET_USD) || 1, monthly: Number(env.MONTHLY_BUDGET_USD) || 10 };
  const budget = env.BUDGET.get(env.BUDGET.idFromName(cap.name));
  const reserve = mock ? 0 : worstCase(model, character.system, state.messages, character.maxTokens);
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const gate = await budget.reserve(ip, reserve, cap.daily, cap.monthly);
  if (!gate.ok) return json({ error: gate.reason }, 429, cors);

  if (mock) return json(character.mock(state), 200, cors);

  let cost = reserve;
  try {
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    const response = await client.beta.messages.create({
      model,
      max_tokens: character.maxTokens,
      // If Claude declines, the API can hand the request to another model. Haiku has no such fallback (the parameter is refused).
      ...(model.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      output_config: character.format ? { effort: character.effort || 'low', format: character.format } : { effort: character.effort || 'low' },
      system: character.system,
      messages: state.messages,
    });
    cost = actualCost(response, model);
    // What this reply cost, without anything the visitor wrote. Read it in the terminal, or with: npx wrangler tail
    console.log(JSON.stringify({ cost: cap.name, model: response.model, in: response.usage?.input_tokens, out: response.usage?.output_tokens, usd: Math.round(cost * 1e6) / 1e6 }));
    const text = response.stop_reason === 'refusal'
      ? null
      : response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    return json(character.answer(text, state), 200, cors);
  } catch (err) {
    // An error status from the API means nothing was billed; a lost connection might have been, so it keeps the reservation.
    if (err instanceof Anthropic.APIError && err.status) cost = 0;
    console.error('chat', err && err.message);
    // The API's status code helps to tell a bad request (400) from a busy service (429, 529).
    return json({ error: 'busy', status: (err && err.status) || 0 }, 502, cors);
  } finally {
    await budget.settle(reserve, cost);
  }
}

// One object for each cap: spend per day, in micro-dollars.
export class Budget extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS spend (day TEXT PRIMARY KEY, micro INTEGER NOT NULL)');
    this.rates = new Map();   // address -> { start, count }; in memory only, never stored
  }

  today() { return new Date().toISOString().slice(0, 10); }

  spent(prefix) {
    const row = this.sql.exec('SELECT COALESCE(SUM(micro), 0) AS m FROM spend WHERE day LIKE ?', prefix + '%').one();
    return row.m / 1e6;
  }

  add(usd) {
    const micro = Math.round(usd * 1e6);
    if (!micro) return;
    this.sql.exec('INSERT INTO spend (day, micro) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET micro = micro + excluded.micro', this.today(), micro);
  }

  async reserve(ip, usd, dailyCap, monthlyCap) {
    const now = Date.now();
    if (this.rates.size > 5000) this.rates.clear();
    let r = this.rates.get(ip);
    if (!r || now - r.start > 3600 * 1000) { r = { start: now, count: 0 }; this.rates.set(ip, r); }
    if (++r.count > RATE_PER_HOUR) return { ok: false, reason: 'slow down' };

    const day = this.today();
    if (this.spent(day) + usd > dailyCap) return { ok: false, reason: 'budget day' };
    if (this.spent(day.slice(0, 7)) + usd > monthlyCap) return { ok: false, reason: 'budget month' };
    this.add(usd);
    // Keep about 13 months of history.
    this.sql.exec('DELETE FROM spend WHERE day < ?', new Date(now - 400 * 86400000).toISOString().slice(0, 10));
    return { ok: true };
  }

  async settle(reserved, actual) {
    this.add(actual - reserved);
  }
}
