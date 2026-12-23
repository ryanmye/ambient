// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Copied from the Ambient plugin by tools/vendor.mjs: do not edit here. Licence and notices: ../LICENSE, ../NOTICE

const AmbientLib = {};
// Only a mood that isn't one of its own would make looks.js ask for its numbers.
AmbientLib.moods = { MOODS: {} };

// ──────────── lib/rng.js ────────────
AmbientLib['rng'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// A small seeded random number generator (mulberry32). Everything random in the engine goes through one of these,
// so a seed gives the same music every time (the tests depend on it). Pure: no I/O.

class Rng {
  /** @param {number} seed any 32-bit integer */
  constructor(seed = 1) {
    this.s = seed >>> 0;
  }

  /** A float in [0, 1). */
  next() {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** A float in [a, b). */
  range(a, b) {
    return a + (b - a) * this.next();
  }

  /** A whole number in [a, b], both included. */
  int(a, b) {
    return a + Math.floor(this.next() * (b - a + 1));
  }

  /** True with probability p. */
  chance(p) {
    return this.next() < p;
  }

  /** One item of a list. */
  pick(list) {
    return list[Math.floor(this.next() * list.length)];
  }

  /** An index chosen by weight (weights ≥ 0; all zero picks uniformly). */
  weighted(weights) {
    let sum = 0;
    for (const w of weights) sum += w;
    if (!(sum > 0)) return Math.floor(this.next() * weights.length);
    let r = this.next() * sum;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  }

  /** Symmetric jitter in [-a, a]. */
  jitter(a) {
    return (this.next() * 2 - 1) * a;
  }

  /** An exponential wait with the given mean (Poisson arrivals: rain drops). */
  exp(mean) {
    return -Math.log(1 - this.next()) * mean;
  }
}

return { Rng };
})();

// ──────────── lib/guests.js ────────────
AmbientLib['guests'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The rare voices of a mood (`guests` in moods.js): a low stroke, a far drum, a sweep, a cry, a point of light. They never pile
// up: each waits for its part of the tide and for a silence in what is already written, and only one of them speaks at a time.
// Pure; its dice are its own, so that a mood with guests plays the same pad and lines as without.

/**
 * A guest: {layer, role, every: seconds from one to the next (about), when: phases of the tide, room: [seconds of silence before,
 * after it], and what it plays: `range` (a root or fifth of the chord; `tones`: 'any' tone of rest) or `keys`: [{note, secs, tones?,
 * key?}], recordings one per key, with the pitches they hold}. perc: one of the drums (the Percussion control); at: 'turn': it
 * marks where the tide turns.
 */
const mod12 = (x) => ((x % 12) + 12) % 12;
const PERCUSSION = Object.freeze({ off: 0, little: 1, more: 2.2 });

/** Whether nothing begins from `a` to `b` among the times in `on`. */
const quiet = (on, a, b) => on.every((t) => t <= a || t >= b);

/**
 * What the guests play from `from` to `to`: [{at, guest, note?, key?, second?}].
 * @param {{guests: object[], last: Map, rng: object, tide: (t: number) => {phase: string, wave: object}, turns: number[], onsets: number[],
 *   fits: (key: object) => boolean, amount: number, perc: number, taken: number}} o last: when each spoke; taken: when the last of them ends
 */
function guestsIn(from, to, { guests, last, rng, tide, turns, onsets, fits, amount = 1, perc = 1, taken = -Infinity }) {
  const out = [], on = [...onsets];
  const say = (g, at, extra = {}) => {
    const can = (g.keys || []).filter((k) => fits(k) && k.note !== last.get(`${g.layer} key`)), key = g.keys ? (can.length ? rng.pick(can) : null) : undefined;
    if (key === null) return false;
    if (key) last.set(`${g.layer} key`, key.note);
    last.set(g.layer, at);
    taken = at + (g.busy ?? 4);
    on.push(at);
    out.push({ at, guest: g, key, ...extra });
    return true;
  };
  // the drums mark where the tide turns
  for (const g of guests.filter((x) => x.at === 'turn' && (!x.perc || perc > 0))) {
    for (const t of turns.filter((x) => x >= from && x < to)) {
      if (!rng.chance(Math.min(0.95, (g.often ?? 0.6) * (g.perc ? perc : 1)))) continue;
      for (let at = t + rng.range(0, 1.5); at < Math.min(to, t + 9); at += 0.5) if (at > taken && quiet(on, at - 1.2, at + 1.6)) { say(g, at); break; }
    }
  }
  // the others wait their turn
  for (let t = from + rng.range(0, 3); t < to; t += 1.5) {
    if (t < taken) continue;
    const { phase } = tide(t), due = guests.filter((g) => g.every && (!g.perc || perc > 0) && (!g.when || g.when.includes(phase)) && t - (last.get(g.layer) ?? -g.every * rng.range(0, 0.9)) > g.every * 0.45);
    for (const g of due) {
      const [before, after] = g.room || [2.5, 3];
      if (!rng.chance((1.5 / (g.every * 0.55)) * amount * (g.perc ? perc : 1) * 3.2) || !quiet(on, t - before, t + after)) continue;
      if (say(g, t)) break;
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** The pitch a guest without recordings plays: a root or fifth, or any tone of rest, near where it was. */
function guestNote(g, chord, tones, rng, was) {
  const can = tones.filter((n) => g.tones === 'any' || [0, 7].includes(mod12(n - chord.root)));
  if (!can.length) return null;
  const other = can.filter((n) => n !== was);
  return rng.pick(other.length ? other : can);
}

return { PERCUSSION, guestsIn, guestNote };
})();

// ──────────── lib/feel.js ────────────
AmbientLib['feel'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// How a mood swells, strikes, breathes and echoes, as numbers: what moods.js leaves out, filled in. A mood from a file
// (moodfile.js) brings all of it in `feel`. Pure data.

const { PERCUSSION } = AmbientLib['guests'];

/** The strike of the top voices is taken off by a short fade, in seconds; a steady beat (Lofi) keeps nearly all of it. */
const STRIKE = Object.freeze({ line: 0.07, dark: 0.12, bells: 0.07, keys: 0.05, low: 0.03, steel: 0.04, double: 0.5, chime: 0.02 });
const STEADY = 0.025;
/**
 * Touch: Rig's sampler plays a sound with velocity layers over only 10 dB from the softest to the loudest stroke (one layer:
 * 24 dB). On the mood songs, whose sounds are known, the strokes are spread so that a phrase is heard as it is shaped and
 * an echo is really softer. [how far, round which velocity]
 */
const TOUCH = Object.freeze({ layered: Object.freeze([3.2, 66]), single: Object.freeze([1.8, 58]) });
const TOUCHED = Object.freeze(['line', 'bells', 'keys', 'dark', 'low', 'steel', 'chime']);
/** The waves (tide.js): seconds, shares of the wave, heights 0..1. */
const TIDE = Object.freeze({ big: [125, 200], small: [74, 100], smallChance: 0.4, bigHeight: [0.86, 1], smallHeight: [0.5, 0.66], risen: [0.5, 0.56], crest: [0.07, 0.12], bend: [0.85, 1.25], rest: [7, 16] });
/** The Melody control: where in a rising tide the talk begins, how long its breaths are, and whether it goes on through the rests. */
const MELODY = Object.freeze({ now: Object.freeze({ from: 0.17, breath: 1, rests: false }), more: Object.freeze({ from: 0.1, breath: 0.6, rests: true }) });
/** The rules of the nothing (engine.js), against what the strand asks for. */
const QUIET = Object.freeze({ echoes: 1, light: 1, leaning: 1, memory: 1, murmur: 1 });
/** Seconds a tone that starts at once takes to come in (API 1.3), and how much of that counts when it is timed. */
const FADE_IN = 2.4, HELD_FADE = 4;

const cache = new WeakMap();
/** All of it for a mood. */
function feelOf(m) {
  if (m.feel) return m.feel;
  let f = cache.get(m);
  if (!f) {
    const strike = Object.fromEntries(Object.entries(STRIKE).map(([l, s]) => [l, m.bar ? STEADY : m.soft ?? s])), places = (m.sets || []).flatMap((s) => Object.values(s.places || {}));
    const touch = Object.fromEntries([...TOUCHED, ...(m.bar ? ['pad'] : []), ...places].map((l) => [l, TOUCH[(m.layered || []).includes(l) ? 'layered' : 'single']]));
    f = Object.freeze({ fadeIn: m.toneFade ?? (m.held ? HELD_FADE : FADE_IN), fadeCounts: m.toneFade ?? FADE_IN, swell: m.swell || (m.bar ? [0.9, 1.08] : [0.8, 1.27]), opens: m.opens || [1500, 6500], strike, touch, tide: TIDE, melody: MELODY,
      quiet: QUIET, percussion: { little: PERCUSSION.little, more: PERCUSSION.more }, answers: 0.75 });
    cache.set(m, f);
  }
  return f;
}

/**
 * The weather a mood brings (nature.js): its bed or two ({id, level: 1 = as the recording was set}), how they swell with the tide,
 * their fades and share of the Room; and the events on them: seconds apart at least and on average, how loud beside the bed.
 */
const WEATHER = Object.freeze({ beds: Object.freeze([]), level: 0.8, breath: Object.freeze([0.9, 1.1]), fadeIn: 7, fadeOut: 6, room: 0.05, apart: 80, every: 210, loud: Object.freeze([0.22, 0.42]) });
const weatherOf = (m) => (m && m.weather) || WEATHER;
const withBed = (...ids) => Object.freeze({ ...WEATHER, beds: Object.freeze(ids.map((id) => Object.freeze({ id, level: 1 }))) });

return { TOUCHED, TIDE, feelOf, weatherOf, withBed };
})();

// ──────────── lib/tide.js ────────────
AmbientLib['tide'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The tide: one slow curve, 0 to 1, that everything in the music reads. A long rise, a crest, a fall, a rest, slow enough to be felt more than heard; no
// two waves alike, sometimes a small one before a big one. It is all known ahead, so chords and lines can be written
// for where the music is going. Pure.

const { TIDE } = AmbientLib['feel'];
const { Rng } = AmbientLib['rng'];

const smooth = (x) => x * x * (3 - 2 * x);
const LOW = 0.06; // in a rest

/** How high the tide is at `t` in (or beside) a wave. The window draws it with the same lines. */
function levelIn(w, t) {
  if (t < w.start || t >= w.end) return LOW;
  if (t >= w.top && t < w.over) return w.height;
  const x = t < w.top ? smooth(((t - w.start) / (w.top - w.start)) ** w.bend) : 1 - smooth((t - w.over) / (w.end - w.over));
  return LOW + (w.height - LOW) * x;
}

class Tide {
  /** @param {{seed: number, pace?: number, rest?: number}} o pace: longer (> 1) or shorter waves; rest: how long the rests are, about 1; waves: their lengths and heights (feel.js TIDE) */
  constructor({ seed, pace = 1, rest = 1, waves: shape = TIDE }) {
    Object.assign(this, { rng: new Rng(seed), pace, rest, shape, waves: [] });
  }

  /** Wave i: {i, start, top, over, end, next, height}: it rises from `start`, is full from `top` to `over`, has ebbed by `end` and rests until `next`. */
  wave(i) {
    while (this.waves.length <= i) {
      const { rng, waves, shape: s } = this, was = waves.at(-1);
      const small = !!was && !was.small && rng.chance(s.smallChance);         // a small one, and a big one after it
      const long = rng.range(...(small ? s.small : s.big)) * this.pace;
      const start = was ? was.next : 0, top = start + long * rng.range(...s.risen), over = top + long * rng.range(...s.crest), end = start + long;
      waves.push({ i: waves.length, start, top, over, end, next: end + rng.range(...s.rest) * this.rest, small, height: rng.range(...(small ? s.smallHeight : s.bigHeight)), bend: rng.range(...s.bend) });
    }
    return this.waves[i];
  }

  /** @returns {{level: number, phase: 'rise'|'crest'|'fall'|'rest', wave: object}} */
  at(t) {
    let i = Math.max(0, this.waves.length - 4);
    while (i > 0 && this.wave(i).start > t) i--;
    while (this.wave(i).next <= t) i++;
    const wave = this.wave(i);
    return { level: levelIn(wave, t), phase: t < wave.start ? 'rest' : t < wave.top ? 'rise' : t < wave.over ? 'crest' : t < wave.end ? 'fall' : 'rest', wave };
  }

  /** When, from `t` on, a wave has risen to `level` (or its top, if it stays below). */
  risen(t, level) {
    for (let i = this.at(t).wave.i; ; i++) {
      const w = this.wave(i), want = Math.min(level, w.height * 0.8);
      for (let s = Math.max(t, w.start); s < w.top; s += 1) if (this.at(s).level >= want) return s;
      if (t < w.over && this.at(t).level >= want) return t;
    }
  }
}

return { levelIn, Tide };
})();

