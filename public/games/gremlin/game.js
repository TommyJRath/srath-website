// Sprocket: talk a workshop gremlin into giving back your hammer.
// Plain JavaScript, no dependencies. Sprocket's replies come from the SRATH relay on Cloudflare (see /relay,
// gremlin.js), which asks Claude, Anthropic's AI model, and caps how much it can spend each day.
// Your best result is kept in this browser's localStorage. Nothing you type is stored anywhere.
(function () {
  'use strict';

  var MAX_TURNS = 10;
  var MAX_CHARS = 280;
  var START_MOOD = 20;
  var STORE_KEY = 'gremlin:v1';
  var OPENERS = [
    '*clutches your hammer* Mine now. Finders keepers. What do YOU want?',
    '*peeks out from under the bench* Hammer? What hammer? I see no hammer. *hammer clearly visible*',
    '*polishes your hammer with its sleeve* Ooh, shiny. Very shiny. Go away.',
  ];
  var IDEAS = ['Compliment his ears', 'Offer a trade', 'Tell him a joke', 'Ask about his nest'];
  var IDEA_TEXT = {
    'Compliment his ears': 'Those are the most magnificent ears I have ever seen.',
    'Offer a trade': 'I have a very shiny chrome bolt. Want to trade?',
    'Tell him a joke': 'Why did the hammer go to school? To get a little more polished!',
    'Ask about his nest': 'Your nest looks cosy. Did you build it all yourself?',
  };

  var root = document.getElementById('gremlin');
  if (!root) return;
  var local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  var relay = root.getAttribute('data-relay') || '';
  var base = local ? 'http://127.0.0.1:8787' : relay.replace(/^ws/, 'http');

  var state; // { messages: [...], mood, over, won }
  var busy = false;
  var store = load();

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* private mode */ }
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ---------------------------------------------------------------------------
  // Sprocket's face: drawn in SVG, its expression follows the mood.

  var FACE = '<svg viewBox="0 0 200 180" aria-hidden="true">' +
    '<g class="gr-ear gr-ear-l"><path d="M58 78 L6 40 L30 96 Z" fill="#93b86e"/><path d="M52 80 L20 54 L34 90 Z" fill="#b784b0" opacity=".55"/></g>' +
    '<g class="gr-ear gr-ear-r"><path d="M142 78 L194 40 L170 96 Z" fill="#93b86e"/><path d="M148 80 L180 54 L166 90 Z" fill="#b784b0" opacity=".55"/></g>' +
    '<ellipse cx="100" cy="100" rx="58" ry="54" fill="#93b86e"/>' +
    '<path d="M70 52 Q80 30 92 48 Q100 26 110 48 Q122 30 130 52" fill="none" stroke="#6f8f50" stroke-width="5" stroke-linecap="round"/>' +
    '<g class="gr-brows"><path class="gr-brow-l" d="M64 72 L90 80" stroke="#3d4a2e" stroke-width="5" stroke-linecap="round"/>' +
    '<path class="gr-brow-r" d="M136 72 L110 80" stroke="#3d4a2e" stroke-width="5" stroke-linecap="round"/></g>' +
    '<g class="gr-eyes"><ellipse cx="78" cy="94" rx="13" ry="14" fill="#e3d6bb"/><ellipse cx="122" cy="94" rx="13" ry="14" fill="#e3d6bb"/>' +
    '<circle class="gr-pupil" cx="80" cy="96" r="6" fill="#1b1916"/><circle class="gr-pupil" cx="120" cy="96" r="6" fill="#1b1916"/></g>' +
    '<ellipse cx="100" cy="114" rx="7" ry="5" fill="#6f8f50"/>' +
    '<path class="gr-mouth" d="M76 134 Q100 128 124 134" fill="none" stroke="#3d4a2e" stroke-width="5" stroke-linecap="round"/>' +
    '<path class="gr-tooth" d="M92 133 L96 142 L100 133 Z" fill="#e3d6bb"/>' +
    '<g class="gr-blush" opacity="0"><ellipse cx="62" cy="118" rx="10" ry="6" fill="#d4573f" opacity=".45"/><ellipse cx="138" cy="118" rx="10" ry="6" fill="#d4573f" opacity=".45"/></g>' +
    '</svg>';

  function setFace(mood) {
    var t = Math.max(0, Math.min(100, mood)) / 100;   // 0 grumpy, 1 delighted
    var face = root.querySelector('.gr-face');
    if (!face) return;
    var curve = 122 + 34 * t;                           // mouth control point: frown -> big grin
    face.querySelector('.gr-mouth').setAttribute('d', 'M76 134 Q100 ' + curve.toFixed(1) + ' 124 134');
    var tilt = 10 - 16 * t;                             // angry brows -> raised brows
    face.querySelector('.gr-brow-l').setAttribute('d', 'M64 ' + (76 - tilt / 2).toFixed(1) + ' L90 ' + (76 + tilt / 2).toFixed(1));
    face.querySelector('.gr-brow-r').setAttribute('d', 'M136 ' + (76 - tilt / 2).toFixed(1) + ' L110 ' + (76 + tilt / 2).toFixed(1));
    face.querySelector('.gr-blush').setAttribute('opacity', t > 0.6 ? String((t - 0.6) * 2.5) : '0');
    face.classList.toggle('is-happy', t >= 0.6);
  }

  function wiggle(kind) {
    var face = root.querySelector('.gr-face');
    if (!face) return;
    face.classList.remove('is-up', 'is-down');
    void face.offsetWidth; // restart the animation
    face.classList.add(kind);
  }

  // ---------------------------------------------------------------------------
  // Screen

  var ui = {};

  function build() {
    root.innerHTML = '';
    var wrap = el('div', 'gr');

    var top = el('div', 'gr-top');
    top.appendChild(el('h2', 'gr-title', 'Sprocket'));
    ui.left = el('span', 'gr-left');
    top.appendChild(ui.left);
    wrap.appendChild(top);

    var meter = el('div', 'gr-meter');
    meter.setAttribute('role', 'meter');
    meter.setAttribute('aria-label', "Sprocket's mood");
    meter.setAttribute('aria-valuemin', '0');
    meter.setAttribute('aria-valuemax', '100');
    meter.appendChild(el('span', 'gr-meter-label', 'Grumpy'));
    var bar = el('div', 'gr-bar');
    ui.fill = el('div', 'gr-fill');
    bar.appendChild(ui.fill);
    meter.appendChild(bar);
    meter.appendChild(el('span', 'gr-meter-label', 'Hammer back!'));
    ui.meter = meter;
    wrap.appendChild(meter);

    var stage = el('div', 'gr-stage');
    var face = el('div', 'gr-face');
    face.innerHTML = FACE;
    stage.appendChild(face);
    ui.bubble = el('div', 'gr-bubble');
    ui.bubble.setAttribute('aria-live', 'polite');
    stage.appendChild(ui.bubble);
    wrap.appendChild(stage);

    ui.log = el('ol', 'gr-log');
    ui.log.setAttribute('aria-label', 'Conversation');
    wrap.appendChild(ui.log);

    ui.ideas = el('div', 'gr-ideas');
    IDEAS.forEach(function (label) {
      var b = el('button', 'gr-idea', label);
      b.type = 'button';
      b.addEventListener('click', function () { ui.input.value = IDEA_TEXT[label]; ui.input.focus(); count(); });
      ui.ideas.appendChild(b);
    });
    wrap.appendChild(ui.ideas);

    ui.form = el('form', 'gr-form');
    ui.input = el('textarea', 'gr-input');
    ui.input.rows = 2;
    ui.input.maxLength = MAX_CHARS;
    ui.input.placeholder = 'Say something to Sprocket…';
    ui.input.setAttribute('aria-label', 'Your message to Sprocket');
    ui.input.addEventListener('input', count);
    ui.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    ui.send = el('button', 'gr-send', 'Send');
    ui.send.type = 'submit';
    ui.count = el('span', 'gr-count');
    ui.form.appendChild(ui.input);
    var row = el('div', 'gr-form-row');
    row.appendChild(ui.count);
    row.appendChild(ui.send);
    ui.form.appendChild(row);
    ui.form.addEventListener('submit', function (e) { e.preventDefault(); send(); });
    wrap.appendChild(ui.form);

    ui.end = el('div', 'gr-end');
    ui.end.hidden = true;
    wrap.appendChild(ui.end);

    var note = el('p', 'gr-note');
    note.innerHTML = 'Sprocket’s replies are written by Claude, an AI model by Anthropic, so the text you type is sent to Anthropic. ' +
      'Nothing is stored, but please don’t type personal information. <a href="/privacy/#gremlin">Privacy</a>';
    wrap.appendChild(note);

    root.appendChild(wrap);
  }

  function count() {
    var n = ui.input.value.length;
    ui.count.textContent = n > MAX_CHARS - 60 ? (MAX_CHARS - n) + ' left' : '';
  }

  function say(text) {
    ui.bubble.textContent = text;
    ui.bubble.classList.remove('is-new');
    void ui.bubble.offsetWidth;
    ui.bubble.classList.add('is-new');
  }

  function addLog(who, text) {
    var li = el('li', 'gr-msg gr-' + who);
    li.appendChild(el('span', 'sr-only', who === 'you' ? 'You: ' : 'Sprocket: '));
    li.appendChild(document.createTextNode(text));
    ui.log.appendChild(li);
    ui.log.scrollTop = ui.log.scrollHeight;
  }

  function showMood(mood) {
    ui.fill.style.width = Math.max(3, mood) + '%';
    ui.meter.setAttribute('aria-valuenow', String(mood));
    setFace(mood);
  }

  function turnsUsed() {
    return state.messages.filter(function (m) { return m.role === 'user'; }).length;
  }

  function showLeft() {
    var left = MAX_TURNS - turnsUsed();
    ui.left.textContent = left + (left === 1 ? ' message left' : ' messages left');
  }

  function setBusy(on) {
    busy = on;
    ui.send.disabled = on;
    ui.input.disabled = on || state.over;
    ui.bubble.classList.toggle('is-thinking', on);
    if (on) ui.bubble.textContent = '*thinks very hard*';
  }

  // ---------------------------------------------------------------------------
  // Game

  function start() {
    state = { messages: [], mood: START_MOOD, over: false, won: false };
    build();
    showMood(START_MOOD);
    showLeft();
    say(OPENERS[Math.floor(Math.random() * OPENERS.length)]);
    if (!base) {
      ui.form.hidden = true;
      ui.ideas.hidden = true;
      say('*snores loudly* Sprocket is asleep right now. Come back later.');
    }
  }

  var ERRORS = {
    'budget day': '*yawns enormously* Sprocket has talked so much today that he has to sleep. Come back tomorrow!',
    'budget month': '*snores* Sprocket is hibernating until next month. Come back then!',
    'slow down': '*covers ears* Too much talking! Give Sprocket a little break and try again later.',
    asleep: '*snores loudly* Sprocket is asleep right now. Come back later.',
  };

  function send() {
    if (busy || state.over) return;
    var text = ui.input.value.trim();
    if (!text) return;
    ui.ideas.hidden = true;
    addLog('you', text);
    state.messages.push({ role: 'user', content: text });
    ui.input.value = '';
    count();
    setBusy(true);

    fetch(base + '/gremlin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: state.messages }),
    }).then(function (res) {
      return res.json().catch(function () { return { error: 'busy' }; });
    }).then(function (data) {
      setBusy(false);
      if (data.error) return failed(data.error, text);
      var before = state.mood;
      state.messages.push({ role: 'assistant', content: { reply: data.reply, mood: data.mood } });
      state.mood = data.mood;
      say(data.reply);
      addLog('sprocket', data.reply);
      showMood(data.mood);
      if (data.mood > before) wiggle('is-up'); else if (data.mood < before) wiggle('is-down');
      showLeft();
      if (data.over) finish(data.won);
      else ui.input.focus();
    }).catch(function () {
      setBusy(false);
      failed('busy', text);
    });
  }

  // The message did not get an answer: take it back so it doesn't use up a turn.
  function failed(error, text) {
    state.messages.pop();
    var last = ui.log.lastChild;
    if (last) ui.log.removeChild(last);
    ui.input.value = text;
    count();
    say(ERRORS[error] || '*drops a spanner* Oops, Sprocket didn’t catch that. Try again in a moment.');
    if (ERRORS[error] && error !== 'slow down') { ui.form.hidden = true; }
  }

  function finish(won) {
    state.over = true;
    state.won = won;
    ui.form.hidden = true;
    var used = turnsUsed();
    ui.end.hidden = false;
    ui.end.innerHTML = '';
    var title, line;
    if (won) {
      var best = store.best;
      if (!best || used < best) { store.best = used; }
      store.wins = (store.wins || 0) + 1;
      title = 'You got your hammer back!';
      line = 'It took you ' + used + (used === 1 ? ' message' : ' messages') + '.' +
        (best && used < best ? ' A new personal best!' : best ? ' Your best is ' + best + '.' : '');
      root.querySelector('.gr').classList.add('is-won');
    } else {
      store.losses = (store.losses || 0) + 1;
      title = 'Sprocket ran off with your hammer.';
      line = 'His mood got to ' + state.mood + ' out of 100. Try a different approach next time.';
    }
    save();
    ui.end.appendChild(el('h3', 'gr-end-title', title));
    ui.end.appendChild(el('p', 'gr-end-line', line));
    var again = el('button', 'gr-send', 'Play again');
    again.type = 'button';
    again.addEventListener('click', start);
    ui.end.appendChild(again);
    again.focus();
  }

  start();
})();
