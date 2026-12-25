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
  aurora: { group: 'far', top: '#050914', ground: '#07151a', ink: '#e9f8f1', air: '#2bd08c', lamp: '#8a63f2', dye: ['#b57df2', '#3fc4b4', '#adf2b4', '#5c7fe0'], move: { wind: 1.2, weight: 0.5, pace: 0.6 }, cords: false },
  sea: { group: 'far', top: '#092231', ground: '#020a14', ink: '#deeef6', air: '#1f6a94', lamp: '#a8e0f4', dye: ['#6b93b4', '#2ea2c8', '#d2eef4', '#437a8c'], move: { wind: 0.7, weight: 0.38, pace: 0.4 }, cords: false },
  xianxia: { group: 'east', top: '#241a4c', mid: '#4c2050', ground: '#2a1238', ink: '#fbeee6', air: '#d8607a', lamp: '#ffc48a', dye: ['#ee5a44', '#8f9fe0', '#ffc878', '#c080b8'], move: { wind: 0.7, weight: 0.6, pace: 0.4 } },
  immortals: { group: 'east', top: '#0b3560', mid: '#12605f', ground: '#0a2f42', ink: '#f3faf0', air: '#63d3b4', lamp: '#ffe9b0', dye: ['#a5cbef', '#5fcdb2', '#f6d98c', '#a98be0'], move: { wind: 0.7, weight: 0.55, pace: 0.4 } },
  yunhai: { group: 'east', top: '#14235e', mid: '#33448c', ground: '#30295f', ink: '#f2f3ff', air: '#b4b8ff', lamp: '#e6ecff', dye: ['#f08fae', '#8fb0ff', '#f4d9a0', '#b49cf0'], move: { wind: 0.55, weight: 0.6, pace: 0.4 } },
  zhulin: { group: 'east', top: '#073a3a', mid: '#0f4f45', ground: '#062420', ink: '#ecfaee', air: '#5fd8b0', lamp: '#d8ffe4', dye: ['#ffd976', '#4fbfa8', '#e8f2a0', '#8fdc8a'], move: { wind: 0.5, weight: 1, pace: 0.7 } },
  qianshi: { group: 'east', top: '#1e1a4e', mid: '#46265f', ground: '#231636', ink: '#faf0ee', air: '#9a7ad0', lamp: '#ffb880', dye: ['#ff7a5c', '#94a8ee', '#ffd09a', '#b98ad0'], move: { wind: 0.45, weight: 1.1, pace: 0.6 } },
  zongmen: { group: 'east', top: '#172a6a', mid: '#443a80', ground: '#2c1f4c', ink: '#fbf2ea', air: '#e08a96', lamp: '#ffd596', dye: ['#f0644e', '#8f9ff0', '#ffd080', '#b08ac8'], move: { wind: 0.4, weight: 1.2, pace: 0.8 } },
  dujie: { group: 'east', top: '#1c1948', mid: '#2e1f52', ground: '#0c0b1c', ink: '#f4f1fb', air: '#6a4fb0', lamp: '#ffe4b0', dye: ['#b48cf0', '#7088e0', '#ffdc8a', '#d0709c'], move: { wind: 0.8, weight: 1.2, pace: 0.8 } },
  mijing: { group: 'east', top: '#33206c', mid: '#5a2c70', ground: '#141f52', ink: '#f3f3fb', air: '#6fd8c4', lamp: '#d8ffe8', dye: ['#f07fae', '#55cfc0', '#f8ecac', '#a58cf0'], move: { wind: 0.35, weight: 0.45, pace: 0.4 } },
  dock: { group: 'place', top: '#0d1534', mid: '#1b1a48', ground: '#080b1c', ink: '#eef2ff', air: '#3a5fc8', lamp: '#ffb860', dye: ['#ff62b0', '#36c6ea', '#ffc070', '#8d9cc6'], move: { wind: 0.3, weight: 1.6, pace: 0.8 }, cords: false },
  train: { group: 'place', top: '#34406a', ground: '#12301f', ink: '#f7f2de', air: '#cf8650', lamp: '#ffd684', dye: ['#de7444', '#86a8c2', '#f2ca3e', '#549f69'], move: { wind: 0.6, weight: 1.3, pace: 1.5 }, cords: false },
  metro: { group: 'place', top: '#13242f', ground: '#081720', ink: '#e8f3f8', air: '#3a90b6', lamp: '#ffe1aa', dye: ['#ff668f', '#52b8e0', '#ffd68c', '#b6c9d6'], move: { wind: 0.7, weight: 1.35, pace: 1.6 }, cords: false },
  walk: { group: 'place', top: '#14202f', ground: '#070d13', ink: '#f4f3e4', air: '#4c8a50', lamp: '#ffca55', dye: ['#c4a074', '#4d88a6', '#ffcd58', '#6cab58'], move: { wind: 1, weight: 1.1, pace: 0.9 }, cords: false },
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
  sea: [[0, '#0b2f44'], [0.4, '#061c2b'], [1, '#01060c']],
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
    id: key, key, dark, top: w.top, head: w.top, mid: w.mid || null, ground: w.ground, floor, raised, press, ink, air: w.air, lamp: w.lamp, sky: SKIES[key] || [[0, w.top], [1, w.ground]], whole: !!SKIES[key], move: { weight: 1, wind: 1, pace: 1, ...w.move }, cords: w.cords !== false && w.group !== 'east',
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
    this.veil = [L(40, { n: 13, heavy: 0.3, flutter: 0.72, waves: 1.3, quick: 0.72, firm: 11, k: 3.1 }), L(27, { n: 11, heavy: 0.42, flutter: 0.66, waves: 1.15, quick: 0.78, firm: 11, k: 4.4 })];
    this.front = L(21.9, { n: 7, heavy: 2.6, flutter: 0.1, waves: 0.8, quick: 0.8, firm: 24, k: 5.2 });
    this.back = L(25.5, { n: 10, heavy: 0.95, flutter: 0.4, waves: 1.1, quick: 0.74, firm: 16, k: 5.9 });
    this.sleeve = L(28, { n: 11, heavy: 0.36, flutter: 0.62, waves: 1.15, quick: 0.86, firm: 12, k: 6.7 });
    this.cuff = L(14, { n: 7, heavy: 2.1, flutter: 0.34, waves: 0.8, quick: 0.95, firm: 8, k: 7.7 });
    this.hair = [L(29, { n: 12, heavy: 0.24, flutter: 0.56, waves: 1.2, quick: 0.95, firm: 17, k: 8.8 }), L(21, { n: 9, heavy: 0.34, flutter: 0.52, waves: 1.15, quick: 1.05, firm: 14, k: 9.6 }), L(16, { n: 8, heavy: 0.2, flutter: 0.7, waves: 1.2, quick: 1.2, firm: 11, k: 10.9 })];
    this.ribbon = [L(22, { n: 10, heavy: 0.08, flutter: 0.8, waves: 1.4, quick: 1.25, firm: 9, k: 11.5 }), L(17, { n: 9, heavy: 0.12, flutter: 0.85, waves: 1.3, quick: 1.35, firm: 9, k: 12.8 })];
    this.sash = [L(17, { n: 8, heavy: 0.55, flutter: 0.55, waves: 1.1, quick: 1.05, firm: 9, k: 13.3 }), L(13, { n: 7, heavy: 0.6, flutter: 0.6, waves: 1, quick: 1.15, firm: 9, k: 14.6 })];
    this.train = L(20, { n: 11, heavy: 0.17, flutter: 0.5, waves: 1.1, quick: 0.72, firm: 13, k: 16.1 });
    this.all = [...this.scarf, ...this.veil, this.front, this.back, this.sleeve, this.cuff, ...this.hair, ...this.ribbon, ...this.sash, this.train];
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
    for (const l of this.all) l.step(dt, t + k, x, y, l === this.front ? PI / 2 - 0.13 + lean : l === this.back ? PI / 2 + 0.3 + lean : l === this.sleeve ? PI - 0.62 + lean : l === this.cuff ? PI / 2 + 0.05 : l === this.hair[0] || l === this.hair[1] ? PI / 2 + 0.5 : l === this.train ? PI - 0.75 : null);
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
    on(this.scarf[0], -0.9, -32.1); on(this.scarf[1], -1.7, -23.9); on(this.veil[0], -1.5, -26.4); on(this.veil[1], -1.7, -24.6); on(this.front, 2.5, -24.2); on(this.back, -1.9, -24.2);
    on(this.sleeve, -0.8, -30.2); this.cuff.lay(...this.hand()); on(this.hair[0], -0.9, -37.6); on(this.hair[1], -0.6, -36.6); on(this.hair[2], -1.4, -38.4); on(this.ribbon[0], -1.6, -40.8); on(this.ribbon[1], -1.4, -40.4); on(this.sash[0], -0.6, -23.8); on(this.sash[1], 0.6, -23.7);
    // the robe falls to the blade: its front to where she stands, its back a little behind; what the air does to it is felt between, and along the blade
    const c = cos(this.tilt), s = sin(this.tilt), to = (l, x, y) => { const X = x * c - y * s - l.x[l.n], Y = x * s + y * c - l.y[l.n]; for (let j = 1; j <= l.n; j++) { const e = (j / l.n) ** 1.4; l.x[j] += X * e; l.y[j] += Y * e; } };
    to(this.front, 4.4 + 0.5 * drift(this.t * 0.5, this.k + 2), 0.1); to(this.back, -8.4 + 1.3 * drift(this.t * 0.42, this.k + 6), 0.3); const { back } = this, m = Math.round(back.n * 0.6); this.train.lay(back.x[m] + 2.2, back.y[m] + 1);
  }

  /** @param {CanvasRenderingContext2D} c with the feet at (0, 0) @param {boolean} small only what can be seen when it is small */
  draw(c, small = false) {
    const { front, back } = this, was = c.globalAlpha, fill = (style, path, a = 1) => { c.globalAlpha = was * a; c.fillStyle = style; c.beginPath(); path(); c.closePath(); c.fill(); }, length = (l, style, wide, up = 0.5, a = 1, curl = 0, round = 0) => fill(style, () => { const [p, q] = sides(l, wide, up, curl, this.t), n = l.n, e = round / (l.long / n), dx = (l.x[n] - l.x[n - 1]) * e, dy = (l.y[n] - l.y[n - 1]) * e; through(c, p, true); if (round) c.bezierCurveTo(p.at(-2) + dx * 0.7, p.at(-1) + dy * 0.7, q[0] + dx * 1.6, q[1] + dy * 1.6, q[0], q[1]); through(c, q); }, a), body = (f) => { c.save(); c.rotate(this.lean); f(); c.restore(); };
    c.lineCap = c.lineJoin = 'round';
    const scarf = (i) => { const l = this.scarf[i]; length(l, along(c, l, ['#e2604a', '#f0826a', '#ffc79a', '#ffe3a600']), (s) => (small ? 2.4 : 1.8) * (0.6 + 0.55 * sin(PI * Math.min(1, s * 1.1)) + 0.16 * sin(s * 7 + this.t * 0.4 + i)), 0.5, 0.95); };
    // the sword
    c.save(); c.rotate(this.tilt); c.globalAlpha = was;
    c.fillStyle = shade(c, -17, 0, 36, 0, ['#9fd8e6', '#ffffff', '#fff3c4']); c.beginPath(); c.moveTo(-17, -1.1); c.lineTo(27, -0.8); c.lineTo(36, 0.3); c.lineTo(27, 1.2); c.lineTo(-17, 1.2); c.closePath(); c.fill();
    if (!small) { c.strokeStyle = '#5a9db8'; c.lineWidth = 0.3; c.globalAlpha = was * 0.7; c.beginPath(); c.moveTo(-16, 0.1); c.lineTo(33, 0.3); c.stroke(); c.globalAlpha = was; }
    for (const [w, k, x0, y0, x1, y1] of [[1.9, '#ffd98a', -17, -2.6, -17, 2.8], [1.9, '#2f7f86', -18.6, 0, -24.6, 0.2]]) { c.strokeStyle = k; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
    c.restore(); c.globalAlpha = was;
    // the thin outer robe
    length(this.veil[0], along(c, this.veil[0], ['#8fe0cd', '#7f9fe6', '#b48fe650']), (s) => 5 + 13 * s * (1 - s ** 2.2) * 1.5 - 2.2 * s ** 4, 0.4, 0.8, 0.35, 2.4);
    length(this.veil[1], along(c, this.veil[1], ['#a5ead8', '#86b4ea', '#9d8fe6a0']), (s) => 5.5 + 12 * s * (1 - s ** 2.4) * 1.5 - 2.6 * s ** 4, 0.45, 0.8, 0.35, 2.4);
    // a part of it that the wind carries back over the blade and the hilt
    length(this.train, along(c, this.train, ['#d3efe9', '#a6d6de', '#7fb4d8', '#8fa6e2b0']), (s) => 4.6 + 5.4 * sin(PI * Math.min(1, s * 0.95)) * (1 - s * 0.45) - 2.6 * s ** 4, 0.42, 1, 0.3, 2.2); if (!small) for (const f of [0.4, -0.3]) { const [p] = sides(this.train, (s) => f * (4.6 + 5.4 * sin(PI * Math.min(1, s * 0.95)) * (1 - s * 0.45) - 2.6 * s ** 4), 0.42, 0.3, this.t); c.globalAlpha = was * 0.4; c.strokeStyle = '#4f8fb8'; c.lineWidth = 0.4; c.beginPath(); through(c, p.slice(4, -2), true); c.stroke(); c.globalAlpha = was; }
    // the robe: from the waist down between its front and its back, over a knee that gives a little, down to the blade where she stands; its hem lies there in folds
    const between = (f, s) => { const a = s * front.n, b = s * back.n, i = Math.min(front.n - 1, Math.floor(a)), j = Math.min(back.n - 1, Math.floor(b)), p = a - i, q = b - j, X = front.x[i] + (front.x[i + 1] - front.x[i]) * p, Y = front.y[i] + (front.y[i + 1] - front.y[i]) * p, U = back.x[j] + (back.x[j + 1] - back.x[j]) * q, V = back.y[j] + (back.y[j + 1] - back.y[j]) * q, fold = s * s * f * (1 - f) * 4, knee = 1.5 * Math.exp(-(((s - 0.46) / 0.24) ** 2)) * (1 - f) ** 1.6, lie = Math.max(0, (s - 0.8) / 0.2) ** 2; return [X + (U - X) * f + knee + (0.6 * (1 - 2 * f) + 0.5 * sin(f * 13 + this.t * 0.4)) * lie + fold * 0.4 * sin(f * 9 + this.t * 0.4), Y + (V - Y) * f + (0.35 + 0.62 * sin(f * 15.5 - this.t * 0.45) * sin(PI * Math.min(1, f * 1.15 + 0.08))) * lie]; };
    const edge = (f) => { const out = []; for (let i = 0; i <= 8; i++) out.push(...between(f, i / 8)); return out; }, hem = []; for (let i = 0; i <= 18; i++) hem.push(...between(i / 18, 1));
    const up = edge(1), rev = []; for (let i = up.length - 2; i >= 0; i -= 2) rev.push(up[i], up[i + 1]);
    const [wx, wy] = this.at(0, -24), [fx, fy] = between(0.35, 1);
    fill(shade(c, wx, wy, fx, fy, ['#ffffff', '#dcf5ec', '#86c9d4']), () => { through(c, edge(0), true); through(c, hem); through(c, rev); });
    body(() => fill(shade(c, 0, -33, 0, -23.6, ['#ffffff', '#f4fff9']), () => { c.moveTo(1.9, -33); c.bezierCurveTo(3.6, -32, 3.9, -30, 3.5, -27.6); c.bezierCurveTo(3.2, -26, 2.5, -25, 2.6, -23.6); c.lineTo(-1.95, -23.6); c.bezierCurveTo(-2, -26, -2.6, -29, -2.2, -31.4); c.bezierCurveTo(-1.4, -32.4, -0.6, -33, 0.2, -33.2); }));
    if (!small) for (const [f, w, a] of [[0.13, 0.1, 0.5], [0.4, 0.13, 0.62], [0.7, 0.12, 0.5]]) { const one = edge(f).slice(4), two = []; for (let i = 8; i >= 2; i--) two.push(...between(f + w * ((i - 2) / 6) ** 1.3, i / 8)); fill(shade(c, one[0], one[1], one.at(-2), one.at(-1), ['#4f9fb400', '#4f9fb4']), () => { through(c, one, true); through(c, two); }, a); } // folds: they begin at the waist as nothing and open to the hem
    // the far sleeve, in the wind behind her
    { const l = this.sleeve, wide = (s) => 3 + 1.2 * s + 9.6 * s * s - 4.6 * s ** 5; length(l, along(c, l, ['#fbfffc', '#bfeee2', '#7fb0e8']), wide, 0.36, 0.97, 0.22, 3.6);
      if (!small) for (const [f, a, k] of [[0.94, 0.55, '#ffffff'], [0.45, 0.3, '#5a97c8'], [-0.25, 0.3, '#5a97c8']]) { c.globalAlpha = was * a; c.strokeStyle = k; c.lineWidth = f > 0.9 ? 0.6 : 0.4; const [p] = sides(l, (s) => wide(s) * f, 0.36, 0.22, this.t); c.beginPath(); through(c, f > 0.9 ? p : p.slice(6), true); c.stroke(); } }
    scarf(1); // one from her belt
    // the near arm, held before her, and what falls from it
    const [hx, hy] = this.hand(), [sx, sy] = this.at(1.6, -31.6), [ex, ey] = this.at(1.2, -27.4), l = this.cuff, [p, q] = sides(l, (s) => 2.6 + 6.4 * s - 3 * s ** 3, 0.16, 0.12, this.t), ux = (l.x[l.n] - l.x[l.n - 1]) * 0.8, uy = (l.y[l.n] - l.y[l.n - 1]) * 0.8;
    fill(shade(c, sx, sy, this.cuff.x[this.cuff.n], this.cuff.y[this.cuff.n], ['#ffffff', '#cdf2e7', '#84bfe0']), () => { c.moveTo(sx, sy); c.quadraticCurveTo((sx + hx) / 2 + 1, (sy + hy) / 2 - 1.2, hx + 0.6, hy - 0.8); through(c, p); c.bezierCurveTo(p.at(-2) + ux, p.at(-1) + uy, q[0] + ux, q[1] + uy, q[0], q[1]); through(c, q.slice(0, -6)); c.quadraticCurveTo((ex + hx) / 2 - 0.4, (ey + hy) / 2 + 4.4, ex, ey); });
    c.globalAlpha = was; c.fillStyle = SKIN; c.save(); c.translate(hx + 0.45, hy - 0.3); c.rotate(-0.24); c.beginPath(); c.moveTo(-0.3, -0.75); c.bezierCurveTo(0.5, -0.85, 0.9, -0.85, 1.3, -0.72); c.bezierCurveTo(2.2, -0.62, 3, -0.3, 3.2, -0.02); c.bezierCurveTo(3.25, 0.2, 2.9, 0.24, 2.6, 0.18); c.bezierCurveTo(2, 0.32, 1.5, 0.5, 0.9, 0.62); c.bezierCurveTo(0.4, 0.7, 0, 0.6, -0.3, 0.5); c.closePath(); c.fill(); c.beginPath(); c.moveTo(0.5, -0.7); c.bezierCurveTo(0.9, -1.35, 1.5, -1.62, 1.9, -1.5); c.bezierCurveTo(2.15, -1.35, 1.95, -1.1, 1.65, -0.95); c.bezierCurveTo(1.5, -0.8, 1.4, -0.5, 1.2, -0.4); c.closePath(); c.fill(); c.restore(); // her hand, open, the thumb up
    // the sash and its ends
    for (const l of this.sash) length(l, '#e2604a', (s) => (small ? 1.6 : 1.1) * (0.8 + 0.5 * s - 0.6 * s ** 5));
    body(() => {
      c.strokeStyle = '#d8503c'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(-1.9, -24.2); c.bezierCurveTo(-0.4, -23.5, 1, -23.4, 2.5, -24); c.stroke();
      c.fillStyle = HAIR; c.beginPath(); c.ellipse(-0.7, -36.4, 1.7, 2.8, 0.1, 0, TAU); c.fill(); c.fillStyle = SKIN; c.beginPath(); c.moveTo(-0.5, -32.6); c.lineTo(-0.2, -35.6); c.lineTo(1.5, -35.6); c.lineTo(1.5, -32.6); c.closePath(); c.fill(); c.beginPath(); c.ellipse(1.1, -37.3, 1.75, 2.35, 0.12, 0, TAU); c.fill();
    });
    // her hair: three lengths, one mass at the head
    length(this.hair[2], HAIR, (s) => 1.6 * (1 - s) + 0.2); length(this.hair[1], '#122744', (s) => 3 * (1 - s ** 1.6) + 0.25); length(this.hair[0], along(c, this.hair[0], [HAIR, '#15294a', '#24507c']), (s) => 3.3 + 1.6 * sin(PI * Math.min(1, s * 1.5)) * (1 - s) - 3.1 * s ** 1.7);
    if (!small) { c.globalAlpha = was * 0.35; c.strokeStyle = '#8fc6e6'; c.lineWidth = 0.4; const [g] = sides(this.hair[0], (s) => 1.7 * (1 - s)); c.beginPath(); through(c, g.slice(4, -4), true); c.stroke(); c.globalAlpha = was; }
    // the other lies over her shoulder and goes out over her hair
    scarf(0); body(() => fill('#e2604a', () => { c.moveTo(-1.5, -33.1); c.bezierCurveTo(0.4, -33.6, 1.8, -33, 2.9, -31.3); c.bezierCurveTo(3.5, -30, 3.4, -28.8, 2.9, -27.7); c.bezierCurveTo(2.3, -28.2, 1.9, -29.2, 1.3, -30.2); c.bezierCurveTo(0.6, -31.2, -0.4, -31.5, -1.4, -31.3); })); c.globalAlpha = was;
    body(() => {
      c.fillStyle = HAIR; c.beginPath(); c.moveTo(2.5, -38.9); c.bezierCurveTo(1.7, -40.7, -1.7, -40.6, -2.1, -37.6); c.bezierCurveTo(-2.3, -36, -2.2, -34.4, -1.4, -33.2); c.bezierCurveTo(0.2, -33.9, 0.5, -36, 0.75, -37.4); c.bezierCurveTo(1.1, -38.4, 1.8, -38.6, 2.5, -38.9); c.closePath(); c.fill();
      c.beginPath(); c.ellipse(-0.4, -41.2, 1.5, 1.7, -0.3, 0, TAU); c.fill(); c.strokeStyle = '#ffd98a'; c.lineWidth = small ? 0.9 : 0.6; c.beginPath(); c.moveTo(-2.8, -41.4); c.lineTo(2.2, -40.8); c.stroke();
    });
    for (const l of this.ribbon) length(l, '#fff0d0', (s) => (small ? 1.2 : 0.85) * (1.05 - s ** 1.5), 0.5, 0.9);
    c.globalAlpha = was;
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
/** An engine as one looks into it: the lip, bright above; the throat, that goes in; a wheel of blades; the cone in its middle. */
function nozzle(c, x, y, rx, ry, colour) {
  const round = (k, l, dy = 0) => { c.fillStyle = colour(l); c.beginPath(); c.ellipse(x, y + dy * ry, rx * k, ry * k, 0, 0, 2 * Math.PI); c.fill(); };
  round(1.2, 0.62); round(1.15, 0.4, 0.03); round(1.04, 0.16); round(0.98, 0.26, 0.05); round(0.9, 0.08);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * 2 * Math.PI, b = a + 0.26, C = Math.cos, S = Math.sin; c.fillStyle = colour(S(a) < 0 ? 0.34 : 0.24); c.beginPath(); c.moveTo(x + rx * 0.24 * C(a), y + ry * 0.24 * S(a)); c.lineTo(x + rx * 0.84 * C(a + 0.12), y + ry * 0.84 * S(a + 0.12)); c.lineTo(x + rx * 0.84 * C(b + 0.12), y + ry * 0.84 * S(b + 0.12)); c.closePath(); c.fill(); }
  round(0.3, 0.12); round(0.25, 0.46, -0.02); round(0.12, 0.7, -0.06);
}
/** All of it; `colour(light)` gives a side its colour, by how much light it gets (0…1). */
function drawShip(c, colour, small = false) {
  c.lineJoin = 'round';
  for (const part of drawn) for (const { p, n } of part) { const q = colour(Math.min(1, Math.max(0, 0.27 + 0.4 * Math.max(-0.5, n[1]) - 0.16 * n[0]))); c.fillStyle = q; c.strokeStyle = q; c.lineWidth = 0.5; path(c, p); c.fill(); c.stroke(); }
  if (small) return;
  const quad = (q, s) => { c.fillStyle = s; path(c, q.map(see)); c.fill(); };
  quad([[-17, 24, -60.5], [17, 24, -60.5], [21, -8, -60.5], [-21, -8, -60.5]], colour(0.1)); for (let y = 19; y > -8; y -= 5) quad([[-17.6 - (19 - y) * 0.11, y, -60.6], [17.6 + (19 - y) * 0.11, y, -60.6], [17.7 + (19 - y) * 0.11, y - 1, -60.6], [-17.7 - (19 - y) * 0.11, y - 1, -60.6]], colour(0.3));
  quad([[-12, 51.5, 7.5], [12, 51.5, 7.5], [15.5, 47, 7.5], [-15.5, 47, 7.5]], colour(0));
  for (const [x, y, rx, ry] of SHIP.engines) nozzle(c, x, y, rx, ry, colour);
}
/** Only its outline, on the sides from which light comes: [colour, from the left (-1) or the right (1)]. */
function drawRim(c, lights, wide = 1.5) {
  const m = c.getTransform(), k = Math.hypot(m.a, m.b), [l, u, r, d] = SHIP.box, W = Math.ceil((r - l) * k), H = Math.ceil((d - u) * k), make = () => { const s = Object.assign(document.createElement('canvas'), { width: W, height: H }); return [s, s.getContext('2d')]; }, [body, b] = make();
  b.scale(k, k); b.translate(-l, -u); drawShip(b, () => '#000', true);
  for (const [colour, side] of lights) { const [s, q] = make(); q.drawImage(body, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = colour; q.fillRect(0, 0, W, H); q.globalCompositeOperation = 'destination-out'; q.drawImage(body, -side * wide * k, wide * 0.8 * k); c.drawImage(s, l, u, W / k, H / k); }
}

/**
 * The craft as it flies: from any side. `turn`: how far its nose is turned from straight ahead of us to the left; `down`: how far one looks down on it (less than 0: up at it); `roll`: how it leans; `gear`: 1 its legs are out, 0 in.
 * @returns {{faces: {p: number[][], n: number[], d: number}[], spot: (p: number[]) => number[], engines: number[][], behind: number}} sides from far to near; where a point is; its engines; how much one sees into them, 0–1
 */
function pose({ turn = TURN, down = DOWN, roll = 0, gear = 1 }) {
  const ct = cos(turn), st = sin(turn), cd = cos(down), sd = sin(down), cr = cos(roll), sr = sin(roll);
  const eye = ([x0, y0, z]) => { const x = x0 * cr - y0 * sr, y = x0 * sr + y0 * cr, X = x * ct - z * st, d = x * st + z * ct, k = 1 / (1 + (d * cd - y * sd) / 1100); return [X * k, -(y * cd + d * sd) * k, d * cd - y * sd]; };
  const legs = new Set(LEGS), faces = []; PARTS.forEach((part, i) => { const up = legs.has(i) ? (1 - gear) * 30 : 0; /* the foot comes up, the leg slides into the body above it */ if (up > 28) return; for (const f of part) { const q = up ? f.map(([x, y, z]) => [x, y < -6 ? y + up : y, z]) : f,  p = q.map(eye), area = p.reduce((s, [x, y], j) => { const [X, Y] = p[(j + 1) % p.length]; return s + x * Y - X * y; }, 0); if (area <= 0) continue; const [a, b, c] = q, u = b.map((v, j) => v - a[j]), v = c.map((w, j) => w - a[j]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1, nx = n[0] / l, ny = n[1] / l, nz = n[2] / l, rx = nx * cr - ny * sr, ry = nx * sr + ny * cr; faces.push({ p, n: [rx * ct - nz * st, ry, rx * st + nz * ct], d: p.reduce((s, w) => s + w[2], 0) / p.length, part: i }); } });
  // which part covers which: they stand beside each other, so what is nearer to us is what is on our side
  const left = cr * st * cd - sr * sd > 0, above = sr * st * cd + cr * sd > 0, [far, near] = left ? [[4, 5, 6, 7], [14, 15, 16, 17]] : [[16, 17, 15, 14], [7, 6, 4, 5]], [legFar, legNear] = left ? [[8, 9], [12, 13]] : [[12, 13], [8, 9]];
  const order = above ? [0, 1, 2, 3, ...far, ...legFar, 10, 11, ...legNear, ...near] : [...far, 11, 10, 0, 1, 2, 3, ...legFar, ...legNear, ...near], rank = order.reduce((m, q, i) => { m[q] = i; return m; }, []); faces.sort((a, b) => rank[a.part] - rank[b.part] || b.d - a.d);
  return { faces, spot: eye, engines: [58, -58].map((x) => [x, 12, -80]), behind: Math.max(0, ct * cd) / (cos(TURN) * cos(DOWN)) };
}
/** Which of PARTS are legs. */
const LEGS = [0, 1, 2, 3, 8, 9, 12, 13];
/** That, on a canvas; `colour(light, side)`: the light on a side, and whether it looks to the left (-1) or the right (1); `rims`: [colour, from the left (-1) or the right (1)], as drawRim() has them, so strong. */
function drawPose(c, { faces, engines, spot, behind }, colour, rims = [], strong = 1, wide = 1.5) {
  // the whole of it first, so that nothing shows between two sides
  const all = new Path2D(); for (const { p } of faces) { p.forEach(([x, y], i) => (i ? all.lineTo(x, y) : all.moveTo(x, y))); all.closePath(); } c.fillStyle = colour(0.3, 0); c.fill(all);
  for (const { p, n } of faces) { const q = colour(Math.min(1, Math.max(0, 0.27 + 0.4 * Math.max(-0.5, n[1]) - 0.16 * n[0])), n[0]); c.fillStyle = q; c.strokeStyle = q; c.lineWidth = 0.6; path(c, p); c.fill(); c.stroke(); }
  if (behind > 0.02) for (const e of engines) { const [x, y] = spot(e), k = 17, flat = behind * cos(TURN); nozzle(c, x, y, k * flat, k, (l) => colour(l, 0)); }
  const open = Math.min(1, Math.max(0, (behind - 0.45) / 0.4)); if (open > 0) { c.globalAlpha = open; const quad = (q, s) => { c.fillStyle = s; path(c, q.map(spot)); c.fill(); }; quad([[-17, 24, -60.5], [17, 24, -60.5], [21, -8, -60.5], [-21, -8, -60.5]], colour(0.1, 0)); for (let y = 19; y > -8; y -= 5) quad([[-17.6 - (19 - y) * 0.11, y, -60.6], [17.6 + (19 - y) * 0.11, y, -60.6], [17.7 + (19 - y) * 0.11, y - 1, -60.6], [-17.7 - (19 - y) * 0.11, y - 1, -60.6]], colour(0.3, 0)); quad([[-12, 51.5, 7.5], [12, 51.5, 7.5], [15.5, 47, 7.5], [-15.5, 47, 7.5]], colour(0, 0)); c.globalAlpha = 1; }
  if (!rims.length) return;
  // the light on its outline: the whole of it, less the whole of it a little aside; one sheet is kept for that
  const half = 0.6, width = Math.ceil(c.canvas.width * half), height = Math.ceil(c.canvas.height * half), t = c.getTransform(), m = [t.a * half, t.b * half, t.c * half, t.d * half, t.e * half, t.f * half];
  sheet ||= document.createElement('canvas'); if (sheet.width !== width || sheet.height !== height) Object.assign(sheet, { width, height }); const b = sheet.getContext('2d', { willReadFrequently: true });
  for (const [paint, side] of rims) { b.setTransform(1, 0, 0, 1, 0, 0); b.globalCompositeOperation = 'source-over'; b.clearRect(0, 0, width, height); b.setTransform(...m); b.fillStyle = paint; b.fill(all); b.globalCompositeOperation = 'destination-out'; b.translate(-side * wide, wide * 0.8); b.fill(all); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = strong; c.drawImage(sheet, 0, 0, width / half, height / half); c.restore(); }
}
let sheet = null;

/** A side with 0.3 more all round, as a line round it would add, so that nothing shows between two of them. */
const wider = (p, by = 0.3) => p.map(([x, y], i) => {
  const n = p.length, a = p[(i + n - 1) % n], b = p[(i + 1) % n]; let ux = x - a[0], uy = y - a[1], vx = b[0] - x, vy = b[1] - y; const l = Math.hypot(ux, uy) || 1, m = Math.hypot(vx, vy) || 1; ux /= l; uy /= l; vx /= m; vy /= m;
  const k = by / Math.max(0.35, 1 + ux * vx + uy * vy); return [x + (uy + vy) * k, y - (ux + vx) * k];
});
/** Four corners as the painter takes a flat piece (painter.js `plane`): its middle and half its sides, receding; null: it has none. */
function quad([a, b, c, d]) {
  const x1 = b[0] - c[0], y1 = b[1] - c[1], x2 = d[0] - c[0], y2 = d[1] - c[1], sx = a[0] - b[0] + c[0] - d[0], sy = a[1] - b[1] + c[1] - d[1], D = x1 * y2 - x2 * y1; if (Math.abs(D) < 1e-6) return null;
  const g = (sx * y2 - x2 * sy) / D, h = (x1 * sy - sx * y1) / D; if (Math.min(1 + g, 1 + h, 1 + g + h) < 1e-3) return null;
  const ax = b[0] - a[0] + g * b[0], ay = b[1] - a[1] + g * b[1], bx = d[0] - a[0] + h * d[0], by = d[1] - a[1] + h * d[1]; return [[a[0] + (ax + bx) / 2, a[1] + (ay + by) / 2, 1 + (g + h) / 2], [ax / 2, ay / 2, g / 2], [bx / 2, by / 2, h / 2]];
}
/** A side as pieces with four corners each. */
function quads(p) {
  const all = []; for (let i = 1; i + 2 < p.length; i += 2) { const four = [p[0], p[i], p[i + 1], p[i + 2]], q = quad(four); if (q) { all.push(q); continue; } const [a, b, c, d] = four, big = (x, y, z) => Math.abs((y[0] - x[0]) * (z[1] - x[1]) - (z[0] - x[0]) * (y[1] - x[1])); /* seen from its edge and twisted: two triangles, the way that covers less */ for (const t of big(a, b, c) + big(a, c, d) <= big(a, b, d) + big(b, c, d) ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]) { const m = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3], h = t.map(([x, y], j) => [(x + t[(j + 1) % 3][0]) / 2, (y + t[(j + 1) % 3][1]) / 2]); t.forEach((v, j) => { const e = quad([v, h[j], m, h[(j + 2) % 3]]); if (e) all.push(e); }); } } return all;
}
const NOZZLE = 20.6; // half the picture of an engine, in the craft's own measure
/** drawPose() by the card itself, for one that moves: nothing is painted and handed over, whatever way it is turned. Its body goes into the layer `name`, the light on its outline, from the left and from the right, into the two halves of `name` + ' rim'.
 *  @param {{box: number[], u: number, full: number, sharp: number, colour: (v: number, n: number) => number[], body: number[], steel: (v: number) => string, rims: [number[], number][], wide?: number}} o box: the part of its picture that is kept; u: how many pixels one of its measures gets at least now, full: at its nearest, sharp: the same for its engines, one picture for all; colour: of a side, 0–1; body: what its bare metal (`steel`) is tinted with */
function pourPose(p, name, { faces, engines, spot, behind }, { box: [l, t, r, d], u, full, sharp, colour, body, steel, rims, wide = 1.5 }) {
  const { w } = p, W = r - l, H = d - t, s = w / W, hx = w / 2, hy = (H * s) / 2, dy = p.dy, at = ([x, y]) => [(x - l) * s, (y - t) * s], flat = (four, c, al = 1) => { for (const [M, A, B] of quads(four)) p.plane(null, M, A, B, undefined, al, c); };
  // a sheet for all of the way would be too fine for one far off, and a new one for every size too many: by halves of halves
  let k = (full * W) / w; while (k * 0.7071 > (u * W) / w) k *= 0.7071; p.dy = 0;
  mouth(p, sharp, steel);
  p.into(name, 0, H * s, k); for (const { p: q, n } of faces) flat(wider(q).map(at), colour(min1(0.27 + 0.4 * Math.max(-0.5, n[1]) - 0.16 * n[0]), n[0]));
  if (behind > 0.02) for (const e of engines) { const [x, y] = at(spot(e)); p.plane('dk nozzle', [x, y, 1], [NOZZLE * s * behind * cos(TURN), 0, 0], [0, NOZZLE * s, 0], undefined, 1, body); }
  const open = min1((behind - 0.45) / 0.4); if (open > 0) { const back = (q, v) => flat(q.map((e) => at(spot(e))), colour(v, 0), open); back([[-17, 24, -60.5], [17, 24, -60.5], [21, -8, -60.5], [-21, -8, -60.5]], 0.1); for (let y = 19; y > -8; y -= 5) { const e = 17.6 + (19 - y) * 0.11; back([[-e, y, -60.6], [e, y, -60.6], [e + 0.1, y - 1, -60.6], [-e - 0.1, y - 1, -60.6]], 0.3); } back([[-12, 51.5, 7.5], [12, 51.5, 7.5], [15.5, 47, 7.5], [-15.5, 47, 7.5]], 0); }
  // the light on its outline: the whole of it, less the whole of it a little aside
  p.into(`${name} rim`, 0, hy, k); rims.forEach(([c, side], i) => { const x = hx * (i + 0.5); p.plane(null, [x, hy / 2, 1], [hx / 2, 0, 0], [0, hy / 2, 0], undefined, 1, c); p.stencil(name, x, hy / 2, hx / 2, hy / 2); p.carve(name, x - side * wide * s * 0.5, hy / 2 + wide * 0.8 * s * 0.5, hx / 2, hy / 2); });
  p.out(); p.dy = dy;
}
const mouth = (p, sharp, steel) => p.layer('dk nozzle', 2 * NOZZLE * sharp, 2 * NOZZLE * sharp, sharp.toFixed(3), (c) => { c.scale(sharp, sharp); c.translate(NOZZLE, NOZZLE); nozzle(c, 0, 0, 17, 17, steel); });
/** The sheet of pourPose() at its largest, made ahead of time: its body (0), or its outline and the picture of an engine (1). */
function makeRoom(p, name, [l, t, r, d], full, half, steel) { if (half) mouth(p, full, steel); const { w } = p, H = ((d - t) * w) / (r - l), dy = p.dy; p.dy = 0; p.into(half ? `${name} rim` : name, 0, half ? H / 2 : H, (full * (r - l)) / w); p.plane(null, [1, 1, 1], [1, 0, 0], [0, 1, 0], undefined, 0.01, [0, 0, 0]); p.out(); p.dy = dy; }
const min1 = (v) => Math.min(1, Math.max(0, v));

return { SHIP, drawShip, drawRim, pose, drawPose, quad, quads, pourPose, makeRoom };
})();