// ──────────── window/js/knots.js ────────────
AmbientLib['knots'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// How a letter looks: four knots, each with its own outline as well as its own dye, so colour is never the only sign.
// A is a tight wedge, C an open crescent, G a full round, T a toggle. Drawn the same on the strand and in miniature.

const P = {};
function paths() {
  if (P.done) return P;
  const a = new Path2D('M0-9.5C2.6-6 7.4 1.6 9.4 6.2 6 9.6-6 9.6-9.4 6.2-7.4 1.6-2.6-6 0-9.5Z');
  const c = new Path2D('M6.6-7.6A9.6 9.6 0 1 0 6.6 7.6 6.6 6.6 0 0 1 6.6-7.6Z');
  const g = new Path2D('M0-9.2C5.6-9.2 9.4-5 9.4 0S5.6 9.2 0 9.2-9.4 5-9.4 0-5.6-9.2 0-9.2Z');
  const t = new Path2D('M-8-4.6C-3-5.6 3-5.6 8-4.6 11.4-3.6 11.4 3.6 8 4.6 3 5.6-3 5.6-8 4.6-11.4 3.6-11.4-3.6-8-4.6Z');
  // the winding: a few turns of thread across each knot
  const turns = [
    new Path2D('M-4.6-.6C-1.6 1 1.6 1 4.6-.6M-7 3.4C-2.4 5.6 2.4 5.6 7 3.4'),
    new Path2D('M-9-2.6-3.4-1.2M-8.4 3.6-3.2 1.9M-3.4-8.6-1.2-4.6M-3.4 8.6-1.2 4.6'),
    new Path2D('M-8-4C-3-1 3-1 8-4M-9.2.8C-3.6 3.8 3.6 3.8 9.2.8M-6.8 5.6C-2.4 7.6 2.4 7.6 6.8 5.6'),
    new Path2D('M-5-5-4 5M0-5.3 0 5.3M5-5 4 5'),
  ];
  Object.assign(P, { done: true, shape: [a, c, g, t], turns });
  return P;
}

/**
 * @param {CanvasRenderingContext2D} ctx at (0,0) = the knot's middle, in knot units (about 20 across)
 * @param {number} letter 0–3
 * @param {{dye: string[], lit: string[], deep: string[]}} look
 * @param {number} level 0–1: how much it is sounding
 */
function drawKnot(ctx, letter, look, level) {
  const { shape, turns } = paths();
  ctx.fillStyle = look.dye[letter];
  ctx.fill(shape[letter]);
  if (level > 0.01) {
    const was = ctx.globalAlpha;
    ctx.globalAlpha = was * Math.min(1, level);
    ctx.fillStyle = look.lit[letter];
    ctx.fill(shape[letter]);
    ctx.globalAlpha = was;
  }
  ctx.strokeStyle = look.deep[letter];
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  ctx.stroke(turns[letter]);
}

return { drawKnot };
})();

