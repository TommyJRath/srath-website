// Otto, the octopus who looks after the traffic: eight arms, one for everything that happens at once. Drawn in the same style as Bjarne, the beaver in the furniture drawing board.
// His signal and his face follow the simulation: moods are calm, good, busy, bad and think.
const SIGNAL = { calm: ['#ece6d8', '#a39b8b'], good: ['#7fbf68', '#4d8a3a'], busy: ['#f4dc4e', '#b89c1c'], bad: ['#f0604c', '#a83524'], think: ['#7aa7d6', '#48759f'] };
const FACE = {
  calm: { brows: 'M68 71q9-6 18-3M114 68q9-3 18 3', mouth: '<path d="M84 107q16 12 32 0" fill="none"/>' },
  good: { brows: 'M67 67q9-8 19-4M114 63q10-4 19 4', mouth: '<path d="M82 104q18 22 36 0z" fill="#5a1f17"/>' },
  busy: { brows: 'M68 68q9-3 18 0M114 68q9-3 18 0', mouth: '<path d="M87 110h26" fill="none"/>' },
  bad: { brows: 'M67 73q9-1 18-8M115 65q9 7 18 8', mouth: '<ellipse cx="100" cy="110" rx="8" ry="6.5" fill="#5a1f17"/>' },
  think: { brows: 'M69 71l17 1M115 65q10-6 19 2', mouth: '<path d="M97 111q10 1 18-6" fill="none"/>' },
};
const LOOK = { calm: [0, 0], good: [0, 0], busy: [2.5, 0.5], bad: [0, 1], think: [2.5, -2.5] };

// How far the plug is from the socket: together when all is well, pulled apart when something goes wrong.
const PLUG = { calm: 1, think: 3, good: -10, busy: -5, bad: 6 };
// His coffee steams while all is well, and splashes when something goes wrong.
const cup = (mood) => (mood === 'bad'
  ? `<g transform="rotate(-16 34 62)"><path d="M20 53Q6 52 8 64Q10 74 22 71" stroke="#cfc8b9" stroke-width="5" fill="none"/><path d="M18 46h32l-3 30q-1 5-6 5H27q-5 0-6-5z" fill="#ece6d8"/><ellipse cx="34" cy="46" rx="16" ry="5" fill="#6b4229"/><path d="M19.5 58h29l-1 9h-27z" fill="#e8a33d"/></g><path d="M14 40q-9-5-8-15 9 3 12 11M31 34q-4-10 3-18 6 8 3 17M48 36q3-9 12-11 0 9-7 15" fill="#b9794f"/><circle cx="20" cy="14" r="3.5" fill="#b9794f"/><circle cx="50" cy="12" r="3" fill="#b9794f"/><circle cx="4" cy="12" r="2.5" fill="#b9794f"/>`
  : `<path d="M20 53Q6 52 8 64Q10 74 22 71" stroke="#cfc8b9" stroke-width="5" fill="none"/><path d="M18 46h32l-3 30q-1 5-6 5H27q-5 0-6-5z" fill="#ece6d8"/><ellipse cx="34" cy="46" rx="16" ry="5" fill="#6b4229"/><path d="M19.5 58h29l-1 9h-27z" fill="#e8a33d"/>${mood === 'busy' ? '' : `<path d="M28 36q-5-7 0-13M39 36q-5-7 0-13" stroke="#ece6d8" stroke-opacity=".6" stroke-width="3" fill="none" stroke-linecap="round"/>`}`);

