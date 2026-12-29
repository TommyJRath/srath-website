// The 3D view: the drawing lies on the ground, seen from above at an angle, and every component is an object on it.
// Only shapes and geometry; canvas.js decides what to show where.
import { TYPES } from './components.js';

export const DEPTH = 1.55;            // rows get more room than in the flat view, so objects don't hide each other
export const FOOT = 46;               // half the width of the tile a component stands on
const SIZE = 1.2247;                  // makes things as large as in an ordinary isometric drawing
export const START = { turn: 45, tilt: 35.26 };   // degrees: the ordinary isometric view

// The camera: turned around the ground, tilted from the side (0) towards straight above (90).
let cos, sin, flat, tall, turn;
export function aim(cam) {
  const r = Math.PI / 180; turn = cam.turn;
  cos = Math.cos(cam.turn * r) * SIZE; sin = Math.sin(cam.turn * r) * SIZE; flat = Math.sin(cam.tilt * r); tall = Math.cos(cam.tilt * r) * SIZE;
}
aim(START);
/** From the ground to the picture, z upwards. */
export const project = (x, y, z = 0) => [x * cos - y * sin, (x * sin + y * cos) * flat - z * tall];
export const unproject = (X, Y) => { const v = Y / flat, k = SIZE * SIZE; return [(X * cos + v * sin) / k, (v * cos - X * sin) / k]; };
/** How near something is: larger is closer to the eye. */
export const near = (x, y) => x * sin + y * cos;
/** Pixels a height of z takes up. */
export const rise = (z) => z * tall;
/** The side of a square that faces the eye most, as a direction on the ground, and the way text runs along it. */
export function front() { const n = [[0, 1], [1, 0], [0, -1], [-1, 0]].reduce((a, b) => (near(...b) > near(...a) + 0.02 ? b : a)); return { n, d: [n[1], -n[0]] }; }
/** Lays flat artwork on the ground, or on top of something, so it reads from where the eye is. */
export function lying(x, y, z = 0, k = 1, face = null) {
  const [X, Y] = project(x, y, z), { n, d } = face || { n: [0, 1], d: [1, 0] }, a = project(...d), b = project(...n);
  return `matrix(${[a[0] * k, a[1] * k, b[0] * k, b[1] * k, X, Y].map((v) => +v.toFixed(4)).join(' ')})`;
}

function tone(hex, by) {              // lighter above 0, darker below
  const to = by > 0 ? 255 : 0, a = Math.abs(by);
  return '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - a) + to * a).toString(16).padStart(2, '0')).join('');
}
const pts = (l) => 'M' + l.map((p) => p.map((v) => +v.toFixed(1)).join(' ')).join('L') + 'Z';
const face = (l, fill) => `<path d="${pts(l)}" fill="${fill}" stroke="${fill}" stroke-width=".6" stroke-linejoin="round"/>`;

/** The upright sides of a box that can be seen, each lit by the way it faces. paint(side, point) can add something to one. */
function sides(x, y, w, d, z, h, c, paint) {
  return [[0, 1], [1, 0], [0, -1], [-1, 0]].filter(([i, j]) => near(i, j) > 0.001).map(([i, j]) => {
    const at = (s, t) => project(x + i * w / 2 - j * s * w / 2, y + j * d / 2 + i * s * d / 2, z + t * h), light = project(i, j)[0] / SIZE;
    return face([at(-1, 0), at(1, 0), at(1, 1), at(-1, 1)], tone(c, -0.28 - 0.17 * light)) + (paint ? paint([i, j], at) : '');
  }).join('');
}
function box(x, y, w, d, z, h, c, paint) {
  const t = (i, j) => project(x + i * w / 2, y + j * d / 2, z + h);
  return sides(x, y, w, d, z, h, c, paint) + face([t(-1, -1), t(1, -1), t(1, 1), t(-1, 1)], tone(c, 0.2));
}
let shades = 0;
function drum(x, y, r, z, h, c) {
  const [X, Y] = project(x, y, z), a = r * SIZE, b = a * flat, up = rise(h), id = `d${++shades}`;
  return `<linearGradient id="${id}"><stop offset="0" stop-color="${tone(c, 0.12)}"/><stop offset="1" stop-color="${tone(c, -0.45)}"/></linearGradient><path fill="url(#${id})" d="M${X - a} ${Y - up}V${Y}A${a} ${b} 0 0 0 ${X + a} ${Y}V${Y - up}Z"/><ellipse cx="${X}" cy="${Y - up}" rx="${a}" ry="${b}" fill="${tone(c, 0.24)}"/>`;
}
function ball(x, y, z, r, c) {
  const [X, Y] = project(x, y, z), id = `d${++shades}`;
  return `<radialGradient id="${id}" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="${tone(c, 0.5)}"/><stop offset=".5" stop-color="${c}"/><stop offset="1" stop-color="${tone(c, -0.5)}"/></radialGradient><circle cx="${X}" cy="${Y}" r="${r}" fill="url(#${id})"/>`;
}
function person(x, y, c, k = 1) {
  const [X, Y] = project(x, y), u = (v) => Y - rise(v) * k, e = 13 * k * flat * 0.8;
  return `<path d="M${X - 13 * k} ${Y - 3}C${X - 13 * k} ${u(40)} ${X + 13 * k} ${u(40)} ${X + 13 * k} ${Y - 3}A${13 * k} ${e} 0 0 1 ${X - 13 * k} ${Y - 3}Z" fill="${tone(c, 0.12)}"/><path d="M${X + 2} ${u(30)}C${X + 13 * k} ${u(28)} ${X + 13 * k} ${u(14)} ${X + 13 * k} ${Y - 3}A${13 * k} ${e} 0 0 1 ${X + 2} ${Y - 3 + e}Z" fill="${tone(c, -0.28)}"/>${ball(x, y, 40 * k, 9.5 * k, tone(c, 0.45))}`;
}
/** The component's own symbol, painted on something flat. */
const mark = (type, x, y, z, size = 40) => `<g transform="${lying(x, y, z, size / 24, front())}"><path transform="translate(-12 -12)" d="${TYPES[type].icon}" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></g>`;
/** Draws things standing side by side, the farthest first. list: [x, y, drawing]. */
const back2front = (list) => list.sort((a, b) => near(a[0], a[1]) - near(b[0], b[1])).map((l) => l[2]).join('');
const times = (k, f) => Array.from({ length: k }, (_, i) => f(i));
const pile = (k, f) => times(k, f).join('');