// ──────────── window/js/looks.js ────────────
AmbientLib['looks'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Each mood is a world of its own for the whole window: its ground, its air and lamp, the four knot colours, and how the
// curtain takes the wind there. A mood gives a few colours; the rest (panels, lines, quiet text, threads, light and shade
// of the knots) is worked out from them, and every text colour is pushed until it can be read on its ground. The mood
// says whether it is light or dark, not the Mac. One's own mood gets the world of the known one it is most like.

const { MOODS } = AmbientLib['moods'];

/** top and ground: the stage from above to below (the panels stand on ground); air: the light in the folds; lamp: what glows; dye: wedge, crescent, round, toggle.
 *  move: weight (how fast it swings), wind (how much), pace (how fast the wind turns). group: its row on the wall of moods. */
const WORLDS = {
  rain: { group: 'sky', top: '#2a3b3a', ground: '#1b2a2a', ink: '#e6f0ec', air: '#6fa3a8', lamp: '#bfe0dc', dye: ['#a9c9b8', '#62a9c4', '#cdbb86', '#6f9f6c'], move: { wind: 0.8, pace: 1.1 } },
  morning: { group: 'sky', top: '#fbdcae', ground: '#f8ecd8', ink: '#3b2414', air: '#f2a65e', lamp: '#ffc55c', dye: ['#cc5a30', '#7f93ad', '#df9a26', '#8d8d4c'], move: { wind: 1 } },
  night: { group: 'quiet', top: '#122048', ground: '#0a1228', ink: '#e8edf8', air: '#3b62b8', lamp: '#c9d8f8', dye: ['#8c9fd6', '#5580dc', '#dde4f0', '#6a7ea8'], move: { wind: 0.6, pace: 0.8 } },
  focus: { group: 'quiet', top: '#f6f3ea', ground: '#efebe0', ink: '#22272e', air: '#c4c8c4', lamp: '#fffdf4', dye: ['#c04a30', '#3c4d62', '#918973', '#64766f'], move: { wind: 0.55, weight: 1.15 } },
  'focus-room': { group: 'sky', top: '#d6edf4', ground: '#f2e7d2', ink: '#17363c', air: '#86d0cd', lamp: '#fffdf0', dye: ['#d6806a', '#2f98a1', '#c39a48', '#74a996'], move: { wind: 0.9, weight: 0.8, pace: 0.55 } },
  still: { group: 'quiet', top: '#edf0ee', ground: '#dfe4e2', ink: '#24302f', air: '#a3c3c9', lamp: '#ffffff', dye: ['#94857a', '#5a8b9b', '#b3a486', '#7b9489'], move: { wind: 0.35, pace: 0.6 } },
  lofi: { group: 'quiet', top: '#4b2f45', ground: '#33212f', ink: '#f8e8dc', air: '#a4536a', lamp: '#f59c52', dye: ['#ec7f3e', '#b088ab', '#e8b86c', '#92a08a'], move: { wind: 0.75 } },
  garden: { group: 'sky', top: '#eefadb', ground: '#d9f0bd', ink: '#1c3414', air: '#86cf4e', lamp: '#ffffe8', dye: ['#de5b84', '#2f917c', '#dcab12', '#3c9c36'], move: { wind: 1.35, pace: 1.25 } },
  horizon: { group: 'sky', top: '#33285c', ground: '#472843', ink: '#fdeedd', air: '#c25f86', lamp: '#ffb347', dye: ['#ef7f50', '#9284d6', '#f8b94a', '#bb7391'], move: { wind: 0.9 } },
  'first-light': { group: 'sky', top: '#1c3450', ground: '#0d1b2c', ink: '#eaf1f4', air: '#3a6b98', lamp: '#ffcb6b', dye: ['#dd8f5c', '#5590bb', '#f6ca66', '#6da09d'], move: { wind: 0.6, pace: 0.7 } },
  ethereal: { group: 'quiet', top: '#fbf9fc', ground: '#edf0f8', ink: '#2d3248', air: '#c3d2f0', lamp: '#ffffff', dye: ['#d696a5', '#7a9cd2', '#ccb682', '#8fb4b0'], move: { wind: 1.25, weight: 0.7 } },
  veil: { group: 'quiet', top: '#f4fafa', ground: '#e0f0f0', ink: '#1f383b', air: '#a6dcdc', lamp: '#ffffff', dye: ['#bd9086', '#4fa2ae', '#b6ae74', '#7bb097'], move: { wind: 1.6, weight: 0.75, pace: 1.2 } },
  alley: { group: 'place', top: '#150b12', ground: '#08070c', ink: '#fbebed', air: '#d01f3a', lamp: '#ff2f48', dye: ['#ff3a52', '#2fd6dc', '#d46a84', '#81749a'], move: { wind: 0.5, weight: 1.6, pace: 1.6 } },
  cavern: { group: 'place', top: '#222d36', ground: '#10171d', ink: '#e0e9ee', air: '#547386', lamp: '#c4e8ef', dye: ['#8496a2', '#5598b6', '#d8ebe9', '#61797f'], move: { wind: 0.4, pace: 0.6 } },
  space: { group: 'far', top: '#0d0820', ground: '#05040b', ink: '#eeeaf9', air: '#5b3fc0', lamp: '#9a74ff', dye: ['#cf7fe0', '#7d6df2', '#ecc668', '#6474a8'], move: { wind: 0.8, weight: 0.32, pace: 0.45 } },
  fairytale: { group: 'tale', top: '#4a3486', ground: '#2d2154', ink: '#fdf0fd', air: '#a862dc', lamp: '#ffbfe6', dye: ['#ff8db3', '#8dbaff', '#ffd566', '#8be3b9'], move: { wind: 1, weight: 0.9 } },
  reentry: { group: 'far', top: '#0a0913', ground: '#0d2148', ink: '#f6f7ff', air: '#f0705a', lamp: '#ffd9a0', dye: ['#ff7d63', '#4f9bea', '#ffe9c6', '#9c7bdc'], move: { wind: 0.7, weight: 0.6 } },
  court: { group: 'tale', top: '#480f16', ground: '#1c0709', ink: '#faead1', air: '#a3222a', lamp: '#e2ab45', dye: ['#d2363f', '#9a8698', '#e0b250', '#a28340'], move: { wind: 0.5, weight: 1.15, pace: 0.8 } },
  aurora: { group: 'far', top: '#050914', ground: '#07151a', ink: '#e9f8f1', air: '#2bd08c', lamp: '#8a63f2', dye: ['#b57df2', '#3fc4b4', '#adf2b4', '#5c7fe0'], move: { wind: 1.2, weight: 0.5, pace: 0.6 } },
  elevator: { group: 'place', top: '#4a2d1a', ground: '#291810', ink: '#fcefd8', air: '#9a6430', lamp: '#ffd07a', dye: ['#dd7238', '#93a05c', '#e6b750', '#bd8860'], move: { wind: 0.35, weight: 1.25, pace: 0.9 } },
  sea: { group: 'far', top: '#0e3350', ground: '#020a14', ink: '#deeef6', air: '#1f6a94', lamp: '#a8e0f4', dye: ['#6b93b4', '#2ea2c8', '#d2eef4', '#437a8c'], move: { wind: 0.7, weight: 0.38, pace: 0.4 } },
  eve: { group: 'tale', top: '#0f1a35', ground: '#26364f', ink: '#f6f7fb', air: '#7a9aca', lamp: '#ffce78', dye: ['#e0604e', '#94b6de', '#ffd37c', '#62a47c'], move: { wind: 0.4, pace: 0.6 } },
  xianxia: { group: 'tale', top: '#f5f0e0', ground: '#d8dbd1', ink: '#1f2829', air: '#a9b8b2', lamp: '#ffe8a8', dye: ['#b4553a', '#4b6873', '#b8923a', '#6d8577'], move: { wind: 1.1, weight: 0.55, pace: 0.5 } },
  train: { group: 'place', top: '#34406a', ground: '#12301f', ink: '#f7f2de', air: '#cf8650', lamp: '#ffd684', dye: ['#de7444', '#86a8c2', '#f2ca3e', '#549f69'], move: { wind: 0.6, weight: 1.3, pace: 1.5 } },
  metro: { group: 'place', top: '#13242f', ground: '#081720', ink: '#e8f3f8', air: '#3a90b6', lamp: '#ffe1aa', dye: ['#ff668f', '#52b8e0', '#ffd68c', '#8199ac'], move: { wind: 0.7, weight: 1.35, pace: 1.6 } },
  walk: { group: 'place', top: '#14202f', ground: '#070d13', ink: '#f4f3e4', air: '#4c8a50', lamp: '#ffca55', dye: ['#c4a074', '#4d88a6', '#ffcd58', '#6cab58'], move: { wind: 1, weight: 1.1, pace: 0.9 } },
  jianghu: { group: 'tale', top: '#e4e9de', ground: '#c3cebe', ink: '#18231c', air: '#8faa93', lamp: '#fdfbe8', dye: ['#b04f35', '#3f676c', '#9d7d32', '#46744a'], move: { wind: 0.95, weight: 0.9, pace: 1.3 } },
};

/** A mood with an arc: the light behind the cords goes along with its parts (the state says which one is on). The controls keep the mood's own colours. */
const LIGHTS = {
  reentry: {
    weightless: { ground: '#120d2c', air: '#3a2b78', lamp: '#6a58b8' }, 'the glow': { ground: '#30122f', air: '#b0405a', lamp: '#ff8a5c' }, 'it opens': { ground: '#4c1b3b', air: '#e8644f', lamp: '#ffb27a' }, 'white gold': { ground: '#692b42', air: '#ff8f62', lamp: '#ffe8c0' },
    blackout: { ground: '#06060b', air: '#15151f', lamp: '#262636' }, blue: { ground: '#12498f', air: '#74b6f2', lamp: '#ffffff' }, 'drifting back': { ground: '#0e2c5e', air: '#3f70b0', lamp: '#bcd6f6' },
  },
  // down where the light ends, and up again
  sea: {
    'light from above': { ground: '#0b2f48', air: '#46a6d0', lamp: '#dcf7ff' }, down: { ground: '#061c2e', air: '#256f98', lamp: '#8fc8e0' }, 'the deep': { ground: '#010509', air: '#0f3247', lamp: '#2f6a86' }, 'slowly up': { ground: '#082438', air: '#2f82ac', lamp: '#b4e6f6' },
  },
  // every floor has its own lamps
  elevator: {
    'the lobby': { ground: '#33200f', air: '#b07a36', lamp: '#ffd98c' }, 'a quiet floor': { ground: '#291810', air: '#8a5a30', lamp: '#f6c070' }, 'a long corridor': { ground: '#1f140f', air: '#6a4a34', lamp: '#d8a868' }, 'a party behind a door': { ground: '#3a1812', air: '#c0562f', lamp: '#ff9a52' },
    strings: { ground: '#30151c', air: '#a04a58', lamp: '#ffc09a' }, 'the breakfast room': { ground: '#33290f', air: '#c0a04a', lamp: '#fff0b4' }, 'nobody about': { ground: '#18130f', air: '#4a4038', lamp: '#a88e6c' }, 'the roof': { ground: '#141a30', air: '#5a6aa8', lamp: '#ffe2a8' },
  },
};

// ── colour ──
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (c) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, p) => { const x = rgbOf(a), y = rgbOf(b); return hexOf(x.map((v, i) => v + (y[i] - v) * p)); };
const lum = (hex) => rgbOf(hex).map((v) => v / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** `c`, moved towards `to` until it has `least` against every one of `on`. */
function readable(c, on, least, to) {
  for (let p = 0; p <= 1; p += 0.04) { const x = mix(c, to, p); if (on.every((g) => contrast(x, g) >= least)) return x; }
  return to;
}

/** On a light ground a knot that sounds takes more colour, not more white. */
function vivid(c) { const x = rgbOf(c), g = (x[0] + x[1] + x[2]) / 3; return hexOf(x.map((v) => (g + (v - g) * 1.4) * 1.08 + 8)); }

const made = new Map();
/** A mood's whole look; `part`: with the light of that part of its arc, if it has one. */
function lookOf(id, part = null) {
  const key = known(id), light = part && LIGHTS[key]?.[part];
  if (light) {
    const name = `${key}/${part}`;
    if (!made.has(name)) made.set(name, { ...lookOf(id), ...light, id: name });
    return made.get(name);
  }
  if (made.has(key)) return made.get(key);
  const w = WORLDS[key], dark = lum(w.ground) < 0.2, far = dark ? '#ffffff' : '#000000';
  const floor = mix(w.ground, w.ink, dark ? 0.055 : 0.045), raised = mix(w.ground, dark ? w.ink : '#ffffff', dark ? 0.1 : 0.55), press = mix(w.ground, w.ink, 0.17);
  const grounds = [w.top, w.ground, floor, raised, ...Object.values(LIGHTS[key] || {}).map((l) => l.ground)], ink = readable(w.ink, [...grounds, press], 7, far);
  const wool = dark ? mix(w.ink, w.ground, 0.2) : mix(w.ground, w.ink, 0.3);
  const look = {
    id: key, dark, top: w.top, ground: w.ground, floor, raised, press, ink, air: w.air, lamp: w.lamp, dye: w.dye, move: { weight: 1, wind: 1, pace: 1, ...w.move },
    soft: readable(mix(ink, w.ground, 0.32), [...grounds, press], 4.6, far),
    line: mix(w.ground, ink, dark ? 0.24 : 0.22), rim: readable(mix(w.ground, ink, 0.4), [w.ground, floor], 3, far),
    accent: readable(w.dye[['alley', 'garden', 'focus', 'lofi', 'court'].includes(key) ? 0 : 2], [w.ground, floor], 3.1, far),
    lit: w.dye.map((c) => (dark ? mix(c, mix(w.lamp, '#ffffff', 0.55), 0.62) : vivid(c))), deep: w.dye.map((c) => mix(c, dark ? '#000000' : '#1c1410', dark ? 0.5 : 0.48)),
    thread: dark ? mix(ink, w.ground, 0.24) : mix(ink, w.ground, 0.22), threadPly: dark ? mix(w.ground, ink, 0.4) : mix(ink, w.ground, 0.62),
    cord: dark ? mix(w.ground, ink, 0.48) : mix(ink, w.ground, 0.42), ply: dark ? mix(ink, w.ground, 0.32) : mix(w.ground, ink, 0.22), bind: ink,
    wool, woolDeep: mix(wool, dark ? w.ground : w.ink, 0.45), shine: '#ffffff', shade: dark ? '#000000' : mix(w.ink, '#000000', 0.2),
  };
  look.accentInk = contrast(look.accent, '#ffffff') > contrast(look.accent, '#101010') ? '#ffffff' : '#101010';
  look.accent = readable(look.accent, [look.accentInk], 4.6, look.accentInk === '#ffffff' ? '#000000' : '#ffffff');
  made.set(key, look);
  return look;
}

/** The mood itself, or the known one its numbers are nearest to: how high, how fast, how full, and what it is made of. */
function known(id) {
  if (Object.hasOwn(WORLDS, id)) return id;
  const m = MOODS[id], at = (r, d) => (Array.isArray(r) ? (r[0] + r[1]) / 2 : d);
  if (!m) return 'still';
  const num = (x) => [at(x.pad, 62) / 9, at(x.bells, 76) / 12, at(x.beat, 1) * 2, at(x.chordSec, 16) / 14], mine = num(m);
  let best = 'still', least = 1e9;
  for (const k of Object.keys(WORLDS)) {
    if (!MOODS[k]) continue;
    const d = num(MOODS[k]).reduce((s, v, i) => s + (v - mine[i]) ** 2, MOODS[k].texture === m.texture ? 0 : 0.8);
    if (d < least) { least = d; best = k; }
  }
  return best;
}
/** The rows of the wall, from above to below. One's own moods, and any without a group, stand in the last. */
const GROUPS = Object.freeze([['sky', 'Under the sky'], ['quiet', 'Quiet'], ['place', 'Somewhere'], ['far', 'Far out'], ['tale', 'Once upon a time'], ['own', 'Your own']]);
const groupOf = (id) => { const g = Object.hasOwn(WORLDS, id) && WORLDS[id].group; return GROUPS.some(([x]) => x === g) ? g : 'own'; };
const nearest = known;
const partsOf = (id) => Object.keys(LIGHTS[id] || {});
/** Moods whose text names say their notes keep a pulse, and so on, are in moods.js; this only colours. */
const NAMES = Object.freeze(Object.keys(WORLDS));

return { WORLDS, rgbOf, mix, contrast, lookOf, GROUPS, groupOf, nearest, partsOf, NAMES };
})();