export function otto(mood = 'calm', size = 72, only = '') {
  const [on, rim] = SIGNAL[mood] || SIGNAL.calm, f = FACE[mood] || FACE.calm, [lx, ly] = LOOK[mood] || LOOK.calm, B = '#a56a9e', D = '#7b4a76', L = '#d3a3cb', INK = '#40213c';
  const gap = PLUG[mood] ?? 0;
  const arm = (d, w = 17, c = B) => `<path d="${d}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
  const cups = (list) => list.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="${L}"/>`).join('');
  const head = `<path d="M110 26c-40 0-60 28-60 62 0 34 22 56 60 56s60-22 60-56c0-34-20-62-60-62z" fill="${B}"/>
<ellipse cx="70" cy="116" rx="10" ry="7" fill="${L}"/><ellipse cx="150" cy="116" rx="10" ry="7" fill="${L}"/>
<ellipse cx="87" cy="98" rx="9.5" ry="11.5" fill="#1d1a17"/><ellipse cx="133" cy="98" rx="9.5" ry="11.5" fill="#1d1a17"/><circle cx="${90 + lx}" cy="${94 + ly}" r="3.4" fill="#fff"/><circle cx="${136 + lx}" cy="${94 + ly}" r="3.4" fill="#fff"/>
<g stroke="${INK}" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round" transform="translate(10 13)"><path d="${f.brows}" fill="none"/>${f.mouth}</g>
<path d="M58 68C52 28 78 12 110 12s58 16 52 56Q110 46 58 68z" fill="#e8a33d"/><path d="M98 14q12-6 24 0l3 39q-15-3-30 0z" fill="#f3bd66"/><path d="M54 69Q110 43 166 69q5 10-4 9Q110 56 58 78q-9 1-4-9z" fill="#b97a22"/>`;
  if (only === 'head') return `<svg viewBox="42 4 136 144" width="${size}" height="${Math.round(size * 144 / 136)}" aria-hidden="true">${head}</svg>`;
  return `<svg viewBox="0 0 220 236" width="${size}" height="${Math.round(size * 236 / 220)}" aria-hidden="true">
${arm('M84 150Q52 160 44 188Q38 212 18 206', 16, D)}${arm('M136 150Q168 160 176 188Q182 212 202 206', 16, D)}
${arm('M94 150Q80 180 74 204Q68 226 48 222')}${arm('M126 150Q140 180 146 204Q152 226 172 222')}${cups([[80, 186], [75, 200], [67, 213], [140, 186], [145, 200], [153, 213]])}
${arm('M72 136Q40 150 32 124Q26 104 32 84')}${cups([[50, 140], [35, 126], [30, 108]])}
${cup(mood)}${arm('M26 86Q34 90 43 82', 11)}
${arm('M148 136Q180 150 188 124Q192 110 189 98')}${cups([[170, 140], [185, 126], [189, 110]])}<path d="M187 112L190 74" stroke="#d9b06a" stroke-width="6.5" stroke-linecap="round"/><circle cx="190" cy="50" r="27" fill="${rim}"/><circle cx="190" cy="50" r="21.5" fill="${on}"/><path d="M178 41q4-6 11-6" stroke="#fff" stroke-opacity=".75" stroke-width="4" fill="none" stroke-linecap="round"/>${arm('M178 102Q188 108 197 99', 11)}
<g transform="translate(${-gap} 0)"><path d="M82 172Q56 172 58 198Q60 214 84 228" stroke="#7aa7d6" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M100 166.5h8M100 177.5h8" stroke="#a39b8b" stroke-width="4.5" stroke-linecap="round"/><rect x="78" y="160" width="22" height="24" rx="5" fill="#ece6d8"/>${arm('M92 140Q68 150 85 166', 15)}</g>
<g transform="translate(${gap} 0)"><path d="M138 172Q164 172 162 198Q160 214 136 228" stroke="#7aa7d6" stroke-width="5" fill="none" stroke-linecap="round"/><rect x="119" y="158" width="24" height="28" rx="6" fill="#d9d1c0"/>${gap < 0 ? '' : '<path d="M118.5 163h8a3.5 3.5 0 0 1 0 7h-8zM118.5 174h8a3.5 3.5 0 0 1 0 7h-8z" fill="#4a4237"/>'}${arm('M128 140Q154 150 136 165', 15)}</g>
${mood === 'bad' ? '<path d="M114 153l-6 9h8l-6 10" stroke="#f4dc4e" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M103 186l-4 6M119 187l4 6" stroke="#f4dc4e" stroke-width="3" stroke-linecap="round"/>' : ''}${head}</svg>`;
  return `<svg viewBox="0 0 220 236" width="${size}" height="${Math.round(size * 236 / 220)}" aria-hidden="true">
${arm('M84 150Q52 160 44 188Q38 212 18 206', 16, D)}${arm('M136 150Q168 160 176 188Q182 212 202 206', 16, D)}
${arm('M94 150Q80 180 74 204Q68 226 48 222')}${arm('M126 150Q140 180 146 204Q152 226 172 222')}${cups([[80, 186], [75, 200], [67, 213], [140, 186], [145, 200], [153, 213]])}
${arm('M72 136Q40 150 32 124Q26 104 32 84')}${cups([[50, 140], [35, 126], [30, 108]])}
${cup(mood)}${arm('M26 86Q34 90 43 82', 11)}
${arm('M148 136Q180 150 188 124Q192 110 189 98')}${cups([[170, 140], [185, 126], [189, 110]])}<path d="M187 112L190 74" stroke="#d9b06a" stroke-width="6.5" stroke-linecap="round"/><circle cx="190" cy="50" r="27" fill="${rim}"/><circle cx="190" cy="50" r="21.5" fill="${on}"/><path d="M178 41q4-6 11-6" stroke="#fff" stroke-opacity=".75" stroke-width="4" fill="none" stroke-linecap="round"/>${arm('M178 102Q188 108 197 99', 11)}
<path d="M82 172Q56 172 58 198Q60 214 84 228M138 172Q164 172 162 198Q160 214 136 228" stroke="#7aa7d6" stroke-width="5" fill="none" stroke-linecap="round"/><rect x="78" y="160" width="22" height="24" rx="5" fill="#ece6d8"/><path d="M100 166.5h9M100 177.5h9" stroke="#a39b8b" stroke-width="4.5" stroke-linecap="round"/><rect x="119" y="158" width="24" height="28" rx="6" fill="#ece6d8"/><path d="M124 166.5h5M124 177.5h5" stroke="#5f574a" stroke-width="4.5" stroke-linecap="round"/>
${arm('M92 140Q68 150 85 166', 15)}${arm('M128 140Q154 150 136 165', 15)}${head}</svg>`;
}

