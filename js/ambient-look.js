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

// The four mean the same everywhere; what they are made as goes with the place (a look's `knots`): 'thread', 'east', 'iron', 'shore', 'green'.

const DROP = ['M0-10.4C1.4-5.8 7.6-1.4 7.6 3.4A7.6 7 0 0 1-7.6 3.4C-7.6-1.4-1.4-5.8 0-10.4Z', 'M-6.2.4C-2.6 2.2 2.6 2.2 6.2.4M-6.4 5.2C-2.4 7 2.4 7 6.4 5.2'];
const LEAF = ['M9-8.6C3.6-10.8-5.6-8.4-8.2-1.4-9.6 2.6-8.4 6.6-6.2 9.4-4.8 3.6-1 .6 3.2-1.4 6.2-2.9 8.2-5.4 9-8.6Z', 'M6.6-7C.6-6-4.6-2-6.2 6.6M-2.4-8-1.6-3.8M-7.2-3-4-1.4'];
const PEBBLE = ['M-1.6-7.2C4.6-8 10-4.6 10 .4 10 5.4 5 7.6-.4 7.6-6 7.6-10 5-10 .4-10-4-6.6-6.6-1.6-7.2Z', 'M-8.6-3C-3-.6 3-.8 8.6-3.2M-9 2.8C-3.4 5 3.4 4.8 9 2.6'];
const SETS = {
  // wound thread: a wedge, a crescent, a ball, a toggle
  thread: () => [
    ['M0-9.5C2.6-6 7.4 1.6 9.4 6.2 6 9.6-6 9.6-9.4 6.2-7.4 1.6-2.6-6 0-9.5Z', 'M-4.6-.6C-1.6 1 1.6 1 4.6-.6M-7 3.4C-2.4 5.6 2.4 5.6 7 3.4'],
    ['M6.6-7.6A9.6 9.6 0 1 0 6.6 7.6 6.6 6.6 0 0 1 6.6-7.6Z', 'M-9-2.6-3.4-1.2M-8.4 3.6-3.2 1.9M-3.4-8.6-1.2-4.6M-3.4 8.6-1.2 4.6'],
    ['M0-9.2C5.6-9.2 9.4-5 9.4 0S5.6 9.2 0 9.2-9.4 5-9.4 0-5.6-9.2 0-9.2Z', 'M-8-4C-3-1 3-1 8-4M-9.2.8C-3.6 3.8 3.6 3.8 9.2.8M-6.8 5.6C-2.4 7.6 2.4 7.6 6.8 5.6'],
    ['M-8-4.6C-3-5.6 3-5.6 8-4.6 11.4-3.6 11.4 3.6 8 4.6 3 5.6-3 5.6-8 4.6-11.4 3.6-11.4-3.6-8-4.6Z', 'M-5-5-4 5M0-5.3 0 5.3M5-5 4 5'],
  ],
  // a small bronze bell, a slit ring of jade, a coin with a square hole, a knot laid as a lozenge
  east: () => [
    ['M-1.6-9.4C-1.6-10.6 1.6-10.6 1.6-9.4L1.6-8.2C4.9-7.6 5.9-5.2 6.2-1.8 6.5 1.8 7.2 4.6 9 7.4 6.4 8.2 3.2 6.6 0 6.6-3.2 6.6-6.4 8.2-9 7.4-7.2 4.6-6.5 1.8-6.2-1.8-5.9-5.2-4.9-7.6-1.6-8.2Z', 'M-6-3.4C-2-2.2 2-2.2 6-3.4M-6.4 1.6C-2.2 2.9 2.2 2.9 6.4 1.6'],
    ['M8.9-3.6A9.6 9.6 0 1 0 8.9 3.6L3.6 1.5A3.9 3.9 0 1 1 3.6-1.5Z', 'M-9-2.6-4.4-1.2M-7.4 5.4-3.8 2.6M-1-9-.6-4.7M1.8 9 1 4.9'],
    ['M9.4 0A9.4 9.4 0 1 1-9.4 0 9.4 9.4 0 1 1 9.4 0ZM-3.1-3.1V3.1H3.1V-3.1Z', 'M-7.2 0A7.2 7.2 0 0 1-2.6-6.7M7.2 0A7.2 7.2 0 0 1 2.6 6.7'],
    ['M-10.6 0-1.4-7.2C-.6-7.9.6-7.9 1.4-7.2L10.6 0 1.4 7.2C.6 7.9-.6 7.9-1.4 7.2Z', 'M-6-3.4 3.4 4.6M-2.6-5.6 6 2.4M-6 3.4 3.4-4.6M-2.6 5.6 6-2.4'],
  ],
  // a work lamp, a crane's hook, a nut, a tag
  iron: () => [
    ['M-2-9.6H2V-7.4C6.4-6.6 9.2-2.4 9.6 3H3.4A3.5 3.5 0 0 1-3.4 3H-9.6C-9.2-2.4-6.4-6.6-2-7.4Z', 'M-8.4-.8C-3 .6 3 .6 8.4-.8M-5.6-4.6C-2-3.6 2-3.6 5.6-4.6'],
    ['M-1.9-5.3A3.3 3.3 0 1 1 1.9-5.3L2.2-2.9C-1.6-1.8-3.4.6-2.6 2.8-1.6 5.6 3 5.9 4.5 2.9L4.9.2 7.4-2.2 9.6.8C10 6.4 5.8 10.4.6 10.3-4.8 10.2-9 6.2-8.8 1.4-8.6-1.8-5.6-4-2.2-4.6ZM1.4-8A1.4 1.4 0 1 0-1.4-8 1.4 1.4 0 1 0 1.4-8Z', 'M-6.8-.6-3.4.6M-6.6 5.6-3 3.8M.4 9.2.6 5.6M7.8 6.2 4.8 4.1'],
    ['M-9.9 0-5-8.6H5L9.9 0 5 8.6H-5ZM4.1 0A4.1 4.1 0 1 0-4.1 0 4.1 4.1 0 1 0 4.1 0Z', 'M-8-1.4-4.3-7M8 1.4 4.3 7M-2.4 7.2H2.6'],
    ['M-11 0-6.4-5.8H9.4C10.4-5.8 11-5.2 11-4.2V4.2C11 5.2 10.4 5.8 9.4 5.8H-6.4ZM-4.4 0A1.7 1.7 0 1 0-7.8 0 1.7 1.7 0 1 0-4.4 0Z', 'M-1.4-2.4H7.8M-1.4 2.2H5'],
  ],
  // a drop, a bent leaf, a pebble, and a shell by the water, a pod of peas where things grow
  shore: () => [DROP, LEAF, PEBBLE, ['M-2.4-8.6H2.4L3.2-6.2C7.6-5.4 11.2-1.6 11.4 2.6 11.4 5 9.6 6 7.6 5.6 6.8 7.8 4.6 8.4 3 7.2 1.8 9 -1.8 9 -3 7.2-4.6 8.4-6.8 7.8-7.6 5.6-9.6 6-11.4 5-11.4 2.6-11.2-1.6-7.6-5.4-3.2-6.2Z', 'M0-5.4V7.4M-1.5-5.2-3.6 5.6M1.5-5.2 3.6 5.6M-2.7-4.4-7.6 3.8M2.7-4.4 7.6 3.8']],
  green: () => [DROP, LEAF, PEBBLE, ['M-12.4-2.6C-10-3-9.2-5.4-6.2-5.4-4.6-5.4-3.6-4.8-2.9-4.2-2-5.4 2-5.4 2.9-4.2 3.8-5 5-5.4 6.4-5.4 9.4-5.2 10.4-2.6 12.4-1.8 11.4 2.6 6.4 5.8 0 5.8-6.6 5.8-11.6 2.8-12.4-2.6Z', 'M-3.6 0A2.5 2.5 0 1 1-8.6 0 2.5 2.5 0 1 1-3.6 0M2.6.3A2.6 2.6 0 1 1-2.6.3 2.6 2.6 0 1 1 2.6.3M8.6 0A2.5 2.5 0 1 1 3.6 0 2.5 2.5 0 1 1 8.6 0']],
};
const made = {};
const setOf = (name) => (made[name] ||= (SETS[name] || SETS.thread)().map(([shape, turns]) => [new Path2D(shape), new Path2D(turns)]));

/**
 * @param {CanvasRenderingContext2D} ctx at (0,0) = the knot's middle, in knot units (about 20 across)
 * @param {number} letter 0–3
 * @param {{dye: string[], lit: string[], deep: string[], knots?: string}} look a look's `pieces`
 * @param {number} level 0–1: how much it is sounding
 */
