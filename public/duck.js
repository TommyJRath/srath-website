// Inspector Bill, the rubber duck who waddles along the bottom of srath.dk. Click him to chat.
// Plain JavaScript, no dependencies. Loaded on every page by the site template when content/site.json has "duck".
//
// - Chat: his replies come from the SRATH relay on Cloudflare (relay/src/duck.js), which asks Claude, Anthropic's
//   AI model, and caps how much it can spend. The conversation is kept in this tab's sessionStorage, so it follows
//   you from page to page and is gone when the tab closes.
// - Commands: typing /bread, /pet and so on in your bubble plays with him right here in the browser. They never
//   reach the server and cost nothing.
// - Attitude: how you treat him (throwing him, feeding him bread...) moves a score from -100 to 100 that is kept
//   in this browser's localStorage, so he remembers you next time. It slowly drifts back to neutral. The score and
//   today's counts are sent along with your chat messages, so his replies match his mood.
(function () {
  'use strict';

  var script = document.currentScript;
  if (!script || document.querySelector('.game-root')) return;   // stays out of the way on game pages
  var STORE = 'duck:v1';
  var ATT_STORE = 'duck:attitude';
  var MAX_CHARS = 400;
  var SPEED = 38;                       // walking, pixels per second
  var GRAVITY = 2200;                   // pixels per second², when he's thrown
  var local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  var base = local ? 'http://127.0.0.1:8787' : (script.getAttribute('data-relay') || '').replace(/^ws/, 'http');
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var IDEAS = ['An app for my phone', 'A game to play', 'I need to get in touch', 'Help finding a bug in my code'];
  var GREETINGS = {
    Devoted: '*doffs deerstalker* My dearest friend, you have returned! Inspector Bill, entirely at your service. Now then, what are you looking for on the site today?',
    Friendly: '*adjusts monocle* Ah, a familiar face! Capital. Inspector Bill of the Yard, at your service. What are you looking for on the site today? An app, a tool, a game?',
    Neutral: '*adjusts monocle* Good day. Inspector Bill of the Yard, at your service. Pray tell, what are you looking for on this site? An app, a tool, a game, or a culprit in your code?',
    Wary: '*eyes you through his monocle* Inspector Bill. Keep your hands where I can see them, if you please. What are you looking for on this site?',
    Grudge: '*turns his back* Hmph. You again. I suppose you want help finding something on the site. An apology might help. Or bread.',
  };
  var IDLE_LINES = {
    Devoted: ['*hums a music-hall tune*', 'A splendid fellow, you are!', '*doffs his hat to you*', 'Quack! ♥'],
    Friendly: ['Quack.', '*polishes monocle*', 'Elementary.', 'I say, any bugs to report?', '*consults pocket watch*'],
    Neutral: ['Quack.', '*examines a crumb*', 'Hmm… most singular.', '*polishes monocle*', 'Elementary.', '*consults pocket watch*', 'The game is afoot!'],
    Wary: ['*keeps a beady eye on you*', 'Hmph.', 'I have my eye on you.', '*mutters about ruffians*'],
    Grudge: ['*ignores you pointedly*', 'Hmph!', 'I am still awaiting your apology.', '*sulks magnificently*'],
  };
  var ERRORS = {
    'budget day': '*yawns* The inspector has closed his casebook for the day. Do call again tomorrow!',
    'budget month': '*snores* The inspector is taking the sea air until next month.',
    'slow down': '*raises a wing* One clue at a time, my dear fellow. Pray try again shortly.',
    asleep: '*snores softly* The inspector is off duty at present.',
    unreachable: '*raps on the door* Good heavens, the inspector’s office isn’t answering. He may be off duty; do try again later.',
  };

  var DUCK_SVG = '<svg viewBox="-2 -4 68 68" aria-hidden="true">' +
    '<ellipse class="dk-shadow" cx="32" cy="62" rx="18" ry="2.5" fill="#000" opacity=".25"/>' +
    // Legs and webbed feet, behind the body; they step in turn while he walks (duck.css).
    '<g class="dk-leg dk-leg-back"><path d="M27 48 V59.5" stroke="#c97f22" stroke-width="2.4" stroke-linecap="round"/><path d="M24.5 61 H33.5 L30.5 57.5 Q27.5 57.5 24.5 61 Z" fill="#c97f22"/></g>' +
    '<g class="dk-leg dk-leg-front"><path d="M37 48 V59.5" stroke="#e8a33d" stroke-width="2.4" stroke-linecap="round"/><path d="M34.5 61 H43.5 L40.5 57.5 Q37.5 57.5 34.5 61 Z" fill="#e8a33d"/></g>' +
    '<g transform="translate(0 -4)">' +
    '<path d="M10 40 Q8 28 18 30 Q26 32 30 36 L48 36 Q56 40 52 50 Q48 58 32 58 Q14 58 10 40 Z" fill="#f2c94c"/>' +
    '<path class="dk-wing" d="M18 42 Q26 40 34 46 Q26 50 18 46 Z" fill="#e0b23a"/>' +
    '<circle cx="42" cy="26" r="12" fill="#f2c94c"/>' +
    '<ellipse class="dk-blush" cx="39" cy="31" rx="3.6" ry="2" fill="#e8806a" opacity="0"/>' +
    '<path class="dk-beak" d="M52 27 Q62 26 61 30 Q58 33 51 31 Z" fill="#e8a33d"/>' +
    '<circle class="dk-eye" cx="45" cy="23" r="2.2" fill="#1b1916"/>' +
    // Monocle: a dark rim so it shows against his yellow head, tinted glass with a glint, and a chain.
    '<g class="dk-mono"><path d="M44 29 Q43 35 36 37" fill="none" stroke="#4a3a24" stroke-width="1.1" stroke-dasharray="1.6 .9"/>' +
    '<circle class="dk-monocle" cx="45.5" cy="23" r="5.4" fill="#cfe3f2" fill-opacity=".35" stroke="#3d2f1c" stroke-width="2"/>' +
    '<path d="M42.6 20.6 Q44 19 46 19.2" fill="none" stroke="#fff" stroke-width="1.1" stroke-linecap="round" opacity=".9"/></g>' +
    // Sunglasses, in summer, instead of the monocle.
    '<g class="dk-shades"><path d="M35 21.5 H56" stroke="#1b1916" stroke-width="1.4"/><path d="M38.5 20 H50.5 Q51 27 45 27.5 Q38.5 27 38.5 20 Z" fill="#1b1916"/><path d="M41 21.5 L44 21.5" stroke="#7aa7d6" stroke-width="1.2" stroke-linecap="round"/></g>' +
    // An angry brow over the monocle, shown when he's Wary or holds a Grudge.
    '<path class="dk-brow" d="M39.5 17.6 L51.5 19.6" stroke="#3d2f1c" stroke-width="2.4" stroke-linecap="round" opacity="0"/>' +
    // Deerstalker: checked crown, peaks at the front and back, a band, and the ear flaps tied in a bow on top.
    '<g class="dk-hat dk-hat-deer"><path d="M33 15.5 Q25 14.2 21.5 17.6 Q27 19.4 33.5 17.6 Z" fill="#6f5434"/>' +
    '<path d="M51 15.5 Q59 14.2 62.5 17.6 Q57 19.4 50.5 17.6 Z" fill="#6f5434"/>' +
    '<path d="M31 16.5 Q30.5 4 42 4 Q53.5 4 53 16.5 Z" fill="#9a7448"/>' +
    '<path d="M36.5 16.5 Q35.5 8 42 4.2 M47.5 16.5 Q48.5 8 42 4.2 M42 4.2 V16.5 M31.3 12 Q42 9.6 52.7 12 M32.6 7.8 Q42 5.6 51.4 7.8" fill="none" stroke="#6f5434" stroke-width=".7" opacity=".85"/>' +
    '<path d="M30.6 14.6 H53.4 V17.6 H30.6 Z" fill="#5a4329"/>' +
    '<path d="M42 4.4 Q37.5 0 37.6 3.6 Q38.4 5.4 42 4.4 Z M42 4.4 Q46.5 0 46.4 3.6 Q45.6 5.4 42 4.4 Z" fill="#6f5434"/>' +
    '<circle cx="42" cy="4.3" r="1" fill="#5a4329"/></g>' +
    // Santa hat (December): a red cap drooping backwards, a white band and a bobble.
    '<g class="dk-hat dk-hat-santa"><path d="M31 17 Q30 5 42 4 Q50 4 52 10 Q46 6 36 9 Q28 13 24 20 L31 17 Z" fill="#c8402f"/><path d="M31 17 Q31 6 42 4.5 Q52 5 53 17 Z" fill="#c8402f"/>' +
    '<path d="M30 14.6 H54 Q55 18.5 54 19 H30 Q29 18.5 30 14.6 Z" fill="#fff6ea"/><circle cx="23.5" cy="20.5" r="3" fill="#fff6ea"/></g>' +
    // Night cap (late at night): striped, with a long floppy tip.
    '<g class="dk-hat dk-hat-night"><path d="M31 17 Q31 6 42 5 Q48 5 51 9 Q40 7 32 14 Q24 21 19 30 Q17 22 24 16 Z" fill="#5b7fb8"/><path d="M31 17 Q31 6 42 5 Q52 5 53 17 Z" fill="#5b7fb8"/>' +
    '<path d="M33 10 Q42 7 51 10 M31.5 14 Q42 11 53 14 M25 18 Q22 22 21 26" stroke="#dfe8f5" stroke-width="1.6" fill="none"/><circle cx="19" cy="30.5" r="2.6" fill="#dfe8f5"/></g>' +
    // Top hat and bowler (picked with /hat), and Constable Dave's helmet, which either of them can wear.
    '<g class="dk-hat dk-hat-top"><path d="M33.5 16 L34 0.5 Q42 -1 50 0.5 L50.5 16 Z" fill="#3d3833" stroke="#8a7d6e" stroke-width=".9"/><path d="M33.8 11.4 H50.2 V14.6 H33.8 Z" fill="#8a2f2a"/>' +
    '<path d="M36 2 V10" stroke="#6e655b" stroke-width="1.2" stroke-linecap="round" opacity=".7"/><ellipse cx="42" cy="16.6" rx="13" ry="2.4" fill="#2f2b27" stroke="#8a7d6e" stroke-width=".9"/></g>' +
    '<g class="dk-hat dk-hat-bowler"><path d="M32 16 Q31 4 42 4 Q53 4 52 16 Z" fill="#6b5240" stroke="#3a2b20" stroke-width=".9"/><path d="M32 13 H52 V15.6 H32 Z" fill="#3a2b20"/>' +
    '<path d="M36 8 Q39 5.6 43 5.4" stroke="#9a7c62" stroke-width="1.1" fill="none" stroke-linecap="round"/><path d="M27 17.4 Q42 13.6 57 17.4 Q42 19.8 27 17.4 Z" fill="#5a4434" stroke="#3a2b20" stroke-width=".8"/></g>' +
    '<g class="dk-hat dk-hat-helmet"><path d="M30.5 17.5 Q30 1 42 -3 Q54 1 53.5 17.5 Z" fill="#1f2a44"/><path d="M29 16 H55 V19 H29 Z" fill="#141c30"/>' +
    '<circle cx="42" cy="-3" r="1.7" fill="#c9ced8"/><path d="M42 6 L44.5 9.8 L42 13.6 L39.5 9.8 Z" fill="#c9ced8"/></g>' +
    // A jack-o’-lantern under his wing (Halloween) and a cup of coffee (Monday mornings).
    '<g class="dk-pumpkin"><ellipse cx="19" cy="49" rx="7.5" ry="6.5" fill="#e8822a" stroke="#a9551a" stroke-width="1"/><path d="M19 43 Q19 40 21 39" stroke="#5c7a2e" stroke-width="1.6" fill="none"/>' +
    '<path d="M15 47 L17 45 L18 47 Z M20 47 L22 45 L23 47 Z M15 51 Q19 54 23 51 Q19 52.5 15 51 Z" fill="#3a1d08"/></g>' +
    '<g class="dk-coffee"><path d="M23 41 H31 L30 49 H24 Z" fill="#f4efe6" stroke="#5a4329" stroke-width="1"/><path d="M31 43 Q34 43 33.5 46 Q33 47.5 30.6 47" stroke="#5a4329" stroke-width="1" fill="none"/>' +
    '<path d="M25 39 Q24 37 25.5 35.5 M28 39 Q27 37 28.5 35" stroke="#c9c2b6" stroke-width=".9" fill="none" stroke-linecap="round"/></g>' +
    '</g></svg>';

  var PROP_SVG = {
    bread: '<svg viewBox="0 0 48 44" aria-hidden="true"><path d="M8 18 Q2 4 16 3 Q24 0 32 3 Q46 4 40 18 L38 40 Q38 42 36 42 H12 Q10 42 10 40 Z" fill="#c98a3d" stroke="#7a4e1d" stroke-width="2"/><path d="M12 19 Q8 8 18 7 Q24 5 30 7 Q40 8 36 19 L34.5 38 H13.5 Z" fill="#f6e0b0"/><g fill="#e3c88e"><circle cx="19" cy="18" r="1.3"/><circle cx="27" cy="24" r="1.1"/><circle cx="22" cy="31" r="1.2"/><circle cx="30" cy="14" r="1"/></g></svg>',
    sock: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M16 4 H30 V26 Q30 30 33 32 L40 36 Q46 40 41 45 Q38 47 33 44 L18 36 Q14 34 14 28 V4 Z" fill="#d8d0c0" stroke="#5a5144" stroke-width="2"/><path d="M14 8 H30 M14 13 H30" stroke="#7aa7d6" stroke-width="3"/><path d="M33 37 Q37 39 38 42" stroke="#b5a98f" stroke-width="2" fill="none"/><path d="M6 10 Q3 6 6 2 M9 16 Q5 12 8 8 M40 8 Q43 4 40 0" stroke="#93b86e" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>',
    bug: '<svg viewBox="0 0 40 28" aria-hidden="true"><g stroke="#1b1916" stroke-width="1.6" stroke-linecap="round"><path d="M12 18 L6 24 M18 20 L16 27 M24 20 L26 27 M28 18 L34 24 M14 12 L7 9 M26 12 L33 9"/></g><ellipse cx="20" cy="15" rx="11" ry="8" fill="#d4573f" stroke="#1b1916" stroke-width="1.6"/><path d="M20 7 V23" stroke="#1b1916" stroke-width="1.3"/><circle cx="16" cy="13" r="1.8" fill="#1b1916"/><circle cx="24" cy="17" r="1.6" fill="#1b1916"/><circle cx="31.5" cy="14" r="4" fill="#1b1916"/><path d="M33 10 Q36 6 39 6 M34 11 Q38 9 40 10" stroke="#1b1916" stroke-width="1.2" fill="none"/></svg>',
    tub: '<svg viewBox="0 0 120 70" aria-hidden="true"><path d="M8 26 H112 Q112 54 92 60 H28 Q8 54 8 26 Z" fill="#e3e9ee" stroke="#5a6470" stroke-width="3"/><path d="M4 22 H116 V30 H4 Z" fill="#f4f7f9" stroke="#5a6470" stroke-width="3" rx="3"/><path d="M28 60 L22 69 M92 60 L98 69" stroke="#5a6470" stroke-width="4" stroke-linecap="round"/><g fill="#fff" stroke="#b8c4cf" stroke-width="1.2"><circle cx="20" cy="20" r="7"/><circle cx="32" cy="16" r="9"/><circle cx="46" cy="20" r="6"/><circle cx="80" cy="18" r="8"/><circle cx="94" cy="15" r="10"/><circle cx="106" cy="20" r="6"/></g></svg>',
  };

  // ---------------------------------------------------------------------------
  // Helpers

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function vw() { return document.documentElement.clientWidth; }

  // Paths like /tools/faktura/ in his replies become links.
  var PATH = /(\/(?:apps|tools|games|design|privacy|contact|partners)\/(?:[a-z0-9-]+\/)*)/g;
  // Only pages that really exist become links (from the sitemap), so a page he imagines isn't a broken link.
  var pages = null;
  function loadPages() {
    if (pages) return;
    pages = {};
    fetch('/sitemap.xml').then(function (r) { return r.ok ? r.text() : ''; }).then(function (xml) {
      xml.replace(/<loc>https?:\/\/[^/<]+(\/[^<]*)<\/loc>/g, function (m, path) { pages[path] = true; return m; });
    }).catch(function () { /* no sitemap: section pages still link */ });
  }
  function isPage(path) {
    return /^\/[a-z]+\/$/.test(path) || !!(pages && pages[path]);   // a section like /contact/, or a page in the sitemap
  }

  function withLinks(text) {
    var frag = document.createDocumentFragment();
    var last = 0;
    text.replace(PATH, function (m, p, i) {
      if (!isPage(m)) return m;
      frag.appendChild(document.createTextNode(text.slice(last, i)));
      var a = el('a', null, m);
      a.href = m;
      frag.appendChild(a);
      last = i + m.length;
      return m;
    });
    frag.appendChild(document.createTextNode(text.slice(last)));
    return frag;
  }

  // Loose feathers: they flutter down from where he is, rock from side to side, settle on the bottom of the
  // screen and fade. One shared animation loop for all of them, and never more than 40 at a time.
  var FEATHER_SVG = '<svg viewBox="0 0 20 34" aria-hidden="true"><path d="M10 33 Q9 20 10 2" stroke="#c99a2e" stroke-width="1.2" fill="none"/>' +
    '<path d="M10 3 Q2 9 3 18 Q4 25 10 30 Q16 24 17 17 Q17 8 10 3 Z" fill="#f2c94c" stroke="#d9ab3a" stroke-width=".8"/>' +
    '<path d="M10 9 L5 13 M10 14 L4 18 M10 19 L5 23 M10 9 L15 12 M10 14 L16 17 M10 19 L15 22" stroke="#e0b23a" stroke-width=".7"/></svg>';
  var feathers = [], featherLoop = false;
  function shed(count) {
    var cx = x + W / 2, cy = y + W * 0.55;     // from his body, in pixels above the bottom of the screen
    for (var i = 0; i < count && feathers.length < 40; i++) {
      var f = { el: el('span', 'dk-feather'), x: cx + (Math.random() - 0.5) * W * 0.6, y: cy + (Math.random() - 0.3) * W * 0.4,
        vx: (Math.random() - 0.5) * 160, vy: 40 + Math.random() * 90, phase: Math.random() * 6.3, spin: (Math.random() - 0.5) * 2, t: 0, landed: 0 };
      f.el.innerHTML = FEATHER_SVG;
      f.el.style.setProperty('--s', (0.7 + Math.random() * 0.5).toFixed(2));
      document.body.appendChild(f.el);
      feathers.push(f);
    }
    if (!featherLoop) { featherLoop = true; requestAnimationFrame(flutter); }
  }
  var flutterLast = 0;
  function flutter(now) {
    var dt = flutterLast ? Math.min(0.05, (now - flutterLast) / 1000) : 0;
    flutterLast = now;
    feathers = feathers.filter(function (f) {
      f.t += dt;
      if (!f.landed) {
        f.vy -= 260 * dt;                        // a short puff upwards, then a slow fall...
        if (f.vy < -55) f.vy = -55;              // ...held back by the air
        f.vx *= 1 - 1.5 * dt;
        f.x += (f.vx + Math.sin(f.t * 3 + f.phase) * 38) * dt;
        f.y += f.vy * dt;
        if (f.y <= 0) { f.y = 0; f.landed = now; }
      }
      var tilt = f.landed ? 80 : Math.sin(f.t * 3 + f.phase) * 35 + f.spin * 20;
      f.el.style.transform = 'translate(' + f.x.toFixed(1) + 'px,' + (-f.y).toFixed(1) + 'px) rotate(' + tilt.toFixed(1) + 'deg)';
      if (f.landed && now - f.landed > 4000) f.el.classList.add('is-fading');
      if (f.landed && now - f.landed > 4600) { f.el.remove(); return false; }
      return true;
    });
    if (feathers.length) requestAnimationFrame(flutter); else { featherLoop = false; flutterLast = 0; }
  }

  // Little sounds, made on the spot with the Web Audio API (no sound files). Only after you've clicked something.
  var audio = null;
  var soft = false;                     // quieter squeaks while he's in the pond
  function sound(kind) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
      o.connect(g); g.connect(audio.destination);
      if (kind === 'squeak') {            // rubber duck squeak
        o.type = 'triangle';
        o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(1500, t + 0.06); o.frequency.exponentialRampToValueAtTime(700, t + 0.18);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(soft ? 0.03 : 0.09, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        o.start(t); o.stop(t + 0.21);
      } else {                            // quack
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(240, t + 0.22);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(soft ? 0.025 : 0.07, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
        o.start(t); o.stop(t + 0.26);
      }
    } catch (e) { /* no sound, no problem */ }
  }

  // ---------------------------------------------------------------------------
  // State: the conversation for this tab only, the attitude for this browser.

  var saved = loadJSON(sessionStorage, STORE);
  var convo = saved.convo || [];        // [{ role, content, page? }]
  var over = !!saved.over;
  if (saved.gone) return;               // "Shoo" hides him until the tab is closed

  function loadJSON(store, key) {
    try { return JSON.parse(store.getItem(key)) || {}; } catch (e) { return {}; }
  }
  function save(extra) {
    var data = { convo: convo, over: over, open: panelOpen, x: x };
    for (var k in extra) data[k] = extra[k];
    try { sessionStorage.setItem(STORE, JSON.stringify(data)); } catch (e) { /* private mode */ }
  }

  // Attitude: { score, t (last update), day, counts: { thrown: n, ... } for today }.
  var att = loadJSON(localStorage, ATT_STORE);
  function today() { return new Date().toISOString().slice(0, 10); }
  (function settle() {
    if (!Number.isFinite(att.score)) att = { score: 0, t: Date.now(), day: today(), counts: {} };
    // Grudges and crushes fade: one point closer to neutral for every 15 minutes away.
    var steps = Math.floor((Date.now() - (att.t || Date.now())) / (15 * 60 * 1000));
    if (steps > 0) att.score = att.score > 0 ? Math.max(0, att.score - steps) : Math.min(0, att.score + steps);
    if (att.day !== today()) { att.day = today(); att.counts = {}; }
    att.t = Date.now();
    att.recent = att.recent || {};      // when each kind of treat last counted in full: { fed: [times], ... }
    att.total = att.total || {};        // everything you've ever done to him: { thrown: 7, ... }
    att.log = att.log || [];            // the last few things you did, newest last: [{ e: 'thrown', t }]
  })();

  function tier() {
    var s = att.score;
    return s >= 60 ? 'Devoted' : s >= 20 ? 'Friendly' : s > -20 ? 'Neutral' : s > -60 ? 'Wary' : 'Grudge';
  }

  // Treats help less the more often you give them: the same kind within 10 minutes counts for less.
  function diminished(kind, full) {
    var now = Date.now();
    var times = (att.recent[kind] || []).filter(function (t) { return now - t < 10 * 60 * 1000; });
    times.push(now);
    att.recent[kind] = times;
    return Math.max(1, Math.round(full / times.length));
  }

  // Something happened to him: move the score, write it in his casebook, and let it show.
  function feel(delta, event) {
    var before = tier();
    att.score = clamp(att.score + delta, -100, 100);
    att.t = Date.now();
    if (event) {
      att.counts[event] = (att.counts[event] || 0) + 1;
      att.total[event] = (att.total[event] || 0) + 1;
      att.log.push({ e: event, t: Date.now() });
      if (att.log.length > 12) att.log.shift();
    }
    try { localStorage.setItem(ATT_STORE, JSON.stringify(att)); } catch (e) { /* private mode */ }
    showTier();
    if (delta >= 3) emote('heart');
    else if (delta <= -3) emote('anger');
    var after = tier();
    if (after !== before) {
      var better = delta > 0;
      // When his mood changes, he says why: it's about what you did, not his temper.
      var why = event ? whatYouDid(event, true) : '';
      setTimeout(function () {
        say(better ? { Devoted: 'My dearest friend! ♥', Friendly: 'You are a decent sort after all.', Neutral: 'Very well. We are square.', Wary: '...An improvement. Marginally.' }[after] || 'Hmph.'
          : { Friendly: 'Steady on.', Neutral: 'I say, that was uncalled for!', Wary: why ? why + ' I shall remember that.' : 'I shall remember that.', Grudge: why ? 'That is quite enough! ' + why + ' It\u2019s all in my casebook.' : 'That is quite enough! It\u2019s all in my casebook.' }[after] || 'Hmph!', 3200);
      }, 900);
    }
  }

  // His memory of you. What you did, in his words.
  var DID = {
    thrown: 'You threw me across the screen', dropped: 'You dropped me from a great height', shaken: 'You shook me like a cocktail',
    socked: 'You tried to feed me an old sock', rude: 'You were frightfully rude to me', woken: 'You woke me from my nap', solved: 'You solved a mystery with me',
    fed: 'You gave me bread', bathed: 'You ran me a bubble bath', petted: 'You gave me a pat', played: 'You let me chase a bug', hatted: 'You fetched my hat for me', kind: 'You said such kind things',
  };
  var BAD = { thrown: 1, dropped: 1, shaken: 1, socked: 1, rude: 1, woken: 1 };
  var NUMBERS = ['', 'once', 'twice', 'three times', 'four times', 'five times', 'six times', 'seven times', 'eight times', 'nine times', 'ten times'];

  function ago(t) {
    var mins = (Date.now() - t) / 60000;
    if (mins < 3) return 'just now';
    if (mins < 60) return 'a few minutes ago';
    if (new Date(t).toDateString() === new Date().toDateString()) return 'earlier today';
    if (mins < 48 * 60) return 'yesterday';
    return Math.round(mins / 1440) + ' days ago';
  }

  // "You threw me across the screen earlier today. Three times, in fact." withCount adds how often.
  function whatYouDid(event, withCount) {
    var n = att.counts[event] || 0;
    var line = DID[event] || '';
    if (withCount && n >= 2) line += ' ' + (NUMBERS[n] || n + ' times') + ' today!';
    else if (!withCount) line += '!';
    return line;
  }

  // The latest bad (or good) thing you did, as a sentence he can bring up, or '' if there's nothing.
  function remember(bad) {
    for (var i = att.log.length - 1; i >= 0; i--) {
      var it = att.log[i];
      if (!!BAD[it.e] !== bad || !DID[it.e]) continue;
      var line = DID[it.e] + ' ' + ago(it.t) + '.';
      var n = att.total[it.e] || 0;
      if (n >= 2) line += ' ' + (NUMBERS[n] || n + ' times').replace(/^./, function (c) { return c.toUpperCase(); }) + ', all told.';
      return line;
    }
    return '';
  }

  // Greetings: the opener depends on his mood, and he tells you what you did to earn it.
  function greeting() {
    var t = tier(), bad = remember(true), good = remember(false);
    if (t === 'Grudge') return bad ? '*turns his back* Hmph. I have not forgotten, you know. ' + bad + ' It is all written down in my casebook. An apology might help. Or bread.' : GREETINGS.Grudge;
    if (t === 'Wary') return bad ? '*eyes you through his monocle* Ah. It\u2019s you. ' + bad + ' Keep your hands where I can see them, if you please. What are you looking for on this site?' : GREETINGS.Wary;
    if (t === 'Devoted' && good) return '*doffs deerstalker* My dearest friend! ' + good + ' What a splendid fellow you are. Now then, what are you looking for on the site today?';
    if (t === 'Friendly' && good) return '*adjusts monocle* Ah, I remember you! ' + good + ' Capital. What are you looking for on the site today? An app, a tool, a game?';
    return GREETINGS[t];
  }

  // Now and then, while he wanders, he brings up something you did.
  var BAD_IDLE = { thrown: 'My tail feathers still ache from that throw.', dropped: 'Still dizzy from that fall.', shaken: 'Still seasick from all that shaking.', socked: 'I can still smell that sock.', woken: '*yawns pointedly*', rude: 'I haven\u2019t forgotten what you said.' };
  var GOOD_IDLE = { fed: 'Still thinking about that bread\u2026', bathed: 'Still squeaky clean, thanks to you.', petted: '*remembers the pat fondly*', played: 'That bug chase was capital sport!', hatted: '*taps hat* Still grateful you fetched this.', solved: 'What a splendid bit of detective work that was!', kind: 'You said such kind things.' };
  function idleLine(t) {
    var last = null;
    for (var i = att.log.length - 1; i >= 0 && !last; i--) {
      var e = att.log[i].e;
      if ((t === 'Wary' || t === 'Grudge') && BAD_IDLE[e]) last = BAD_IDLE[e];
      if ((t === 'Friendly' || t === 'Devoted') && GOOD_IDLE[e]) last = GOOD_IDLE[e];
    }
    if (!clue.found && cluePage && Math.random() < 0.15) return cluePage === location.pathname ? '*sniffs* I smell a clue nearby...' : 'I\u2019ve mislaid a clue somewhere on this site...';
    var dressed = outfitLines();
    if (dressed.length && Math.random() < 0.4) return pick(dressed);
    return last && Math.random() < 0.5 ? last : pick(IDLE_LINES[t]);
  }

  // ---------------------------------------------------------------------------
  // The duck

  var duck = el('button', 'dk');
  duck.type = 'button';
  duck.setAttribute('aria-label', 'Inspector Bill, the rubber duck. Click to chat with him, or drag to pick him up.');
  duck.setAttribute('aria-expanded', 'false');
  var spin = el('span', 'dk-spin');
  spin.innerHTML = '<span class="dk-body">' + DUCK_SVG + '</span>';
  duck.appendChild(spin);
  // A red and cream parachute, opened when you lift him up and let go gently.
  var chute = el('span', 'dk-chute');
  chute.setAttribute('aria-hidden', 'true');
  chute.innerHTML = '<svg viewBox="0 0 100 70"><g stroke="#5a4329" stroke-width="1" fill="none"><path d="M6 30 L44 68 M30 22 L46 68 M70 22 L54 68 M94 30 L56 68"/></g>' +
    '<path d="M4 31 Q4 2 50 2 Q96 2 96 31 Q84 25 72 31 Q61 24 50 31 Q39 24 28 31 Q16 25 4 31 Z" fill="#c8402f" stroke="#5a2018" stroke-width="2"/>' +
    '<path d="M28 31 Q30 8 50 2 Q38 10 39 28 Z M72 31 Q70 8 50 2 Q62 10 61 28 Z" fill="#f3e6c8"/></svg>';
  duck.appendChild(chute);
  var fx = el('span', 'dk-fx');
  fx.setAttribute('aria-hidden', 'true');
  duck.appendChild(fx);
  var quip = el('span', 'dk-quip');
  quip.setAttribute('aria-hidden', 'true');
  duck.appendChild(quip);
  document.body.appendChild(duck);

  var W = 64;
  var x = typeof saved.x === 'number' ? saved.x : 16 + Math.random() * Math.max(0, innerWidth - W - 32);
  var y = 0;                            // height above the bottom of the screen
  var rot = 0;
  var vx = 0, vy = 0;
  var target = x;
  var facing = 1;
  var pauseUntil = 0;
  var lastT = 0;
  var mode = 'walk';                    // walk | held | fly | chute | dazed | busy
  var chuteT = 0;
  var speedBoost = 1;
  var chase = null;                     // { prop, onCatch } while he goes after something
  var cursorX = null;
  var flight = null;                    // { thrown, top } during a flight

  function maxX() { return Math.max(0, vw() - W - 8); }

  function place() {
    W = duck.offsetWidth || 64;   // smaller on phones (duck.css)
    if (mode !== 'fly') x = clamp(x, 8, maxX());
    duck.style.transform = 'translate(' + x.toFixed(1) + 'px,' + (-y).toFixed(1) + 'px)';
    spin.style.transform = rot ? 'rotate(' + rot.toFixed(1) + 'deg)' : '';
    duck.classList.toggle('is-left', facing < 0);
    if (panelOpen) positionBubbles();
  }

  function showTier() { duck.setAttribute('data-tier', tier().toLowerCase()); }
  showTier();

  // What he wears depends on the time and date: a night cap late at night, a Santa hat in December, sunglasses
  // in summer, a pumpkin at Halloween and coffee on Monday mornings. (On this computer, ?duckdate=2026-10-31T23:00
  // pretends it's another time, for testing.)
  var fakeNow = local && /[?&]duckdate=([^&]+)/.exec(location.search);
  function clock() { return fakeNow ? new Date(decodeURIComponent(fakeNow[1])) : new Date(); }
  var outfit = {};
  // His hat: the one you picked with /hat (kept in local storage), or else the one for the time of year.
  var HATS = { deer: 'Deerstalker', top: 'Top hat', bowler: 'Bowler', santa: 'Santa hat', night: 'Night cap', helmet: 'Constable’s helmet' };
  var HAT_STORE = 'duck:hat';
  var picked = null;
  try { picked = HATS[localStorage.getItem(HAT_STORE)] ? localStorage.getItem(HAT_STORE) : null; } catch (e) {}
  var billHat = '';                     // what he has on now; null when it's lying on the floor
  var swapped = false;                  // wearing a hat that isn't his own (Dave's helmet, say)
  function ownHat() { return picked || (outfit.night ? 'night' : outfit.santa ? 'santa' : 'deer'); }
  function wearHat(kind) {
    billHat = kind;
    if (kind) duck.setAttribute('data-hat', kind);
    duck.classList.toggle('no-hat', !kind);
  }
  function dress() {
    var d = clock(), m = d.getMonth(), day = d.getDate(), h = d.getHours();
    outfit = {
      night: h >= 22 || h < 6,
      santa: m === 11,
      shades: m >= 5 && m <= 7 && h >= 8 && h < 20,
      pumpkin: m === 9 && day >= 24,
      coffee: d.getDay() === 1 && h >= 6 && h < 12,
    };
    if (billHat !== null && !swapped) wearHat(ownHat());   // not while his hat is on the floor or he's borrowed one
    duck.classList.toggle('has-shades', outfit.shades);
    duck.classList.toggle('has-pumpkin', outfit.pumpkin);
    duck.classList.toggle('has-coffee', outfit.coffee);
  }
  dress();
  setInterval(dress, 60000);
  function outfitLines() {
    var l = [];
    if (outfit.night) l.push('*yaaawn*', 'Is it bedtime yet?', '*rubs eyes with a wing*');
    if (outfit.santa) l.push('Season\u2019s greetings!', 'Ho ho... I mean, quack.', '*jingles faintly*');
    if (outfit.shades) l.push('*adjusts sunglasses* Splendid weather.', 'Too bright for deduction.');
    if (outfit.pumpkin) l.push('*holds up pumpkin* Spooky, what?', 'Boo. Quack.');
    if (outfit.coffee) l.push('*sips coffee* Mondays.', 'Not before my coffee, please.');
    return l;
  }

  function say(line, ms) {
    quip.textContent = line;
    duck.classList.add('is-quipping');
    clearTimeout(say.t);
    say.t = setTimeout(function () { duck.classList.remove('is-quipping'); }, ms || 2200);
  }

  // Hearts, anger marks, dizzy stars, music notes, bubbles: little symbols that float up from his head.
  var EMOTES = { heart: '♥', anger: '✖', note: '♪', star: '✦', bubble: '○', crumb: '•', z: 'z' };
  function emote(kind, count) {
    count = count || (kind === 'heart' ? 3 : 1);
    for (var i = 0; i < count; i++) {
      (function (i) {
        setTimeout(function () {
          var e = el('span', 'dk-emote dk-emote-' + kind, EMOTES[kind]);
          e.style.left = (35 + Math.random() * 40) + '%';
          fx.appendChild(e);
          setTimeout(function () { e.remove(); }, 1400);
        }, i * 180);
      })(i);
    }
  }

  function setMode(m) {
    mode = m;
    duck.classList.toggle('is-held', m === 'held');
    duck.classList.toggle('is-flying', m === 'fly');
    duck.classList.toggle('is-chuting', m === 'chute');
    duck.classList.toggle('is-dazed', m === 'dazed');
    duck.classList.toggle('is-napping', m === 'sleep' || (m === 'perch' && napOnPerch));
    if (m !== 'walk') duck.classList.remove('is-walking');
    if (m === 'fly' || m === 'chute') platforms = findPlatforms();
    clearInterval(setMode.z);
    if (m === 'sleep' || (m === 'perch' && napOnPerch)) setMode.z = setInterval(function () { if (!document.hidden) emote('z'); }, 1100);
  }

  // Where he wanders next depends on how he feels about you.
  function pickTarget(now) {
    var t = tier();
    var near = cursorX != null ? cursorX - W / 2 : null;
    if (near != null && t === 'Devoted' && Math.random() < 0.6) { target = clamp(near, 8, maxX()); return; }
    if (near != null && t === 'Friendly' && Math.random() < 0.3) { target = clamp(near, 8, maxX()); return; }
    if (near != null && (t === 'Wary' || t === 'Grudge') && Math.abs(near - x) < 180) {
      target = clamp(x + (x > near ? 220 : -220), 8, maxX());    // keeps his distance
      return;
    }
    // Late at night he sometimes nods off mid-walk.
    if (outfit.night && billHat && Math.random() < 0.2) { fallAsleep(); return; }
    // Now and then he hops up onto a heading or a card and has a nap there.
    if (!still && billHat && Math.random() < 0.06 && hopUp()) return;   // not without his hat
    if (Math.random() < 0.35) {
      pauseUntil = now + 2500 + Math.random() * 5000;
      duck.classList.remove('is-walking');
      if (t === 'Grudge' && near != null) { facing = near > x ? -1 : 1; place(); }   // turns his back on you
      else if (Math.random() < 0.5) { facing = -facing; place(); }
      if (Math.random() < 0.4) say(idleLine(t), 3000);
      if (t === 'Devoted' && Math.random() < 0.5) emote('heart');
      return;
    }
    var span = 120 + Math.random() * 360;
    target = clamp(x + (Math.random() < 0.5 ? -span : span), 8, maxX());
  }

  function step(now) {
    requestAnimationFrame(step);
    var dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0;
    lastT = now;
    if (mode === 'fly') return fly(dt);
    if (mode === 'chute') return floatDown(dt);
    // Safety net: walking always happens upright and on the ground. If he's somehow up in the air, he falls.
    if (mode === 'walk' && y > 0) { flight = { thrown: false, top: y }; vx = vy = 0; setMode('fly'); return; }
    if (mode === 'walk' && rot) { rot = 0; place(); }
    if (mode !== 'walk' || panelOpen || now < pauseUntil) return;
    if (!chase) {
      var wantHat = hatBillWants();
      if (wantHat) chase = { prop: wantHat, onCatch: function () { billPutsOn(wantHat, false); } };
    }
    if (chase) {
      target = clamp(chase.prop.x - W / 2 + chase.prop.w / 2, 8, maxX());
      if (Math.abs(target - x) < 10 && (!chase.prop.y || chase.prop.y < 20)) { var c = chase; chase = null; c.onCatch(); return; }
    }
    var d = target - x;
    if (Math.abs(d) < 2) {
      duck.classList.remove('is-walking');
      if (speedBoost > 1) {               // got away: he stops for a moment, his back still turned to you
        speedBoost = 1;
        clearTimeout(flee.t);
        duck.classList.remove('is-fleeing');
        pauseUntil = now + 1800;
        return;
      }
      if (!chase) pickTarget(now);
      return;
    }
    facing = d > 0 ? 1 : -1;
    duck.classList.add('is-walking');
    x += facing * Math.min(Math.abs(d), SPEED * speedBoost * (chase ? 1.8 : 1) * dt);
    place();
  }

  addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') cursorX = e.clientX; }, { passive: true });
  document.addEventListener('mouseleave', function () { cursorX = null; });

  // ---------------------------------------------------------------------------
  // Picking him up, throwing, dropping and shaking

  var grab = null;                      // { px, py, offX, offY, moved, samples: [{t, x, y}], turns: [times], dir }
  var dragged = false;                  // the click that ends a drag doesn't open the chat

  // He scurries away from the pointer at a quick waddle (back the other way if he's in a corner).
  function flee(fromX) {
    var away = fromX > x + W / 2 ? -1 : 1;
    if ((away < 0 && x < 60) || (away > 0 && x > maxX() - 60)) away = -away;
    target = clamp(x + away * 200, 8, maxX());
    chase = null;
    pauseUntil = 0;
    speedBoost = 6;
    duck.classList.add('is-fleeing');
    clearTimeout(flee.t);
    flee.t = setTimeout(function () { speedBoost = 1; duck.classList.remove('is-fleeing'); }, 1200);
  }

  duck.addEventListener('pointerdown', function (e) {
    if (mode === 'busy' || mode === 'fly') return;
    if (mode === 'chute') { rot = 0; }
    // When he holds a grudge, he sometimes dodges.
    if (tier() === 'Grudge' && mode === 'walk' && Math.random() < 0.4) {
      flee(e.clientX);
      say('Unhand me, you cad!');
      dragged = true;                   // and the click that follows doesn't open the chat
      setTimeout(function () { dragged = false; }, 300);
      e.preventDefault();
      return;
    }
    var r = duck.getBoundingClientRect();
    grab = { px: e.clientX, py: e.clientY, offX: e.clientX - r.left, offY: r.bottom - e.clientY, moved: false, samples: [], turns: [], dir: 0, lastX: e.clientX };
  });

  addEventListener('pointermove', function (e) {
    if (!grab) return;
    if (!grab.moved) {
      if (Math.hypot(e.clientX - grab.px, e.clientY - grab.py) < 6) return;
      grab.moved = true;
      dragged = true;
      if (mode === 'sleep' || (mode === 'perch' && napOnPerch)) wake(true);
      clearTimeout(perch.t);
      perchedOn = null;
      if (panelOpen) close();
      chase = null;
      setMode('held');
      sound('squeak');
      try { duck.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    }
    x = e.clientX - grab.offX;
    y = Math.max(0, innerHeight - e.clientY - grab.offY);
    var now = performance.now();
    grab.samples.push({ t: now, x: e.clientX, y: e.clientY });
    while (grab.samples.length > 2 && now - grab.samples[0].t > 90) grab.samples.shift();
    // Shaking: quick changes of direction while you hold him.
    var dx = e.clientX - grab.lastX;
    if (Math.abs(dx) > 12) {
      var dir = dx > 0 ? 1 : -1;
      if (grab.dir && dir !== grab.dir) { grab.turns.push(now); if (Math.abs(dx) > 20 && Math.random() < 0.5) shed(1); }
      grab.dir = dir;
      grab.lastX = e.clientX;
      grab.turns = grab.turns.filter(function (t) { return now - t < 1200; });
      if (grab.turns.length >= 5 && (!grab.shookAt || now - grab.shookAt > 2500)) {
        grab.shookAt = now;
        grab.turns = [];
        say(pick(['I say! Stop that at once!', 'Good heavens, I’m all of a dither!', 'I feel quite seasick!']));
        sound('squeak');
        feel(-6, 'shaken');
        shed(5);
      }
    }
    rot = clamp(dx * 1.5, -25, 25);
    place();
  });

  function release() {
    if (!grab) return;
    var g = grab;
    grab = null;
    if (!g.moved) return;
    setTimeout(function () { dragged = false; }, 0);
    // How fast he was moving as you let go, from the last tenth of a second only: if you held still
    // before letting go, he wasn't moving at all.
    var now = performance.now();
    var s = g.samples.filter(function (p) { return now - p.t < 100; }), a = s[0], b = s[s.length - 1];
    var moving = s.length >= 2 && b.t > a.t;
    var dt = moving ? (b.t - a.t) / 1000 : 1;
    vx = moving ? (b.x - a.x) / dt : 0;
    vy = moving ? (a.y - b.y) / dt : 0;     // up is positive
    var speed = Math.hypot(vx, vy);
    // Up in the air without much sideways speed (and not flung hard up or down): out comes the parachute.
    if (y > 50 && Math.abs(vx) < 450 && Math.abs(vy) < 900) {
      vx = clamp(vx * 0.2, -40, 40);
      chuteT = 0;
      setMode('chute');
      say(pick(['*pulls the ripcord* Tally-ho!', 'Parachute deployed! Most civilised.', '*floats* I say, what a splendid view.']), 2600);
      sound('squeak');
      return;
    }
    if (speed > 650 || y > 30) {
      flight = { thrown: speed > 650, top: y };
      vx = clamp(vx, -2500, 2500);
      vy = clamp(vy, -2500, 2500);
      setMode('fly');
    } else {
      y = 0; rot = 0;
      setMode('walk');
      target = x;
      pauseUntil = performance.now() + 1500;
      say('*straightens hat* Most undignified.');
      place();
      save();
    }
  }
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);

  // Flying through the air, bouncing off the edges of the screen.
  function fly(dt) {
    var prevY = y;
    vy -= GRAVITY * dt;
    x += vx * dt;
    y += vy * dt;
    // Headings, buttons and cards are platforms: falling onto one, he bounces off it, or settles there for a nap.
    if (vy < 0) {
      var mid = x + W / 2;
      for (var i = 0; i < platforms.length; i++) {
        var pl = platforms[i];
        if (prevY >= pl.y && y < pl.y && mid > pl.left && mid < pl.right) {
          y = pl.y;
          if (vy < -420 && !flight.gentle) { vy = -vy * 0.45; vx *= 0.8; sound('squeak'); }
          else { perch(pl); return; }
          break;
        }
      }
    }
    rot += vx * dt * 0.9;
    flight.top = Math.max(flight.top, y);
    var right = vw() - W, top = innerHeight - W;
    // Slammed into the sides or the top of the screen: the harder, the more feathers.
    if (x < 0) { slam(vx); x = 0; vx = Math.abs(vx) * 0.6; }
    if (x > right) { slam(vx); x = right; vx = -Math.abs(vx) * 0.6; }
    if (y > top) { slam(vy); y = top; vy = -Math.abs(vy) * 0.5; }
    if (y <= 0) {
      y = 0;
      if (vy < -320) {                    // bounce
        vy = -vy * 0.42;
        vx *= 0.7;
        sound('squeak');
      } else {
        land();
        return;
      }
    }
    place();
  }

  // Drifting down under the parachute, swaying gently.
  function floatDown(dt) {
    chuteT += dt;
    var prevY = y;
    y -= 70 * dt;
    x = clamp(x + (vx + Math.sin(chuteT * 1.6) * 22) * dt, 0, vw() - W);
    rot = Math.sin(chuteT * 1.6) * 9;
    // Floating down onto a heading or a card: he lands on it.
    for (var i = 0; i < platforms.length; i++) {
      var pl = platforms[i], mid = x + W / 2;
      if (prevY >= pl.y && y < pl.y && mid > pl.left + 10 && mid < pl.right - 10) { y = pl.y; perch(pl); return; }
    }
    if (y <= 0) {
      y = 0; rot = 0; vx = 0;
      target = x;
      setMode('walk');
      pauseUntil = performance.now() + 1500;
      say(pick(['*lands softly* Thank you for the lift.', 'A textbook landing, if I say so myself.', '*folds parachute neatly*']), 2600);
      place();
      save();
      return;
    }
    place();
  }

  function slam(speed) {
    sound('squeak');
    var hard = Math.abs(speed);
    if (hard > 350) shed(Math.min(7, 1 + Math.round(hard / 350)));
    if (hard > 1100) knockHat(speed);
  }

  function land() {
    var f = flight;
    flight = null;
    // Came down upside down after a spin: for a moment, the whole page turns upside down too.
    var angle = ((rot % 360) + 360) % 360;
    if (f.thrown && angle > 160 && angle < 200) flipPage();
    if (f.thrown && Math.random() < 0.35) knockHat(vx);
    vx = vy = 0;
    rot = 0;
    if (f.gentle) { target = x; setMode('walk'); place(); save(); return; }
    target = x;
    place();
    if (f.thrown || f.top > 160) {
      setMode('dazed');
      emote('star', 3);
      say(f.thrown ? pick(['QUAAACK!', 'Was that strictly NECESSARY?!', 'My monocle! Where is my monocle?!', 'I shall be writing to The Times about this!', 'You ruffian! You utter cad!']) : 'Oof! Mind how you go!', 2600);
      feel(f.thrown ? -12 : -4, f.thrown ? 'thrown' : 'dropped');
      // Only if he's still dazed: you may have picked him up (or thrown him again) in the meantime.
      setTimeout(function () { if (mode === 'dazed') { setMode('walk'); pauseUntil = performance.now() + 800; } }, 2600);
    } else {
      setMode('walk');
      say('*lands with dignity*');
    }
    save();
  }

  // ---------------------------------------------------------------------------
  // Platforms, perching and naps

  var platforms = [];
  var napOnPerch = false;
  var perchedOn = null;

  // The tops of headings, buttons and cards on screen, in his coordinates (height above the bottom of the screen).
  function findPlatforms() {
    var list = [];
    var els = document.querySelectorAll('main h1, main h2, main h3, main .card, main .btn, main button, header h1');
    for (var i = 0; i < els.length && list.length < 40; i++) {
      var e = els[i];
      if (e.closest('.dk-chat')) continue;
      var r = e.getBoundingClientRect(), top = r.top;
      // A heading's box is taller and wider than its words: stand on the letters of its first line instead.
      if (/^H[1-3]$/.test(e.tagName)) {
        var range = document.createRange();
        range.selectNodeContents(e);
        var line = range.getClientRects()[0];
        if (!line) continue;
        var size = parseFloat(getComputedStyle(e).fontSize) || 16;
        r = { left: line.left, right: line.right, width: line.width, height: line.height };
        top = line.top + (line.height - size) / 2 + size * 0.2;   // roughly the top of the capital letters
      }
      if (r.width < 70 || r.height < 12 || top < 40 || top > innerHeight - W - 10 || r.right < 0 || r.left > vw()) continue;
      list.push({ el: e, left: r.left, right: r.right, y: innerHeight - top });
    }
    return list;
  }

  function perch(pl) {
    flight = null;
    vx = vy = 0; rot = 0;
    perchedOn = pl;
    napOnPerch = outfit.night || Math.random() < 0.6;
    setMode('perch');
    place();
    say(napOnPerch ? pick(['*settles in for a nap*', 'A fine spot for forty winks.', '*yawns* Just resting my eyes.']) : pick(['A splendid vantage point!', '*surveys the page*', 'I can see my office from here.']), 2600);
    // He stays a while, then hops down by parachute.
    clearTimeout(perch.t);
    perch.t = setTimeout(function () { if (mode === 'perch') hopDown(); }, 20000 + Math.random() * 25000);
  }

  // Hop up onto something nearby: a jump aimed at the top of a heading or a card.
  function hopUp() {
    var list = findPlatforms().filter(function (p) { return p.y < innerHeight * 0.7 && p.y > 80; });
    if (!list.length) return false;
    var pl = pick(list);
    var tx = clamp(pl.left + Math.random() * (pl.right - pl.left) - W / 2, 0, vw() - W);
    var apex = pl.y + 30;
    var up = Math.sqrt(2 * GRAVITY * apex), t = up / GRAVITY + Math.sqrt(2 * 30 / GRAVITY);
    vx = (tx - x) / t; vy = up;
    flight = { thrown: false, top: y, gentle: true };
    say(pick(['Hup!', '*boing*', 'Up we go!']));
    setMode('fly');
    return true;
  }

  function hopDown(line) {
    clearTimeout(perch.t);
    perchedOn = null;
    vx = 0;
    if (line) say(line, 2600);
    if (y > 60) { chuteT = 0; setMode('chute'); } else { flight = { thrown: false, top: y, gentle: true }; vy = 0; setMode('fly'); }
  }

  // Scrolling moves what he sits on: he slides off with a squawk, and the parachute opens.
  addEventListener('scroll', function () {
    if (mode !== 'perch') return;
    sound('squeak');
    hopDown(pick(['WHOA! *squawk*', 'I say! The ground moved!', 'Earthquake! Women and ducks first!']));
  }, { passive: true });

  // Late at night he dozes off. A gentle click wakes him; grabbing him doesn't go down well.
  function fallAsleep() {
    setMode('sleep');
    say('*nods off* zzz...', 2200);
    clearTimeout(fallAsleep.t);
    fallAsleep.t = setTimeout(function () { if (mode === 'sleep') wake(false); }, 10000 + Math.random() * 15000);
  }
  function wake(rudely) {
    clearTimeout(fallAsleep.t);
    clearTimeout(perch.t);
    var was = mode;
    if (was === 'sleep') setMode('walk');
    if (rudely) {
      say(pick(['*startled* I was having the loveliest dream about bread!', 'GAH! Who goes there?!', 'Can a duck not nap in peace?!']), 2800);
      feel(-3, 'woken');
    } else if (was === 'sleep') {
      say(pick(['*snort* Wha-? On duty, on duty!', '*yawns* I was merely resting my eyes.', 'Hm? Oh! Good evening.']), 2600);
      pauseUntil = performance.now() + 1500;
    }
    duck.classList.remove('is-napping');
    clearInterval(setMode.z);
  }

  // Hats fly off. Thrown hard enough, Bill's hat (or Dave's helmet) lands on the floor. A duck without a hat
  // goes and puts on the nearest one lying about, his own or the other one's. You can also pick a hat up and
  // drop it on a bare head: Bill is most grateful, Dave just says cheers.
  var looseHats = [];
  function hatSvg(kind) {
    var g = duck.querySelector('.dk-hat-' + kind);
    return '<svg viewBox="16 -2 50 26" aria-hidden="true">' + g.outerHTML.replace('class="dk-hat ', 'class="') + '</svg>';
  }
  // who is 'bill' or the Dave object. gentle: he takes it off and drops it, instead of it flying.
  function dropHat(who, speed, gentle) {
    var isBill = who === 'bill', kind = isBill ? billHat : who.hat;
    if (!kind) return null;
    var ox = isBill ? x : who.x, oy = isBill ? y : who.y, side = speed > 0 ? -1 : 1;
    var h = { kind: kind, w: 46, x: ox + W * 0.35, y: oy + W * 0.75, spin: 0, landed: false,
      vx: gentle ? side * 60 : side * (120 + Math.random() * 200), vy: gentle ? 180 : 420 + Math.random() * 250 };
    h.el = el('span', 'dk-lost-hat');
    h.el.innerHTML = hatSvg(kind);
    document.body.appendChild(h.el);
    if (isBill) wearHat(null); else daveWears(who, null);
    looseHats.push(h);
    grabbableHat(h);
    hatFalls(h);
    return h;
  }
  function knockHat(speed) {
    if (!billHat) return;
    var h = dropHat('bill', speed);
    setTimeout(function () { say(h.kind === 'helmet' ? pick(['The helmet! Dave will never let me hear the end of it.', 'Blast, the helmet!']) : pick(['My HAT!', 'Good heavens, my hat!']), 1800); }, 500);
  }
  function takeHat(h, fade) {
    var i = looseHats.indexOf(h);
    if (i >= 0) looseHats.splice(i, 1);
    if (chase && chase.prop === h) chase = null;
    if (!fade) { h.el.remove(); return; }
    h.el.classList.add('is-fading');
    setTimeout(function () { h.el.remove(); }, 500);
  }
  function nearestHat(cx, only) {
    var best = null, bd = Infinity;
    looseHats.forEach(function (h) {
      if (!h.landed || h.held || (only && h.kind !== only)) return;
      var d = Math.abs(h.x + h.w / 2 - cx);
      if (d < bd) { bd = d; best = h; }
    });
    return best;
  }
  // The hat Bill would walk over and get: any hat when he has none, or his own when he's wearing someone else's.
  function hatBillWants() {
    if (!billHat) return nearestHat(x + W / 2);
    if (swapped) return nearestHat(x + W / 2, ownHat());
    return null;
  }
  function hatFalls(h) {
    h.landed = false;
    var last = performance.now();
    (function tick(now) {
      if (looseHats.indexOf(h) < 0 || h.held) return;
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      h.vy -= 1800 * dt;
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.spin += h.vx * dt * 2;
      if (h.x < 0) { h.x = 0; h.vx = Math.abs(h.vx) * 0.5; }
      if (h.x > vw() - h.w) { h.x = vw() - h.w; h.vx = -Math.abs(h.vx) * 0.5; }
      if (h.y <= 0) {
        h.y = 0;
        if (h.vy < -260) { h.vy = -h.vy * 0.35; h.vx *= 0.6; }
        else { h.landed = true; h.spin = 0; }
      }
      placeHat(h);
      if (!h.landed) requestAnimationFrame(tick);
    })(last);
  }
  function placeHat(h) { h.el.style.transform = 'translate(' + h.x.toFixed(1) + 'px,' + (-h.y).toFixed(1) + 'px) rotate(' + h.spin.toFixed(0) + 'deg)'; }

  // A hat nobody wants (both ducks have one on, or Dave has gone home with his head bare) fades away after a while.
  setInterval(function () {
    var now = Date.now();
    looseHats.slice().forEach(function (h) {
      var wanted = !billHat || (swapped && h.kind === ownHat()) || (dave && !dave.hat && !dave.leaving);
      if (h.held || !h.landed || wanted) { h.idle = 0; return; }
      if (!h.idle) h.idle = now;
      else if (now - h.idle > 20000) takeHat(h, true);
    });
  }, 2000);

  // Pick a hat up and drop it on a bare head. Let go anywhere else and it falls again.
  function grabbableHat(h) {
    h.el.setAttribute('role', 'button');
    h.el.setAttribute('aria-label', HATS[h.kind] + '. Drag it onto a duck without a hat.');
    h.el.addEventListener('pointerdown', function (e) {
      if (looseHats.indexOf(h) < 0) return;
      e.preventDefault();
      h.held = true;
      h.idle = 0;
      h.spin = 0;
      if (chase && chase.prop === h) chase = null;
      h.el.classList.add('is-held');
      var dx = e.clientX - h.x, dy = (innerHeight - e.clientY) - h.y, samples = [];
      function move(ev) {
        h.x = clamp(ev.clientX - dx, 0, vw() - h.w);
        h.y = clamp(innerHeight - ev.clientY - dy, 0, innerHeight - 30);
        samples.push({ t: performance.now(), x: h.x, y: h.y });
        if (samples.length > 6) samples.shift();
        placeHat(h);
      }
      function up() {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', up);
        h.held = false;
        h.el.classList.remove('is-held');
        if (looseHats.indexOf(h) < 0) return;
        // Over a bare head? (the head is the top right part of a duck)
        var hx = h.x + h.w / 2, hy = h.y + 12;
        function onHead(dx0, dy0) { return Math.abs(hx - (dx0 + W * 0.62)) < 46 && Math.abs(hy - (dy0 + W * 0.8)) < 46; }
        if (!billHat && mode !== 'held' && mode !== 'fly' && onHead(x, y)) { billPutsOn(h, true); return; }
        if (dave && !dave.hat && dave.mode !== 'held' && dave.mode !== 'fly' && onHead(dave.x, dave.y)) { daveTakes(dave, h, true); return; }
        var a = samples[0], b = samples[samples.length - 1], dt = a && b ? (b.t - a.t) / 1000 : 0;
        h.vx = dt > 0.01 ? clamp((b.x - a.x) / dt, -900, 900) : 0;
        h.vy = dt > 0.01 ? clamp((b.y - a.y) / dt, -900, 900) : 0;
        hatFalls(h);
      }
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    });
  }

  function billPutsOn(h, byYou) {
    // Wearing someone else's and found his own: he leaves the borrowed one on the floor.
    if (billHat) dropHat('bill', facing, true);
    takeHat(h);
    wearHat(h.kind);
    swapped = h.kind !== ownHat();
    sound('squeak');
    var helmet = h.kind === 'helmet', daveBare = dave && !dave.hat;
    if (byYou) {
      feel(3, 'hatted');            // hearts come with the feeling
      say(!swapped ? pick(['My hat! Splendid, my dear fellow, most obliging.', '*straightens hat* Thank you kindly. A gentleman never forgets.', 'Ah, a fellow of good breeding! Much obliged.'])
        : helmet ? pick(['A constable’s helmet? Well. Needs must. Thank you.', '*adjusts helmet* Evening all. Don’t tell Dave.'])
        : pick(['Not my usual, but most obliging of you.', '*tries it on* Hm. Rather fetching, actually. Thank you.']), 2800);
    } else {
      say(!swapped ? pick(['*mutters* Fetch your own hat, they said...', '*plonks hat back on* Now, where was I?', 'A detective is nothing without his hat.'])
        : helmet ? pick(['*tries on the helmet* Evening all. Hm, it suits me.', 'Finders keepers, Constable.'])
        : pick(['*tries it on* Not my size, but it will do.', 'Any hat in a storm.']), 2600);
    }
    if (helmet && daveBare) setTimeout(function () { daveSay(pick(['Oi! That’s my helmet, sir!', 'Sir! That’s police property!'])); }, 900);
    pauseUntil = performance.now() + 1500;
  }

  // Dave's head: the helmet, or whatever he has picked up.
  function daveWears(d, kind) {
    d.hat = kind;
    if (kind) d.el.setAttribute('data-hat', kind);
    d.el.classList.toggle('no-hat', !kind);
  }
  function daveTakes(d, h, byYou) {
    takeHat(h);
    daveWears(d, h.kind);
    var his = h.kind === 'helmet';
    daveSay(byYou ? (his ? 'Cheers, guv! Can’t patrol without it.' : 'For me? Cheers, guv!') : his ? 'Ah, there it is.' : pick(['Ooh, very detective!', 'Does this make me an inspector?']));
    if (!his && mode === 'walk' && !panelOpen) setTimeout(function () { say(h.kind === ownHat() ? pick(['Dave! That is MY hat!', 'Constable, kindly return my hat.']) : 'Suits you, Dave. Barely.', 2600); }, 900);
  }

  // The page turns upside down for a moment.
  function flipPage() {
    if (still) return;
    var b = document.body;
    b.style.transformOrigin = '50% ' + (scrollY + innerHeight / 2) + 'px';
    document.documentElement.classList.add('dk-flipped');
    setTimeout(function () { document.documentElement.classList.remove('dk-flipped'); }, 1300);
    setTimeout(function () { b.style.transformOrigin = ''; say('...Did the whole world just turn upside down?', 3000); }, 2000);
  }

  // All those loose feathers tickle his beak.
  setInterval(function () {
    if (document.hidden || mode !== 'walk' || feathers.length < 3 || Math.random() > 0.3) return;
    var near = feathers.some(function (f) { return Math.abs(f.x - (x + W / 2)) < 160 && f.y < 120; });
    if (!near || performance.now() - (sneezeAt || 0) < 6000) return;
    sneezeAt = performance.now();
    say('*ACHOO!*', 1400);
    sound('squeak');
    duck.classList.add('is-sneezing');
    setTimeout(function () { duck.classList.remove('is-sneezing'); }, 450);
    if (feathers.length < 25) shed(2);
  }, 1000);
  var sneezeAt = 0;

  // He waves when you come back to the tab after a while.
  var awayAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { awayAt = Date.now(); return; }
    if (awayAt && Date.now() - awayAt > 20000 && mode === 'walk' && !panelOpen) {
      duck.classList.add('is-waving');
      setTimeout(function () { duck.classList.remove('is-waving'); }, 1600);
      say(pick(['Ah, you\u2019ve returned. I\u2019ve been minding the shop.', 'Welcome back! Nothing suspicious happened. Probably.']), 3200);
    }
  });

  // A long read: after three minutes on one page, he offers tea.
  setTimeout(function () {
    if (!document.hidden && mode === 'walk' && !panelOpen) say('You\u2019ve been reading this for quite some time. Shall I fetch tea?', 4000);
  }, 180000);

  // Typing in a form on the page: he comes over to have a look.
  var peekedAt = 0;
  document.addEventListener('input', function (e) {
    var f = e.target;
    if (!f || !f.closest || f.closest('.dk-chat') || mode !== 'walk' || panelOpen || Date.now() - peekedAt < 90000) return;
    peekedAt = Date.now();
    var r = f.getBoundingClientRect();
    target = clamp(r.left + r.width / 2 - W / 2, 8, maxX());
    pauseUntil = 0;
    var path = location.pathname;
    say(/faktura/.test(path) ? 'Writing an invoice, are we? Mind the VAT.' : /^\/tools\//.test(path) ? '*peers at your figures* Carry the one, I presume?' : '*peers over your shoulder* Do go on.', 3200);
  });

  // A click somewhere on the page: sometimes he waddles over to investigate.
  var probedAt = 0;
  document.addEventListener('click', function (e) {
    if (mode !== 'walk' || panelOpen || chase || Date.now() - probedAt < 20000 || Math.random() > 0.3) return;
    if (e.target.closest && e.target.closest('a, button, input, textarea, select, label, .dk, .dk-chat, .dk-prop')) return;
    probedAt = Date.now();
    var spot = { x: e.clientX - 10, w: 20, y: 0 };
    chase = { prop: spot, onCatch: function () {
      facing = spot.x > x ? 1 : -1;
      place();
      duck.classList.add('is-inspecting');
      setTimeout(function () { duck.classList.remove('is-inspecting'); }, 1600);
      say(pick(['*peers through magnifying glass* Hmm, a click. Most suspicious.', 'Fingerprints! ...No, just a click.', 'Nothing here but a click. I shall make a note.']), 3000);
    } };
    pauseUntil = 0;
  });

  // ---------------------------------------------------------------------------
  // Props: things that appear on the page. Food can be dragged to him; on the ground he goes and gets it.

  var props = [];

  function makeProp(kind, opts) {
    opts = opts || {};
    var p = { kind: kind, w: opts.w || 48, h: opts.h || 44, x: 0, y: 0, vy: 0, falling: false, gone: false };
    p.el = el('div', 'dk-prop dk-prop-' + kind);
    p.el.innerHTML = PROP_SVG[kind];
    p.el.style.width = p.w + 'px';
    p.el.style.height = p.h + 'px';
    p.x = opts.x != null ? opts.x : clamp(vw() / 2 - p.w / 2, 8, vw() - p.w - 8);
    p.y = opts.y != null ? opts.y : Math.min(innerHeight * 0.45, 320);
    p.place = function () { p.el.style.transform = 'translate(' + p.x.toFixed(1) + 'px,' + (-p.y).toFixed(1) + 'px)'; };
    p.remove = function (cls) {
      if (p.gone) return;
      p.gone = true;
      props = props.filter(function (q) { return q !== p; });
      if (cls) { p.el.classList.add(cls); setTimeout(function () { p.el.remove(); }, 500); } else p.el.remove();
    };
    p.place();
    document.body.appendChild(p.el);
    props.push(p);
    if (opts.draggable !== false) dragProp(p);
    if (opts.y == null) fall(p);
    setTimeout(function () { p.remove('is-fading'); }, 60000);   // tidies up after a minute
    return p;
  }

  function fall(p) {
    if (p.falling || p.gone) return;
    p.falling = true;
    var last = performance.now();
    (function tick(now) {
      if (p.gone || p.held) { p.falling = false; return; }
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      p.vy -= GRAVITY * dt;
      p.y += p.vy * dt;
      if (p.y <= 0) { p.y = 0; p.vy = 0; p.falling = false; p.place(); landed(p); return; }
      p.place();
      requestAnimationFrame(tick);
    })(last);
  }

  function overDuck(p) {
    var a = p.el.getBoundingClientRect(), b = duck.getBoundingClientRect();
    return a.right > b.left + 8 && a.left < b.right - 8 && a.bottom > b.top + 8 && a.top < b.bottom - 4;
  }

  function dragProp(p) {
    var off = null;
    p.el.addEventListener('pointerdown', function (e) {
      var r = p.el.getBoundingClientRect();
      off = { x: e.clientX - r.left, y: r.bottom - e.clientY };
      p.held = true;
      p.el.classList.add('is-held');
      try { p.el.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
      e.preventDefault();
    });
    p.el.addEventListener('pointermove', function (e) {
      if (!off) return;
      p.x = clamp(e.clientX - off.x, 0, vw() - p.w);
      p.y = clamp(innerHeight - e.clientY - off.y, 0, innerHeight - p.h);
      p.place();
    });
    function drop() {
      if (!off) return;
      off = null;
      p.held = false;
      p.el.classList.remove('is-held');
      if (overDuck(p)) given(p); else { p.vy = 0; fall(p); }
    }
    p.el.addEventListener('pointerup', drop);
    p.el.addEventListener('pointercancel', drop);
  }

  // You handed it to him.
  function given(p) {
    if (mode === 'held' || mode === 'fly') { p.vy = 0; fall(p); return; }
    if (p.kind === 'bread') eat(p);
    else if (p.kind === 'sock') sniffSock(p, true);
  }

  // It landed on the floor: he goes over to it (unless he's busy).
  function landed(p) {
    if (p.kind !== 'bread' && p.kind !== 'sock') return;
    setTimeout(function () {
      if (p.gone || p.held || mode !== 'walk') return;
      if (p.kind === 'bread') say(pick(['I say... is that BREAD?!', '*sniff sniff* By Jove, bread!']));
      else say('*sniff* Good heavens, what IS that smell?');
      chase = { prop: p, onCatch: function () { if (p.kind === 'bread') eat(p); else sniffSock(p, false); } };
      pauseUntil = 0;
    }, 400);
  }

  function busyFor(ms, cls, then) {
    chase = null;
    if (panelOpen) close();
    setMode('busy');
    if (cls) duck.classList.add(cls);
    setTimeout(function () {
      if (cls) duck.classList.remove(cls);
      setMode('walk');
      pauseUntil = performance.now() + 600;
      if (then) then();
    }, ms);
  }

  function eat(p) {
    p.remove('is-eaten');
    facing = p.x + p.w / 2 > x + W / 2 ? 1 : -1;
    place();
    sound('quack');
    emote('crumb', 4);
    var g = tier() === 'Grudge';
    say(g ? '*munches* ...This changes nothing, mind you. *keeps munching*' : pick(['*CHOMP CHOMP* Capital! Simply capital!', 'Sourdough? My dear fellow, you shouldn’t have!', '*nom nom* Case closed: delicious.']), 2400);
    busyFor(1600, 'is-eating', function () { feel(diminished('fed', 12), 'fed'); });
  }

  function sniffSock(p, handed) {
    facing = p.x + p.w / 2 > x + W / 2 ? 1 : -1;
    place();
    say(handed ? 'Good heavens, a SOCK?! *gags*' : '*kicks the sock away* Most unsanitary!', 2400);
    busyFor(900, 'is-disgusted', function () {
      // Off it goes.
      var dir = facing;
      p.el.classList.add('is-kicked');
      p.el.style.setProperty('--kick', (dir * 420) + 'px');
      setTimeout(function () { p.remove(); }, 700);
      if (handed) feel(-8, 'socked');
    });
  }

  // ---------------------------------------------------------------------------
  // Commands, typed in your bubble. None of them reach the server.

  var COMMANDS = {
    bread: { help: 'a slice of bread to give him (drag it to him)', run: function () {
      makeProp('bread');
      say(tier() === 'Grudge' ? '...Is that bread? *pretends not to look*' : 'I say! Is that for me?');
      return true;
    } },
    sock: { help: 'an old sock. He won’t like it.', run: function () {
      makeProp('sock');
      say('*sniff* Something smells... most irregular.');
      return true;
    } },
    pet: { help: 'give him a pat', run: function () {
      var g = tier() === 'Grudge';
      emote(g ? 'anger' : 'heart', g ? 1 : 4);
      sound('squeak');
      feel(g ? 1 : diminished('pet', 5), 'petted');
      return g ? '*flinches* Kindly keep your hands to yourself.' : pick(['*leans into it* Oh, I say, that’s rather pleasant.', '*contented quack*', 'A little to the left... splendid.']);
    } },
    bath: { help: 'run him a bubble bath', run: function () {
      bath();
      return true;
    } },
    bug: { help: 'release a bug for him to catch', run: function () {
      bugHunt();
      return true;
    } },
    dance: { help: 'he dances', run: function () {
      emote('note', 4);
      say(tier() === 'Grudge' ? '*dances a stiff, disapproving quadrille*' : '*performs a jaunty music-hall jig*', 3000);
      busyFor(3000, 'is-dancing');
      return true;
    } },
    quack: { help: 'he quacks', run: function () {
      sound('quack');
      return tier() === 'Grudge' ? '...quack. *pointedly*' : 'QUACK! *ahem* I do beg your pardon.';
    } },
    pond: { help: 'fill a pond for him to swim in', run: function () {
      if (!fillPond()) return 'I am already rather wet, thank you.';
      say('A pond! How delightful.', 2400);
      return true;
    } },
    dave: { help: 'summon Constable Dave', run: function () {
      if (dave) return 'Dave is already here. Somewhere. *sighs*';
      daveVisit();
      return true;
    } },
    case: { help: 'read his casebook about you', run: function () { return casebook(); } },
    interrogate: { help: 'interrogation mode, about your bug', run: function () {
      interrogating = !interrogating;
      chat.classList.toggle('is-interrogating', interrogating);
      positionBubbles();
      return interrogating ? '*switches on the lamp* Sit down. Now then. Tell me about this bug. From the beginning.' : '*switches off the lamp* Very well. You are free to go.';
    } },
    clue: { help: 'a hint about today\u2019s hidden clue', run: function () { return clueHint(); } },
    hat: { help: 'pick a hat for him', run: function (arg) { return pickHat(arg); } },
    help: { help: 'this list', run: function () {
      return 'My repertoire, at your service: ' + Object.keys(COMMANDS).map(function (k) { return '/' + k; }).join(', ') + '. Or simply converse with me, of course.';
    } },
  };

  // /hat on its own shows the hats as buttons; /hat top (or a button) puts one on. /hat auto goes back to the
  // hat for the time of year.
  var choices = null;                   // buttons to show in your bubble after his reply
  var HAT_WORDS = { deerstalker: 'deer', tophat: 'top', 'top hat': 'top', christmas: 'santa', nightcap: 'night', 'night cap': 'night', dave: 'helmet', police: 'helmet', season: 'auto', seasonal: 'auto', default: 'auto' };
  var PUT_ON = {
    deer: '*dons the deerstalker* Ah, that\u2019s more like it. The game is afoot!',
    top: '*doffs and dons the top hat* Most distinguished. I feel positively Victorian.',
    bowler: '*tilts the bowler* Very City of London. Shall we take tea?',
    santa: '*pulls on the Santa hat* Ho ho... I mean, quack.',
    night: '*pulls on the night cap* I may just close my eyes for a moment...',
    helmet: '*puts on a constable\u2019s helmet* Evening all. Don\u2019t tell Dave.',
  };
  function pickHat(arg) {
    var k = HAT_WORDS[arg] || arg;
    if (!k || (!HATS[k] && k !== 'auto')) {
      choices = Object.keys(HATS).map(function (h) { return [HATS[h], '/hat ' + h]; }).concat([['For the season', '/hat auto']]);
      return arg ? 'I\u2019m afraid I own no such hat. Choose from my wardrobe:' : '*opens the hatbox* Which shall it be?';
    }
    picked = k === 'auto' ? null : k;
    try { if (picked) localStorage.setItem(HAT_STORE, picked); else localStorage.removeItem(HAT_STORE); } catch (e) {}
    // A hat of his lying on the floor is put away; one of Dave's stays for Dave.
    if (swapped && billHat === 'helmet' && dave) dropHat('bill', facing, true);   // Dave's helmet goes back on the floor for him
    looseHats.slice().forEach(function (h) { if (h.kind !== 'helmet' || !dave) takeHat(h, true); });
    wearHat(ownHat());
    swapped = false;
    sound('squeak');
    emote('star', 2);
    return k === 'auto' ? '*puts on his ' + HATS[ownHat()].toLowerCase() + '* The proper hat for the time of year.' : PUT_ON[k];
  }

  function bath() {
    var tubW = 120, tubH = 70;
    var tub = el('div', 'dk-tub');
    tub.innerHTML = PROP_SVG.tub;
    var tx = clamp(x + W / 2 - tubW / 2, 4, vw() - tubW - 4);
    tub.style.transform = 'translateX(' + tx + 'px)';
    document.body.appendChild(tub);
    target = x = tx + tubW / 2 - W / 2;
    place();
    sound('squeak');
    var g = tier() === 'Grudge';
    say(g ? '...Very well. A bath. This changes nothing.' : 'A bath! How civilised. Splendid!', 3000);
    var bubbles = setInterval(function () { emote('bubble', 2); }, 400);
    busyFor(6000, 'is-bathing', function () {
      clearInterval(bubbles);
      tub.classList.add('is-fading');
      setTimeout(function () { tub.remove(); }, 500);
      say(g ? '*sniffs* I suppose I feel marginally cleaner.' : 'Squeaky clean and ready for duty!');
      feel(diminished('bath', 7), 'bathed');
    });
  }

  function bugHunt() {
    var fromLeft = x > vw() / 2;
    var p = makeProp('bug', { w: 40, h: 28, x: fromLeft ? -40 : vw(), y: 0, draggable: false });
    p.el.classList.toggle('is-flipped', !fromLeft);
    var dir = fromLeft ? 1 : -1, last = performance.now(), started = last, caught = false;
    say(tier() === 'Grudge' ? '...A bug? Purely professional interest, you understand.' : 'A BUG! The game is afoot!', 2400);
    chase = { prop: p, onCatch: function () {
      caught = true;
      p.remove('is-caught');
      emote('star', 2);
      sound('quack');
      say('Got you, you villain! Case closed.', 2400);
      feel(diminished('bug', 4), 'played');
    } };
    pauseUntil = 0;
    (function crawl(now) {
      if (caught || p.gone) return;
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // It scuttles along, and turns tail when he gets close.
      var gap = (p.x + p.w / 2) - (x + W / 2);
      if (Math.abs(gap) < 140) dir = gap > 0 ? 1 : -1;
      else if (Math.random() < 0.01) dir = -dir;
      p.x += dir * 62 * dt;
      if (p.x < 0) { p.x = 0; dir = 1; }
      if (p.x > vw() - p.w) { p.x = vw() - p.w; dir = -1; }
      p.el.classList.toggle('is-flipped', dir < 0);
      p.place();
      if (now - started > 15000) {
        chase = null;
        p.remove('is-fading');
        say('It escaped... but I shall have it next time.');
        return;
      }
      requestAnimationFrame(crawl);
    })(last);
  }

  // Constable Dave: Bill's well-meaning, hopeless colleague. Turns up now and then, walks the wrong way,
  // bumps into things and leaves again.
  var DAVE_SVG = DUCK_SVG.replace(/#f2c94c/g, '#f7df84');   // paler; he wears the helmet (data-hat="helmet")
  var DAVE_LINES = ['Has anyone seen my notebook?', 'I\u2019ve arrested a stapler, sir.', 'Is this the way to the station?', 'Evening all.', 'I\u2019m on the case! Which case?', 'Hello hello hello, what\u2019s all this then?'];
  var dave = null;
  function daveSay(line) {
    if (!dave) return;
    dave.quip.textContent = line;
    dave.el.classList.add('is-quipping');
    clearTimeout(dave.qt);
    dave.qt = setTimeout(function () { if (dave) dave.el.classList.remove('is-quipping'); }, 2400);
  }
  var DAVE_HELD = ['Am I under arrest?', 'Steady on, sir!', 'Ooh, I can see the station from here!', 'Is this regulation?', 'Put me down, I’m on duty!'];
  var DAVE_LANDED = ['Oof! Steady on!', 'I’m all right! I’m all right.', 'Right. Where was I?', 'That’ll go in my report.', 'Did anyone get the number of that cursor?'];
  var BILL_ON_DAVE = ['*sighs* Do put him down when you’re finished.', 'Leave the constable be. Actually... carry on.', 'He’ll only walk into a wall again, you know.', 'Most irregular. Though I can’t say he didn’t have it coming.'];
  function daveVisit() {
    if (dave || document.hidden) return;
    var fromLeft = x > vw() / 2;
    var d = { x: fromLeft ? -W : vw(), y: 0, vx: 0, vy: 0, rot: 0, mode: 'walk', dir: fromLeft ? 1 : -1, t: 0,
      el: el('div', 'dk dk-dave is-walking'), quip: el('span', 'dk-quip'), leaving: false, bumpAt: 0, thrownAt: 0, hat: null };
    d.el.setAttribute('aria-hidden', 'true');
    daveWears(d, 'helmet');
    d.el.innerHTML = '<span class="dk-spin"><span class="dk-body">' + DAVE_SVG + '</span></span>';
    d.el.appendChild(d.quip);
    document.body.appendChild(d.el);
    var dspin = d.el.querySelector('.dk-spin');
    dave = d;
    daveSay('Evening all.');
    setTimeout(function () { if (mode === 'walk') say('*sighs* Constable Dave.', 2600); }, 1800);

    function setDave(m) {
      d.mode = m;
      ['walking', 'held', 'flying', 'dazed'].forEach(function (k) { d.el.classList.remove('is-' + k); });
      d.el.classList.add('is-' + (m === 'walk' ? 'walking' : m === 'fly' ? 'flying' : m));
    }

    // Pick him up, shake him, throw him: the same physics as Bill, but no memory and no grudge.
    d.el.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      e.preventDefault();
      var r = d.el.getBoundingClientRect(), offX = e.clientX - r.left, offY = e.clientY - r.top, samples = [], last = 0;
      if (d.leaving) { d.leaving = false; d.t = 14; }   // grabbed on his way out: he stays a little longer
      setDave('held');
      d.rot = 0;
      daveSay(pick(DAVE_HELD));
      function move(ev) {
        d.x = clamp(ev.clientX - offX, -W / 2, vw() - W / 2);
        d.y = clamp(innerHeight - (ev.clientY - offY) - W, 0, innerHeight - W);
        var now = performance.now();
        samples.push({ t: now, x: d.x, y: d.y });
        while (samples.length && now - samples[0].t > 100) samples.shift();
        if (samples.length > 2) {
          var a = samples[samples.length - 3], b = samples[samples.length - 1];
          d.rot = clamp((b.x - a.x) * 0.6, -35, 35);         // swings as you wave him about
        }
        if (now - last > 16) { last = now; drawDave(); }
      }
      function up() {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', up);
        var a = samples[0], b = samples[samples.length - 1], dt = a && b ? (b.t - a.t) / 1000 : 0;
        d.vx = dt > 0.02 ? clamp((b.x - a.x) / dt, -2400, 2400) : 0;
        d.vy = dt > 0.02 ? clamp((b.y - a.y) / dt, -2400, 2400) : 0;
        d.thrownAt = performance.now();
        setDave('fly');
        if (Math.hypot(d.vx, d.vy) > 650 && mode === 'walk' && !panelOpen && Math.random() < 0.6) {
          setTimeout(function () { if (mode === 'walk' && !panelOpen) say(pick(BILL_ON_DAVE), 2800); }, 900);
        }
      }
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    });

    function drawDave() {
      d.el.style.transform = 'translate(' + d.x.toFixed(1) + 'px,' + (-d.y).toFixed(1) + 'px)';
      dspin.style.transform = d.rot ? 'rotate(' + d.rot.toFixed(1) + 'deg)' : '';
    }

    function flyDave(dt) {
      d.vy -= 1800 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.rot += d.vx * dt * 0.9;
      var hard = 0;
      if (d.x < 0) { d.x = 0; hard = Math.abs(d.vx); d.vx = Math.abs(d.vx) * 0.45; }
      if (d.x > vw() - W) { d.x = vw() - W; hard = Math.abs(d.vx); d.vx = -Math.abs(d.vx) * 0.45; }
      if (d.y > innerHeight - W) { d.y = innerHeight - W; hard = Math.abs(d.vy); d.vy = -Math.abs(d.vy) * 0.3; }
      if (hard > 700) daveSay('Oof!');
      if (hard > 1000 && d.hat) daveSay(dropHat(d, d.vx).kind === 'helmet' ? 'My helmet!' : 'Whoops, the hat!');   // a wall knocks his hat off
      if (d.y <= 0) {
        d.y = 0;
        if (d.vy < -500) { d.vy = -d.vy * 0.35; d.vx *= 0.7; return; }   // bounces
        var wasThrown = Math.hypot(d.vx, d.vy) > 300 || Math.abs(d.rot % 360) > 40;
        var lost = wasThrown && d.hat && Math.random() < 0.6 ? dropHat(d, d.vx) : null;   // and so does the landing, often
        d.vx = d.vy = 0;
        d.rot = 0;
        if (wasThrown) {
          setDave('dazed');
          daveSay(lost ? (lost.kind === 'helmet' ? pick(['My helmet! Where\u2019s my helmet?', 'I\u2019ve lost my helmet, sir!']) : 'Oops. Your hat, sir.') : pick(DAVE_LANDED));
          setTimeout(function () { if (dave === d && d.mode === 'dazed') setDave('walk'); }, 1400);
        } else setDave('walk');
      }
    }

    // Going home: he hands back a hat that isn't his, and takes his helmet if it's lying about.
    function daveLeaves() {
      d.leaving = true;
      if (d.hat && d.hat !== 'helmet') { dropHat(d, -d.dir, true); daveSay('Oh! This\u2019ll be yours, Inspector. Off I go.'); }
      else daveSay('Right you are, Inspector! Off I go.');
      var mine = !d.hat && nearestHat(d.x + W / 2, 'helmet');
      if (mine) { takeHat(mine, true); daveWears(d, 'helmet'); }
    }

    var last = performance.now(), nextLine = last + 5000, turnAt = last + 4000 + Math.random() * 4000;
    (function walk(now) {
      if (dave !== d) return;
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (d.mode === 'fly') flyDave(dt);
      if (d.mode === 'walk') {
        d.t += dt;
        if (!d.leaving && now > turnAt) { d.dir = -d.dir; turnAt = now + 3000 + Math.random() * 4000; }   // the wrong way, again
        if (!d.leaving && d.t > 24) daveLeaves();
        d.x += d.dir * 32 * dt;
        // Without a hat he goes and gets the nearest one, and for once walks the right way.
        if (!d.hat && !d.leaving) {
          var dh = nearestHat(d.x + W / 2);
          if (dh) {
            var gap = dh.x + dh.w / 2 - (d.x + W / 2);
            if (Math.abs(gap) < 8) daveTakes(d, dh, false);
            else d.dir = gap > 0 ? 1 : -1;
            turnAt = now + 3000;
          }
        }
        if (!d.leaving) {
          if (d.x < 4) { d.x = 4; d.dir = 1; daveSay('Oof.'); }
          if (d.x > vw() - W - 4) { d.x = vw() - W - 4; d.dir = -1; daveSay('Oof.'); }
          if (Math.abs(d.x - x) < W * 0.6 && y === 0 && now - d.bumpAt > 6000) {
            d.bumpAt = now;
            d.dir = d.x < x ? -1 : 1;
            daveSay('Oof. Sorry, guv.');
            if (mode === 'walk' && !panelOpen) say(pick(['Watch where you’re going, Dave!', '*sighs deeply*', 'Dave. DAVE.']), 2400);
          }
        }
        if (now > nextLine && !d.leaving) { daveSay(pick(DAVE_LINES)); nextLine = now + 5500 + Math.random() * 3000; }
      }
      drawDave();
      d.el.classList.toggle('is-left', d.mode === 'fly' ? d.vx < 0 : d.dir < 0);
      d.el.classList.toggle('is-swimming', !!pond && d.mode === 'walk');   // in the pond he swims too
      if (d.leaving && (d.x < -W - 20 || d.x > vw() + 20)) { d.el.remove(); dave = null; return; }
      requestAnimationFrame(walk);
    })(last);
  }
  setInterval(function () { if (!dave && Math.random() < 0.06) daveVisit(); }, 60000);   // about every quarter of an hour

  // The pond: water along the bottom of the screen for a while. He swims, and squeaks quietly.
  var pond = null;
  function fillPond() {
    if (pond) return false;
    pond = el('div', 'dk-pond');
    pond.setAttribute('aria-hidden', 'true');
    // Lily pads floating on the surface, some with a flower, spread out at random.
    var pads = 3 + Math.floor(vw() / 400), slot = 100 / pads;
    for (var i = 0; i < pads; i++) {
      var pad = el('span', 'dk-lily');
      var flower = Math.random() < 0.4;
      pad.innerHTML = '<svg viewBox="0 0 40 16" aria-hidden="true"><path d="M20 8 L36 3.5 A18 6.5 0 1 1 26 2 Z" fill="#4f8a3c"/><path d="M20 8 L36 3.5 A18 6.5 0 1 1 26 2 Z" fill="none" stroke="#3a6b2c" stroke-width="1"/>' +
        '<path d="M20 8 L8 4 M20 8 L10 12 M20 8 L28 13" stroke="#6aa553" stroke-width=".8"/>' +
        (flower ? '<g transform="translate(17 3)"><path d="M3 4 L0 0 L4 2 L6 -2 L8 2 L12 0 L9 4 Z" fill="#f2a7c3"/><circle cx="6" cy="3" r="1.4" fill="#f7d35a"/></g>' : '') + '</svg>';
      pad.style.left = (i * slot + Math.random() * slot * 0.6) + '%';
      pad.style.scale = (0.8 + Math.random() * 0.5).toFixed(2);
      pad.style.animationDelay = (-Math.random() * 3).toFixed(2) + 's';
      pond.appendChild(pad);
    }
    document.body.appendChild(pond);
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (pond) pond.classList.add('is-full'); }); });
    duck.classList.add('is-swimming');
    soft = true;
    clearTimeout(fillPond.t);
    fillPond.t = setTimeout(drainPond, 30000);
    return true;
  }
  function drainPond() {
    if (!pond) return;
    var p = pond;
    pond = null;
    p.classList.remove('is-full');
    duck.classList.remove('is-swimming');
    soft = false;
    setTimeout(function () { p.remove(); }, 1000);
    say('*shakes off the water* Bracing!', 2400);
  }

  // His casebook: everything you've ever done to him, as a police report.
  var WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  function counted(n, thing, things) { return (WORDS[n] || n) + ' (' + n + ') ' + (n === 1 ? thing : things); }
  function casebook() {
    var T = att.total || {}, ex = [];
    var EXHIBITS = [
      ['thrown', function (n) { return 'subject threw the inspector across the screen, ' + (NUMBERS[n] || n + ' times'); }],
      ['dropped', function (n) { return 'dropped him from a height, ' + (NUMBERS[n] || n + ' times'); }],
      ['shaken', function (n) { return 'shook him like a cocktail, ' + (NUMBERS[n] || n + ' times'); }],
      ['socked', function (n) { return counted(n, 'sock', 'socks') + ', offered as food'; }],
      ['woken', function (n) { return 'disturbed his nap, ' + (NUMBERS[n] || n + ' times'); }],
      ['rude', function (n) { return counted(n, 'rude remark', 'rude remarks'); }],
      ['fed', function (n) { return counted(n, 'slice of bread', 'slices of bread') + ', gratefully received'; }],
      ['bathed', function (n) { return counted(n, 'bubble bath', 'bubble baths'); }],
      ['petted', function (n) { return counted(n, 'pat on the head', 'pats on the head'); }],
      ['played', function (n) { return counted(n, 'bug', 'bugs') + ' caught together'; }],
      ['kind', function (n) { return counted(n, 'kind word', 'kind words') + ', or an apology'; }],
      ['solved', function (n) { return counted(n, 'mystery', 'mysteries') + ' solved together'; }],
    ];
    EXHIBITS.forEach(function (e) { if (T[e[0]]) ex.push(e[1](T[e[0]])); });
    if (!ex.length) return '*opens casebook* My file on you is blank. Suspiciously blank.';
    var verdict = { Devoted: 'a thoroughly splendid sort. Case dismissed, with affection.', Friendly: 'of good character, mostly.', Neutral: 'insufficient evidence. The file remains open.', Wary: 'a person of interest. I am watching you.', Grudge: 'GUILTY. Sentence: one (1) apology, or bread.' }[tier()];
    return '*opens casebook* CASE FILE, subject: you.\n' + ex.slice(0, 7).map(function (t, i) { return 'Exhibit ' + 'ABCDEFG'.charAt(i) + ': ' + t + '.'; }).join('\n') + '\nVerdict: ' + verdict;
  }

  // Interrogation mode: a lamp in your face, and he questions you about your bug in hard-boiled style.
  var interrogating = false;

  // The daily mystery: each day a tiny muddy footprint is hidden somewhere on one page of the site, the same
  // for everyone. Find it and click it, and he solves the case. Which page comes from the sitemap and the date.
  var CLUE_STORE = 'duck:clue';
  function dayKey() { var d = clock(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  var clue = loadJSON(localStorage, CLUE_STORE);
  if (clue.day !== dayKey()) clue = { day: dayKey(), found: false };
  var cluePage = null;
  var FOOTPRINT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22 Q9 22 8.5 18 L3 9 Q2.5 7.5 4 8 L9 12 L10 3.5 Q11 2 12 3.5 Q13 2 14 3.5 L15 12 L20 8 Q21.5 7.5 21 9 L15.5 18 Q15 22 12 22 Z" fill="#6b4a2b"/></svg>';
  fetch('/sitemap.xml').then(function (r) { return r.ok ? r.text() : ''; }).then(function (xml) {
    var list = [];
    xml.replace(/<loc>https?:\/\/[^/<]+(\/[^<]*)<\/loc>/g, function (m, path) { if (!/privacy/.test(path)) list.push(path); return m; });
    if (!list.length) return;
    list.sort();
    cluePage = list[hash(dayKey()) % list.length];
    if (!clue.found && cluePage === location.pathname) hideFootprint();
  }).catch(function () { /* no clue today */ });

  function hideFootprint() {
    var spots = [].filter.call(document.querySelectorAll('main h2, main h3, main p, main li'), function (e) {
      // Visible text only: not inside a closed <details>, a hidden tab or the chat.
      return e.textContent.trim().length > 20 && !e.closest('.dk-chat, details:not([open]), [hidden]') && e.getClientRects().length > 0;
    });
    if (!spots.length) return;
    var spot = spots[hash(dayKey() + '/spot') % spots.length];
    var fp = el('button', 'dk-footprint');
    fp.type = 'button';
    fp.setAttribute('aria-label', 'A tiny muddy footprint. Today\u2019s hidden clue!');
    fp.title = 'A tiny muddy footprint\u2026';
    fp.innerHTML = FOOTPRINT_SVG;
    fp.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); solveClue(fp); });
    spot.appendChild(fp);
  }

  function clueHint() {
    if (clue.found) return 'Today\u2019s case is closed, thanks to you! A fresh clue turns up tomorrow.';
    if (!cluePage) return 'I have mislaid a clue somewhere on this site... do give me a moment to think.';
    if (cluePage === location.pathname) return 'Warm... very warm! It is on this very page. Look closely for a tiny muddy footprint.';
    var section = cluePage === '/' ? 'the home page' : '/' + cluePage.split('/')[1] + '/';
    return 'I have lost a clue somewhere on this site today: a tiny muddy footprint. My hunch? Look around ' + section + '.';
  }

  function solveClue(fp) {
    if (clue.found) return;
    clue.found = true;
    try { localStorage.setItem(CLUE_STORE, JSON.stringify(clue)); } catch (e) { /* private mode */ }
    fp.classList.add('is-found');
    setTimeout(function () { fp.remove(); }, 700);
    sound('quack');
    emote('star', 4);
    feel(5, 'solved');
    var fallback = '*snaps casebook shut* CASE CLOSED! The footprint was mine all along: I stepped in the jam. Elementary. Splendid work, my dear fellow.';
    if (mode !== 'walk') { say('A footprint! Case solved!', 3000); return; }
    open();
    youBubble.hidden = true;
    thinkBill();
    if (!base) { sayBill(fallback); return; }
    fetch(base + '/duck', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ solved: location.pathname, attitude: { score: att.score, counts: att.counts, total: att.total } }),
    }).then(function (r) { return r.json(); }).catch(function () { return {}; }).then(function (data) {
      sayBill(data.reply || fallback);
      setTimeout(function () { if (panelOpen) showYou(); }, still ? 0 : 900);
    });
  }

  function runCommand(text) {
    var name = text.slice(1).trim().split(/\s+/)[0].toLowerCase();
    var cmd = COMMANDS[name];
    if (!cmd) return 'Hmm, “/' + name + '”? There is no such entry in my casebook. Try /help.';
    if (mode === 'held' || mode === 'fly' || mode === 'dazed') return 'Kindly allow me a moment to collect myself!';
    return cmd.run(text.slice(1).trim().split(/\s+/).slice(1).join(' ').toLowerCase());
  }

  // ---------------------------------------------------------------------------
  // Chat: two cartoon speech bubbles. Bill's pops up above him; yours pops up beside it, with the text box
  // in it. Only the latest exchange is shown, but the whole conversation is sent with each message, so he
  // remembers it.

  var panelOpen = false;
  var busy = false;
  var chat, billBubble, billText, youBubble, youSaid, form, input, send, ideas, cmdList, endBox;

  function button(cls, text, label) {
    var b = el('button', cls, text);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    return b;
  }

  function buildChat() {
    chat = el('div', 'dk-chat');
    chat.setAttribute('role', 'dialog');
    chat.setAttribute('aria-label', 'Chat with Inspector Bill');
    chat.hidden = true;

    // Bill's bubble
    billBubble = el('div', 'dk-bubble dk-bubble-bill');
    var closeBtn = button('dk-close', '×', 'Close the chat');
    closeBtn.addEventListener('click', function () { close(); duck.focus(); });
    billBubble.appendChild(closeBtn);
    billBubble.appendChild(el('span', 'dk-who', 'Inspector Bill'));
    billText = el('p', 'dk-line');
    billText.setAttribute('aria-live', 'polite');
    billBubble.appendChild(billText);

    // Your bubble
    youBubble = el('div', 'dk-bubble dk-bubble-you');
    youSaid = el('p', 'dk-line dk-said');
    youBubble.appendChild(youSaid);

    ideas = el('div', 'dk-ideas');
    IDEAS.forEach(function (t) {
      var b = button('dk-idea', t);
      b.addEventListener('click', function () { input.value = t; submit(); });
      ideas.appendChild(b);
    });
    youBubble.appendChild(ideas);

    // The command menu, shown while you type something starting with "/".
    cmdList = el('div', 'dk-ideas dk-cmds');
    cmdList.hidden = true;
    youBubble.appendChild(cmdList);

    form = el('form', 'dk-form');
    input = el('textarea', 'dk-input');
    input.rows = 1;
    input.maxLength = MAX_CHARS;
    input.placeholder = 'Ask Bill… or /help';
    // One line to start with; it grows as you type, up to four lines.
    input.addEventListener('input', function () {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight + 4, 100) + 'px';
      input.style.overflowY = input.scrollHeight + 4 > 100 ? 'auto' : 'hidden';   // a scrollbar only when it's full
      positionBubbles();
    });
    input.setAttribute('aria-label', 'Your message to Inspector Bill. Start with a slash for commands, like /bread.');
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    });
    input.addEventListener('input', showCommands);
    send = el('button', 'dk-send', '➜');
    send.type = 'submit';
    send.setAttribute('aria-label', 'Send');
    form.appendChild(input);
    form.appendChild(send);
    form.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
    youBubble.appendChild(form);

    endBox = el('div', 'dk-end');
    var again = button('dk-again', 'Open a new case');
    again.addEventListener('click', function () {
      convo = []; over = false; save();
      sayBill(greeting());
      showYou();
    });
    endBox.appendChild(again);
    youBubble.appendChild(endBox);

    var note = el('p', 'dk-note');
    note.innerHTML = 'Replies by Claude, Anthropic\u2019s AI: what you type goes to Anthropic. No personal info, please. <a href="/privacy/#duck">Privacy</a> · ';
    var shoo = button('dk-link', 'Shoo');
    shoo.title = 'Send Bill away until you close this tab';
    shoo.addEventListener('click', function () {
      close();
      save({ gone: true });
      duck.classList.add('is-leaving');
      setTimeout(function () { duck.remove(); chat.remove(); props.forEach(function (p) { p.remove(); }); }, 600);
    });
    note.appendChild(shoo);
    youBubble.appendChild(note);

    var lamp = el('div', 'dk-lamp');
    lamp.setAttribute('aria-hidden', 'true');
    chat.appendChild(lamp);
    chat.appendChild(billBubble);
    chat.appendChild(youBubble);
    chat.addEventListener('keydown', function (e) { if (e.key === 'Escape') { close(); duck.focus(); } });
    document.body.appendChild(chat);
  }

  function showCommands() {
    var v = input.value;
    if (v.charAt(0) !== '/' || /\s/.test(v.trim().slice(1))) { cmdList.hidden = true; ideas.hidden = convo.length > 0 || !base; positionBubbles(); return; }
    var typed = v.slice(1).toLowerCase();
    cmdList.innerHTML = '';
    Object.keys(COMMANDS).filter(function (k) { return k.indexOf(typed) === 0; }).forEach(function (k) {
      var b = button('dk-idea', '/' + k);
      b.title = COMMANDS[k].help;
      b.addEventListener('click', function () { input.value = '/' + k; submit(); });
      cmdList.appendChild(b);
    });
    cmdList.hidden = !cmdList.firstChild;
    ideas.hidden = true;
    positionBubbles();
  }

  function pop(bubble) {
    bubble.classList.remove('is-pop');
    void bubble.offsetWidth;            // restart the animation
    bubble.classList.add('is-pop');
  }

  // Bill says something: his bubble pops up again with the new line.
  function sayBill(text) {
    billBubble.classList.remove('is-thinking');
    billText.innerHTML = '';
    billText.appendChild(withLinks(text));
    positionBubbles();
    pop(billBubble);
  }

  function thinkBill() {
    billBubble.classList.add('is-thinking');
    billText.innerHTML = '<span class="dk-dots" aria-label="Bill is thinking"><i></i><i></i><i></i></span>';
    positionBubbles();
    pop(billBubble);
  }

  // Your bubble, ready for the next message (or "new case" when the conversation is over).
  function showYou(restore) {
    youSaid.hidden = true;
    ideas.hidden = convo.length > 0 || !base;
    cmdList.hidden = true;
    if (choices) {                      // buttons for an answer, like the hats after /hat
      cmdList.innerHTML = '';
      choices.forEach(function (c) {
        var b = button('dk-idea', c[0]);
        b.addEventListener('click', function () { input.value = c[1]; submit(); });
        cmdList.appendChild(b);
      });
      choices = null;
      cmdList.hidden = false;
      ideas.hidden = true;
    }
    form.hidden = over;
    endBox.hidden = !over;
    input.value = restore || '';
    youBubble.hidden = false;
    positionBubbles();
    pop(youBubble);
    if (!over) input.focus();
  }

  // Your bubble shows what you just said while Bill thinks.
  function showSaid(text) {
    youSaid.textContent = text;
    youSaid.hidden = false;
    ideas.hidden = cmdList.hidden = form.hidden = endBox.hidden = true;
    positionBubbles();
  }

  function lastBillLine() {
    for (var i = convo.length - 1; i >= 0; i--) if (convo[i].role === 'assistant') return convo[i].content;
    return greeting();
  }

  function open() {
    if (mode !== 'walk') return;
    if (!chat) buildChat();
    loadPages();
    panelOpen = true;
    duck.classList.remove('is-walking');
    duck.classList.add('is-chatting');
    duck.setAttribute('aria-expanded', 'true');
    chat.hidden = false;
    youBubble.hidden = true;
    sayBill(lastBillLine());
    save();
    setTimeout(function () { if (panelOpen) showYou(); }, still ? 0 : 450);
  }

  function close() {
    panelOpen = false;
    if (interrogating) { interrogating = false; if (chat) chat.classList.remove('is-interrogating'); }
    if (chat) chat.hidden = true;
    duck.classList.remove('is-chatting');
    duck.setAttribute('aria-expanded', 'false');
    pauseUntil = performance.now() + 1200;
    save();
  }

  // Bill's bubble sits above him with its tail pointing at him. Yours sits above it, shifted towards the
  // middle of the screen, with its tail pointing down at you, the reader.
  function positionBubbles() {
    if (!chat || chat.hidden) return;
    var w = vw();
    var mid = x + W / 2;
    var gap = 8;

    var bw = billBubble.offsetWidth;
    var bLeft = Math.min(Math.max(gap, mid - bw / 2), w - bw - gap - 10);   // room for the × on its corner
    var bBottom = W + 18 + y;
    billBubble.style.left = bLeft + 'px';
    billBubble.style.bottom = bBottom + 'px';
    billBubble.style.setProperty('--tail', Math.min(Math.max(26, mid - bLeft), bw - 26) + 'px');

    if (youBubble.hidden) return;
    var yw = youBubble.offsetWidth;
    var towardsLeft = mid > w / 2;
    var yLeft = towardsLeft ? bLeft + bw * 0.35 - yw : bLeft + bw * 0.65;
    yLeft = Math.min(Math.max(gap, yLeft), w - yw - gap);
    youBubble.style.left = yLeft + 'px';
    youBubble.style.bottom = (bBottom + billBubble.offsetHeight + 26) + 'px';
    youBubble.classList.toggle('is-tail-right', !towardsLeft);
    // The interrogation lamp shines on your bubble.
    chat.style.setProperty('--lx', (yLeft + yw / 2) + 'px');
    chat.style.setProperty('--ly', (innerHeight - (bBottom + billBubble.offsetHeight + 26) - youBubble.offsetHeight / 2) + 'px');
  }
  addEventListener('resize', function () { place(); positionBubbles(); });

  duck.addEventListener('click', function () {
    if (dragged) return;
    if (mode === 'sleep') { wake(false); return; }
    if (mode === 'perch') { hopDown('*yawns* Oh, is it time? Down I come.'); return; }
    if (mode !== 'walk') return;
    if (panelOpen) close(); else open();
  });

  function submit() {
    if (busy || over) return;
    var text = input.value.trim();
    if (!text) return;

    // Commands are played out right here.
    if (text.charAt(0) === '/') {
      var result = runCommand(text);
      if (result === true) { input.value = ''; close(); return; }   // something happens on the page
      sayBill(result);
      showYou();
      return;
    }

    if (!base) { sayBill(ERRORS.asleep); showYou(text); return; }
    convo.push({ role: 'user', content: text, page: location.pathname });
    busy = true;
    send.disabled = true;
    showSaid(text);
    thinkBill();

    fetch(base + '/duck', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: convo, style: interrogating ? 'interrogate' : undefined, attitude: { score: att.score, counts: att.counts, total: att.total,
        recent: att.log.slice(-6).map(function (it) { return { e: it.e, m: Math.round((Date.now() - it.t) / 60000) }; }) } }),
    }).then(function (res) {
      return res.json().catch(function () { return { error: 'busy' }; });
    }).catch(function () {
      return { error: 'unreachable' };   // no answer at all: the relay is down or (locally) not running
    }).then(function (data) {
      busy = false;
      send.disabled = false;
      if (data.error) {
        convo.pop();
        sayBill(ERRORS[data.error] || '*drops magnifying glass* I beg your pardon, I seem to have lost the thread. Do try again in a moment.');
        showYou(text);
        return;
      }
      convo.push({ role: 'assistant', content: data.reply });
      if (data.over) over = true;
      save();
      youBubble.hidden = true;
      sayBill(data.reply);
      // Something you said that really landed goes in his casebook too.
      if (data.feeling) feel(data.feeling, data.feeling >= 4 ? 'kind' : data.feeling <= -4 ? 'rude' : null);
      // A comic beat before your bubble pops up again.
      setTimeout(function () { if (panelOpen) showYou(); }, still ? 0 : 650);
    });
  }

  // ---------------------------------------------------------------------------

  place();
  if (!still) requestAnimationFrame(step);
  else requestAnimationFrame(function loop(now) { requestAnimationFrame(loop); var dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0; lastT = now; if (mode === 'fly') fly(dt); else if (mode === 'chute') floatDown(dt); });
  if (saved.open && !over) open();
})();