/** What he says beside the assistant, from what the run shows. Written here, not by the AI. */
export function remark(S, important) {
  const s = S.sim, sum = s.status === 'done' ? s.summary : null, sn = s.snap, name = (id) => sum?.nodes[id]?.name;
  if (S.asking) return ['think', 'One moment. I am holding quite a lot here.'];
  if (!S.d.nodes.length) return ['calm', 'Otto here. Octopus, traffic control. What are we building?'];
  if (s.status === 'running' || s.status === 'paused') {
    const r = s.recent, bad = r && r.good !== null && r.good < 0.95, full = sn && Object.values(sn.nodes).some((n) => n.use > 0.9 || n.off);
    return bad ? ['bad', 'Something is blocked. Follow the red dots back to where they start.'] : full ? ['busy', 'It is getting crowded. Keep an eye on the yellow and red tiles.'] : ['good', 'Traffic is flowing. Switch something off and see what happens.'];
  }
  if (sum) {
    const b = sum.bottleneck;
    if (sum.failed && sum.availability < 0.995) return ['bad', b ? `${avail(sum.availability)} got through. I would start with ${name(b.id)}.` : `${avail(sum.availability)} got through. Look at the Results for why the rest failed.`];
    return b ? ['busy', `Nearly everyone got through, but ${name(b.id)} was close to full.`] : ['good', 'Everyone got through, with room to spare. Try more traffic.'];
  }
  return important ? ['busy', important === 1 ? 'I found one thing you should look at. It is further down.' : `I found ${important} things you should look at. They are further down.`] : ['calm', 'Otto here. Octopus, traffic control. Ask me, or press Run and we will see.'];
}
const avail = (v) => `${(Math.floor(v * 1000) / 10).toFixed(1)}%`;