function drawKnot(ctx, letter, look, level) {
  const [shape, turns] = setOf(look.knots || 'thread')[letter];
  ctx.fillStyle = look.dye[letter];
  ctx.fill(shape, 'evenodd');
  if (level > 0.01) {
    const was = ctx.globalAlpha;
    ctx.globalAlpha = was * Math.min(1, level);
    ctx.fillStyle = look.lit[letter];
    ctx.fill(shape, 'evenodd');
    ctx.globalAlpha = was;
  }
  ctx.strokeStyle = look.deep[letter];
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  ctx.stroke(turns);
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

/** top and ground: the stage from above to below (the panels stand on ground), by way of mid where there is one; air: the light in the folds; lamp: what glows; dye: wedge, crescent, round, toggle.
 *  cords: false where nothing hangs before the picture (stage.js draws them up).
 *  move: weight (how fast it swings), wind (how much), pace (how fast the wind turns). group: its row on the wall of moods. */
const WORLDS = {
  rain: { group: 'sky', top: '#2a3b3a', ground: '#1b2a2a', ink: '#e6f0ec', air: '#6fa3a8', lamp: '#bfe0dc', dye: ['#a9c9b8', '#62a9c4', '#cdbb86', '#6f9f6c'], move: { wind: 0.8, pace: 1.1 } },
  morning: { group: 'sky', top: '#fbdcae', ground: '#f8ecd8', ink: '#3b2414', air: '#f2a65e', lamp: '#ffc55c', dye: ['#cc5a30', '#7f93ad', '#df9a26', '#8d8d4c'], move: { wind: 1 } },
  night: { group: 'far', top: '#122048', ground: '#0a1228', ink: '#e8edf8', air: '#3b62b8', lamp: '#c9d8f8', dye: ['#8c9fd6', '#5580dc', '#dde4f0', '#6a7ea8'], move: { wind: 0.6, pace: 0.8 } },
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
  reentry: { group: 'far', top: '#0a0913', ground: '#0d2148', ink: '#f6f7ff', air: '#f0705a', lamp: '#ffd9a0', dye: ['#ff7d63', '#4f9bea', '#ffe9c6', '#9c7bdc'], move: { wind: 0.7, weight: 0.6 } },
  aurora: { group: 'far', top: '#050914', ground: '#07151a', ink: '#e9f8f1', air: '#2bd08c', lamp: '#8a63f2', dye: ['#b57df2', '#3fc4b4', '#adf2b4', '#5c7fe0'], move: { wind: 1.2, weight: 0.5, pace: 0.6 } },
  sea: { group: 'far', top: '#0e3350', ground: '#020a14', ink: '#deeef6', air: '#1f6a94', lamp: '#a8e0f4', dye: ['#6b93b4', '#2ea2c8', '#d2eef4', '#437a8c'], move: { wind: 0.7, weight: 0.38, pace: 0.4 } },
  xianxia: { group: 'east', top: '#241a4c', mid: '#4c2050', ground: '#2a1238', ink: '#fbeee6', air: '#d8607a', lamp: '#ffc48a', dye: ['#ee5a44', '#8f9fe0', '#ffc878', '#c080b8'], move: { wind: 0.7, weight: 0.6, pace: 0.4 } },
  immortals: { group: 'east', top: '#0b3560', mid: '#12605f', ground: '#0a2f42', ink: '#f3faf0', air: '#63d3b4', lamp: '#ffe9b0', dye: ['#a5cbef', '#5fcdb2', '#f6d98c', '#a98be0'], move: { wind: 0.7, weight: 0.55, pace: 0.4 } },
  yunhai: { group: 'east', top: '#14235e', mid: '#33448c', ground: '#30295f', ink: '#f2f3ff', air: '#b4b8ff', lamp: '#e6ecff', dye: ['#f08fae', '#8fb0ff', '#f4d9a0', '#b49cf0'], move: { wind: 0.55, weight: 0.6, pace: 0.4 } },
  zhulin: { group: 'east', top: '#073a3a', mid: '#0f4f45', ground: '#062420', ink: '#ecfaee', air: '#5fd8b0', lamp: '#d8ffe4', dye: ['#ffd976', '#4fbfa8', '#e8f2a0', '#8fdc8a'], move: { wind: 0.5, weight: 1, pace: 0.7 } },
  qianshi: { group: 'east', top: '#1e1a4e', mid: '#46265f', ground: '#231636', ink: '#faf0ee', air: '#9a7ad0', lamp: '#ffb880', dye: ['#ff7a5c', '#94a8ee', '#ffd09a', '#b98ad0'], move: { wind: 0.45, weight: 1.1, pace: 0.6 } },
  zongmen: { group: 'east', top: '#172a6a', mid: '#443a80', ground: '#2c1f4c', ink: '#fbf2ea', air: '#e08a96', lamp: '#ffd596', dye: ['#f0644e', '#8f9ff0', '#ffd080', '#b08ac8'], move: { wind: 0.4, weight: 1.2, pace: 0.8 } },
  dujie: { group: 'east', top: '#1c1948', mid: '#2e1f52', ground: '#0c0b1c', ink: '#f4f1fb', air: '#6a4fb0', lamp: '#ffe4b0', dye: ['#b48cf0', '#7088e0', '#ffdc8a', '#d0709c'], move: { wind: 0.8, weight: 1.2, pace: 0.8 } },
  mijing: { group: 'east', top: '#33206c', mid: '#5a2c70', ground: '#141f52', ink: '#f3f3fb', air: '#6fd8c4', lamp: '#d8ffe8', dye: ['#f07fae', '#55cfc0', '#f8ecac', '#a58cf0'], move: { wind: 0.35, weight: 0.45, pace: 0.4 } },
  dock: { group: 'place', top: '#0d1534', mid: '#1b1a48', ground: '#080b1c', ink: '#eef2ff', air: '#3a5fc8', lamp: '#ffb860', dye: ['#ff62b0', '#36c6ea', '#ffc070', '#8d9cc6'], move: { wind: 0.3, weight: 1.6, pace: 0.8 } },
  train: { group: 'place', top: '#34406a', ground: '#12301f', ink: '#f7f2de', air: '#cf8650', lamp: '#ffd684', dye: ['#de7444', '#86a8c2', '#f2ca3e', '#549f69'], move: { wind: 0.6, weight: 1.3, pace: 1.5 } },
  metro: { group: 'place', top: '#13242f', ground: '#081720', ink: '#e8f3f8', air: '#3a90b6', lamp: '#ffe1aa', dye: ['#ff668f', '#52b8e0', '#ffd68c', '#b6c9d6'], move: { wind: 0.7, weight: 1.35, pace: 1.6 }, cords: false },
  walk: { group: 'place', top: '#14202f', ground: '#070d13', ink: '#f4f3e4', air: '#4c8a50', lamp: '#ffca55', dye: ['#c4a074', '#4d88a6', '#ffcd58', '#6cab58'], move: { wind: 1, weight: 1.1, pace: 0.9 } },
  jianghu: { group: 'east', top: '#a5dcd6', mid: '#e2ecc8', ground: '#ffe3c4', ink: '#12302f', air: '#ffffff', lamp: '#fff4d0', dye: ['#c8412c', '#2f7a8a', '#94601a', '#3a8066'], move: { wind: 0.65, weight: 0.9, pace: 0.7 } },
};

/** The air in the pictures that are painted all over, from above to below the name: from one hue to another, each with a light of its own. */
const SKIES = {
  rain: [[0, '#16282e'], [0.4, '#2f525a'], [0.66, '#4e726c'], [1, '#13211f']],
  morning: [[0, '#f8a868'], [0.3, '#ffcf8c'], [0.6, '#fff0c8'], [1, '#f9e4bd']],
  night: [[0, '#081240'], [0.4, '#1f3f92'], [0.62, '#5470c0'], [1, '#0a1434']],
  'focus-room': [[0, '#9fd6ea'], [0.3, '#e4f4ec'], [0.6, '#fbecc8'], [1, '#f3e2bf']],
  garden: [[0, '#c4ee94'], [0.4, '#f6fcd4'], [0.7, '#cfeb9e'], [1, '#d4eeb2']],
  horizon: [[0, '#241c58'], [0.24, '#7a3a80'], [0.46, '#ff9560'], [0.7, '#7a3464'], [1, '#381838']],
  'first-light': [[0, '#10244a'], [0.3, '#35628c'], [0.5, '#f0ae62'], [1, '#0b1828']],
  alley: [[0, '#160a1c'], [0.45, '#58122e'], [0.72, '#2c0a18'], [1, '#09060b']],
  cavern: [[0, '#121e27'], [0.45, '#355c70'], [0.74, '#1d3542'], [1, '#0d151b']],
  space: [[0, '#0a0626'], [0.5, '#2c1a68'], [1, '#080412']],
  aurora: [[0, '#040818'], [0.5, '#0a3440'], [1, '#05110f']],
  sea: [[0, '#17638a'], [0.4, '#0e3e60'], [1, '#020a14']],
  train: [[0, '#2a3470'], [0.2, '#d08a68'], [0.4, '#3c5a60'], [0.62, '#1f4030'], [1, '#0f2418']],
  metro: [[0, '#0a1a26'], [0.5, '#17455c'], [1, '#07131b']],
  dock: [[0, '#0a1034'], [0.34, '#2b2468'], [0.56, '#8a2f86'], [0.7, '#141a44'], [1, '#070a1a']],
  reentry: [[0, '#06050e'], [0.4, '#1a1030'], [1, '#0d2148']],
  walk: [[0, '#0b1524'], [0.5, '#1c3a44'], [1, '#060b10']],
  xianxia: [[0, '#191446'], [0.3, '#5a2468'], [0.55, '#d8506a'], [0.72, '#ff9a68'], [0.86, '#4a1a4e'], [1, '#1d0f34']],
  immortals: [[0, '#06264e'], [0.3, '#0d6a7c'], [0.6, '#5fd0a8'], [0.74, '#d8f0b0'], [0.88, '#12707a'], [1, '#083046']],
  jianghu: [[0, '#4fb0b8'], [0.3, '#a8dcc8'], [0.55, '#ffe0a8'], [0.75, '#ffd0b0'], [1, '#fff0dc']],
  qianshi: [[0, '#12123c'], [0.4, '#3c2478'], [0.72, '#8a3c80'], [1, '#1a1238']],
  yunhai: [[0, '#0a1a58'], [0.35, '#3558c0'], [0.6, '#a8a0f0'], [0.8, '#5060c0'], [1, '#1c2668']],
  zhulin: [[0, '#02262a'], [0.4, '#0a5a50'], [0.7, '#1f9478'], [1, '#02201e']],
  zongmen: [[0, '#101f64'], [0.26, '#4650b8'], [0.42, '#c070a8'], [0.54, '#ffa878'], [0.72, '#5a4090'], [1, '#151a50']],
  mijing: [[0, '#240f5c'], [0.28, '#6a2f9c'], [0.52, '#f080b0'], [1, '#141a50']],
  dujie: [[0, '#0b0a20'], [1, '#0b0a20']],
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
  // from the clouds up to the palace; brightest in the middle of the cloud, stillest in the hall of jade
  immortals: {
    'a sea of clouds': { ground: '#134350', air: '#8fd8cf', lamp: '#fff1c8' }, 'take-off': { ground: '#155456', air: '#9ee6d0', lamp: '#fff4d2' }, 'through the cloud': { ground: '#1b625e', air: '#d8f7ea', lamp: '#ffffff' }, 'peaks in the air': { ground: '#0f4a4f', air: '#5fc7ae', lamp: '#ffe2a0' },
    'the jade hall': { ground: '#0c4038', air: '#4fb58c', lamp: '#d6f5dc' }, sleeves: { ground: '#1d4a62', air: '#a5cbef', lamp: '#ffeed6' }, swords: { ground: '#0a2338', air: '#7fa9dc', lamp: '#e8f4ff' }, 'the palace': { ground: '#4a4326', air: '#f2d489', lamp: '#fff0bf' },
  },
  yunhai: { 'above the clouds': { ground: '#4a4488', air: '#dcd8ff', lamp: '#fff2d0' } },
  // it presses, breaks off, and then there is only light: no text stands on that ground, and the cords weigh hardly anything there
  dujie: {
    'it presses': { ground: '#08080f', air: '#3f4573', lamp: '#fff0c0', move: { wind: 1, weight: 1.4, pace: 1 } }, nothing: { ground: '#050509', air: '#1b1d30', lamp: '#8f93b8', move: { wind: 0.05, weight: 1.5, pace: 0.2 } },
    light: { top: '#6a5fb4', mid: '#c79ac8', ground: '#ffe6d0', air: '#ffffff', lamp: '#fff0cf', bare: true, thread: '#3f4470', threadPly: '#8d92bd', cord: '#4c5180', ply: '#9da2c8', move: { wind: 0.5, weight: 0.16, pace: 0.4 } }, away: { top: '#40387c', mid: '#80609c', ground: '#c09cae', air: '#ffffff', lamp: '#fff0cf', bare: true, thread: '#2c3057', threadPly: '#8d92bd', cord: '#383d68', ply: '#9da2c8', move: { wind: 0.4, weight: 0.16, pace: 0.35 } },
  },
  // the hall's lamps hang on the same hum
  dock: { 'a ship wakes': { ground: '#060814', air: '#2f50b0', lamp: '#ffb860' }, 'a ship comes home': { ground: '#060814', air: '#2f50b0', lamp: '#ffb860' }, 'the hum is off': { ground: '#05070f', air: '#1b2650', lamp: '#5a6a92' } },
  // the two skies change places
  mijing: { 'the other sky': { ground: '#3a1f45', air: '#c06a92', lamp: '#ffc9d6' }, 'for a moment': { ground: '#1d4a4c', air: '#d8ef9f', lamp: '#f4ffd8' }, 'sealed again': { ground: '#2a1c3f', air: '#8a5a94', lamp: '#e8b9cf' }, 'it stands still': { ground: '#3a1f45', air: '#c06a92', lamp: '#ffc9d6' }, 'all of it': { ground: '#1d4a4c', air: '#d8ef9f', lamp: '#f4ffd8' } },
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

/** What the four pieces on the cords are, where they are not of thread (knots.js), and of what each is made: on dark ground, on light. The scenes and cards keep the mood's own dyes. */
const PIECES_OF = { ...Object.fromEntries(['xianxia', 'immortals', 'jianghu', 'qianshi', 'yunhai', 'zhulin', 'zongmen', 'dujie', 'mijing'].map((id) => [id, 'east'])), dock: 'iron', rain: 'green', garden: 'green', morning: 'green', 'focus-room': 'shore', cavern: 'shore', sea: 'shore' };
const MATTER = {
  east: [['#c89a54', '#8fd6b8', '#e2c27c', '#d8654e'], ['#8a6428', '#2f7a66', '#94701e', '#ab3a2a']], iron: [['#ffb04c', '#58bfe6', '#c2cee8', '#ee6aa6'], ['#8a5a1c', '#55666a', '#66716f', '#7a6636']],
  shore: [['#7fc4dc', '#7fb09a', '#c2bba8', '#e8b79c'], ['#1f7f9c', '#3b8266', '#8a7c5e', '#c0664a']], green: [['#8cc6da', '#86b874', '#c8bda2', '#b9c266'], ['#1f7a9c', '#2f7c3c', '#86785a', '#8a8a14']],
};
const made = new Map();
/** A mood's whole look; `part`: with the light of that part of its arc, if it has one. */
function lookOf(id, part = null) {
  const key = known(id), light = part && LIGHTS[key]?.[part];
  if (light) {
    const name = `${key}/${part}`;
    if (!made.has(name)) { const base = lookOf(id); made.set(name, { ...base, ...light, move: { ...base.move, ...light.move }, id: name }); }
    return made.get(name);
  }
  if (made.has(key)) return made.get(key);
  const w = WORLDS[key], knots = PIECES_OF[key] || 'thread', dark = lum(w.ground) < 0.2, far = dark ? '#ffffff' : '#000000';
  const floor = mix(w.ground, w.ink, dark ? 0.055 : 0.045), raised = mix(w.ground, dark ? w.ink : '#ffffff', dark ? 0.1 : 0.55), press = mix(w.ground, w.ink, 0.17);
  const grounds = [w.top, ...(w.mid ? [w.mid] : []), w.ground, floor, raised, ...Object.values(LIGHTS[key] || {}).filter((l) => !l.bare).map((l) => l.ground)], ink = readable(w.ink, [...grounds, press], 7, far);
  const wool = dark ? mix(w.ink, w.ground, 0.2) : mix(w.ground, w.ink, 0.3);
  const tones = (dye) => ({ dye, lit: dye.map((c) => (dark ? mix(c, mix(w.lamp, '#ffffff', 0.55), 0.62) : vivid(c))), deep: dye.map((c) => mix(c, dark ? '#000000' : '#1c1410', dark ? 0.5 : 0.48)) });
  const look = {
    id: key, key, dark, top: w.top, head: w.top, mid: w.mid || null, ground: w.ground, floor, raised, press, ink, air: w.air, lamp: w.lamp, sky: SKIES[key] || [[0, w.top], [1, w.ground]], whole: !!SKIES[key], move: { weight: 1, wind: 1, pace: 1, ...w.move }, cords: w.cords !== false,
    soft: readable(mix(ink, w.ground, 0.32), [...grounds, press], 4.6, far),
    line: mix(w.ground, ink, dark ? 0.24 : 0.22), rim: readable(mix(w.ground, ink, 0.4), [w.ground, floor], 3, far),
    accent: readable(w.dye[['alley', 'garden', 'focus', 'lofi'].includes(key) ? 0 : 2], [w.ground, floor], 3.1, far),
    ...tones(w.dye), pieces: { knots, ...tones(MATTER[knots] ? w.dye.map((c, i) => readable(mix(MATTER[knots][dark ? 0 : 1][i], c, 0.2), grounds, dark ? 3.2 : 2.6, far)) : w.dye) },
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
/** The rows of the wall, from above to below, and how many may stand side by side in each: so many as there are fill it. One's own moods, and any without a group, stand in the last. */
const GROUPS = Object.freeze([['sky', 'Under the sky', 6], ['quiet', 'Quiet', 6], ['place', 'Somewhere', 6], ['far', 'Far out', 6], ['east', 'Rivers, lakes and immortals', 9], ['own', 'Your own', 6]]);
/** The order of a row, where it isn't the plugin's: light and dark in turn, and no two that are alike side by side. */
const ORDER = ['xianxia', 'immortals', 'jianghu', 'qianshi', 'yunhai', 'zhulin', 'zongmen', 'mijing', 'dujie'];
const inOrder = (ids) => [...ids].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
const groupOf = (id) => { const g = Object.hasOwn(WORLDS, id) && WORLDS[id].group; return GROUPS.some(([x]) => x === g) ? g : 'own'; };
const nearest = known;
const partsOf = (id) => Object.keys(LIGHTS[id] || {});
/** Moods whose text names say their notes keep a pulse, and so on, are in moods.js; this only colours. */
const NAMES = Object.freeze(Object.keys(WORLDS));

return { WORLDS, rgbOf, mix, contrast, lookOf, GROUPS, inOrder, groupOf, nearest, partsOf, NAMES };
})();

// ──────────── window/js/cloth.js ────────────
AmbientLib['cloth'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Cloth and hair in the air. A length of it is a row of short pieces that never stretch: each turns towards where the air and
// its own weight want it, a little after the one before it, so that whatever happens at the body runs out to the end, later and
// farther there. The air itself never repeats. `Figure` is somebody who stands on a sword and lets it carry them, about eight
// heads tall, made of such lengths; one unit is an eighth of a head and a bit, the sword is under their feet at (0, 0).

const { sin, cos, atan2, PI } = Math, TAU = PI * 2;
/** A slow restlessness, about −1 to 1, that doesn't come round again: `k` for each thing its own. */
const drift = (t, k = 0) => (sin(t + k * 1.7) + 0.62 * sin(t * 0.618 + k * 4.1) + 0.38 * sin(t * 0.382 + k * 7.3)) / 1.6;
const wrap = (a) => a - TAU * Math.round(a / TAU);

class Length {
  /** @param {{n?: number, long: number, heavy?: number, flutter?: number, quick?: number, waves?: number, firm?: number, k?: number}} o heavy: how much it hangs; flutter: how far its waves go at the end; quick: how fast they run; waves: how many there are on it; firm: how closely it keeps to the piece before */
  constructor(o) {
    Object.assign(this, { n: 10, heavy: 0.4, flutter: 0.5, quick: 1, waves: 1.3, firm: 14, k: 0 }, o);
    const { n } = this;
    this.a = new Float64Array(n).fill(PI / 2); this.v = new Float64Array(n); this.fx = new Float64Array(n); this.fy = new Float64Array(n);
    this.grow = Float64Array.from({ length: n }, (_, j) => ((j + 1) / n) ** 1.15);
    this.x = new Float64Array(n + 1); this.y = new Float64Array(n + 1);
  }

  /** `ax`, `ay`: the air as it comes by the body; `t` its own time; `from`: the way it leaves the body, if it is held there. */
  step(dt, t, ax, ay, from = null) {
    const { n, a, v, fx, fy, heavy, firm } = this, speed = Math.hypot(ax, ay), run = 1 - Math.exp(-dt * (7 + 9 * speed));
    for (let j = 0; j < n; j++) {
      const s = (j + 1) / n, px = j ? fx[j - 1] : ax, py = j ? fy[j - 1] : ay;
      fx[j] += (px - fx[j]) * run; fy[j] += (py - fy[j]) * run;                                   // what the air did at the body comes by here a little later
      const strong = Math.hypot(fx[j], fy[j]), wave = 0.62 * this.flutter * this.grow[j] * (0.5 + 0.5 * Math.min(1.2, strong)) * drift(t * this.quick * 1.15 - s * this.waves * 3.6, this.k); // from one wave to the next it takes some six seconds
      const want = atan2(fy[j] * strong + heavy, fx[j] * strong) + wave, held = j ? a[j - 1] : from;
      const pull = 10 + 16 * strong, turn = wrap(want - a[j]) * pull * (0.55 + 0.45 * s) + (held === null ? 0 : wrap(held - a[j]) * firm * (j ? 1 : 4) * (1.15 - s * 0.8));
      v[j] += (turn - v[j] * (5.4 + 1.6 * strong)) * dt; a[j] += v[j] * dt;
    }
  }

  /** Where it lies when it hangs from (x, y). */
  lay(x, y) { const l = this.long / this.n; this.x[0] = x; this.y[0] = y; for (let j = 0; j < this.n; j++) { this.x[j + 1] = this.x[j] + cos(this.a[j]) * l; this.y[j + 1] = this.y[j] + sin(this.a[j]) * l; } return this; }
}

/** A soft line through points [x, y, x, y, …], on from where the pen is. */
const through = (c, p, first = false) => { if (first) c.moveTo(p[0], p[1]); else c.lineTo(p[0], p[1]); for (let i = 2; i < p.length - 2; i += 2) c.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2); c.lineTo(p.at(-2), p.at(-1)); };
/** The two sides of a length that is as wide as `wide(s)` says, down one side and back up the other. `up`: how much of it lies above; `curl`: how its edges run in and out by themselves, at the time `t`. */
const sides = (l, wide, up = 0.5, curl = 0, t = 0) => { const { n, x, y, k } = l, one = [], two = []; for (let j = 0; j <= n; j++) { const i = Math.max(1, Math.min(n - 1, j)), s = j / n, dx = x[i + 1] - x[i - 1], dy = y[i + 1] - y[i - 1], m = Math.hypot(dx, dy) || 1, w = wide(s), a = up * (1 + curl * s * sin(s * 5.5 - t * 0.7 + k)), b = (1 - up) * (1 + curl * s * sin(s * 4.7 - t * 0.6 + k * 2.3)); one.push(x[j] + (dy / m) * w * a, y[j] - (dx / m) * w * a); two.unshift(x[j] - (dy / m) * w * b, y[j] + (dx / m) * w * b); } return [one, two]; };
const shade = (c, x0, y0, x1, y1, list) => { const g = c.createLinearGradient(x0, y0, x1, y1); list.forEach((k, i) => g.addColorStop(i / (list.length - 1), k)); return g; };
const along = (c, l, list) => shade(c, l.x[0], l.y[0], l.x[l.n], l.y[l.n], list);

const HAIR = '#0d1c33', SKIN = '#ffe9d2';
const STEP = 1 / 60;

class Figure {
  constructor(k = 0) {
    this.k = k; this.t = 0; this.rest = 0;
    const L = (long, o) => new Length({ long, ...o });
    // everything that moves, each with its own length, weight and hand
    this.scarf = [L(50, { n: 15, heavy: 0.1, flutter: 0.85, waves: 1.5, quick: 0.8, firm: 9, k: 1 }), L(41, { n: 13, heavy: 0.16, flutter: 0.9, waves: 1.3, quick: 0.92, firm: 9, k: 2.3 })];
    this.veil = [L(44, { n: 13, heavy: 0.3, flutter: 0.72, waves: 1.3, quick: 0.72, firm: 11, k: 3.1 }), L(35, { n: 11, heavy: 0.46, flutter: 0.66, waves: 1.15, quick: 0.78, firm: 11, k: 4.4 })];
    this.front = L(23.4, { n: 7, heavy: 2.6, flutter: 0.1, waves: 0.8, quick: 0.8, firm: 24, k: 5.2 });
    this.back = L(29, { n: 10, heavy: 0.95, flutter: 0.4, waves: 1.1, quick: 0.74, firm: 16, k: 5.9 });
    this.sleeve = L(28, { n: 11, heavy: 0.36, flutter: 0.62, waves: 1.15, quick: 0.86, firm: 12, k: 6.7 });
    this.cuff = L(14, { n: 7, heavy: 2.1, flutter: 0.34, waves: 0.8, quick: 0.95, firm: 8, k: 7.7 });
    this.hair = [L(29, { n: 12, heavy: 0.24, flutter: 0.56, waves: 1.2, quick: 0.95, firm: 17, k: 8.8 }), L(21, { n: 9, heavy: 0.34, flutter: 0.52, waves: 1.15, quick: 1.05, firm: 14, k: 9.6 }), L(16, { n: 8, heavy: 0.2, flutter: 0.7, waves: 1.2, quick: 1.2, firm: 11, k: 10.9 })];
    this.ribbon = [L(22, { n: 10, heavy: 0.08, flutter: 0.8, waves: 1.4, quick: 1.25, firm: 9, k: 11.5 }), L(17, { n: 9, heavy: 0.12, flutter: 0.85, waves: 1.3, quick: 1.35, firm: 9, k: 12.8 })];
    this.sash = [L(17, { n: 8, heavy: 0.55, flutter: 0.55, waves: 1.1, quick: 1.05, firm: 9, k: 13.3 }), L(13, { n: 7, heavy: 0.6, flutter: 0.6, waves: 1, quick: 1.15, firm: 9, k: 14.6 })];
    this.all = [...this.scarf, ...this.veil, this.front, this.back, this.sleeve, this.cuff, ...this.hair, ...this.ribbon, ...this.sash];
    this.pose(0, 0, 0);
    this.settle(); this.home = this.all.map((l) => [l.a, l.v, l.fx, l.fy].map((x) => x.slice())); this.homeT = this.t;
  }

  /** As it was in the beginning. */
  again() { this.all.forEach((l, i) => [l.a, l.v, l.fx, l.fy].forEach((x, j) => x.set(this.home[i][j]))); this.t = this.homeT; this.rest = 0; this.pose(0, 0, 0); this.lay(); return this; }

  /** How it stands: `lean` forward, the sword's `tilt`, how far the hand is `out` (0–1). */
  pose(lean, tilt, out) { this.lean = lean; this.tilt = tilt; this.out = out; }

  /** The way it lies after a while in an even air: how it is when nothing may move. */
  settle(ax = -0.8, ay = 0.04) { for (let i = 0; i < 360; i++) this.tick(STEP, ax, ay); this.lay(); return this; }

  tick(dt, ax, ay) {
    this.t += dt;
    const { t, k, lean } = this, gust = 1 + 0.12 * drift(t * 0.3, k + 3), x = ax * gust, y = ay + 0.05 * drift(t * 0.36, k + 9) * Math.hypot(ax, ay);
    for (const l of this.all) l.step(dt, t + k, x, y, l === this.front ? PI / 2 - 0.13 + lean : l === this.back ? PI / 2 + 0.3 + lean : l === this.sleeve ? PI - 0.62 + lean : l === this.cuff ? PI / 2 + 0.05 : l === this.hair[0] || l === this.hair[1] ? PI / 2 + 0.5 : null);
    const least = PI / 2 - 0.2 + lean, most = PI / 2 + 0.1 + lean, f = this.front.a; // there are legs under it
    for (let j = 0; j < f.length; j++) f[j] = Math.min(most, Math.max(least, f[j]));
    for (let j = 0; j < this.back.n; j++) this.back.a[j] = Math.min(PI / 2 + 0.42 + (0.62 * j) / this.back.n + lean, Math.max(PI / 2 + 0.1 + lean, this.back.a[j]));
  }

  /** On by `dt` seconds in an air that comes from (−ax, −ay), 1 being a good wind. */
  go(dt, ax, ay) { for (this.rest = Math.min(0.1, this.rest + dt); this.rest >= STEP; this.rest -= STEP) this.tick(STEP, ax, ay); this.lay(); }

  at(x, y) { const c = cos(this.lean), s = sin(this.lean); return [x * c - y * s, x * s + y * c]; }
  hand() { return this.at(9.6 + 0.8 * this.out, -28.4 - 1.6 * this.out); }

  lay() {
    const on = (l, x, y) => l.lay(...this.at(x, y));
    on(this.scarf[0], -1.6, -29.4); on(this.scarf[1], -1.9, -25.6); on(this.veil[0], -1.5, -26.4); on(this.veil[1], -1.7, -24.6); on(this.front, 2.5, -24.2); on(this.back, -1.9, -24.2);
    on(this.sleeve, -0.8, -30.2); this.cuff.lay(...this.hand()); on(this.hair[0], -0.9, -37.6); on(this.hair[1], -0.6, -36.6); on(this.hair[2], -1.4, -38.4); on(this.ribbon[0], -1.6, -40.8); on(this.ribbon[1], -1.4, -40.4); on(this.sash[0], -0.6, -23.8); on(this.sash[1], 0.6, -23.7);
  }

  /** @param {CanvasRenderingContext2D} c with the feet at (0, 0) @param {boolean} small only what can be seen when it is small */
  draw(c, small = false) {
    const { front, back } = this, was = c.globalAlpha, fill = (style, path, a = 1) => { c.globalAlpha = was * a; c.fillStyle = style; c.beginPath(); path(); c.closePath(); c.fill(); }, length = (l, style, wide, up = 0.5, a = 1, curl = 0, round = 0) => fill(style, () => { const [p, q] = sides(l, wide, up, curl, this.t), n = l.n, e = round / (l.long / n), dx = (l.x[n] - l.x[n - 1]) * e, dy = (l.y[n] - l.y[n - 1]) * e; through(c, p, true); if (round) c.bezierCurveTo(p.at(-2) + dx * 0.7, p.at(-1) + dy * 0.7, q[0] + dx * 1.6, q[1] + dy * 1.6, q[0], q[1]); through(c, q); }, a), body = (f) => { c.save(); c.rotate(this.lean); f(); c.restore(); };
    c.lineCap = c.lineJoin = 'round';
    // the scarf, far out behind
    this.scarf.forEach((l, i) => length(l, along(c, l, ['#f0826a', '#ffc79a', '#ffe3a600']), (s) => (small ? 2.4 : 1.8) * (0.55 + 0.6 * sin(PI * Math.min(1, s * 1.1)) + 0.16 * sin(s * 7 + this.t * 0.4 + i)), 0.5, 0.95));
    // the thin outer robe
    length(this.veil[0], along(c, this.veil[0], ['#8fe0cd', '#7f9fe6', '#b48fe650']), (s) => 5 + 13 * s * (1 - s ** 2.2) * 1.5 - 4.6 * s ** 4, 0.4, 0.8, 0.35);
    length(this.veil[1], along(c, this.veil[1], ['#a5ead8', '#86b4ea', '#9d8fe6a0']), (s) => 5.5 + 12 * s * (1 - s ** 2.4) * 1.5 - 5 * s ** 4, 0.45, 0.8, 0.35);
    // the robe: from the waist down between its front and its back; its hem hangs in folds
    const between = (f, s) => { const a = s * front.n, b = s * back.n, i = Math.min(front.n - 1, Math.floor(a)), j = Math.min(back.n - 1, Math.floor(b)), p = a - i, q = b - j, X = front.x[i] + (front.x[i + 1] - front.x[i]) * p, Y = front.y[i] + (front.y[i + 1] - front.y[i]) * p, U = back.x[j] + (back.x[j + 1] - back.x[j]) * q, V = back.y[j] + (back.y[j + 1] - back.y[j]) * q, fold = s * s * f * (1 - f) * 4; return [X + (U - X) * f + fold * 0.7 * sin(f * 9 + this.t * 0.4), Y + (V - Y) * f + fold * (1.7 + 0.6 * sin(f * 11 - this.t * 0.5))]; };
    const edge = (f) => { const out = []; for (let i = 0; i <= 8; i++) out.push(...between(f, i / 8)); return out; }, hem = []; for (let i = 0; i <= 10; i++) hem.push(...between(i / 10, 1));
    const up = edge(1), rev = []; for (let i = up.length - 2; i >= 0; i -= 2) rev.push(up[i], up[i + 1]);
    const [wx, wy] = this.at(0, -24), [fx, fy] = between(0.35, 1);
    fill(shade(c, wx, wy, fx, fy, ['#ffffff', '#dcf5ec', '#86c9d4']), () => { through(c, edge(0), true); through(c, hem); through(c, rev); });
    body(() => fill(shade(c, 0, -33, 0, -23.6, ['#ffffff', '#f4fff9']), () => { c.moveTo(1.9, -33); c.bezierCurveTo(3.6, -32, 3.9, -30, 3.5, -27.6); c.bezierCurveTo(3.2, -26, 2.5, -25, 2.6, -23.6); c.lineTo(-1.95, -23.6); c.bezierCurveTo(-2, -26, -2.6, -29, -2.2, -31.4); c.bezierCurveTo(-1.4, -32.4, -0.6, -33, 0.2, -33.2); }));
    if (!small) { c.globalAlpha = was * 0.42; c.strokeStyle = '#3f8f9f'; c.lineWidth = 0.42; c.setLineDash([1.7, 1.3]); for (const f of [0.22, 0.5, 0.78]) { c.beginPath(); through(c, edge(f).slice(2), true); c.stroke(); } c.setLineDash([]); }
    // the far sleeve, in the wind behind her
    { const l = this.sleeve, wide = (s) => 3 + 1.2 * s + 9.6 * s * s - 4.6 * s ** 5; length(l, along(c, l, ['#fbfffc', '#bfeee2', '#7fb0e8']), wide, 0.36, 0.97, 0.22, 3.6);
      if (!small) for (const [f, a, k] of [[0.94, 0.55, '#ffffff'], [0.45, 0.3, '#5a97c8'], [-0.25, 0.3, '#5a97c8']]) { c.globalAlpha = was * a; c.strokeStyle = k; c.lineWidth = f > 0.9 ? 0.6 : 0.4; const [p] = sides(l, (s) => wide(s) * f, 0.36, 0.22, this.t); c.beginPath(); through(c, f > 0.9 ? p : p.slice(6), true); c.stroke(); } }
    // the near arm, held before her, and what falls from it
    const [hx, hy] = this.hand(), [sx, sy] = this.at(1.6, -31.6), [ex, ey] = this.at(1.2, -27.4), l = this.cuff, [p, q] = sides(l, (s) => 2.6 + 6.4 * s - 3 * s ** 3, 0.16, 0.12, this.t), ux = (l.x[l.n] - l.x[l.n - 1]) * 0.8, uy = (l.y[l.n] - l.y[l.n - 1]) * 0.8;
    fill(shade(c, sx, sy, this.cuff.x[this.cuff.n], this.cuff.y[this.cuff.n], ['#ffffff', '#cdf2e7', '#84bfe0']), () => { c.moveTo(sx, sy); c.quadraticCurveTo((sx + hx) / 2 + 1, (sy + hy) / 2 - 1.2, hx + 0.6, hy - 0.8); through(c, p); c.bezierCurveTo(p.at(-2) + ux, p.at(-1) + uy, q[0] + ux, q[1] + uy, q[0], q[1]); through(c, q.slice(0, -6)); c.quadraticCurveTo((ex + hx) / 2 - 0.4, (ey + hy) / 2 + 4.4, ex, ey); });
    c.globalAlpha = was; c.fillStyle = SKIN; c.beginPath(); c.ellipse(hx + 1, hy - 0.5, 1.15, 0.7, -0.4, 0, TAU); c.fill();
    // the sash and its ends
    for (const l of this.sash) length(l, '#e2604a', (s) => (small ? 1.6 : 1.1) * (0.8 + 0.5 * s - 0.6 * s ** 5));
    body(() => {
      c.strokeStyle = '#d8503c'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(-1.9, -24.2); c.bezierCurveTo(-0.4, -23.5, 1, -23.4, 2.5, -24); c.stroke();
      c.fillStyle = HAIR; c.beginPath(); c.ellipse(-0.7, -36.4, 1.7, 2.8, 0.1, 0, TAU); c.fill(); c.fillStyle = SKIN; c.beginPath(); c.moveTo(-0.5, -32.6); c.lineTo(-0.2, -35.6); c.lineTo(1.5, -35.6); c.lineTo(1.5, -32.6); c.closePath(); c.fill(); c.beginPath(); c.ellipse(1.1, -37.3, 1.75, 2.35, 0.12, 0, TAU); c.fill();
    });
    // her hair: three lengths, one mass at the head
    length(this.hair[2], HAIR, (s) => 1.6 * (1 - s) + 0.2); length(this.hair[1], '#122744', (s) => 3 * (1 - s ** 1.6) + 0.25); length(this.hair[0], along(c, this.hair[0], [HAIR, '#15294a', '#24507c']), (s) => 3.3 + 1.6 * sin(PI * Math.min(1, s * 1.5)) * (1 - s) - 3.1 * s ** 1.7);
    if (!small) { c.globalAlpha = was * 0.35; c.strokeStyle = '#8fc6e6'; c.lineWidth = 0.4; const [g] = sides(this.hair[0], (s) => 1.7 * (1 - s)); c.beginPath(); through(c, g.slice(4, -4), true); c.stroke(); c.globalAlpha = was; }
    body(() => {
      c.fillStyle = HAIR; c.beginPath(); c.moveTo(2.5, -38.9); c.bezierCurveTo(1.7, -40.7, -1.7, -40.6, -2.1, -37.6); c.bezierCurveTo(-2.3, -36, -2.2, -34.4, -1.4, -33.2); c.bezierCurveTo(0.2, -33.9, 0.5, -36, 0.75, -37.4); c.bezierCurveTo(1.1, -38.4, 1.8, -38.6, 2.5, -38.9); c.closePath(); c.fill();
      c.beginPath(); c.ellipse(-0.4, -41.2, 1.5, 1.7, -0.3, 0, TAU); c.fill(); c.strokeStyle = '#ffd98a'; c.lineWidth = small ? 0.9 : 0.6; c.beginPath(); c.moveTo(-2.8, -41.4); c.lineTo(2.2, -40.8); c.stroke();
    });
    for (const l of this.ribbon) length(l, '#fff0d0', (s) => (small ? 1.2 : 0.85) * (1.05 - s ** 1.5), 0.5, 0.9);
    // the sword
    c.save(); c.rotate(this.tilt); c.globalAlpha = was;
    c.fillStyle = shade(c, -17, 0, 36, 0, ['#9fd8e6', '#ffffff', '#fff3c4']); c.beginPath(); c.moveTo(-17, -1.1); c.lineTo(27, -0.8); c.lineTo(36, 0.3); c.lineTo(27, 1.2); c.lineTo(-17, 1.2); c.closePath(); c.fill();
    if (!small) { c.strokeStyle = '#5a9db8'; c.lineWidth = 0.3; c.globalAlpha = was * 0.7; c.beginPath(); c.moveTo(-16, 0.1); c.lineTo(33, 0.3); c.stroke(); c.globalAlpha = was; }
    for (const [w, k, x0, y0, x1, y1] of [[1.9, '#ffd98a', -17, -2.6, -17, 2.8], [1.9, '#2f7f86', -18.6, 0, -24.6, 0.2]]) { c.strokeStyle = k; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
    c.restore(); c.globalAlpha = was;
  }
}

/** Somebody who walks and doesn't look up: a wide hat, and a cloak with the wind in its hem. The feet at (0, 0), 66 high to the knob of the hat. */
class Walker {
  constructor(k = 0) {
    this.k = k; this.t = 0; this.rest = 0; this.step = 0; this.go_ = 0;
    this.left = new Length({ long: 47, n: 9, heavy: 1.5, flutter: 0.26, waves: 1, quick: 0.75, firm: 18, k: 1.2 }); this.right = new Length({ long: 45, n: 8, heavy: 2.2, flutter: 0.16, waves: 0.8, quick: 0.8, firm: 20, k: 2.9 });
    this.ends = [new Length({ long: 19, n: 8, heavy: 0.4, flutter: 0.6, waves: 1.2, quick: 1.05, firm: 9, k: 4.1 }), new Length({ long: 15, n: 7, heavy: 0.45, flutter: 0.65, waves: 1.1, quick: 1.15, firm: 9, k: 5.6 })];
    for (let i = 0; i < 500; i++) this.tick(STEP, -0.42, 0, 0);
  }

  tick(dt, ax, ay, walks) {
    this.t += dt; this.go_ += (walks - this.go_) * dt * 1.5; this.step += dt * 2.4 * this.go_;
    const gust = 1 + 0.2 * drift(this.t * 0.28, this.k + 2);
    this.left.step(dt, this.t, ax * gust, ay, PI / 2 + 0.2); this.right.step(dt, this.t, ax * gust, ay, PI / 2 - 0.22); for (const l of this.ends) l.step(dt, this.t, ax * gust * 1.15, ay, null);
    for (let j = 0; j < this.right.n; j++) this.right.a[j] = Math.min(PI / 2 + 0.12, this.right.a[j]);
  }

  go(dt, ax, walks) { for (this.rest = Math.min(0.1, this.rest + dt); this.rest >= STEP; this.rest -= STEP) this.tick(STEP, ax, 0, walks); }

  /** @param {CanvasRenderingContext2D} c with the feet at (0, 0) */
  draw(c) {
    const bob = -0.3 * (0.5 + 0.5 * sin(this.step)) * this.go_, sway = 0.004 * drift(this.t * 0.2, 3), { left, right } = this;
    c.lineCap = c.lineJoin = 'round'; c.save(); c.translate(0, bob); c.rotate(sway);
    left.lay(-10.5, -45); right.lay(10.5, -45);
    const side = (l) => { const o = []; for (let j = 0; j <= l.n; j++) o.push(l.x[j], l.y[j]); return o; }, L = side(left), Q = side(right), back = []; for (let j = Q.length - 2; j >= 0; j -= 2) back.push(Q[j], Q[j + 1]);
    const [lx, ly, rx, ry] = [L.at(-2), L.at(-1), Q.at(-2), Q.at(-1)], hem = []; for (let i = 0; i <= 12; i++) { const f = i / 12; hem.push(lx + (rx - lx) * f, ly + (ry - ly) * f + 4 * f * (1 - f) * (2.2 + 0.8 * sin(f * 11 - this.t * 0.5))); }
    c.fillStyle = shade(c, 6, -46, -8, 0, ['#163257', '#24687e', '#6fa9a4']); c.beginPath(); through(c, L, true); through(c, hem); through(c, back); c.closePath(); c.fill();
    c.strokeStyle = '#0a1030'; c.globalAlpha *= 0.3; c.lineWidth = 0.55; for (const f of [0.18, 0.36, 0.54, 0.72, 0.88]) { c.beginPath(); const o = []; for (let i = 0; i <= 8; i++) { const a = Math.min(left.n - 1, Math.floor((i / 8) * left.n)), b = Math.min(right.n - 1, Math.floor((i / 8) * right.n)); o.push(left.x[a] + (right.x[b] - left.x[a]) * f + 0.8 * (i / 8) * sin(f * 9 + this.t * 0.4), left.y[a] + (right.y[b] - left.y[a]) * f + (i / 8) * 3 * f * (1 - f)); } through(c, o, true); c.stroke(); }
    c.globalAlpha /= 0.3; c.strokeStyle = '#ffe9c0'; c.globalAlpha *= 0.55; c.lineWidth = 0.9; c.beginPath(); through(c, L.slice(2), true); c.stroke(); c.globalAlpha /= 0.55;
    // the ends of the band that holds the hat
    this.ends.forEach((l, i) => { l.lay(-3 + i * 1.6, -44); const [a, b] = sides(l, (s) => 1.5 - 0.5 * s); c.fillStyle = '#c8412c'; c.beginPath(); through(c, a, true); through(c, b); c.closePath(); c.fill(); });
    c.save(); c.translate(0, -46.5); c.rotate(-0.07 + 0.004 * drift(this.t * 0.2, 9));
    const hat = () => { c.beginPath(); c.moveTo(-26, 5); c.quadraticCurveTo(-9, -6, 0, -19); c.quadraticCurveTo(9, -6, 26, 5); c.quadraticCurveTo(0, 14, -26, 5); c.closePath(); };
    c.fillStyle = shade(c, -20, -10, 16, 8, ['#fff0b0', '#e8a04a', '#8a4a4a']); hat(); c.fill(); c.save(); c.clip(); c.strokeStyle = '#5a2a2a'; c.globalAlpha *= 0.32; c.lineWidth = 0.6; c.beginPath(); for (let y = -18; y < 14; y += 3.2) { c.moveTo(-28, y); c.lineTo(28, y + 1); } c.stroke(); c.globalAlpha /= 0.32; c.strokeStyle = '#fffbe0'; c.globalAlpha *= 0.6; c.lineWidth = 1.4; c.translate(0.6, 1); hat(); c.stroke(); c.globalAlpha /= 0.6; c.restore();
    c.fillStyle = '#d5342f'; c.beginPath(); c.arc(0, -19.4, 2.2, 0, TAU); c.fill(); c.restore(); c.restore();
  }
}

return { drift, Length, Figure, Walker };
})();

// ──────────── window/js/ship.js ────────────
AmbientLib['ship'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The heavy craft of the dock (scenery.js, pictures.js): a body with plates, an engine on either side of it, wings that
// drop, four legs. It is built of points in space and seen from behind, from its left side and a little from above; so
// near and far agree wherever something is fixed to it. x to its right, y up, z ahead.

const { sin, cos } = Math, TURN = 0.5, DOWN = 0.17;
const see = ([x, y, z]) => { const X = x * cos(TURN) - z * sin(TURN), d = x * sin(TURN) + z * cos(TURN), k = 1 / (1 + (d * cos(DOWN) - y * sin(DOWN)) / 1100); return [X * k, -(y * cos(DOWN) + d * sin(DOWN)) * k, d]; };
const both = (q) => [q, q.map(([x, y, z]) => [-x, y, z]).reverse()];

/** Sides of a body whose cut is `rows[i]`, one behind the other from the back forward; `ends`: closed behind and ahead. */
const hull = (rows) => [rows[0], [...rows.at(-1)].reverse(), ...rows.slice(1).flatMap((next, i) => next.map((_, n) => { const m = (n + 1) % next.length, a = rows[i]; return [a[m], a[n], next[n], next[m]]; }))];
const cut = (z, wt, wm, wb, yt, ym, yb) => [[-wt, yt, z], [wt, yt, z], [wm, ym, z], [wb, yb, z], [-wb, yb, z], [-wm, ym, z]];
const tube = (x, y, z, r, n = 14) => Array.from({ length: n }, (_, i) => { const a = -(i / n) * 2 * Math.PI; return [x + r * sin(a) * -1, y + r * cos(a), z]; });
const slab = (a, b) => hull([a, b]); // two cuts across
const block = (x0, x1, y0, y1, z0, z1) => slab([[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]], [[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]]);
const flip = (faces) => faces.map((f) => f.map(([x, y, z]) => [-x, y, z]).reverse());

const FLOOR = -38, leg = (x, z) => [slab([[x - 8, -4, z - 7], [x + 8, -4, z - 7], [x + 12, FLOOR + 6, z - 6], [x + 2, FLOOR + 6, z - 6]], [[x - 8, -4, z + 7], [x + 8, -4, z + 7], [x + 12, FLOOR + 6, z + 6], [x + 2, FLOOR + 6, z + 6]]), block(x - 7, x + 21, FLOOR, FLOOR + 6, z - 15, z + 15)];
const wing = slab([[74, 21, -48], [130, 4, -64], [130, 0, -64], [74, 13, -48]], [[74, 21, 26], [130, 4, -20], [130, 0, -20], [74, 13, 26]]), pod = hull([cut(-74, 2.5, 4, 2.5, 9, 0, -15), cut(-62, 3, 5, 3, 11, 0, -19), cut(-12, 3, 5, 3, 9, 0, -14), cut(8, 1, 1.5, 1, 2, -1, -4)].map((c) => c.map(([x, y, z]) => [x + 133, y, z])));
const fin = slab([[70, 66, -78], [73, 66, -78], [62, 28, -62], [57, 28, -62]], [[70, 66, -46], [73, 66, -46], [62, 28, -4], [57, 28, -4]]);
const engine = hull([tube(58, 12, -80, 21), tube(58, 12, -64, 25), tube(58, 12, 14, 24), tube(58, 11, 48, 13)]);
/** Its parts, those farther away first. */
const PARTS = [...leg(26, 74), ...leg(26, 74).map(flip), wing, pod, fin, engine, ...leg(40, -30), hull([cut(-60, 24, 36, 27, 32, 13, -9), cut(-42, 28, 42, 31, 38, 14, -13), cut(40, 26, 40, 29, 36, 13, -13), cut(96, 15, 27, 19, 24, 9, -7), cut(132, 5, 12, 8, 11, 4, -2)]), hull([cut(8, 13, 18, 20, 53, 44, 34), cut(18, 14, 19, 21, 56, 45, 34), cut(56, 12, 17, 19, 52, 43, 32), cut(82, 5, 10, 13, 37, 33, 24)]), ...leg(40, -30).map(flip), flip(engine), flip(fin), flip(wing), flip(pod)];

const drawn = PARTS.map((faces) => faces.map((f) => { const p = f.map(see), area = p.reduce((s, [x, y], i) => { const [X, Y] = p[(i + 1) % p.length]; return s + x * Y - X * y; }, 0); const [a, b, c] = [f[0], f[1], f[2]], u = b.map((v, i) => v - a[i]), v = c.map((q, i) => q - a[i]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return { p, n: n.map((q) => q / l), area, d: p.reduce((s, q) => s + q[2], 0) / p.length }; }).filter((f) => f.area > 0).sort((a, b) => b.d - a.d));

const spot = (p) => { const [x, y] = see(p); return [x, y]; };
/** Where on the picture things are: the engines [x, y, half width, half height], the lamps at the wing tips (left, right), the bridge's windows, the lamp over the ramp, the ground under it. */
const SHIP = Object.freeze({ box: [-184, -84, 164, 58], engines: [58, -58].map((x) => [...spot([x, 12, -80]), 17 * cos(TURN), 17]), tips: [spot([-134, 11, -66]), spot([134, 11, -66])], bridge: spot([0, 49.2, 7.5]), hatch: spot([0, 26, -61]), ground: spot([-20, FLOOR, 0])[1], mid: 0 });

const path = (c, p) => { c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
/** All of it; `colour(light)` gives a side its colour, by how much light it gets (0…1). */
function drawShip(c, colour, small = false) {
  c.lineJoin = 'round';
  for (const part of drawn) for (const { p, n } of part) { const q = colour(Math.min(1, Math.max(0, 0.27 + 0.4 * Math.max(-0.5, n[1]) - 0.16 * n[0]))); c.fillStyle = q; c.strokeStyle = q; c.lineWidth = 0.5; path(c, p); c.fill(); c.stroke(); }
  if (small) return;
  const quad = (q, s) => { c.fillStyle = s; path(c, q.map(see)); c.fill(); };
  quad([[-17, 24, -60.5], [17, 24, -60.5], [21, -8, -60.5], [-21, -8, -60.5]], colour(0.1)); for (let y = 19; y > -8; y -= 5) quad([[-17.6 - (19 - y) * 0.11, y, -60.6], [17.6 + (19 - y) * 0.11, y, -60.6], [17.7 + (19 - y) * 0.11, y - 1, -60.6], [-17.7 - (19 - y) * 0.11, y - 1, -60.6]], colour(0.3));
  quad([[-12, 51.5, 7.5], [12, 51.5, 7.5], [15.5, 47, 7.5], [-15.5, 47, 7.5]], colour(0));
  for (const [x, y, rx, ry] of SHIP.engines) for (const [k, l] of [[1.2, 0.5], [1.06, 0.02], [0.72, 0.16], [0.6, 0]]) { c.fillStyle = colour(l); c.beginPath(); c.ellipse(x, y, rx * k, ry * k, 0, 0, 2 * Math.PI); c.fill(); }
}
/** Only its outline, on the sides from which light comes: [colour, from the left (-1) or the right (1)]. */
function drawRim(c, lights, wide = 1.5) {
  const m = c.getTransform(), k = Math.hypot(m.a, m.b), [l, u, r, d] = SHIP.box, W = Math.ceil((r - l) * k), H = Math.ceil((d - u) * k), make = () => { const s = Object.assign(document.createElement('canvas'), { width: W, height: H }); return [s, s.getContext('2d')]; }, [body, b] = make();
  b.scale(k, k); b.translate(-l, -u); drawShip(b, () => '#000', true);
  for (const [colour, side] of lights) { const [s, q] = make(); q.drawImage(body, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = colour; q.fillRect(0, 0, W, H); q.globalCompositeOperation = 'destination-out'; q.drawImage(body, -side * wide * k, wide * 0.8 * k); c.drawImage(s, l, u, W / k, H / k); }
}

return { SHIP, drawShip, drawRim };
})();

// ──────────── window/js/pictures.js ────────────
AmbientLib['pictures'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// A small picture for each mood, made of what the window is made of: two-ply cord, wound knots and stitched cloth in the
// four plant dyes, lit from the upper left. Every picture sits on the same 100 × 60 board, its subject inside the middle
// 60 × 60, so the small version is that square. A picture is a drawing of (t, live): live 0 is its rest, 1 is moving.
// A mood that isn't known here (one's own) gets three cords of its own strand.

const { Figure, drift } = AmbientLib['cloth'];
const { SHIP, drawRim, drawShip } = AmbientLib['ship'];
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
  reentry: 'Fire, silence, then the blue',
  aurora: 'Light that crosses a winter sky',
  sea: 'Light far above, something vast below',
  xianxia: 'A spear and its red horsehair, in the wind',
  immortals: 'Standing on a sword, before the moon',
  yunhai: 'One peak above a sea of clouds, by moonlight',
  zhulin: 'Light between bamboo stems',
  qianshi: 'An umbrella left in the rain',
  zongmen: 'Many steps, and a gate with light in it',
  dujie: 'Lightning, and the sky behind it',
  mijing: 'A round door in still water, with another sky in it',
  dock: 'A heavy craft between stacks of containers at night, seen from behind',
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

  /** Cloth that was dipped twice: from one hue to another, along (x0, y0)–(x1, y1); its thread is the night's, and its edge takes the light from (dx, dy). */
  silk(path, colours, [x0, y0, x1, y1], { gap = 2.7, angle = 0, alpha = 1, rim = '#ffffff', rimmed = 0.45, dx = 0.7, dy = 0.8, weave = 0.3 } = {}) {
    const { ctx, small } = this, was = ctx.globalAlpha, g = ctx.createLinearGradient(x0, y0, x1, y1);
    colours.forEach((c, i) => g.addColorStop(i / (colours.length - 1), c));
    ctx.save(); ctx.globalAlpha = was * alpha; ctx.fillStyle = g; ctx.beginPath(); path(ctx); ctx.fill();
    if (rimmed || (gap < 50 && !small)) ctx.clip();
    if (gap < 50 && !small) { ctx.save(); ctx.strokeStyle = '#0a1030'; ctx.globalAlpha = was * alpha * weave; ctx.lineWidth = 0.6; ctx.translate(50, 30); ctx.rotate(angle); ctx.beginPath(); for (let y = -70; y <= 70; y += gap) { ctx.moveTo(-80, y); ctx.lineTo(80, y); } ctx.stroke(); ctx.restore(); }
    if (rimmed) { ctx.globalAlpha = was * alpha * rimmed; ctx.strokeStyle = rim; ctx.lineWidth = small ? 1.6 : 1.2; ctx.translate(dx, dy); ctx.beginPath(); path(ctx); ctx.stroke(); }
    ctx.restore();
  }

  /** The air of a picture, all of it: the look's `sky`, from above to below, also under the name. */
  sky(y0 = 0, y1 = 80) { const { ctx, look } = this, g = ctx.createLinearGradient(0, y0, 0, y1); for (const [o, c] of look.sky) g.addColorStop(o, c); ctx.fillStyle = g; ctx.fillRect(-90, -30, 280, 160); }

  /** Light, or mist with light in it: soft, `rx` by `ry`. */
  air(x, y, rx, ry, c, a) {
    const { ctx } = this, was = ctx.globalAlpha, g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [o, k] of [[0, 'ff'], [0.25, 'b8'], [0.5, '5c'], [0.75, '1c'], [1, '00']]) g.addColorStop(o, c + k);
    ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry); ctx.globalAlpha = was * a; ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
  }

  /** A few grains of light that drift. */
  motes(list, c, t, live) { const { ctx } = this; if (this.small) return; list.forEach(([x, y, r], i) => { const X = x + live * 2.4 * sin(t * 0.7 + i * 2.1), Y = y + live * 1.8 * sin(t * 0.9 + i * 1.3), a = 0.8 + 0.2 * sin(i * 2.4 + live * t * 1.7); this.air(X, Y, r * 4.4, r * 4.4, c, 0.75 * a); ctx.fillStyle = '#fffdf2'; ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(X, Y, r * 0.62, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }); }

  /** What runs on past the board ends softly there. */
  ends(wide = 12) {
    const { ctx, small } = this, g = ctx.createLinearGradient(0, 0, 100, 0);
    if (small || this.look.whole) return;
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
/** A bank of cloud with the light behind it: bright along its top, gone below; a few stitches follow its folds. */
const bank = (b, live, t, k, x0, x1, y, [hi, mid], a = 1) => {
  const { ctx, small } = b, s = live * 2.6 * sin(t * 0.32 + k * 1.7), n = Math.round((x1 - x0) / 17), w = (x1 - x0) / n, X = (i) => x0 + s + i * w, Y = (i) => y + 2.6 * sin(i * 1.7 + k * 2.6);
  const lobe = (i) => { const h = 5 + 5 * Math.abs(sin(i * 2.3 + k * 1.9)); return [X(i), Y(i), X(i) - w * 0.02, Y(i) - h * 1.3, X(i + 1) - w * 0.1, Y(i + 1) - h * 1.35, X(i + 1), Y(i + 1)]; };
  const g = ctx.createLinearGradient(0, y - 8, 0, y + 16), was = ctx.globalAlpha;
  g.addColorStop(0, hi); g.addColorStop(0.45, mid); g.addColorStop(1, `${mid}00`);
  ctx.globalAlpha = was * a; ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(X(0), y + 16);
  for (let i = 0; i < n; i++) { const q = lobe(i); ctx.lineTo(q[0], q[1]); ctx.bezierCurveTo(...q.slice(2)); }
  ctx.lineTo(X(n), y + 16); ctx.closePath(); ctx.fill();
  if (!small && !b.dim) { // the stitches keep away from where two folds meet
    ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = was * a * 0.55; ctx.lineWidth = 0.65; ctx.lineCap = 'round'; ctx.setLineDash([1.7, 1.9]); ctx.beginPath();
    for (let i = 0; i < n; i++) { const q = lobe(i), at = (u, o) => (1 - u) ** 3 * q[o] + 3 * u * (1 - u) ** 2 * q[2 + o] + 3 * u * u * (1 - u) * q[4 + o] + u ** 3 * q[6 + o]; for (let j = 0; j <= 7; j++) { const u = 0.2 + j * 0.085; if (j) ctx.lineTo(at(u, 0), at(u, 1) + 2); else ctx.moveTo(at(u, 0), at(u, 1) + 2); } }
    ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.globalAlpha = was;
};
/** Hills far off: `p` their tops [x, y, …]; their foot is in the mist. */
const hills = (b, p, foot, c, a = 1, thread = true, low = `${c}00`) => b.silk((q) => { q.moveTo(-20, foot); q.lineTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) { const d = (p[i] - p[i - 2]) * 0.46; q.bezierCurveTo(p[i - 2] + d, p[i - 1], p[i] - d, p[i + 1], p[i], p[i + 1]); } q.lineTo(120, foot); q.closePath(); }, [c, low], [0, Math.min(...p.filter((_, i) => i % 2)) + 2, 0, foot], { gap: thread ? 3 : 60, angle: 0.06, rimmed: 0, weave: 0.14, alpha: a });
/** A moon in its own light. */
const moon = (b, x, y, r, [c0, c1], halo, a = 1) => { b.air(x, y, r * 3.6, r * 3.6, halo, 0.55 * a); b.air(x, y, r * 1.9, r * 1.9, halo, 0.55 * a); b.silk(ellipse(x, y, r, r), [c0, c1], [x - r * 0.4, y - r, x + r * 0.4, y + r], { gap: 3.2, weave: 0.1, rimmed: 0.6 }); };
const line = (...p) => (c) => { c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); };
/** A spear: its foot at (0, 0), upright, 86 long, its blade five times as long as it is wide; `w`: how the horsehair under it moves, `hang`: which way is down for that. */
const spear = (b, w, hair = true, hang = 0) => {
  const { ctx } = b, half = (s) => (c) => { c.moveTo(0, -86); c.lineTo(s * 1.75, -72.4); c.quadraticCurveTo(s * 1.7, -69.4, s * 0.75, -67.6); c.lineTo(0, -67.6); c.closePath(); };
  b.silk((c) => c.rect(-0.75, -63, 1.5, 63), ['#2a1222', '#a85a3e', '#3a1826'], [-0.8, 0, 0.8, 0], { gap: 60, rimmed: 0 });
  if (!b.small) for (const y of [-56, -34, -31.6, -9]) b.cord(line(-0.95, y, 0.95, y), 0.7, '#ffcf7a');
  // the socket the blade grows out of
  b.silk((c) => { c.moveTo(-1.2, -62); c.lineTo(-0.7, -68); c.lineTo(0.7, -68); c.lineTo(1.2, -62); c.closePath(); }, ['#5d4a3a', '#ffe9ae', '#8a5a34'], [-1.2, 0, 1.2, 0], { gap: 60, rimmed: 0 });
  // two faces, the ridge between them, and one edge that has the light
  b.silk(half(-1), ['#ffffff', '#c6d6f4'], [0, -86, 0, -68], { gap: 60, rimmed: 0 }); b.silk(half(1), ['#8fa2d2', '#33406f'], [0, -86, 0, -68], { gap: 60, rimmed: 0 });
  ctx.lineCap = 'butt'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.32; ctx.beginPath(); ctx.moveTo(0, -85); ctx.lineTo(0, -68); ctx.stroke();
  if (hair) { ctx.save(); ctx.translate(0, -62.4); ctx.rotate(hang); mane(b, w); ctx.restore(); }
  b.cord(line(-1.5, -62.4, 1.5, -62.4), 1.1, '#ffcf7a');
};
/** Its horsehair, tied at (0, 0): single strands, no two as long, that hang and stir. */
const mane = (b, w) => {
  const { ctx, small } = b, n = small ? 7 : 19;
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const f = (i / (n - 1)) * 2 - 1, long = 8.2 + 3 * sin(i * 2.7 + 1), x = f * 3.1 - 1.3 + 0.7 * sin(i * 4.1), k = w((i % 5) * 0.35);
    ctx.strokeStyle = ['#c4232d', '#f0503a', '#8f1434', '#e23a30'][i % 4]; ctx.lineWidth = small ? 1.3 : 0.62;
    ctx.beginPath(); ctx.moveTo(f * 1.1, 0); ctx.bezierCurveTo(f * 2.7, 1.6, x + 0.7 + k * 0.2, long * 0.55, x + k * 0.55 - 0.5 * sin(i * 1.9), long); ctx.stroke();
  }
};

// ── the places of the immortals: pieces that the cards and the window (scenery.js) share, on the same board ──
const leaf = (b, x, y, a, l, c) => { b.ctx.save(); b.ctx.translate(x, y); b.ctx.rotate(a); b.silk((q) => { q.moveTo(0, 0); q.quadraticCurveTo(l * 0.4, -2.9, l, 0); q.quadraticCurveTo(l * 0.4, 2.5, 0, 0); }, c, [0, 0, l, 0], { gap: 60 }); b.ctx.restore(); };
/** Bamboo in a cool light: from its dark side to the lit one. */
const STEM = ['#0f4a44', '#2fa07a', '#a8f0c0'], LEAF = ['#1f7a62', '#9cf0b4'];
/** The old pine, from where it holds on to the rock. */
const pine = (b) => {
  b.cord((c) => { c.moveTo(2, 2); c.bezierCurveTo(-3, -3, -7, -1, -13, -4); c.moveTo(-6, -1.6); c.quadraticCurveTo(-9, 0.4, -15, 0.4); }, 1.7, '#2a2348');
  for (const [x, y, r, q] of [[-18, 0.8, 6.4, 3.4], [-14.5, -4, 9, 4.6], [-5.5, -2.8, 6.8, 3.8]]) b.silk((c) => { c.moveTo(x - r, y); for (let i = 0; i < 4; i++) { const u0 = -1 + i / 2, u1 = u0 + 0.5, top = (u) => y - q * (1 - (0.94 * u) ** 2) ** 0.75, m = (u0 + u1) / 2; c.quadraticCurveTo(x + r * (m - 0.12), top(m) - q * 0.42, x + r * u1, i === 3 ? y : top(u1)); } c.quadraticCurveTo(x, y + q * 0.24, x - r, y); }, ['#6cc0ac', '#2f7f86', '#1d4668'], [x, y - q, x, y + 0.6], { gap: 1.15, angle: 1.2, weave: 0.2, rim: '#d8fff0', rimmed: 0.35 });
};
const STONE = [[29, 66], [32, 52], [33.5, 42], [36, 33], [37, 24], [39.5, 15], [44, 11], [49, 11.6], [53.5, 9.6], [57, 14], [58, 21], [61, 27], [61, 35], [64, 43], [66, 53], [69, 66]];
const crag = (b, lean = 0, bare = 0) => {
  const { ctx } = b;
  b.silk((c) => { STONE.forEach(([x, y], i) => { const [X, Y] = STONE[i + 1] || [x, y]; if (!i) c.moveTo(x, y); else c.quadraticCurveTo(x, y, (x + X) / 2, (y + Y) / 2); }); c.closePath(); }, ['#8b9fe2', '#5568b4', '#38439a'], [56, 8, 40, 52], { gap: 60, rim: '#f2f0ff', rimmed: 0.5, dx: 0.6, dy: 0.7 });
  if (!b.small) { for (const [x0, y0, x1, y1, x2, y2, x3, y3] of [[50, 13, 47, 24, 47, 34, 42, 52], [54.5, 15, 53, 27, 55, 38, 53, 56], [43, 15, 41, 25, 41, 32, 37, 44], [58, 29, 57, 36, 60, 44, 60, 55]]) { ctx.globalAlpha *= 0.4; b.silk((c) => { c.moveTo(x0, y0); c.bezierCurveTo(x1, y1, x2, y2, x3, y3); c.bezierCurveTo(x2 + 2.4, y2, x1 + 3, y1, x0, y0); }, ['#2a3480', '#2a3480'], [0, 0, 0, 60], { gap: 60, rimmed: 0 }); ctx.globalAlpha /= 0.4; } }
  if (bare) { const f = ctx.createLinearGradient(0, 31, 0, 48); f.addColorStop(0, '#000'); f.addColorStop(1, '#0000'); ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = f; ctx.fillRect(20, 0, 60, 70); ctx.globalCompositeOperation = 'source-over'; return; }
  ctx.save(); ctx.translate(41, 13); ctx.rotate(lean); pine(b); ctx.restore();
};
/** A paper umbrella, its middle at (0, 0), upright, with a lamp's light in its paper. */
const umbrella = (b) => {
  const dark = '#7a1f3c', edge = (k) => (c) => { c.moveTo(0, -17); c.quadraticCurveTo(-22 * k, -11 - (1 - k) * 4, -37 * k, 5 - (1 - k) * 21); c.quadraticCurveTo(0, 13 - (1 - k) * 27, 37 * k, 5 - (1 - k) * 21); c.quadraticCurveTo(22 * k, -11 - (1 - k) * 4, 0, -17); c.closePath(); }, lit = [0, -18, 0, 9];
  b.cord(line(0, -10, 0, 30), 2.2, '#c98a4a');
  b.silk(edge(1), ['#b02a48', '#ea5a48', '#ffb06a'], lit, { gap: 60, rim: '#ffd9c0' }); b.silk(edge(0.72), ['#ffb98a', '#fff0c8'], lit, { gap: 60, rimmed: 0 }); b.silk(edge(0.6), ['#b02a48', '#f0674a'], [0, -18, 0, 2], { gap: 60, rimmed: 0 });
  for (let i = -4; i <= 4; i++) { const x = i * 8.4, y = 5 + 4 * (1 - (i / 4.4) ** 2); b.cord((c) => { c.moveTo(0, -17); c.quadraticCurveTo(x * 0.6, -9, x, y); }, 0.8, dark); }
  b.cord(line(0, -17, 0, -21.5), 2.8, dark);
};
/** The steps before the gate: [y, half their width]. */
const STEPS = Object.freeze([[40, 27], [45.6, 34], [51.2, 41], [56.8, 48]]);
const gate = (b) => {
  const roof = (x, y, w, h) => (c) => { c.moveTo(x - w, y); c.quadraticCurveTo(x - w * 0.72, y - h * 0.1, x - w * 0.6, y - h); c.lineTo(x + w * 0.6, y - h); c.quadraticCurveTo(x + w * 0.72, y - h * 0.1, x + w, y); c.quadraticCurveTo(x + w * 0.8, y + h * 0.36, x + w * 0.7, y + h * 0.3); c.lineTo(x - w * 0.7, y + h * 0.3); c.quadraticCurveTo(x - w * 0.8, y + h * 0.36, x - w, y); }, tile = (y, h) => [['#7f8fdc', '#3a3f8a', '#231f52'], [50, y - h, 50, y + h * 0.4], { gap: 2.2, rim: '#cfe0ff', rimmed: 0.6 }];
  // what shines through it lies on the steps
  STEPS.forEach(([y, w], i) => b.silk((c) => c.rect(50 - w, y, w * 2, 4.6), ['#3b3f86', '#8f6aa0', '#ffd596', '#fff0c4', '#ffd596', '#8f6aa0', '#3b3f86'], [50 - w, 0, 50 + w, 0], { gap: 60, alpha: 1 - i * 0.05, rimmed: 0.35 }));
  for (const [x, w, y] of [[25, 3.8, 21], [39, 4.6, 12], [61, 4.6, 12], [75, 3.8, 21]]) { const near = x < 50 ? 1 : -1; b.silk((c) => c.rect(x - w / 2, y, w, 40 - y), ['#54173f', '#b5304a', '#ff8a5a'], [x - (near * w) / 2, 0, x + (near * w) / 2, 0], { gap: 60, rimmed: 0 }); }
  b.silk((c) => c.rect(22, 23, 56, 3.6), ['#4a4f9e', '#2a2560'], [0, 23, 0, 27], { gap: 60, rim: '#cfe0ff' });
  for (const x of [28.5, 71.5]) b.silk(roof(x, 19.6, 14, 5), ...tile(19.6, 5)); b.silk(roof(50, 9.8, 22, 6.8), ...tile(9.8, 6.8));
};
const broom = (b) => { b.cord(line(0, -9, 0, -31), 1.5, '#5a3550'); b.silk((c) => { c.moveTo(-1.6, -11); c.lineTo(1.6, -11); c.quadraticCurveTo(3, -5, 5.5, 1.5); c.lineTo(-5.5, 1.5); c.quadraticCurveTo(-3, -5, -1.6, -11); }, ['#8a5a4a', '#ffca80'], [0, -11, 0, 2], { gap: 1.9, angle: 1.5 }); b.cord(line(-2, -8.6, 2, -8.6), 1.2, '#d8503c'); };
/** A round door, its middle at (0, 0), 24 to its outer edge, with a sky in it: this one, or the other. */
const door = (b, other) => {
  const { ctx } = b;
  b.silk(ellipse(0, 0, 19.5, 19.5), other ? ['#ffc9a0', '#ee6f9c', '#7a2f86'] : ['#1f7f9a', '#6fd8b8', '#fff2b8'], [0, -19.5, 0, 19.5], { gap: 3.4, angle: other ? 0.5 : 0, weave: 0.16, rimmed: 0 });
  if (other) { b.air(-5, 5, 12, 12, '#fff0c0', 0.8); b.crescent(-5, 5, 4.6, '#fff3c9', 0.6); } else { b.air(5, -5, 13, 13, '#ffffff', 0.6); b.crescent(5, -5.4, 7.2, '#ffffff', 2.6); }
  if (!b.small) { ctx.globalAlpha *= 0.7; for (const [x, y, r] of [[-11, -9, 0.6], [-8, 9, 0.5], [11, 8, 0.6], [-13, 1, 0.45], [2, 12, 0.5]]) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); } ctx.globalAlpha /= 0.7; }
  b.cord((c) => c.arc(0, 0, 21.4, 0, TAU), 4.4, '#2f9c98'); ctx.strokeStyle = '#c9fff0'; ctx.globalAlpha *= 0.75; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.arc(0, 0, 19.4, 0, TAU); ctx.stroke(); ctx.globalAlpha /= 0.75;
};
/** A heap of cloud for the window, 150 wide, 60 high: lit along its top, soft inside, gone below. Three of them; the sea of clouds is laid of these (scenery.js). */
const HEAPS = [[[14, 45, 9], [27, 38, 12], [44, 30, 15], [63, 22, 17], [84, 27, 16], [102, 34, 14], [119, 40, 11], [134, 46, 8], [73, 40, 24]], [[16, 46, 8], [30, 41, 11], [48, 37, 13], [66, 32, 14], [86, 22, 18], [106, 27, 15], [122, 37, 12], [136, 45, 8], [84, 42, 24]], [[13, 46, 8], [26, 36, 13], [45, 24, 17], [65, 29, 14], [82, 36, 12], [99, 31, 14], [117, 36, 13], [134, 45, 9], [66, 42, 24]]];
const heap = (b, v, [hi, mid, low]) => {
  const { ctx } = b, lobes = HEAPS[v], g = ctx.createLinearGradient(0, 4, 0, 58); g.addColorStop(0, hi); g.addColorStop(0.3, mid); g.addColorStop(0.85, low);
  ctx.fillStyle = g; ctx.beginPath(); for (const [x, y, r] of lobes) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); } ctx.rect(12, 44, 126, 16); ctx.fill();
  ctx.globalCompositeOperation = 'source-atop'; // the light falls into it from above, softly: no fold has an edge below
  for (const [x, y, r] of lobes) { const q = ctx.createRadialGradient(x + r * 0.25, y - r * 0.95, 0, x + r * 0.25, y - r * 0.95, r * 1.5); q.addColorStop(0, `${hi}e0`); q.addColorStop(0.45, `${hi}50`); q.addColorStop(1, `${hi}00`); ctx.fillStyle = q; ctx.beginPath(); ctx.arc(x, y, r, Math.PI, TAU); ctx.arc(x, y + r * 0.2, r, 0, Math.PI); ctx.fill(); }
  ctx.strokeStyle = '#ffffff'; ctx.lineCap = 'round'; ctx.lineWidth = 0.6; ctx.globalAlpha = 0.4; ctx.setLineDash([1.9, 2.2]); for (const [x, y, r] of [lobes[2], lobes[3], lobes[5]]) { ctx.beginPath(); ctx.arc(x, y, r - 2.4, Math.PI * 1.22, Math.PI * 1.72); ctx.stroke(); } ctx.setLineDash([]); ctx.globalAlpha = 1;
  const f = ctx.createLinearGradient(0, 24, 0, 59); f.addColorStop(0, '#000'); f.addColorStop(1, '#0000'); ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = f; ctx.fillRect(0, 0, 150, 60); ctx.globalCompositeOperation = 'source-over';
};
const heaps = (colours, k = 3.1) => [0, 1, 2].map((v) => [`heap${v}`, [0, 0, 150, 60], k, (b) => heap(b, v, colours), 0.48]);
/** A mountain that stands in the clouds, 50 wide, 66 high, no foot to be seen. */
const PEAKS = [[0, 66, 9, 52, 8, 27, 15, 13, 18, 5, 23, 3, 26, 9, 30, 19, 28, 25, 34, 34, 41, 45, 39, 54, 48, 66], [2, 66, 6, 50, 13, 40, 13, 27, 14, 14, 20, 12, 22, 17, 25, 22, 26, 8, 32, 5, 38, 3, 40, 16, 40, 27, 41, 42, 47, 52, 49, 66], [0, 66, 8, 58, 9, 44, 17, 36, 22, 30, 21, 18, 27, 15, 33, 13, 34, 24, 36, 33, 41, 43, 43, 54, 50, 66]];
const peak = (b, v, colours, rim) => b.silk((c) => { const q = PEAKS[v]; c.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 6) c.bezierCurveTo(...q.slice(i, i + 6)); c.closePath(); }, colours, [26, 4, 22, 62], { gap: 3.2, angle: 1.42, weave: 0.2, rim, rimmed: 0.34, dx: -0.8 });
/** For the other places: a drop on glass, a lantern, a street lamp, a crown in its light, leaves on a stem, stone from above and below, a tree far off, a planet, somebody very large. */
const bead = (b) => { const { ctx } = b, g = ctx.createLinearGradient(0, -8, 0, 8); g.addColorStop(0, '#0c1a1e90'); g.addColorStop(0.55, '#9fc6c840'); g.addColorStop(1, '#eafaf4e0'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, -9); ctx.bezierCurveTo(2.4, -5, 6, -2.6, 6, 2); ctx.arc(0, 2, 6, 0, Math.PI); ctx.bezierCurveTo(-6, -2.6, -2.4, -5, 0, -9); ctx.fill(); ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.ellipse(-2.4, -1.4, 1.1, 1.9, 0.4, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; };
const lantern = (b) => { b.silk(ellipse(0, 0, 16, 13), ['#ff6a4a', '#ff3a50', '#a01030'], [0, -13, 0, 13], { gap: 3.6, rim: '#ffd0b0', rimmed: 0.6 }); b.air(0, 1, 11, 9, '#ffd890', 0.75); for (const y of [-12.4, 12.4]) b.cord(line(-6, y, 6, y), 2.4, '#1f9ba4'); b.cord(line(0, -13, 0, -18), 1.4, '#6a4050'); for (const x of [-2, 0, 2]) b.cord(line(x, 14, x * 1.4, 21), 0.9, '#c8203a'); };
const lampPost = (b) => { b.cord((c) => { c.moveTo(8, 150); c.lineTo(8, 34); c.bezierCurveTo(8, 12, 26, 5, 50, 8); }, 4, '#3a4a54'); b.cloth(ellipse(60, 10.6, 13, 4.6), b.G, { gap: 60 }); b.cord(line(8, 150, 8, 118), 6, '#2c3840'); };
const crown = (b) => {
  const { ctx } = b, mass = [[100, 40, 44], [62, 46, 36], [138, 48, 36], [36, 60, 25], [165, 62, 25], [84, 62, 28], [118, 64, 28]];
  b.cord((c) => { c.moveTo(100, 112); c.quadraticCurveTo(99, 92, 78, 70); c.moveTo(100, 104); c.quadraticCurveTo(104, 88, 124, 68); }, 6, '#4a4030');
  b.silk((c) => { for (const [x, y, r] of mass) { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); } }, ['#0f2a24', '#1d4a34', '#3f7a40'], [0, 0, 0, 92], { gap: 60, rimmed: 0 });
  for (let i = 0; i < 118; i++) { const [mx, my, r] = mass[i % 7], a = i * 2.4, d = r * (0.25 + 0.8 * Math.sqrt(((i * 7) % 17) / 17)), x = mx + Math.cos(a) * d, y = my + sin(a) * d, low = Math.min(1, Math.max(0, (y - 12) / 76)); b.ctx.save(); b.ctx.translate(x, y); b.ctx.rotate(0.9 + 0.9 * sin(i * 3.1)); b.ctx.scale(0.72, 0.72); b.silk((c) => { c.moveTo(-7, 0); c.quadraticCurveTo(-3, -6, 2, -4.6); c.lineTo(8, -1); c.quadraticCurveTo(3, 5.4, -7, 0); }, low > 0.72 ? ['#7fb04e', '#c6d678'] : low > 0.45 ? ['#2f6a3e', '#76a850'] : ['#173c2e', '#2f6440'], [0, -5, 0, 5], { gap: 60, alpha: 0.9, rimmed: 0 }); b.ctx.restore(); }
};
const sprig = (b, c = ['#4fae4a', '#1f7a4c'], stem = '#2f917c') => { b.cord((q) => { q.moveTo(20, 100); q.bezierCurveTo(17, 66, 24, 36, 20, 4); }, 1.8, stem); for (const [y, side, l] of [[84, 1, 19], [72, -1, 21], [58, 1, 20], [46, -1, 18], [33, 1, 15], [22, -1, 12]]) leafAt(b, 20 + (y > 50 ? 0 : 1), y, side > 0 ? -0.55 : Math.PI + 0.55, l, c); };
const leafAt = (b, x, y, a, l, c) => { b.ctx.save(); b.ctx.translate(x, y); b.ctx.rotate(a); b.silk((q) => { q.moveTo(0, 0); q.bezierCurveTo(l * 0.3, -l * 0.34, l * 0.75, -l * 0.26, l, 0); q.bezierCurveTo(l * 0.7, l * 0.24, l * 0.25, l * 0.22, 0, 0); }, c, [0, -4, l, 3], { gap: 2.6, angle: 0.7, weave: 0.16 }); b.ctx.restore(); };
/** Stone that hangs: `n` teeth of it over 150 wide; upside down it stands. */
const teeth = (b, colours, k, up = false, n = 15) => { const { ctx } = b; ctx.save(); if (up) { ctx.translate(0, 50); ctx.scale(1, -1); } b.silk((c) => { c.moveTo(-6, -4); c.lineTo(156, -4); c.lineTo(156, 5); let x = 154; for (let i = 0; i < n * 2 && x > -4; i++) { const w = (158 / n) * (0.6 + 0.8 * Math.abs(sin(i * 2.7 + k))), h = 8 + (up ? 15 : 37) * Math.abs(sin(i * 1.9 + k * 1.3)) ** 2.2, m = x - w * 0.5, y = 5 + 2 * sin(i + k); c.bezierCurveTo(x - w * 0.26, y + 1, m + w * 0.12, h * 0.55, m + 0.35, h); c.quadraticCurveTo(m, h + 0.9, m - 0.35, h); c.bezierCurveTo(m - w * 0.12, h * 0.55, x - w * 0.74, y + 1, x - w, 5 + 2 * sin(i + 1 + k)); x -= w; } c.lineTo(-6, 4); c.closePath(); }, colours, [0, 0, 0, up ? 24 : 44], { gap: 60, rim: '#a8d4e0', rimmed: 0.1, dx: 0.35, dy: 0.5 }); ctx.restore(); };
const roundTree = (b, colours) => { b.cord(line(20, 60, 20, 34), 2.6, colours[1]); for (const [x, y, r] of [[12, 26, 10], [28, 24, 11], [20, 15, 12], [20, 30, 11]]) b.silk(ellipse(x, y, r, r * 0.92), colours, [0, y - r, 0, y + r], { gap: 60, rimmed: 0.12 }); };
const whale = (b, tail = 0, colours = ['#8fb6d6', '#4a7da6', '#1b4a6e']) => { b.silk((c) => { c.moveTo(-8, 47); c.bezierCurveTo(-6, 28, 22, 24, 44, 33); c.bezierCurveTo(58, 38, 66, 40, 76, 37 + tail * 0.5); c.bezierCurveTo(80, 32 + tail, 86, 28 + tail, 93, 29 + tail); c.bezierCurveTo(90, 33 + tail, 88, 36 + tail, 86, 38 + tail); c.bezierCurveTo(90, 40 + tail, 93, 43 + tail, 94, 47 + tail); c.bezierCurveTo(87, 46 + tail, 81, 45 + tail, 77, 42 + tail * 0.5); c.bezierCurveTo(62, 52, 40, 58, 18, 58); c.bezierCurveTo(4, 58, -8, 56, -8, 47); }, colours, [30, 26, 36, 58], { gap: 3.4, angle: 0.08, weave: 0.2, rim: '#dff4ff', rimmed: 0.5 }); b.silk((c) => { c.moveTo(30, 49); c.bezierCurveTo(36, 52, 41, 58, 42, 64); c.bezierCurveTo(33, 62, 26, 57, 23, 51); c.closePath(); }, [colours[1], colours[2]], [30, 49, 36, 64], { gap: 3, angle: 0.8 }); b.ctx.fillStyle = '#0a2036'; b.ctx.beginPath(); b.ctx.arc(3, 45, 0.9, 0, TAU); b.ctx.fill(); };
const ridge = (p, c, low = c, foot = 34) => [[0, 0, 120, foot], 4, (b) => hills(b, p, foot, c, 1, true, low), 0.55];
/** Bamboo for the window: a length of a near stem and of a far one, and a leaf of each. */
const canes = (near, ring, far, thin, leaves, small) => [['stem', [-6, -1, 6, 31], 4.6, (b) => { b.silk((c) => c.rect(-4.2, -1, 8.4, 33), near, [-4.2, 0, 4.2, 0], { gap: 60, rimmed: 0 }); b.cord(line(-5, 1.4, 5, 1.4), 1.6, ring); }], ['reed', [-6, -1, 6, 31], 4.6, (b) => { b.silk((c) => c.rect(-4.2, -1, 8.4, 33), far, [-4.2, 0, 4.2, 0], { gap: 60, rimmed: 0 }); b.cord(line(-4.8, 1.4, 4.8, 1.4), 1.4, thin); }], ['leaf', [-1, -4, 17, 4], 2.4, (b) => leaf(b, 0, 0, 0, 16, leaves)], ['thin', [-1, -4, 17, 4], 2.4, (b) => leaf(b, 0, 0, 0, 16, small)]];
/** A small lamp that stands on the ground, 14 wide, 22 high. */
const standing = (b) => { b.silk((c) => c.roundRect(-5.5, -16, 11, 14, 2), ['#ffb45a', '#fff2c0', '#ffb45a'], [-6, 0, 6, 0], { gap: 60 }); b.cord(line(-6.4, -16.6, 6.4, -16.6), 1.8, '#4a2038'); b.cord(line(-6.4, -1.4, 6.4, -1.4), 2.2, '#4a2038'); b.cord((c) => c.arc(0, -17, 3.4, Math.PI, TAU), 0.8, '#6a3a50'); };
/** The dock's heavy craft (ship.js) in cloth of night, and the light of the port along its outline. */
const POLY = (q) => (c) => { c.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) c.lineTo(q[i], q[i + 1]); c.closePath(); };
const steel = (lo, hi) => (v) => `rgb(${lo.map((q, i) => Math.round(q + (hi[i] - q) * v)).join(' ')})`, heavy = (b) => drawShip(b.ctx, steel([20, 24, 46], [226, 234, 255])), heavyRim = (b) => drawRim(b.ctx, [['#ff62b0', -1], ['#4ad4f2', 1]]);
/** Towers of a dense city, 60 wide, 130 high, their small windows lit here and there. */
const TOPS = [[8, 130, 8, 34, 14, 34, 14, 14, 29, 14, 29, 2, 31, 2, 31, 14, 42, 14, 42, 26, 52, 26, 52, 130], [5, 130, 5, 52, 24, 52, 24, 20, 30, 12, 50, 12, 50, 40, 56, 40, 56, 130], [10, 130, 10, 22, 16, 16, 38, 16, 38, 6, 40, 6, 40, 30, 52, 30, 52, 130]];
const tower = (b, v, [c0, c1], lit) => { const { ctx } = b; b.silk(POLY(TOPS[v]), [c0, c1], [0, 6, 0, 130], { gap: 60, rimmed: 0 }); ctx.save(); ctx.beginPath(); POLY(TOPS[v])(ctx); ctx.clip(); for (let y = 18, r = 0; y < 128; y += 3.4, r++) for (let x = 8, q = 0; x < 55; x += 2.9, q++) { const n = Math.abs(sin(r * 12.9 + q * 78.2 + v * 3.7) * 43758.5) % 1; if (n > lit) continue; ctx.globalAlpha = 0.45 + 0.5 * ((n * 37) % 1); ctx.fillStyle = n < lit * 0.12 ? '#ff8ac6' : n < lit * 0.5 ? '#ffd8a0' : '#9fdcf4'; ctx.fillRect(x, y, 1.2, 1.5); } ctx.restore(); ctx.globalAlpha = 1; };
/** A shipping container: from its long side, ribbed, 60 wide, or from its doors, 14 wide; 14 high. In white it takes any colour in the window. */
const crate = (b, c, doors = false) => {
  const { ctx } = b, W = doors ? 14 : 60, was = ctx.globalAlpha, bar = (x, y, w, h, q, a) => { ctx.globalAlpha = was * a; ctx.fillStyle = q; ctx.fillRect(x, y, w, h); }; bar(0, 0, W, 14, c, 1);
  if (doors) { for (const x of [2.6, 5.2, 8.4, 11]) { bar(x - 0.35, 1.4, 0.8, 11.2, '#ffffff', 0.4); bar(x + 0.45, 1.4, 0.5, 11.2, '#000414', 0.4); } bar(6.7, 1, 0.7, 12, '#000414', 0.7); } else for (let x = 2.2; x < W - 2; x += 2.5) { bar(x, 1.6, 1, 10.8, '#000414', 0.3); bar(x + 1, 1.6, 0.5, 10.8, '#ffffff', 0.16); }
  const g = ctx.createLinearGradient(0, 0, 0, 14); g.addColorStop(0, '#00041400'); g.addColorStop(1, '#00041488'); bar(0, 0, W, 14, g, 1); bar(0, 0, W, 1.1, '#ffffff', 0.34); bar(0, 13, W, 1, '#000414', 0.75); bar(0, 0, 1, 14, '#000414', 0.45); bar(W - 1, 0, 1, 14, '#000414', 0.55); ctx.globalAlpha = was;
};
/** Eight containers on each other, 60 (or 14) wide, 112 high, in the colours of a port; the window takes as many of them as a stack has. */
const PAINT = ['#23676c', '#7c3b2c', '#7d5f2c', '#46567e', '#6a2437'], pile = (b, v, doors) => { for (let i = 0; i < 8; i++) { b.ctx.save(); b.ctx.translate(0, i * 14); crate(b, PAINT[[0, 1, 3, 0, 4, 2, 1, 3, 2, 0, 1, 4, 3, 1, 0, 2, 4, 1, 3, 0][(i * 3 + v * 7) % 20]], doors); b.ctx.restore(); } };
/** A gantry crane that stands over the stacks: two pairs of legs, a long beam. 200 wide, 150 high. And what travels along it. */
const gantry = (b, k = '#0a0f2c', t = '#2b3872') => { const { ctx } = b, bar = (path, wide, c) => { ctx.strokeStyle = c; ctx.lineWidth = wide; ctx.lineCap = 'butt'; ctx.beginPath(); path(ctx); ctx.stroke(); }; for (const x of [18, 182]) { const s = x < 100 ? 1 : -1; bar(line(x, 20, x - s * 5, 149), 3.2, k); bar(line(x + s * 9, 20, x + s * 13, 149), 2.4, k); for (const y of [58, 100]) bar(line(x - s * 3, y, x + s * 11, y), 1.5, k); bar(line(x - s * 9, 148, x + s * 17, 148), 3.4, k); bar(line(x + s * 10, 46, x + s * 34, 22), 1.8, k); } bar(line(2, 24, 198, 24), 3.4, k); bar(line(2, 14, 198, 14), 1.8, k); for (let x = 4; x < 196; x += 10) bar((c) => { c.moveTo(x, 23); c.lineTo(x + 5, 14); c.lineTo(x + 10, 23); }, 1, k); bar(line(2, 12.8, 198, 12.8), 0.8, t); bar(line(2, 22.2, 198, 22.2), 0.6, t); for (const x of [16.6, 180.6]) bar(line(x, 26, x - (x < 100 ? 5 : -5), 148), 0.6, t); bar((c) => { c.moveTo(18, 14); c.lineTo(28, 3); c.lineTo(172, 3); c.lineTo(182, 14); }, 1.2, k); };
const trolley = (b) => { b.silk((c) => c.roundRect(0, 0, 26, 6, 1), ['#3a4888', '#141b44'], [0, 0, 0, 6], { gap: 60 }); b.silk((c) => c.roundRect(19, 5, 8, 9, 1), ['#26326c', '#10163a'], [0, 5, 0, 14], { gap: 60 }); b.silk((c) => c.rect(20.4, 7, 5.4, 3.6), ['#ffe2a8', '#ffc070'], [0, 7, 0, 11], { gap: 60, rimmed: 0 }); };
/** A wagon of the freight train, 84 wide, 22 high, and what pulls it. */
const wagon = (b, first) => { b.cloth((c) => c.rect(-40, 8, 80, 2.4), '#2a2620', { gap: 60 }); for (const x of [-28, -18, 18, 28]) b.bead(x, 10.4, 2.3, '#3a352c'); if (first) { b.silk((c) => { c.moveTo(-41, 8); c.lineTo(-40, -2); c.lineTo(-34, -8); c.lineTo(38, -8); c.lineTo(38, 8); c.closePath(); }, ['#4a5684', '#1c2348'], [0, -8, 0, 8], { gap: 60 }); b.silk((c) => c.rect(-34, -5.4, 9, 4.4), ['#ffe2a0', '#ffb647'], [0, -5, 0, -1], { gap: 60 }); } else { b.silk((c) => c.rect(-39, -7, 37, 15), ['#3a6a8c', '#18284c'], [0, -7, 0, 8], { gap: 3, angle: 1.57, weave: 0.35 }); b.silk((c) => c.rect(0, -7, 37, 15), ['#6a3a72', '#2a1a40'], [0, -7, 0, 8], { gap: 3, angle: 1.57, weave: 0.35 }); } };
/** A small country station: a low house with a tiled roof, a clock over its door and light in its windows; a board without a name; a bench; a lamp; the slope at the end of the platform; a roof on posts, where it is a larger one. */
const stationHouse = (b) => {
  b.silk((c) => c.rect(8, 24, 102, 36), ['#d6ccae', '#a49a80', '#7c745f'], [0, 24, 0, 60], { gap: 60, rimmed: 0.2 }); b.silk((c) => c.rect(8, 47, 102, 13), ['#3f7a62', '#285443'], [0, 47, 0, 60], { gap: 60, rimmed: 0 }); // light above, green below
  for (const x of [15, 33, 77, 95]) { b.silk((c) => c.rect(x, 31, 10.5, 13), ['#fff3c4', '#ffcb62'], [0, 31, 0, 44], { gap: 60, rimmed: 0 }); b.cord(line(x + 5.2, 31, x + 5.2, 44), 0.9, '#5a4a34'); b.cord(line(x, 37, x + 10.5, 37), 0.9, '#5a4a34'); b.cord(line(x - 1, 45, x + 11.5, 45), 1.4, '#e9e0c4'); }
  b.silk((c) => c.rect(51.5, 32, 15, 28), ['#fff0b8', '#f6b44c'], [0, 32, 0, 60], { gap: 60, rimmed: 0 }); b.cord(line(59, 33, 59, 60), 1, '#5a4a34'); b.cord(line(51.5, 32, 51.5, 60), 1.4, '#54452f'); b.cord(line(66.5, 32, 66.5, 60), 1.4, '#54452f');
  b.silk((c) => { c.moveTo(1, 26.5); c.lineTo(15, 9); c.lineTo(103, 9); c.lineTo(117, 26.5); c.closePath(); }, ['#b4614a', '#84402f', '#5a2a22'], [0, 9, 0, 27], { gap: 2.5, weave: 0.42, rim: '#ffd9b0', rimmed: 0.35 }); b.cord(line(14, 8.8, 104, 8.8), 2, '#6e3427'); b.cord(line(1.4, 27, 116.6, 27), 1.6, '#3e211b');
  b.silk((c) => { c.moveTo(45, 26.5); c.lineTo(59, 8); c.lineTo(73, 26.5); c.closePath(); }, ['#d6ccae', '#a49a80'], [0, 8, 0, 27], { gap: 60 }); b.cord((c) => { c.moveTo(43.4, 27); c.lineTo(59, 7); c.lineTo(74.6, 27); }, 2.2, '#6e3427');
  b.silk(ellipse(59, 20, 5, 5), ['#fffaf0', '#f0e6c8'], [0, 15, 0, 25], { gap: 60, rimmed: 0 }); b.cord(ellipse(59, 20, 5, 5), 1.1, '#3a332a'); b.cord(line(59, 20, 59, 16.8), 0.9, '#2a241e'); b.cord(line(59, 20, 61.4, 21.4), 0.9, '#2a241e');
};
const nameBoard = (b) => { for (const x of [6, 38]) b.cord(line(x, 4, x, 34), 1.8, '#4a5450'); b.silk((c) => c.rect(2, 5, 40, 15), ['#f4f0e2', '#d2ccb8'], [0, 5, 0, 20], { gap: 60 }); b.silk((c) => c.rect(2, 14.6, 40, 2.4), ['#3f7a9a', '#2f6280'], [2, 0, 42, 0], { gap: 60, rimmed: 0 }); };
const stationBench = (b) => { for (const x of [5, 25]) { b.cord(line(x, 8, x - 0.8, 14), 1.4, '#2a2e2c'); b.cord(line(x, 8, x + 1.4, 1.6), 1.2, '#2a2e2c'); } for (const y of [2, 4.6]) b.cord(line(3.6, y, 28, y), 1.5, '#a8794a'); b.cord(line(2, 8.4, 28, 8.4), 2, '#b98a55'); };
const stationLamp = (b) => { b.cord((c) => { c.moveTo(5, 74); c.lineTo(5, 9); c.quadraticCurveTo(5, 3.4, 12, 3.4); c.lineTo(15, 3.6); }, 1.9, '#39433f'); b.cord(line(5, 74, 5, 64), 3.2, '#2c3532'); b.silk((c) => { c.moveTo(12.6, 2.6); c.lineTo(17.4, 2.6); c.lineTo(23, 7.6); c.lineTo(7.4, 7.6); c.closePath(); }, ['#4a5651', '#2a3330'], [0, 2, 0, 8], { gap: 60 }); b.silk((c) => c.ellipse(15.2, 7.8, 6, 2.2, 0, 0, Math.PI), ['#fffbe6', '#ffe09a'], [0, 7, 0, 10], { gap: 60, rimmed: 0 }); };
const stationRamp = (b) => { b.silk((c) => { c.moveTo(0, 38); c.lineTo(60, 16); c.lineTo(60, 40); c.lineTo(0, 40); c.closePath(); }, ['#3a352d', '#2c2822'], [0, 16, 0, 40], { gap: 60, rimmed: 0 }); b.silk((c) => { c.moveTo(0, 36); c.lineTo(4, 30); c.lineTo(60, 0); c.lineTo(60, 20); c.lineTo(2, 39); c.closePath(); }, ['#5d574b', '#6a6355'], [0, 40, 60, 0], { gap: 60, rimmed: 0 }); };
const stationCanopy = (b) => { for (const x of [14, 68, 122, 176]) { b.cord(line(x, 10, x, 58), 2, '#39433f'); b.cord((c) => { c.moveTo(x - 9, 9); c.lineTo(x, 18); c.lineTo(x + 9, 9); }, 1.2, '#39433f'); } b.silk((c) => { c.moveTo(0, 9); c.lineTo(8, 1); c.lineTo(182, 1); c.lineTo(190, 9); c.closePath(); }, ['#5f8a78', '#35594b'], [0, 1, 0, 9], { gap: 2.4, angle: 1.57, weave: 0.3 }); b.cord(line(0, 9.6, 190, 9.6), 1.6, '#24382f'); };
/** The moon: round, with its seas. */
const fullMoon = (b) => { b.silk(ellipse(0, 0, 12.6, 12.6), ['#ffffff', '#e6e6ea', '#c4c8d6'], [-6, -11, 7, 11], { gap: 60, rimmed: 0 }); for (const [x, y, r, q] of [[-3.6, -3.6, 5.2, 3.6], [1.4, -5.6, 3.6, 2.2], [-5.4, 0.8, 3, 3.6], [4.4, 0.2, 3, 2.4]]) b.silk(ellipse(x, y, r, q), ['#d2d5e0', '#c6cad8'], [x, y - q, x, y + q], { gap: 60, alpha: 0.5, rimmed: 0 }); };
/** Something of a picture that stands still and is much to draw: once for each size, then as it is, `dy` lower. */
const kept = new Map(), once = (b, id, draw, dy = 0) => { const { ctx } = b, { width, height } = ctx.canvas, m = ctx.getTransform(), key = [id, width, height, m.a, m.d, m.e, m.f, b.small].join(' '); let s = kept.get(key); if (!s) { if (kept.size > 7) kept.clear(); s = Object.assign(document.createElement('canvas'), { width, height }); const q = s.getContext('2d'); q.setTransform(m); b.ctx = q; draw(q); b.ctx = ctx; kept.set(key, s); } ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(s, 0, dy * m.d); ctx.restore(); };
/** What the window needs of them, each once on its sheet: [name, where on the board (left, top, right, bottom), points for one unit, drawing, how fine it needs to be (1; soft things less)]. */
const PIECES = {};
function drawPiece(ctx, look, draw) { draw(new Brush(ctx, look, false)); }