// ──────────── window/js/city.js ────────────
AmbientLib['city'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.



const { sin, cos, max, min, floor, PI } = Math, TAU = PI * 2;
const chance = (n) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - floor(s); }, smooth = (x) => { const c = min(1, max(0, x)); return c * c * (3 - 2 * c); };
/** What a tower can look like: half its width at the ground, its sides and roof as points [x, y] from the left foot over the roof to the right one (y up, for one 100 high), and where its highest place is. */
const SHAPES = {
  slab: { half: 24, p: [[-24, 0], [-24, 92], [-16, 100], [24, 100], [24, 0]], top: [4, 100] },
  step: { half: 32, p: [[-32, 0], [-32, 48], [-22, 48], [-22, 74], [-12, 74], [-12, 100], [12, 100], [12, 80], [22, 80], [22, 58], [32, 58], [32, 0]], top: [0, 100] },
  wedge: { half: 24, p: [[-24, 0], [-24, 74], [24, 100], [24, 0]], top: [12, 93.5] },
  dome: { half: 26, p: [[-26, 0], [-26, 82], [-24, 89], [-18, 95], [-9, 99], [0, 100], [9, 99], [18, 95], [24, 89], [26, 82], [26, 0]], top: [0, 100] },
  twin: { half: 36, p: [[-36, 0], [-36, 100], [-14, 100], [-14, 66], [12, 66], [12, 88], [36, 88], [36, 0], [12, 0], [12, 54], [-14, 54], [-14, 0]], top: [-25, 100] },
  spire: { half: 17, p: [[-17, 0], [-12, 60], [-15, 62], [-15, 67], [-9, 69], [-5, 88], [0, 100], [5, 88], [9, 69], [15, 67], [15, 62], [12, 60], [17, 0]], top: [0, 100] },
  blocks: { half: 29, p: [[-22, 0], [-22, 30], [-29, 30], [-29, 58], [-16, 58], [-16, 82], [-21, 82], [-21, 100], [12, 100], [12, 76], [26, 76], [26, 44], [18, 44], [18, 0]], top: [-5, 100] },
  prow: { half: 25, p: [[-25, 0], [-25, 84], [0, 100], [25, 84], [25, 0]], top: [0, 99] },
};
const WINDOWS = ['#ffd8a0', '#9fdcf4', '#ff9ac8', '#a8f0c8', '#c8b0ff', '#ffb26c'];
/** The far row and the near one: [shape, where across the window, how high (of the space over the ground), how wide, wall, wall below, how it is lit, the colour of its light, an edge in neon]. */
const FAR = [['slab', 0.02, 0.60, 1.5, '#232f78', '#1c2560', 'dots', 1], ['dome', 0.105, 0.74, 1.35, '#2c2a74', '#211f5a', 'bands', 4], ['wedge', 0.20, 0.58, 1.5, '#1f3a72', '#1a2a58', 'dots', 0], ['spire', 0.285, 0.93, 1.5, '#2a3486', '#1e2766', 'floors', 1, '#5ad0f0'], ['twin', 0.385, 0.70, 1.2, '#34296e', '#261f56', 'dots', 2], ['step', 0.475, 0.80, 1.35, '#1d3c70', '#182c56', 'fins', 0], ['prow', 0.565, 0.60, 1.3, '#2b2c78', '#1f2160', 'dots', 3], ['slab', 0.635, 0.95, 1.05, '#272f80', '#1c2464', 'floors', 5], ['blocks', 0.72, 0.68, 1.3, '#38286a', '#291e52', 'dots', 1], ['dome', 0.80, 0.56, 1.3, '#1c3e6c', '#182c54', 'bands', 0], ['wedge', 0.875, 0.84, 1.35, '#2c2f7e', '#202362', 'fins', 4], ['step', 0.965, 0.74, 1.35, '#31296e', '#241f56', 'dots', 0]];
const NEAR = [['blocks', 0.045, 0.50, 1.25, '#3a1f52', '#26163c', 'dots', 0, '#ff6ab4'], ['prow', 0.13, 0.38, 1.0, '#123c50', '#0e2a3c', 'floors', 1], ['step', 0.225, 0.47, 1.05, '#172052', '#111840', 'dots', 5], ['dome', 0.32, 0.33, 1.05, '#43203c', '#2c1630', 'bands', 2], ['slab', 0.415, 0.42, 1.0, '#14304e', '#10223c', 'fins', 3, '#58e0b4'], ['wedge', 0.51, 0.40, 1.05, '#2a1c52', '#1c143c', 'dots', 4], ['twin', 0.655, 0.45, 0.8, '#123a4a', '#0e2838', 'dots', 1], ['step', 0.77, 0.36, 0.95, '#3c1e44', '#281632', 'floors', 0], ['slab', 0.855, 0.52, 1.05, '#161f50', '#10163c', 'dots', 2, '#7a9aff'], ['blocks', 0.95, 0.44, 1.15, '#143648', '#0f2636', 'dots', 0]];

/** Behind those: a row that stands between and above them, few windows; and the farthest, in the haze, of which one sees no more than how tall they are. */
const MID = [['step', 0.0, 0.62, 1.7], ['slab', 0.062, 0.50, 1.5], ['prow', 0.15, 0.84, 1.35], ['blocks', 0.245, 0.68, 1.5], ['dome', 0.335, 0.80, 1.2], ['wedge', 0.43, 0.66, 1.7], ['twin', 0.522, 0.85, 1.15], ['step', 0.60, 0.70, 1.4], ['blocks', 0.685, 0.80, 1.3], ['slab', 0.762, 0.74, 1.3], ['dome', 0.838, 0.70, 1.2], ['spire', 0.92, 0.95, 1.9], ['prow', 0.985, 0.62, 1.4]].map((q, i) => [...q, ['#263a80', '#2a3478', '#22407c'][i % 3], '#3a3a80', 'few', i % 2 ? 1 : 0]);
const HAZE = [['slab', 0.03, 0.74, 1.5], ['blocks', 0.095, 0.90, 1.1], ['dome', 0.18, 0.66, 1.5], ['step', 0.232, 0.97, 1.0], ['prow', 0.305, 0.72, 1.6], ['wedge', 0.375, 0.88, 1.2], ['twin', 0.445, 0.90, 1.0], ['slab', 0.495, 0.70, 1.5], ['spire', 0.565, 0.98, 1.7], ['blocks', 0.60, 0.80, 1.5], ['step', 0.72, 0.93, 1.1], ['prow', 0.80, 0.86, 1.1], ['wedge', 0.85, 0.72, 1.5], ['slab', 0.895, 0.90, 0.9], ['twin', 0.965, 0.80, 1.2]].map((q) => [...q, '#3a4088', '#5c4a90', 'none', 0]);

/** Where each stands in a window: its middle, its foot, how wide and how high one unit is, where its roof is. */
function plan(w, base, tall) { const of = (l, k) => l.map(([shape, x, high, wide, ...rest], i) => { const S = SHAPES[shape], u = wide * (tall / 330), v = (high * tall) / 100; return { shape, i, k, x: w * x, base, u, v, rest, top: base - S.top[1] * v, topX: w * x + S.top[0] * u }; }); return { far: of(FAR, 0), near: of(NEAR, 1), mid: of(MID, 2), haze: of(HAZE, 3) }; }

function tower(c, q) {
  const { shape, i, k, u, v, rest: [col, low, lit, hue, neon] } = q, S = SHAPES[shape], H = 100 * v, at = ([x, y]) => [x * u, -y * v], trace = () => { c.beginPath(); S.p.forEach((p, n) => (n ? c.lineTo(...at(p)) : c.moveTo(...at(p)))); c.closePath(); };
  c.save(); c.translate(q.x, q.base); const g = c.createLinearGradient(0, -H, 0, 0); g.addColorStop(0, col); g.addColorStop(1, low); trace(); c.fillStyle = g; c.fill(); c.save(); trace(); c.clip(); c.fillStyle = k > 1 ? '#ffffff06' : '#ffffff0a'; c.fillRect(-S.half * u, -H, S.half * u * 0.7, H);
  const seed = i * 31 + k * 400, light = WINDOWS[hue], a = k ? 0.9 : 0.62, half = S.half * u, step = k ? 6.4 : 7.6;
  if (lit === 'dots') for (let y = 9, r = 0; y < H - 6; y += step, r++) for (let x = -half + 5, n = 0; x < half - 4; x += step * 0.86, n++) { const d = chance(seed + r * 12.9 + n * 7.3); if (d > (k ? 0.24 : 0.09)) continue; c.globalAlpha = a * (0.55 + 0.45 * chance(d * 91)); c.fillStyle = d < 0.03 ? WINDOWS[(hue + 2) % 6] : light; c.fillRect(x, -y - 3, 2.6, 3.4); }
  if (lit === 'few') for (let y = 12, r = 0; y < H - 8; y += 8, r++) for (let x = -half + 6, n = 0; x < half - 5; x += 7, n++) { if (chance(seed + r * 12.9 + n * 7.3) > 0.045) continue; c.globalAlpha = 0.42; c.fillStyle = light; c.fillRect(x, -y - 3, 2.2, 2.8); }
  if (lit === 'floors') for (let y = 10, r = 0; y < H - 8; y += step * 1.5, r++) { const d = chance(seed + r * 3.7); if (d > 0.55) continue; c.globalAlpha = a * (0.35 + 0.5 * chance(seed + r)); c.fillStyle = light; const x0 = -half + 4 + half * chance(seed + r * 5) * 0.9, W = half * (0.5 + 0.9 * chance(seed + r * 9)); c.fillRect(x0, -y - 2, min(W, half - 4 - x0), 2.6); }
  if (lit === 'fins') for (let x = -half + 6, n = 0; x < half - 4; x += step * 1.35, n++) { c.globalAlpha = a * (0.22 + 0.5 * chance(seed + n * 2.3)); c.fillStyle = light; const y0 = H * (0.10 + 0.3 * chance(seed + n)), y1 = H * (0.62 + 0.3 * chance(seed + n * 4)); c.fillRect(x, -y1, 1.8, y1 - y0); }
  if (lit === 'bands') for (let y = 16, r = 0; y < H - 4; y += 27, r++) { c.globalAlpha = a * (0.45 + 0.4 * chance(seed + r)); c.fillStyle = light; c.fillRect(-half, -y, half * 2, 1.9); for (let x = -half + 4, n = 0; x < half - 3; x += 7, n++) if (chance(seed + r * 17 + n) > 0.72) { c.globalAlpha = a * 0.7; c.fillRect(x, -y - 11, 3, 5); } }
  c.restore(); if (neon) { c.save(); c.beginPath(); c.rect(-80 * u, -H - 30, 160 * u, H + 30 - q.base * 0.243); c.clip(); /* down to where the viaduct covers it */ c.strokeStyle = neon; c.lineJoin = 'round'; for (const [W, al] of [[7, 0.10], [3.6, 0.22], [1.5, 0.95]]) { c.globalAlpha = al; c.lineWidth = W; c.beginPath(); S.p.forEach((p, n) => (n ? c.lineTo(...at(p)) : c.moveTo(...at(p)))); c.stroke(); } c.restore(); }
  if (shape !== 'spire' && i % 3 !== 1) { const [x, y] = at(S.top); c.fillStyle = col; c.fillRect(x - 1, y - (k === 1 ? 13 : 20), 2, (k === 1 ? 13 : 20) + 6); }
  c.restore();
}
const paintCity = (c, list) => { for (const q of list) tower(c, q); };
/** The rows behind, with the haze that stands between them: one strip, `w` wide, down to `base`. */
function paintBack(c, P, w, base) {
  const mist = (from, list) => { const g = c.createLinearGradient(0, base * from, 0, base); for (const [o, q] of list) g.addColorStop(o, q); c.fillStyle = g; c.fillRect(0, base * from, w, base * (1 - from)); };
  mist(0.1, [[0, '#4a3a9000'], [0.6, '#5a3f9066'], [1, '#c0705a80']]); c.fillStyle = '#54468e'; c.fillRect(0, base * 0.52, w, base * 0.48); paintCity(c, P.haze);
  mist(0.16, [[0, '#6a4a9c00'], [0.45, '#7a4a9c70'], [0.8, '#c06a6a78'], [1, '#e08a5a88']]); c.fillStyle = '#343a80'; c.fillRect(0, base * 0.62, w, base * 0.38); paintCity(c, P.mid);
  mist(0.3, [[0, '#5a3f9000'], [0.5, '#6a408e5c'], [1, '#d07a5a70']]);
}

return { plan, paintCity, paintBack };
})();

// ──────────── window/js/kerb.js ────────────
AmbientLib['kerb'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.



const { sin, cos, floor, PI, hypot } = Math, TAU = PI * 2, chance = (n) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - floor(s); };
const box = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); }, poly = (c, col, ...p) => { c.fillStyle = col; c.beginPath(); for (let i = 0; i < p.length; i += 2) c[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); c.closePath(); c.fill(); }, disc = (c, x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };

const round = (c, x0, x1, y0, y1) => { const g = c.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, '#0c0e14b0'); g.addColorStop(0.35, '#0c0e1420'); g.addColorStop(0.6, '#0c0e1408'); g.addColorStop(1, '#0c0e14a0'); c.fillStyle = g; c.fillRect(x0, y0, x1 - x0, y1 - y0); };
// ── bikes: nobody's name on them ──
const line = (c, col, w, ...p) => { c.strokeStyle = col; c.lineWidth = w; c.lineCap = c.lineJoin = 'round'; c.beginPath(); for (let i = 0; i < p.length; i += 2) c[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); c.stroke(); };
const ring = (c, x, y, r) => { c.strokeStyle = '#0b1013'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); c.strokeStyle = '#76838a'; c.lineWidth = 0.45; for (let i = 0; i < 6; i++) { const a = (i * PI) / 6 + 0.2; c.beginPath(); c.moveTo(x + r * 0.9 * cos(a), y + r * 0.9 * sin(a)); c.lineTo(x - r * 0.9 * cos(a), y - r * 0.9 * sin(a)); c.stroke(); } disc(c, x, y, 1.6, '#39464c'); };
const bike = (c, x, col) => { const R = [x + 12, -11.6], F = [x + 48, -11.6], B = [x + 28, -11], S = [x + 23.6, -27], H = [x + 42, -30.5]; ring(c, ...R, 10.4); ring(c, ...F, 10.4);
  c.strokeStyle = col; c.lineWidth = 1.7; for (const [q, a, b] of [[R, 3.5, 5.6], [F, 4.1, 5.9]]) { c.beginPath(); c.arc(...q, 12.2, a, b); c.stroke(); } // the guards over its wheels
  line(c, col, 2, ...R, ...B); line(c, col, 1.7, ...R, x + 24.6, -23); line(c, col, 2.5, ...B, ...S); c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.moveTo(...B); c.quadraticCurveTo(x + 35, -13.5, x + 42.6, -26); c.stroke(); line(c, col, 1.9, x + 25.4, -19.6, x + 34, -19.4, x + 42, -28.6); line(c, '#3a474d', 2.2, ...H, x + 43.6, -24, ...F);
  disc(c, ...B, 3.2, '#2a343a'); line(c, '#5b686e', 1.3, B[0] - 3.4, B[1] + 5.4, B[0] + 3.4, B[1] - 5.4); line(c, '#1a2226', 1.7, B[0] - 5.4, B[1] + 5.6, B[0] - 1.6, B[1] + 5.6); line(c, '#1a2226', 1.7, B[0] + 1.6, B[1] - 5.6, B[0] + 5.4, B[1] - 5.6); line(c, '#4a565c', 1.2, B[0] - 1, B[1] + 1, B[0] - 5, 0); // chain wheel, cranks, stand
  line(c, '#2c363b', 1.8, ...S, x + 23, -30.6); poly(c, '#151c20', x + 16, -33.4, x + 27.6, -32.6, x + 29.6, -31.2, x + 26, -30.2, x + 17, -30.4); line(c, '#2c363b', 1.8, ...H, x + 41, -37.6); line(c, '#151c20', 2, x + 41, -37.6, x + 36.4, -38.4); poly(c, '#4b585e', x + 44.4, -36.6, x + 57, -36.6, x + 55, -27.4, x + 46, -27.4); for (let i = 1; i < 4; i++) line(c, '#2a343a', 0.5, x + 44.4 + i * 3.1, -36.4, x + 46 + i * 2.2, -27.6); for (const y of [-33.6, -30.6]) line(c, '#2a343a', 0.5, x + 45, y, x + 56.4, y); disc(c, x + 45.4, -25.4, 1.2, '#f4ecc8'); };

// ── cables: they start and end at the same three hooks and hang in their own way ──
const HOOKS = [6, 13, 20], CABLE = [200, 64]; const HANG = [[11, 33, 21], [27, 15, 38], [17, 40, 25]], THICK = [1.7, 1.1, 1.3];
const paintCable = (v) => (c) => { HOOKS.forEach((y, i) => { const s = HANG[v % 3][i], m = 100 + 22 * (chance(v * 7 + i) - 0.5); c.strokeStyle = ['#11171b', '#1a2227', '#161d22'][i]; c.lineWidth = THICK[i]; c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(m * 0.5, y + s * 1.1, m + 46, y + s * 1.25, 200, y); c.stroke(); }); if (v % 3 === 1) { c.strokeStyle = '#1a2227'; c.lineWidth = 0.9; c.beginPath(); c.moveTo(70, 40); c.bezierCurveTo(76, 60, 92, 58, 98, 42); c.stroke(); } };
return { bike, HOOKS, CABLE, paintCable };
})();

// ──────────── window/js/shops.js ────────────
AmbientLib['shops'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { bike } = AmbientLib['kerb'];



const { sin, floor, PI } = Math, TAU = PI * 2, HEI = "'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif";
const chance = (n) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - floor(s); };
const box = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); }, poly = (c, col, ...p) => { c.fillStyle = col; c.beginPath(); for (let i = 0; i < p.length; i += 2) c[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); c.closePath(); c.fill(); }, disc = (c, x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };

// ── the flats ──
const STOREY = 62, GROUND = 100, BAY = 100, STAIR = 46;
/** Walls: colour, its lower edge, the frames of its windows, the panels of its balconies, whether it is tiled. */
const FACES = {
  cream: ['#8c7d62', '#6a5e49', '#d8d4c0', '#a8987a', false], rose: ['#8a5850', '#66403c', '#c8c4b8', '#a87468', true], mint: ['#567a6e', '#3e5a52', '#d0d8cc', '#6e9486', true], grey: ['#65727a', '#48535a', '#b4c0c4', '#82919a', true],
  brick: ['#7a4436', '#562e26', '#c8b898', '#94604c', true], blue: ['#4a6684', '#344a62', '#bccad4', '#6a88a4', false], ochre: ['#94703e', '#6e522e', '#d8c8a0', '#b08c56', false], white: ['#8e9690', '#6a726e', '#5a6e70', '#aab2aa', true],
};
/** The cells of a facade as they lie on its strip: a row for each kind, four of each, no two alike; the stairs beside them. */
const KINDS = ['win', 'bal', 'pole', 'open'], MANY = 4, GAP = 4;
const STRIP = [MANY * (BAY + GAP) + STAIR + GAP, KINDS.length * (STOREY + GAP)], VARIANTS = MANY;
/** Where on the strip a cell is, 0–1. */
const cellAt = (kind, v) => { const row = kind === 'stair' ? v % 4 : KINDS.indexOf(kind), x = kind === 'stair' ? MANY * (BAY + GAP) + 2 : 2 + v * (BAY + GAP), y = 2 + row * (STOREY + GAP); return [x / STRIP[0], y / STRIP[1], (x + (kind === 'stair' ? STAIR : BAY)) / STRIP[0], (y + STOREY) / STRIP[1]]; };
/** What can light up in a cell, for each of the four: [x, y over its floor, w, h]. */
const PANES = {
  win: [[[16, 17, 42, 36]], [[12, 19, 48, 33]], [[24, 15, 36, 39]], [[14, 18, 34, 34], [57, 27, 13, 20]]], bal: [[[8, 24, 84, 29]], [[8, 24, 84, 29]], [[8, 23, 84, 31]], [[8, 25, 58, 28]]],
  pole: [[[12, 25, 32, 29], [56, 25, 32, 29]], [[10, 25, 42, 29], [66, 28, 22, 24]], [[14, 26, 28, 27], [54, 25, 36, 29]], [[34, 25, 46, 30]]], open: [[[18, 4, 40, 44]], [[18, 4, 40, 44]], [[12, 4, 46, 44]], [[40, 4, 40, 44]]], stair: Array(4).fill([[13, 22, 20, 24]]),
};

const cooler = (c, x, y) => { box(c, x, -y - 17, 25, 17, '#9aa6a6'); box(c, x, -y - 17, 25, 1.6, '#c0caca'); disc(c, x + 10, -y - 8.4, 6.4, '#5a686c'); disc(c, x + 10, -y - 8.4, 2, '#9aa6a6'); box(c, x + 19, -y - 13, 4, 1.4, '#5a686c'); box(c, x + 19, -y - 10, 4, 1.4, '#5a686c'); box(c, x + 2, -y, 2, 4, '#3a4448'); box(c, x + 21, -y, 2, 4, '#3a4448'); };
const washing = (c, x, y, w, most, k) => { box(c, x, -y, w, 1.6, '#c8c4b0'); const cols = ['#b85a4c', '#d8cca8', '#4c86a0', '#6e9a70', '#d0d8d8', '#c88a9c', '#33465c']; for (let i = 0, q = x + 4; q < x + w - 11; i++) { const W = 9 + 5 * chance(k + i), L = most * (0.62 + 0.38 * chance(k + i * 3)), col = cols[floor(chance(k + i * 5) * 7)], s = chance(k + i * 7); if (s > 0.55) poly(c, col, q, -y + 1, q + W, -y + 1, q + W + 2.6, -y + 6, q + W - 1, -y + 7.4, q + W - 1, -y + L, q + 1, -y + L, q + 1, -y + 7.4, q - 2.6, -y + 6); else if (s > 0.35) { box(c, q + 1, -y + 1, W - 2, 3.6, col); box(c, q + 1, -y + 4, W * 0.36, L - 4, col); box(c, q + W * 0.56, -y + 4, W * 0.36, L - 4, col); } else box(c, q, -y + 1, W, L, col); q += W + 5; } };
const GREENS = ['#3f7a4c', '#4f8c50', '#2f6a4c', '#5a8a4a'], POTS = ['#9a5a3c', '#b8b0a0', '#5a6a78', '#8a4434'];
/** Something in a pot, never the same twice running: a bush, long leaves, one that hangs down, a small tree, flowers. */
const pot = (c, x, y, k) => { const col = GREENS[floor(chance(k) * 4)], what = floor(chance(k * 2.3 + 5) * 5), w = 8 + 4 * chance(k + 8), m = x + w / 2, tuft = (n, len, open) => { c.fillStyle = col; for (let j = 0; j < n; j++) { const a = ((j - (n - 1) / 2) / n) * open; c.beginPath(); c.moveTo(m - 1, y - 6); c.quadraticCurveTo(m + sin(a) * len * 0.5 - 1.6, y - 6 - len * 0.6, m + sin(a) * len, y - 6 - Math.cos(a) * len); c.quadraticCurveTo(m + sin(a) * len * 0.5 + 1.6, y - 6 - len * 0.5, m + 1, y - 6); c.fill(); } };
  if (what === 0) { for (const [a, b, q] of [[-3.4, -9, 3.6], [3.2, -9.6, 3.8], [0, -13, 4.2]]) disc(c, m + a, y + b, q, col); disc(c, m - 1, y - 14.4, 1.8, '#ffffff1c'); } else if (what === 1) tuft(6, 13, 2.2); else if (what === 2) { tuft(4, 6, 2.6); c.strokeStyle = col; c.lineWidth = 1.5; for (const [a, l] of [[-4, 11], [-1, 7], [3, 13]]) { c.beginPath(); c.moveTo(m + a * 0.6, y - 7); c.quadraticCurveTo(m + a * 1.5, y - 8, m + a * 1.6, y - 7 + l); c.stroke(); } } else if (what === 3) { box(c, m - 0.7, y - 17, 1.4, 12, '#5a4632'); for (const [a, b, q] of [[-2.6, -17, 3.2], [2.6, -18, 3.4], [0, -21, 3.4]]) disc(c, m + a, y + b, q, col); } else { tuft(4, 9, 1.8); for (const [a, b] of [[-3.4, -14], [0.4, -16.4], [3.6, -13]]) disc(c, m + a, y + b, 1.7, ['#e08a98', '#f0c86a', '#e8e0e8'][floor(chance(k + 2) * 3)]); }
  const p = POTS[floor(chance(k * 3 + 1) * 4)]; poly(c, p, x, y - 7, x + w, y - 7, x + w - 1.6, y, x + 1.6, y); box(c, x - 0.6, y - 8, w + 1.2, 2, p); box(c, x - 0.6, y - 8, w + 1.2, 0.7, '#ffffff40'); };
const pipe = (c, x, col) => { box(c, x, -STOREY, 3.4, STOREY, col); box(c, x, -STOREY, 1, STOREY, '#ffffff30'); box(c, x - 1, -20, 5.4, 2.4, col); };

