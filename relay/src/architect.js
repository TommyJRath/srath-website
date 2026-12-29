// Otto the octopus, the assistant in the architecture simulator (public/tools/arkitektur/app/). It turns descriptions into changes to the
// visitor's architecture model, reviews it, and plans failure tests. The page checks and applies the answer (assistant.js there).
//
// What it is told and the form it answers in live with the tool, in js/prompt.js, so the list of components is always the same.
// It has a spending cap of its own: ARCHITECT_DAILY_USD and ARCHITECT_MONTHLY_USD in wrangler.toml.
// Set ARCHITECT_MODEL there to use a stronger model for this assistant only.

import { handleChat } from './ai.js';
import { SYSTEM, FORMAT, question } from '../../public/tools/arkitektur/app/js/prompt.js';

const MAX_ASK = 1800;                 // 800 from the visitor, plus the page's list of mistakes on a second try
const MAX_DESIGN = 14000;
const MAX_RESULTS = 5000;
const MAX_HISTORY = 6;
const MAX_TURN = 1200;

const short = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

export function read(body) {
  if (!body || typeof body.ask !== 'string' || !body.ask.trim()) return 'nothing asked';
  if (body.ask.length > MAX_ASK) return 'too long';
  if (typeof body.design === 'string' && body.design.length > MAX_DESIGN) return 'too long';
  const messages = [];
  for (const h of Array.isArray(body.history) ? body.history.slice(-MAX_HISTORY) : []) {
    const role = h && h.role === 'assistant' ? 'assistant' : 'user', content = short(h && h.text, MAX_TURN).trim();
    if (!content || (!messages.length && role === 'assistant')) continue;
    // The API wants turns that alternate.
    if (messages.length && messages[messages.length - 1].role === role) messages[messages.length - 1].content += '\n\n' + content;
    else messages.push({ role, content });
  }
  const last = question({ ask: body.ask.trim(), design: short(body.design, MAX_DESIGN), results: short(body.results, MAX_RESULTS) });
  if (messages.length && messages[messages.length - 1].role === 'user') messages[messages.length - 1].content += '\n\n' + last;
  else messages.push({ role: 'user', content: last });
  return { messages, empty: !body.design };
}

const nothing = (reply) => ({ reply, action: 'answer', title: '', nodes: [], edges: [], remove: [], groups: [], faults: [] });

const ARCHITECT = {
  system: SYSTEM,
  format: FORMAT,
  maxTokens: 6000,
  maxBody: 48 * 1024,
  read,
  model: (env) => env.ARCHITECT_MODEL,
  cap: (env) => ({ name: 'architect', daily: Number(env.ARCHITECT_DAILY_USD) || 0.3, monthly: Number(env.ARCHITECT_MONTHLY_USD) || 3 }),
  mock(state) {
    // Local testing without an API key: a small new architecture, or an answer in words when there is a drawing.
    if (!state.empty) return nothing('A test reply: the drawing arrived, and nothing was changed.');
    return { ...nothing('A test reply with three components.'), action: 'new', title: 'Test architecture',
      nodes: [{ id: 'users', type: 'client', name: 'Users', group: '', settings: 'rps=80' }, { id: 'api', type: 'service', name: 'API', group: '', settings: 'instances=3' }, { id: 'db', type: 'sql', name: 'Database', group: '', settings: '' }],
      edges: [{ from: 'users', to: 'api', settings: 'timeout=3000' }, { from: 'api', to: 'db', settings: 'timeout=1000' }] };
  },
  answer(text) {
    if (text === null) return nothing('That one is outside my waters. Ask me about the architecture in the drawing, or describe a system to build.');
    const out = JSON.parse(text);
    if (!out || typeof out.reply !== 'string') throw new Error('unreadable reply');
    return out;
  },
};

// Called by the Worker for /architect requests.
export function handleArchitect(request, env) {
  return handleChat(request, env, ARCHITECT);
}