/** Who stands on the sword in a picture: each picture has its own, that goes on by the picture's time and stays as it lies when that stands. */
const figures = new WeakMap();
const somebody = (b, t) => {
  const { canvas } = b.ctx; let f = figures.get(canvas);
  if (!f) figures.set(canvas, (f = { at: 0, it: new Figure(3.4) })); else if (t < f.at) { f.at = 0; f.it.again(); }
  if (t > f.at) { f.it.pose(0.03 * drift(t * 0.5, 8), 0.03 * drift(t * 0.6, 6), 0.5 + 0.5 * drift(t * 0.36, 7)); f.it.go(Math.min(0.1, t - f.at), -0.8, 0.03); f.at = t; }
  return f.it;
};

const PICTURES = {
  rain(b, t, live) {
    // the lights of a street through a wet window, and drops on their threads
    b.sky(); for (const [x, y, r, c, a] of [[-8, 44, 9, '#ffd08a', 0.5], [18, 36, 13, '#9fd8d8', 0.4], [40, 48, 8, '#ffc27a', 0.6], [63, 40, 15, '#ffd9a0', 0.45], [84, 47, 9, '#8fd0c8', 0.5], [104, 38, 11, '#ffcf90', 0.45]]) { b.air(x, y, r * 1.7, r * 1.7, c, a); b.ctx.globalAlpha = a * 0.34; b.ctx.fillStyle = c; b.ctx.beginPath(); b.ctx.arc(x, y, r * 0.8, 0, TAU); b.ctx.fill(); b.ctx.globalAlpha = 1; b.air(x, 72, r * 0.8, 12, c, a * 0.6); }
    const strings = b.small ? [[33, 0.72], [50, 0.34], [67, 0.6]] : [[17, 0.5], [33, 0.8], [50, 0.36], [67, 0.66], [83, 0.24]];
    for (const [x, at] of strings) {
      const f = (at + t * 0.12) % 1, y = 4 + 58 * f * (0.62 + 0.38 * f), a = Math.min(1, (1 - f) * 6);
      b.ctx.globalAlpha = 0.6; b.cord(line(x, -6, x, y - 8), 1.2, '#c4d8d4'); b.ctx.globalAlpha = a; b.drop(x, y, b.small ? 7 : 5.6); b.ctx.globalAlpha = 1;
    }
  },
  morning(b, t, live) {
    // the first sun behind fields, and the haze it lifts
    const up = live * 1.2 * sin(t * 0.5);
    b.sky(); b.air(50, 38, 70, 46, '#fff0b8', 0.9); b.air(50, 38 - up * 0.4, 34, 34, '#ffc24a', 0.6);
    b.silk((c) => { c.arc(50, 42 - up * 0.4, 20, 0, TAU); c.closePath(); }, ['#ffd45a', '#f08a2c'], [50, 22, 50, 58], { gap: 3.4, weave: 0.2, rim: '#fff8d8' });
    b.silk((c) => c.rect(-60, 47, 220, 60), ['#f8d49a', '#fbe6c0'], [0, 47, 0, 78], { gap: 60, rimmed: 0 }); hills(b, [-20, 46, 2, 41, 24, 47, 48, 42, 72, 47, 96, 40, 120, 45], 66, '#d9904a', 0.9); b.air(50, 54, 90, 8, '#fff2d0', 0.9); hills(b, [-20, 56, 12, 60, 40, 55, 70, 60, 100, 54, 120, 58], 84, '#c47a3a', 0.6); b.air(30, 66, 80, 9, '#fff4da', 0.8);
    b.cord(line(-20, 47.6, 120, 47.6), 1, '#a8683a');
  },
  night(b, t, live) {
    // a thin moon, cloud before it, hills far below
    b.sky(); b.motes([[14, 12, 0.5], [30, 30, 0.4], [84, 14, 0.6], [76, 34, 0.4], [-6, 26, 0.5], [104, 24, 0.5]], '#c9d8ff', t, live); b.air(46, 28, 50, 46, '#b8ccff', 0.5);
    b.crescent(45, 27, 17, b.G, -0.5 + live * 0.02 * sin(t)); b.ctx.globalAlpha = 1; b.bead(68, 15, 2.8, b.G);
    b.air(58, 41, 40, 5, '#a8bcf0', 0.55); b.air(26, 45, 34, 4, '#8fa6e0', 0.5); hills(b, [-20, 54, 6, 48, 30, 55, 56, 47, 80, 54, 104, 48, 120, 53], 72, '#2c4688', 0.9); b.air(50, 60, 90, 6, '#6f8cd0', 0.5); hills(b, [-20, 60, 20, 65, 52, 59, 84, 65, 120, 60], 86, '#16285a', 0.9);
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
    // a wide sky, the water, and the edge of a wave on the sand
    const { ctx } = b, w = live * sin(t * 0.3), y = (x, k) => 41 + k * 5.4 + w * (2.4 - k) + 3.2 * sin(x * 0.055 + 0.6 + k * 0.5) - x * 0.05, edge = (k, off = 0) => (c) => { for (let x = -24; x <= 124; x += 4) c.lineTo(x, y(x, k) + off); };
    b.sky(); b.air(74, 10, 50, 30, '#fffbe2', 0.95); b.air(16, 17, 34, 5, '#ffffff', 0.7);
    b.silk((c) => { c.moveTo(-24, 25); edge(1.4)(c); c.lineTo(124, 25); c.closePath(); }, ['#7fcfd0', '#a8dcd0', '#e8dcb8'], [0, 25, 0, 50], { gap: 60, alpha: 0.7, rimmed: 0 });
    b.silk((c) => { c.moveTo(-24, 25); edge(0)(c); c.lineTo(124, 25); c.closePath(); }, ['#2f98a1', '#5fc4c0', '#b0e8dc'], [0, 25, 0, 42], { gap: 3.4, weave: 0.16, rimmed: 0 });
    ctx.globalAlpha = 0.75; b.cord(edge(0, -6), 1.2, 'white'); ctx.globalAlpha = 1; b.cord(edge(0), 3.2, 'white'); b.cord(line(-24, 25, 124, 25), 1, '#2f98a1'); b.air(60, 29, 60, 3, '#ffffff', 0.7);
    b.bead(66, 57, b.small ? 3.4 : 2.6, b.A);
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
    // the light that falls into a garden, two leaves and a bud
    const { ctx } = b, s = live * 1.4 * sin(t * 0.8), x = 53 + s, y = 14;
    b.sky(); ctx.save(); ctx.translate(60, 10); ctx.rotate(0.5); for (const [q, w, a] of [[-26, 13, 0.55], [6, 9, 0.5], [30, 12, 0.45]]) { const g = ctx.createLinearGradient(q - w, 0, q + w, 0); g.addColorStop(0, '#fffff000'); g.addColorStop(0.5, '#fffff0'); g.addColorStop(1, '#fffff000'); ctx.globalAlpha = a; ctx.fillStyle = g; ctx.fillRect(q - w, -90, w * 2, 220); } ctx.restore(); ctx.globalAlpha = 1;
    for (const [X, Y, r, a] of [[6, 20, 8, 0.6], [92, 14, 10, 0.6], [104, 44, 8, 0.5], [-8, 48, 9, 0.5], [80, 54, 6, 0.6]]) b.air(X, Y, r * 1.5, r * 1.5, '#ffffd8', a); if (!b.small) for (const [X, Y, a, l] of [[-12, 74, -0.9, 26], [112, 76, -2.3, 28], [4, 82, -1.3, 20], [98, 84, -1.8, 22]]) { ctx.globalAlpha = 0.45; leafAt(b, X, Y, a, l, ['#8fd06a', '#4fa860']); ctx.globalAlpha = 1; }
    b.silk((c) => { c.moveTo(49, 47); c.bezierCurveTo(37, 48, 24, 41, 22, 27); c.bezierCurveTo(36, 26, 48, 34, 49, 47); }, ['#7fd06a', '#2f9a46', '#1f7a4c'], [24, 27, 48, 47], { gap: 3.4, angle: 0.7, weave: 0.2 });
    b.silk((c) => { c.moveTo(50, 38); c.bezierCurveTo(62, 40, 76, 33, 79, 21 + s * 0.3); c.bezierCurveTo(66, 19, 53, 25, 50, 38); }, ['#9fe07a', '#3ca84a', '#1f7a4c'], [78, 21, 52, 38], { gap: 3.4, angle: -0.6, weave: 0.2 });
    b.cord((c) => { c.moveTo(48, 90); c.bezierCurveTo(47, 60, 50 + s * 0.4, 36, x, y); }, 2.8, b.C); b.air(x, y, 15, 15, '#ffd0dc', 0.7); b.bead(x, y, 6.6, b.A);
  },
  horizon(b, t, live) {
    // the sun behind hills, one behind the other
    const up = live * 1.2 * sin(t * 0.5);
    b.sky(); b.air(55, 30 - up, 56, 40, '#ffb35a', 0.8); for (const [x, y, w] of [[18, 16, 26], [84, 22, 30], [40, 9, 22]]) b.air(x, y, w, 1.7, '#ffb48a', 0.7);
    b.silk(ellipse(55, 27 - up, 15.5, 15.5), ['#ffe08a', '#ff9a4a'], [50, 12, 58, 43], { gap: 3.4, weave: 0.2 });
    hills(b, [-20, 41, -3, 43, 26, 33, 46, 40, 58, 42, 82, 35, 104, 42, 120, 38], 62, '#a874d0', 1); b.air(60, 47, 70, 6, '#ffb890', 0.6);
    hills(b, [-20, 50, 10, 55, 36, 48, 64, 55, 94, 49, 120, 53], 74, '#a04878', 1); hills(b, [-20, 60, 24, 57, 60, 62, 98, 57, 120, 61], 86, '#5a2450', 1);
  },
  'first-light'(b, t, live) {
    const { ctx } = b, g = 1 + live * 0.05 * sin(t * 0.5), y = 31;
    b.sky(0, 62); b.air(50, y, 74, 24 * g, '#ffc46a', 0.95); b.air(50, y, 34, 12 * g, '#fff0c0', 0.9);
    const w = ctx.createLinearGradient(0, y, 0, 80); for (const [o, c] of [[0, '#3f6f92'], [0.3, '#234a6c'], [1, '#0b1828']]) w.addColorStop(o, c); ctx.fillStyle = w; ctx.fillRect(-60, y, 220, 70);
    b.silk((c) => { c.moveTo(20, y); c.quadraticCurveTo(50, y - 8 * g, 80, y); c.closePath(); }, ['#fff4c8', '#ffca6a'], [50, y - 5, 50, y], { gap: 60, rimmed: 0 }); b.cord(line(-20, y, 120, y), 0.9, '#ffe2a0'); b.air(50, 42, 24, 14, '#ffd890', 0.6);
    // the sea: rows of stitches, shorter and fainter as they come nearer
    [[0, 37.5, 30], [1, 44.5, 23], [2, 52, 15]].forEach(([i, yy, W]) => { const s = live * 1.4 * sin(t * 0.6 + i * 1.7); ctx.globalAlpha = 0.95 - i * 0.2; b.cord((c) => { for (const m of [-1, 0, 1]) { const x = 50 + s + m * W * 0.9; c.moveTo(x - W * 0.36, yy); c.quadraticCurveTo(x, yy + 3, x + W * 0.36, yy); } }, 2, i ? b.C : b.G); ctx.globalAlpha = 1; });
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
    // a lane of lanterns, and all of them again on the wet ground
    const { ctx } = b, a = live * 0.03 * sin(t * 0.8);
    b.sky(); b.air(50, 42, 60, 26, '#ff3a50', 0.4); if (!b.small) for (const [x, y, k] of [[14, 22, 0.42], [86, 20, 0.44], [30, 30, 0.24], [71, 30, 0.24], [-8, 12, 0.62], [109, 12, 0.62]]) { b.air(x, y, 30 * k, 28 * k, '#ff3a50', 0.7); ctx.save(); ctx.translate(x, y); ctx.scale(k, k); ctx.globalAlpha = 0.85; lantern(b); ctx.restore(); ctx.globalAlpha = 1; b.air(x, 58, 14 * k, 3, '#ff4a58', 0.8); }
    b.air(50, 24, 40, 38, '#ff3a50', 0.75); ctx.save(); ctx.translate(50, -2); ctx.rotate(a); b.cord(line(0, -4, 0, 12), 1.6); ctx.translate(0, 25); lantern(b); ctx.restore();
    b.air(50, 54, 80, 9, '#ff2f48', 0.5); [[36, 49, 1], [42, 54, 0.75], [39, 59, 0.5]].forEach(([x, y, o], i) => { const s = live * 1.2 * sin(t * 0.8 + i * 2); ctx.globalAlpha = o; b.cord((c) => { c.moveTo(x + s, y); c.lineTo(52 + s * 2 - i * 3, y); c.moveTo(57 + s - i * 3, y); c.lineTo(100 - x + s, y); }, 2, i === 1 ? b.C : b.A); ctx.globalAlpha = 1; });
  },
  cavern(b, t, live) {
    // a hall of stone, light from one opening, and a drop
    const { ctx } = b, f = (0.3 + t * 0.2) % 1, tooth = (x, w, h, k) => b.silk((c) => { c.moveTo(x - w, -6); c.lineTo(x + w, -6); c.bezierCurveTo(x + w * 0.4, h * 0.42, x + w * 0.18, h * 0.8, x, h); c.bezierCurveTo(x - w * 0.18, h * 0.8, x - w * 0.4, h * 0.42, x - w, -6); }, k, [0, -2, 0, h], { gap: 3.6, weave: 0.24 });
    b.sky(); b.air(66, 30, 50, 44, '#6fb0c8', 0.5); ctx.globalAlpha = 0.4; for (const [x, w, h] of [[-6, 9, 20], [10, 7, 30], [40, 7, 22], [64, 8, 28], [92, 8, 32], [108, 9, 20]]) tooth(x, w, h, ['#3a5a6a', '#6a94a6']); ctx.globalAlpha = 1;
    { const g = ctx.createLinearGradient(0, 0, 0, 58); g.addColorStop(0, '#d8f6ffb0'); g.addColorStop(1, '#d8f6ff10'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(63, -6); ctx.lineTo(71, -6); ctx.lineTo(66, 60); ctx.lineTo(38, 60); ctx.closePath(); ctx.fill(); }
    b.air(52, 58, 44, 7, '#c4f0ff', 0.9); b.cord(line(-20, 60, 120, 60), 0.8, '#8fc4d4'); for (const [x, w, a] of [[44, 14, 0.8], [58, 10, 0.6], [30, 8, 0.4]]) { ctx.globalAlpha = a; b.cord(line(x, 63 + a, x + w, 63 + a), 1, '#d8f6ff'); ctx.globalAlpha = 1; }
    for (const [x, w, h] of [[27, 13, 25], [77, 13, 21], [-4, 14, 30], [104, 15, 32]]) tooth(x, w, h, ['#1c2a34', '#4a6676', '#a8c8d2']); tooth(52, 14, 36, ['#26363f', '#6f8c9a', '#d8ebe9']);
    ctx.globalAlpha = Math.min(1, f * 9) * Math.min(1, (1 - f) * 8); b.drop(52, 43 + 13 * f * f, b.small ? 4.4 : 3.4, b.G); ctx.globalAlpha = 1;
  },
  space(b, t, live) {
    const { ctx } = b, n = b.small ? 14 : 24;
    const ring = (back) => { for (let i = 0; i < n; i++) { const a = (i / n) * TAU + t * 0.12; if ((sin(a) < 0) === back) b.bead(32 * Math.cos(a), 8.4 * sin(a), (b.small ? 3 : 2) * (1 + 0.24 * sin(a)), b.G); } };
    b.sky(); b.air(18, 20, 44, 30, '#8a4ad8', 0.5); b.air(88, 50, 50, 26, '#3a5ad0', 0.5); b.air(60, 8, 40, 14, '#d070c8', 0.35);
    b.motes([[10, 10, 0.5], [22, 40, 0.4], [86, 12, 0.6], [94, 36, 0.4], [-8, 30, 0.5], [108, 18, 0.5], [34, 6, 0.4], [72, 52, 0.4]], '#e0d8ff', t, live); b.air(50, 29, 38, 38, '#9a80ff', 0.5);
    ctx.save(); ctx.translate(50, 29); ctx.rotate(-0.34); ring(true); ctx.restore();
    b.silk(ellipse(50, 29, 17, 17), ['#cdb0ff', '#7d6df2', '#2c2080'], [40, 13, 60, 45], { angle: -0.34, gap: 3.6, weave: 0.24 });
    ctx.save(); ctx.translate(50, 29); ctx.rotate(-0.34); ring(false); ctx.restore();
  },
  reentry(b, t, live) {
    // one dark curve, its edge alight, and the glow under it
    const { ctx } = b, g = 1 + live * 0.12 * sin(t * 1.3), edge = (c) => { c.moveTo(-24, 15); c.quadraticCurveTo(46, 40, 124, 9); };
    b.sky(); ctx.save(); ctx.beginPath(); edge(ctx); ctx.lineTo(124, 90); ctx.lineTo(-24, 90); ctx.closePath(); ctx.clip();
    const f = ctx.createLinearGradient(44, 24, 50, 24 + 40 * g);
    for (const [at, k, o] of [[0, b.look.lit[2], 'ff'], [0.16, b.look.dye[0], 'e6'], [0.5, b.look.dye[3], '80'], [1, b.look.dye[1], '00']]) f.addColorStop(at, `${k}${o}`);
    ctx.fillStyle = f; ctx.fillRect(-24, 0, 150, 90); ctx.restore(); b.air(46, 27, 60, 9, '#ff8a5c', 0.5);
    b.motes([[10, 6, 0.4], [34, 12, 0.35], [70, 8, 0.45], [94, 4, 0.35], [108, 3, 0.4], [-8, 4, 0.35]], '#ffffff', t, live);
    b.cord(edge, 3.4, b.G);
    [[31, 46, 9], [58, 50, 13], [40, 54, 7]].forEach(([x, y, w], i) => { const s = live * 1.6 * sin(t * 0.8 + i * 2); ctx.globalAlpha = 0.85 - i * 0.2; b.cord((c) => { c.moveTo(x + s, y); c.quadraticCurveTo(x + w / 2 + s, y - 1.6, x + w + s, y); }, 1.9, 'wool'); ctx.globalAlpha = 1; });
  },
  aurora(b, t, live) {
    // two curtains of light: threads that hang upwards, brighter where the folds meet
    b.sky(); b.motes([[8, 8, 0.4], [30, 6, 0.35], [92, 10, 0.4], [-8, 18, 0.4], [108, 22, 0.4], [70, 5, 0.35]], '#d8f8ec', t, live); b.air(50, 40, 90, 24, '#2bd08c', 0.28);
    const { ctx, look, small } = b, step = small ? 4.6 : 3.4;
    for (const [k, base, up, w, hue] of [[1, 34, 22, 0.8, look.dye[1]], [0, 45, 34, 1, look.dye[2]]]) {
      for (let x = -18; x <= 118; x += step) {
        const f = x * 0.085 + k * 2.2 + t * 0.22, y = base + 5 * sin(f) + 2 * sin(f * 2.3 + 1), fold = 0.5 + 0.5 * Math.cos(f * 1.7 + 0.6), high = up * (0.6 + 0.4 * sin(x * 0.13 + k + t * 0.33)), g = ctx.createLinearGradient(0, y, 0, y - high), edge = Math.min(1, (x + 22) / 16, (122 - x) / 16);
        g.addColorStop(0, `${hue}00`); g.addColorStop(0.1, `${hue}ff`); g.addColorStop(0.55, `${look.air}cc`); g.addColorStop(1, `${look.dye[0]}00`);
        ctx.globalAlpha = w * edge * (0.55 + 0.45 * fold) * (0.86 + 0.14 * live * sin(t * 0.8 + x * 0.05)); ctx.strokeStyle = g; ctx.lineWidth = step * 0.72; ctx.lineCap = 'butt';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 1.5, y - high); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    hills(b, [-20, 56, 6, 50, 26, 56, 48, 49, 72, 56, 96, 50, 120, 55], 78, '#0d3a34', 1); b.cord((c) => { c.moveTo(-20, 57); c.quadraticCurveTo(34, 50, 60, 57); c.quadraticCurveTo(82, 61, 120, 54); }, 1.2, '#7fd8b8');
  },
  sea(b, t, live) {
    // light from far above, and somebody very large going by under it
    const { ctx, look } = b, x = live * 1.6 * sin(t * 0.2), y = live * 0.9 * sin(t * 0.3 + 1), tail = live * 1.4 * sin(t * 0.5);
    b.sky(); for (const [x0, w0, x1, w1, a] of [[58, 9, 46, 34, '70'], [80, 5, 86, 18, '50'], [24, 5, 6, 20, '40'], [100, 5, 116, 18, '38']]) { const g = ctx.createLinearGradient(0, -4, 0, 58); g.addColorStop(0, `${look.lamp}${a}`); g.addColorStop(1, `${look.lamp}00`); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x0, -6); ctx.lineTo(x0 + w0, -6); ctx.lineTo(x1 + w1, 58); ctx.lineTo(x1, 58); ctx.closePath(); ctx.fill(); }
    ctx.globalAlpha = 0.95; b.cord((c) => { c.moveTo(66.5, -6); c.quadraticCurveTo(66 + live * 0.4 * sin(t * 0.5), 12, 67, 23); }, 1.3, b.G); ctx.globalAlpha = 1; b.motes([[12, 12, 0.4], [34, 18, 0.35], [90, 30, 0.4], [104, 14, 0.4], [-8, 26, 0.4], [80, 58, 0.35]], '#a8e0f4', t, live);
    ctx.save(); ctx.translate(x, y - 3); whale(b, tail); ctx.restore(); b.air(30, 28, 36, 5, '#dff6ff', 0.4);
  },
  xianxia(b, t, live) {
    // a spear set into a hilltop, its red horsehair in the wind, and a low moon
    const { ctx } = b, w = (k) => live * 1.8 * sin(t * 1.7 - k * 0.9);
    b.sky(); moon(b, 36, 33, 16, ['#fff3c9', '#ff9e6e'], '#ff9a68');
    hills(b, [-10, 50, 8, 44, 24, 48, 40, 41, 58, 49, 76, 42, 92, 47, 110, 43], 64, '#8a3f78', 0.85); b.air(70, 55, 60, 9, '#ffb08a', 0.6);
    hills(b, [-10, 58, 14, 55, 34, 58, 56, 55, 80, 59, 110, 54], 84, '#3f1a4a', 1); b.air(26, 62, 44, 6, '#ff9a90', 0.35);
    b.motes([[22, 10, 0.6], [76, 40, 0.7], [79, 12, 0.6], [30, 53, 0.7]], '#ffc27a', t, live);
    ctx.save(); ctx.translate(76, 67); ctx.rotate(-0.33); ctx.scale(0.8, 0.8); spear(b, w, true, 0.36); ctx.restore();
    if (!b.small) { ctx.strokeStyle = '#2a1038'; ctx.lineCap = 'round'; ctx.lineWidth = 0.9; ctx.beginPath(); for (const [x, y, l, q] of [[70, 67, 6, -3], [72.6, 67, 8, -4], [75, 67, 6.4, 1], [77.6, 67, 8.6, 4], [80, 67, 5, 3]]) { ctx.moveTo(x, y); ctx.quadraticCurveTo(x, y - l * 0.6, x + q + live * 0.9 * sin(t * 1.7 + x), y - l); } ctx.stroke(); }
  },
  immortals(b, t, live) {
    // somebody stands on a sword and lets it carry them, before the moon; peaks far off, the clouds lit from behind
    const { ctx } = b, up = live * 1.2 * sin(t * 0.9);
    b.sky(); moon(b, 59, 21, 14.5, ['#fffbe0', '#ffd98a'], '#ffe9a8');
    hills(b, [-10, 44, 6, 40, 17, 27, 25, 40, 40, 47, 66, 46, 78, 32, 86, 44, 110, 40], 62, '#1f8f94', 0.75); b.air(50, 52, 70, 12, '#d8ffe0', 0.55);
    b.motes([[22, 12, 0.6], [36, 7, 0.5], [79, 22, 0.6], [28, 24, 0.5]], '#fff0b0', t, live);
    bank(b, live, t, 1, -22, 122, 55, ['#fff6d0', '#8fe0c8'], 0.85);
    ctx.save(); ctx.translate(51, 49 + up); ctx.rotate(-0.13); ctx.scale(0.94, 0.94); somebody(b, t).draw(ctx, b.small); ctx.restore();
    bank(b, live, t, 2, -26, 118, 62, ['#fffbe6', '#4fb3ac']); bank(b, live, t, 5, -18, 126, 69, ['#bff0e0', '#1f7a84'], 0.95);
  },
  yunhai(b, t, live) {
    // one crag with an old pine on it, alone above the clouds, and the moon on them
    b.sky(); moon(b, 72, 16, 8, ['#ffffff', '#dfe4ff'], '#cfdcff');
    b.motes([[20, 28, 0.5], [30, 20, 0.45], [64, 34, 0.45], [84, 32, 0.5]], '#e0e8ff', t, live);
    hills(b, [-10, 40, 4, 36, 14, 27, 23, 38, 50, 42, 70, 40, 84, 29, 92, 39, 112, 34], 56, '#6f86d8', 0.6); b.air(70, 42, 60, 12, '#e6e0ff', 0.6);
    crag(b, live * 0.03 * sin(t * 0.9));
    bank(b, live, t, 0, -20, 124, 45, ['#ffffff', '#b9a4ec'], 0.96); bank(b, live, t, 2, -26, 118, 55, ['#fdf4ff', '#7f86dc']); bank(b, live, t, 5, -18, 126, 66, ['#cfd0ff', '#3f4aa6'], 0.95);
  },
  zhulin(b, t, live) {
    // stems, near ones and far ones, a cool beam between them, and small lights that wander
    const { ctx } = b, sw = (k) => live * 0.9 * sin(t * 0.8 + k), stem = (x, w, o, c, a) => { const s = sw(o); ctx.globalAlpha = a; b.silk((q) => { q.moveTo(x - w / 2, 90); q.lineTo(x - w / 2 + s, -6); q.lineTo(x + w / 2 + s, -6); q.lineTo(x + w / 2, 90); q.closePath(); }, c, [x - w / 2, 0, x + w / 2, 0], { gap: 60, rimmed: 0 }); for (let y = 10 + ((o * 13) % 17); y < 86; y += w > 5 ? 23 : 17) b.cord(line(x - w * 0.62 + s * (1 - y / 60), y, x + w * 0.62 + s * (1 - y / 60), y), w > 5 ? 1.5 : 0.9, c[2]); ctx.globalAlpha = 1; };
    b.sky(); b.air(66, 4, 40, 26, '#d0fff0', 0.75);
    for (const [x, w, o] of [[31, 2.6, 5], [46, 2.4, 1], [63, 3, 2], [76, 2.6, 6], [4, 3, 3]]) stem(x, w, o, ['#1f7a74', '#3fae98', '#7fe0c0'], 0.55);
    ctx.save(); ctx.translate(50, 30); ctx.rotate(0.42); for (const [x, w, a] of [[-6, 11, 'b0'], [9, 5, '80']]) { const g = ctx.createLinearGradient(x - w, 0, x + w, 0); for (const [o, k] of [[0, '00'], [0.5, a], [1, '00']]) g.addColorStop(o, '#c8ffe6' + k); ctx.fillStyle = g; ctx.fillRect(x - w, -70, w * 2, 140); } ctx.restore();
    b.air(40, 62, 60, 14, '#7fe8d0', 0.5);
    for (const [x, w, o] of [[21, 7.6, 3], [55, 6.6, 4], [83, 7.4, 5], [98, 6, 2]]) stem(x, w, o, STEM, 1);
    const q = live * 0.09 * sin(t * 1.3); for (const [x, y, a, l, k] of [[58.5, 14, 0.35, 15, 4], [58.5, 14, 0.95, 12, 4], [25, 31, 0.5, 13, 3], [79, 40, 2.5, 13, 5]]) leaf(b, x + sw(k) * 0.6, y, a + q, l, LEAF);
    b.motes([[36, 45, 0.9], [44, 27, 0.7], [69, 50, 0.9], [66, 30, 0.6], [31, 56, 0.7], [47, 57, 0.6]], '#ffe27a', t, live);
  },
  qianshi(b, t, live) {
    // a paper umbrella that somebody left behind with a lamp under it, and the rain
    const { ctx } = b;
    b.sky(); b.air(54, 42, 52, 38, '#ff9a5a', 0.55); b.air(56, 48, 26, 20, '#ffe0a0', 0.8);
    for (const [x, y, l] of [[18, 6, 11], [27, 27, 8], [36, 1, 9], [72, 0, 9], [82, 14, 12], [95, 32, 9], [7, 38, 9], [60, 4, 7], [78, 44, 8], [20, 44, 9]]) { const f = live ? (t * 24 + y * 7) % 78 - 12 : y, g = ctx.createLinearGradient(0, f, 0, f + l); g.addColorStop(0, '#b9c8ff00'); g.addColorStop(1, '#d6e0ff'); ctx.strokeStyle = g; ctx.globalAlpha = 0.8; ctx.lineWidth = b.small ? 1.4 : 0.9; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, f); ctx.lineTo(x, f + l); ctx.stroke(); } ctx.globalAlpha = 1;
    b.air(52, 60, 48, 6, '#ffb070', 0.75);
    [[30, 58, 58.6, '#ffd8a0', 0.8], [44, 74, 62, '#ff9a78', 0.6], [34, 50, 65.4, '#c78ae0', 0.5]].forEach(([x0, x1, y, c, o], i) => { const s = live * 1.6 * sin(t * 1.3 + i * 2); ctx.globalAlpha = o; b.cord(line(x0 + s, y, x1 + s, y), 1.3, c); }); ctx.globalAlpha = 1;
    ctx.save(); ctx.translate(49, 34); ctx.rotate(-0.597); ctx.scale(0.94, 0.94); umbrella(b); ctx.restore();
  },
  zongmen(b, t, live) {
    // the hour when it is blue, steps up to a gate with light in it; somebody has left the broom
    const { ctx } = b, on = 1 + live * 0.12 * sin(t * 0.6);
    b.sky(); hills(b, [-10, 34, 8, 24, 20, 32, 34, 22, 66, 25, 82, 33, 94, 22, 110, 30], 46, '#5a5fc0', 0.7); b.air(50, 30, 62, 18, '#ffb48a', 0.7 * on);
    b.motes([[18, 9, 0.5], [83, 7, 0.5], [77, 15, 0.4], [24, 16, 0.4]], '#dfe6ff', t, live);
    b.air(50, 28, 24 * on, 26 * on, '#ffe9b0', 1); gate(b);
    for (let y = 61.4, w = 55; y < 82; y += 5.6, w += 7) b.silk((c) => c.rect(50 - w, y, w * 2, 4.6), ['#2a2c6c', '#6a4f90', '#d89a8a', '#6a4f90', '#2a2c6c'], [50 - w, 0, 50 + w, 0], { gap: 60, alpha: 0.62 - (y - 61) * 0.02, rimmed: 0.2 });
    b.air(50, 42, 30, 9, '#ffe6a8', 0.6 * on);
    if (!b.small) { ctx.save(); ctx.translate(78, 57); ctx.rotate(0.24); ctx.scale(0.85, 0.85); broom(b); ctx.restore(); }
  },
  dujie(b, t, live) {
    // the dark sky torn from top to bottom, and the light that was behind it
    const { ctx } = b, o = 1 + live * 0.3 * sin(t * 1.1), g = ctx.createLinearGradient(0, 0, 0, 80), mid = [[47, -6], [42, 9], [50.6, 12.6], [43, 27], [55, 31], [48, 46], [60, 50.4], [54, 68], [60, 90]], wide = [0.5, 0.8, 1.2, 1.4, 2, 2, 2.8, 2.8, 3.6];
    b.sky(); g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#fff6d8'); g.addColorStop(1, '#ffd08a'); ctx.fillStyle = g; ctx.fillRect(18, -8, 60, 100);
    const half = (s, x) => (c) => { c.moveTo(x, -8); mid.forEach(([a, y], i) => c.lineTo(a + s * wide[i] * o, y)); c.lineTo(x, 90); c.closePath(); };
    b.silk(half(-1, -30), ['#0d0c24', '#1a1650', '#33227a', '#5f3498', '#d070a0'], [4, 24, 53, 38], { gap: 3.6, angle: 0.16, rimmed: 0.7, rim: '#ffe0b0', dx: -0.8 }); b.silk(half(1, 130), ['#0b0a20', '#171446', '#2c1f6c', '#553090', '#d070a0'], [98, 44, 50, 30], { gap: 3.6, angle: -0.12, rimmed: 0.7, rim: '#ffe0b0', dx: 0.8 });
    b.air(49, 34, 30, 50, '#ffd08a', 0.4);
    // a branch of it, and the clouds it comes out of
    ctx.strokeStyle = '#fff3cf'; ctx.lineJoin = 'miter'; ctx.lineWidth = b.small ? 1.4 : 1; ctx.globalAlpha = 0.9; ctx.beginPath(); for (const p of [[54, 31.4, 63, 38, 60.4, 43, 70, 51], [43, 27, 34, 33, 36.6, 37, 29, 44]]) line(...p)(ctx); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.save(); ctx.scale(1, -1); b.dim = true; bank(b, live, t, 1, -26, 118, -8, ['#5a4498', '#261f5a'], 0.96); bank(b, live, t, 3, -18, 126, -1, ['#2f2768', '#0f0d28']); b.dim = false; ctx.restore();
    b.motes([[27, 56, 0.6], [75, 62, 0.7], [37, 50, 0.5], [73, 30, 0.5]], '#ffd890', t, live);
  },
  mijing(b, t, live) {
    // a round door that stands in still water: one sky in it, another in the water
    const { ctx } = b, w = (k) => live * 1.6 * sin(t * 0.8 + k);
    b.sky(); hills(b, [-10, 40, 6, 33, 18, 38, 30, 34, 70, 36, 84, 29, 96, 37, 110, 33], 48, '#7a4ac0', 0.6); b.air(50, 43, 80, 8, '#ffc0e0', 0.6);
    b.air(50, 25, 46, 42, '#8fffe0', 0.55); ctx.save(); ctx.translate(50, 25.4); door(b, 0); ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.rect(-20, 45, 140, 50); ctx.clip(); const g = ctx.createLinearGradient(0, 45, 0, 78); for (const [q, c] of [[0, '#5a4ab0'], [0.4, '#2a2f86'], [1, '#121a4a']]) g.addColorStop(q, c); ctx.fillStyle = g; ctx.fillRect(-20, 45, 140, 50);
    ctx.globalAlpha = 0.85; ctx.translate(50 + w(0) * 0.3, 64.6); ctx.scale(1, -1); door(b, 1); ctx.restore(); ctx.globalAlpha = 1;
    const f = ctx.createLinearGradient(0, 50, 0, 72); f.addColorStop(0, '#1a205a00'); f.addColorStop(1, '#141a4e'); ctx.fillStyle = f; ctx.fillRect(-20, 50, 140, 50);
    for (const [y, x0, x1] of [[49.5, 24, 42], [53.4, 56, 78], [57.2, 26, 50]]) { const s = w(y); b.cord(line(x0 + s, y, x1 + s * 0.6, y), 1.2, '#2f3690'); }
    b.air(50, 45, 40, 2.4, '#d8fff0', 0.9); b.cord(line(-20, 45, 120, 45), 1, '#a8f0e0'); b.motes([[20, 16, 0.6], [26, 31, 0.5], [79, 20, 0.7], [76, 36, 0.5]], '#fff0c8', t, live);
  },
  dock(b, t, live) {
    // a heavy craft on the wet ground of a port, from behind: its two engines, and the light of the city round it
    const { ctx: screen } = b, g = 1 + live * 0.05 * sin(t * 0.7), K = 0.29, X = 51, Y = 30, at = ([x, y]) => [X + x * K, Y + y * K];
    once(b, 'dock', (ctx) => {
    b.sky(); b.air(8, 40, 54, 26, '#ff4fa8', 0.5); b.air(94, 40, 56, 28, '#2fc4ec', 0.5);
    if (!b.small) { for (const [v, x, k] of [[0, -24, 0.42], [1, -4, 0.36], [2, 14, 0.4], [1, 34, 0.33], [0, 54, 0.38], [1, 72, 0.32], [2, 88, 0.42], [0, 108, 0.38]]) { ctx.save(); ctx.translate(x, 51 - 130 * k); ctx.scale(k, k); tower(b, v, ['#1a2156', '#141a48'], 0.24); ctx.restore(); } for (const [x, y, h, c] of [[2, 13, 10, '#ff9ad0'], [99, 11, 11, '#9feaff']]) { b.air(x, y, 9, 13, c, 0.6); ctx.fillStyle = c; ctx.fillRect(x - 0.7, y - h / 2, 1.4, h); } ctx.save(); ctx.translate(-16, 6); ctx.scale(0.66, 0.31); gantry(b, '#070b22'); ctx.restore(); }
    for (const [x, n, e, q] of b.small ? [[-20, 4, 0, 1], [82, 4, 0, 3]] : [[-24, 5, 0, 1], [4.4, 5, 1, 4], [11.4, 5, 1, 2], [-3, 3, 1, 0], [21.6, 3, 0, 3], [51.6, 3, 0, 0], [84, 5, 1, 1], [91, 5, 1, 3], [98, 5, 0, 2]]) for (let i = 0; i < n; i++) { ctx.save(); ctx.translate(x, 51 - 6.4 * (i + 1)); ctx.scale(0.47, 0.455); crate(b, PAINT[(q * 2 + i * 3 + ((i * q) & 1)) % 5], !!e); ctx.restore(); ctx.fillStyle = x < 50 ? '#ff62b0' : '#4ad4f2'; ctx.globalAlpha = i === n - 1 ? 0.6 : 0; ctx.fillRect(x, 51 - 6.4 * n, e ? 6.6 : 28.2, 0.6); ctx.globalAlpha = 1; }
    if (!b.small) { b.cord(line(29, 13, 27, 18.4), 0.6, '#5a68a0'); b.cord(line(37, 13, 39, 18.4), 0.6, '#5a68a0'); ctx.save(); ctx.translate(19, 18.4); ctx.scale(0.47, 0.455); crate(b, '#2c8488'); ctx.restore(); }
    const f = ctx.createLinearGradient(0, 51, 0, 80); f.addColorStop(0, '#1b2358'); f.addColorStop(1, '#060917'); ctx.fillStyle = f; ctx.fillRect(-90, 51, 280, 40); b.air(3, 58, 6, 12, '#ff5fb0', 0.6); b.air(100, 58, 6, 13, '#36c6ea', 0.6);
    b.air(X - 3, Y + SHIP.ground * K + 1, 38, 4, '#02040c', 0.9); ctx.save(); ctx.translate(X, Y); ctx.scale(K, K); drawShip(ctx, steel([8, 11, 26], [92, 104, 150]), b.small); drawRim(ctx, [['#ff62b0', -1], ['#4ad4f2', 1]], 3); ctx.restore();
    });
    for (const e of SHIP.engines) { const [x, y] = at(e), r = 17 * K; b.air(x, y, r * 2.7 * g, r * 2.7 * g, '#4fbcff', 0.95); screen.fillStyle = '#a8e2ff'; screen.beginPath(); screen.ellipse(x, y, e[2] * K, r, 0, 0, TAU); screen.fill(); b.air(x, y, r, r, '#ffffff', 1); b.air(x, 59, 6, 12, '#5fc8ff', 0.75); }
    SHIP.tips.forEach((e, i) => b.air(...at(e), 3.4, 3.4, i ? '#4aff90' : '#ff4a4a', 1)); b.air(...at(SHIP.bridge), 4.4, 1.5, '#9feaff', 0.95); b.air(50, 54, 40, 4, '#6fd0ff', 0.4);
  },
  train(b, t, live) {
    // one carriage going by at dusk: lit windows, and their light on the rails
    const { ctx } = b, s = (t * 3) % 34;
    b.sky(); b.air(26, 12, 60, 12, '#ffb070', 0.6); hills(b, [-20, 12, 6, 6, 28, 12, 52, 5, 78, 12, 104, 6, 120, 10], 30, '#5a5a8c', 0.9);
    b.silk((c) => c.rect(-24, 12, 148, 31), ['#3f8058', '#245c3c', '#14382a'], [0, 12, 0, 43], { gap: 3.6, weave: 0.2 }); b.cord(line(-24, 13.6, 124, 13.6), 1.8);
    for (let x = -68 + s; x < 124; x += 34) { b.air(x + 15, 23, 17, 12, '#ffd684', 0.6); b.silk((c) => c.roundRect(x + 4, 17.5, 22, 12.4, 2.4), ['#fff0b0', '#ffc850'], [0, 17, 0, 30], { gap: 3.2, weave: 0.16 }); b.cord(line(x + 15, 17.5, x + 15, 29.9), 1.4, '#245c3c'); }
    b.cord(line(-24, 35.5, 124, 35.5), 3, b.G); b.air(50, 51, 90, 9, '#ffc870', 0.45); b.cord(line(-24, 49, 124, 49), 1.6); b.cord(line(-24, 56, 124, 56), 2.2);
    for (let x = -68 + s; x < 124; x += 34) for (const [y, o] of [[49, 0.95], [56, 0.7]]) { ctx.globalAlpha = o; b.cord(line(x + 6, y, x + 24, y), 2, b.G); } ctx.globalAlpha = 1;
  },
  metro(b, t, live) {
    // the mouth of a tunnel, and a lit train in it
    const { ctx } = b, k = 1 + live * 0.06 * sin(t * 0.7), arch = (r, h) => (c) => { c.moveTo(50 - r, 58); c.lineTo(50 - r, h + r); c.arc(50, h + r, r, Math.PI, TAU); c.lineTo(50 + r, 58); };
    b.sky(); b.air(50, 40, 60, 40, '#2f8fb8', 0.45); for (const [r, a] of [[52, 0.22], [43, 0.4]]) { ctx.globalAlpha = a; b.cord(arch(r, -9 + (52 - r) * 0.6), 2, '#52b8e0'); ctx.globalAlpha = 1; }
        b.cord(arch(33, 4), 2.2, b.T); ctx.globalAlpha = 0.85; b.cord(arch(27.5, 9), 2, b.C); ctx.globalAlpha = 1;
    b.cord((c) => c.arc(50, 37, 30.2, Math.PI * 1.22, Math.PI * 1.44), 2, b.A);
    b.glow(50, 41, 25, b.G, 0.55 + live * 0.12 * sin(t * 1.4));
    ctx.save(); ctx.translate(50, 56); ctx.scale(k, k); ctx.translate(-50, -56);
    b.cloth((c) => c.roundRect(34, 20, 32, 36, [11, 11, 3, 3]), b.C, { gap: 3.4 });
    b.cloth((c) => c.roundRect(38.5, 25, 23, 14, [6, 6, 2, 2]), b.G, { gap: 3 });
    for (const x of [40, 60]) b.bead(x, 47.5, 3, 'white');
    ctx.restore(); b.air(50, 59, 46, 6, '#ffe1aa', 0.6); b.cord(line(-24, 58, 124, 58), 2.2);
  },
  walk(b, t, live) {
    // one street lamp, the leaves in its light, and what it leaves on the ground
    const { ctx } = b, lit = b.look.lit[b.G], g = ctx.createLinearGradient(0, 11, 0, 53);
    b.sky(); if (!b.small) { for (const [x, y] of [[4, 26], [10, 34], [92, 22], [98, 30], [106, 24], [-10, 30]]) b.silk((c) => c.rect(x, y, 2.4, 3.6), ['#ffd890', '#c08a40'], [0, y, 0, y + 4], { gap: 60, alpha: 0.4, rimmed: 0 }); once(b, 'walk', (c) => { for (const [x, y, k] of [[70, -10, 0.42], [-14, -14, 0.5]]) { c.save(); c.translate(x, y); c.scale(k, k); crown(b); c.restore(); } }, live * 0.5 * sin(t * 0.5)); }
    b.air(60, 12, 46, 40, '#ffca55', 0.5); g.addColorStop(0, `${lit}a0`); g.addColorStop(1, `${lit}14`); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(56, 11); ctx.lineTo(65, 11); ctx.lineTo(84, 53); ctx.lineTo(37, 53); ctx.closePath(); ctx.fill();
    b.air(60, 54, 44, 9, '#ffca55', 0.7); b.silk(ellipse(60.5, 53, 21.5, 4.6), ['#fff0b0', '#f0b440'], [40, 0, 80, 0], { gap: 2.6, weave: 0.16 }); for (const [x, w, y] of [[46, 26, 60], [54, 18, 64]]) { ctx.globalAlpha = 0.5; b.cord(line(x, y, x + w, y), 1, '#ffca55'); ctx.globalAlpha = 1; }
    b.cord((c) => { c.moveTo(33, 58); c.lineTo(33, 22); c.bezierCurveTo(33, 9, 42, 5.4, 55, 7.6); }, 3); b.air(60.5, 11, 12, 10, '#fff0b8', 1);
    ctx.save(); ctx.translate(60.5, 9.4); ctx.rotate(0.1); b.cloth((c) => c.ellipse(0, 0, 8, 3.1, 0, 0, TAU), b.G, { gap: 60 }); ctx.restore();
  },
  jianghu(b, t, live) {
    // first light on a river, bamboo, mist, and the hat of somebody who doesn't look up
    const { ctx } = b, sway = (k) => live * 2.2 * sin(t * 0.9 + k), dip = live * 0.035 * sin(t * 0.7);
    b.sky(); moon(b, 38, 27, 9, ['#fffdf0', '#ffd8a0'], '#fff0c0');
    hills(b, [-10, 34, 8, 27, 22, 36, 38, 31, 56, 38, 74, 24, 88, 33, 110, 28], 56, '#3f9aa0', 0.7); b.air(40, 45, 70, 9, '#fff4d8', 0.8);
    hills(b, [-10, 46, 12, 42, 34, 49, 60, 45, 84, 42, 110, 48], 70, '#2f7f86', 0.55); b.air(30, 55, 60, 8, '#fff0d8', 0.75);
    for (const [x, w, k] of b.small ? [[24, 5, 0]] : [[17, 2.8, 1], [25, 4.4, 0]]) { const s = sway(k);
      b.silk((c) => { c.moveTo(x - w / 2, 90); c.quadraticCurveTo(x - w / 2, 30, x - w / 2 + s, -6); c.lineTo(x + w / 2 + s, -6); c.quadraticCurveTo(x + w / 2, 30, x + w / 2, 90); c.closePath(); }, ['#0f5a58', '#2f8f78', '#a8dca0'], [x - w / 2, 0, x + w / 2, 0], { gap: 60, rimmed: 0, alpha: k ? 0.7 : 1 });
      for (const y of [9, 26, 43, 60]) b.cord(line(x - w * 0.72 + s * (1 - y / 60), y, x + w * 0.72 + s * (1 - y / 60), y), 1.2, '#17605a');
      if (k === 0) for (const [y, a, l] of [[10, 0.5, 15], [26, 0.95, 12], [10, 2.7, 11]]) leaf(b, x + s * (1 - y / 60), y, a + s * 0.03, l, ['#17605a', '#7fd0a0']); }
    b.silk((c) => { c.moveTo(48, 31); c.quadraticCurveTo(41, 46, 38, 84); c.lineTo(86, 84); c.quadraticCurveTo(80, 46, 73, 31); c.closePath(); }, ['#1d3f66', '#2a6f86', '#8fc0b0'], [60, 30, 58, 74], { gap: 3.6, angle: 1.45, rim: '#ffe9c0', rimmed: 0.6 });
    ctx.save(); ctx.translate(60.5, 29); ctx.rotate(-0.07 + dip);
    b.silk((c) => { c.moveTo(-26, 5); c.quadraticCurveTo(-9, -6, 0, -19); c.quadraticCurveTo(9, -6, 26, 5); c.quadraticCurveTo(0, 14, -26, 5); }, ['#fff0b0', '#e8a04a', '#8a4a4a'], [-20, -10, 16, 8], { gap: 3.2, angle: 0.02, rim: '#fffbe0', rimmed: 0.7 });
    if (!b.small) for (const [r, y] of [[9, -8], [17, 0.5]]) { ctx.globalAlpha = 0.6; b.cord((c) => { c.moveTo(-r, y); c.quadraticCurveTo(0, y + 5.4, r, y); }, 0.9, '#9a5a3a'); ctx.globalAlpha = 1; }
    b.bead(0, -19.4, 2.2, '#d5342f'); ctx.restore();
    b.motes([[33, 14, 0.5], [46, 9, 0.5], [83, 16, 0.5]], '#fff6d0', t, live);
    for (const [x, y, r, a] of [[26, 57, 34, 0.95], [72, 63, 40, 0.9], [44, 70, 60, 0.95]]) b.air(x + live * 3 * sin(t * 0.4 + y), y, r, 7, '#fff6e6', a);
  },
};