function cell(c, [col, low, frame, panel, tiled], kind, v) {
  const W = kind === 'stair' ? STAIR : BAY, clear = ([x, y, w, h]) => c.clearRect(x, -y - h, w, h), edge = ([x, y, w, h], q = 2.4) => box(c, x - q, -y - h - q, w + 2 * q, h + 2 * q, frame), k = v * 17 + kind.length * 5 + col.charCodeAt(2);
  box(c, 0, -STOREY, W, STOREY, col); if (tiled) { c.fillStyle = '#00000016'; for (let y = 5; y < STOREY; y += 5.6) c.fillRect(0, -y, W, 0.9); for (let i = 0; i < 16; i++) { c.fillStyle = i & 1 ? '#ffffff0e' : '#00000012'; c.fillRect(floor(chance(k + i) * (W / 10)) * 10, -5 - 5.6 * floor(1 + chance(k * 3 + i) * 9), 10, 4.7); } } box(c, 0, -3, W, 3, low); box(c, 0, -4, W, 1, '#ffffff18');
  const P = PANES[kind][v];
  if (kind === 'win') { edge(P[0]); clear(P[0]); const [x, y, w, h] = P[0]; box(c, x + w / 2 - 1.2, -y - h, 2.4, h, frame); // two leaves, and the grille before them, with a floor for flowers
    c.fillStyle = v & 1 ? '#8a9698' : '#5e6c6c'; for (let i = 0, n = Math.round((w + 10) / 6.4); i <= n; i++) c.fillRect(x - 5 + (i * (w + 9)) / n, -y - h - 1, 1.1, h + 9); for (const q of [-y - h - 1, -y - h * 0.5, -y + 7]) c.fillRect(x - 5, q, w + 10.4, 1.5); if (v === 1) { pot(c, x - 2, -y + 7, k); pot(c, x + 12, -y + 7, k + 2); } else if (v === 0) pot(c, x + 28, -y + 7, k + 5); else if (v === 3) { box(c, x + 4, -y - 1, 15, 8, '#8a5c3a'); box(c, x + 24, -y + 1, 9, 6, '#4a7a9a'); } if (v === 3) { const q = P[1]; edge(q, 2); clear(q); box(c, q[0], -q[1] - q[3] * 0.5, q[2], 1.4, frame); cooler(c, 72, 4); } else if (v !== 2) { cooler(c, [68, 70][v], [27, 9][v]); if (v === 0) { c.strokeStyle = '#c8ccc4'; c.lineWidth = 1.8; c.beginPath(); c.moveTo(91, -26); c.lineTo(94, -22); c.lineTo(94, 0); c.stroke(); } } else box(c, 78, -34, 9, 9, low); }
  if (kind === 'bal') { const [x, y, w, h] = P[0]; box(c, 3, -57, 94, 55, low); edge(P[0], 3); clear(P[0]); for (let q = 1, n = Math.round(w / 21); q < n; q++) box(c, x + (w * q) / n - 1.1, -y - h, 2.2, h, frame); box(c, x, -y - h + 7, w, 1.6, frame); box(c, 4, -21, 92, 18, panel); c.fillStyle = '#00000022'; for (let i = 9; i < 94; i += 7) c.fillRect(i, -20, 1.2, 16); if (v === 1) cooler(c, 68, 2.4); else if (v === 3) { cooler(c, 70, 28); box(c, 71, -26, 22, 1.6, frame); } else box(c, 4, -21, 92, 2, '#ffffff30'); c.globalAlpha = 0.85; if (v === 2) { for (const q of [14, 26, 70]) pot(c, q, -y, k + q); } if (v === 3) { box(c, 14, -y - 11, 22, 11, '#6a5a48'); box(c, 17, -y - 17, 13, 6, '#8a9a9c'); } c.globalAlpha = 1; }
  if (kind === 'pole') { for (const q of P) { edge(q); clear(q); box(c, q[0] + q[2] / 2 - 1, -q[1] - q[3], 2, q[3], frame); box(c, q[0] - 4, -q[1] + 2.4, q[2] + 8, 2.4, low); } for (const x of [6, 92]) box(c, x, -24, 1.8, 8, '#4a5458'); if (v === 1) washing(c, 2, 21, 95, 17, k); else if (v === 0) { washing(c, 2, 21, 52, 16, k + 9); cooler(c, 66, 3); } else if (v === 2) { box(c, 2, -21, 95, 1.6, '#c8c4b0'); cooler(c, 8, 2); washing(c, 74, 21, 22, 13, k + 2); } else { box(c, 2, -21, 95, 1.6, '#c8c4b0'); washing(c, 60, 21, 34, 17, k + 4); } }
  if (kind === 'open') { box(c, 5, -57, 90, 54, '#141b20'); edge(P[0], 2); clear(P[0]); { const [x, y, w, h] = P[0]; box(c, x + w / 2 - 1, -y - h, 2, h, frame); } if (v < 3) box(c, 66, -48, 20, 45, '#1f2a30'); else box(c, 12, -50, 20, 47, '#1f2a30'); if (v === 0) washing(c, 5, 54, 90, 17, k + 31); else if (v === 1) washing(c, 44, 54, 50, 26, k + 31); else box(c, 5, -54, 90, 1.4, '#8a8a7c'); if (v === 2) { box(c, 68, -30, 15, 26, '#c8d0cc'); box(c, 70, -26, 11, 9, '#8a9a9c'); } box(c, 3, -22, 94, 2.6, frame); c.fillStyle = panel; for (let i = 5; i < 96; i += 5.4) c.fillRect(i, -20, 1.8, 17); box(c, 2, -4, 96, 4, low); for (const q of [[10, 24, 82], [8], [], [58, 72]][v]) pot(c, q, -22, k + q); }
  if (kind === 'stair') { edge(P[0], 3); clear(P[0]); const [x, y, w, h] = P[0]; for (const q of [1, 2]) box(c, x + (w * q) / 3 - 0.9, -y - h, 1.8, h, panel); for (const q of [1, 2, 3]) box(c, x, -y - (h * q) / 4 - 0.9, w, 1.8, panel); pipe(c, 3, '#8a9494'); pipe(c, 40, '#8a9494'); }
}
const paintFace = (c, id) => { const one = (kind, v) => { const [u, q] = cellAt(kind, v), w = kind === 'stair' ? STAIR : BAY; c.save(); c.translate(u * STRIP[0], q * STRIP[1] + STOREY); c.beginPath(); c.rect(-1, -STOREY - 1, w + 2, STOREY + 2); c.clip(); cell(c, FACES[id], kind, v); c.restore(); }; for (let v = 0; v < MANY; v++) { for (const kind of KINDS) one(kind, v); one('stair', v); } };

// ── the shops ──
/** [how wide, what its board says, the board, its letters, the light that falls out of it, whether its board is lit from inside]. */
const SHOPS = {
  noodle: [114, '面馆', '#b4301f', '#ffe9a8', '#ffc06a'], fruit: [106, '水果', '#2f8a46', '#fff6d0', '#ffe2a8'], barber: [84, '理发', '#29557e', '#f0f6fa', '#e4f0f4'], pharmacy: [108, '药房', '#157a5c', '#f4fff8', '#dcfff0'],
  store: [122, '便利店', '#e2ecea', '#d2452c', '#e6fbff'], breakfast: [90, '早餐', '#d8942c', '#7a1f12', '#ffd08a'], tailor: [74, '裁缝', '#5a4a72', '#f4e4c4', '#ffcf92'], keys: [62, '配钥匙', '#c8b23a', '#2a2a2a', '#ffe0a0'],
  tools: [88, '五金', '#3f5a86', '#f0f0e4', '#fff0cc'], paper: [80, '文具', '#d86a7c', '#ffffff', '#fff4d8'], flowers: [80, '花店', '#e8dfc8', '#a83a5c', '#ffe4ec'], wash: [78, '洗衣', '#3a86a8', '#ffffff', '#e4f6ff'], door: [46, '', '', '', '#ffd9a0'],
};
const board = (c, id, W, on, mute) => { const [, says, back, ink] = SHOPS[id]; box(c, 0, -100, W, 25, '#20282c'); box(c, 1.5, -99, W - 3, 22, back); box(c, 1.5, -99, W - 3, 2, '#ffffff50'); box(c, 1.5, -79, W - 3, 2, '#00000038'); c.fillStyle = ink; c.font = `800 16px ${HEI}`; c.textAlign = 'center'; c.textBaseline = 'middle'; if (mute) { c.globalAlpha = 0.8; for (const q of [-13, 3]) c.fillRect(W / 2 + q, -93, 10, 11); c.globalAlpha = 1; } else { const n = [...says].length, gap = n > 2 ? 19 : 24; [...says].forEach((q, i) => c.fillText(q, W / 2 + (i - (n - 1) / 2) * gap, -87.6)); } if (!on) { box(c, 0, -100, W, 25, '#0a121a8c'); } };
const inside = (c, W, top, low) => { const g = c.createLinearGradient(0, -74, 0, 0); g.addColorStop(0, top); g.addColorStop(1, low); c.fillStyle = g; c.fillRect(4, -74, W - 8, 74); };
const goods = (c, x, y, w, k, cols, H = 9, step = 6.4) => { for (let i = 0; i * step < w - 3; i++) { const h = H * (0.7 + 0.5 * chance(k + i)); box(c, x + i * step, y - h, step - 1.6, h, cols[floor(chance(k + i * 3) * cols.length)]); } box(c, x - 1, y, w + 1, 1.8, '#00000040'); };
const tube = (c, x, w) => { box(c, x, -72, w, 2.2, '#ffffff'); };
const lampOver = (c, x, col = '#b03c2c') => { box(c, x - 0.5, -74, 1, 9, '#4a2a1c'); poly(c, col, x - 9, -58, x - 3, -65, x + 3, -65, x + 9, -58); };
const shutter = (c, W, k) => { const col = ['#66747a', '#5f7068', '#77695c', '#5a6880'][k % 4]; box(c, 3, -75, W - 6, 75, '#2a3236'); box(c, 5, -73, W - 10, 70, col); for (let y = 5; y < 72; y += 5) { box(c, 5, -y - 1.2, W - 10, 1.2, '#00000038'); box(c, 5, -y, W - 10, 0.9, '#ffffff1c'); } box(c, 5, -5.4, W - 10, 3.4, '#3a4448'); box(c, W / 2 - 5, -8, 10, 2, '#20282c'); if (k % 2) { box(c, W * 0.2, -50, 15, 11, '#d8d8c4'); box(c, W * 0.2 + 2, -47, 11, 1.2, '#8a8a7c'); box(c, W * 0.2 + 2, -44, 8, 1.2, '#8a8a7c'); } };
const FRONT = {
  noodle(c, W) { inside(c, W, '#ffd890', '#c07838'); // left the counter with its pots, over it a shelf with bowls; right the wall with what there is to eat, and room to go in
    box(c, 8, -54, 58, 2, '#8a4a2c'); for (let i = 0; i < 7; i++) { const x = 11 + i * 7.8; if (i % 3 === 2) { box(c, x, -61, 4, 7, ['#c85a40', '#5a8a7c'][i & 1]); box(c, x + 1.2, -63, 1.6, 2.4, '#f0e4c4'); } else for (let j = 0; j < 3 - (i & 1); j++) poly(c, j & 1 ? '#c8d8dc' : '#f2ecdc', x, -56.4 - j * 2.2, x + 6, -56.4 - j * 2.2, x + 4.6, -54.2 - j * 2.2, x + 1.4, -54.2 - j * 2.2); }
    box(c, 4, -30, 68, 30, '#8a4428'); for (const x of [6, 28, 50]) box(c, x, -26, 20, 21, '#7a3a22'); box(c, 4, -33, 71, 3.4, '#dca464'); for (const [x, w, h] of [[10, 22, 12], [38, 17, 15]]) { box(c, x, -33 - h, w, h, '#83939a'); box(c, x, -33 - h, w * 0.24, h, '#a8b6bc'); box(c, x - 1.4, -34.6 - h, w + 2.8, 2.2, '#c8d2d4'); box(c, x + w / 2 - 2, -36.4 - h, 4, 1.8, '#5a676c'); } poly(c, '#f4eee0', 60, -37, 67, -37, 65.4, -33, 61.6, -33);
    lampOver(c, 26); lampOver(c, 56); box(c, 82, -62, 24, 30, '#7a3a22'); box(c, 83.4, -60.6, 21.2, 27.2, '#fff0cc'); for (let i = 0; i < 6; i++) { box(c, 86, -57 + i * 4, 10 - (i % 3) * 1.6, 1.3, '#8a4a34'); box(c, 99, -57 + i * 4, 3.4, 1.3, '#c8402c'); } box(c, 78, -4, W - 82, 4, '#a06030'); },
  fruit(c, W) { inside(c, W, '#ffeec0', '#c09458'); tube(c, 12, W - 24); box(c, 8, -67.6, W - 16, 1.2, '#7a5a30');
    for (const x of [16, 38, 80]) { box(c, x - 0.4, -67, 0.8, 4, '#5a4a2a'); c.lineCap = 'round'; for (let j = 0; j < 5; j++) { c.strokeStyle = j & 1 ? '#c99a2c' : '#ecc94c'; c.lineWidth = 2.5; const a = (j - 2) * 3; c.beginPath(); c.moveTo(x + a * 0.14, -63); c.quadraticCurveTo(x + a * 1.3, -60, x + a * 0.9, -52.5); c.stroke(); } disc(c, x, -63, 1.6, '#6a5a2c'); } // bananas on their hook
    const ball = (x, y, q, col, low) => { disc(c, x, y, q, low); disc(c, x - q * 0.16, y - q * 0.2, q * 0.8, col); disc(c, x - q * 0.36, y - q * 0.42, q * 0.2, '#ffffff90'); }, F = [['#ee8c3a', '#b8601e'], ['#dc4a36', '#96281e'], ['#a8c84a', '#6e8e2a'], ['#ecc944', '#b08e22'], ['#8a4a90', '#5a2a60'], ['#f2b0a0', '#c07a6c'], ['#c8d46a', '#8e9a3a'], ['#c03a4a', '#7e1e2c']];
    box(c, 8, -43, W - 16, 2, '#7a5030'); for (let i = 0; i < 5; i++) { const x = 17 + i * 17.6; disc(c, x, -48, 5.6, '#2f6a34'); c.strokeStyle = '#5a9a4c'; c.lineWidth = 1; for (const q of [-2.6, 0, 2.6]) { c.beginPath(); c.moveTo(x, -53.4); c.quadraticCurveTo(x + q * 1.7, -48, x, -42.8); c.stroke(); } } // melons
    [[-28, 0], [-13, 3], [2, 6]].forEach(([y, k], r) => { for (let i = 0; i < 4; i++) { const w = (W - 14) / 4, x = 7 + i * w, [col, low] = F[(i * 3 + k) % 8]; for (let j = 0; j < 4; j++) ball(x + 4.4 + j * (w - 8.6) / 3, y - 7.4, 3.2, col, low); for (let j = 0; j < 3; j++) ball(x + 7 + j * (w - 14) / 2, y - 10.6, 3.2, col, low); box(c, x + 0.6, y - 5.4, w - 1.2, 7, '#8e6238'); box(c, x + 0.6, y - 5.4, w - 1.2, 1, '#b8864e'); if ((i + r) % 2) { box(c, x + w / 2 - 4, y - 4.4, 8, 4.4, '#fffbe8'); box(c, x + w / 2 - 2.4, y - 2.8, 4.8, 1, '#c8402c'); } } }); },
  barber(c, W) { inside(c, W, '#ccd8d8', '#8a9a9c'); tube(c, 8, 34); box(c, 4, -5, W - 8, 5, '#6e7e82');
    box(c, 7, -64, 17, 32, '#5a6e74'); box(c, 8.4, -62.6, 14.2, 29, '#a8c8cc'); poly(c, '#cfe4e6', 8.4, -42, 18, -62.6, 22, -62.6, 8.4, -34); box(c, 6, -31, 20, 2, '#4a5a5e'); for (let i = 0; i < 4; i++) box(c, 8 + i * 4, -31 - 4 - (i & 1) * 2, 2.6, 4 + (i & 1) * 2, ['#3a86a8', '#d8a83c', '#c84a5c', '#5a9a7c'][i]);
    // the chair, from its side: foot, column, seat, arm, back, head rest, a plate for one's feet
    poly(c, '#59666b', 23, -4, 41, -4, 38, -7, 26, -7); box(c, 30.4, -15, 3.4, 9, '#8a979b'); poly(c, '#b03a2c', 21, -21, 41, -21, 42, -15, 23, -15); poly(c, '#c84a38', 37, -21, 43, -21, 48, -42, 42.6, -43); poly(c, '#b03a2c', 43.4, -45, 48.6, -44, 49.6, -51, 44.6, -52); c.strokeStyle = '#3a464a'; c.lineCap = 'round'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(25.6, -29); c.lineTo(38, -29); c.moveTo(27, -29); c.lineTo(27, -21); c.stroke(); c.lineWidth = 1.8; c.beginPath(); c.moveTo(22.4, -17); c.lineTo(16.6, -9); c.lineTo(13, -9.6); c.stroke();
    box(c, 50, -74, 19, 74, '#2f4a56'); box(c, 52.4, -71, 14.2, 63, '#b4d0d2'); poly(c, '#ffffff38', 52.4, -30, 66.6, -58, 66.6, -46, 52.4, -18); box(c, 53.8, -38, 1.6, 9, '#4a5a5e'); box(c, W - 15, -76, 11, 76, '#42565e'); },
  pharmacy(c, W) { inside(c, W, '#d2e8de', '#94b8ac'); tube(c, 10, W - 20); for (const y of [-54, -41, -28]) goods(c, 9, y, W - 40, y, ['#ffffff', '#3f9a78', '#e8a0a0', '#6aa8c8', '#f0e8c0', '#ffffff'], 8, 6); box(c, 8, -23, W - 40, 23, '#e8f4f0'); box(c, 8, -24, W - 40, 2.4, '#3f9a78'); box(c, W - 29, -74, 24, 74, '#2a5a4c'); box(c, W - 26, -70, 18, 64, '#b4dccc'); box(c, W - 20, -52, 6, 2.2, '#157a5c'); box(c, W - 18.1, -53.9, 2.2, 6, '#157a5c'); for (const x of [14, 34, 54]) { box(c, x, -30, 10, 5.4, '#ffffff'); box(c, x + 1.4, -28.4, 7, 1, '#3f9a78'); } box(c, 58, -34, 9, 9.4, '#33464a'); for (let i = 0; i < 6; i++) box(c, 9 + i * 11, -20, 9, 16, '#ffffff90'); },
  store(c, W) { inside(c, W, '#dbe9ec', '#a4bec4'); tube(c, 8, W - 16); for (const y of [-52, -38, -24, -10]) goods(c, 9, y, 48, y * 3, ['#e85a48', '#f0c23c', '#4a9ac8', '#5ab070', '#ffffff', '#e88ab0'], 8.5, 5.4); box(c, 60, -66, 26, 62, '#8ac8d0'); box(c, 62, -64, 22, 58, '#cfeef0'); for (let j = 0; j < 4; j++) goods(c, 63.5, -52 + j * 14, 20, j * 5, ['#e8603c', '#3a9a70', '#f0d04a', '#3f6ac0'], 9, 4.8); box(c, W - 32, -74, 27, 74, '#9ab4b8'); box(c, W - 29.6, -72, 10, 68, '#bcd8dc'); box(c, W - 18, -72, 10, 68, '#bcd8dc'); box(c, 4, -76, W - 8, 3, '#2f9a6a'); box(c, 4, -73, W - 8, 1.4, '#e8803c'); box(c, W - 28.6, -46, 8, 10, '#e85a48'); box(c, W - 17, -40, 8, 7, '#f0c23c'); for (let i = 0; i < 4; i++) box(c, 9, -51 + i * 14, 48, 1.4, '#ffd24a'); },
  breakfast(c, W) { inside(c, W, '#ffdc9c', '#b87838'); box(c, 4, -28, W - 34, 28, '#c89048'); for (const x of [14, 38]) for (let i = 0; i < 4; i++) { box(c, x, -33 - i * 6, 20, 5.2, '#d8b070'); box(c, x, -33 - i * 6, 20, 1, '#8a5c30'); } lampOver(c, 44, '#d8942c'); box(c, W - 27, -62, 19, 26, '#fff4d8'); for (let i = 0; i < 5; i++) box(c, W - 24, -58 + i * 4.4, 13, 1.2, '#a85a2c'); disc(c, W - 18, -20, 8, '#8a949c'); box(c, W - 26, -20, 16, 20, '#6a747c'); for (let i = 0; i < 4; i++) disc(c, 62 - i * 0.4, -30 - i, 1.6, '#fff4e0'); },
  tailor(c, W) { inside(c, W, '#ffdca8', '#a87048'); lampOver(c, 26, '#3f6a5c'); box(c, 6, -66, W - 12, 1.6, '#7a5030'); for (const [x, col, l] of [[40, '#b0484c', 30], [51, '#3f6a86', 34], [61, '#d8c49a', 28]]) poly(c, col, x, -64, x + 7, -64, x + 10, -60, x + 8, -57, x + 9, -64 + l, x - 2, -64 + l, x - 1, -57, x - 3, -60); box(c, 7, -22, 34, 3, '#7a4a2c'); box(c, 10, -19, 2, 19, '#4a3020'); box(c, 36, -19, 2, 19, '#4a3020'); box(c, 13, -26, 22, 4, '#20282c'); box(c, 28, -36, 5, 11, '#20282c'); box(c, 13, -37, 18, 4, '#20282c'); disc(c, 34, -33, 3.4, '#8a9498'); box(c, 13, -31, 3, 6, '#20282c'); for (let i = 0; i < 6; i++) box(c, 8 + i * 4.6, -52, 3, 5, ['#c84a4a', '#4a8ac0', '#e8c04a', '#6aa06a', '#ffffff', '#8a5aa0'][i]); box(c, 7, -47, 29, 1.6, '#7a5030'); box(c, 44, -20, 20, 12, '#8a5a7a'); box(c, 44, -8, 20, 2, '#5a3a24'); },
  keys(c, W) { inside(c, W, '#ffe8b0', '#9a7448'); for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) { const x = 11 + i * 7.6, y = -66 + j * 9; disc(c, x, y, 1.9, '#a8782a'); disc(c, x, y, 0.7, '#ffe8b0'); box(c, x - 0.6, y + 1, 1.2, 5, '#a8782a'); box(c, x, y + 4.4, 1.6, 1, '#a8782a'); } box(c, 4, -26, W - 8, 26, '#5a6a78'); box(c, 4, -28, W - 8, 3, '#9aa8b0'); box(c, 14, -36, 13, 8, '#c84a3c'); disc(c, 31, -32, 3.6, '#8a949c'); },
  tools(c, W) { inside(c, W, '#fff0d0', '#9a8058'); tube(c, 10, W - 20); goods(c, 8, -46, W - 16, 4, ['#c84a34', '#3f6aa0', '#8a9498', '#e0a83c'], 11, 8); goods(c, 8, -28, W - 16, 9, ['#8a9498', '#c84a34', '#4a7a5c'], 9, 7); box(c, 8, -20, W - 16, 20, '#5a4a3c'); },
  paper(c, W) { inside(c, W, '#fff6e0', '#b89a70'); goods(c, 8, -48, W - 16, 14, ['#e86a7c', '#4aa0c0', '#f0c84a', '#7ab868', '#ffffff'], 12, 4.4); goods(c, 8, -28, W - 16, 21, ['#4a6ab0', '#e8884a', '#ffffff', '#58a890'], 11, 4.4); box(c, 8, -20, W - 16, 20, '#a8764a'); },
  flowers(c, W) { inside(c, W, '#fff0ec', '#a89080'); tube(c, 10, W - 20); for (const [y, n, k] of [[-30, 5, 1], [-6, 5, 7]]) for (let i = 0; i < n; i++) { const x = 13 + i * 13.4, col = ['#e8587c', '#f4c04a', '#ffffff', '#c06ad0', '#f08a5c'][(i + k) % 5]; poly(c, '#7a8c94', x - 4.6, y - 8, x + 4.6, y - 8, x + 3.4, y + 6, x - 3.4, y + 6); c.fillStyle = '#3f8a50'; for (const q of [-1, 0, 1]) { c.beginPath(); c.ellipse(x + q * 3, y - 13, 2, 7, q * 0.5, 0, TAU); c.fill(); } for (const [a, b] of [[-5, -18], [0, -21], [5, -18], [-2, -15], [3, -14]]) disc(c, x + a, y + b, 2.8, col); } },
  wash(c, W) { inside(c, W, '#d0dfe6', '#90a6b2'); tube(c, 10, W - 20); for (const x of [10, 40]) for (const y of [-36, -4]) { box(c, x, y - 27, 27, 29, '#e8f0f4'); box(c, x, y - 27, 27, 4, '#3a86a8'); disc(c, x + 13.5, y - 11, 9, '#8aa4b0'); disc(c, x + 13.5, y - 11, 6.6, '#2f5a70'); } },
};
/** One shop, or the door between two of them, on a sheet of its width by GROUND; `on`: still open; `mute`: a board without words, for where it is too small to read. */
function paintShop(c, id, on, k = 0, mute = false) {
  const W = SHOPS[id][0]; c.translate(0, GROUND); box(c, 0, -GROUND, W, GROUND, '#39403f');
  if (id === 'door') { box(c, 0, -GROUND, W, GROUND, '#6c6a60'); box(c, 0, -GROUND, W, 6, '#8a887c'); box(c, 2, -80, 42, 5, '#8a887c'); box(c, 7, -74, 32, 74, '#23292c'); const g = c.createLinearGradient(0, -74, 0, 0); g.addColorStop(0, '#d8a860'); g.addColorStop(1, '#5a4430'); c.fillStyle = g; c.fillRect(10, -71, 26, 71); for (let i = 0; i < 5; i++) box(c, 10, -4 - i * 5, 26 - i * 3, 1.6, '#3a2c20'); c.fillStyle = '#2f5a50'; for (let i = 0; i <= 5; i++) c.fillRect(9.4 + i * 5.2, -71, 1.8, 71); for (const y of [-70, -46, -20]) c.fillRect(10, y, 26, 2); box(c, 15, -92, 16, 8, '#2f5f8c'); box(c, 15.8, -91.2, 14.4, 6.4, '#3a6f9e'); for (const x of [19, 23, 27]) box(c, x - 1, -90, 2, 4, '#e8f0f4'); box(c, 40.6, -58, 4.4, 9, '#2a3236'); for (let i = 0; i < 3; i++) box(c, 41.4, -56.6 + i * 2.4, 2.8, 1.2, '#a8d8b0'); return; }
  if (on) { FRONT[id](c, W); box(c, 0, -76, 4, 76, '#4a5452'); box(c, W - 4, -76, 4, 76, '#4a5452'); box(c, 4, -76, W - 8, 4, '#00000040'); } else shutter(c, W, k + W);
  board(c, id, W, on, mute);
}

// ── what stands on the pavement: [how wide, how high, drawing] ──
const wheel = (c, x, r) => { c.strokeStyle = '#0c1216'; c.lineWidth = 2.6; c.beginPath(); c.arc(x, -r - 1, r, 0, TAU); c.stroke(); disc(c, x, -r - 1, r * 0.42, '#5a666c'); disc(c, x, -r - 1, 1.4, '#20282c'); };
const THINGS = {
  bikes: [102, 42, (c) => { bike(c, 0, '#e8c230'); bike(c, 42, '#3a9ad8'); }], bike: [60, 42, (c) => bike(c, 0, '#3fb48a')], bikeB: [60, 42, (c) => bike(c, 0, '#e8c230')],
  scooter: [66, 44, (c) => { wheel(c, 12, 8); wheel(c, 52, 8); poly(c, '#c04a3c', 4, -16, 8, -24, 26, -25, 30, -10, 42, -10, 47, -34, 52, -34, 50, -16, 44, -5, 20, -5, 17, -14); box(c, 6, -29, 24, 4.6, '#1c2428'); box(c, 44, -39, 5, 6, '#2a3236'); box(c, 40, -41, 8, 2, '#1c2428'); box(c, 50, -31, 4, 4, '#f0e8c8'); box(c, 0, -37, 13, 10, '#33557a'); }],
  scooterB: [66, 44, (c) => { wheel(c, 12, 8); wheel(c, 52, 8); poly(c, '#d8dcd4', 4, -16, 8, -24, 26, -25, 30, -10, 42, -10, 47, -34, 52, -34, 50, -16, 44, -5, 20, -5, 17, -14); box(c, 6, -29, 24, 4.6, '#7a3a2c'); box(c, 44, -39, 5, 6, '#2a3236'); box(c, 40, -41, 8, 2, '#1c2428'); box(c, 50, -31, 4, 4, '#f0e8c8'); }],
  stools: [70, 30, (c) => { const stool = (x, col) => { box(c, x, -14, 13, 3, col); poly(c, col, x + 1, -11, x + 3.6, -11, x + 2, 0, x - 0.8, 0); poly(c, col, x + 9.4, -11, x + 12, -11, x + 13.8, 0, x + 11, 0); }; stool(2, '#c8402c'); stool(54, '#c8402c'); box(c, 18, -25, 34, 3, '#e4dcc4'); box(c, 21, -22, 2, 22, '#8a8474'); box(c, 47, -22, 2, 22, '#8a8474'); stool(28, '#2f78b0'); box(c, 25, -30, 6, 5, '#d8e0dc'); box(c, 38, -31, 3, 6, '#b03c2c'); }],
  stack: [28, 40, (c) => { for (let i = 0; i < 6; i++) { box(c, 6, -13 - i * 4, 14, 2.8, i % 2 ? '#c8402c' : '#2f78b0'); } poly(c, '#2f78b0', 7, -13, 10, -13, 8, 0, 5, 0); poly(c, '#2f78b0', 16, -13, 19, -13, 21, 0, 18, 0); }],
  crates: [52, 26, (c) => { const crate = (x, y, col) => { box(c, x, y - 12, 22, 12, col); c.fillStyle = '#00000048'; for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) c.fillRect(x + 2.4 + i * 4.8, y - 10 + j * 4.6, 3, 2.8); box(c, x, y - 12, 22, 1.4, '#ffffff38'); }; crate(2, 0, '#3f7ab0'); crate(26, 0, '#3f7ab0'); crate(12, -12.6, '#c85a34'); }],
};

// ── what lights the street: small lamps on the house fronts, over the boards, and cables from house to house ──
const STEEL = '#262e33';
/** How wide and high its sheet is, where on it its foot is (x, 2 over its lower edge), and where light falls out of it: so far aside, so high over the ground. It hangs over the house door, under the first window of the stairs. */
const LAMP = { W: 50, H: 40, x: 10, out: 21, up: 101, draw(c) { box(c, -3, -30, 5, 16, STEEL); poly(c, STEEL, 0, -27.3, 21, -31.1, 21, -28.9, 0, -24.7); box(c, 20, -31, 2, 5, STEEL); poly(c, '#3a4c4c', 18, -26, 24, -26, 31, -17, 11, -17); poly(c, '#fff3cf', 12, -17, 30, -17, 27, -14.6, 15, -14.6); } };

return { STOREY, GROUND, BAY, STAIR, FACES, STRIP, VARIANTS, cellAt, PANES, paintFace, SHOPS, paintShop, THINGS, LAMP };
})();

// ──────────── window/js/land.js ────────────
AmbientLib['land'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.



const { max, min, round } = Math;
const clamp = (x, a, b) => max(a, min(b, x));
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), mix = (a, b, u) => { const A = hex(a), B = hex(b); return `#${A.map((v, i) => round(v + (B[i] - v) * clamp(u, 0, 1)).toString(16).padStart(2, '0')).join('')}`; }, al = (h, a) => `${h.slice(0, 7)}${round(clamp(a, 0, 1) * 255).toString(16).padStart(2, '0')}`;
const fill = (g, stops) => { for (const [o, k] of stops) g.addColorStop(o, k); return g; };
const down = (c, y0, y1, ...s) => fill(c.createLinearGradient(0, y0, 0, y1), s), over = (c, x0, x1, ...s) => fill(c.createLinearGradient(x0, 0, x1, 0), s), slant = (c, x0, y0, x1, y1, ...s) => fill(c.createLinearGradient(x0, y0, x1, y1), s), round_ = (c, x, y, r, ...s) => fill(c.createRadialGradient(x, y, 0, x, y, r), s);
const shape = (c, f, draw) => { c.beginPath(); draw(c); c.fillStyle = f; c.fill(); };

return { clamp, hex, mix, al, down, over, slant, round_, shape };
})();

// ──────────── window/js/kit.js ────────────
AmbientLib['kit'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { al, down, mix, shape } = AmbientLib['land'];




const { sin, cos, max, min, abs, hypot, floor, round, PI } = Math, TAU = PI * 2;
function dice(seed) { let s = (seed * 2654435761) >>> 0; const f = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; f.in = (a, b) => a + (b - a) * f(); return f; }
const chance = (n) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - floor(s); }, lerp = (a, b, u) => a + (b - a) * u, soft = (x) => { const u = min(1, max(0, x)); return u * u * (3 - 2 * u); };
const poly = (c, pts) => { pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
/** Points on a smooth curve through `pts` (each may carry more numbers, a width for one), `n` for each stretch. */
function curve(pts, n = 8) { const out = [], at = (i) => pts[min(pts.length - 1, max(0, i))]; for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < n; k++) { const u = k / n, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; out.push(b.map((_, j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * u + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * u * u + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * u ** 3))); } out.push([...pts.at(-1)]); return out; }
/** A ribbon along points [x, y, half its width]: a stem, a branch, a root, a crack. */
function ribbon(c, fill, pts) {
  const L = [], Q = []; pts.forEach(([x, y, w], i) => { const a = pts[max(0, i - 1)], b = pts[min(pts.length - 1, i + 1)], m = hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / m, ny = (b[0] - a[0]) / m; L.push([x + nx * w, y + ny * w]); Q.push([x - nx * w, y - ny * w]); }); shape(c, fill, (q) => poly(q, [...L, ...Q.reverse()]));
}

