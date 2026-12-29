// The Share box: a short link (the drawing is saved by relay/src/shares.js, the same storage as the furniture drawings),
// or a long one with the whole drawing inside it (share.js). Also the list of links made in this browser.
import { toLink } from './share.js';
import { esc } from './canvas.js';
import { clone } from './model.js';

const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname), ON_SITE = LOCAL || /(^|\.)srath\.dk$/.test(location.hostname);
const SERVER = (LOCAL ? 'http://127.0.0.1:8787' : 'https://trails-relay.tommyjon.workers.dev') + '/designs';
const PAGE = location.origin + '/a/#', LIST = 'srath-arkitektur-links', DAYS = 183;   // DAYS is KEEP_DAYS in shares.js
const LONG = 2000;
const $ = (id) => document.getElementById(id);

async function call(path, body) {
  let r; try { r = await fetch(SERVER + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch { throw new Error('offline'); }
  const o = await r.json().catch(() => ({})); if (!r.ok) throw new Error(o.error || 'busy'); return o;
}
const WHY = { offline: 'No contact with the server. Check your connection and try again.', 'slow down': 'That is all the links for today. Try again tomorrow, or save the drawing as a file.', full: 'There is no room for more shared drawings right now. Save it as a file instead.',
  'too big': 'This drawing is too big for a short link. Save it as a file instead.', gone: 'That drawing is not there any more, or the link is not complete. Shared drawings are deleted when nobody has opened them for 6 months.' };
const why = (e) => WHY[e.message] || 'That did not work. Try again in a moment.';

const SHORT = /^#?s=([a-z2-9]{10})(?:\.([a-z2-9]{24}))?$/;
export const isShort = (hash) => /^#?s=/.test(hash);
/** What a short link points to: { design } as it was saved, { remove } for a delete link, or { problem, again } when it can't be opened. again: a reload may help. */
export async function fromShort(hash) {
  const m = SHORT.exec(hash); if (!m) return { problem: WHY.gone };
  if (!ON_SITE) return { problem: 'Short links open on srath.dk.' };
  if (m[2]) return { remove: { id: m[1], key: m[2] } };
  try { return { design: (await call('/' + m[1])).design }; } catch (e) { return { problem: why(e), again: e.message !== 'gone' }; }
}

/** design(): the drawing now. file(): saves it as a file. */
export function shareBox({ design, file }) {
  const box = $('sharebox'), body = $('shbody');
  let links = [], now = null, busy = false, told = '', asked = '', long = '', askedOpen = false;
  try { links = JSON.parse(localStorage.getItem(LIST) || '[]').filter((l) => /^[a-z2-9]{10}$/.test(l.id) && /^[a-z2-9]{24}$/.test(l.key)).slice(0, 100); } catch { /* no storage here */ }
  const keep = () => { try { localStorage.setItem(LIST, JSON.stringify(links)); } catch { /* the list lasts until the page closes */ } };
  const snap = () => JSON.stringify({ ...design(), variants: [] });
  const until = () => new Date(Date.now() + DAYS * 864e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  async function copy(text, done) { try { await navigator.clipboard.writeText(text); told = done; } catch { told = 'Copying is blocked here. Mark the link and copy it yourself.'; } view(); }

  function view() {
    const at = body.contains(document.activeElement) ? document.activeElement : null, mark = at && (at.id ? `#${at.id}` : at.dataset.sh ? `[data-sh="${at.dataset.sh}"]${at.dataset.id ? `[data-id="${at.dataset.id}"]` : ''}` : '');
    const l = now?.snap === snap() ? links.find((x) => x.id === now.id) : null;
    body.innerHTML = `<p>Whoever opens the link gets their own copy, with your notes, settings, traffic and planned failures.${design().variants.length ? ' Kept copies under Compare are not included.' : ''}</p>
${!ON_SITE ? '<p class="soft">Short links can be made on srath.dk.</p>' : l ? `<input id="slink" readonly aria-label="Short link" value="${esc(PAGE + l.id)}"><p class="row"><button type="button" class="main" data-sh="copy" data-id="${l.id}">Copy the link</button></p><p><b>Works until ${until()}.</b> Each time someone opens it, the 6 months start again. After that the drawing is deleted from the server.</p><p class="soft">Changes you make from now on are not in this link. Come back here to make a new one.</p>`
    : `<p class="row"><button type="button" class="main" data-sh="make"${busy ? ' disabled' : ''}>${busy ? 'Making the link…' : 'Make a short link'}</button></p><p class="soft">The drawing is saved on our server, and anyone with the link can see it. It is deleted when nobody has opened it for 6 months, and you can delete it yourself at any time.</p>`}
<p id="shsay" role="status">${esc(told)}</p>
${links.length ? `<h3>Links you have made</h3><ul class="lines shlist">${links.map((x) => `<li><span><b>${esc(x.title)}</b> <small>${esc(x.day)}</small></span>${asked === x.id ? `<span class="row">Delete it for everyone? <button type="button" data-sh="gone" data-id="${x.id}">Yes, delete</button><button type="button" data-sh="no" data-id="${x.id}">Keep it</button></span>` : `<span class="row"><button type="button" data-sh="copy" data-id="${x.id}">Copy</button><button type="button" data-sh="key" data-id="${x.id}" title="A private link that deletes the drawing, for use on another computer">Copy delete link</button><button type="button" data-sh="ask" data-id="${x.id}">Delete</button></span>`}</li>`).join('')}</ul><p class="soft">Only this browser remembers the list.</p>` : ''}
<details id="shlong"${askedOpen || !ON_SITE ? ' open' : ''}><summary>Share without storing anything</summary><p>The whole drawing can sit inside the link itself. Nothing is saved on a server, but the link is long, and once it is sent it can’t be deleted.</p>${long ? `<input id="llink" readonly aria-label="Long link" value="${esc(long)}">${long.length > LONG ? `<p class="soft"><b>This link has ${long.length.toLocaleString('en')} characters.</b> Many chat and mail programs cut links that long. Send the drawing as a file instead.</p>` : ''}<p class="row"><button type="button" data-sh="long">Copy the long link</button><button type="button" data-sh="file">Save as a file</button></p>` : `<p class="soft">This browser can’t make such a link. Save the drawing as a file instead.</p><p class="row"><button type="button" data-sh="file">Save as a file</button></p>`}</details>`;
    if (at) ((mark && body.querySelector(mark)) || body.querySelector('.main:not([disabled])') || $('shx')).focus({ preventScroll: true });
  }
  async function make() {
    busy = true; told = ''; view(); const d = design(), s = snap();
    try {
      const o = await call('', { design: { ...clone(d), variants: [] } }); links.unshift({ id: o.id, key: o.key, title: d.name, day: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) }); links = links.slice(0, 100); keep();
      now = { id: o.id, snap: s }; busy = false; await copy(PAGE + o.id, 'The link is ready and copied.');
    } catch (e) { busy = false; told = why(e); view(); }
  }
  async function drop(id, key) {
    try { await call(`/${id}/delete`, { key }).catch((e) => { if (e.message !== 'gone') throw e; }); links = links.filter((x) => x.id !== id); keep(); told = 'Deleted. The link no longer works.'; } catch (e) { told = why(e); }
    asked = '';
  }
  body.onclick = async (ev) => {
    if (ev.target.matches('input')) ev.target.select();
    const b = ev.target.closest('[data-sh]'); if (!b || busy) return; const { sh, id } = b.dataset, l = links.find((x) => x.id === id);
    if (sh === 'make') make(); if (sh === 'copy') copy(PAGE + id, 'The link is copied.'); if (sh === 'key') copy(`${PAGE}${id}.${l.key}`, 'The delete link is copied. Keep it to yourself.');
    if (sh === 'long') copy(long, 'The long link is copied.'); if (sh === 'file') file();
    if (sh === 'ask') { asked = id; view(); body.querySelector(`[data-sh=no][data-id="${id}"]`)?.focus(); } if (sh === 'no') { asked = ''; view(); body.querySelector(`[data-sh=ask][data-id="${id}"]`)?.focus(); }
    if (sh === 'gone') { await drop(id, l.key); view(); }
    if (sh === 'arrived') { const [i, key] = id.split('.'); await drop(i, key); body.innerHTML = `<p role="status">${esc(told)}</p>`; $('shx').focus(); }
  };
  body.addEventListener('toggle', (ev) => { if (ev.target.id === 'shlong') askedOpen = ev.target.open; }, true);
  return {
    async show() { told = ''; asked = ''; askedOpen = false; $('sh').textContent = 'Share this architecture'; long = await toLink(design()).catch(() => ''); view(); box.showModal(); (body.querySelector('.main') || $('shx')).focus({ preventScroll: true }); },
    /** Someone opened a delete link. */
    confirm({ id, key }) { $('sh').textContent = 'Delete this shared drawing?'; body.innerHTML = `<p>The link stops working for everyone. Copies people have already opened are theirs to keep.</p><p class="row"><button type="button" class="main" data-sh="arrived" data-id="${esc(`${id}.${key}`)}">Delete it</button></p>`; if (!box.open) box.showModal(); $('shx').focus(); },
  };
}