/** One's own mood: three cords of its strand on a thread. */
function own(b, t, live, values) {
  const { ctx, look, small } = b, s = small ? 0.95 : 0.8;
  [[30, 0], [50, 1], [70, 2]].forEach(([x, i]) => {
    const v = values[i * 5] ?? 0, a = live * 0.09 * sin(t * 1.5 - i * 0.7), drop = 11 + 5 * (1 - v / 63);
    ctx.save(); ctx.translate(x, 8); ctx.rotate(a);
    b.cord(line(0, 0, 0, drop + 37 * s), 1.9);
    [(v >> 4) & 3, (v >> 2) & 3, v & 3].forEach((l, j) => { ctx.save(); ctx.translate(0, drop + j * 16 * s); ctx.scale(s * 0.8, s * 0.8); drawKnot(ctx, l, look.pieces, 0); ctx.restore(); });
    ctx.restore();
  });
  b.cord(line(14, 8, 86, 8), 2.6);
}

const hasPicture = (id) => Object.hasOwn(PICTURES, id);

/**
 * @param {HTMLCanvasElement} canvas @param {string} id @param {object} look the window's colours (dye, lit, deep, cord, ply, wool, woolDeep, cloth, clothDeep, shine, ground)
 * @param {{w: number, h: number, t?: number, live?: number, values?: number[], whole?: boolean}} o w × h in points; a square (or anything narrow) shows the middle; whole: the picture is the ground of its card, its name stands on it
 */