// ── pines ──
/** Each kind as large as 1, its root at (0, 0), growing up (minus) and to the right: `stems` [x, y, half the width], `arms` that carry a crown each, `crowns` [x, y, half the width, height, in front?]. Every arm ends under its crown. */
const PINES = [
  // an old one that holds one arm out
  { stems: [[[0, 0.008, 0.046], [0.02, -0.2, 0.036], [0.12, -0.4, 0.03], [0.06, -0.62, 0.022], [0.1, -0.86, 0.012]]], arms: [[[0.115, -0.37, 0.02], [0.3, -0.45, 0.015], [0.54, -0.45, 0.007]], [[0.075, -0.57, 0.017], [-0.1, -0.67, 0.012], [-0.29, -0.65, 0.006]], [[0.065, -0.66, 0.014], [0.2, -0.75, 0.01], [0.36, -0.75, 0.005]]], crowns: [[-0.3, -0.64, 0.27, 0.12, 0], [0.39, -0.74, 0.23, 0.11, 0], [0.56, -0.44, 0.27, 0.12, 1], [0.09, -0.84, 0.28, 0.15, 1]] },
  // one that the wind has pushed over
  { stems: [[[0, 0.008, 0.046], [-0.05, -0.18, 0.037], [0.04, -0.38, 0.03], [0.26, -0.51, 0.022], [0.52, -0.57, 0.011]]], arms: [[[0, -0.3, 0.019], [0.16, -0.31, 0.014], [0.36, -0.26, 0.006]], [[0.13, -0.44, 0.018], [0.12, -0.6, 0.013], [0.2, -0.72, 0.006]]], crowns: [[0.2, -0.7, 0.27, 0.13, 0], [0.38, -0.25, 0.2, 0.09, 1], [0.6, -0.55, 0.3, 0.13, 1]] },
  // a tall one in storeys
  { stems: [[[0, 0.008, 0.042], [0.025, -0.3, 0.032], [-0.02, -0.6, 0.024], [0.03, -0.88, 0.015], [0.02, -1.08, 0.008]]], arms: [[[0.02, -0.34, 0.016], [0.14, -0.42, 0.011], [0.29, -0.41, 0.005]], [[0.0, -0.5, 0.015], [-0.13, -0.58, 0.01], [-0.27, -0.57, 0.005]], [[-0.015, -0.66, 0.013], [0.1, -0.74, 0.009], [0.22, -0.73, 0.004]], [[0.015, -0.8, 0.01], [-0.08, -0.87, 0.007], [-0.18, -0.86, 0.004]]], crowns: [[-0.19, -0.85, 0.16, 0.08, 0], [0.31, -0.4, 0.22, 0.1, 1], [-0.28, -0.56, 0.21, 0.1, 1], [0.23, -0.72, 0.18, 0.09, 1], [0.02, -1.04, 0.18, 0.13, 1]] },
  // one that hangs out of a wall
  { stems: [[[-0.03, 0.008, 0.042], [0.14, -0.05, 0.036], [0.34, -0.02, 0.028], [0.54, 0.08, 0.018], [0.76, 0.07, 0.008]]], arms: [[[0.17, -0.05, 0.018], [0.2, -0.18, 0.013], [0.28, -0.27, 0.006]], [[0.4, 0.0, 0.015], [0.48, -0.1, 0.01], [0.6, -0.13, 0.005]], [[0.5, 0.06, 0.013], [0.54, 0.18, 0.009], [0.64, 0.23, 0.004]]], crowns: [[0.29, -0.25, 0.25, 0.12, 0], [0.62, -0.11, 0.23, 0.1, 0], [0.66, 0.25, 0.18, 0.08, 1], [0.84, 0.08, 0.22, 0.1, 1]] },
  // two from one root
  { stems: [[[0, 0.008, 0.038], [-0.09, -0.2, 0.03], [-0.12, -0.45, 0.022], [-0.05, -0.7, 0.01]], [[0.02, 0.008, 0.034], [0.1, -0.14, 0.027], [0.26, -0.3, 0.019], [0.36, -0.5, 0.009]]], arms: [[[-0.115, -0.4, 0.015], [-0.24, -0.48, 0.01], [-0.36, -0.47, 0.005]], [[-0.115, -0.48, 0.013], [0.0, -0.54, 0.009], [0.1, -0.52, 0.004]]], crowns: [[0.1, -0.51, 0.17, 0.08, 0], [-0.37, -0.46, 0.21, 0.1, 1], [-0.05, -0.68, 0.26, 0.14, 1], [0.38, -0.48, 0.25, 0.12, 1]] },
  // a low broad one
  { stems: [[[0, 0.008, 0.05], [0.06, -0.13, 0.04], [0.0, -0.28, 0.029], [0.06, -0.42, 0.014]]], arms: [[[0.045, -0.18, 0.02], [0.2, -0.26, 0.014], [0.35, -0.25, 0.006]], [[0.005, -0.26, 0.018], [-0.14, -0.33, 0.012], [-0.3, -0.31, 0.006]]], crowns: [[-0.31, -0.3, 0.24, 0.11, 0], [0.37, -0.24, 0.24, 0.11, 1], [0.05, -0.4, 0.29, 0.15, 1]] },
];
/** A crown: a flat cushion with lobes above and a soft lower edge; the side to the light is a second cushion that lies in the first. */
function crown_(c, x, y, W, H, { deep, lit }, light, r) {
  const n = max(4, round((W / H) * 2.4)), top = Array.from({ length: n + 1 }, (_, i) => { const t = PI * (1 - i / n), k = 0.86 + 0.2 * r(); return [cos(t) * (i === 0 || i === n ? 1 : 0.98), -(sin(t) ** 0.8) * (i === 0 || i === n ? 0 : k)]; });
  const draw = (dx, dy, k) => (q) => { const at = ([u, v]) => [x + dx + u * W * k, y + dy + v * H * k]; q.moveTo(...at(top[0])); for (let i = 1; i <= n; i++) { const a = at(top[i - 1]), b = at(top[i]), m = hypot(b[0] - a[0], b[1] - a[1]) || 1; q.quadraticCurveTo((a[0] + b[0]) / 2 + ((b[1] - a[1]) / m) * m * 0.42, (a[1] + b[1]) / 2 - ((b[0] - a[0]) / m) * m * 0.42, ...b); } const [Lx, Ly] = at([-1, 0]), [Rx, Ry] = at([1, 0]); q.bezierCurveTo(Rx - W * 0.5 * k, Ry + H * 0.34 * k, Lx + W * 0.5 * k, Ly + H * 0.3 * k, Lx, Ly); q.closePath(); };
  shape(c, down(c, y - H, y + H * 0.3, [0, mix(deep, lit, 0.35)], [1, deep]), draw(0, 0, 1)); c.save(); c.beginPath(); draw(0, 0, 1)(c); c.clip(); shape(c, down(c, y - H * 1.1, y + H * 0.05, [0, lit], [1, mix(deep, lit, 0.45)]), draw(light * W * 0.12, -H * 0.3, 0.9)); c.restore();
}
/** A pine of a kind, `s` high about, its root at (x, y) in the rock. `flip`: which way it grows; `light`: where the light is, -1 left, 1 right; `slope`: how the ground falls there to the right (its roots follow it). */
function pine(c, x, y, s, kind, { deep, lit, stem }, { flip = 1, light = -1, slope = 0, seed = 1 } = {}) {
  const { stems, arms, crowns } = PINES[kind % PINES.length], r = dice(seed * 13 + kind), at = ([u, v, ...o]) => [x + flip * u * s, y + v * s, ...o.map((w) => w * s)], bark = mix(stem, lit, 0.3), wall = kind % PINES.length === 3, mine = (a) => crowns.reduce((m, q) => (hypot(q[0] - a.at(-1)[0], q[1] - a.at(-1)[1]) < hypot(m[0] - a.at(-1)[0], m[1] - a.at(-1)[1]) ? q : m)), branch = (a) => ribbon(c, stem, curve(a.map(at), 8));
  for (const [u, v, W, H, f] of [...arms.filter((a) => !mine(a)[4]).map(branch), ...crowns].filter(Boolean)) if (!f) { const [X, Y] = at([u, v]); crown_(c, X, Y, W * s, H * s, { deep: mix(deep, stem, 0.25), lit: mix(lit, deep, 0.4) }, light, r); }
  for (const a of arms) if (mine(a)[4]) branch(a);
  for (const q of stems) { const p = curve(q.map(at), 10); ribbon(c, stem, p); if (s > 40) ribbon(c, bark, p.slice(4).map(([X, Y, w], i, l) => [X + light * w * 0.48, Y, w * 0.3 * min(1, i / 6, (l.length - 1 - i) / 6)])); }
  // it holds on with its roots, that go over the ground and into it
  for (const [d, long, w] of wall ? [[-1, 0.12, 0.024], [1, 0.11, 0.022]] : [[-1, 0.15, 0.022], [1, 0.17, 0.024], [0.2, 0.07, 0.02]]) ribbon(c, stem, curve((wall ? [[0.05, -0.015, w], [-0.01, d * long * 0.45, w * 0.8], [-0.035, d * long, w * 0.1]] : [[stems[0][1][0] * flip * 0.62, -0.13, w * 0.5], [d * 0.03 + stems[0][1][0] * flip * 0.2, -0.035, w], [d * long * 0.66, 0.012, w * 0.6], [d * long, 0.036, w * 0.08]]).map(([u, v, e]) => [x + (wall ? flip * u : u) * s, y + (v + (wall ? 0 : u * slope)) * s, e * s]), 6));
  for (const [u, v, W, H, f] of crowns) if (f) { const [X, Y] = at([u, v]); crown_(c, X, Y, W * s, H * s, { deep, lit }, light, r); }
}

// ── rock ──
/** A rock from its outline and the ridges on it: `left` and `right` from the summit down, `ridges` lines from the summit to the foot between them; the faces between two lines are the lighter the nearer they are to the light, and there is never a gap or an edge that ends in a face. All in [x, y] of the rock's own size, W wide, H high; (x, foot) the middle of its foot. */
function crag(c, x, foot, W, H, { left, right, ridges, cracks = [] }, { lit, dark, low, rim }, { flip = 1, light = -1, fine = true } = {}) {
  const at = ([u, v]) => [x + flip * u * W, foot - H + v * H], lines = [left, ...ridges, right].map((l) => l.map(at)); if (flip < 0) lines.reverse(); const n = lines.length - 1, y0 = min(...lines.flat().map((q) => q[1])), tone = (i) => { const u = n > 1 ? i / (n - 1) : 0; return mix(lit, dark, light < 0 ? u : 1 - u); };
  const grade = (k) => down(c, y0, foot, [0, k], [0.45, mix(k, low, 0.22)], [1, low]);
  shape(c, grade(tone(floor(n / 2))), (q) => poly(q, [...lines[0], ...lines[n].slice().reverse()])); for (let i = 0; i < n; i++) shape(c, grade(tone(i)), (q) => poly(q, [...lines[i], ...lines[i + 1].slice().reverse()]));
  if (fine) for (const l of cracks) { const p = l.map(at); ribbon(c, al(mix(dark, '#000000', 0.12), 0.55), p.map(([X, Y], i) => [X, Y, max(0.35, W * 0.006) * (1 - i / (p.length - 0.6))])); }
  const edge = light < 0 ? lines[0] : lines[n], w = max(0.5, W * 0.0075); ribbon(c, down(c, y0, foot, [0, rim], [0.3, al(rim, 0.75)], [0.85, al(rim, 0)]), edge.map(([X, Y], i) => [X - light * w, Y + w * (i ? 0 : 1), w * min(1, 0.12 + i * 0.6)]));
}
/** Outlines for `crag`. CRAGS are massive: a high one with a shoulder, one with a step, a blunt one. SPIRES are steep and slim, each broken off in its own way: slanting, split into two heads, with a shoulder, a needle, a block that has lost a corner. */
const CRAGS = [
  { left: [[-0.2, 0.06], [-0.27, 0.12], [-0.24, 0.24], [-0.33, 0.3], [-0.35, 0.48], [-0.42, 0.56], [-0.44, 0.8], [-0.5, 1]], right: [[0.13, 0.045], [0.2, 0.07], [0.23, 0.2], [0.3, 0.25], [0.29, 0.42], [0.38, 0.5], [0.37, 0.72], [0.46, 1]], ridges: [[[-0.1, 0.012], [-0.12, 0.14], [-0.05, 0.28], [-0.14, 0.46], [-0.08, 0.68], [-0.14, 1]], [[0.06, 0], [0.09, 0.1], [0.04, 0.22], [0.13, 0.36], [0.09, 0.56], [0.17, 0.74], [0.14, 1]]], cracks: [[[-0.05, 0.28], [0.0, 0.36], [-0.015, 0.47]], [[0.09, 0.56], [0.045, 0.63], [0.06, 0.74]]] },
  { left: [[-0.04, 0.005], [-0.13, 0.035], [-0.15, 0.2], [-0.31, 0.235], [-0.34, 0.4], [-0.29, 0.5], [-0.38, 0.62], [-0.41, 0.82], [-0.5, 1]], right: [[0.1, 0.01], [0.17, 0.09], [0.15, 0.26], [0.25, 0.34], [0.24, 0.56], [0.34, 0.65], [0.36, 0.84], [0.44, 1]], ridges: [[[0.01, 0], [-0.03, 0.12], [-0.06, 0.23], [-0.16, 0.31], [-0.12, 0.5], [-0.2, 0.7], [-0.17, 1]], [[0.06, 0.005], [0.06, 0.14], [0.02, 0.28], [0.1, 0.42], [0.05, 0.6], [0.14, 0.78], [0.1, 1]]], cracks: [[[-0.16, 0.31], [-0.22, 0.38], [-0.21, 0.5]]] },
  { left: [[-0.26, 0.09], [-0.32, 0.13], [-0.36, 0.28], [-0.33, 0.37], [-0.43, 0.5], [-0.42, 0.7], [-0.54, 1]], right: [[0.17, 0.025], [0.27, 0.06], [0.26, 0.28], [0.36, 0.38], [0.38, 0.66], [0.48, 1]], ridges: [[[-0.08, 0], [-0.12, 0.16], [-0.04, 0.34], [-0.14, 0.52], [-0.08, 0.74], [-0.14, 1]], [[0.1, 0.01], [0.15, 0.14], [0.1, 0.3], [0.2, 0.46], [0.14, 0.68], [0.24, 1]]], cracks: [[[-0.04, 0.34], [0.01, 0.42], [-0.01, 0.55]]] },
];
const SPIRES = [
  { left: [[-0.2, 0.105], [-0.22, 0.24], [-0.18, 0.3], [-0.25, 0.52], [-0.24, 0.7], [-0.32, 1]], right: [[0.17, 0.022], [0.2, 0.16], [0.24, 0.2], [0.22, 0.44], [0.3, 0.52], [0.29, 0.76], [0.36, 1]], ridges: [[[-0.06, 0.05], [-0.09, 0.2], [-0.03, 0.38], [-0.1, 0.6], [-0.07, 1]], [[0.08, 0], [0.1, 0.14], [0.05, 0.32], [0.12, 0.5], [0.08, 0.74], [0.13, 1]]], cracks: [[[0.05, 0.32], [0.0, 0.38], [0.012, 0.47]]] },
  { left: [[-0.19, 0.055], [-0.23, 0.12], [-0.21, 0.3], [-0.28, 0.36], [-0.27, 0.6], [-0.36, 0.68], [-0.38, 1]], right: [[0.13, 0.058], [0.19, 0.09], [0.2, 0.26], [0.26, 0.33], [0.25, 0.58], [0.33, 0.7], [0.36, 1]], ridges: [[[-0.1, 0], [-0.11, 0.1], [-0.06, 0.22], [-0.1, 0.42], [-0.05, 0.66], [-0.1, 1]], [[0.02, 0.135], [0.03, 0.2], [0.0, 0.34], [0.08, 0.52], [0.04, 0.74], [0.1, 1]]], cracks: [[[0.02, 0.135], [0.0, 0.2], [-0.02, 0.31]]] },
  { left: [[-0.2, 0.05], [-0.23, 0.14], [-0.2, 0.28], [-0.26, 0.46], [-0.25, 0.66], [-0.32, 1]], right: [[0.1, 0.085], [0.12, 0.24], [0.105, 0.4], [0.2, 0.43], [0.27, 0.49], [0.26, 0.66], [0.34, 0.76], [0.37, 1]], ridges: [[[-0.08, 0], [-0.11, 0.12], [-0.05, 0.27], [-0.11, 0.47], [-0.06, 0.7], [-0.1, 1]], [[0.03, 0.02], [0.05, 0.18], [0.02, 0.34], [0.1, 0.47], [0.07, 0.62], [0.14, 0.8], [0.12, 1]]], cracks: [[[0.07, 0.62], [0.03, 0.68], [0.04, 0.77]]] },
  { left: [[-0.05, 0.03], [-0.1, 0.12], [-0.09, 0.3], [-0.17, 0.42], [-0.16, 0.62], [-0.26, 0.74], [-0.3, 1]], right: [[0.055, 0.05], [0.09, 0.16], [0.08, 0.34], [0.16, 0.48], [0.17, 0.7], [0.27, 0.82], [0.3, 1]], ridges: [[[0, 0], [-0.03, 0.16], [0.01, 0.36], [-0.05, 0.56], [-0.02, 0.78], [-0.06, 1]]], cracks: [] },
  { left: [[-0.24, 0.02], [-0.26, 0.2], [-0.3, 0.26], [-0.28, 0.5], [-0.36, 0.62], [-0.38, 1]], right: [[0.2, 0.12], [0.24, 0.26], [0.22, 0.42], [0.3, 0.5], [0.31, 0.78], [0.38, 1]], ridges: [[[-0.1, 0], [-0.13, 0.16], [-0.07, 0.34], [-0.14, 0.56], [-0.1, 1]], [[0.05, 0.055], [0.04, 0.16], [0.1, 0.3], [0.05, 0.52], [0.12, 0.76], [0.1, 1]]], cracks: [[[-0.07, 0.34], [-0.02, 0.41], [-0.035, 0.52]]] },
];
/** Mountains in one piece: `pts` the skyline from left to right. From every summit a ridge runs down and from every saddle a valley, down to `base`; the faces between them lie towards the light or away from it. Opaque: what is behind doesn't show through. `light`: where it is, -1 left, 1 right, or at which x it stands. */
function range(c, pts, base, { lit, dark, low, rim }, { light = -1, seed = 1, wide = 1, haze = 0.5, sway = 26 } = {}) {
  const r = dice(seed), n = pts.length, turn = [0]; for (let i = 1; i < n - 1; i++) { const up = pts[i][1] < pts[i - 1][1], go = pts[i + 1][1] < pts[i][1]; if (up !== go) turn.push(i); } turn.push(n - 1);
  const top = min(...pts.map((q) => q[1])), grade = (k, y = top) => down(c, y, base, [0, k], [haze, mix(k, low, 0.55)], [1, low]), run = (i, lean) => { const [x, y] = pts[i], H = base - y, l = [[x, y]]; let X = x; for (const v of [0.16, 0.34, 0.55, 0.78, 1]) { X += (lean * 0.5 + (r() - 0.5)) * sway * wide * (0.5 + v); l.push([X, y + H * v]); } return l; };
  shape(c, grade(lit), (q) => poly(q, [...pts, [pts[n - 1][0], base], [pts[0][0], base]]));
  // each stretch of the skyline that falls away from the light, with the two lines at its ends, is one face in the shade; and beside its ridge one of half the shade
  const side = (x) => (abs(light) === 1 ? light : light < x ? -1 : 1), lines = turn.map((i) => run(i, i === 0 || i === n - 1 ? 0 : -side(pts[i][0]))); for (const [k, [x, y]] of [[0, pts[0]], [lines.length - 1, pts[n - 1]]]) lines[k] = [0, 0.16, 0.34, 0.55, 0.78, 1].map((v) => [x, lerp(y, base, v)]);
  c.save(); c.beginPath(); poly(c, [...pts, [pts[n - 1][0], base], [pts[0][0], base]]); c.clip();
  for (let k = 0; k < turn.length - 1; k++) { const a = turn[k], b = turn[k + 1], falls = pts[b][1] > pts[a][1], away = side((pts[a][0] + pts[b][0]) / 2) < 0 ? falls : !falls, sky = pts.slice(a, b + 1), ridge = falls ? lines[k] : lines[k + 1], valley = falls ? lines[k + 1] : lines[k], y = min(pts[a][1], pts[b][1]); if (away) shape(c, grade(dark, y), (q) => poly(q, [...sky, ...lines[k + 1].slice(1), ...lines[k].slice(1).reverse()]));
    const half = ridge.map(([X, Y], i) => { const [Z] = valley[i], u = [0, 0.2, 0.34, 0.3, 0.42, 0.5][i] ?? 0.4; return [i ? lerp(X, Z, u) : X, Y]; }); shape(c, grade(mix(lit, dark, away ? 0.72 : 0.26), y), (q) => poly(q, [...ridge, ...half.slice(1).reverse()])); }
  c.restore(); ribbon(c, rim, pts.map(([x, y]) => [x, y + 0.5 * wide, 0.7 * wide]));
}
/** A cliff at one side of the picture (`side` -1 left, 1 right), up to `T` and out beyond the window: `pts` its edge from the top down, [across, up] for `at`; its faces lie between lines that run from the top to the bottom, the brightest at the gap; so there is no edge that ends in one. */
function wall(c, pts, side, [lit, dark, low, rim], at, T, seed, s, far = 260) {
  const r = dice(seed), line = (y) => { for (let i = 1; i < pts.length; i++) if (y >= pts[i][1]) { const [a, b] = pts[i - 1], [d, e] = pts[i]; return a + ((d - a) * (b - y)) / (b - e); } return pts.at(-1)[0]; }, H = max(640, T + 40), first = pts.map(([x, y], i) => [x, i ? y : H]), lines = [first]; let d = 0;
  for (const wide of [24, 44, 78, far]) { d += wide; const l = []; for (let y = H; y > -20; y -= r.in(52, 110)) l.push([line(y) * 0.6 + pts[0][0] * 0.4 * (d > 60 ? 1 : 0) + line(y) * 0.4 * (d > 60 ? 0 : 1) + side * (d + r.in(-0.32, 0.32) * wide), y]); l.push([line(-20) + side * d, -20]); lines.push(l); }
  lines.push([[side * 4000, H], [side * 4000, -20]]); const tone = [lit, mix(lit, dark, 0.42), mix(lit, dark, 0.7), mix(lit, dark, 0.88), dark], base = at([0, -20])[1], g = (k) => down(c, at([0, min(H, T)])[1], base, [0, mix(k, dark, 0.18)], [0.5, k], [1, mix(k, low, 0.6)]);
  shape(c, g(dark), (q) => poly(q, [...first, [side * 4000, -20], [side * 4000, H]].map(at))); c.save(); c.beginPath(); poly(c, [...first, [side * 4000, -20], [side * 4000, H]].map(at)); c.clip(); for (let i = 0; i < 5; i++) shape(c, g(tone[i]), (q) => poly(q, [...lines[i], ...lines[i + 1].slice().reverse()].map(at)));
  const e = first.map(at); for (let i = 1; i < e.length; i++) if (side * (first[i - 1][0] - first[i][0]) > 14) shape(c, al(rim, 0.2), (q) => poly(q, [e[i - 1], e[i], [e[i][0] + side * 7 * s, e[i][1] + 5 * s], [e[i - 1][0] + side * 5 * s, e[i - 1][1] + 3 * s]])); // light on what lies flat
  c.restore(); ribbon(c, rim, e.map(([x, y]) => [x, y, 0.95 * s]));
}
// ── clouds ──
/** A row of a sea of clouds, `W` long, its crests about `y`, `z` its size: heaps of a few large joined shapes, three deep, the light on their crests; below them the depth, `deep`, down to `H`. */
function clouds(c, { W, H, y, z, seed, light, body, deep, gap = 300, tall = 1 }) {
  const r = dice(seed), heaps = []; for (let x = -160 * z; x < W + 200 * z; x += gap * z * r.in(0.5, 0.95)) heaps.push([x, r.in(0.7, 1.35), r.in(0.3, 1) * tall]);
  c.fillStyle = down(c, y + 6 * z, y + 78 * z, [0, al(body, 0)], [0.4, mix(body, deep, 0.45)], [1, deep]); c.fillRect(0, y + 6 * z, W, H);
  // three deep, the high ones at the back; each heap is one shape, that has no underside: it goes down into what lies before it
  for (const [tier, dip, much, size] of [[0, 0, 1, 1], [1, 26, 0.6, 0.84], [2, 50, 0.3, 0.74]]) for (const [X, wide, high] of heaps) {
    const x = X + (tier ? r.in(-90, 90) * z : 0), R = 40 * z * wide * size, up = 58 * z * high * size, base = y + (36 + dip) * z, lobes = [[r.in(-0.3, 0.3) * R, up, R * r.in(0.9, 1.15)]];
    for (const f of [-1, 1]) { let at = lobes[0][0]; for (let k = 0; k < 4; k++) { const a = R * r.in(0.55, 0.95) * (1 - k * 0.14); at += f * (a * 0.95 + 9 * z); lobes.push([at, up * max(-0.1, 0.72 - 0.26 * k + r.in(-0.1, 0.12)), a]); } }
    const top = base - max(...lobes.map(([, v, a]) => v + a)), end = base + 16 * z, k0 = mix(body, light, much); shape(c, down(c, top, end, [0, k0], [0.4, mix(k0, body, 0.6)], [0.7, al(mix(body, deep, 0.3 + 0.15 * tier), tier ? 0.8 : 1)], [0.88, al(mix(body, deep, 0.5), tier ? 0.2 : 0.75)], [1, al(mix(body, deep, 0.6), 0)]), (q) => { for (const [u, v, a] of lobes) { q.moveTo(x + u + a * 1.22, base - v); q.ellipse(x + u, base - v, a * 1.22, a, 0, 0, PI, true); q.quadraticCurveTo(x + u - a * 1.25, end - 4 * z, x + u - a * 1.22 - 34 * z, end); q.lineTo(x + u + a * 1.22 + 34 * z, end); q.quadraticCurveTo(x + u + a * 1.25, end - 4 * z, x + u + a * 1.22, base - v); q.closePath(); } });
  }
  c.fillStyle = down(c, y + 66 * z, y + 130 * z, [0, al(deep, 0)], [1, deep]); c.fillRect(0, y + 66 * z, W, H);
}

return { dice, curve, ribbon, PINES, pine, crag, CRAGS, SPIRES, range, wall, clouds };
})();

// ──────────── window/js/abyss.js ────────────
AmbientLib['abyss'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { curve, ribbon } = AmbientLib['kit'];



const { sin, cos, min, max, floor, PI } = Math, TAU = PI * 2, chance = (n) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - floor(s); }, smooth = (x) => { const c = min(1, max(0, x)); return c * c * (3 - 2 * c); };
const path = (c, l) => { c.beginPath(); l.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); };
/** The same shape many times, each a little aside: an edge as soft as `r`. */
const soft = (c, r, draw) => { const N = 44, was = c.globalAlpha; c.globalAlpha = was * 0.075; for (let i = 0; i < N; i++) { const a = i * 2.399, q = r * Math.sqrt((i + 0.5) / N); c.save(); c.translate(q * cos(a), q * sin(a)); draw(); c.restore(); } c.globalAlpha = was; };

/** Three shapes that swim, each 320 by 100, looking to the left, the middle of the body at half its height: a long heavy one; a ribbon; one that frays out behind. No eye, no mouth, nothing one could name. */
const BODY = [320, 100];
const FORMS = [
  (c) => { path(c, curve([[5, 52], [30, 41], [74, 31], [124, 27], [168, 31], [214, 39], [262, 47], [317, 51], [258, 56], [208, 63], [162, 70], [116, 73], [66, 69], [26, 61], [5, 52]], 7)); c.closePath(); c.fill(); },
  (c) => { ribbon(c, '#ffffff', curve([[4, 50, 0.6], [22, 50, 4.6], [70, 49, 8], [140, 50, 7.6], [230, 50, 5], [290, 50, 2.4], [317, 50, 0.4]], 10)); },
  (c) => { path(c, curve([[4, 48], [22, 30], [66, 19], [118, 22], [170, 33], [230, 40], [316, 44], [250, 50], [300, 57], [226, 60], [262, 70], [180, 70], [120, 80], [62, 80], [20, 66], [4, 48]], 7)); c.closePath(); c.fill(); },
];
const FORM_COUNT = FORMS.length, paintBody = (n) => (c) => soft(c, 3.4, () => { c.fillStyle = '#ffffff'; FORMS[n](c); });
return { BODY, FORM_COUNT, paintBody };
})();

// ──────────── window/js/heights.js ────────────
AmbientLib['heights'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { down, mix, shape } = AmbientLib['land'];



const { sin, cos, max, min, abs, PI } = Math, TAU = PI * 2;
const line = (c, col, wide, draw) => { c.strokeStyle = col; c.lineWidth = wide; c.lineCap = c.lineJoin = 'round'; c.beginPath(); draw(c); c.stroke(); };
/** A closed outline through points with its corners cut off softly: `k` of the shorter side. */
function cut(c, pts, k = 0.32, open = false) {
  const n = pts.length; for (let i = 0; i < n; i++) { const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n]; if (open && (i === 0 || i === n - 1)) { if (i) c.lineTo(...p); else c.moveTo(...p); continue; } const la = Math.hypot(a[0] - p[0], a[1] - p[1]) || 1, lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1, r = min(la, lb) * k, A = [p[0] + ((a[0] - p[0]) / la) * r, p[1] + ((a[1] - p[1]) / la) * r], B = [p[0] + ((b[0] - p[0]) / lb) * r, p[1] + ((b[1] - p[1]) / lb) * r]; if (i) c.lineTo(...A); else c.moveTo(...A); c.quadraticCurveTo(...p, ...B); }
  if (!open) c.closePath();
}
/** A hall with a curved roof, seen from the front, its foot in the middle at (x, y): `W` wide without the eaves. A second roof stands on the first where `floors` is 2 or more; lit from within. */
function hall(c, x, y, W, { floors = 1, wall, post, tile, edge, light, base }) {
  let w = W, Y = y; if (base) { shape(c, base, (q) => q.rect(x - w * 0.62, Y - W * 0.07, w * 1.24, W * 0.07)); Y -= W * 0.07; }
  for (let f = 0; f < floors; f++) {
    const H = w * (f ? 0.2 : 0.3), n = f ? 4 : 5; shape(c, wall, (q) => q.rect(x - w / 2, Y - H, w, H)); shape(c, down(c, Y - H, Y, [0, mix(light, wall, 0.25)], [1, light]), (q) => { for (let i = 0; i < n; i++) q.rect(x - w / 2 + (w * (i + 0.18)) / n, Y - H * 0.78, (w * 0.64) / n, H * (f ? 0.6 : 0.78)); });
    shape(c, post, (q) => { for (let i = 0; i <= n; i++) q.rect(x - w / 2 + (w * i) / n - w * 0.016, Y - H, w * 0.032, H); });
    Y -= H; const E = w * 0.7, R = w * (f === floors - 1 ? 0.3 : 0.18), T = w * (f === floors - 1 ? 0.3 : 0.4);
    shape(c, down(c, Y - R, Y + w * 0.05, [0, mix(tile, edge, 0.35)], [1, tile]), (q) => { q.moveTo(x - E, Y - w * 0.03); q.quadraticCurveTo(x - T * 1.35, Y - R * 0.18, x - T, Y - R); q.lineTo(x + T, Y - R); q.quadraticCurveTo(x + T * 1.35, Y - R * 0.18, x + E, Y - w * 0.03); q.quadraticCurveTo(x + E * 0.8, Y + w * 0.05, x + E * 0.62, Y + w * 0.05); q.lineTo(x - E * 0.62, Y + w * 0.05); q.quadraticCurveTo(x - E * 0.8, Y + w * 0.05, x - E, Y - w * 0.03); });
    line(c, edge, max(0.7, w * 0.014), (q) => { q.moveTo(x - E, Y - w * 0.03); q.quadraticCurveTo(x - T * 1.35, Y - R * 0.18, x - T, Y - R); q.lineTo(x + T, Y - R); q.quadraticCurveTo(x + T * 1.35, Y - R * 0.18, x + E, Y - w * 0.03); }); if (f === floors - 1) line(c, edge, max(1, w * 0.03), (q) => { q.moveTo(x - T * 1.04, Y - R - w * 0.02); q.lineTo(x + T * 1.04, Y - R - w * 0.02); });
    Y -= R * (f === floors - 1 ? 1 : 0.86); w *= 0.66;
  }
  return Y;
}

return { line, cut, hall };
})();

