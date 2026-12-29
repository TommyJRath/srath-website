// A drawing in a link. The whole drawing is packed into the part after #, which a browser never sends to a server,
// so nothing is stored anywhere and srath.dk never sees it.
//   #d=1<text>   compressed, then written with letters that are safe in a link
import { clone, normalise } from './model.js';

const HOME = 'https://srath.dk/tools/arkitektur/app/', MARK = 'd=1';
const MAX_LINK = 200000, MAX_TEXT = 3e6;

const toText = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const toBytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function pass(bytes, through, most) {
  const reader = new Blob([bytes]).stream().pipeThrough(through).getReader(), parts = []; let size = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > most) { reader.cancel().catch(() => {}); throw new Error('too big'); } parts.push(value); }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** Every setting is written out, also those a new component starts with: if those change one day, old links still open as they were. */
export async function toHash(design) {
  const d = clone({ ...design, variants: [] });
  for (const o of [...d.nodes, ...d.groups]) for (const k of ['x', 'y', 'w', 'h']) if (k in o) o[k] = Math.round(o[k]);
  d.edges.forEach((e) => delete e.id);
  return MARK + toText(await pass(new TextEncoder().encode(JSON.stringify(d)), new CompressionStream('deflate-raw'), Infinity));
}
export async function toLink(design, here = globalThis.location) {
  const base = here && ['srath.dk', 'localhost', '127.0.0.1'].includes(here.hostname) ? here.origin + here.pathname : HOME;
  return `${base}#${await toHash(design)}`;
}

export const isShared = (hash) => /^#?d=/.test(hash);
/** Reads what toHash wrote. Returns { design, problems }; the design is cleaned like any file from elsewhere, and null if it can't be read. */
export async function fromHash(hash) {
  const text = hash.replace(/^#/, ''), no = { design: null, problems: ['That link could not be read. It may have been cut off on the way. Ask for it again, or for the drawing as a file.'] };
  if (!text.startsWith(MARK) || text.length > MAX_LINK) return no;
  try { const r = normalise(JSON.parse(new TextDecoder().decode(await pass(toBytes(text.slice(MARK.length)), new DecompressionStream('deflate-raw'), MAX_TEXT))), false); return r.design ? r : no; } catch { return no; }
}