// ──────────── window/js/pictures.js ────────────
AmbientLib['pictures'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// A small picture for each mood, made of what the window is made of: two-ply cord, wound knots and stitched cloth in the
// four plant dyes, lit from the upper left. Every picture sits on the same 100 × 60 board, its subject inside the middle
// 60 × 60, so the small version is that square. A picture is a drawing of (t, live): live 0 is its rest, 1 is moving.
// A mood that isn't known here (one's own) gets three cords of its own strand.

const { drawKnot } = AmbientLib['knots'];

const BOARD = Object.freeze({ w: 100, h: 60 });
const TAU = Math.PI * 2;
const sin = Math.sin;

/** One short image for each mood, in plain words. */
const SAYS = Object.freeze({
  rain: 'Rain on leaves, a soft piano',
  morning: 'The first sun, before anyone speaks',
  night: 'Low chimes under a thin moon',
  focus: 'One steady pulse, for working',
  'focus-room': 'Slow waves, and nothing to do',
  still: 'A stone in calm water',
  lofi: 'An old tape and a slow beat',
  garden: 'Green after rain, a slow breeze',
  horizon: 'The sun behind far hills',
  'first-light': 'A thin glow at the edge of the sea',
  ethereal: 'A feather that never lands',
  veil: 'Thin cloth in the wind',
  alley: 'Wet streets, a bamboo flute',
  cavern: 'One deep note in a hall of stone',
  space: 'Far out, slow and wide',
  fairytale: 'A small castle under the moon',
  reentry: 'Fire, silence, then the blue',
  court: 'Old gold, drums down the hall',
  aurora: 'Light that crosses a winter sky',
  elevator: 'An old hotel, one floor at a time',
  sea: 'Light far above, something vast below',
  eve: 'Snow, and one lit window on the hill',
  xianxia: 'Peaks over the clouds, a hundred years',
  train: 'The middle bunk, rails in the dusk',
  metro: 'Shanghai, the last train home',
  walk: 'One street lamp, late, on foot',
  jianghu: 'Mist and bamboo, somebody passing',
});

/** The brush: all the pictures are drawn with these few marks. */
class Brush {
  constructor(ctx, look, small) { Object.assign(this, { ctx, look, small, A: 0, C: 1, G: 2, T: 3 }); }
  dye(k) { return String(k)[0] === '#' ? k : k === 'white' ? this.look.shine : k === 'wool' ? this.look.wool : k === 'cord' ? this.look.cord : this.look.dye[k]; }
  deep(k) { return String(k)[0] === '#' ? this.look.woolDeep : k === 'white' ? (this.look.dark ? this.look.wool : '#d3dedb') : k === 'wool' || k === 'cord' ? this.look.woolDeep : this.look.deep[k]; }

  /** Two-ply cord along a path. */
  cord(path, w = 2.4, k = 'cord') {
    const { ctx, look, small } = this, W = small ? w * 1.35 : w;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = k === 'cord' ? look.cord : this.dye(k);
    ctx.lineWidth = W;
    ctx.beginPath(); path(ctx); ctx.stroke();
    if (small) return;
    ctx.strokeStyle = k === 'cord' ? look.ply : this.deep(k);
    ctx.lineWidth = W * 0.42;
    ctx.globalAlpha *= 0.8;
    ctx.setLineDash([2, 2.6]);
    ctx.beginPath(); path(ctx); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha /= 0.8;
  }

  /** A patch of stitched cloth: its colour, the rows of thread across it, and the light on its upper left edge. */
  cloth(path, k, { angle = 0, gap = 2.7, alpha = 1, edge = true } = {}) {
    const { ctx, look, small } = this, was = ctx.globalAlpha;
    ctx.save();
    ctx.globalAlpha = was * alpha;
    ctx.fillStyle = this.dye(k);
    ctx.beginPath(); path(ctx); ctx.fill();
    ctx.clip();
    if (!small) {
      ctx.strokeStyle = this.deep(k);
      ctx.globalAlpha = was * alpha * 0.42;
      ctx.lineWidth = 0.7;
      ctx.translate(50, 30); ctx.rotate(angle);
      ctx.beginPath();
      for (let y = -70; y <= 70; y += gap) { ctx.moveTo(-80, y); ctx.lineTo(80, y); }
      ctx.stroke();
      ctx.rotate(-angle); ctx.translate(-50, -30);
    }
    if (edge) {
      ctx.globalAlpha = was * alpha * 0.45;
      ctx.strokeStyle = look.shine;
      ctx.lineWidth = small ? 1.6 : 1.3;
      ctx.translate(0.7, 0.8);
      ctx.beginPath(); path(ctx); ctx.stroke();
    }
    ctx.restore();
  }

  /** What runs on past the board ends softly there. */
  ends(wide = 12) {
    const { ctx, small } = this, g = ctx.createLinearGradient(0, 0, 100, 0);
    if (small) return;
    g.addColorStop(0, '#0000'); g.addColorStop(wide / 100, '#000'); g.addColorStop(1 - wide / 100, '#000'); g.addColorStop(1, '#0000');
    ctx.save(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = g; ctx.fillRect(-60, -10, 220, 80); ctx.restore();
  }

  /** A round knot: wound thread, light from the upper left. */
  bead(x, y, r, k, turn = 0) {
    const { ctx, look } = this;
    ctx.fillStyle = this.dye(k);
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    if (r < 1.5) return;
    const was = ctx.globalAlpha;
    ctx.lineCap = 'round';
    if (r >= 2.4 && !(this.small && r < 5)) {
      ctx.save();
      ctx.translate(x, y); ctx.rotate(-0.25 + turn);
      ctx.strokeStyle = this.deep(k); ctx.lineWidth = Math.min(1.1, r * 0.2); ctx.globalAlpha = was * 0.8;
      ctx.beginPath();
      for (const [dy, wide] of r > 4.5 ? [[-0.45, 0.8], [0.05, 0.95], [0.55, 0.75]] : [[-0.25, 0.85], [0.4, 0.8]]) { ctx.moveTo(-r * wide, r * dy - r * 0.12); ctx.quadraticCurveTo(0, r * (dy + 0.3), r * wide, r * dy - r * 0.12); }
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = was * 0.55;
    ctx.strokeStyle = look.shine; ctx.lineWidth = Math.max(0.6, r * 0.16);
    ctx.beginPath(); ctx.arc(x, y, r * 0.78, Math.PI * 1.02, Math.PI * 1.5); ctx.stroke();
    ctx.globalAlpha = was;
  }

  /** A drop: a bead with a tail up its thread. */
  drop(x, y, r, k = 1) {
    const { ctx, look } = this;
    ctx.fillStyle = this.dye(k);
    ctx.beginPath(); ctx.moveTo(x, y - r * 2.1); ctx.bezierCurveTo(x + r * 0.3, y - r, x + r, y - r * 0.5, x + r, y + r * 0.1); ctx.arc(x, y + r * 0.1, r, 0, Math.PI); ctx.bezierCurveTo(x - r, y - r * 0.5, x - r * 0.3, y - r, x, y - r * 2.1); ctx.fill();
    ctx.strokeStyle = look.shine; ctx.lineWidth = r * 0.24; const was = ctx.globalAlpha; ctx.globalAlpha = was * 0.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y + r * 0.1, r * 0.58, Math.PI * 0.95, Math.PI * 1.35); ctx.stroke(); ctx.globalAlpha = was;
  }

  /** Light on the wool around something bright. */
  glow(x, y, r, k, a = 0.5) {
    const { ctx, look } = this, g = ctx.createRadialGradient(x, y, 0, x, y, r), was = ctx.globalAlpha, c = look.lit[k];
    g.addColorStop(0, `${c}ff`); g.addColorStop(0.5, `${c}55`); g.addColorStop(1, `${c}00`);
    ctx.globalAlpha = was * a; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.globalAlpha = was;
  }

  crescent(x, y, r, k = 2, tilt = -0.5) {
    this.ctx.save(); this.ctx.translate(x, y); this.ctx.rotate(tilt);
    this.cloth((c) => { c.arc(0, 0, r, 0.62, TAU - 0.62); c.arc(r * 0.52, 0, r * 0.66, TAU - 1.02, 1.02, true); c.closePath(); }, k, { gap: 2.4, angle: 0 });
    this.ctx.restore();
  }
}

const ellipse = (x, y, a, b, from = 0, to = TAU) => (c) => c.ellipse(x, y, a, b, 0, from, to);
const line = (...p) => (c) => { c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); };

const PICTURES = {
  rain(b, t, live) {
    const strings = b.small ? [[33, 0.72], [50, 0.34], [67, 0.6]] : [[17, 0.5], [33, 0.8], [50, 0.36], [67, 0.66], [83, 0.24]];
    for (const [x, at] of strings) {
      const f = (at + t * 0.3) % 1, y = 4 + 58 * f * (0.62 + 0.38 * f), a = Math.min(1, (1 - f) * 6);
      b.ctx.globalAlpha = 0.75; b.cord(line(x, -2, x, y - 8), 1.5); b.ctx.globalAlpha = a; b.drop(x, y, b.small ? 7 : 6); b.ctx.globalAlpha = 1;
    }
  },
  morning(b, t, live) {
    const up = live * 1.6 * sin(t * 0.9);
    b.glow(50, 34, 30, b.G, 0.55 + live * 0.12 * sin(t * 0.9));
    b.cloth((c) => { c.arc(50, 43 - up * 0.4, 23, Math.PI, 0); c.closePath(); }, b.G, { gap: 3.4 });
    b.cord(line(-2, 43, 102, 43), 3.2);
  },
  night(b, t, live) {
    b.glow(46, 30, 30, b.G, 0.24);
    b.crescent(45, 30, 20, b.G, -0.5 + live * 0.05 * sin(t));
    b.ctx.globalAlpha = 1 - live * 0.5 * (0.5 + 0.5 * sin(t * 1.5)); b.bead(68, 17, 3.4, b.G); b.ctx.globalAlpha = 1;
  },
  focus(b, t, live) {
    // one knot after another, evenly
    const n = b.small ? 3 : 5, gap = b.small ? 21 : 18, at = ((n - 1) / 2 + 0.25 + t * 1.05) % n;
    b.cord(line(-2, 30, 102, 30), 2);
    for (let i = 0; i < n; i++) {
      const d = (at - i + n) % n, on = Math.exp(-d * 2.2) * Math.min(1, d * 9), x = 50 + (i - (n - 1) / 2) * gap;
      b.bead(x, 30, 7 + on * 1.6, b.C);
      if (on > 0.02) { b.ctx.globalAlpha = Math.min(1, on * 1.75); b.bead(x, 30, 7 + on * 1.6, b.A); b.ctx.globalAlpha = 1; }
    }
  },
  'focus-room'(b, t, live) {
    // a wide sky, the water, and the edge of a wave that comes up the sand and goes back
    const { ctx } = b, w = live * sin(t * 0.55), y = (x, k) => 40 + k * 5.4 + w * (3.4 - k) + 3.2 * sin(x * 0.055 + 0.6 + k * 0.5) - x * 0.05, edge = (k, off = 0) => (c) => { for (let x = -4; x <= 104; x += 4) c.lineTo(x, y(x, k) + off); };
    b.cloth((c) => { c.moveTo(-4, 25); edge(1)(c); c.lineTo(104, 25); c.closePath(); }, b.C, { gap: 3.4, alpha: 0.3, edge: false });
    b.cloth((c) => { c.moveTo(-4, 25); edge(0)(c); c.lineTo(104, 25); c.closePath(); }, b.C, { gap: 3.4, alpha: 0.4, edge: false });
    ctx.globalAlpha = 0.7 + 0.3 * w; b.cord(edge(0, -4.5), 1.5, 'white'); ctx.globalAlpha = 1;
    b.cord(edge(1), 3.6, 'white');
    b.cord(line(-4, 25, 104, 25), 1.3, b.C);
    b.ends(14);
    b.bead(66, 55, b.small ? 3.4 : 2.6, b.A);
  },
  still(b, t, live) {
    for (const i of [1, 0]) {
      const f = (0.32 + i / 2 + t * 0.14) % 1, a = Math.min(1, f * 5) * (1 - f) * 1.55;
      b.ctx.globalAlpha = Math.min(1, a); b.cord(ellipse(50, 41, 21 + f * 24, 5 + f * 9), 2, b.C); b.ctx.globalAlpha = 1;
    }
    b.cloth((c) => { c.moveTo(29, 38); c.bezierCurveTo(29, 21, 41, 14, 53, 15); c.bezierCurveTo(66, 16, 72, 28, 71, 38); c.bezierCurveTo(69, 44, 31, 44, 29, 38); }, b.A, { angle: 0.12, gap: 3.6 });
  },
  lofi(b, t, live) {
    const turn = t * 1.5;
    b.cord((c) => { c.moveTo(16, 47); c.quadraticCurveTo(24, 45, 33, 45); c.lineTo(67, 45); c.quadraticCurveTo(76, 45, 84, 47); }, 2.2);
    for (const [x, r] of [[34, 15], [66, 13]]) {
      b.cloth(ellipse(x, 30, r, r), b.A, { gap: 3 }); b.bead(x, 30, 6, 'wool', turn);
      for (let k = 0; k < 3; k++) { const a = turn + (k * TAU) / 3 + 0.5; b.bead(x + Math.cos(a) * (r - 4.4), 30 + sin(a) * (r - 4.4), 1.4, 'wool'); }
    }
  },
  garden(b, t, live) {
    const s = live * 3.4 * sin(t * 1.5) + live * 1.2 * sin(t * 2.7), x = 53 + s, y = 14;
    b.cloth((c) => { c.moveTo(49, 47); c.bezierCurveTo(37, 48, 24, 41, 22, 27); c.bezierCurveTo(36, 26, 48, 34, 49, 47); }, b.T, { angle: 0.7, gap: 3.4 });
    b.cloth((c) => { c.moveTo(50, 38); c.bezierCurveTo(62, 40, 76, 33, 79, 21 + s * 0.3); c.bezierCurveTo(66, 19, 53, 25, 50, 38); }, b.T, { angle: -0.6, gap: 3.4 });
    b.cord((c) => { c.moveTo(49, 62); c.bezierCurveTo(48, 46, 50 + s * 0.4, 32, x, y); }, 3, b.C);
    b.bead(x, y, 6.6, b.A);
  },
  horizon(b, t, live) {
    const up = live * 1.6 * sin(t * 0.8);
    b.glow(55, 28 - up, 27, b.G, 0.6);
    b.cloth(ellipse(55, 27 - up, 17, 17), b.G, { gap: 3.4 });
    b.cloth((c) => { c.moveTo(-3, 43); c.bezierCurveTo(22, 23, 40, 32, 58, 41); c.bezierCurveTo(74, 34, 90, 36, 103, 43); c.lineTo(103, 63); c.lineTo(-3, 63); c.closePath(); }, b.C, { angle: 0.1, gap: 3.6 });
    b.cloth((c) => { c.moveTo(-3, 53); c.bezierCurveTo(30, 44, 58, 58, 103, 49); c.lineTo(103, 63); c.lineTo(-3, 63); c.closePath(); }, b.T, { angle: -0.08, gap: 3.6 });
  },
  'first-light'(b, t, live) {
    const { ctx } = b, g = 1 + live * 0.12 * sin(t * 0.9), y = 28;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, 100, y); ctx.clip(); ctx.translate(50, y); ctx.scale(1.8, 0.8 * g); b.glow(0, 0, 25, b.G, 0.95); ctx.restore();
    b.cord((c) => { c.moveTo(16, y); c.lineTo(84, y); }, 1.2, b.G);
    ctx.fillStyle = b.look.lit[b.G]; ctx.beginPath(); ctx.moveTo(22, y); ctx.quadraticCurveTo(50, y - 7 * g, 78, y); ctx.closePath(); ctx.fill();
    // the sea: rows of stitches, shorter and fainter as they come nearer
    [[0, 36, 30], [1, 43.5, 23], [2, 51, 15]].forEach(([i, yy, w]) => { const s = live * 2.6 * sin(t * 1.1 + i * 1.7); ctx.globalAlpha = 0.95 - i * 0.22; b.cord((c) => { for (const m of [-1, 0, 1]) { const x = 50 + s + m * w * 0.9; c.moveTo(x - w * 0.36, yy); c.quadraticCurveTo(x, yy + 3, x + w * 0.36, yy); } }, 2.2, i ? b.C : b.G); ctx.globalAlpha = 1; });
  },
  ethereal(b, t, live) {
    const { ctx } = b, bend = live * 1.6 * sin(t * 0.9 + 1.2);
    ctx.save(); ctx.translate(50, 30 + live * 2 * sin(t * 0.9)); ctx.rotate(-0.5 + live * 0.11 * sin(t * 0.9 + 0.8));
    // the quill, and barbs that leave it one by one, longest in the middle, open near the root
    const q = (u) => [-37 + 72 * u, 8 - 21 * u + 13 * u * u + bend * u * u], n = b.small ? 11 : 20;
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1), u = 0.24 + 0.74 * f, [x, y] = q(u), long = (side < 0 ? 15 : 12.5) * Math.sin(Math.PI * (0.12 + 0.8 * f)) ** 0.7, gap = !b.small && (i === 5 || i === 12) ? 0.62 : 1;
        ctx.globalAlpha = f < 0.16 ? 0.6 : 0.95;
        b.cord((c) => { c.moveTo(x, y); c.quadraticCurveTo(x + long * 0.35, y + side * long * 0.7 * gap, x + long * 0.95, y + side * long * gap); }, b.small ? 3.2 : 3.1, i % 3 ? b.C : 'wool');
      }
    }
    ctx.globalAlpha = 1;
    b.cord((c) => { for (let i = 0; i <= 12; i++) { const [x, y] = q(i / 12); c.lineTo(x, y); } }, 2);
    ctx.restore();
  },
  veil(b, t, live) {
    const k = t * 1.5, end = (u) => 27 + 46 * u + 9 + live * 5 * sin(t * 1.2 - u * 1.4) + 3 * sin(u * 6 + k);
    for (let i = 0; i < 3; i++) {
      const u = i / 3, v = u + 0.42, bow = 4 * sin(u * 5 + k);
      b.cloth((c) => { c.moveTo(20 + 58 * u, 10); c.lineTo(20 + 58 * v, 10); c.bezierCurveTo(24 + 58 * v + bow, 26, end(v) - 8, 38, end(v) + 8, 50 - 3 * i); c.quadraticCurveTo((end(u) + end(v)) / 2 + 6, 56 - 3 * i, end(u) + 4, 51 - 2 * i); c.bezierCurveTo(end(u) - 10, 38, 22 + 58 * u + bow, 26, 20 + 58 * u, 10); }, i === 1 ? 'wool' : b.C, { alpha: 0.42, gap: 3.8, angle: 1.35 });
    }
    b.cord(line(-2, 10, 102, 10), 2.8);
  },
  alley(b, t, live) {
    const { ctx } = b, a = live * 0.14 * sin(t * 1.9), flick = 1 - live * 0.4 * Math.max(0, sin(t * 7.3) * sin(t * 3.1)) ** 6;
    b.glow(50, 24, 34, b.A, 0.75 * flick);
    ctx.save(); ctx.translate(50, -2); ctx.rotate(a); b.cord(line(0, 0, 0, 12), 1.8);
    b.cloth((c) => c.ellipse(0, 25, 16, 12.5, 0, 0, TAU), b.A, { gap: 4 }); b.cord(line(-6, 13, 6, 13), 2.6, b.C); b.cord(line(-6, 37, 6, 37), 2.6, b.C); ctx.restore();
    [[36, 45, 1], [42, 51, 0.7], [39, 57, 0.45]].forEach(([x, y, o], i) => { const s = live * 2.4 * sin(t * 2 + i * 2); ctx.globalAlpha = o * flick; b.cord((c) => { c.moveTo(x + s, y); c.lineTo(52 + s * 2 - i * 3, y); c.moveTo(57 + s - i * 3, y); c.lineTo(100 - x + s, y); }, 2.4, i === 1 ? b.C : b.A); ctx.globalAlpha = 1; });
  },
  cavern(b, t, live) {
    const f = (0.3 + t * 0.42) % 1, tooth = (x, w, h, k) => b.cloth((c) => { c.moveTo(x - w, -3); c.lineTo(x + w, -3); c.bezierCurveTo(x + w * 0.4, h * 0.42, x + w * 0.18, h * 0.8, x, h); c.bezierCurveTo(x - w * 0.18, h * 0.8, x - w * 0.4, h * 0.42, x - w, -3); }, k, { gap: 3.6 });
    b.glow(52, 52, 26, b.G, 0.5);
    tooth(27, 13, 25, b.T); tooth(75, 13, 21, b.T); tooth(52, 14, 36, b.A);
    b.ctx.globalAlpha = Math.min(1, f * 9) * Math.min(1, (1 - f) * 8); b.drop(52, 45 + 14 * f * f, b.small ? 4.4 : 3.6, b.G); b.ctx.globalAlpha = 1;
  },
  space(b, t, live) {
    const { ctx } = b, n = b.small ? 14 : 22;
    const ring = (back) => { for (let i = 0; i < n; i++) { const a = (i / n) * TAU + t * 0.3; if ((sin(a) < 0) === back) b.bead(33 * Math.cos(a), 8.4 * sin(a), (b.small ? 3 : 2.3) * (1 + 0.24 * sin(a)), b.G); } };
    b.glow(50, 30, 30, b.C, 0.35);
    ctx.save(); ctx.translate(50, 30); ctx.rotate(-0.34); ring(true); ctx.restore();
    b.cloth(ellipse(50, 30, 17, 17), b.C, { angle: -0.34, gap: 3.6 });
    ctx.save(); ctx.translate(50, 30); ctx.rotate(-0.34); ring(false); ctx.restore();
  },
  fairytale(b, t, live) {
    const { ctx } = b, up = live * 1.4 * sin(t * 1.1), fl = live * 1.8 * sin(t * 2.3);
    b.crescent(70, 20 - up, 13, b.G, -0.4);
    // two towers with steep roofs, one much the taller
    b.cloth((c) => { c.rect(23, 41, 13, 22); }, 'wool', { gap: 3.4 }); b.cloth((c) => { c.rect(39, 31, 14, 32); }, 'wool', { gap: 3.4 });
    b.cloth((c) => { c.moveTo(29.5, 22); c.lineTo(38, 42); c.lineTo(21, 42); c.closePath(); }, b.C, { gap: 3.2 }); b.cloth((c) => { c.moveTo(46, 3); c.lineTo(56, 32); c.lineTo(36, 32); c.closePath(); }, b.A, { gap: 3.2 });
    ctx.fillStyle = b.dye(b.G); ctx.beginPath(); ctx.moveTo(46, 1); ctx.quadraticCurveTo(51, -1 + fl * 0.4, 56, 2 + fl); ctx.quadraticCurveTo(51, 4 + fl * 0.4, 46, 6); ctx.fill();
    ctx.globalAlpha = 1 - live * 0.4 * (0.5 + 0.5 * sin(t * 1.9)); b.bead(46, 42, 2.8, b.G); b.bead(29.5, 49, 2.4, b.G); ctx.globalAlpha = 1;
  },
  reentry(b, t, live) {
    // one dark curve, its edge alight, and the glow under it
    const { ctx } = b, g = 1 + live * 0.12 * sin(t * 1.3), edge = (c) => { c.moveTo(-4, 21); c.quadraticCurveTo(46, 38, 104, 15); };
    ctx.save(); ctx.beginPath(); edge(ctx); ctx.lineTo(104, 64); ctx.lineTo(-4, 64); ctx.closePath(); ctx.clip();
    const f = ctx.createLinearGradient(44, 26, 50, 26 + 34 * g);
    for (const [at, k, o] of [[0, b.look.lit[2], 'ff'], [0.16, b.look.dye[0], 'e6'], [0.5, b.look.dye[3], '80'], [1, b.look.dye[1], '00']]) f.addColorStop(at, `${k}${o}`);
    ctx.fillStyle = f; ctx.fillRect(-4, 0, 110, 64); ctx.restore();
    ctx.fillStyle = b.look.top; ctx.beginPath(); edge(ctx); ctx.lineTo(104, -4); ctx.lineTo(-4, -4); ctx.closePath(); ctx.fill();
    b.cord(edge, 3.4, b.G);
    [[31, 46, 9], [58, 50, 13], [40, 54, 7]].forEach(([x, y, w], i) => { const s = live * 1.6 * sin(t * 0.8 + i * 2); ctx.globalAlpha = 0.85 - i * 0.2; b.cord((c) => { c.moveTo(x + s, y); c.quadraticCurveTo(x + w / 2 + s, y - 1.6, x + w + s, y); }, 1.9, 'wool'); ctx.globalAlpha = 1; });
  },
  court(b, t, live) {
    b.glow(50, 30, 30, b.G, 0.3 + live * 0.16 * sin(t * 1.4));
    b.cloth((c) => { c.moveTo(26, 48); c.lineTo(20, 18); c.lineTo(36, 34); c.lineTo(50, 12); c.lineTo(64, 34); c.lineTo(80, 18); c.lineTo(74, 48); c.closePath(); }, b.G, { gap: 3.4 });
    b.cord(line(26, 46, 74, 46), 4.4, b.A);
    for (const [x, y] of [[20, 17], [50, 11], [80, 17]]) b.bead(x, y, 4.4, b.A);
  },
  aurora(b, t, live) {
    // two curtains of light: threads that hang upwards, brighter where the folds meet
    const { ctx, look, small } = b, step = small ? 4.6 : 3.4;
    for (const [k, base, up, w, hue] of [[1, 34, 22, 0.8, look.dye[1]], [0, 45, 34, 1, look.dye[2]]]) {
      for (let x = 6; x <= 94; x += step) {
        const f = x * 0.085 + k * 2.2 + t * 0.5, y = base + 5 * sin(f) + 2 * sin(f * 2.3 + 1), fold = 0.5 + 0.5 * Math.cos(f * 1.7 + 0.6), high = up * (0.6 + 0.4 * sin(x * 0.13 + k + t * 0.33)), g = ctx.createLinearGradient(0, y, 0, y - high), edge = Math.min(1, (x - 2) / 14, (98 - x) / 14);
        g.addColorStop(0, `${hue}00`); g.addColorStop(0.1, `${hue}ff`); g.addColorStop(0.55, `${look.air}cc`); g.addColorStop(1, `${look.dye[0]}00`);
        ctx.globalAlpha = w * edge * (0.55 + 0.45 * fold) * (0.86 + 0.14 * live * sin(t * 0.8 + x * 0.05)); ctx.strokeStyle = g; ctx.lineWidth = step * 0.72; ctx.lineCap = 'butt';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 1.5, y - high); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    b.cord((c) => { c.moveTo(-3, 55); c.quadraticCurveTo(34, 48, 60, 54); c.quadraticCurveTo(82, 58, 103, 52); }, 2.2);
  },
  elevator(b, t, live) {
    // two doors with light between them, and the hand of the floor dial over them
    const { ctx } = b, open = 2.6 + live * 1.6 * (0.5 + 0.5 * sin(t * 0.9)), at = -0.62 + live * 0.9 * (0.5 + 0.5 * sin(t * 0.55 - 1.2));
    b.glow(50, 41, 21, b.G, 0.75);
    ctx.fillStyle = b.look.lamp; ctx.fillRect(50 - open, 26, open * 2, 31);
    b.cloth((c) => c.rect(33 - open * 0.6, 26, 17 - open * 0.4, 31), b.T, { angle: Math.PI / 2, gap: 3.2 });
    b.cloth((c) => c.rect(50 + open, 26, 17 - open * 0.4, 31), b.T, { angle: Math.PI / 2, gap: 3.2 });
    b.cord((c) => c.arc(50, 20, 14, Math.PI, TAU), 2.6, b.G); b.cord(line(33, 21.4, 67, 21.4), 2.6, b.G);
    for (const a of [-1.15, -0.4, 0.4, 1.15]) b.bead(50 + 9.4 * sin(a), 20 - 9.4 * Math.cos(a), b.small ? 0 : 1.2, 'wool');
    b.cord(line(50, 19.5, 50 + 11 * sin(at), 19.5 - 11 * Math.cos(at)), 1.9, b.A); b.bead(50, 19.5, 2.6, b.A);
    b.cord(line(20, 57, 80, 57), 2.6, b.G);
  },
  sea(b, t, live) {
    // one thread of light from above, and somebody very large going by under it
    const { ctx, look } = b, x = live * 3 * sin(t * 0.35), y = live * 1.6 * sin(t * 0.5 + 1), tail = live * 2.6 * sin(t * 0.8), g = ctx.createLinearGradient(0, 0, 0, 40);
    g.addColorStop(0, `${look.lamp}88`); g.addColorStop(1, `${look.lamp}00`); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(63, -2); ctx.lineTo(70, -2); ctx.lineTo(80, 40); ctx.lineTo(56, 40); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.95; b.cord((c) => { c.moveTo(66.5, -2); c.quadraticCurveTo(66 + live * 0.8 * sin(t), 12, 67, 25); }, 1.4, b.G); ctx.globalAlpha = 1;
    ctx.save(); ctx.translate(x, y);
    b.cloth((c) => { c.moveTo(-8, 47); c.bezierCurveTo(-6, 28, 22, 24, 44, 33); c.bezierCurveTo(58, 38, 66, 40, 76, 37 + tail * 0.5); c.bezierCurveTo(80, 32 + tail, 86, 28 + tail, 93, 29 + tail); c.bezierCurveTo(90, 33 + tail, 88, 36 + tail, 86, 38 + tail); c.bezierCurveTo(90, 40 + tail, 93, 43 + tail, 94, 47 + tail); c.bezierCurveTo(87, 46 + tail, 81, 45 + tail, 77, 42 + tail * 0.5); c.bezierCurveTo(62, 52, 40, 58, 18, 58); c.bezierCurveTo(4, 58, -8, 56, -8, 47); }, b.A, { gap: 3.4, angle: 0.08 });
    b.cloth((c) => { c.moveTo(30, 49); c.bezierCurveTo(36, 52, 41, 58, 42, 64); c.bezierCurveTo(33, 62, 26, 57, 23, 51); c.closePath(); }, b.T, { gap: 3, angle: 0.8 });
    ctx.restore(); b.ends(10);
  },
  eve(b, t, live) {
    // a white hill, and far up on it one window
    const { ctx } = b, warm = 0.9 + live * 0.1 * sin(t * 1.9) * sin(t * 0.7);
    b.glow(66, 25.5, 15, b.G, 0.85 * warm);
    const h = b.small ? 1.25 : 0.8;
    ctx.save(); ctx.translate(66, 32); ctx.scale(h, h);
    b.cloth((c) => { c.rect(-5.5, -9.5, 11, 12); }, b.A, { gap: 2.8 });
    b.cloth((c) => { c.moveTo(0, -17.5); c.lineTo(8.5, -9); c.lineTo(-8.5, -9); c.closePath(); }, 'white', { gap: 2.8 });
    ctx.fillStyle = b.look.dye[2]; ctx.fillRect(-2.4, -7, 4.8, 5); ctx.restore();
    b.cloth((c) => { c.moveTo(-4, 55); c.bezierCurveTo(20, 52, 40, 33, 66, 32); c.bezierCurveTo(82, 31.5, 94, 37, 104, 43); c.lineTo(104, 64); c.lineTo(-4, 64); c.closePath(); }, 'wool', { angle: -0.2, gap: 3.8 });
    b.ends();
    const n = b.small ? 4 : 8;
    for (let i = 0; i < n; i++) { const f = ((i * 0.618) % 1 + t * 0.07) % 1, x = ((i * 37) % 88) + 6 + 2.4 * sin(f * 7 + i); if (x > 54 && x < 78 && f > 0.1 && f < 0.5) continue; ctx.globalAlpha = Math.min(1, f * 8, (1 - f) * 8); b.bead(x, -2 + 64 * f, b.small ? 2 : 1.5, 'white'); } ctx.globalAlpha = 1;
  },
  xianxia(b, t, live) {
    // three peaks, a pale sun, and the clouds they stand in
    const d = (k) => live * 3 * sin(t * 0.32 + k * 1.7), peak = (x, w, h, k, a) => b.cloth((c) => { c.moveTo(x - w, 62); c.bezierCurveTo(x - w * 0.7, 62 - h * 0.45, x - w * 0.55, 62 - h * 0.92, x - w * 0.1, 62 - h); c.bezierCurveTo(x + w * 0.35, 62 - h * 1.02, x + w * 0.45, 62 - h * 0.6, x + w, 62); c.closePath(); }, k, { gap: 3.4, angle: 1.35, alpha: a });
    b.cloth(ellipse(71, 17, 9, 9), b.G, { gap: 3.4, alpha: 0.8 });
    peak(76, 15, 38, b.T, 0.55); peak(24, 14, 35, b.T, 0.7); peak(49, 17, 55, b.C, 1);
    for (const [k, x0, x1, y] of [[0, 4, 62, 41], [1, 34, 98, 47.5], [2, -4, 74, 54.5]]) { const s = d(k); b.cloth((c) => { c.moveTo(x0 + s, y + 4); c.bezierCurveTo(x0 + 6 + s, y - 2, x0 + 15 + s, y - 2.5, x0 + 21 + s, y + 0.5); c.bezierCurveTo(x0 + 28 + s, y - 5, x1 - 24 + s, y - 4, x1 - 18 + s, y + 0.8); c.bezierCurveTo(x1 - 12 + s, y - 1.5, x1 - 4 + s, y - 0.5, x1 + s, y + 4); c.closePath(); }, 'white', { gap: 9, edge: false, alpha: 0.94 }); }
    b.ends();
  },
  train(b, t, live) {
    // one carriage going by: dark green, a yellow line, lit windows, and their light on the rails
    const { ctx } = b, s = (t * 7) % 34, jolt = live * 0.5 * Math.max(0, sin(t * 7)) ** 8;
    ctx.save(); ctx.translate(0, -jolt);
    b.cloth((c) => c.rect(-4, 10, 108, 33), '#2b6644', { gap: 3.6 });
    b.cord(line(-4, 12, 104, 12), 2.2);
    for (let x = -34 + s; x < 104; x += 34) { b.cloth((c) => c.roundRect(x + 4, 16.5, 22, 13, 2.4), b.G, { gap: 3.2 }); b.cord(line(x + 15, 16.5, x + 15, 29.5), 1.6, '#2b6644'); }
    b.cord(line(-4, 35.5, 104, 35.5), 3.6, b.G);
    ctx.restore();
    b.cord(line(-4, 49, 104, 49), 1.8); b.cord(line(-4, 56, 104, 56), 2.4);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 40, 100, 24); ctx.clip();
    for (let x = -34 + s; x < 104; x += 34) for (const [y, o] of [[49, 0.95], [56, 0.7]]) { ctx.globalAlpha = o; b.cord(line(x + 6, y, x + 24, y), 2.2, b.G); } ctx.restore(); ctx.globalAlpha = 1; b.ends();
  },
  metro(b, t, live) {
    // the mouth of a tunnel, and a lit train in it
    const { ctx } = b, k = 1 + live * 0.06 * sin(t * 0.7), arch = (r, h) => (c) => { c.moveTo(50 - r, 58); c.lineTo(50 - r, h + r); c.arc(50, h + r, r, Math.PI, TAU); c.lineTo(50 + r, 58); };
    b.cord(arch(33, 4), 2.2, b.T); ctx.globalAlpha = 0.85; b.cord(arch(27.5, 9), 2, b.C); ctx.globalAlpha = 1;
    b.cord((c) => c.arc(50, 37, 30.2, Math.PI * 1.22, Math.PI * 1.44), 2, b.A);
    b.glow(50, 41, 25, b.G, 0.55 + live * 0.12 * sin(t * 1.4));
    ctx.save(); ctx.translate(50, 56); ctx.scale(k, k); ctx.translate(-50, -56);
    b.cloth((c) => c.roundRect(34, 20, 32, 36, [11, 11, 3, 3]), b.C, { gap: 3.4 });
    b.cloth((c) => c.roundRect(38.5, 25, 23, 14, [6, 6, 2, 2]), b.G, { gap: 3 });
    for (const x of [40, 60]) b.bead(x, 47.5, 3, 'white');
    ctx.restore(); b.cord(line(8, 58, 92, 58), 2.4);
  },
  walk(b, t, live) {
    // one street lamp, and the light it leaves on the ground
    const { ctx } = b, on = 1 - live * 0.12 * (0.5 + 0.5 * sin(t * 1.1)), lit = b.look.lit[b.G], g = ctx.createLinearGradient(0, 11, 0, 53);
    g.addColorStop(0, `${lit}80`); g.addColorStop(1, `${lit}0a`);
    ctx.globalAlpha = on; ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(56, 11); ctx.lineTo(65, 11); ctx.lineTo(82, 53); ctx.lineTo(39, 53); ctx.closePath(); ctx.fill();
    b.cloth(ellipse(60.5, 53, 21.5, 4.6), b.G, { gap: 2.6 });
    b.glow(60.5, 11, 11, b.G, 1); ctx.globalAlpha = 1;
    b.cord((c) => { c.moveTo(33, 57); c.lineTo(33, 22); c.bezierCurveTo(33, 9, 42, 5.4, 55, 7.6); }, 3.2);
    ctx.save(); ctx.translate(60.5, 9.4); ctx.rotate(0.1); b.cloth((c) => c.ellipse(0, 0, 8, 3.1, 0, 0, TAU), b.G, { gap: 60 }); ctx.restore();
  },
  jianghu(b, t, live) {
    // bamboo, mist, and the hat of somebody who doesn't look up
    const { ctx } = b, sway = (k) => live * 2.2 * sin(t * 0.9 + k), dip = live * 0.035 * sin(t * 0.7);
    for (const [x, w, k] of b.small ? [[24, 5, 0]] : [[14, 3.6, 1], [25, 5, 0]]) { const s = sway(k);
      b.cloth((c) => { c.moveTo(x - w / 2, 62); c.quadraticCurveTo(x - w / 2, 30, x - w / 2 + s, -3); c.lineTo(x + w / 2 + s, -3); c.quadraticCurveTo(x + w / 2, 30, x + w / 2, 62); c.closePath(); }, b.T, { gap: 60 });
      for (const y of [9, 26, 43]) b.cord(line(x - w * 0.72 + s * (1 - y / 60), y, x + w * 0.72 + s * (1 - y / 60), y), 1.6, b.T);
      if (k === 0) for (const [y, a, l] of [[10, 0.5, 17], [26, 0.95, 14]]) { ctx.save(); ctx.translate(x + s * (1 - y / 60), y); ctx.rotate(a + s * 0.03); b.cloth((c) => { c.moveTo(1, 0); c.quadraticCurveTo(l * 0.45, -3.6, l, 0); c.quadraticCurveTo(l * 0.45, 3.2, 1, 0); }, b.T, { gap: 60 }); ctx.restore(); } }
    b.cloth((c) => { c.moveTo(48, 31); c.quadraticCurveTo(41, 46, 38, 64); c.lineTo(84, 64); c.quadraticCurveTo(80, 46, 73, 31); c.closePath(); }, b.C, { gap: 3.6, angle: 1.45 });
    ctx.save(); ctx.translate(60.5, 29); ctx.rotate(-0.07 + dip);
    b.cloth((c) => { c.moveTo(-28, 5); c.quadraticCurveTo(-9, -6, 0, -19); c.quadraticCurveTo(9, -6, 28, 5); c.quadraticCurveTo(0, 14, -28, 5); }, b.G, { gap: 3.2, angle: 0.02 });
    if (!b.small) for (const [r, y] of [[9, -8], [18, 0.5]]) { ctx.globalAlpha = 0.75; b.cord((c) => { c.moveTo(-r, y); c.quadraticCurveTo(0, y + 5.4, r, y); }, 1.1, b.G); ctx.globalAlpha = 1; }
    b.bead(0, -19.4, 2.4, b.A); ctx.restore();
    for (const [x0, x1, y, o] of [[2, 52, 51, 0.85], [44, 97, 56.5, 0.8]]) { const s = live * 3 * sin(t * 0.4 + y); ctx.globalAlpha = o; b.cord((c) => { c.moveTo(x0 + s, y); c.bezierCurveTo(x0 + 16 + s, y - 3, x1 - 18 + s, y + 3, x1 + s, y); }, 2.8, 'white'); } ctx.globalAlpha = 1;
  },
};