// ──────────── window/js/gate.js ────────────
AmbientLib['gate'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { line } = AmbientLib['heights'];
const { curve, dice, ribbon, wall } = AmbientLib['kit'];
const { al, down, mix, over, shape, slant } = AmbientLib['land'];







const { sin, cos, max, min, PI } = Math, TAU = PI * 2;
const poly = (c, pts) => { pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
/** The ring, its middle at (0, 0), `r` its opening: cut stones, wide and narrow by turns, a raised band with a fret cut into it, a keystone; a piece has broken out of its shoulder, and something has grown over it. */
function ring(c, r) {
  const A = r * 1.06, B = r * 1.27, n = 20, lit = (m) => 0.5 - 0.5 * (cos(m) * 0.72 + sin(m) * 0.7), rnd = dice(8); shape(c, '#153f60', (q) => { q.arc(0, 0, B, 0, TAU); q.arc(0, 0, r, 0, TAU, true); });
  let a = -PI / 2 - PI / n; for (let i = 0; i < n; i++) { const w = (TAU / n) * (i % 2 ? 0.8 : 1.2), b = a + w, m = (a + b) / 2, e = 0.011, k = lit(m), out = i === 0 ? B * 1.075 : B * (i === 3 ? 0.93 : 1) * rnd.in(0.99, 1.008), gone = i === 3; shape(c, mix('#1f6680', i % 2 ? '#62c2b2' : '#7dd8c2', k), (q) => { if (gone) { q.moveTo(cos(a + e) * out * 1.03, sin(a + e) * out * 1.03); q.lineTo(cos(m - 0.04) * out * 0.95, sin(m - 0.04) * out * 0.95); q.lineTo(cos(m + 0.05) * out * 0.985, sin(m + 0.05) * out * 0.985); q.lineTo(cos(b - e) * out * 0.93, sin(b - e) * out * 0.93); } else q.arc(0, 0, out, a + e, b - e); q.arc(0, 0, A, b - e * 1.2, a + e * 1.2, true); q.closePath(); }); if (!gone) line(c, al('#e4fff2', 0.18 + 0.6 * k), r * 0.011, (q) => q.arc(0, 0, out * 0.988, a + 0.025, b - 0.025));
    if (!gone) line(c, al(k > 0.45 ? '#1d6278' : '#8fe0d0', 0.62), r * 0.013, (q) => { const at = (u, v) => [cos(a + (b - a) * u) * (A + (out - A) * v), sin(a + (b - a) * u) * (A + (out - A) * v)], P = i % 2 ? [[0.22, 0.3], [0.22, 0.7], [0.78, 0.7], [0.78, 0.3]] : [[0.16, 0.7], [0.16, 0.28], [0.62, 0.28], [0.62, 0.56], [0.38, 0.56]]; P.forEach((p, x) => (x ? q.lineTo(...at(...p)) : q.moveTo(...at(...p)))); }); a = b; }
  shape(c, slant(c, -r, -r, r, r, [0, '#e4fff4'], [0.5, '#7fd6c8'], [1, '#2f7f92']), (q) => { q.arc(0, 0, r * 1.062, 0, TAU); q.arc(0, 0, r, 0, TAU, true); }); line(c, al('#0f3558', 0.8), r * 0.01, (q) => q.arc(0, 0, r * 1.066, 0, TAU));
  // what hangs down from its shoulder
  for (const [m, long, k] of [[-2.52, 0.62, 0], [-2.4, 0.36, 1], [-2.24, 0.5, 2], [-0.98, 0.26, 3]]) { const x = cos(m) * B * 0.99, y = sin(m) * B * 0.99, L = r * long, X = (u) => x - r * 0.02 + r * 0.022 * sin(u * 5 + k); line(c, '#1d5a56', r * 0.011, (q) => { q.moveTo(x, y); for (let u = 0; u <= 1; u += 0.1) q.lineTo(X(u), y + L * u); }); for (let u = 0.06; u < 1; u += 0.085) { const f = Math.round(u * 100) % 2 ? 1 : -1, z = r * 0.045 * (1.15 - 0.5 * u); shape(c, u < 0.4 ? '#58b98a' : '#3d9a7c', (q) => { const px = X(u), py = y + L * u; q.moveTo(px, py); q.quadraticCurveTo(px + f * z * 0.9, py - z * 0.4, px + f * z * 1.25, py + z * 0.7); q.quadraticCurveTo(px + f * z * 0.3, py + z * 0.7, px, py); }); } }
}
/** What it stands on: a stone with a groove that holds the ring, a slab, three steps; the island under them, uneven, with a shore. `y`: where the water is. */
function foot(c, x, y, r, s) {
  const S = [['#3f8f98', '#1c4a72'], ['#5fb4ac', '#245a7c'], ['#3a8492', '#1a406a']], slab = (w, y0, h, [lit, dark], edge = '#c6f4e4') => { shape(c, over(c, x - w, x + w, [0, lit], [0.45, mix(lit, dark, 0.35)], [1, dark]), (q) => q.rect(x - w, y0, w * 2, h)); shape(c, over(c, x - w, x + w, [0, edge], [1, mix(edge, dark, 0.6)]), (q) => q.rect(x - w, y0, w * 2, max(1.4, h * 0.13))); };
  { const at = ([u, v]) => [x + u * s, y - v * s], top = [[-318, 0], [-312, 9], [-296, 12], [-284, 27], [-258, 38], [-236, 34], [-226, 22], [-206, 19], [-194, 28], [-176, 26], [70, 26], [176, 25], [198, 32], [222, 30], [232, 15], [250, 11], [262, 19], [282, 17], [292, 7], [306, 6], [312, 0]], low = [-296, -252, -200, -112, -12, 84, 176, 226, 276]; shape(c, down(c, y - 28 * s, y, [0, '#4d4590'], [0.5, '#332f72'], [1, '#20225a']), (q) => poly(q, top.map(at)));
    for (const [i, u] of low.entries()) { const v = low[i + 1] ?? 309, a = (z) => { for (let k = 1; k < top.length; k++) if (z <= top[k][0]) return top[k - 1][1] + ((top[k][1] - top[k - 1][1]) * (z - top[k - 1][0])) / (top[k][0] - top[k - 1][0]); return 0; }, k = i % 3; shape(c, down(c, y - 20 * s, y, [0, ['#5a519e', '#3d387e', '#4a438e'][k]], [1, ['#2c2b68', '#22235c', '#272862'][k]]), (q) => poly(q, [[u, a(u) - 5], [(u + v) / 2, a((u + v) / 2) - 6], [v, a(v) - 5], [v - 8, 0], [u + 9, 0]].map(at))); }
    ribbon(c, '#8f86dc', top.slice(1, -1).map((o, i) => [...at(o), (i < 1 || i > 17 ? 0.5 : 0.8) * s])); for (const [u, v, W, H] of [[-344, 0, 12, 7], [334, 0, 11, 6]]) shape(c, down(c, y - H * s, y, [0, '#6f66b4'], [1, '#2c2b68']), (q) => poly(q, [[u - W, v], [u - W * 0.6, v + H * 0.8], [u, v + H], [u + W * 0.7, v + H * 0.5], [u + W, v]].map(at)));
    const q = dice(4); for (const u of [-300, -222, -214, -206, 236, 244, 298, -180]) for (let i = 0; i < 4; i++) { const [px, py] = at([u + (i - 1.5) * 1.6, u < -290 ? 10 : u < -200 ? 19 : u < 0 ? 25 : u < 260 ? 12 : 5]), l = q.in(5, 11) * s, dx = (i - 1.5) * 1.6 * s + q.in(-1, 1) * s; shape(c, i % 2 ? '#4f9a8c' : '#3a7a80', (g) => { g.moveTo(px - 0.7 * s, py + 3 * s); g.quadraticCurveTo(px, py - l * 0.5, px + dx, py - l); g.quadraticCurveTo(px + 0.9 * s, py - l * 0.4, px + 0.7 * s, py + 3 * s); g.closePath(); }); } }
  slab(r * 1.52, y - 30 * s, 11 * s, S[2]); slab(r * 1.36, y - 41 * s, 11 * s, S[0]); slab(r * 1.2, y - 53 * s, 12 * s, S[1]); cheek(c, x, y, r, s, 1.185, 0, ['#9fead6', '#46a0a6', '#1f5078']);
}
/** One side of the stone that holds the ring, cut out round about it at `k` of its opening, so that the ring stands in the groove between the one behind and the one before it. */
function cheek(c, x, y, r, s, k, up, [lit, mid, dark]) {
  const cy = y - 53 * s - r * 1.235, base = y - 52.5 * s, end = r * 1.13, tip = base - (40 + up) * s, a = Math.acos(min(1, (tip - cy) / (r * k))), arc = []; for (let i = 0; i <= 40; i++) { const m = a - (2 * a * i) / 40; arc.push([x - r * k * sin(m), cy + r * k * cos(m)]); }
  const face = (q) => { q.moveTo(x - end, base); q.lineTo(x - end + r * 0.055, base - 15 * s); q.lineTo(x - end - r * 0.02, base - 20 * s); q.lineTo(x - end + r * 0.01, tip); for (const p of arc) q.lineTo(...p); q.lineTo(x + end - r * 0.01, tip); q.lineTo(x + end + r * 0.02, base - 20 * s); q.lineTo(x + end - r * 0.055, base - 15 * s); q.lineTo(x + end, base); q.closePath(); };
  shape(c, slant(c, x - end, tip, x + end, base, [0, lit], [0.5, mid], [1, dark]), face); if (!up) ribbon(c, over(c, x - end, x + end, [0, '#eafff6'], [0.6, al('#bff0e0', 0.8)], [1, al('#bff0e0', 0.3)]), arc.slice(1, -1).map(([X, Y]) => [X, Y + 0.7 * s, 0.9 * s])); if (!up) { c.save(); c.beginPath(); face(c); c.clip(); for (const f of [-1, 1]) ribbon(c, al(f < 0 ? '#1d6278' : '#8fe0d0', 0.55), curve([[x + f * end * 0.93, base - 6 * s, 0.8 * s], [x + f * end * 0.55, base - 6 * s, 0.8 * s], [x + f * end * 0.3, base - 5 * s, 0.5 * s]], 5)); c.restore(); }
}
/** What is left of others: pillars, each broken in its own way, and stones; [across from the middle, wide, high, how it leans, the break (from left to right, below its height), what grows on it]. */
const RUINS = [[-446, 27, 196, 0.02, [16, 0, 3, 26], 1], [-380, 24, 66, -0.13, [0, 14, 8, 22], 0], [396, 31, 124, 0, [4, 0, 0, 5], 2], [482, 25, 226, -0.045, [34, 30, 6, 0], 1]];
function ruins(c, w, y, s) {
  const tones = ['#8a7ccc', '#5f54a6', '#38347e'];
  const near = min(1, (w / 2 / s - 24) / 500); // in a narrow window they stand nearer, so that its edge cuts none of them
  RUINS.forEach(([X_, W, H, lean, cut_, grown], i) => { const X = X_ * near, at = ([u, v]) => { const x = X + u * W + sin(lean) * v, h = v * cos(lean) - u * W * sin(lean) * 0; return [w / 2 + x * s, y - h * s]; }, U = [-0.5, -0.16, 0.2, 0.5], T = cut_.map((d) => H - d), r = dice(30 + i);
    for (let k = 0; k < 3; k++) shape(c, down(c, y - H * s, y, [0, tones[k]], [1, mix(tones[k], '#4a2f7c', 0.4)]), (q) => poly(q, [[U[k], -2], [U[k], T[k]], [U[k + 1], T[k + 1]], [U[k + 1], -2]].map(at))); // three faces, light, half, dark
    ribbon(c, '#b9aef4', [[-0.47, 4], [-0.47, T[0] - 1]].map((o) => [...at(o), 0.8 * s])); for (let v = 30 + 6 * i, n = 0; v < min(...T) - 8; v += r.in(30, 42), n++) { ribbon(c, '#241f5c99', [[-0.5, v], [0.5, v - 0.5]].map((o) => [...at(o), 0.55 * s])); if (n % 2 === i % 2) shape(c, tones[2], (q) => poly(q, [[0.5, v + 7], [0.32, v + 2], [0.5, v - 6]].map(at))); }
    if (i === 2) { for (const [v0, v1, W1] of [[H - 5, H + 1, 0.62], [H - 14, H - 6, 0.74]]) shape(c, over(c, ...[-W1, W1].map((u) => at([u, 0])[0]), [0, '#9a8ed8'], [0.5, '#6257a8'], [1, '#38347e']), (q) => poly(q, [[-W1, v0], [W1, v0], [W1 * (v0 > H - 6 ? 0.7 : 1), v1], [-W1, v1]].map(at))); } // it has kept its head
    for (const [u, h] of [[0.86, 7], [0.7, 13]]) { shape(c, over(c, ...[-u, u].map((q) => w / 2 + (X + q * W) * s), [0, '#7f73c4'], [0.45, '#554b9a'], [1, '#322e76']), (q) => q.rect(w / 2 + (X - u * W) * s, y - h * s, 2 * u * W * s, (h === 7 ? 7.5 : 6.5) * s)); c.fillStyle = '#b9aef4'; c.fillRect(w / 2 + (X - u * W) * s, y - h * s, 2 * u * W * s, 1.1 * s); }
    if (grown) { const [mx, my] = at([-0.1, (T[1] + T[2]) / 2]); if (grown === 1) shape(c, '#3f9a80', (q) => poly(q, [[-0.5, T[0] + 1], [-0.16, T[1] + 2], [0.2, T[2] + 2], [0.2, T[2] - 5], [0.02, T[2] - 9], [-0.16, T[1] - 6], [-0.34, T[0] - 10], [-0.5, T[0] - 6]].map(at))); for (const [u, long] of grown === 2 ? [[-0.4, 52], [-0.18, 34], [0.3, 26]] : [[-0.3, 30]]) { const [px, py] = at([u, grown === 2 ? H - 13 : T[1] - 6]); ribbon(c, '#2f7f74', curve([[px, py, 0.6 * s], [px + 2 * s, py + long * 0.5 * s, 0.55 * s], [px - 1 * s, py + long * s, 0.3 * s]], 8)); for (let v = 5; v < long; v += 5.5) shape(c, v % 11 < 6 ? '#58b98a' : '#3d9a7c', (q) => { const f = Math.round(v / 5.5) % 2 ? 1 : -1, X_ = px + 1.5 * s * sin((v / long) * 3), Y = py + v * s, z = 4.4 * s * (1.1 - (0.5 * v) / long); q.moveTo(X_, Y); q.quadraticCurveTo(X_ + f * z * 0.9, Y - z * 0.4, X_ + f * z * 1.2, Y + z * 0.6); q.quadraticCurveTo(X_ + f * z * 0.3, Y + z * 0.7, X_, Y); }); } void mx; void my; } });
  // a drum that has rolled away
  { const x = w / 2 + 348 * s, R = 15 * s, L = 34 * s; shape(c, down(c, y - 2 * R, y, [0, '#8a7ccc'], [0.5, '#554b9a'], [1, '#2f2b70']), (q) => { q.moveTo(x - L / 2, y - 2 * R + 3 * s); q.lineTo(x + L / 2, y - 2 * R + 6 * s); q.lineTo(x + L / 2, y + 1); q.lineTo(x - L / 2, y + 1); q.closePath(); }); shape(c, '#a497e4', (q) => q.ellipse(x - L / 2, y - R + 2 * s, R * 0.46, R - 1 * s, 0.03, 0, TAU)); shape(c, '#b4a9ee', (q) => q.ellipse(x - L / 2, y - R + 2 * s, R * 0.27, R * 0.6, 0.03, 0, TAU)); }
}
/** The rock that closes the place in, far and near: the edge towards the middle, [across, up from the water], from the top down. */
const ROCK = [
  [[[-430, 640], [-410, 330], [-370, 302], [-384, 214], [-332, 182], [-338, 116], [-276, 92], [-270, 44], [-206, 26], [-196, -20]], -1, ['#9a68b8', '#6a4398', '#d08cb2', '#c4a4e0'], 5], [[[440, 640], [428, 380], [384, 350], [398, 236], [340, 204], [350, 124], [290, 96], [282, 40], [222, 22], [210, -20]], 1, ['#905fb0', '#623e92', '#c886ae', '#b898da'], 6],
  [[[-560, 640], [-536, 392], [-486, 366], [-500, 262], [-452, 230], [-458, 150], [-404, 118], [-398, 52], [-342, 30], [-330, -20]], -1, ['#6f4ba4', '#3f2b78', '#8f5a9e', '#a58ce0'], 7], [[[570, 640], [548, 420], [500, 396], [512, 286], [462, 250], [470, 160], [420, 132], [414, 58], [364, 34], [350, -20]], 1, ['#64449a', '#38276e', '#865498', '#9a80d6'], 8],
];
/** The place without its water, for a card `w` wide: the cliffs, what is left of the others, the island; `y`: where the water is. */
function shore(c, w, y, s) { ROCK.forEach(([pts, side, tones, seed]) => wall(c, pts, side, tones, ([u, v]) => [w / 2 + u * s, y - v * s], y / s + 60, seed, s, 150)); ruins(c, w, y, s); }
/** The one moon there is: where it stands in this sky (0) and in the other (1), and between them while the sky turns: [across, down, how large (of the ring's opening), how it lies, its colour]. */
const moonAt = (o) => { const go = (u, v) => u + (v - u) * o; return [go(0.26, -0.26), go(-0.28, 0.26), go(0.36, 0.24), go(0, 0.72), [1, go(1, 0.95), go(1, 0.79)]]; };
/** A crescent of size `R`, its middle at (0, 0), on a canvas of its own. */
function crescent(c, R, colour) { const t = c.getTransform(), k = max(2, Math.hypot(t.a, t.b) * 1.5), m = Object.assign(document.createElement('canvas'), { width: Math.ceil(R * 2.5 * k), height: Math.ceil(R * 2.5 * k) }), q = m.getContext('2d'); q.scale(m.width / (R * 2.5), m.width / (R * 2.5)); q.translate(R * 1.25, R * 1.25); q.fillStyle = colour; q.beginPath(); q.arc(0, 0, R, 0, TAU); q.fill(); q.globalCompositeOperation = 'destination-out'; q.beginPath(); q.arc(R * 0.42, R * -0.12, R * 0.86, 0, TAU); q.fill(); c.drawImage(m, -R * 1.25, -R * 1.25, R * 2.5, R * 2.5); }
/** The sky in the ring: this one, or the other, and a few stars that are in both. `moon`: with it, for a picture that stands still. */
function within(c, r, i, moon = true) {
  c.fillStyle = down(c, -r, r, ...(i ? [[0, '#ffc9a0'], [0.5, '#ee6f9c'], [1, '#7a2f86']] : [[0, '#1f7f9a'], [0.5, '#6fd8b8'], [1, '#fff2b8']])); c.fillRect(-r, -r, 2 * r, 2 * r);
  if (moon) { const [x, y, k, turn] = moonAt(i), R = k * r, halo = c.createRadialGradient(x * r, y * r, 0, x * r, y * r, R * 2.7); halo.addColorStop(0, i ? '#fff0c0b0' : '#ffffff90'); halo.addColorStop(1, '#ffffff00'); c.fillStyle = halo; c.fillRect(-r, -r, 2 * r, 2 * r); c.save(); c.translate(x * r, y * r); c.rotate(turn); crescent(c, R, i ? '#fff3c9' : '#ffffff'); c.restore(); }
  c.fillStyle = '#ffffffc0'; for (const [X, Y, z] of [[-0.56, -0.46, 0.022], [-0.4, 0.62, 0.016], [0.56, 0.42, 0.022], [-0.68, 0.04, 0.015], [0.12, 0.66, 0.018], [0.1, -0.7, 0.014]]) { c.beginPath(); c.arc(X * r, Y * r, z * r, 0, TAU); c.fill(); }
}
/** How far up from the lower edge the water reaches, of the whole height; on the card too. */
const WATER = 0.23;
return { ring, foot, cheek, shore, moonAt, within, WATER };
})();

// ──────────── window/js/hill.js ────────────
AmbientLib['hill'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { curve, dice, ribbon } = AmbientLib['kit'];
const { al, down, over, shape } = AmbientLib['land'];






const { sin, cos, max, min, PI, hypot } = Math, TAU = PI * 2;
const at = (pts, u) => { for (let i = 1; i < pts.length; i++) if (u <= pts[i][0]) { const [a, b] = pts[i - 1], [d, e] = pts[i], v = (u - a) / (d - a), w = v * v * (3 - 2 * v); return b + (e - b) * w; } return pts.at(-1)[1]; };

/** A hill: its crest, the light on it, and its hollows. */
function hill(c, w, h, pts, folds, [lit, body, low, rim], s) {
  const crest = (q) => { q.moveTo(-9, at(pts, -0.02) * h); for (let i = 0; i <= 120; i++) q.lineTo((i / 120) * w, at(pts, i / 120) * h); q.lineTo(w + 9, at(pts, 1.02) * h); }, top = min(...pts.map((p) => p[1])) * h; shape(c, down(c, top, h, [0, lit], [0.4, body], [1, low]), (q) => { crest(q); q.lineTo(w + 9, h + 9); q.lineTo(-9, h + 9); q.closePath(); });
  c.save(); c.beginPath(); crest(c); c.lineTo(w + 9, h + 9); c.lineTo(-9, h + 9); c.closePath(); c.clip(); for (const [u, lean, wide, long, k = 0.5] of folds) { const x = u * w, y = at(pts, u) * h, L = long * h, g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, al(low, k)); g.addColorStop(0.45, al(low, k * 0.55)); g.addColorStop(1, al(low, 0)); c.save(); c.translate(x + lean * L * 0.5, y + L * 0.42); c.rotate(-Math.atan(lean)); c.scale(wide * w, L * 0.62); c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore(); } c.restore();
  ribbon(c, over(c, 0, w, [0, al(rim, 0.1)], [0.57, al(rim, 0.75)], [1, al(rim, 0.2)]), Array.from({ length: 121 }, (_, i) => [(i / 120) * w, at(pts, i / 120) * h + 0.5 * s, 0.8 * s]));
}
/** One tuft, its root at (0, 0), growing up, some 60 high: `n` blades of their own length and bend; those with plumes carry a few on stalks. */
const KINDS = [[9, 30, 0.9, 0], [12, 44, 0.75, 0], [15, 36, 1.15, 0], [10, 48, 0.7, 3], [8, 40, 0.8, 5]];
function tuft(c, kind, s, [dark, half, rim]) {
  const [n, high, open, plumes] = KINDS[kind], r = dice(40 + kind); { const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, '#2a0f34b0'); g.addColorStop(1, '#2a0f3400'); c.save(); c.translate(2 * s, 1 * s); c.scale(17 * s, 2.6 * s); c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore(); } for (let i = 0; i < n; i++) { const f = (i / (n - 1)) * 2 - 1 + r.in(-0.12, 0.12), H = high * (1 - 0.42 * f * f) * r.in(0.72, 1.12), D = f * open * H * 0.55 + r.in(-2, 2), k = r.in(0.75, 1.25), p = curve([[f * 3.4, 1.5, k], [f * 4 + D * 0.12, -H * 0.42, k * 0.9], [f * 4 + D * 0.48, -H * 0.8, k * 0.55], [f * 4 + D, -H, 0.08]], 6).map(([x, y, e]) => [x * s, y * s, e * s]); ribbon(c, r() < 0.32 ? half : dark, p); if (f > 0.2 && r() < 0.5) ribbon(c, rim, p.slice(5, -1).map(([x, y, e]) => [x + e * 0.8, y, e * 0.22])); }
  for (let i = 0; i < plumes; i++) { const f = plumes > 1 ? (i / (plumes - 1)) * 2 - 1 : 0, H = (56 + 12 * r()) * (1 - 0.16 * f * f), D = f * 17 + 4, p = curve([[f * 2, 1, 0.7], [f * 3 + D * 0.15, -H * 0.5, 0.55], [f * 3 + D * 0.55, -H * 0.86, 0.45], [f * 3 + D, -H, 0.3]], 8); ribbon(c, dark, p.map(([x, y, e]) => [x * s, y * s, e * s]));
    // the plume: soft, along the end of its stalk, all to one side, its hairs finer and finer
    const top = p.at(-1), g = 1, plume = curve([p.at(-12), [top[0] + 2.4, top[1] + 2, 1], [top[0] + 9 + 3 * f, top[1] + 4.5, 1]], 9).map(([x, y], j, l) => [x, y, 1.9 * sin(PI * min(1, (j + 1.2) / (l.length + 0.6))) ** 0.8]); ribbon(c, half, plume.map(([x, y, e]) => [x * s, y * s, e * s])); ribbon(c, al(rim, 0.75), plume.map(([x, y, e]) => [x * s, (y - e * 0.45) * s, e * 0.42 * s]));
    plume.forEach(([x, y, e], j) => { if (j < 2 || j > plume.length - 2) return; for (const v of [-1, 1]) { const l = (3.2 + 3 * r()) * (e / 1.9); ribbon(c, v < 0 ? al(rim, 0.8) : half, [[x * s, (y + v * e * 0.6) * s, 0.28 * s], [(x + l * 0.7 * g) * s, (y + v * e * 0.8 + (v < 0 ? -0.2 : 1.1)) * s, 0.2 * s], [(x + l * 1.3 * g) * s, (y + v * e * 0.7 + (v < 0 ? 0.6 : 2.4)) * s, 0.04 * s]]); } }); }
}
/** The spear, its foot at (0, 0), upright, 86 units long: shaft with its bindings, the socket, the blade with two faces. */
function spear(c, u) {
  c.save(); c.scale(u, u); shape(c, over(c, -0.8, 0.8, [0, '#2a1222'], [0.42, '#a85a3e'], [0.6, '#8a4434'], [1, '#33131f']), (q) => q.rect(-0.78, -63, 1.56, 63)); for (const y of [-56.4, -34.2, -31.8, -9.2]) { shape(c, over(c, -1, 1, [0, '#9a6a3a'], [0.4, '#ffe2a0'], [1, '#7a4a30']), (q) => q.roundRect(-1, y - 0.42, 2, 0.84, 0.3)); shape(c, '#1c0c1a66', (q) => q.rect(-0.78, y + 0.42, 1.56, 0.34)); }
  shape(c, over(c, -1.25, 1.25, [0, '#5d4a3a'], [0.42, '#ffe9ae'], [1, '#7a5030']), (q) => { q.moveTo(-1.25, -61.6); q.lineTo(-0.72, -68); q.lineTo(0.72, -68); q.lineTo(1.25, -61.6); q.closePath(); }); shape(c, '#6a4a34', (q) => q.rect(-0.86, -67, 1.72, 0.4));
  const half = (f) => (q) => { q.moveTo(0, -86); q.quadraticCurveTo(f * 1.15, -79, f * 1.82, -72.6); q.quadraticCurveTo(f * 1.75, -69.4, f * 0.72, -67.7); q.lineTo(0, -67.7); q.closePath(); }; shape(c, down(c, -86, -67, [0, '#ffffff'], [1, '#c2d2f2']), half(-1)); shape(c, down(c, -86, -67, [0, '#8fa2d2'], [1, '#33406f']), half(1)); ribbon(c, '#ffffff', [[0, -85.6, 0.05], [0.02, -76, 0.17], [0, -68, 0.17]]); ribbon(c, '#e8f0ff', [[-0.05, -85.8, 0.03], [-1.08, -79, 0.1], [-1.72, -72.6, 0.1]]); c.restore();
}
return { hill, tuft, spear };
})();

// ──────────── window/js/sect.js ────────────
AmbientLib['sect'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { curve, ribbon } = AmbientLib['kit'];
const { al, down, over, shape } = AmbientLib['land'];







const { sin, cos, max, min, hypot, PI } = Math, TAU = PI * 2;
const poly = (c, pts) => { pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
/** A terrace: a level floor on a wall of dressed stone, that goes down into the slope. */
function terrace(c, x, y, W, s, H = 0.42, [lit, body, seam, edge] = ['#7d78c2', '#5d58a6', '#38347c', '#c9c8f4']) {
  const w = W * 0.86, h = W * H, b = max(3 * s, W * 0.055); shape(c, down(c, y, y + h, [0, lit], [0.4, body], [1, al(body, 0)]), (q) => poly(q, [[x - w, y], [x + w, y], [x + w + h * 0.13, y + h * 0.55], [x + w - h * 0.08, y + h], [x - w + h * 0.2, y + h], [x - w - h * 0.11, y + h * 0.6]]));
  c.save(); c.beginPath(); poly(c, [[x - w, y], [x + w, y], [x + w + h * 0.12, y + h], [x - w - h * 0.12, y + h]]); c.clip(); for (let r = 0; r * b < h; r++) { const Y = y + r * b, a = 0.4 * (1 - (r * b) / h); c.fillStyle = al(seam, a); c.fillRect(x - w * 1.1, Y, w * 2.2, max(0.5, 0.6 * s)); for (let i = -9; i < 10; i++) c.fillRect(x + (i + (r % 2) * 0.5) * b * 2.1, Y, max(0.5, 0.6 * s), b); } c.restore();
  shape(c, edge, (q) => q.rect(x - w - 1.5 * s, y - 2.2 * s, 2 * w + 3 * s, 2.6 * s)); shape(c, al(seam, 0.5), (q) => q.rect(x - w, y + 0.4 * s, 2 * w, 1.6 * s));
}
/** A path with steps up a slope: `pts` [x, y, half its width]. */
function steps(c, pts, s) {
  const p = curve(pts, 10); ribbon(c, al('#2b2768', 0.4), p.map(([x, y, w]) => [x + 0.6 * s, y + 1.8 * s, w * 1.12])); ribbon(c, '#e2bcb8', p); let run = 0; for (let i = 1; i < p.length; i++) { const [x0, y0, w0] = p[i - 1], [x1, y1] = p[i], m = hypot(x1 - x0, y1 - y0); for (run -= m; run < 0; run += w0 * 1.5) { const u = min(1, max(0, 1 + run / m)), x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u, tx = (x1 - x0) / m, ty = (y1 - y0) / m; ribbon(c, '#7a609c', [[x - ty * w0 * 0.98, y + tx * w0 * 0.98, w0 * 0.12], [x + ty * w0 * 0.98, y - tx * w0 * 0.98, w0 * 0.12]]); } }
}
/** Up the stair: where a part of the way is, [y, half the width]; from `y0`, `w0` at its foot to `y1`, `w1`. */
const flight = (y0, y1, w0, w1) => (v) => { const e = 1 - (1 - v) ** 1.32; return [y0 + (y1 - y0) * e, w0 + (w1 - w0) * e]; };
/** The stair, seen from its foot: `n` steps, each a riser in the shade and a tread in the light of the gate; at both sides a cheek of stone with a balustrade: posts, a rail from post to post, a panel under it. */
function stair(c, x, at, n, s) {
  for (let i = 0; i < n; i++) { const [a, wa] = at(i / n), [b, wb] = at((i + 1) / n), H = a - b, t = b + H * (0.34 - 0.16 * (i / n)), wt = wa + ((wb - wa) * (a - t)) / H; // riser, then what one sees of the tread
    shape(c, over(c, x - wa, x + wa, [0, '#3a357c'], [0.26, '#5a4a8c'], [0.42, '#b07a88'], [0.5, '#d79a86'], [0.58, '#b07a88'], [0.74, '#5a4a8c'], [1, '#3a357c']), (q) => poly(q, [[x - wa, a + 0.4], [x + wa, a + 0.4], [x + wt, t], [x - wt, t]])); shape(c, down(c, t, a, [0, '#1e1a4e66'], [0.5, '#1e1a4e11'], [1, '#1e1a4e00']), (q) => poly(q, [[x - wa, a], [x + wa, a], [x + wt, t], [x - wt, t]]));
    shape(c, over(c, x - wt, x + wt, [0, '#7f79c4'], [0.28, '#b19ac4'], [0.42, '#ffd9a4'], [0.5, '#fff3cf'], [0.58, '#ffd9a4'], [0.72, '#b19ac4'], [1, '#7f79c4']), (q) => poly(q, [[x - wt, t + 0.3], [x + wt, t + 0.3], [x + wb, b], [x - wb, b]])); }
  const thick = (w) => w * 0.17, mid = (f, v) => { const [y, w] = at(v); return [x + f * (w + thick(w) * 0.5), y, w]; };
  for (const f of [-1, 1]) {
    const P = Array.from({ length: 25 }, (_, i) => at(i / 24)), drop = (w) => w * 0.09; // the cheek: its top, and the side it turns to the steps
    shape(c, f < 0 ? '#6f69b4' : '#8d88cf', (q) => poly(q, [...P.map(([y, w]) => [x + f * w, y - drop(w)]), ...P.map(([y, w]) => [x + f * (w + thick(w)), y - drop(w)]).reverse()])); shape(c, f < 0 ? '#4a4590' : '#3a3580', (q) => poly(q, [...P.map(([y, w]) => [x + f * w, y - drop(w)]), ...P.map(([y, w]) => [x + f * w, y]).reverse()])); shape(c, '#2f2a72', (q) => poly(q, [...P.map(([y, w]) => [x + f * (w + thick(w)), y - drop(w)]), ...P.map(([y, w]) => [x + f * (w + thick(w) * 1.12), y + drop(w) * 0.5]).reverse()]));
    const V = [0.02, 0.19, 0.36, 0.52, 0.67, 0.81, 0.95], post = (v) => { const [X, y, w] = mid(f, v), k = w * 0.062, H = w * 0.25, Y = y - drop(w); return { X, Y, k, H }; };
    const run = Array.from({ length: 41 }, (_, i) => post(V[0] + ((V.at(-1) - V[0]) * i) / 40)), band = (lo, hi) => (q) => poly(q, [...run.map((o) => [o.X, o.Y - o.H * lo]), ...run.map((o) => [o.X, o.Y - o.H * hi]).reverse()]); // one rail from the first post to the last, and under it one panel; the posts stand before them
    shape(c, down(c, run.at(-1).Y - run.at(-1).H, run[0].Y, [0, '#5a55a4'], [1, '#423d88']), band(0.04, 0.64)); shape(c, '#7f7ac6', band(0.1, 0.16)); shape(c, '#cbc9f8', band(0.6, 0.74));
    for (let i = V.length - 1; i >= 0; i--) { const A = post(V[i]);
      const { X, Y, k, H } = A; shape(c, over(c, X - k, X + k, [0, '#8a85cc'], [0.6, '#b9b7f0'], [1, '#6f6ab6']), (q) => q.rect(X - k, Y - H * 0.86, k * 2, H * 0.92)); shape(c, '#d0cffa', (q) => q.rect(X - k * 1.35, Y - H * 0.93, k * 2.7, H * 0.09)); shape(c, over(c, X - k, X + k, [0, '#8a85cc'], [0.6, '#d0cffa'], [1, '#6f6ab6']), (q) => { q.moveTo(X - k * 0.95, Y - H * 0.93); q.bezierCurveTo(X - k * 1.25, Y - H * 1.08, X - k * 0.5, Y - H * 1.16, X, Y - H * 1.24); q.bezierCurveTo(X + k * 0.5, Y - H * 1.16, X + k * 1.25, Y - H * 1.08, X + k * 0.95, Y - H * 0.93); q.closePath(); }); }
  }
}
/** The gate in units (4 pillars, a beam through them, three roofs), its foot in the middle at (0, 0), growing up. */
function gate(c) {
  const roof = (x, y, w, h) => { const top = w * 0.58, path = (q) => { q.moveTo(x - w, y - h * 0.1); q.quadraticCurveTo(x - w * 0.72, y - h * 0.12, x - top, y - h); q.lineTo(x + top, y - h); q.quadraticCurveTo(x + w * 0.72, y - h * 0.12, x + w, y - h * 0.1); q.quadraticCurveTo(x + w * 0.86, y + h * 0.24, x + w * 0.72, y + h * 0.26); q.lineTo(x - w * 0.72, y + h * 0.26); q.quadraticCurveTo(x - w * 0.86, y + h * 0.24, x - w, y - h * 0.1); };
    shape(c, '#221d52', (q) => q.rect(x - w * 0.62, y + h * 0.2, w * 1.24, h * 0.22)); shape(c, down(c, y - h, y + h * 0.26, [0, '#7f8fdc'], [0.55, '#4a50a0'], [1, '#2c2b6c']), path); c.save(); c.beginPath(); path(c); c.clip(); const n = Math.round(w * 1.7); for (let i = 0; i <= n; i++) { const u = (i / n) * 2 - 1, X0 = x + u * top, X1 = x + u * w * 0.92; ribbon(c, '#262460', curve([[X0, y - h, 0.1], [x + u * (top + (w - top) * 0.28), y - h * 0.4, 0.13], [X1, y + h * 0.26, 0.17]], 6)); } c.restore();
    shape(c, '#cfd8ff', (q) => { q.moveTo(x - top - 0.7, y - h - 1.1); q.quadraticCurveTo(x - top + 0.2, y - h - 0.55, x - top + 1, y - h - 0.5); q.lineTo(x + top - 1, y - h - 0.5); q.quadraticCurveTo(x + top - 0.2, y - h - 0.55, x + top + 0.7, y - h - 1.1); q.lineTo(x + top + 0.3, y - h + 0.3); q.lineTo(x - top - 0.3, y - h + 0.3); q.closePath(); }); // the ridge, its ends up
    for (const f of [-1, 1]) ribbon(c, '#a9b8f4', curve([[x + f * top, y - h, 0.3], [x + f * w * 0.72, y - h * 0.26, 0.34], [x + f * w, y - h * 0.12, 0.2]], 8)); ribbon(c, '#a9b8f4', curve([[x - w, y - h * 0.08, 0.14], [x - w * 0.84, y + h * 0.18, 0.24], [x - w * 0.7, y + h * 0.24, 0.26], [x, y + h * 0.25, 0.26], [x + w * 0.7, y + h * 0.24, 0.26], [x + w * 0.84, y + h * 0.18, 0.24], [x + w, y - h * 0.08, 0.14]], 8)); };
  const beam = (x0, x1, y, h) => { shape(c, down(c, y - h, y, [0, '#8f9ae6'], [0.16, '#5a5cae'], [0.2, '#4a4a9a'], [1, '#2c2866']), (q) => q.rect(x0, y - h, x1 - x0, h)); for (const [x, f] of [[x0, 1], [x1, -1]]) shape(c, '#c4ccfa', (q) => q.rect(f > 0 ? x : x - 0.9, y - h, 0.9, h)); };
  for (const [x, w, y] of [[-25, 3.6, -21], [-11, 4.4, -30.5], [11, 4.4, -30.5], [25, 3.6, -21]]) { const f = x < 0 ? 1 : -1; shape(c, over(c, x - (f * w) / 2, x + (f * w) / 2, [0, '#4c1540'], [0.45, '#a82a48'], [0.8, '#f07252'], [1, '#ffab74']), (q) => q.rect(x - w / 2, y, w, -y - 1.6)); shape(c, over(c, x - f * w * 0.8, x + f * w * 0.8, [0, '#4a4692'], [0.6, '#8d88d0'], [1, '#d2cffa']), (q) => { q.moveTo(x - w * 0.6, -2.4); q.lineTo(x + w * 0.6, -2.4); q.quadraticCurveTo(x + w * 0.88, -1.6, x + w * 0.8, 0.1); q.lineTo(x - w * 0.8, 0.1); q.quadraticCurveTo(x - w * 0.88, -1.6, x - w * 0.6, -2.4); }); }
  beam(-29, 29, -13.6, 3.2); beam(-13.6, 13.6, -25.6, 2.2); for (const x of [-18, 18]) beam(x - 9.6, x + 9.6, -17.5, 1.8); // through the pillars, with the same ends on both sides
  roof(-21.5, -21.6, 14, 5); roof(21.5, -21.6, 14, 5); roof(0, -31.4, 22, 6.8);
}
return { terrace, steps, flight, stair, gate };
})();