const SHAPES = {
  client: (c) => [back2front([[-14, -16, 0.85], [16, -4, 0.95], [-6, 18, 1]].map(([x, y, k]) => [x, y, person(x, y, c, k)])), 52],
  cron: (c, n) => [drum(0, 0, 32, 0, 16, c) + mark(n.type, 0, 0, 16, 46), 32],
  // Screens one behind the other, with a page on both sides.
  webapp: (c, n, k) => [back2front(times(k, (i) => { const x = (i - (k - 1) / 2) * 13; return [x, 0, box(x, 0, 6, 66, 0, 50, c, ([side], at) => (side ? face([at(-0.84, 0.14), at(0.84, 0.14), at(0.84, 0.88), at(-0.84, 0.88)], '#eaf0ff') + face([at(-0.84, 0.72), at(0.84, 0.72), at(0.84, 0.88), at(-0.84, 0.88)], tone(c, 0.45)) + face([at(-0.64, 0.26), at(-0.06, 0.26), at(-0.06, 0.6), at(-0.64, 0.6)], tone(c, 0.6)) : ''))]; })), 68],
  // One floor for every instance, up to five.
  service: (c, n, k) => [pile(k, (i) => box(0, 0, 62, 62, i * 15, 12, c)) + mark(n.type, 0, 0, k * 15 - 3, 42), k * 15 + 14],
  gateway: (c, n, k) => [back2front(times(k, (i) => { const x = (i - (k - 1) / 2) * 17; return [x, 0, back2front([-26, 26].map((y) => [x, y, box(x, y, 11, 12, 0, 40, c)])) + box(x, 0, 11, 64, 40, 11, c)]; })), 68],
  lb: (c, n, k) => { const m = Math.min(3, k); return [pile(m, (i) => drum(0, 0, 33, i * 12, 9, c)) + mark(n.type, 0, 0, m * 12 - 3, 46), m * 12 + 16]; },
  sql: (c, n, k) => { const m = Math.min(3, k); return [back2front(times(m, (j) => { const x = (j - (m - 1) / 2) * 15; return [x, x, pile(3, (i) => drum(x, x, m > 1 ? 24 : 28, i * 16, 13, c))]; })), 64]; },
  nosql: (c, n, k) => [back2front([[-18, -18], [20, -14], [-14, 20], [20, 20]].slice(0, Math.max(2, Math.min(4, k))).map(([x, y]) => [x, y, pile(2, (i) => drum(x, y, 15, i * 16, 13, c))])), 52],
  storage: (c) => [box(0, 0, 62, 50, 0, 26, c, ([, side], at) => (side ? face([at(-0.32, 0.4), at(0.32, 0.4), at(0.32, 0.72), at(-0.32, 0.72)], '#ffffff') : '')) + box(0, 0, 68, 56, 26, 7, tone(c, 0.12)), 48],
  cache: (c, n, k) => { const m = Math.min(3, k); return [pile(m, (i) => box(0, 0, 56, 56, i * 12, 9, c)) + mark(n.type, 0, 0, m * 12 - 3, 42), m * 12 + 14]; },
  queue: (c) => [back2front([-27, -9, 9, 27].map((x) => [x, 0, box(x, 0, 11, 48, 0, 27, c)])), 42],
  broker: (c) => [drum(0, 0, 33, 0, 8, c) + drum(0, 0, 21, 8, 9, c) + box(0, 0, 5, 5, 17, 24, c) + ball(0, 0, 45, 8, tone(c, 0.25)), 56],
  external: (c) => { const [X, Y] = project(0, 0, 34); return [drum(0, 0, 20, 0, 6, c) + ball(0, 0, 34, 27, c) + `<g fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="1.6"><ellipse cx="${X}" cy="${Y}" rx="27" ry="${27 * flat * 0.6}"/><ellipse cx="${X}" cy="${Y}" rx="${(4 + 20 * Math.abs(Math.sin((turn - 20) * Math.PI / 180))).toFixed(1)}" ry="27"/></g>`, 64]; },
};
SHAPES.worker = SHAPES.service;

/** Drawing of a component, standing on the ground at 0,0. Returns [svg, height in pixels]. */
export function object(n, colour) {
  const k = Math.max(1, Math.min(5, n.params.instances || 1));
  const [art, high] = (SHAPES[n.type] || SHAPES.service)(colour, n, k);
  return [art, Math.max(rise(high), FOOT * SIZE * flat * 0.75)];
}