/** One's own mood: three cords of its strand on a thread. */
function own(b, t, live, values) {
  const { ctx, look, small } = b, s = small ? 0.95 : 0.8;
  [[30, 0], [50, 1], [70, 2]].forEach(([x, i]) => {
    const v = values[i * 5] ?? 0, a = live * 0.09 * sin(t * 1.5 - i * 0.7), drop = 11 + 5 * (1 - v / 63);
    ctx.save(); ctx.translate(x, 8); ctx.rotate(a);
    b.cord(line(0, 0, 0, drop + 37 * s), 1.9);
    [(v >> 4) & 3, (v >> 2) & 3, v & 3].forEach((l, j) => { ctx.save(); ctx.translate(0, drop + j * 16 * s); ctx.scale(s * 0.8, s * 0.8); drawKnot(ctx, l, look, 0); ctx.restore(); });
    ctx.restore();
  });
  b.cord(line(14, 8, 86, 8), 2.6);
}

const hasPicture = (id) => Object.hasOwn(PICTURES, id);

/**
 * @param {HTMLCanvasElement} canvas @param {string} id @param {object} look the window's colours (dye, lit, deep, cord, ply, wool, woolDeep, cloth, clothDeep, shine, ground)
 * @param {{w: number, h: number, t?: number, live?: number, values?: number[]}} o w × h in points; a square (or anything narrow) shows the middle
 */