// ──────────── window/js/ravine.js ────────────
AmbientLib['ravine'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { hall } = AmbientLib['heights'];
const { crag, ribbon, wall } = AmbientLib['kit'];
const { down, over, shape } = AmbientLib['land'];
const { terrace } = AmbientLib['sect'];








const { sin, max, min, PI, floor } = Math, TAU = PI * 2;
const poly = (c, pts) => { pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
const HOUSE = { wall: '#3c1638', post: '#9a3050', tile: '#262460', edge: '#a0a8f2', light: '#ffce8c' };
/** The way up: the landings of the stair, the two ends of the bridge, the far end of the terrace: [across from the middle, up from below]; a lamp at each. */
const STAIR = [[-324, 22], [-236, 62], [-318, 102], [-234, 142], [-308, 182], [-214, 218], [-112, 218], [140, 218]];
/** The walls of the ravine, far, middle and near: the edge of each towards the gap, [across, up] from the top down. Where it comes forward there is a ledge. */
const WALLS = {
  far: [[[-128, 640], [-118, 520], [-96, 488], [-104, 372], [-72, 338], [-80, 236], [-52, 208], [-46, -20]], [[134, 640], [126, 500], [98, 470], [104, 352], [80, 322], [88, 220], [60, 190], [54, -20]]],
  mid: [[[-236, 640], [-228, 456], [-194, 428], [-208, 312], [-176, 286], [-184, 170], [-172, 80], [-160, -20]], [[258, 640], [246, 508], [222, 486], [250, 372], [212, 344], [228, 244], [206, 214], [222, 118], [196, 92], [200, -20]]],
  near: [[[-404, 640], [-392, 452], [-344, 424], [-358, 336], [-326, 312], [-318, 280], [-240, 262], [-208, 250], [-203, 217], [-186, 208], [-188, 176], [-204, 158], [-198, 84], [-172, 62], [-164, -20]], [[424, 640], [410, 484], [362, 456], [378, 338], [394, 318], [388, 218], [338, 190], [348, 96], [302, 68], [294, -20]]],
};
const TONES = { far: ['#8a76c8', '#5a4aa2', '#a884c4', '#b4a8ee'], mid: ['#6152a8', '#372e7a', '#6c4e98', '#9d94e6'], near: ['#403a82', '#1d1b4e', '#2b2260', '#7f79d6'] };
/** The stair in the wall: every flight stands in a cut, the rock's inside dark behind it, its steps with their fronts; the landings are slabs that hold it. It comes up from below the picture. */
function climb(c, at, s) {
  const way = [[-244, -20], ...STAIR]; for (let i = 0; i < 6; i++) { const [x0, y0] = way[i], [x1, y1] = way[i + 1], f = Math.sign(x1 - x0), A = [x0 + f * 13, y0], B = [x1 - f * 13, y1], k = Math.round((B[1] - A[1]) / 4.6), up = 27, edge = [];
    // the cut: over the steps as high as somebody needs it
    const cut = [[A[0] - f * 26, y0], [A[0] - f * 25, y0 + 24], [A[0] - f * 4, y0 + up + 3], [(A[0] * 2 + B[0]) / 3, y0 + (y1 - y0) / 3 + up - 2], [(A[0] + 2 * B[0]) / 3, y0 + ((y1 - y0) * 2) / 3 + up + 3], [B[0] + f * 2, y1 + up], ...(i === 5 ? [[-206, y1 + up - 1], [-204, y1]] : [[B[0] + f * 26, y1 + 25], [B[0] + f * 27, y1]]), [B[0], y1]]; shape(c, down(c, ...[y1 + up, y0].map((v) => at([0, v])[1]), [0, '#14123f'], [1, '#231f5c']), (q) => poly(q, [...cut, A].map(at))); ribbon(c, '#8f88dc', cut.slice(1, 7).map((o) => [...at(o), 0.7 * s])); ribbon(c, '#0c0a2c80', cut.slice(1, 7).map(([x, y]) => [...at([x, y - 2.6]), 1.6 * s]));
    for (let j = 0; j <= k; j++) { const u = j / k, X = A[0] + (B[0] - A[0]) * u, Y = A[1] + (B[1] - A[1]) * u; edge.push([X, Y]); if (j < k) edge.push([X, A[1] + ((B[1] - A[1]) * (j + 1)) / k]); }
    // the steps: light on every tread, the front of the flight in the shade below, running out into the rock
    shape(c, down(c, at([0, y1])[1], at([0, y0 - 22])[1], [0, '#6f67b6'], [1, '#3a3478']), (q) => poly(q, [...edge, [B[0], B[1] - 13], [A[0], A[1] - 13]].map(at))); shape(c, down(c, at([0, y1 - 13])[1], at([0, y0 - 40])[1], [0, '#1f1c54cc'], [1, '#1f1c5400']), (q) => poly(q, [[B[0], B[1] - 13], [A[0], A[1] - 13], [A[0], A[1] - 28], [B[0], B[1] - 30]].map(at))); for (let j = 1; j < edge.length - 1; j += 2) ribbon(c, '#cfc9ff', [[...at(edge[j]), 0.75 * s], [...at(edge[j + 1]), 0.75 * s]]); }
  for (let i = 0; i < 6; i++) { const [x, y] = STAIR[i], W = i === 5 ? 22 : 18, [l, t] = at([x - W, y]); shape(c, down(c, t, t + 13 * s, [0, '#8a82cc'], [0.35, '#5a529e'], [1, '#3a3478']), (q) => poly(q, [[x - W, y], [x + W, y], [x + W - 3, y - 13], [x - W + 3, y - 13]].map(at))); c.fillStyle = '#d6d0ff'; c.fillRect(l - 1 * s, t - 1 * s, (2 * W + 2) * s, 2 * s); shape(c, '#17144466', (q) => poly(q, [[x - W + 3, y - 13], [x + W - 3, y - 13], [x + W - 7, y - 22], [x - W + 8, y - 24]].map(at))); }
}
/** The bridge from the last landing to the terrace: one arch between two rocks, a rail on posts from end to end. */
function bridge(c, at, s) {
  const [x0, y] = STAIR[5], [x1] = STAIR[6], a = x0 + 16, b = x1 + 4, top = (u) => y + 15 * sin(PI * u), X = (u) => a + (b - a) * u, N = 24, line = (d) => Array.from({ length: N + 1 }, (_, i) => [X(i / N), top(i / N) + d]), under = Array.from({ length: N + 1 }, (_, i) => { const u = i / N, v = 0.08 + 0.84 * u; return [X(v), y - 44 + 50 * sin(PI * u) ** 0.62]; });
  shape(c, down(c, at([0, y + 15])[1], at([0, y - 50])[1], [0, '#8f86d8'], [0.4, '#625aa8'], [1, '#3a3478']), (q) => poly(q, [...line(0), [b, y - 44], ...under.slice().reverse(), [a, y - 44]].map(at))); ribbon(c, '#aaa2ee', under.map((o) => [...at(o), 1.1 * s])); for (let i = 1; i < N; i++) { const [p, q] = under[i], [m, n] = under[i - 1], l = Math.hypot(p - m, q - n), dx = (-(q - n) / l) * 7, dy = ((p - m) / l) * 7; ribbon(c, '#3a347899', [[...at([p, q]), 0.45 * s], [...at([p + dx, q + dy]), 0.45 * s]]); } // the stones of the arch
  ribbon(c, '#d6d0ff', line(0).map((o) => [...at(o), 1.1 * s])); ribbon(c, '#8a82cc', line(4.2).map((o) => [...at(o), 0.6 * s])); ribbon(c, '#c4bdf8', line(10.5).map((o) => [...at(o), 1 * s])); for (let i = 0; i <= 6; i++) { const u = i / 6, [px, py] = at([X(u), top(u)]), e = i % 6 ? 0 : 1; shape(c, over(c, px - 2 * s, px + 2 * s, [0, '#a9a1ea'], [1, '#5a529e']), (q) => q.rect(px - (1.3 + 0.6 * e) * s, py - (12.5 + 2.5 * e) * s, (2.6 + 1.2 * e) * s, (13 + 2.5 * e) * s)); shape(c, '#d6d0ff', (q) => q.arc(px, py - (13 + 2.8 * e) * s, (1.7 + 0.7 * e) * s, 0, TAU)); }
}
const MOUND = { left: [[-0.45, 0], [-0.455, 0.2], [-0.43, 0.32], [-0.46, 0.46], [-0.43, 0.56], [-0.52, 0.68], [-0.55, 1]], right: [[0.55, 0], [0.56, 0.19], [0.62, 0.27], [0.6, 0.5], [0.61, 0.68], [0.7, 0.78], [0.72, 1]], ridges: [[[-0.28, 0], [-0.24, 0.16], [-0.31, 0.32], [-0.24, 0.52], [-0.32, 0.72], [-0.28, 1]], [[-0.02, 0], [0.03, 0.2], [-0.05, 0.38], [0.02, 0.6], [-0.04, 0.8], [0.0, 1]], [[0.27, 0], [0.24, 0.2], [0.32, 0.36], [0.26, 0.56], [0.36, 0.76], [0.33, 1]]], cracks: [[[-0.05, 0.38], [-0.12, 0.46], [-0.1, 0.58]]] };
/** The whole of it as it stands under low clouds, for a card: `at` as in the picture, `T` how high it reaches. The clouds and the lamps' light come after it. */
function still(c, at, s, T) {
  for (const k of ['far', 'mid']) { for (const [i, side] of [[0, -1], [1, 1]]) wall(c, WALLS[k][i], side, TONES[k], at, T, (k === 'far' ? 3 : 11) + i, s); if (k === 'far') { const [x, y] = at([-141, 0]); shape(c, over(c, x - 17 * s, x + 17 * s, [0, '#e4dcff00'], [0.3, '#e4dcffb0'], [0.7, '#e4dcffd0'], [1, '#e4dcff00']), (q) => q.rect(x - 17 * s, y - T * s, 34 * s, T * s)); } }
  const [X, B] = at([0, 0]); bridge(c, at, s); crag(c, X, B + 6 * s, 252 * s, 218 * s, MOUND, { lit: '#8076c4', dark: '#3b3380', low: '#5c4590', rim: '#c2bbfa' }); terrace(c, X + 16 * s, B - 218 * s, 158 * s, s, 0.11, ['#8f86d8', '#5a529e', '#2f2a6e', '#d6d0ff']); terrace(c, X + 18 * s, B - 226 * s, 124 * s, s, 0.07, ['#a69ee8', '#7068b4', '#3a3478', '#e2deff']);
  for (const [dx, W, floors] of [[-52, 58, 1], [88, 58, 1], [18, 104, 3]]) hall(c, X + dx * s, B - 228 * s, W * s, { floors, ...HOUSE }); for (const [i, side] of [[0, -1], [1, 1]]) wall(c, WALLS.near[i], side, TONES.near, at, T, 21 + i, s); climb(c, at, s);
}

return { STAIR, still };
})();

// ──────────── window/js/umbrella.js ────────────
AmbientLib['umbrella'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { al, down, shape } = AmbientLib['land'];
const { ribbon } = AmbientLib['kit'];





const { sin, cos, PI, hypot, max, min } = Math, TAU = PI * 2;
const RED = { deep: '#7a1f3c', paper: ['#b02a48', '#ea5a48', '#ffb06a'], band: ['#ffb98a', '#fff0c8'], rim: '#ffd9c0', wood: '#c98a4a' }, BLUE = { deep: '#1d3a78', paper: ['#2c4fa8', '#5a9ad8', '#b8f0e4'], band: ['#c4ecf0', '#ffffff'], rim: '#e8fbff', wood: '#7f8fc0' };
const line = (c, col, wide, draw) => { c.strokeStyle = col; c.lineWidth = wide; c.lineCap = 'round'; c.beginPath(); draw(c); c.stroke(); };
/** A place on the paper: `u` round it, -1 the left edge, 1 the right; `t` from its top (0) to its rim (1). */
const paper_ = (u, t) => { const x = 37 * u, q = (u + 1) / 2, y = 5 * ((1 - q) ** 2 + q * q) + 26 * q * (1 - q), cx = x * (0.62 - 0.026 * u * u), cy = -8.4 - 2.6 * u * u; return [2 * (1 - t) * t * cx + t * t * x, (1 - t) ** 2 * -17 + 2 * (1 - t) * t * cy + t * t * y]; };
const field = (c, u0, u1, t0, t1) => { const n = 24, o = []; for (let i = 0; i <= n; i++) o.push(paper_(u0 + ((u1 - u0) * i) / n, t1)); for (let i = 0; i <= 10; i++) o.push(paper_(u1, t1 + ((t0 - t1) * i) / 10)); for (let i = n; i >= 0; i--) o.push(paper_(u0 + ((u1 - u0) * i) / n, t0)); for (let i = 0; i <= 10; i++) o.push(paper_(u0, t0 + ((t1 - t0) * i) / 10)); o.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
/** A paper umbrella in units, its middle at (0, 0), upright. `soft`: only what one sees of it as a light under water. */
function umbrella(c, { deep, paper, band, rim, wood }, soft = false) {
  if (!soft) { line(c, wood, 1.9, (q) => { q.moveTo(0, -10); q.lineTo(0, 30); }); line(c, al('#fff0d8', 0.35), 0.5, (q) => { q.moveTo(-0.5, 6); q.lineTo(-0.5, 29); }); }
  shape(c, down(c, -18, 9, [0, paper[0]], [0.55, paper[1]], [1, paper[2]]), (q) => field(q, -1, 1, 0, 1)); shape(c, down(c, -8, 9, [0, band[0]], [1, band[1]]), (q) => field(q, -1, 1, 0.66, 0.78)); const E = [-1, -0.81, -0.6, -0.36, -0.12, 0.12, 0.36, 0.6, 0.81, 1];
  if (soft) return; for (let i = 0; i < 9; i++) if (i % 2) shape(c, al(deep, 0.16), (q) => field(q, E[i], E[i + 1], 0, 1)); // every other of its faces lies a little away from the light
  for (const u of E.slice(1, -1)) ribbon(c, deep, Array.from({ length: 13 }, (_, i) => [...paper_(u, (i / 12) * 0.97), 0.2 + 0.09 * (i / 12)])); shape(c, al(deep, 0.5), (q) => field(q, -1, 1, 0.965, 1)); ribbon(c, al(rim, 0.9), Array.from({ length: 33 }, (_, i) => [...paper_(i / 16 - 1, 0.985), 0.24])); ribbon(c, al(rim, 0.55), Array.from({ length: 13 }, (_, i) => [...paper_(-0.995, i / 12), 0.2]));
  line(c, deep, 2.4, (q) => { q.moveTo(0, -17); q.lineTo(0, -21); }); shape(c, deep, (q) => q.ellipse(0, -16.4, 3, 1.5, 0, 0, TAU));
}
return { RED, BLUE, umbrella };
})();

// ──────────── window/js/woods.js ────────────
AmbientLib['woods'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { line } = AmbientLib['heights'];
const { al, down, mix, over, shape, slant } = AmbientLib['land'];







const { sin, cos, max, min, abs, PI, floor } = Math, TAU = PI * 2;

/** A stem from its foot up out of the picture: `W` thick, its joints, and leaves on short twigs, that grow where a joint is and out to the side they are on. `at`: joints (from the foot) that have leaves for certain, with their side; `least`: how large a twig is at least. */
function stem(c, x, foot, W, H, { dark, mid: half, lit, ring, leaf }, r, { bend = 0, leaves = 1, from = 0.3, at = null, least = 15 } = {}) {
  const X = (y) => x + bend * ((foot - y) / H) ** 1.8, joint = W * r.in(5.2, 6.4), grade = (w, X0, k = 0) => over(c, X0 - w / 2, X0 + w / 2, [0, mix(dark, ring, k * 0.5)], [0.32, mix(half, ring, k)], [0.62, mix(lit, ring, k)], [0.74, mix(half, ring, k)], [1, mix(dark, ring, k * 0.5)]), twigs = [];
  let y = foot; for (let i = 0; y > foot - H; i++) { const n = y - joint * (0.75 + 0.25 * min(1, i / 3)) * r.in(0.92, 1.08), a = X(y), b = X(n), w = W * (1 - 0.18 * ((foot - y) / H)), m = (a + b) / 2, M = (y + n) / 2; shape(c, grade(w, m), (q) => { q.moveTo(a - w * 0.5, y); q.bezierCurveTo(a - w * 0.46, y - w * 0.4, m - w * 0.455, M, b - w * 0.5, n); q.lineTo(b + w * 0.5, n); q.bezierCurveTo(m + w * 0.455, M, a + w * 0.46, y - w * 0.4, a + w * 0.5, y); q.closePath(); });
    if (W > 3) { // the joint: a rounded ring, a little wider than the stem, light above, and under it a shade that runs out
      const k = max(0.7, w * 0.085), sag = w * 0.05; shape(c, down(c, n, n + w * 0.5, [0, al(dark, 0.62)], [1, al(dark, 0)]), (q) => { q.moveTo(b - w * 0.5, n); q.quadraticCurveTo(b, n + sag, b + w * 0.5, n); q.lineTo(b + w * 0.48, n + w * 0.5); q.lineTo(b - w * 0.48, n + w * 0.5); q.closePath(); });
      shape(c, grade(w * 1.08, b, 0.75), (q) => { q.moveTo(b - w * 0.5, n - k); q.quadraticCurveTo(b - w * 0.56, n, b - w * 0.5, n + k * 0.7); q.quadraticCurveTo(b, n + k * 0.7 + sag * 2, b + w * 0.5, n + k * 0.7); q.quadraticCurveTo(b + w * 0.56, n, b + w * 0.5, n - k); q.quadraticCurveTo(b, n - k + sag * 2, b - w * 0.5, n - k); q.closePath(); }); }
    const f = r() < 0.5 ? -1 : 1, sure = at?.find(([J]) => J === i); if (sure || (leaves && (foot - n) / H > from && r() < 0.62 * leaves)) twigs.push([b + (sure?.[1] ?? f) * w * 0.4, n - w * 0.04, max(W * 1.5, least) * r.in(0.85, 1.25), sure?.[1] ?? f]); y = n; }
  for (const [u, v, z, f] of twigs) spray(c, u, v, z, leaf, r, f);
}
/** Leaves on a twig: long, pointed, hanging a little. */
function spray(c, x, y, s, [deep, light], r, side = r() < 0.5 ? -1 : 1) {
  const tx = x + side * s * 0.75, ty = y - s * 0.28; line(c, deep, max(0.7, s * 0.035), (q) => { q.moveTo(x, y); q.quadraticCurveTo(x + side * s * 0.4, y - s * 0.3, tx, ty); });
  for (const [u, a, l] of [[0.45, 0.9, 0.7], [0.75, 0.15, 0.85], [1, 0.62, 1], [1, 0.12, 0.95], [1, 1.12, 0.75]].slice(r() < 0.4 ? 1 : 0)) { const X = x + side * s * (0.8 * (1 - u) * u + 0.75 * u * u), Y = y - s * (0.6 * (1 - u) * u + 0.28 * u * u), L = s * l * r.in(0.8, 1.1), A = a + r.in(-0.14, 0.14), dx = side * cos(A) * L, dy = sin(A) * L, nx = -dy * 0.12, ny = dx * 0.12; shape(c, slant(c, X, Y, X + dx, Y + dy, [0, deep], [1, light]), (q) => { q.moveTo(X, Y); q.quadraticCurveTo(X + dx * 0.36 + nx, Y + dy * 0.36 + ny, X + dx, Y + dy); q.quadraticCurveTo(X + dx * 0.36 - nx, Y + dy * 0.36 - ny, X, Y); }); }
}
return { stem, spray };
})();