function drawPicture(canvas, id, look, { w, h, t = 0, live = 0, values = [], whole = false }) {
  const dpr = Math.min(3, globalThis.devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const ctx = canvas.getContext('2d'), s = whole ? H / 79.3 : Math.min(H / BOARD.h, W / 60);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.setTransform(s, 0, 0, s, W / 2 - 50 * s, whole ? 0 : H / 2 - 30 * s);
  ctx.globalAlpha = 1;
  const b = new Brush(ctx, look, h < 34);
  if (hasPicture(id)) PICTURES[id](b, t, live); else own(b, t, live, values);
  if (whole) { const c = look.sky.at(-1)[1], g = ctx.createLinearGradient(0, 54, 0, 80); for (const [o, a] of [[0, '00'], [0.35, 'a8'], [1, 'cc']]) g.addColorStop(o, c + a); ctx.fillStyle = g; ctx.fillRect(-90, 54, 280, 60); } // calm behind the name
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
      it.t += dt * it.live * (it.look.whole ? 0.5 : 1); // the painted ones are slower
      moving = true;
      // the small one in the header only breathes: ten pictures a second, unless it is touched
      if (it.to >= 1 || !it.half) this.quick = true; else if ((it.lazy += dt) < 0.095) continue;
      it.lazy = 0;
      drawPicture(canvas, it.id, it.look, it);
    }
    return moving;
  }
}

return { BOARD, SAYS, STEPS, PIECES, drawPiece, hasPicture, drawPicture, Pictures };
})();