function drawPicture(canvas, id, look, { w, h, t = 0, live = 0, values = [] }) {
  const dpr = Math.min(3, globalThis.devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const ctx = canvas.getContext('2d'), s = Math.min(H / BOARD.h, W / 60);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.setTransform(s, 0, 0, s, W / 2 - 50 * s, H / 2 - 30 * s);
  ctx.globalAlpha = 1;
  const b = new Brush(ctx, look, h < 34);
  if (hasPicture(id)) PICTURES[id](b, t, live); else own(b, t, live, values);
}

/** The pictures on the page. One that is touched moves, and comes to rest again; t runs only as much as it lives. */
class Pictures {
  constructor(wake) { this.items = new Map(); this.wake = wake; this.still = false; }
  /** @param {{id: string, look: object, w: number, h: number, values: number[]}} o */
  put(canvas, o) {
    const was = this.items.get(canvas), it = Object.assign(was || { t: 0, live: 0, v: 0, to: 0, lazy: 0 }, o);
    this.items.set(canvas, it);
    drawPicture(canvas, it.id, it.look, it);
  }
  /** @param {number} to 0 rest – 1 */
  live(canvas, to) { const it = this.items.get(canvas); if (it && !this.still && it.to !== to) { it.to = to; this.wake(); } }
  /** @returns {boolean} whether one still moves */
  frame(dt) {
    let moving = false;
    this.quick = false;
    for (const [canvas, it] of this.items) {
      if (!it.to && it.live < 0.002) { it.live = it.live ? 0.001 : 0; continue; }
      it.live += (it.to - it.live) * (1 - Math.exp(-dt * (it.to > it.live ? 3.5 : 2.2)));
      it.t += dt * it.live;
      moving = true;
      // the small one in the header only breathes: ten pictures a second, unless it is touched
      if (it.to >= 1 || !it.half) this.quick = true; else if ((it.lazy += dt) < 0.095) continue;
      it.lazy = 0;
      drawPicture(canvas, it.id, it.look, it);
    }
    return moving;
  }
}

return { BOARD, SAYS, hasPicture, drawPicture, Pictures };
})();