// ──────────── window/js/figure.js ────────────
AmbientLib['figure'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Only what the pictures use of it.

const { drift, Length } = AmbientLib['cloth'];
const { line } = AmbientLib['heights'];
const { al, over, shape, slant } = AmbientLib['land'];





const { sin, max, min, PI } = Math, TAU = PI * 2;

/** Somebody from behind who looks out: the weight on the right leg, the left foot turned out, the left elbow bent; a long robe to the ankles, girded, open behind from the knees down; straw hat, tied hair, a sword on the back whose strap goes over the left shoulder and round the right side. The feet at (0, 0), 75 high without the hat. */
class Swordsman {
  constructor() { this.t = 0; this.rest = 0; this.w = [0, 0, 0, 0]; this.v = [0, 0, 0, 0]; const L = (o) => new Length({ n: 7, waves: 0.9, quick: 0.7, ...o }); this.cord = L({ long: 11, heavy: 1.5, flutter: 0.22, firm: 11, k: 4.1 }); this.hair = L({ long: 13, heavy: 2.6, flutter: 0.1, firm: 18, k: 5.6 }); for (let i = 0; i < 400; i++) this.tick(1 / 60, 0.3); }
  /** `ax`: the wind, to the right. It goes down the robe: at the thigh a little and at once, then the calf, the hem on the left, and most and last the hem on the right. */
  tick(dt, ax) { this.t += dt; const g = ax * (1 + 0.3 * drift(this.t * 0.28, 2)); for (let i = 0; i < 4; i++) { const from = i ? this.w[i - 1] * [0, 2.5, 1.5, 1.75][i] : g * 2.1, to = from + (0.06 + 0.9 * g) * [0.1, 0.35, 0.7, 0.9][i] * drift(this.t * 0.55 - i * 0.6, i), k = [5, 4.2, 3.6, 3][i]; this.v[i] += ((to - this.w[i]) * k - this.v[i] * 3) * dt; this.w[i] += this.v[i] * dt; } this.cord.step(dt, this.t, g * 1.1, 0, null); this.hair.step(dt, this.t, g * 0.7, 0, PI / 2 - 0.08); }
  go(dt, ax) { for (this.rest = min(0.1, this.rest + dt); this.rest >= 1 / 60; this.rest -= 1 / 60) this.tick(1 / 60, ax); }
  draw(c) {
    const [a, b, d, e] = this.w; c.save(); c.lineCap = c.lineJoin = 'round';
    // legs: cloth bound into boots; the right one carries the weight, the left one rests, its foot turned out
    for (const [x, turn, dark] of [[-4.2, -1, 0], [3.4, 0.22, 1]]) { shape(c, over(c, x - 3, x + 3, [0, dark ? '#2f5a68' : '#35626e'], [1, '#1c3c4a']), (q) => { q.moveTo(x - 2.7, -25); q.bezierCurveTo(x - 3.1, -21, x - 2.8, -18, x - 2.5, -15); q.lineTo(x + 2.4, -15); q.bezierCurveTo(x + 2.8, -18, x + 2.9, -21, x + 2.6, -25); q.closePath(); });
      shape(c, over(c, x - 3, x + 3, [0, '#35505a'], [0.35, '#23363f'], [1, '#131f27']), (q) => { q.moveTo(x - 2.7, -16); q.quadraticCurveTo(x, -15, x + 2.6, -16); q.bezierCurveTo(x + 3.2, -12.5, x + 2.5, -8, x + 1.7, -4); if (turn > 0) { q.quadraticCurveTo(x + 2.1, -2.2, x + 3.1, -1.2); q.quadraticCurveTo(x + 3.7, 0.5, x + 2.2, 0.8); q.lineTo(x - 1.5, 0.8); q.quadraticCurveTo(x - 2.4, 0.4, x - 1.9, -1.4); } else { q.quadraticCurveTo(x + 2, -1.6, x + 1.8, 0.2); q.quadraticCurveTo(x + 0.4, 1, x - 1.4, 0.9); q.quadraticCurveTo(x - 4.6, 2.2, x - 6.6, 1.7); q.quadraticCurveTo(x - 7.6, 0.8, x - 5.4, -0.9); q.quadraticCurveTo(x - 3.2, -2, x - 1.9, -4); } q.bezierCurveTo(x - 2.7, -8, x - 3.4, -12.5, x - 2.7, -16); q.closePath(); }); line(c, '#6f8f8c', 0.55, (q) => { q.moveTo(x - 2.6, -15.3); q.quadraticCurveTo(x, -14.3, x + 2.5, -15.3); }); line(c, al('#7fa8a4', 0.5), 0.4, (q) => { q.moveTo(x - 1.9, -13); q.quadraticCurveTo(x - 2, -8, x - 1.3, -4.4); }); }
    // a pale robe under the long one: its edge at the ankles, and where that is open
    shape(c, over(c, -10, 12, [0, '#cfe0cc'], [0.5, '#a9c8bc'], [1, '#6f9c9c']), (q) => { q.moveTo(-7, -34); q.lineTo(8, -34); q.bezierCurveTo(8.6 + b * 0.6, -22, 9.4 + e * 0.6, -12, 9.8 + e * 0.8, -5.4); q.quadraticCurveTo(6.4 + e * 0.7, -2.9, 3 + d * 0.8, -4.4); q.quadraticCurveTo(-0.6 + d * 0.8, -2.8, -4 + d * 0.8, -4.3); q.quadraticCurveTo(-7 + d * 0.8, -3.2, -9.4 + d * 0.8, -5.6); q.bezierCurveTo(-9.2 + b * 0.5, -14, -8 + a, -24, -7, -34); q.closePath(); }); line(c, '#6f9c98', 0.5, (q) => { q.moveTo(2.4 + b * 0.5, -20); q.quadraticCurveTo(2.8 + b * 0.8, -12, 2.9 + d * 0.8, -4.6); });
    // the nape, a collar
    shape(c, '#d4a084', (q) => q.rect(-2, -69, 4, 6)); shape(c, '#e6dcc4', (q) => { q.moveTo(-2.9, -65.8); q.quadraticCurveTo(0, -64.2, 2.9, -65.8); q.lineTo(3.4, -63.8); q.quadraticCurveTo(0, -62, -3.4, -63.8); q.closePath(); });
    // the robe: over sloping shoulders, girded at the waist, long and narrow over the legs, wider only at the hem; the left elbow holds it out
    const up = max(0, e), H = (u) => d + (e - d) * u, hem = [[-11.4, -7], [-9.2, -4.3], [-6.7, -6.3], [-4.3, -4], [-1.6, -5.9], [0, -4.5], [1.7 - 0.1 * up, -5.5]].map(([x, y], i) => [x + H(i * 0.09), y - 0.06 * up * (i / 6)]), hem2 = [[3.7 + 0.16 * up, -6], [6, -4], [8.3, -6.3], [10.4, -4.6], [12.4, -7.3]].map(([x, y], i) => [x + H(0.62 + i * 0.095), y - (0.12 + 0.07 * i) * up]), slit = [2.6 + b * 0.55, -21];
    const body = (q) => { q.moveTo(-3, -64.8); q.bezierCurveTo(-5.4, -64.2, -8, -62.8, -8.9, -59.8); q.bezierCurveTo(-10, -55.6, -11.6, -50.6, -13.2, -45.4); q.bezierCurveTo(-13.7, -43.4, -12, -41.8, -9.5, -40.4); q.bezierCurveTo(-9.9 + a * 0.4, -32, -10.1 + b * 0.7, -19, ...hem[0]); for (const i of [1, 3, 5]) q.quadraticCurveTo(...hem[i], ...hem[i + 1]); q.quadraticCurveTo(slit[0] - 0.7, -13, ...slit); q.quadraticCurveTo(slit[0] + 0.9 + 0.1 * up, -13, ...hem2[0]); for (const i of [1, 3]) q.quadraticCurveTo(...hem2[i], ...hem2[i + 1]); q.bezierCurveTo(10.6 + b * 0.9, -20, 9.6 + a * 0.6, -32, 8.7, -40.6); q.bezierCurveTo(9.2, -44.6, 9.9, -48.6, 10, -52); q.bezierCurveTo(9.8, -56.4, 9.5, -58.6, 8.8, -60.2); q.bezierCurveTo(7.8, -62.8, 5.4, -64.2, 3, -64.8); q.quadraticCurveTo(0, -63.2, -3, -64.8); q.closePath(); };
    shape(c, slant(c, -13, -60, 13, -8, [0, '#4aa0a8'], [0.36, '#2b7485'], [1, '#163f59']), body); c.save(); c.beginPath(); body(c); c.clip();
    // folds: above they go from the shoulders to the girdle, below from the girdle to the hem, and between them one feels the legs
    const fold = (col, P) => shape(c, col, (q) => { q.moveTo(...P[0]); q.bezierCurveTo(...P[1], ...P[2], ...P[3]); q.lineTo(P[3][0] + P[4], P[3][1]); q.bezierCurveTo(P[2][0] + P[4] * 0.6, P[2][1], P[1][0] + 0.3, P[1][1], ...P[0]); q.closePath(); }), long = (col, x0, x1, wide, u, top = -39) => fold(col, [[x0, top], [x0 + (x1 - x0) * 0.2 + a * 0.6, -30], [x0 + (x1 - x0) * 0.62 + b, -17], [x1 + H(u), -2], wide]);
    fold('#1b5068', [[-7.6, -61], [-8.4, -54], [-9.4, -48], [-9.7, -40], 1.5]); fold(al('#153f58', 0.85), [[-1.6, -57], [-1.4, -51], [-1.8, -45], [-2.6, -39], 1.7]); fold(al('#123a54', 0.9), [[6.8, -60], [5.8, -52], [5.6, -46], [4.6, -39], 2]); fold(al('#5fb4b8', 0.45), [[2.4, -58], [2.2, -52], [1.8, -46], [1.2, -40], 1]);
    long(al('#174a62', 0.85), -8.6, -10, 2.2, 0.05); long(al('#5fb4b8', 0.42), -6.4, -7, 2.1, 0.12, -37); long(al('#143e57', 0.9), -2.6, -3.2, 3.1, 0.32); long(al('#4d9fa8', 0.36), 1.4, 0.6, 1.3, 0.45, -36); long(al('#10344e', 0.75), 2.4, 3.4, 1.7, 0.6, -24); long(al('#4d9fa8', 0.36), 4, 5.6, 1.7, 0.72, -37); long(al('#10344e', 0.95), 6, 8.2, 3, 0.84); long(al('#0e2f48', 0.8), 8, 11, 2.4, 0.97);
    // the girdle, and the cloth that falls a little over it
    line(c, '#0f3049', 2.1, (q) => { q.moveTo(-10.4, -40.4); q.quadraticCurveTo(-0.6, -38.4, 9.6, -40.6); }); line(c, '#c9a25a', 0.45, (q) => { q.moveTo(-10.4, -39.7); q.quadraticCurveTo(-0.6, -37.7, 9.6, -39.9); }); line(c, al('#0c2a3c', 0.5), 0.7, (q) => { q.moveTo(-10, -41.9); q.quadraticCurveTo(-0.6, -39.9, 9.4, -42); }); c.restore();
    line(c, al('#7fbcb8', 0.7), 0.5, (q) => { q.moveTo(...hem[0]); for (const i of [1, 3, 5]) q.quadraticCurveTo(...hem[i], ...hem[i + 1]); }); line(c, al('#4f8f98', 0.7), 0.5, (q) => { q.moveTo(...hem2[0]); for (const i of [1, 3]) q.quadraticCurveTo(...hem2[i], ...hem2[i + 1]); }); // a woven edge
    line(c, '#c4ece0', 0.8, (q) => { q.moveTo(-3.2, -64.6); q.bezierCurveTo(-5.4, -64, -7.9, -62.6, -8.7, -59.6); q.bezierCurveTo(-9.8, -55.4, -11.4, -50.4, -12.9, -45.4); q.bezierCurveTo(-13.4, -43.4, -11.7, -41.6, -9.2, -40.2); q.bezierCurveTo(-9.6 + a * 0.4, -32, -9.8 + b * 0.7, -19, hem[0][0] + 0.3, -7.6); }); // the low sun on the left side
    // the strap: from the shoulder's edge across the back and round the side
    const strap = (W, k) => line(c, k, W, (q) => { q.moveTo(-7.7, -62.1); q.bezierCurveTo(-4, -57.6, 3.4, -50.4, 14, -42.4); }); c.save(); c.beginPath(); body(c); c.clip(); strap(2.1, '#4a2f28'); strap(1.2, '#8a5a3c'); c.restore();
    // hair, tied
    { const h = this.hair; h.lay(0.2, -65.4); shape(c, '#1a222c', (q) => { q.moveTo(-3.7, -72); q.bezierCurveTo(-4, -68.4, -2.7, -66, -1.3, -64.9); q.lineTo(1.7, -64.9); q.bezierCurveTo(2.9, -66, 4, -68.4, 3.7, -72); q.closePath(); }); const n = h.n; shape(c, '#1f2934', (q) => { q.moveTo(h.x[0] - 1.1, h.y[0]); for (let i = 1; i <= n; i++) { const w = 2.1 * sin(PI * min(1, 0.26 + (i / n) * 0.74)) + 0.1; q.lineTo(h.x[i] - w, h.y[i]); } for (let i = n; i >= 0; i--) { const w = i ? 2.1 * sin(PI * min(1, 0.26 + (i / n) * 0.74)) + 0.1 : 1.1; q.lineTo(h.x[i] + w, h.y[i]); } q.closePath(); }); line(c, al('#5f7f90', 0.7), 0.35, (q) => { q.moveTo(h.x[1] - 0.4, h.y[1]); for (let i = 2; i < n; i++) q.lineTo(h.x[i] - 0.5, h.y[i]); }); shape(c, '#c2432f', (q) => q.roundRect(-1.05, -65.2, 2.5, 1.5, 0.6)); }
    // the sword, flat on the back: scabbard, its bands on the strap, guard, grip
    c.save(); c.translate(1.2, -51.6); c.rotate(0.56); shape(c, al('#0c2a3c', 0.4), (q) => q.roundRect(-0.6, -12.6, 3.6, 38, 1.7)); shape(c, over(c, -1.6, 1.6, [0, '#7a4a3c'], [0.4, '#5a302c'], [1, '#2c1a20']), (q) => { q.moveTo(-1.5, -13.4); q.lineTo(1.5, -13.4); q.lineTo(1.35, 21); q.quadraticCurveTo(1.2, 24.6, 0, 24.9); q.quadraticCurveTo(-1.2, 24.6, -1.35, 21); q.closePath(); }); line(c, al('#e0a888', 0.55), 0.35, (q) => { q.moveTo(-0.9, -12.6); q.lineTo(-0.8, 20); }); for (const [y, H] of [[-13.6, 2], [-2.6, 1.8], [7.6, 1.8], [20.4, 4]]) shape(c, over(c, -1.8, 1.8, [0, '#f2d08a'], [0.5, '#c99a4a'], [1, '#8a6430']), (q) => q.roundRect(-1.8, y, 3.6, H, 0.5));
    shape(c, over(c, -3.6, 3.6, [0, '#f2d08a'], [1, '#9a7036']), (q) => { q.moveTo(-3.6, -14.6); q.quadraticCurveTo(-2, -16.2, 0, -15.6); q.quadraticCurveTo(2, -16.2, 3.6, -14.6); q.quadraticCurveTo(2, -13.4, 0, -13.7); q.quadraticCurveTo(-2, -13.4, -3.6, -14.6); q.closePath(); }); shape(c, over(c, -1.1, 1.1, [0, '#4f6a86'], [1, '#22344a']), (q) => q.rect(-1.05, -25, 2.1, 9.4)); for (let i = 0; i < 5; i++) line(c, al('#a9c0d0', 0.55), 0.3, (q) => { q.moveTo(-1, -23.6 + i * 1.8); q.lineTo(1, -22.6 + i * 1.8); }); shape(c, over(c, -1.6, 1.6, [0, '#f2d08a'], [1, '#9a7036']), (q) => { q.moveTo(-1.2, -25); q.lineTo(1.2, -25); q.quadraticCurveTo(2, -26.6, 0, -27.6); q.quadraticCurveTo(-2, -26.6, -1.2, -25); q.closePath(); }); c.restore();
    // a cord from the pommel, with a soft tassel
    { const X = 1.2 + 27 * sin(0.56), Y = -51.6 - 27 * Math.cos(0.56), l = this.cord; l.lay(X, Y); line(c, '#b8402e', 0.55, (q) => { q.moveTo(l.x[0], l.y[0]); for (let i = 1; i <= l.n; i++) q.lineTo(l.x[i], l.y[i]); }); const n = l.n, [tx, ty] = [l.x[n], l.y[n]], lean = (l.x[n] - l.x[n - 2]) * 0.5; shape(c, '#e0b45c', (q) => q.arc(tx, ty, 0.85, 0, TAU)); for (let i = 0; i < 9; i++) { const u = (i - 4) / 4; line(c, i % 2 ? '#d8523c' : '#a8301f', 0.55, (q) => { q.moveTo(tx + u * 0.4, ty + 0.6); q.bezierCurveTo(tx + u * 1.1 + lean * 0.3, ty + 2.6, tx + u * 1.3 + lean * 0.8, ty + 4.6, tx + u * 1.1 + lean * 1.3, ty + 7 - 0.5 * u * u); }); } }
    // the hat, a little from above
    c.save(); c.translate(0, -72); c.rotate(-0.03); shape(c, slant(c, -11, -7, 11, 5, [0, '#fff0b8'], [0.5, '#e6b05e'], [1, '#9c6238']), (q) => { q.moveTo(-11.2, 1.4); q.quadraticCurveTo(-5, -3.8, 0, -7.8); q.quadraticCurveTo(5, -3.8, 11.2, 1.4); q.quadraticCurveTo(7.4, 5.4, 0, 5.7); q.quadraticCurveTo(-7.4, 5.4, -11.2, 1.4); q.closePath(); }); for (const [x0, y0] of [[-9.4, 3], [-6.6, 4.5], [-3.4, 5.4], [0, 5.7], [3.4, 5.4], [6.6, 4.5], [9.4, 3]]) line(c, al('#8a5230', 0.5), 0.3, (q) => { q.moveTo(0, -7.6); q.quadraticCurveTo(x0 * 0.5, y0 * 0.2 - 1.8, x0, y0); }); for (const k of [0.45, 0.75]) line(c, al('#8a5230', 0.32), 0.28, (q) => { q.moveTo(-11.2 * k, -7.8 + 9.2 * k); q.quadraticCurveTo(0, -7.8 + 17 * k, 11.2 * k, -7.8 + 9.2 * k); }); line(c, al('#fffbe0', 0.9), 0.6, (q) => { q.moveTo(-11.2, 1.4); q.quadraticCurveTo(-5, -3.8, 0, -7.8); }); c.restore(); c.restore();
  }
}

return { Swordsman };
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
const { paintBack, paintCity, plan } = AmbientLib['city'];
const { BAY, GROUND, LAMP, PANES, SHOPS, STAIR, STOREY, STRIP, THINGS, cellAt, paintFace, paintShop } = AmbientLib['shops'];
const { paintCable } = AmbientLib['kerb'];
const { SHIP, drawPose, drawRim, drawShip, pose } = AmbientLib['ship'];
const { BODY, paintBody } = AmbientLib['abyss'];
const { drawKnot } = AmbientLib['knots'];
const { cheek, foot: gateFoot, ring, shore, WATER, within } = AmbientLib['gate'];
const { cut, hall } = AmbientLib['heights'];
const { hill, spear: spear_, tuft } = AmbientLib['hill'];
const { clouds, crag: crag_, CRAGS, dice, pine: pine_, range, SPIRES } = AmbientLib['kit'];
const { STAIR: WAY_UP, still: ravine } = AmbientLib['ravine'];
const { flight, gate: gate_, stair, terrace } = AmbientLib['sect'];
const { RED, umbrella: umbrella_ } = AmbientLib['umbrella'];
const { stem: cane } = AmbientLib['woods'];
const { Swordsman } = AmbientLib['figure'];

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
  sea: 'Something swims by in the dark, with a light of its own',
  xianxia: 'A spear and its red horsehair, in the wind',
  immortals: 'Standing on a sword, before the moon',
  yunhai: 'One peak above a sea of clouds, by moonlight',
  zhulin: 'Light between bamboo stems',
  qianshi: 'An umbrella left in the rain',
  zongmen: 'Many steps, and a gate with light in it',
  dujie: 'A temple in a ravine, and lamps up to it',
  mijing: 'A round door in still water, with another sky in it',
  dock: 'A heavy craft leaves the port for the city, seen from behind',
  train: 'The middle bunk, rails in the dusk',
  metro: 'Shanghai, the last train home',
  walk: 'A noodle shop still open, late, on foot',
  jianghu: 'Somebody with a sword, high over a town by a river',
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
/** The gate; `bare`: only what stands, without the steps under it. */
const gate = (b, bare = false) => {
  const roof = (x, y, w, h) => (c) => { c.moveTo(x - w, y); c.quadraticCurveTo(x - w * 0.72, y - h * 0.1, x - w * 0.6, y - h); c.lineTo(x + w * 0.6, y - h); c.quadraticCurveTo(x + w * 0.72, y - h * 0.1, x + w, y); c.quadraticCurveTo(x + w * 0.8, y + h * 0.36, x + w * 0.7, y + h * 0.3); c.lineTo(x - w * 0.7, y + h * 0.3); c.quadraticCurveTo(x - w * 0.8, y + h * 0.36, x - w, y); }, tile = (y, h) => [['#7f8fdc', '#3a3f8a', '#231f52'], [50, y - h, 50, y + h * 0.4], { gap: 2.2, rim: '#cfe0ff', rimmed: 0.6 }];
  // what shines through it lies on the steps
  if (!bare) STEPS.forEach(([y, w], i) => b.silk((c) => c.rect(50 - w, y, w * 2, 4.6), ['#3b3f86', '#8f6aa0', '#ffd596', '#fff0c4', '#ffd596', '#8f6aa0', '#3b3f86'], [50 - w, 0, 50 + w, 0], { gap: 60, alpha: 1 - i * 0.05, rimmed: 0.35 }));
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
/** For the other places: a drop on glass, a lantern, leaves on a stem, stone from above and below, a tree far off, a planet. */
const bead = (b) => { const { ctx } = b, g = ctx.createLinearGradient(0, -8, 0, 8); g.addColorStop(0, '#0c1a1e90'); g.addColorStop(0.55, '#9fc6c840'); g.addColorStop(1, '#eafaf4e0'); ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, -9); ctx.bezierCurveTo(2.4, -5, 6, -2.6, 6, 2); ctx.arc(0, 2, 6, 0, Math.PI); ctx.bezierCurveTo(-6, -2.6, -2.4, -5, 0, -9); ctx.fill(); ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.ellipse(-2.4, -1.4, 1.1, 1.9, 0.4, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; };
const lantern = (b) => { b.silk(ellipse(0, 0, 16, 13), ['#ff6a4a', '#ff3a50', '#a01030'], [0, -13, 0, 13], { gap: 3.6, rim: '#ffd0b0', rimmed: 0.6 }); b.air(0, 1, 11, 9, '#ffd890', 0.75); for (const y of [-12.4, 12.4]) b.cord(line(-6, y, 6, y), 2.4, '#1f9ba4'); b.cord(line(0, -13, 0, -18), 1.4, '#6a4050'); for (const x of [-2, 0, 2]) b.cord(line(x, 14, x * 1.4, 21), 0.9, '#c8203a'); };
const sprig = (b, c = ['#4fae4a', '#1f7a4c'], stem = '#2f917c') => { b.cord((q) => { q.moveTo(20, 100); q.bezierCurveTo(17, 66, 24, 36, 20, 4); }, 1.8, stem); for (const [y, side, l] of [[84, 1, 19], [72, -1, 21], [58, 1, 20], [46, -1, 18], [33, 1, 15], [22, -1, 12]]) leafAt(b, 20 + (y > 50 ? 0 : 1), y, side > 0 ? -0.55 : Math.PI + 0.55, l, c); };
const leafAt = (b, x, y, a, l, c) => { b.ctx.save(); b.ctx.translate(x, y); b.ctx.rotate(a); b.silk((q) => { q.moveTo(0, 0); q.bezierCurveTo(l * 0.3, -l * 0.34, l * 0.75, -l * 0.26, l, 0); q.bezierCurveTo(l * 0.7, l * 0.24, l * 0.25, l * 0.22, 0, 0); }, c, [0, -4, l, 3], { gap: 2.6, angle: 0.7, weave: 0.16 }); b.ctx.restore(); };
/** Stone that hangs: `n` teeth of it over 150 wide; upside down it stands. */
const teeth = (b, colours, k, up = false, n = 15) => { const { ctx } = b; ctx.save(); if (up) { ctx.translate(0, 50); ctx.scale(1, -1); } b.silk((c) => { c.moveTo(-6, -4); c.lineTo(156, -4); c.lineTo(156, 5); let x = 154; for (let i = 0; i < n * 2 && x > -4; i++) { const w = (158 / n) * (0.6 + 0.8 * Math.abs(sin(i * 2.7 + k))), h = 8 + (up ? 15 : 37) * Math.abs(sin(i * 1.9 + k * 1.3)) ** 2.2, m = x - w * 0.5, y = 5 + 2 * sin(i + k); c.bezierCurveTo(x - w * 0.26, y + 1, m + w * 0.12, h * 0.55, m + 0.35, h); c.quadraticCurveTo(m, h + 0.9, m - 0.35, h); c.bezierCurveTo(m - w * 0.12, h * 0.55, x - w * 0.74, y + 1, x - w, 5 + 2 * sin(i + 1 + k)); x -= w; } c.lineTo(-6, 4); c.closePath(); }, colours, [0, 0, 0, up ? 24 : 44], { gap: 60, rim: '#a8d4e0', rimmed: 0.1, dx: 0.35, dy: 0.5 }); ctx.restore(); };
const ridge = (p, c, low = c, foot = 34) => [[0, 0, 120, foot], 4, (b) => hills(b, p, foot, c, 1, true, low), 0.55];
/** Bamboo for the window: a length of a near stem and of a far one, and a leaf of each. */
const canes = (near, ring, far, thin, leaves, small) => [['stem', [-6, -1, 6, 31], 4.6, (b) => { b.silk((c) => c.rect(-4.2, -1, 8.4, 33), near, [-4.2, 0, 4.2, 0], { gap: 60, rimmed: 0 }); b.cord(line(-5, 1.4, 5, 1.4), 1.6, ring); }], ['reed', [-6, -1, 6, 31], 4.6, (b) => { b.silk((c) => c.rect(-4.2, -1, 8.4, 33), far, [-4.2, 0, 4.2, 0], { gap: 60, rimmed: 0 }); b.cord(line(-4.8, 1.4, 4.8, 1.4), 1.4, thin); }], ['leaf', [-1, -4, 17, 4], 2.4, (b) => leaf(b, 0, 0, 0, 16, leaves)], ['thin', [-1, -4, 17, 4], 2.4, (b) => leaf(b, 0, 0, 0, 16, small)]];
/** A small lamp that stands on the ground, 14 wide, 22 high. */
const standing = (b) => { b.silk((c) => c.roundRect(-5.5, -16, 11, 14, 2), ['#ffb45a', '#fff2c0', '#ffb45a'], [-6, 0, 6, 0], { gap: 60 }); b.cord(line(-6.4, -16.6, 6.4, -16.6), 1.8, '#4a2038'); b.cord(line(-6.4, -1.4, 6.4, -1.4), 2.2, '#4a2038'); b.cord((c) => c.arc(0, -17, 3.4, Math.PI, TAU), 0.8, '#6a3a50'); };
/** The dock's heavy craft (ship.js) in cloth of night, and the light of the port along its outline. */
const POLY = (q) => (c) => { c.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) c.lineTo(q[i], q[i + 1]); c.closePath(); };
const steel = (lo, hi) => (v) => `rgb(${lo.map((q, i) => Math.round(q + (hi[i] - q) * v)).join(' ')})`, heavy = (b) => drawShip(b.ctx, steel([20, 24, 46], [226, 234, 255])), heavyRim = (b) => drawRim(b.ctx, [['#ff62b0', -1], ['#4ad4f2', 1]]);
/** A shipping container: from its long side, ribbed, 60 wide, or from its doors, 14 wide; 14 high. In white it takes any colour in the window. */
const crate = (b, c, doors = false) => {
  const { ctx } = b, W = doors ? 14 : 60, was = ctx.globalAlpha, bar = (x, y, w, h, q, a) => { ctx.globalAlpha = was * a; ctx.fillStyle = q; ctx.fillRect(x, y, w, h); }; bar(0, 0, W, 14, c, 1);
  if (doors) { for (const x of [2.6, 5.2, 8.4, 11]) { bar(x - 0.35, 1.4, 0.8, 11.2, '#ffffff', 0.4); bar(x + 0.45, 1.4, 0.5, 11.2, '#000414', 0.4); } bar(6.7, 1, 0.7, 12, '#000414', 0.7); } else for (let x = 2.2; x < W - 2; x += 2.5) { bar(x, 1.6, 1, 10.8, '#000414', 0.3); bar(x + 1, 1.6, 0.5, 10.8, '#ffffff', 0.16); }
  const g = ctx.createLinearGradient(0, 0, 0, 14); g.addColorStop(0, '#00041400'); g.addColorStop(1, '#00041488'); bar(0, 0, W, 14, g, 1); bar(0, 0, W, 1.1, '#ffffff', 0.34); bar(0, 13, W, 1, '#000414', 0.75); bar(0, 0, 1, 14, '#000414', 0.45); bar(W - 1, 0, 1, 14, '#000414', 0.55); ctx.globalAlpha = was;
};
/** Eight containers on each other, 60 (or 14) wide, 112 high, in the colours of a port; the window takes as many of them as a stack has. */
const PAINT = ['#23676c', '#7c3b2c', '#7d5f2c', '#46567e', '#6a2437'];
/** A gantry crane that stands over the stacks: two pairs of legs, a long beam. 200 wide, 150 high. And what travels along it. */
const gantry = (b, k = '#0a0f2c', t = '#2b3872') => { const { ctx } = b, bar = (path, wide, c) => { ctx.strokeStyle = c; ctx.lineWidth = wide; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; ctx.beginPath(); path(ctx); ctx.stroke(); };
  for (const x of [18, 182]) { const s = x < 100 ? 1 : -1; bar(line(x, 20, x - s * 5, 149), 3.2, k); bar(line(x + s * 9, 20, x + s * 13, 149), 2.4, k); for (const y of [58, 100]) bar(line(x - s * 3, y, x + s * 11, y), 1.5, k); bar(line(x - s * 9, 148, x + s * 17, 148), 3.4, k); bar(line(x + s * 10, 46, x + s * 34, 22), 1.8, k); bar(line(x + s * 4.5, 14, x + s * 4.5, 2), 1.8, k); bar(line(x + s * 2.6, 2.4, x + s * 6.4, 2.4), 1.4, k); bar(line(x + s * 4.5, 3, x + s * 54, 14), 0.9, k); bar(line(x + s * 4.5, 3, x - s * 14, 14), 0.9, k); } // on each pair of legs a short mast, that holds the beam with a stay to either side
  bar(line(2, 24, 198, 24), 3.4, k); bar(line(2, 14, 198, 14), 1.8, k); for (const x of [2.8, 197.2]) bar(line(x, 13.2, x, 25.6), 1.8, k); for (let i = 0; i < 20; i++) { const x = 3 + i * 9.7; bar((c) => { c.moveTo(x, 23); c.lineTo(x + 4.85, 14.4); c.lineTo(x + 9.7, 23); }, 1, k); } bar(line(2, 12.8, 198, 12.8), 0.8, t); bar(line(2, 22.2, 198, 22.2), 0.6, t); for (const x of [16.6, 180.6]) bar(line(x, 26, x - (x < 100 ? 5 : -5), 148), 0.6, t); };
const trolley = (b) => { b.silk((c) => c.roundRect(0, 0, 26, 6, 1), ['#3a4888', '#141b44'], [0, 0, 0, 6], { gap: 60 }); b.silk((c) => c.roundRect(19, 5, 8, 9, 1), ['#26326c', '#10163a'], [0, 5, 0, 14], { gap: 60 }); b.silk((c) => c.rect(20.4, 7, 5.4, 3.6), ['#ffe2a8', '#ffc070'], [0, 7, 0, 11], { gap: 60, rimmed: 0 }); };
/** A wagon of the freight train, 84 wide, 22 high, and what pulls it. */
const wagon = (b, first) => { b.cloth((c) => c.rect(-40, 8, 80, 2.4), '#2a2620', { gap: 60 }); for (const x of [-28, -18, 18, 28]) b.bead(x, 10.4, 2.3, '#3a352c'); if (first) { b.silk((c) => { c.moveTo(-41, 8); c.lineTo(-40, -2); c.lineTo(-34, -8); c.lineTo(38, -8); c.lineTo(38, 8); c.closePath(); }, ['#4a5684', '#1c2348'], [0, -8, 0, 8], { gap: 60 }); b.silk((c) => c.rect(-34, -5.4, 9, 4.4), ['#ffe2a0', '#ffb647'], [0, -5, 0, -1], { gap: 60 }); } else { b.silk((c) => c.rect(-39, -7, 37, 15), ['#3a6a8c', '#18284c'], [0, -7, 0, 8], { gap: 3, angle: 1.57, weave: 0.35 }); b.silk((c) => c.rect(0, -7, 37, 15), ['#6a3a72', '#2a1a40'], [0, -7, 0, 8], { gap: 3, angle: 1.57, weave: 0.35 }); } };
/** A small country station: a low house with a tiled roof, a clock over its door and light in its windows; a board without a name; a bench; a lamp; a roof on posts, where it is a larger one. */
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
const stationCanopy = (b) => { for (const x of [14, 68, 122, 176]) { b.cord(line(x, 10, x, 58), 2, '#39433f'); b.cord((c) => { c.moveTo(x - 9, 9); c.lineTo(x, 18); c.lineTo(x + 9, 9); }, 1.2, '#39433f'); } b.silk((c) => { c.moveTo(0, 9); c.lineTo(8, 1); c.lineTo(182, 1); c.lineTo(190, 9); c.closePath(); }, ['#5f8a78', '#35594b'], [0, 1, 0, 9], { gap: 2.4, angle: 1.57, weave: 0.3 }); b.cord(line(0, 9.6, 190, 9.6), 1.6, '#24382f'); };
/** Something of a picture that stands still and is much to draw: once for each size, then as it is, `dy` lower. */
const kept = new Map(), once = (b, id, draw, dy = 0) => { const { ctx } = b, { width, height } = ctx.canvas, m = ctx.getTransform(), key = [b.id, id, width, height, m.a, m.d, m.e, m.f, b.small].join(' '); let s = kept.get(key); if (!s) { if (kept.size > 7) kept.clear(); s = Object.assign(document.createElement('canvas'), { width, height }); const q = s.getContext('2d'); q.setTransform(m); b.ctx = q; draw(q); b.ctx = ctx; kept.set(key, s); } ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(s, 0, dy * m.d); ctx.restore(); };
/** A row of joined clouds, painted once: `y` its crests, `z` its size (of the window's), [light, body, depth]; `dy` how far it has risen. */
const row = (b, id, y, z, seed, [light, body, deep], dy = 0) => once(b, id, (c) => { c.save(); c.translate(-94, y - 100 * z); clouds(c, { W: 290, H: 130 + 100 * z, y: 100 * z, z, seed, light, body, deep }); c.restore(); }, dy);
/** A moon with a clean edge, in its light. */
const orb = (b, x, y, r, colour, halo) => { b.air(x, y, r * 3.6, r * 3.6, halo, 0.55); b.air(x, y, r * 1.9, r * 1.9, halo, 0.55); const { ctx } = b; ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };
/** What the window needs of them, each once on its sheet: [name, where on the board (left, top, right, bottom), points for one unit, drawing, how fine it needs to be (1; soft things less)]. */
const PIECES = {};
function drawPiece(ctx, look, draw) { draw(new Brush(ctx, look, false)); }

/** Who stands on the sword in a picture: each picture has its own, that goes on by the picture's time and stays as it lies when that stands. */
const figures = new WeakMap();
const somebody = (b, t) => {
  const { canvas } = b.ctx; let f = figures.get(canvas); // the same canvas may have shown another mood before
  if (!f?.it) figures.set(canvas, (f = { at: 0, it: new Figure(3.4) })); else if (t < f.at) { f.at = 0; f.it.again(); }
  if (t > f.at) { f.it.pose(0.03 * drift(t * 0.5, 8), 0.03 * drift(t * 0.6, 6), 0.5 + 0.5 * drift(t * 0.36, 7)); f.it.go(Math.min(0.1, t - f.at), -0.8, 0.03); f.at = t; }
  return f.it;
};

/** The one who stands there, for the picture of that place: the wind goes on as the picture's time does. */
const wanderer = (b, t) => { const { canvas } = b.ctx; let f = figures.get(canvas); if (!f?.man) figures.set(canvas, (f = { at: 0, man: new Swordsman() })); if (t > f.at) { const d = Math.min(0.1, t - f.at); f.man.go(d, 0.34); } f.at = t; return f.man; };
const CARD = { wall: '#3c1638', post: '#a03048', tile: '#2c2a70', edge: '#a4aef4', light: '#ffd592' };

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
    // two curtains of light in folds that are never even, a low shore with firs, and still water that has it all once more
    const { ctx, look, small } = b, up = live * 0.9 * sin(t * 0.6), shore = 53, noise = (n) => { const v = sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); }, fold = (v) => { const i = Math.floor(v), u = v - i, e = u * u * (3 - 2 * u); return noise(i) * (1 - e) + noise(i + 1) * e; };
    b.sky(); b.motes([[8, 8, 0.32], [30, 5, 0.28], [92, 9, 0.32], [-8, 18, 0.3], [108, 20, 0.3], [70, 4, 0.28]], '#d8f8ec', t, live); b.air(50, 34, 90, 26, '#2bd08c', 0.22 + live * 0.05 * sin(t * 0.8));
    once(b, 'aurora', (c) => {
      const line = [[1, 25, 27, look.dye[0], look.air, 0.85], [0, 41, 33, look.dye[0], look.dye[2], 1]], at = (k, base, x) => base + (k ? 4.4 : 5.4) * sin(x * 0.055 + k * 2.4 + 0.6) + 1.4 * sin(x * 0.13 + k), veil = (dim) => { for (const [k, base, high, tip, hue, w] of line) {
        for (let x = -22; x <= 122; x += 1.5) { const wide = fold(x * 0.085 + k * 13 + 3), ray = fold(x * 0.27 + k * 29) ** 2, y = at(k, base, x), H = high * (0.62 + 0.3 * wide + 0.3 * ray), g = c.createLinearGradient(0, y, 0, y - H); g.addColorStop(0, `${hue}00`); g.addColorStop(0.04, `${hue}ff`); g.addColorStop(0.32, `${look.air}c0`); g.addColorStop(0.62, `${tip}a0`); g.addColorStop(1, `${tip}00`); c.globalAlpha = dim * w * Math.max(0, Math.min(1, (x + 22) / 18, (122 - x) / 18)) * (0.10 + 0.30 * wide + 0.46 * ray); c.fillStyle = g; c.fillRect(x - 1.5, y - H, 3, H); }
        c.lineCap = 'round'; for (const [W, a] of [[2.8, 0.16], [small ? 1.3 : 0.75, 0.88]]) { const g = c.createLinearGradient(-20, 0, 120, 0); for (const [q, v] of [[0, '00'], [0.22, 'ff'], [0.8, 'ff'], [1, '00']]) g.addColorStop(q, `#eafff2${v}`); c.strokeStyle = g; c.globalAlpha = dim * w * a; c.lineWidth = W; c.beginPath(); for (let x = -20; x <= 120; x += 2) c.lineTo(x, at(k, base, x)); c.stroke(); } } c.globalAlpha = 1; };
      const land = (dim) => { c.fillStyle = dim ? '#081f1e' : '#0f302c'; c.beginPath(); c.moveTo(-24, shore); c.quadraticCurveTo(10, shore - 5, 34, shore - 3); c.quadraticCurveTo(60, shore - 0.6, 78, shore - 2); c.quadraticCurveTo(100, shore - 4.4, 124, shore - 2.4); c.lineTo(124, shore); c.closePath(); c.fill(); c.fillStyle = '#05100f'; for (let i = 0; i < 26; i++) { const x = [6, 14, 27, 82, 91, 104, -8][i % 7] + 7 * (noise(i + 3) - 0.5), h = 2.2 + 3.4 * noise(i + 9); c.beginPath(); c.moveTo(x, shore - 1.2 - h); c.lineTo(x + h * 0.22, shore - 1); c.lineTo(x - h * 0.22, shore - 1); c.closePath(); c.fill(); } c.fillRect(-24, shore - 1.1, 148, 1.2); };
      veil(1); land(false); c.save(); c.beginPath(); c.rect(-90, shore, 280, 60); c.clip(); c.fillStyle = '#04100f'; c.fillRect(-90, shore, 280, 60); c.translate(0, 2 * shore); c.scale(1, -1); veil(0.42); land(true); c.restore();
    }, up); b.air(50, shore, 74, 2, '#7fe8b8', 0.22);
  },
  sea(b, t, live) {
    // dark water, one light that swims in it, and by it a part of the shape it belongs to
    const { ctx, small } = b, y = live * 1.4 * sin(t * 0.55 + 1), g = 1 + live * 0.12 * sin(t * 1.1), K = small ? 0.27 : 0.24, X = small ? 20 : 22, Y = small ? 16 : 17, LX = X + 6 * K, LY = Y + 64 * K + y;
    const sea = ctx.createLinearGradient(0, 0, 0, 80); for (const [q, c] of [[0, '#0b3044'], [0.4, '#051a28'], [1, '#01050a']]) sea.addColorStop(q, c); ctx.fillStyle = sea; ctx.fillRect(-90, -30, 280, 160); b.air(56, 30, 80, 40, '#0f4c64', 0.5);
    for (const [px, py, c, q] of [[12, 9, '#a9a0f8', 0.7], [91, 12, '#ffd38a', 0.9], [97, 46, '#7fe6f4', 0.6], [8, 49, '#9fe8c0', 0.6], [-12, 24, '#7fe6f4', 0.7], [114, 26, '#a9a0f8', 0.6]]) { b.air(px, py, 5 * q, 5 * q, c, 0.6); b.air(px, py, 1.3, 1.3, '#ffffff', 0.9 * q); }
    b.air(LX, LY, 40 * g, 36 * g, '#6fdcec', 0.42);
    once(b, 'sea', (c) => { const m = c.getTransform(), q = Math.hypot(m.a, m.b) * K, sheet = (draw) => { const e = Object.assign(document.createElement('canvas'), { width: Math.ceil(BODY[0] * q), height: Math.ceil(BODY[1] * q) }), d = e.getContext('2d'); d.scale(q, q); draw(d); return e; }, tinted = (fill) => sheet((d) => { paintBody(0)(d); d.globalCompositeOperation = 'source-in'; d.fillStyle = fill(d); d.fillRect(0, 0, ...BODY); });
      c.drawImage(tinted(() => '#01060b'), X, Y, BODY[0] * K, BODY[1] * K); c.drawImage(tinted((d) => { const l = d.createRadialGradient(6, 62, 4, 6, 62, 90); for (const [o, k] of [[0, '#9ff2ffb0'], [0.3, '#58bcd068'], [0.65, '#2a708828'], [1, '#2a708800']]) l.addColorStop(o, k); return l; }), X, Y, BODY[0] * K, BODY[1] * K); }, y);
    b.air(LX, LY, 11 * g, 11 * g, '#a8f6ff', 0.95); b.air(LX, LY, small ? 4.4 : 3.2, small ? 4.4 : 3.2, '#ffffff', 1);
  },
  xianxia(b, t, live) {
    // a spear set into a hilltop, its red horsehair in the wind, and a low moon
    const { ctx } = b, w = (k) => live * 1.8 * sin(t * 1.7 - k * 0.9); b.sky(); orb(b, 36, 32, 15.5, '#ffd9a8', '#ff9a68');
    once(b, 'wuxia', (c) => { c.save(); c.translate(-90, 0); range(c, [[-4, 47], [30, 41], [52, 45], [78, 37], [96, 43], [118, 47], [140, 48], [165, 41], [178, 44], [196, 38], [222, 45], [250, 39], [284, 46]], 62, { lit: '#94466a', dark: '#7c3a64', low: '#a84c62', rim: '#d88a86' }, { light: 126, seed: 6, wide: 0.22, haze: 0.5 }); hill(c, 280, 80, [[-0.03, 0.66], [0.2, 0.62], [0.36, 0.6], [0.45, 0.63], [0.56, 0.6], [0.66, 0.63], [0.8, 0.6], [1.03, 0.64]], [[0.36, 0.04, 0.07, 0.2], [0.56, 0.03, 0.06, 0.18]], ['#8a3f74', '#6a2f66', '#4a2154', '#f0a08c'], 0.3); hill(c, 280, 80, [[-0.03, 0.76], [0.2, 0.74], [0.34, 0.77], [0.45, 0.755], [0.55, 0.72], [0.62, 0.725], [0.72, 0.76], [1.03, 0.74]], [[0.44, 0.04, 0.07, 0.16], [0.68, -0.03, 0.05, 0.16]], ['#a04a80', '#7c376e', '#461d4e', '#ffb49a'], 0.3); c.restore(); });
    const grass = () => { if (!b.small) once(b, 'tufts', (c) => { for (const [x, y, z, k] of [[70.6, 62.6, 0.17, 1], [75, 63, 0.2, 2], [58, 64, 0.2, 3], [92, 63, 0.24, 4], [20, 64, 0.22, 4]]) { c.save(); c.translate(x, y); c.transform(1, 0, 0.12, 1, 0, 0); if (k > 2) c.scale(-1, 1); tuft(c, k, z, ['#3a1442', '#5c2458', '#e08a80']); c.restore(); } }); };
    b.motes([[22, 10, 0.6], [79, 12, 0.6]], '#ffc27a', t, live); ctx.save(); ctx.translate(72, 62.4); ctx.rotate(-0.24); ctx.save(); ctx.scale(0.71, 0.71); spear_(ctx, 1); ctx.translate(0, -62.4); ctx.save(); ctx.rotate(0.3); mane(b, w); ctx.restore(); ctx.fillStyle = '#ffd98a'; ctx.fillRect(-1.7, -0.7, 3.4, 1.5); ctx.restore(); ctx.restore(); grass();
  },
  immortals(b, t, live) {
    // somebody stands on a sword and lets it carry them, before the moon; pillars of stone far off, and the clouds under them
    const { ctx } = b, up = live * 1.2 * sin(t * 0.9), breath = (k) => live * 0.5 * sin(t * 0.7 + k); b.sky(); orb(b, 59, 21, 14.5, '#fff0bc', '#ffe9a8');
    once(b, 'pillars', (c) => { const C = { lit: '#97dcc2', dark: '#2a7a80', low: '#5fb3a4', rim: '#f0fce4' }, far = { lit: '#5faea0', dark: '#38868c', low: '#6fb8a6', rim: '#a8dcc8' }; for (const [x, k, w, h, f, z] of [[-26, 0, 17, 34, 1, 1], [16, 3, 11, 40, 1, 0], [88, 0, 13, 47, 1, 0], [104, 4, 18, 38, -1, 1], [128, 1, 22, 46, 1, 1], [79, 1, 23, 40, -1, 1], [4, 4, 18, 30, 1, 1]]) crag_(c, x, 64, w, h, SPIRES[k], z ? C : far, { flip: f, light: x < 59 ? 1 : -1, fine: !b.small }); if (!b.small) { const N = { deep: '#125a5c', lit: '#46ab8a', stem: '#143c48' }; pine_(c, 81.3, 24.6, 6.4, 1, N, { flip: 1 }); pine_(c, 1.8, 34.5, 6, 0, N, { flip: 1, light: 1 }); } });
    b.motes([[22, 12, 0.6], [36, 7, 0.5], [28, 24, 0.5]], '#fff0b0', t, live); row(b, 'im0', 49, 0.085, 7, ['#a4d6be', '#73b6a6', '#4a9a94'], breath(0)); row(b, 'im1', 53.5, 0.12, 8, ['#c8ebd3', '#7fc3b0', '#3b8c8c'], breath(1));
    ctx.save(); ctx.translate(51, 47.5 + up); ctx.rotate(-0.13); ctx.scale(0.94, 0.94); somebody(b, t).draw(ctx, b.small); ctx.restore(); row(b, 'im2', 60, 0.17, 12, ['#f4fdee', '#9fd9c3', '#338487'], breath(2));
  },
  yunhai(b, t, live) {
    // one mountain with an old pine on it, alone above the clouds, and the moon on them
    const { ctx } = b, breath = (k) => live * 0.5 * sin(t * 0.7 + k), C = { lit: '#a9baf4', dark: '#4a5cae', low: '#7d86d2', rim: '#f4f2ff' }, B = { lit: '#8b9ae0', dark: '#5564b4', low: '#7d86d2', rim: '#c4cef6' }, N = { deep: '#1d4668', lit: '#55a5a0', stem: '#262148' }; b.sky(); orb(b, 27, 15, 8, '#f2f4ff', '#cfdcff'); b.motes([[14, 30, 0.5], [42, 10, 0.45], [84, 12, 0.5]], '#e0e8ff', t, live);
    once(b, 'ridge', (c) => { range(c, [[-94, 34], [-70, 26], [-54, 36], [-20, 38], [-4, 31], [6, 34], [18, 22], [26, 29], [32, 27], [44, 40], [60, 38], [80, 31], [90, 22], [98, 29], [112, 25], [126, 37], [150, 24], [194, 36]], 58, { lit: '#7f8fdc', dark: '#5767b8', low: '#a29ce0', rim: '#b4bff6' }, { light: 27, seed: 5, wide: 0.24, haze: 0.42 }); });
    row(b, 'yh0', 47.5, 0.075, 31, ['#cbc4f2', '#9896da', '#6f72c6'], breath(0)); once(b, 'crag', (c) => { crag_(c, 54, 64, 14, 41, SPIRES[4], B, { fine: false }); crag_(c, 65, 64, 26, 57, CRAGS[0], C, { fine: !b.small }); if (!b.small) { pine_(c, 65, 7.6, 5.6, 1, N); pine_(c, 53, 23.6, 4.4, 0, N, { flip: -1 }); } crag_(c, 78, 64, 15, 29, CRAGS[2], C, { fine: false }); if (!b.small) pine_(c, 77.8, 35.4, 5, 4, N); });
    ctx.save(); ctx.translate(48.5, 34); ctx.rotate(live * 0.03 * sin(t * 0.9)); pine_(ctx, 0, 0, b.small ? 24 : 21, 3, N, { flip: -1, seed: 4 }); ctx.restore(); once(b, 'front', (c) => crag_(c, 51.5, 64, 17, 34, CRAGS[2], C, { fine: false })); row(b, 'yh1', 53, 0.12, 33, ['#ded8f8', '#9b98dc', '#6468be'], breath(1)); row(b, 'yh2', 60, 0.17, 35, ['#fbf8ff', '#b2abe8', '#6366bd'], breath(2));
  },
  zhulin(b, t, live) {
    // stems, near ones and far ones, a cool beam between them, and small lights that wander
    const { ctx } = b, sw = (k) => live * 0.9 * sin(t * 0.8 + k); b.sky(); b.air(66, 4, 40, 26, '#d0fff0', 0.75);
    once(b, 'grove', (c) => { for (const [seed, gap, W, col, leaves, a] of [[5, 5.4, 1.1, ['#4f9f88', '#6fbf9c', '#9fdcb4', '#c2edc8', ['#5aaa8c', '#8ccfa8']], 0.7, 0.75], [11, 9.6, 2.1, ['#1f7a64', '#3f9f7e', '#7fcf9d', '#a9e6b8', ['#2f8a6b', '#6fc696']], 0.9, 1]]) { const r = dice(seed); c.globalAlpha = a; for (let x = -88; x < 190; x += gap * r.in(0.6, 1.4)) cane(c, x, 82, W * r.in(0.75, 1.25), 92, { dark: col[0], mid: col[1], lit: col[2], ring: col[3], leaf: col[4] }, r, { bend: r.in(-2, 2), leaves: b.small ? 0 : leaves, from: 0.45, least: 2.6 }); } c.globalAlpha = 1; });
    ctx.save(); ctx.translate(50, 30); ctx.rotate(0.42); for (const [x, w, a] of [[-6, 11, 'b0'], [9, 5, '80']]) { const g = ctx.createLinearGradient(x - w, 0, x + w, 0); for (const [o, k] of [[0, '00'], [0.5, a], [1, '00']]) g.addColorStop(o, '#c8ffe6' + k); ctx.fillStyle = g; ctx.fillRect(x - w, -70, w * 2, 140); } ctx.restore(); b.air(40, 62, 60, 14, '#7fe8d0', 0.5);
    for (const [x, W, k, at] of [[21, 7.2, 3, [[1, 1], [2, -1]]], [55, 6, 4, [[1, 1], [2, 1]]], [83, 7, 5, [[1, -1], [2, 1]]], [-24, 7, 2, [[1, 1]]], [124, 7, 6, [[2, -1]]]]) { ctx.save(); ctx.transform(1, 0, -sw(k) / 80, 1, (sw(k) * 82) / 80, 0); cane(ctx, x, 82, W, 92, { dark: '#0a3a35', mid: '#1d6d58', lit: '#4fae86', ring: '#8fe0a8', leaf: ['#0f4a40', '#3a9a78'] }, dice(k), { bend: k % 2 ? 1.5 : -1.5, leaves: 0, at: b.small ? null : at }); ctx.restore(); }
    b.motes([[36, 45, 0.9], [44, 27, 0.7], [69, 50, 0.9], [66, 30, 0.6], [31, 56, 0.7]], '#ffe27a', t, live);
  },
  qianshi(b, t, live) {
    // a paper umbrella that somebody left behind with a lamp under it, and the rain
    const { ctx } = b;
    b.sky(); b.air(54, 42, 52, 38, '#ff9a5a', 0.55); b.air(56, 48, 26, 20, '#ffe0a0', 0.8);
    for (const [x, y, l] of [[18, 6, 11], [27, 27, 8], [36, 1, 9], [72, 0, 9], [82, 14, 12], [95, 32, 9], [7, 38, 9], [60, 4, 7], [78, 44, 8], [20, 44, 9]]) { const f = live ? (t * 24 + y * 7) % 78 - 12 : y, g = ctx.createLinearGradient(0, f, 0, f + l); g.addColorStop(0, '#b9c8ff00'); g.addColorStop(1, '#d6e0ff'); ctx.strokeStyle = g; ctx.globalAlpha = 0.8; ctx.lineWidth = b.small ? 1.4 : 0.9; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, f); ctx.lineTo(x, f + l); ctx.stroke(); } ctx.globalAlpha = 1;
    b.air(52, 60, 48, 6, '#ffb070', 0.75);
    [[30, 58, 58.4, '#ffd8a0', 0.9], [42, 78, 62, '#ff9a78', 0.6], [32, 52, 65.4, '#c78ae0', 0.5]].forEach(([x0, x1, y, c, o], i) => { const s = live * 1.6 * sin(t * 1.3 + i * 2); b.air((x0 + x1) / 2 + s, y, (x1 - x0) * 0.8, 0.8, c, o); });
    ctx.save(); ctx.translate(49, 34); ctx.rotate(-0.597); ctx.scale(0.94, 0.94); umbrella_(ctx, RED); ctx.restore();
  },
  zongmen(b, t, live) {
    // the hour when it is blue: a gate on its terrace with light in it, a stair up to it, halls on the mountain behind
    const { ctx } = b, on = 1 + live * 0.12 * sin(t * 0.6), B = 42, foot = b.whole ? 81 : 62; b.sky(); orb(b, 90, 12, 5, '#fff0cc', '#ffd9a0'); b.air(50, 34, 70, 20, '#ffb48a', 0.7 * on);
    once(b, 'sect', (c) => { range(c, [[-94, 30], [-60, 20], [-40, 30], [-22, 22], [-14, 24], [-4, 12], [2, 10], [7, -1], [12, 4], [18, 16], [30, 24], [50, 31], [70, 30], [82, 24], [92, 27], [112, 13], [140, 29], [194, 20]], 52, { lit: '#7472c6', dark: '#474798', low: '#bd86ac', rim: '#c4c8ff' }, { light: 90, seed: 4, wide: 0.24, haze: 0.55 }); if (!b.small) { for (const [x, y, w, f] of [[-1, 21, 7.5, 2], [10, 30.4, 10, 3], [-15, 32, 9, 1], [93, 31, 10, 2], [112, 27, 9, 1], [-34, 34, 10, 2]]) { terrace(c, x, y, w, 0.16); hall(c, x, y - 0.2, w, { ...CARD, floors: f }); } }
      range(c, [[-94, 36], [-60, 40], [-40, 39], [-20, 35], [-4, 38.6], [8, 37], [17, B + 0.4], [83, B + 0.4], [92, 35], [104, 38], [120, 33], [140, 39], [194, 34]], 84, { lit: '#5450a0', dark: '#38347c', low: '#573c7c', rim: '#a8b0f4' }, { light: 90, seed: 3, wide: 0.24, haze: 0.66 }); });
    b.air(50, 28, 22 * on, 24 * on, '#ffe9b0', 1); once(b, 'gate', (c) => { for (const f of [-1, 1]) { c.fillStyle = '#5d58a6'; c.fillRect(f < 0 ? 17 : 60, B, 23, 2.6); c.fillStyle = '#cbc9f6'; c.fillRect(f < 0 ? 16.6 : 59.8, B - 0.4, 23.6, 0.7); } c.save(); c.translate(50, B - 0.3); c.scale(0.98, 0.98); gate_(c); c.restore(); stair(c, 50, flight(foot, B, b.whole ? 15 : 13, 9), b.whole ? 13 : 9, 0.14); if (!b.small) for (const [x, y, z, k, f] of [[7, 52, 11, 1, 1], [93, 55, 14, 4, -1], [-14, 50, 11, 0, 1], [114, 50, 12, 5, -1]]) pine_(c, x, y, z, k, { deep: '#232a66', lit: '#6283c6', stem: '#1c1848' }, { flip: f, light: x < 90 ? 1 : -1, seed: k }); });
    b.motes([[18, 9, 0.5], [84, 4, 0.4]], '#dfe6ff', t, live); b.air(50, 42, 22, 8, '#ffe6a8', 0.5 * on);
  },
  dujie(b, t, live) {
    // a temple in a ravine, lamps up to it, and the clouds low over it
    const { ctx } = b, H = b.whole ? 79.3 : 62, s = b.whole ? 0.142 : 0.124, X = b.whole ? 48 : 49, at = ([x, y]) => [X + x * s, H - y * s], on = 1 + live * 0.1 * sin(t * 0.9), breath = (k) => live * 0.5 * sin(t * 0.7 + k), g = ctx.createLinearGradient(0, 0, 0, H); for (const [o, c] of [[0, '#4a3a8c'], [0.5, '#b08cc4'], [1, '#6a4a94']]) g.addColorStop(o, c); ctx.fillStyle = g; ctx.fillRect(-90, -10, 280, 110); b.air(50, H * 0.5, 30, 24, '#ffd9a0', 0.8 * on);
    once(b, 'ravine', (c) => ravine(c, at, s, 760)); b.air(at([18, 0])[0], at([0, 244])[1], 20, 7, '#ffdf9a', 0.4 * on); for (const [i, p] of WAY_UP.entries()) { const [x, y] = at([p[0] + (i < 5 ? (i % 2 ? 11 : -11) : i === 5 ? -8 : i === 6 ? 14 : 0), p[1] + 15]); b.air(x, y, 3.6, 3.6, '#ffd48a', 0.9 * (0.8 + 0.2 * live * sin(t * 1.4 - i))); ctx.fillStyle = '#fff3cf'; ctx.beginPath(); ctx.arc(x, y, 0.55, 0, TAU); ctx.fill(); }
    for (const [i, y, z, C] of [[0, b.whole ? 27 : 19.5, 0.1, ['#4b3f8c', '#2c2768', '#1a1744']], [1, b.whole ? 19 : 13, 0.12, ['#6a58ae', '#38307c', '#1a1744']], [2, b.whole ? 10 : 6, 0.15, ['#8a74c8', '#463a90', '#1a1744']]]) once(b, `lid${i}`, (c) => { c.save(); c.scale(1, -1); c.translate(-94, -y - 100 * z); clouds(c, { W: 290, H: 120, y: 100 * z, z, seed: 61 + i, light: C[0], body: C[1], deep: C[2], tall: 0.8 }); c.restore(); }, breath(i));
  },
  mijing(b, t, live) {
    // a round gate of cut stones on its steps, and the water before it: a mirror
    const { ctx } = b, W = (b.whole ? 79.3 : 60) * (1 - WATER), r = b.whole ? 18.6 : 13.6, y = W - 53 * (r / 124) - r * 1.235; b.sky();
    const above = (c) => {
      const z = r / 124; c.save(); c.translate(-90, 0); shore(c, 280, W, z); c.restore(); b.air(50, W - 4, 80, 9, '#ffc0d8', 0.6); b.air(50, y, 34, 30, '#ffd0e8', 0.4);
      cheek(c, 50, W, r, z, 1.235, 6, ['#4f9ca2', '#2c6d88', '#153a62']); c.save(); c.translate(50, y); c.save(); c.beginPath(); c.arc(0, 0, r * 1.03, 0, TAU); c.clip(); within(c, r * 1.03, 1); c.restore(); ring(c, r); c.restore(); gateFoot(c, 50, W, r, z);
    };
    once(b, 'moon gate', (c) => { c.save(); c.beginPath(); c.rect(-90, -10, 280, W + 10); c.clip(); above(c); c.restore(); c.save(); c.beginPath(); c.rect(-90, W, 280, 60); c.clip(); c.translate(0, 2 * W); c.scale(1, -1); b.sky(); above(c); c.restore(); }); // above, and the same in the water
    ctx.fillStyle = '#1c1c5870'; ctx.fillRect(-90, W, 280, 60); b.air(50, W, 60, 1.2, '#ffe0ec', 0.7);
    for (const [Y, x0, x1] of [[W + 4, 14, 34], [W + 8, 62, 88], [W + 13, 22, 44], [W + 19, 54, 80]]) { const s = live * 1.6 * sin(t * 0.8 + Y); b.air((x0 + x1) / 2 + s, Y, (x1 - x0) / 2, 0.5, '#ffd8ea', 0.8); } b.motes([[20, 12, 0.6], [27, 25, 0.5], [79, 16, 0.7], [73, 29, 0.5]], '#fff0c8', t, live);
  },
  dock(b, t, live) {
    // a heavy craft that has just left the wet ground of a port, from behind: its engines, and the city it flies to
    const { ctx: screen, small } = b, g = 1 + live * 0.05 * sin(t * 0.7), K = small ? 0.3 : 0.27, X = 50, up = live * 0.8 * sin(t * 0.6), Y = 31 + up, P = pose({ turn: 0.3, down: 0.1, roll: -0.05, gear: 0 }), at = (q) => { const [x, y] = P.spot(q); return [X + x * K, Y + y * K]; };
    once(b, 'dock', (ctx) => {
      const sky = ctx.createLinearGradient(0, 0, 0, 51); for (const [q, c] of [[0, '#0b1236'], [0.6, '#241f66'], [1, '#4a2a7c']]) sky.addColorStop(q, c); ctx.fillStyle = sky; ctx.fillRect(-90, -30, 280, 90); b.air(4, 42, 50, 24, '#ff4fa8', 0.42); b.air(96, 42, 52, 26, '#2fc4ec', 0.42);
      const P = plan(1000, 330, 330); ctx.save(); ctx.translate(-20, 46 - 330 * 0.14); ctx.scale(0.14, 0.14); paintBack(ctx, P, 1000, 330); paintCity(ctx, P.far); paintCity(ctx, P.near); ctx.restore();
      if (!small) { ctx.save(); ctx.translate(-22, 12); ctx.scale(0.5, 0.27); gantry(b, '#070b22'); ctx.restore(); }
      for (const [x, n, e, q] of small ? [[-20, 2, 0, 1], [10, 2, 0, 0], [40, 2, 0, 3], [70, 2, 0, 2]] : [[-24, 3, 0, 1], [-5, 2, 0, 0], [14, 2, 1, 4], [19, 3, 1, 2], [24.5, 2, 0, 3], [43.5, 1, 0, 0], [62.5, 2, 0, 1], [81.5, 3, 0, 4], [100.5, 2, 1, 3], [105.5, 2, 0, 2]]) for (let i = 0; i < n; i++) { const k = small ? 0.48 : 0.31; ctx.save(); ctx.translate(x, 51 - 14 * k * (i + 1)); ctx.scale(k, k); crate(b, PAINT[(q * 2 + i * 3 + ((i * q) & 1)) % 5], !!e); ctx.restore(); }
      const f = ctx.createLinearGradient(0, 51, 0, 80); f.addColorStop(0, '#161d4c'); f.addColorStop(1, '#050815'); ctx.fillStyle = f; ctx.fillRect(-90, 51, 280, 40); b.air(6, 57, 5, 11, '#ff5fb0', 0.55); b.air(96, 57, 5, 12, '#36c6ea', 0.55);
    });
    b.air(50, 60, 42, 6, '#6fd0ff', 0.55); screen.strokeStyle = '#a8e2ff'; for (const [r, a] of [[24, 0.5], [34, 0.24]]) { screen.globalAlpha = a; screen.lineWidth = 0.6; screen.beginPath(); screen.ellipse(50, 60, r * g, r * 0.17 * g, 0, 0, TAU); screen.stroke(); } screen.globalAlpha = 1;
    for (const q of [[-36, -14, 60], [36, -14, 60], [-44, -14, -30], [44, -14, -30]]) { const [x, y] = at(q); b.air(x, y + 5, 2.4, 9, '#7fd0ff', 0.8); }
    once(b, 'dock craft', (c) => { c.save(); c.translate(X, 31); c.scale(K, K); drawPose(c, P, steel([10, 13, 32], [112, 124, 172]), small ? [] : [['#ff62b0', -1], ['#4ad4f2', 1]], 0.95, 2.6); c.restore(); }, up);
    for (const e of P.engines) { const [x, y] = at(e), r = 17 * K; b.air(x, y, r * 2.7 * g, r * 2.7 * g, '#4fbcff', 0.95); screen.fillStyle = '#a8e2ff'; screen.beginPath(); screen.ellipse(x, y, r * P.behind * 0.86, r, 0, 0, TAU); screen.fill(); b.air(x, y, r, r, '#ffffff', 1); b.air(x, 61, 5, 9, '#5fc8ff', 0.6); }
    [[-134, 11, -66], [134, 11, -66]].forEach((q, i) => b.air(...at(q), 3.4, 3.4, i ? '#4aff90' : '#ff4a4a', 1)); b.air(...at([0, 49.2, 7.5]), 4.4, 1.5, '#9feaff', 0.95);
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
    // a small noodle shop that is still open, the flats over it, and the lamp of the street
    const { ctx, small } = b, K = small ? 0.36 : 0.3, foot = 55, X = 50 - 57 * K, g = 1 + live * 0.06 * sin(t * 0.8);
    once(b, 'walk', (c) => {
      const m = c.getTransform(), q = Math.hypot(m.a, m.b) * K, sheet = (w, h, draw) => { const e = Object.assign(document.createElement('canvas'), { width: Math.ceil(w * q), height: Math.ceil(h * q) }), d = e.getContext('2d'); d.scale(q, q); draw(d); return e; };
      c.fillStyle = '#0a1420'; c.fillRect(-90, -30, 280, 160); c.save(); c.translate(X, foot); c.scale(K, K);
      const row = [['store', false, -300], ['paper', false, -178], ['tools', false, -98 - 0], ['noodle', true, 0], ['door', true, 114], ['keys', false, 160], ['wash', false, 222], ['fruit', false, 300]]; row[2][2] = -88; row[1][2] = -168; row[0][2] = -290;
      for (const [face, from, bays] of [['rose', -290, [['bal', 1], ['pole', 0], ['win', 0]]], ['mint', 0, [['open', 0], ['stair', 1], ['win', 2], ['bal', 2]]], ['ochre', 300, [['pole', 1], ['win', 1]]]]) { const strip = sheet(STRIP[0], STRIP[1], (d) => paintFace(d, face)); let x = from; const lit = ['#e8a050', '#e0c080', '#9ac0d0', '#16222c', '#1a2630'];
        bays.forEach(([kind, v], i) => { const w = kind === 'stair' ? STAIR : from === 0 && i === 0 ? 114 : from === -290 ? 290 / 3 : BAY, r = w / (kind === 'stair' ? STAIR : BAY); for (let f = 0; f < 3; f++) { const y = -GROUND - f * STOREY; for (const [px, py, pw, ph] of PANES[kind][(v + f) % 4]) { c.fillStyle = kind === 'stair' ? '#6a5638' : lit[(i * 2 + f * 3 + (from ? 1 : 0)) % 5]; c.fillRect(x + px * r, y - py - ph, pw * r, ph); } const [u0, v0, u1, v1] = cellAt(kind, (v + f) % 4); c.drawImage(strip, u0 * strip.width, v0 * strip.height, (u1 - u0) * strip.width, (v1 - v0) * strip.height, x, y - STOREY, w + 0.5, STOREY + 0.5); } x += w; }); }
      const dusk = c.createLinearGradient(0, -GROUND - 190, 0, -GROUND); dusk.addColorStop(0, '#081226b0'); dusk.addColorStop(1, '#0c1a3458'); c.fillStyle = dusk; c.fillRect(-290, -GROUND - 190, 900, 190);
      for (const [id, on, x] of row) c.drawImage(sheet(SHOPS[id][0], GROUND, (d) => paintShop(d, id, on, 1, true)), x, -GROUND, SHOPS[id][0], GROUND); c.fillStyle = '#2c3238'; c.fillRect(-300, 0, 900, 15); c.fillStyle = '#46484a'; c.fillRect(-300, 15, 900, 2); c.fillStyle = '#0a1420'; c.fillRect(-300, 17, 900, 200);
      c.save(); c.translate(0, 19); c.scale(1, -0.5); c.globalAlpha = 0.3; for (const [id, on, x] of row) if (on) c.drawImage(sheet(SHOPS[id][0], GROUND, (d) => paintShop(d, id, on, 1, true)), x, -GROUND, SHOPS[id][0], GROUND); c.restore();
      for (const [id, x] of [['stools', 46], ['bike', -76], ['scooter', 226]]) { c.save(); c.translate(x, 11); THINGS[id][2](c); c.restore(); }
      for (const x of [-200, 0, 200]) { c.save(); c.translate(x, -184); paintCable(1 + x / 200)(c); c.restore(); } { c.save(); c.translate(117, -86); LAMP.draw(c); c.restore(); }
      c.restore();
    });
    const at = (x, y) => [X + x * K, foot - y * K]; b.air(...at(57, 40), 90 * K * g, 80 * K * g, '#ffb860', 0.42); b.air(...at(57, -22), 100 * K, 22 * K, '#ffc878', 0.6); b.air(...at(138, 52), 80 * K, 60 * K, '#ffd898', 0.34 * g); b.air(...at(138, 95), 20 * K, 13 * K, '#fff0c8', 0.8);
  },
  jianghu(b, t, live) {
    // somebody with a sword, from behind, high over a river, roofs and ranges
    const { ctx } = b, foot = 56.4; b.sky(); moon(b, 26, 11, 7.5, ['#fff4c8', '#ffd58a'], '#fff0c0');
    hills(b, [-30, 22, -12, 14, 0, 20, 12, 10, 24, 20, 34, 15, 46, 7, 60, 19, 72, 11, 86, 20, 100, 12, 118, 20, 130, 14], 34, '#8fc4b8', 0.9); hills(b, [-30, 26, -8, 20, 10, 27, 26, 21, 44, 27, 62, 22, 80, 28, 98, 20, 116, 27, 130, 22], 36, '#5fa49a', 0.9); b.air(50, 32, 90, 6, '#fff4dc', 0.9);
    b.silk((c) => c.rect(-60, 32, 220, 60), ['#e6ecc8', '#a4cc9c', '#5f9f84'], [0, 32, 0, 66], { gap: 60, rimmed: 0 });
    b.silk((c) => { c.moveTo(56, 34); c.bezierCurveTo(48, 36, 30, 37, 34, 41); c.bezierCurveTo(38, 45, 20, 47, 14, 53); c.bezierCurveTo(10, 58, 14, 66, 20, 82); c.lineTo(46, 82); c.bezierCurveTo(34, 66, 28, 58, 34, 52.4); c.bezierCurveTo(42, 46.6, 46, 45, 42, 41); c.bezierCurveTo(39, 37.6, 52, 36.4, 60, 34); c.closePath(); }, ['#f8ecc8', '#a4d6d0', '#5aa8ae'], [0, 34, 0, 64], { gap: 60, rim: '#f4f0cc', rimmed: 0.7, dx: 0.3, dy: 0.2 });
    if (!b.small) for (const [x, y, w] of [[8, 46, 9], [-10, 54, 13], [76, 44, 10], [98, 50, 13], [18, 40, 6]]) { ctx.fillStyle = '#efdfbe'; ctx.fillRect(x - w * 0.5, y - w * 0.18, w, w * 0.22); ctx.fillStyle = '#ffc870'; for (const q of [-0.28, 0, 0.28]) ctx.fillRect(x + q * w - w * 0.06, y - w * 0.15, w * 0.12, w * 0.14); b.silk((c) => { c.moveTo(x - w * 0.6, y - w * 0.16); c.lineTo(x - w * 0.44, y - w * 0.4); c.lineTo(x + w * 0.44, y - w * 0.4); c.lineTo(x + w * 0.6, y - w * 0.16); c.closePath(); }, ['#8fb0b0', '#5f848a'], [0, y - w * 0.4, 0, y - w * 0.16], { gap: 60, rim: '#d4e6e0', rimmed: 0.6, dx: 0, dy: 0.25 }); }
    b.silk((c) => { cut(c, [[20, 84], [30, foot + 2], [44, foot - 1], [62, foot - 0.4], [78, foot - 2], [96, foot - 6], [140, foot - 9]], 0.2, true); c.lineTo(140, 96); c.lineTo(16, 96); c.closePath(); }, ['#8fb89a', '#3f7f7c', '#1f5560'], [0, foot - 6, 0, foot + 18], { gap: 60, rim: '#ecf6cc', rimmed: 0.6, dx: 0.2, dy: 0.5 });
    const man = wanderer(b, t); b.air(63, foot, 11, 1.5, '#0f3038', 0.6); ctx.save(); ctx.translate(58, foot + 0.6); ctx.scale(0.5, 0.5); man.draw(ctx); ctx.restore();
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
  ctx.save(); try { // the next one drawn here finds nothing of this one: neither its lines' ends nor its turn
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.setTransform(s, 0, 0, s, W / 2 - 50 * s, whole ? 0 : H / 2 - 30 * s);
  ctx.globalAlpha = 1;
  const b = new Brush(ctx, look, h < 34); b.whole = whole; b.id = id;
  if (hasPicture(id)) PICTURES[id](b, t, live); else own(b, t, live, values);
  if (whole) { const c = look.sky.at(-1)[1], g = ctx.createLinearGradient(0, 54, 0, 80); for (const [o, a] of [[0, '00'], [0.35, 'a8'], [1, 'cc']]) g.addColorStop(o, c + a); ctx.fillStyle = g; ctx.fillRect(-90, 54, 280, 60); } // calm behind the name
  } finally { ctx.restore(); }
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

return { BOARD, SAYS, STEPS, gate, steel, heavy, heavyRim, crate, PAINT, gantry, PIECES, drawPiece, hasPicture, drawPicture, Pictures };
})();
