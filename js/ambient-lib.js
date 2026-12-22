// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Copied from the Ambient plugin by tools/vendor.mjs: do not edit here. Licence and notices: ../LICENSE, ../NOTICE

const AmbientLib = {};
// The engine that plays is left out: this page only reads and draws, so shownOf() and writeMd() don't work here.
AmbientLib.engine = {};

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

// ──────────── lib/theory.js ────────────
AmbientLib['theory'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Pitch classes and Rig's key names. (Chords and voicings: harmony.js.) Pure.

const mod12 = (n) => ((n % 12) + 12) % 12;
/** The names Rig's settings and panel use for a key. */
const PC_NAMES = Object.freeze(['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']);
const LETTER_PC = Object.freeze({ c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 });
const KEY_RE = /^\s*([A-Ga-g])\s*(#|♯|b|♭)?\s*(.*)$/u;

/** A key name as Rig writes it ('Eb', 'C#m', 'F# minor', 'G/B') → {tonic, mode}, or null. */
function parseKey(text) {
  if (typeof text !== 'string' || !text || text.length > 64) return null;
  const m = KEY_RE.exec(text.split('/')[0]);
  if (!m) return null;
  let pc = LETTER_PC[m[1].toLowerCase()];
  if (m[2] === '#' || m[2] === '♯') pc += 1;
  if (m[2] === 'b' || m[2] === '♭') pc -= 1;
  const rest = m[3].trim();
  const minor = /^(m(?!aj)|min|-)/i.test(rest) && !rest.startsWith('M');
  return { tonic: mod12(pc), mode: minor ? 'minor' : 'major' };
}

const sameKey = (a, b) => !!a && !!b && a.tonic === b.tonic && a.mode === b.mode;

return { mod12, PC_NAMES, parseKey, sameKey };
})();

// ──────────── lib/tables.js ────────────
AmbientLib['tables'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Every musical table in one place: chord colours, the loop's places, pivots, voicing weights and limits,
// motif moves and lengths. Data only: change the music here. (Mood styles: moods.js.)

/**
 * The version of the tables a codon points into (COLOUR_TONES, STYLES, MOVES, FIRST, LENGTHS, STARTS, ANSWERS).
 * FROZEN: every organism carries the version it was made with, so a kept one always sounds the same. To change one of
 * these tables, keep this version's copy, add the new one under the next number and let decode() choose by
 * organism.tables. A test holds this version's fingerprint. (Costs, form and motif shapes may be tuned freely.)
 */
const TABLES = 1;

/** Semitones over the root. Every one of these is diatonic on the degrees that may use it (COLOURS below). */
const COLOUR_TONES = Object.freeze({
  maj: [0, 4, 7], min: [0, 3, 7], sus2: [0, 2, 7], sus4: [0, 5, 7], add9: [0, 4, 7, 2], maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10], maj9: [0, 4, 7, 11, 2], m9: [0, 3, 7, 10, 2], 69: [0, 4, 7, 9, 2], '7sus4': [0, 5, 7, 10], '9sus4': [0, 5, 7, 10, 2],
  // Lofi only (GENOME.md, exceptions by style): dominants with their tritone, 13 without its 5th
  7: [0, 4, 7, 10], 9: [0, 4, 7, 10, 2], 13: [0, 4, 10, 2, 9], m11: [0, 3, 7, 10, 2, 5], m6: [0, 3, 7, 9],
  // Ethereal, Veil and Alley only: the raised 11th without its 5th, chords with no 3rd at all
  lyd: [0, 4, 11, 2, 6], 5: [0, 7], 62: [0, 2, 7, 9], 57: [0, 7, 2, 10],
});
const COLOUR_NAME = { maj: '', min: 'm', sus2: 'sus2', sus4: 'sus4', add9: 'add9', maj7: 'maj7', m7: 'm7', maj9: 'maj9',
  m9: 'm9', 69: '6/9', '7sus4': '7sus4', 7: '7', 9: '9', 13: '13', '9sus4': '9sus4', m11: 'm11', m6: 'm6', lyd: 'maj9#11', 5: '5', 62: '6/9 sus', 57: '7sus2' };

// Eight colours per degree: a codon's low half picks one; repeats are weights (THEORY.md COLOUR, rules 4 and 5).
const COL = {
  I: ['add9', 'maj7', 'sus2', 'maj9', '69', 'maj', 'add9', 'sus4'],
  II: ['m7', 'm9', 'sus2', 'm7', 'min', 'sus4', 'm9', 'm7'],
  III: ['m7', '7sus4', 'min', 'm7', 'sus4', '7sus4', 'm7', 'm7'],     // no 9 on iii: it isn't in key
  IV: ['add9', 'maj7', 'sus2', 'maj9', '69', 'maj', 'add9', 'sus2'],  // no sus4 on IV: a tritone
  V: ['sus4', '7sus4', '9sus4', '7sus4', '9sus4', 'sus4', '7sus4', 'sus4'], // V is always suspended
  i: ['m7', 'm9', 'sus2', 'm7', 'min', 'sus4', 'm9', 'm9'],
  v: ['m7', '7sus4', 'min', 'm7', 'sus4', '7sus4', '7sus4', 'sus4'],
  VI: ['add9', 'maj7', 'sus2', 'maj9', '69', 'maj', 'add9', 'maj7'],
  VII: ['sus2', 'add9', 'maj', 'sus4', '69', 'add9', '9sus4', 'sus4'], // no 7th on VII in minor: a tritone
};
const SONG_COLOURS = Object.freeze({
  major: { 0: COL.I, 1: COL.II, 2: COL.III, 3: COL.IV, 4: COL.V, 5: COL.II },
  minor: { 0: COL.i, 2: COL.I, 3: COL.II, 4: COL.v, 5: COL.VI, 6: COL.VII },
});

// Garden: hardly a third anywhere (inference: open fifths and seconds, as in Japanese environmental music).
const OPEN = {
  tonic: ['sus2', 'add9', 'sus2', 'sus4', 'sus2', '69', 'sus2', 'sus4'], four: ['sus2', 'sus2', 'add9', '69', 'sus2', 'sus2', '69', 'sus2'],
  minor: ['sus4', '7sus4', 'sus2', '7sus4', 'm7', 'sus2', '7sus4', 'sus4'], third: ['7sus4', 'sus4', '7sus4', 'm7', '7sus4', 'sus4', '7sus4', 'sus4'],
};
const OPEN_COLOURS = Object.freeze({
  major: { 0: OPEN.tonic, 1: OPEN.minor, 2: OPEN.third, 3: OPEN.four, 4: COL.V, 5: OPEN.minor },
  minor: { 0: OPEN.minor, 2: OPEN.tonic, 3: OPEN.minor, 4: OPEN.third, 5: OPEN.four, 6: ['sus2', 'sus4', 'sus2', 'add9', 'sus2', 'sus4', 'sus2', '69'] },
});
// Lofi: 7ths, 9ths and 13ths everywhere (inference: ordinary jazz practice for these degrees).
const JAZZ = {
  I: ['maj9', 'maj7', '69', 'maj9', 'maj7', '69', 'add9', 'maj9'], ii: ['m9', 'm7', 'm11', 'm9', 'm7', 'm9', 'm11', 'm9'],
  iii: ['m7', '7', 'm7', '7sus4', 'm7', 'm7', '7', 'm7'], IV: ['maj9', 'maj7', '69', 'm6', 'maj9', 'maj7', 'maj9', '69'],
  V: ['13', '9', '9sus4', '7', '13', '9', '7sus4', '13'], vi: ['m9', 'm7', '9', 'm7', 'm9', 'm11', '7', 'm9'],
  i: ['m9', 'm7', 'm11', 'm9', 'm7', 'm9', 'm11', 'm9'], v: ['7', 'm7', '7sus4', '7', '7sus4', 'm7', '7', '7'],
};
const JAZZ_COLOURS = Object.freeze({
  major: { 0: JAZZ.I, 1: JAZZ.ii, 2: JAZZ.iii, 3: JAZZ.IV, 4: JAZZ.V, 5: JAZZ.vi },
  minor: { 0: JAZZ.i, 2: JAZZ.I, 3: JAZZ.i, 4: JAZZ.v, 5: ['maj9', 'maj7', '69', 'maj9', 'maj7', '69', 'maj9', 'maj7'], 6: JAZZ.V },
});

// The loop is eight chords; each place has eight choices (a codon's high half). THEORY.md PLACES: fitted so that chords
// follow each other about as often as they do in worship and ambient songs. Degree 0–6; true = over its third.
const c = (deg, over3 = false) => ({ deg, over3 });
const SONG_PLACES = {
  major: [
    [c(0), c(0), c(0), c(0), c(0), c(0), c(3), c(5)],
    [c(3), c(3), c(4), c(4), c(0, true), c(1), c(2), c(5)],
    [c(0), c(0), c(3), c(3), c(0, true), c(4), c(1), c(5)],
    [c(4), c(4), c(4), c(0), c(0), c(3), c(3), c(1)],
    [c(4), c(4), c(4), c(0), c(0), c(3), c(3), c(5)],
    [c(0, true), c(0, true), c(5), c(5), c(3), c(4), c(1), c(2)],
    [c(0, true), c(0, true), c(3), c(3), c(5), c(5), c(0), c(1)],
    [c(3), c(3), c(3), c(3), c(4), c(4), c(4), c(1)],
  ],
  minor: [
    [c(0), c(0), c(0), c(0), c(5), c(5), c(5), c(2)],
    [c(6), c(6), c(6), c(2), c(5), c(0, true), c(3), c(4)],
    [c(2), c(2), c(5), c(5), c(0, true), c(0, true), c(3), c(4)],
    [c(6), c(6), c(6), c(6), c(5), c(0), c(3), c(4)],
    [c(0), c(0), c(0), c(0), c(0), c(5), c(5), c(2)],
    [c(2), c(2), c(6), c(6), c(5), c(0, true), c(3), c(4)],
    [c(2), c(2), c(0, true), c(0, true), c(5), c(6), c(0), c(3)],
    [c(6), c(6), c(6), c(5), c(5), c(2), c(3), c(4)],
  ],
};
const SONG_NEXT = {
  major: { 0: { 3: 39, 4: 29, 5: 15, 1: 11, 2: 7 }, 1: { 0: 32, 4: 28, 3: 23, 5: 10, 2: 6 }, 2: { 3: 35, 0: 22, 5: 22, 1: 14, 4: 7 }, 3: { 0: 56, 4: 24, 5: 9, 1: 7, 2: 3 }, 4: { 0: 38, 3: 30, 5: 18, 1: 10, 2: 3 }, 5: { 3: 42, 4: 23, 0: 18, 1: 10, 2: 7 } },
  minor: { 0: { 5: 33, 6: 31, 2: 18, 3: 10, 4: 8 }, 2: { 6: 40, 0: 23, 5: 21, 3: 10, 4: 5 }, 3: { 0: 39, 5: 19, 6: 18, 4: 12, 2: 12 }, 4: { 0: 45, 5: 30, 3: 12, 6: 8, 2: 5 }, 5: { 0: 30, 6: 28, 2: 28, 3: 8, 4: 6 }, 6: { 0: 35, 5: 33, 2: 16, 3: 12, 4: 5 } },
};

/**
 * Harmony by style. places: the loop (above); next: how often one degree follows another, what random() and mutate()
 * weigh their picks by; colours: per degree. chromatic: colours that leave the key on purpose, and the degrees they
 * must lead to; anywhere else decodeLoop puts a plain colour of the degree instead, and never more than two a loop.
 *   song     THEORY.md: fitted to about 24,000 chord charts, most of them worship songs (NOTICE)
 *   ambient  fitted to 358 major and 120 minor ambient charts (genre-counts.json: the minor side is thin evidence);
 *            fewer Vs and more ii and iii than counted, as in `song` (inference)
 *   open     the ambient motions with open colours (Garden)
 *   jazz     half counted (lofi beats and neo-soul charts), half inference: more ii-V-I, I-vi-ii-V and minor kin than
 *            simplified charts show (Lofi); dominant 7, 9 and 13 allowed, rootless over a bass
 */
const AMBIENT_PLACES = {
    major: [
      [c(0), c(0), c(0), c(0), c(0), c(0), c(3), c(5)],
      [c(4), c(4), c(4), c(0, true), c(3), c(1), c(2), c(5)],
      [c(3), c(3), c(3), c(0, true), c(0, true), c(4), c(1), c(5)],
      [c(4), c(4), c(4), c(4), c(3), c(3), c(0), c(1)],
      [c(0), c(0), c(0), c(0), c(0), c(3), c(3), c(5)],
      [c(0, true), c(0, true), c(4), c(4), c(3), c(1), c(2), c(5)],
      [c(3), c(3), c(4), c(4), c(0), c(0, true), c(1), c(5)],
      [c(3), c(3), c(3), c(4), c(4), c(4), c(1), c(2)],
    ],
    minor: [
      [c(0), c(0), c(0), c(0), c(0), c(5), c(5), c(2)],
      [c(2), c(2), c(0, true), c(0, true), c(5), c(6), c(3), c(4)],
      [c(2), c(2), c(5), c(5), c(3), c(3), c(0), c(0, true)],
      [c(6), c(6), c(6), c(2), c(5), c(0), c(3), c(4)],
      [c(6), c(6), c(6), c(0), c(0), c(0), c(2), c(5)],
      [c(6), c(6), c(6), c(2), c(5), c(0, true), c(3), c(4)],
      [c(0, true), c(0, true), c(0, true), c(5), c(5), c(2), c(6), c(3)],
      [c(6), c(6), c(6), c(5), c(5), c(4), c(4), c(3)],
    ],
  };
const AMBIENT_NEXT = {
    major: { 0: { 4: 29, 3: 36, 5: 12, 1: 11, 2: 11 }, 1: { 4: 32, 0: 29, 3: 18, 5: 7, 2: 8 }, 2: { 0: 36, 3: 31, 5: 18, 1: 11, 4: 5 }, 3: { 0: 55, 4: 25, 5: 6, 1: 7, 2: 4 }, 4: { 0: 38, 3: 26, 5: 14, 1: 11, 2: 4 }, 5: { 3: 34, 4: 20, 0: 20, 1: 19, 2: 11 } },
    minor: { 0: { 5: 32, 6: 22, 2: 20, 3: 17, 4: 10 }, 2: { 6: 49, 0: 17, 5: 15, 3: 14, 4: 6 }, 3: { 0: 37, 6: 22, 5: 15, 2: 13, 4: 13 }, 4: { 0: 64, 5: 16, 3: 12, 6: 6, 2: 2 }, 5: { 0: 30, 6: 29, 2: 22, 3: 9, 4: 9 }, 6: { 0: 34, 5: 26, 3: 12, 2: 11, 4: 6 } },
  };
const same8 = (degs) => Array.from({ length: 8 }, () => degs.map((d) => c(d)));
const STYLES = Object.freeze({
  song: { places: SONG_PLACES, next: SONG_NEXT, colours: SONG_COLOURS },
  ambient: { places: AMBIENT_PLACES, next: AMBIENT_NEXT, colours: SONG_COLOURS },
  open: { places: AMBIENT_PLACES, next: AMBIENT_NEXT, colours: OPEN_COLOURS },
  jazz: { places: {
    major: [
      [c(0), c(0), c(0), c(0), c(0), c(1), c(3), c(5)],
      [c(2), c(3), c(3), c(3), c(4), c(4), c(4), c(5)],
      [c(0), c(0), c(0), c(0, true), c(1), c(2), c(2), c(3)],
      [c(1), c(1), c(3), c(3), c(3), c(4), c(5), c(5)],
      [c(0), c(0), c(1), c(2), c(3), c(4), c(4), c(4)],
      [c(0), c(2), c(3), c(4), c(5), c(5), c(5), c(5)],
      [c(1), c(1), c(1), c(1), c(2), c(3), c(3), c(5)],
      [c(0), c(0), c(3), c(4), c(4), c(4), c(4), c(5)],
    ],
    minor: [
      [c(0), c(0), c(0), c(0), c(0), c(5), c(5), c(5)],
      [c(2), c(3), c(4), c(5), c(6), c(6), c(6), c(6)],
      [c(0), c(0), c(0, true), c(2), c(2), c(2), c(2), c(5)],
      [c(0), c(3), c(3), c(5), c(5), c(5), c(5), c(6)],
      [c(0), c(0), c(2), c(3), c(3), c(4), c(4), c(4)],
      [c(0), c(0), c(0), c(0, true), c(4), c(5), c(6), c(6)],
      [c(2), c(2), c(3), c(3), c(3), c(3), c(5), c(5)],
      [c(3), c(4), c(4), c(4), c(6), c(6), c(6), c(6)],
    ],
  },
  next: {
    major: { 0: { 1: 18, 2: 12, 3: 29, 4: 18, 5: 24 }, 1: { 0: 20, 2: 11, 3: 13, 4: 48, 5: 8 }, 2: { 0: 14, 1: 22, 3: 24, 5: 38, 4: 3 }, 3: { 0: 36, 1: 10, 2: 18, 4: 28, 5: 8 }, 4: { 0: 49, 2: 11, 3: 19, 5: 15, 1: 6 }, 5: { 0: 12, 1: 36, 2: 5, 3: 29, 4: 18 } },
    minor: { 0: { 2: 13, 3: 25, 4: 12, 5: 26, 6: 24 }, 2: { 0: 23, 3: 17, 5: 35, 6: 22, 4: 5 }, 3: { 0: 30, 2: 6, 4: 24, 5: 9, 6: 32 }, 4: { 0: 62, 3: 10, 5: 23, 2: 3, 6: 3 }, 5: { 0: 19, 2: 16, 3: 20, 4: 22, 6: 24 }, 6: { 0: 32, 2: 32, 5: 26, 3: 6, 4: 4 } },
  },
  colours: JAZZ_COLOURS,
  // V of vi, V of ii, the minor fourth: each has one or two notes from outside, and resolves by step
  chromatic: { major: { '2:7': [5], '5:7': [1], '5:9': [1], '3:m6': [0, 2] }, minor: { '4:7': [0, 5] } } },
  // Ethereal: the fourth degree is home, so its raised 11th is in the key
  glow: { places: { major: same8([3, 3, 3, 0, 0, 5, 1, 3]), minor: AMBIENT_PLACES.minor }, next: AMBIENT_NEXT, colours: {
    major: { ...SONG_COLOURS.major, 0: ['add9', 'maj9', 'sus2', 'add9', '69', 'maj9', 'sus2', 'add9'], 3: ['lyd', 'lyd', 'maj9', 'lyd', 'lyd', 'add9', 'lyd', 'maj9'], 5: ['m9', 'm9', 'm7', 'sus2', 'm9', 'm7', 'm9', 'sus2'] }, minor: SONG_COLOURS.minor } },
  // Veil: nothing has a 3rd
  clear: { places: { major: same8([0, 0, 0, 3, 3, 1, 4, 5]), minor: same8([0, 0, 0, 5, 5, 3, 6, 2]) }, next: AMBIENT_NEXT, colours: {
    major: { ...SONG_COLOURS.major, 0: ['62', 'sus2', '62', '62', '5', '62', 'sus2', '62'], 1: ['62', 'sus2', '5', '7sus4', '62', 'sus2', '5', 'sus4'], 3: ['62', 'sus2', '62', '5', '62', 'sus2', '62', '5'], 4: ['62', 'sus2', '9sus4', 'sus4', '62', '7sus4', '5', '9sus4'], 5: ['sus2', '5', '7sus4', 'sus4', 'sus2', '5', 'sus4', 'sus2'] },
    minor: { ...SONG_COLOURS.minor, 0: ['sus2', '5', 'sus2', '7sus4', 'sus4', 'sus2', '5', 'sus2'], 2: ['62', 'sus2', '62', '5', '62', 'sus2', '5', '62'], 3: ['62', 'sus2', '5', 'sus4', '62', 'sus2', '5', '7sus4'], 5: ['62', 'sus2', '62', '5', '62', 'sus2', '62', '5'], 6: ['62', 'sus2', '9sus4', 'sus4', '62', '5', '7sus4', 'sus2'] } } },
  // Cavern: a bare fifth and the overtones over it
  deep: { places: { major: AMBIENT_PLACES.major, minor: same8([0, 0, 0, 0, 0, 3, 0, 6]) }, next: AMBIENT_NEXT, colours: { major: SONG_COLOURS.major,
    minor: { ...SONG_COLOURS.minor, 0: ['57', '5', '57', 'sus2', '57', '7sus4', '5', '57'], 3: ['62', '57', '5', 'sus2', '57', '62', '5', 'sus2'], 6: ['62', 'sus2', '5', 'sus4', '62', '5', 'sus2', '62'] } } },
  // Alley: it hardly leaves the first degree
  shadow: { places: { major: AMBIENT_PLACES.major, minor: same8([0, 0, 0, 0, 5, 3, 0, 6]) }, next: AMBIENT_NEXT, colours: { major: SONG_COLOURS.major,
    minor: { ...SONG_COLOURS.minor, 0: ['m9', 'm11', 'm9', 'm7', '5', 'm9', 'm11', 'm9'], 3: ['m9', 'm7', 'm9', 'sus2', 'm7', 'm9', '5', 'm9'], 5: ['maj7', 'maj9', 'sus2', 'maj7', 'add9', 'maj9', 'maj7', 'sus2'] } } },
});


/**
 * Key changes, by semitones up from the old tonic to the new (THEORY.md §5). via: chords both keys have, [degree of the
 * NEW key, colour], best first; hop: no chord in common, so one chord of that key (semitones from the old tonic) first.
 */
const PIVOTS = Object.freeze({
  'maj>maj': { 1: { hop: [8, 'major'] }, 2: { via: [[3, 'maj'], [1, 'm7'], [0, 'sus2']] }, 3: { via: [[1, 'sus2'], [5, 'sus2'], [2, '7sus4']] }, 4: { via: [[3, 'sus2'], [0, 'sus4']] }, 5: { via: [[5, 'm7'], [0, 'add9'], [2, 'm7']] }, 6: { hop: [3, 'major'] }, 7: { via: [[3, 'add9'], [1, 'm7'], [5, 'm7']] }, 8: { via: [[5, 'sus2'], [2, 'sus4']] }, 9: { via: [[3, 'sus2'], [0, 'sus2'], [4, 'sus4']] }, 10: { via: [[2, 'm7'], [1, 'sus4']] }, 11: { hop: [7, 'major'] } },
  'maj>min': { 0: { via: [[3, 'sus2'], [0, 'sus2'], [4, '7sus4']] }, 1: { via: [[5, 'sus2'], [2, 'sus4']] }, 2: { via: [[2, 'add9'], [6, 'add9'], [0, 'm7']] }, 3: { hop: [8, 'major'] }, 4: { via: [[3, 'm7'], [5, 'add9'], [2, 'maj']] }, 5: { via: [[0, 'sus2'], [4, 'sus4']] }, 6: { via: [[5, 'sus2'], [2, 'sus2'], [6, 'sus4']] }, 7: { via: [[6, 'add9'], [4, 'm7'], [3, 'sus4']] }, 8: { hop: [4, 'major'] }, 9: { via: [[3, 'm7'], [5, 'add9'], [2, 'add9']] }, 10: { hop: [8, 'major'] }, 11: { via: [[3, 'm7'], [5, 'maj'], [2, 'sus2']] } },
  'min>maj': { 0: { via: [[3, 'sus2'], [0, 'sus2'], [4, 'sus4']] }, 1: { via: [[2, 'm7'], [1, 'sus4']] }, 2: { hop: [7, 'major'] }, 3: { via: [[3, 'add9'], [1, 'm7'], [5, 'm7']] }, 4: { hop: [8, 'major'] }, 5: { via: [[3, 'add9'], [1, 'm7'], [0, 'sus2']] }, 6: { via: [[1, 'sus2'], [5, 'sus2'], [2, '7sus4']] }, 7: { via: [[3, 'sus2'], [0, 'sus4']] }, 8: { via: [[5, 'm7'], [0, 'add9'], [2, 'm7']] }, 9: { hop: [7, 'major'] }, 10: { via: [[3, 'add9'], [1, 'm7'], [5, 'm7']] }, 11: { via: [[5, 'sus2'], [2, 'sus4']] } },
  'min>min': { 1: { hop: [8, 'major'] }, 2: { via: [[3, 'm7'], [5, 'add9'], [2, 'sus2']] }, 3: { via: [[3, 'sus2'], [0, 'sus2'], [4, '7sus4']] }, 4: { via: [[5, 'sus2'], [2, 'sus4']] }, 5: { via: [[2, 'add9'], [6, 'add9'], [0, 'm7']] }, 6: { hop: [3, 'minor'] }, 7: { via: [[3, 'm7'], [5, 'add9'], [2, 'add9']] }, 8: { via: [[0, 'sus2'], [4, 'sus4']] }, 9: { via: [[5, 'sus2'], [2, 'sus2'], [6, 'sus4']] }, 10: { via: [[6, 'add9'], [4, 'm7'], [3, 'sus4']] }, 11: { hop: [7, 'minor'] } },
});
/** The colour of the new key's fifth degree, which leads home. */
const ARRIVE = '7sus4';

// ── voicing ──

/** From tonal (MIT): the lowest root under each interval that still sounds clear. */
const LOW_INTERVAL_LIMITS = Object.freeze({ 1: 52, 2: 51, 3: 48, 4: 46, 5: 46, 6: 46, 7: 34, 8: 43, 9: 41, 10: 41,
  11: 41, 13: 40, 14: 39, 15: 36, 16: 34 });

/** What a pad voicing pays for, beside the semitones its voices move (THEORY.md rules 9, 10, 14, 15). */
const VOICING = Object.freeze({
  register: 0.35, spacing: 0.45, wide: 8, second: 1.5,          // off centre; off the wanted gap; a gap over an octave; a 2nd
  leap4: 4, leap7: 8, together: 6, parallel: 6, common: -8,      // a voice over 4 / 7; all one way; 5ths or 8ves with the bass; a tone kept
  top: 1.5, topStuck: 5, topMax: 3,                              // the top voice past a tone; the same top note more than 3 times
  bassGap: [7, 14], bassGapCost: 0.8, spanMax: 17, spanCost: 1,  // over the bass; the upper voices' width
});
/** The smallest gap over a lower note: [below this note, semitones]. One 2nd is allowed from SECOND_FROM up. */
const MIN_GAP = Object.freeze([[48, 7], [55, 5], [73, 3], [128, 2]]);
const SECOND_FROM = 60;
/** Semitones over the root → how well a phrase ends there: root and 5th best, then the 3rd, then 9th and 6th. */
const STABILITY = Object.freeze({ 0: 2, 7: 2, 3: 1.5, 4: 1.5, 2: 1, 9: 1 });

// ── motifs ──

/** A motif codon: the high half moves in chord tones from the note before, the low half is a length in pulses. */
const MOVES = Object.freeze([1, -1, 2, 0, -2, 3, null, -1]);         // null = a rest
const LENGTHS = Object.freeze([1, 2, 1, 0.5, 1.5, 3, 2, 1]);
/** Where a line starts: the chord member nearest its register (semitones over the root; the nearest one is taken). */
const STARTS = Object.freeze([7, 0, 2, 4, 7, 4, 2, 7]);

/** The first note's high half: chord tones above or below the start tone. */
const FIRST = Object.freeze([0, 1, 0, -1, 2, 0, -2, 0]);

/**
 * Lofi: how the chord is played over its eight beats: [beat, loudness]. Each hit rings until the next one and the last
 * over into the next chord, so that there is never a hole before a change. The swing is in the engine.
 */
const COMPS = Object.freeze([
  [[0, 1], [4.5, 0.7]], [[0, 1], [2.5, 0.76]], [[0, 1], [5.5, 0.6]], [[0, 1], [3.5, 0.6], [4.5, 0.8]],
  [[0, 1], [6.5, 0.6]], [[0, 1], [1.5, 0.8], [5, 0.6]], [[0, 1], [4, 0.72]], [[0, 1], [4.5, 0.66], [7.5, 0.5]],
]);

/** How the second phrase answers the first (phrases.js `varied`). */
const ANSWERS = Object.freeze(['echo', 'fall', 'vary', 'turn', 'echo', 'rise', 'vary', 'fall']);

/**
 * Motif shapes (THEORY.md §6, our own): `start` in semitones over the root, notes as [move in chord tones, pulses],
 * null = a rest. random() and mutate() spell them as codons.
 */
const MOTIFS = Object.freeze({
  "fall and wait": { for: 'bells', start: 7, notes: [[0, 1], [-1, 1], [-1, 3], [null, 2]] },
  "neighbour and back": { for: 'bells', start: 2, notes: [[0, 1], [-1, 1], [1, 3], [null, 2]] },
  "open call": { for: 'bells', start: 0, notes: [[0, 1], [2, 3], [null, 2], [null, 1]] },
  "two-note answer": { for: 'bells', start: 7, notes: [[0, 2], [-2, 3], [null, 2], [null, 1]] },
  "arch": { for: 'bells', start: 0, notes: [[0, 1], [1, 1], [1, 1.5], [-1, 3]] },
  "leap and settle": { for: 'bells', start: 7, notes: [[0, 0.5], [3, 1.5], [-1, 1], [-1, 3]] },
  "say it twice": { for: 'bells', start: 4, notes: [[0, 1], [0, 1], [-1, 3], [null, 2]] },
  "opened chord": { for: 'bells', start: 0, notes: [[0, 0.5], [1, 0.5], [1, 0.5], [1, 3]] },
  "sigh": { for: 'bells', start: 2, notes: [[1, 1.5], [-1, 2], [null, 1], [-1, 3]] },
  "late echo": { for: 'bells', start: 7, notes: [[0, 1], [null, 3], [0, 2], [null, 2]] },
  "pendulum": { for: 'bells', start: 0, notes: [[0, 1.5], [2, 1.5], [-2, 1.5], [2, 3]] },
  "long first": { for: 'bells', start: 4, notes: [[0, 3], [-1, 1], [1, 1], [-2, 3]] },
  "drops": { for: 'bells', start: 7, notes: [[0, 0.5], [-1, 1], [2, 0.5], [-2, 2]] },
  "third below": { for: 'keys', start: 4, notes: [[0, 2], [-1, 3], [null, 3]] },
  "one tone held, one moves": { for: 'keys', start: 7, notes: [[0, 3], [1, 3], [null, 3]] },
  "rocking three": { for: 'keys', start: 0, notes: [[0, 1.5], [2, 1.5], [-1, 3]] },
});
/**
 * What the bells do on each chord of the loop (THEORY.md §6, "developing one motif over a loop"): the motif, again on
 * the new chord, a rest, with its last note changed, again, an answer, its first two notes, then slow to the end.
 */
const FORM = Object.freeze(['same', 'same', 'rest', 'vary', 'same', 'answer', 'two', 'slow']);
/**
 * The home chord when it is the only one ("One chord"): a colour that stays interesting for an hour. Plain and leading
 * colours give way to a rich, calm one of the same kind.
 */
const HOME_COLOUR = Object.freeze({ maj: 'add9', maj7: 'maj9', sus4: 'sus2', min: 'm9', m7: 'm9' });
/** What the lines may use over it besides its own tones: the 2nd, 6th and, where there is no major 3rd, the 4th. */
const SAFE_COLOURS = Object.freeze({ major: [2, 9], minor: [5, 10], open: [2, 5, 9] });
/** How loud each chord of the loop is: two waves, so that the pad rises and falls as a phrase does. */
const SWELL = Object.freeze([0.96, 1, 1.05, 1, 0.97, 1.02, 1.06, 0.98]);
/** Seconds before a chord change in which a line only plays tones the next chord has too (its echo rings over it). */
const TAIL = 2.6;
const FORMS = Object.freeze({
  // Lofi's chords are short: the line sings for two chords, rests for one, and leaves the turnaround alone
  lofi: Object.freeze(['same', 'rest', 'same', 'vary', 'same', 'rest', 'answer', 'rest']),
});

// ── melody lines (lib/melody.js) ──

/** Lengths in beats, the last note long: four to nine notes, short ones in pairs or as an upbeat to a long one. */
const LINE_RHYTHMS = Object.freeze([
  [1.5, 0.5, 2, 3], [1, 1, 2, 3], [0.5, 0.5, 2, 3],
  [1.5, 0.5, 1, 1, 3], [1, 0.5, 0.5, 2, 3], [2, 0.5, 0.5, 1, 3], [0.5, 0.5, 1.5, 0.5, 3],
  [1.5, 0.5, 1, 0.5, 0.5, 3], [0.5, 0.5, 1, 1, 1, 4], [1, 0.5, 0.5, 1.5, 0.5, 4], [2, 1, 0.5, 0.5, 2, 3],
  [0.5, 0.5, 1.5, 0.5, 1, 1, 4], [1.5, 0.5, 1, 0.5, 0.5, 1, 3], [1, 1, 0.5, 0.5, 1.5, 0.5, 4],
  [1, 0.5, 0.5, 1, 1, 1.5, 0.5, 4], [1.5, 0.5, 0.5, 0.5, 1, 1, 2, 3], [0.5, 0.5, 1, 1, 0.5, 0.5, 2, 4],
  [0.5, 0.5, 1.5, 0.5, 1, 1, 1.5, 0.5, 4], [1.5, 0.5, 1, 1, 0.5, 0.5, 1, 1, 4],
]);
/** How good a tone over the chord's root is as the end: a question stays open, an answer comes home. */
const LINE_ENDS = Object.freeze({
  question: Object.freeze({ 7: 3, 2: 2.5, 4: 1, 3: 1 }), answer: Object.freeze({ 0: 3, 4: 2.5, 3: 2.5, 7: 0.5 }), any: Object.freeze({ 7: 2, 2: 1.5, 4: 2, 3: 2, 0: 2 }),
});

/**
 * Lofi has sections in place of the tide: four chords (eight bars) each. level: how full; hits: how many stabs of a comp are
 * played (0 = the first alone, softly); talk: what is said on each of the four chords, as in lib/melody.js TALK, or null.
 */
const SECTIONS = Object.freeze({
  open: Object.freeze({ level: 0.3, hits: 1, talk: [null, null, null, null] }),
  verse: Object.freeze({ level: 0.55, hits: 9, talk: [['question', 'plain', 'line', 0], null, ['answer', 'plain', 'line', 0], null] }),
  talk: Object.freeze({ level: 0.72, hits: 9, talk: [['question', 'plain', 'line', 0], ['answer', 'plain', 'partner', 0], ['question', 'climb', 'line', 0], ['answer', 'ending', 'partner', 0]] }),
  full: Object.freeze({ level: 0.9, hits: 9, talk: [['other', 'plain', 'line', 1], ['answer', 'passing', 'partner', 0], ['other', 'climb', 'line', 0], ['question', 'turn', 'partner', 0]] }),
  down: Object.freeze({ level: 0.22, hits: 0, talk: [['other', 'plain', 'line', 0], null, null, null] }),
});
/** Orders of sections: one after the other, a new one drawn each time. */
const SONG_FORMS = Object.freeze([
  ['verse', 'talk', 'verse', 'full', 'down'], ['verse', 'verse', 'talk', 'full', 'talk', 'open'], ['talk', 'verse', 'down', 'talk', 'full', 'open'], ['verse', 'talk', 'down', 'full'],
]);

/** Scales a mood's lines may use in place of the key's own (semitones over the key note), in the mood's own mode. */
const LINE_SCALES = Object.freeze({ hirajoshi: [0, 2, 3, 7, 8], insen: [0, 1, 5, 7, 10], iwato: [0, 1, 5, 6, 10], open: [0, 2, 5, 7, 9] });

return { TABLES, COLOUR_TONES, COLOUR_NAME, STYLES, PIVOTS, ARRIVE, LOW_INTERVAL_LIMITS, VOICING, MIN_GAP, SECOND_FROM, STABILITY, MOVES, LENGTHS, STARTS, FIRST, COMPS, ANSWERS, MOTIFS, FORM, HOME_COLOUR, SAFE_COLOURS, SWELL, TAIL, FORMS, LINE_RHYTHMS, LINE_ENDS, SECTIONS, SONG_FORMS, LINE_SCALES };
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
const STRIKE = Object.freeze({ line: 0.07, dark: 0.12, bells: 0.07, keys: 0.05, low: 0.03, steel: 0.04, double: 0.5 });
const STEADY = 0.025;
/**
 * Touch: Rig's sampler plays a sound with velocity layers over only 10 dB from the softest to the loudest stroke (one layer:
 * 24 dB). On the mood songs, whose sounds are known, the strokes are spread so that a phrase is heard as it is shaped and
 * an echo is really softer. [how far, round which velocity]
 */
const TOUCH = Object.freeze({ layered: Object.freeze([3.2, 66]), single: Object.freeze([1.8, 58]) });
const TOUCHED = Object.freeze(['line', 'bells', 'keys', 'dark', 'low', 'steel']);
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

// ──────────── lib/own.js ────────────
AmbientLib['own'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// What the free sounds ask of the moods: how long they take to arrive (seconds, measured), which have velocity layers.
const at = (lead, more = {}) => Object.freeze({ lead, layered: [], ...more });
const OWN = Object.freeze({
  rain: at({ pad: 1.4, air: 1.25, drone: 1.2 }),
  morning: at({ pad: 1.4, air: 1.25, drone: 1.2 }, { hands: 'piano' }),
  night: at({ pad: 1.8, air: 1.25, drone: 1.2 }, { layered: ['line', 'bells'], sets: [{ id: 'vibes', label: 'Soft vibes' }, { id: 'bells', label: 'Hand chimes', places: { line: 'lineAlt', bells: 'bellsAlt' } }] }),
  focus: at({ pad: 1.5, air: 1.25, drone: 1.2 }, { layered: ['bells'] }),
  still: at({ pad: 1.8, air: 1.3, drone: 1.2 }),
  lofi: at({ pad: 0.05, air: 0.7, drone: 0.1 }, { layered: ['line', 'bells'] }),
  garden: at({ pad: 0.9, air: 1.3, drone: 1.2 }),
  horizon: at({ pad: 1.6, air: 1.3, drone: 0.4, shade: 0.7 }),
  'first-light': at({ pad: 1.9, air: 1.3, drone: 0.4 }),
  ethereal: at({ pad: 1.4, air: 1.5, drone: 1.2 }),
  veil: at({ pad: 0.9, air: 1.3, drone: 1.2 }),
  alley: at({ pad: 1.1, air: 1.3, drone: 1.2 }, { layered: ['keys', 'low', 'steel'] }),
  cavern: at({ pad: 2.3, air: 1.3, drone: 0.6 }),
});
const LEFT_OUT = Object.freeze([]);

return { OWN, LEFT_OUT };
})();

// ──────────── lib/moods.js ────────────
AmbientLib['moods'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The moods, as data: where each layer lives, how fast things move, how soft they are, and the style its
// organisms are born with (chord loops and the codons it likes). Registers are MIDI notes (60 = middle C), times are
// seconds, velocities are before the panel's amounts. The sound itself is the mood's song (songs/).
//
// every: how often something happens over the pad in the calm moods, in seconds from one small figure to the next, with Busy in
// the middle: scaled by the genes, by who is on stage and by Busy (`(0.75 / busy) ^ 1.6`). weather: the bed it brings.
// motifs: shapes of tables.js. loops (four chords, said twice with changes; style `song`: THEORY.md's most used): eight chords, "degree[b for over the third]:colour", in home.mode; they must be spellable from tables.js's
// tables (a test checks). layered: which of the mood song's sounds have several velocity layers (feel.js TOUCH). alleles: for each codon of each gene, the values random() and mutate() choose from.

const { withBed } = AmbientLib['feel'];
const { LEFT_OUT, OWN } = AmbientLib['own'];

// a motif codon from a move (chord tones up or down, or rest) and a length in pulses: genome.js MOVES and LENGTHS
const MOVE = { 1: 0, '-1': 1, 2: 2, 0: 3, '-2': 4, 3: 5, rest: 6 };
const LEN = { 1: 0, 2: 1, 0.5: 3, 1.5: 4, 3: 5 };
const n = (move, beats) => MOVE[move] * 8 + LEN[beats];
const FIRST_NOTE = (beats) => LEN[beats]; // the first note: on the start tone
const range8 = (from, count) => Array.from({ length: count }, (_, i) => from + i); // every value of a codon's low half
const near = (...c) => c.flatMap((v) => [v - 3, v, v + 3]).map((v) => Math.min(63, Math.max(0, v)));
const pads = { // register, voices and width, hand-over, top voice and swell
  low: [near(8, 16), [9, 10, 17, 18], [40, 42, 47, 56], [9, 10, 17, 33]],
  mid: [near(24, 34), [18, 20, 26, 34], [32, 40, 42, 47], [11, 12, 15, 35]],
  high: [near(36, 46), [20, 26, 28, 36], [24, 32, 40, 46], [12, 15, 36, 39]],
};

/**
 * Horizon's arc (arc.js): from a bed alone to a wide major chord, held back by its dominant, and down again; about five minutes.
 * The theme rises by a fourth, a sixth, a sixth and a fifth, always the same, first alone in the middle, then an octave higher in octaves.
 */
const HORIZON = Object.freeze({
  lines: {
    // so do mi | so re | mi do ti | la: do la | so re | mi
    theme: [[0, 0, 0, 2.5], [0, 2.5, 2, 1.5], [1, 0, 4, 3], [1, 3, 1, 1], [2, 0, 2, 1.5], [2, 1.5, 7, 2.5], [3, 0, 7, 1.5], [3, 1.5, 6, 0.5], [3, 2, 5, 2], [4, 0, 0, 1], [4, 1, 5, 3], [5, 0, 4, 1], [5, 1, 8, 3], [6, 0, 9, 3.6]],
    // the same, and at its end the dominant holds the last step back
    'theme held back': [[0, 0, 0, 2.5], [0, 2.5, 2, 1.5], [1, 0, 4, 3], [1, 3, 1, 1], [2, 0, 2, 1.5], [2, 1.5, 7, 2.5], [3, 0, 7, 1.5], [3, 1.5, 6, 0.5], [3, 2, 5, 2], [4, 0, 0, 1], [4, 1, 5, 3], [5, 0, 4, 1.2], [5, 1.2, 7, 2.8], [6, 0, 8, 4.1], [7, 0, 8, 4.1], [8, 0, 8, 4]],
    arrival: [[0, 0, 9, 2.6], [0, 2.6, 8, 0.4], [0, 3, 7, 1], [1, 0, 10, 2], [1, 2, 12, 2], [2, 0, 11, 2.6], [2, 2.6, 9, 1.4], [3, 0, 10, 2], [3, 2, 7, 2], [4, 0, 9, 1.4], [4, 1.4, 8, 0.6], [4, 2, 7, 2]],
    after: [[1, 1, 0, 1.6], [1, 2.6, 2, 1.4], [2, 0, 5, 3], [3, 0, 4, 2], [3, 2, 2, 2]],
    'first answer': [[2, 1.5, 4, 1], [2, 2.5, 7, 1.5]], 'low answer': [[1, 1.8, 6, 1], [3, 2.8, 10, 0.5], [3, 3.3, 7, 0.7], [6, 1.8, 7, 1], [6, 2.8, 5, 1.2]], 'high answer': [[1, 1.8, 8, 1], [3, 2.8, 12, 0.5], [3, 3.3, 10, 0.7]],
    toll: [[0, 0.06, 0, 3], [2, 0.06, 0, 3], [4, 0.06, 0, 3]], 'last answer': [[0, 1, 10, 1], [0, 2, 12, 1.6], [2, 2, 10, 1], [3, 2.6, 7, 1.4]],
  },
  base: 12, // the theme's first step lies an octave over the floor's
  stages: [
    { name: 'alone', chords: '1:add9 4:maj@0', secs: [14, 12], full: [0, 0.1], ground: 'none', pad: [4, 58, 75], soft: 0.94 },
    { name: 'the floor', chords: '1:maj 5b:maj 6:m7 4:add9', secs: [11, 10.5, 10.5, 10], full: [0.1, 0.28], ground: 'root', pad: [4, 55, 74], soft: 0.92, answer: 'first answer' },
    { name: 'the theme', chords: '1:maj 5b:maj 6:min 4:add9 4:maj 5:maj 6:min', secs: [9.4, 9.2, 9, 8.8, 8.8, 8.6, 9], full: [0.28, 0.55], ground: 'root', pad: [4, 55, 76], strings: [2, 62, 76], soft: 0.94, line: 'theme', answer: 'low answer' },
    { name: 'in octaves', chords: '1:maj 5b:maj 6:min 4:maj 2:m7@-6 5:sus4 5:maj 5:maj@-2 5b:maj', secs: [8, 7.8, 7.6, 7.4, 7, 11, 3, 1.7, 2.3], full: [0.55, 0.86], ground: 'octaves', pad: [3, 55, 74], strings: [3, 66, 86], line: 'theme held back', octaves: true, double: true, answer: 'high answer' },
    { name: 'the arrival', chords: '1:maj 4:maj@0 1:maj 4:maj 1:add9', secs: [15, 8.5, 7.5, 7.5, 9.5], full: [1, 0.9], ground: 'octaves', pad: [3, 55, 72], strings: [3, 67, 92], line: 'arrival', octaves: true, double: true, answer: 'toll', arrival: true },
    { name: 'it opens', chords: '4:add9 6:m7 4:maj9 1:add9', secs: [12, 12, 12, 17], full: [0.72, 0.06], ground: 'root', pad: [4, 55, 75], strings: [2, 64, 79], line: 'after', answer: 'last answer', soft: 0.88 },
  ],
});

const MOODS = {
  rain: {
    id: 'rain', label: 'Rain', seed: 16, home: { tonic: 11, mode: 'minor' },
    every: 9, weather: withBed('rain-leaves'),
    chords: 'one', high: true, style: 'ambient',
    loops: [
      '1:m9 6:maj7 3:add9 7:sus2 1:m7 6:add9 3:maj7 7:sus4',
      '1:m9 6:maj7 4:m9 7:add9 1:m7 6:maj9 4:m7 5:7sus4',
      '6:maj9 1b:m9 3:add9 7:sus2 6:add9 1b:m7 3:maj7 7:sus4',
      '1:m9 3:maj7 6:maj9 5:7sus4 1:m7 3:add9 6:add9 7:sus4',
    ],
    motifs: { bells: ['drops', 'fall and wait', 'arch', 'opened chord'], keys: ['third below', 'one tone held, one moves'] },
    beat: [0.62, 0.86], chordSec: [15, 21], fadeIn: 8,
    bass: [41, 52], pad: [56, 74], air: [73, 86], bells: [79, 96], keys: [53, 70], drone: [36, 47],
    lead: { pad: 0.5, air: 1.2, drone: 0.4 }, // seconds these sounds take to arrive (measured)
    line: [60, 79], hands: 'piano', partner: 'bells',
    layered: ['keys', 'line'],
    vel: { pad: 54, air: 40, bells: 44, keys: 36, drone: 52, line: 54 },
    texture: 'drops', humanMs: 18,
    alleles: {
      time: [near(20, 34), near(20, 40), [26, 34, 43]], pad: pads.mid,
      bells: [[FIRST_NOTE(1), 16 + 3], [n(-1, 1), n(1, 0.5), n(-1, 0.5), n(2, 1)], [n(-1, 1), n(1, 1.5), n(-2, 1), n(2, 0.5)],
        [n(-1, 2), n(1, 1), n('rest', 1)], [24, 25, 28, 35, 36], [36, 42, 44, 50, 52]],
      keys: [[6, 20, 24, 28], [FIRST_NOTE(2), FIRST_NOTE(1.5)], [n(-1, 2), n(1, 1.5), n(2, 2)], [n(-1, 3), n('rest', 1)], [17, 25, 26]],
      drone: [[14, 22, 28, 40], [26, 28, 33]], space: [near(4, 12), [27, 43, 57, 59], [26, 35, 44], near(30, 44)],
    },
  },
  morning: {
    id: 'morning', label: 'Morning', seed: 6, home: { tonic: 2, mode: 'major' },
    every: 14,
    chords: 'one', high: true, style: 'song',
    loops: [
      '1:add9 5:sus4 6:m7 4:maj9 1:maj7 5:9sus4 6:m9 4:add9',
      '1:add9 4:add9 1b:add9 5:sus4 1:maj7 4:maj9 1b:add9 5:7sus4',
      '1:add9 4:maj7 6:m7 5:sus4 1:maj9 4:add9 6:m9 5:7sus4',
      '1:add9 5:sus4 2:m9 4:add9 1:maj7 5:7sus4 2:m7 4:69',
      '1:add9 2:m7 6:m9 4:maj7 1:maj9 2:m9 4:add9 5:7sus4',
    ],
    motifs: { bells: ['arch', 'opened chord', 'leap and settle', 'open call', 'sigh'], keys: ['rocking three', 'third below'] },
    beat: [0.8, 1.1], chordSec: [15, 20], fadeIn: 8,
    bass: [41, 52], pad: [57, 76], air: [74, 87], bells: [77, 95], keys: [55, 72], drone: [36, 47],
    lead: { pad: 0.7, air: 0.6, drone: 0.4 }, // seconds these sounds take to arrive (measured)
    line: [67, 86], hands: 'mallet', partner: 'keys',
    layered: ['keys'],
    vel: { pad: 54, air: 42, bells: 48, keys: 40, drone: 52, line: 54 },
    texture: 'motif', humanMs: 16,
    alleles: {
      time: [near(20, 36), near(24, 40), [18, 27, 35]], pad: pads.high,
      bells: [[FIRST_NOTE(1), FIRST_NOTE(1.5), FIRST_NOTE(2)], [n(1, 1), n(2, 1), n(1, 1.5), n(-1, 1)], [n(1, 1), n(1, 2), n(-1, 1), n(2, 2)],
        [n(-1, 3), n(1, 3), n(-2, 3), n('rest', 2)], [25, 26, 32, 33, 34], [28, 34, 37, 42, 44]],
      keys: [[8, 22, 30, 36], [FIRST_NOTE(1.5), FIRST_NOTE(2)], [n(1, 1.5), n(2, 2), n(-1, 2)], [n(1, 3), n(-1, 3), n('rest', 2)], [25, 26, 33]],
      drone: [[14, 22, 52], [26, 33, 34]], space: [near(16, 26), near(34, 50), [27, 36, 43], near(26, 40)],
    },
  },
  night: {
    id: 'night', label: 'Night', seed: 6, home: { tonic: 0, mode: 'minor' },
    every: 22,
    chords: 'one', high: true, shade: true,
    sets: [{ id: 'vibes', label: 'Soft vibes' }, { id: 'bells', label: 'Deep bells', places: { line: 'lineAlt', bells: 'bellsAlt' } }], // the same music on other sounds
    style: 'ambient',
    loops: [
      '1:m9 6:maj7 4:m9 7:add9 1:m7 6:maj9 4:m7 5:7sus4',
      '1:sus2 4:m9 6:maj7 4:m7 1:m9 4:m7 6:maj9 7:sus2',
      '1:m9 4:m9 1b:m7 4:m7 1:m7 4:m9 1b:m9 6:maj7',
      '1:m9 3:maj7 6:maj9 5:7sus4 1:m7 3:add9 6:add9 7:sus4',
    ],
    motifs: { bells: ['fall and wait', 'neighbour and back', 'sigh', 'long first', 'two-note answer'], keys: ['third below', 'one tone held, one moves'] },
    beat: [1.15, 1.6], chordSec: [17, 25], fadeIn: 10,
    bass: [41, 52], pad: [55, 72], air: [70, 83], bells: [72, 90], keys: [50, 66], drone: [36, 47],
    lead: { pad: 0.5, air: 0.8, drone: 0.4 }, // seconds these sounds take to arrive (measured)
    line: [62, 81], hands: 'mallet', partner: 'keys',
    layered: ['bells', 'keys', 'line'],
    vel: { pad: 54, air: 38, bells: 40, keys: 36, drone: 52, line: 54 },
    texture: 'motif', humanMs: 24, soft: 0.08,
    alleles: {
      time: [near(28, 42), near(24, 44), [34, 43, 51]], pad: pads.low,
      bells: [[FIRST_NOTE(2), FIRST_NOTE(1.5)], [n(-1, 2), n(1, 2), n(2, 2), n(-1, 1.5)], [n(-1, 3), n(-1, 2), n('rest', 1), n(1, 2)],
        [n('rest', 2), n('rest', 3), n(-1, 3)], [24, 25, 28, 33], [16, 18, 21, 26]],
      keys: [[18, 24, 30, 34], [FIRST_NOTE(2), FIRST_NOTE(3)], [n(1, 2), n(2, 3), n(-1, 3)], [n('rest', 2), n(1, 3)], [17, 25, 28]],
      drone: [[22, 28, 38, 42], [27, 34, 35]], space: [near(34, 46), near(18, 34), [27, 36, 45], near(24, 38)],
    },
  },
  focus: {
    id: 'focus', label: 'Focus', seed: 17, home: { tonic: 7, mode: 'major' },
    every: 16,
    chords: 'one', high: true, style: 'song',
    loops: [
      '1:maj9 6:m7 5:sus4 4:add9 1:add9 6:m9 2:m7 5:7sus4',
      '1:add9 4:maj7 6:m7 5:sus4 1:maj9 4:add9 6:m9 5:7sus4',
      '1:add9 6:m9 4:maj7 5:sus4 1:69 6:m7 4:add9 5:7sus4',
      '6:m9 4:add9 1:add9 5:sus4 6:m7 4:maj9 1b:add9 5:7sus4',
    ],
    motifs: { bells: ['pendulum', 'arch', 'neighbour and back', 'say it twice'], keys: ['one tone held, one moves', 'rocking three'] },
    beat: [0.66, 0.84], chordSec: [16, 22], fadeIn: 8,
    bass: [41, 52], pad: [56, 74], air: [72, 85], bells: [74, 91], keys: [52, 69], drone: [36, 47],
    lead: { pad: 0.5, air: 0.8, drone: 0.4 }, // seconds these sounds take to arrive (measured)
    line: [60, 79], hands: 'piano', partner: 'bells',
    layered: ['bells', 'keys', 'line'],
    vel: { pad: 54, air: 38, bells: 42, keys: 38, drone: 52, line: 54 },
    texture: 'pulse', humanMs: 9,
    alleles: {
      time: [near(28, 40), near(24, 38), [2, 3, 10]], pad: pads.mid,
      bells: [[FIRST_NOTE(1), FIRST_NOTE(1.5)], [n(1, 1), n(2, 1), n(-1, 1.5)], [n(1, 1), n(-1, 1), n('rest', 1), n(-2, 1.5)],
        [n(-1, 2), n(1, 2), n(0, 2)], [24, 25, 32, 33], [48, 52, 56, 60]],
      keys: [[4, 8, 18, 22], [FIRST_NOTE(2)], [n(1, 2), n(-1, 2)], [n('rest', 2), n(1, 3)], [25, 26]],
      drone: [[14, 22, 50], [26, 33]], space: [near(8, 14), near(54, 60), [8, 17, 25], near(10, 20)],
    },
  },
  still: {
    id: 'still', label: 'Still', seed: 8, home: { tonic: 3, mode: 'major' },
    every: 30,
    chords: 'one', high: true, style: 'ambient',
    loops: [
      '1:add9 4:add9 1b:add9 4:maj7 1:maj9 4:69 1b:maj7 4:add9',
      '1:add9 3:m7 6:m9 4:add9 1:maj7 3:7sus4 6:m7 4:maj9',
      '1:sus2 6:m7 4:add9 1:add9 1:maj9 6:m9 4:69 5:sus4',
      '1:add9 4:maj7 6:m7 4:add9 1:maj7 4:add9 6:m9 4:69',
    ],
    motifs: { bells: ['two-note answer', 'open call', 'late echo', 'neighbour and back'], keys: ['third below'] },
    beat: [1.4, 1.9], chordSec: [19, 25], fadeIn: 12,
    bass: [41, 52], pad: [55, 73], air: [72, 84], bells: [76, 93], keys: [50, 67], drone: [36, 47],
    lead: { pad: 1.7, air: 0.6, drone: 0.4 }, // seconds these sounds take to arrive (measured)
    line: [58, 77], hands: 'piano', lineRare: 1.7, partner: 'bells',
    layered: ['keys', 'line'],
    vel: { pad: 54, air: 38, bells: 38, keys: 34, drone: 52, line: 54 },
    texture: 'motif', humanMs: 28,
    alleles: {
      time: [near(30, 46), near(30, 44), [34, 42, 51]], pad: pads.low,
      bells: [[FIRST_NOTE(3), FIRST_NOTE(2)], [n(1, 3), n(-1, 3), n(2, 3)], [n('rest', 2), n('rest', 3), n(-1, 3)], [n('rest', 2), n('rest', 3)],
        [24, 25, 26, 33], [4, 8, 10, 12]],
      keys: [[2, 6, 10, 18], [FIRST_NOTE(3)], [n(1, 3), n(-1, 3)], [n('rest', 3)], [17, 25]],
      drone: [[40, 50, 54, 58], [34, 35, 43]], space: [near(40, 54), near(18, 34), [27, 36, 45], near(14, 26)],
    },
  },
  lofi: {
    id: 'lofi', label: 'Lofi', seed: 6, home: { tonic: 5, mode: 'major' },
    chords: 'moving', style: 'jazz',
    loops: [
      '1:maj9 6:m9 2:m9 5:13 1:69 6:9 2:m11 5:9',
      '2:m9 5:13 3:m7 6:m9 2:m11 5:9 3:7 6:m9',
      '4:maj9 3:m7 2:m9 5:13 4:maj7 3:7 6:m9 1:maj9',
      '1:maj9 4:maj9 3:m7 6:m9 1:maj7 4:m6 3:m7 6:m7',
      '1:maj9 3:m7 4:maj9 5:9sus4 1:69 3:7 6:m9 5:13',
    ],
    motifs: { bells: ['fall and wait', 'arch', 'leap and settle', 'neighbour and back', 'say it twice'], keys: ['third below'] },
    beat: [0.78, 0.92], chordSec: [6.5, 7.2], bar: 8, swing: 0.11, fadeIn: 5,
    bass: [34, 46], pad: [53, 70], air: [65, 77], bells: [74, 91], keys: [55, 72], drone: [34, 46],
    lead: { pad: 0.1, air: 0.7, drone: 0.1 }, // seconds these sounds take to arrive (measured)
    line: [62, 81], hands: 'mallet', partner: 'keys',
    layered: ['pad', 'bells', 'line'],
    vel: { pad: 50, air: 36, bells: 44, keys: 36, drone: 54, line: 54 },
    texture: 'lofi', humanMs: 14,
    alleles: {
      time: [near(20, 40), near(14, 44), [2, 10, 18]], pad: [near(28, 36), [17, 18, 22, 26], range8(0, 8), [2, 3, 5, 7]],
      bells: [[FIRST_NOTE(1), FIRST_NOTE(0.5)], [n(-1, 1), n(1, 0.5), n(2, 1)], [n(-1, 1.5), n(1, 1), n(-1, 0.5)], [n(-1, 2), n('rest', 1)],
        [24, 25, 28, 35], [30, 36, 42, 45]],
      keys: [[2, 6, 10, 18], [FIRST_NOTE(2)], [n(-1, 2)], [n('rest', 2)], [25, 26]],
      drone: [[14, 18, 22, 28], [26, 33, 34]], space: [near(12, 24), [27, 43, 59], [26, 35], near(24, 36)],
    },
  },
  garden: {
    id: 'garden', label: 'Garden', seed: 1, home: { tonic: 4, mode: 'major' },
    every: 15,
    chords: 'one', high: true, style: 'open',
    loops: [
      '1:sus2 4:sus2 1b:add9 4:add9 1:sus2 4:sus2 2:7sus4 4:sus2',
      '1:sus2 6:7sus4 4:sus2 1:sus4 1:sus2 6:sus2 4:add9 5:sus4',
      '1:sus2 2:7sus4 4:sus2 1:sus2 1:69 2:sus4 4:sus2 5:7sus4',
    ],
    motifs: { bells: ['open call', 'pendulum', 'two-note answer', 'late echo'], keys: ['one tone held, one moves', 'rocking three'] },
    beat: [0.95, 1.3], chordSec: [18, 25], fadeIn: 10,
    bass: [41, 52], pad: [59, 76], air: [74, 87], bells: [70, 90], keys: [52, 68], drone: [36, 47],
    lead: { pad: 0.6, air: 0.8, drone: 0.4 }, // seconds these sounds take to arrive (measured)
    line: [67, 86], hands: 'mallet', partner: 'keys',
    layered: [],
    vel: { pad: 46, air: 34, bells: 46, keys: 40, drone: 46, line: 54 },
    texture: 'motif', humanMs: 22,
    alleles: {
      time: [near(28, 44), near(24, 40), [35, 43, 51]], pad: [near(24, 34), [32, 35, 39, 43], [40, 42, 47, 56], [0, 1, 9, 48]],
      bells: [[FIRST_NOTE(2), FIRST_NOTE(1)], [n(2, 3), n(-2, 2), n(1, 2)], [n('rest', 2), n(-2, 1.5)], [n('rest', 2), n(2, 3)], [24, 25, 33, 41], [18, 26, 29, 34]],
      keys: [[26, 34, 42, 50], [FIRST_NOTE(3), FIRST_NOTE(1.5)], [n(1, 3), n(2, 1.5)], [n('rest', 3), n(-1, 3)], [17, 24, 25]],
      drone: [[2, 14, 50, 56], [26, 34]], space: [near(26, 38), near(18, 34), [27, 36], near(18, 30)],
    },
  },
  horizon: {
    id: 'horizon', label: 'Horizon', seed: 1, home: { tonic: 8, mode: 'major' },
    chords: 'moving', high: false, style: 'song', arc: HORIZON, toneFade: 1.5, opens: [900, 9000], swell: [0.8, 1.26],
    loops: [
      '4:maj9 1b:add9 6:m7 5:sus4 4:add9 1b:maj9 6:m9 5:7sus4',
      '1:add9 5:sus4 6:m7 4:maj9 1:maj7 5:9sus4 6:m9 4:add9',
      '6:m9 4:add9 1:add9 5:sus4 6:m7 4:maj9 1b:add9 5:7sus4',
      '1:add9 4:add9 1b:add9 5:sus4 1:maj7 4:maj9 1b:add9 5:7sus4',
    ],
    motifs: { bells: ['open call', 'long first', 'two-note answer', 'arch'], keys: ['rocking three', 'one tone held, one moves'] },
    beat: [0.9, 1.2], chordSec: [15, 20], fadeIn: 8,
    bass: [41, 52], pad: [57, 76], air: [74, 87], bells: [74, 91], keys: [55, 72], drone: [38, 49],
    lead: { pad: 0.7, air: 0.6, drone: 0.4, shade: 0.4 }, // seconds these sounds take to arrive (measured)
    line: [60, 80], hands: 'piano', partner: 'bells',
    layered: ['keys', 'line'],
    vel: { pad: 54, air: 42, bells: 50, keys: 40, drone: 56, line: 60, shade: 56, double: 54 },
    texture: 'motif', humanMs: 16,
    alleles: {
      time: [near(20, 36), near(24, 40), [18, 27, 35]], pad: pads.high,
      bells: [[FIRST_NOTE(1), FIRST_NOTE(1.5), FIRST_NOTE(2)], [n(1, 1), n(2, 1), n(1, 1.5), n(-1, 1)], [n(1, 1), n(1, 2), n(-1, 1), n(2, 2)],
        [n(-1, 3), n(1, 3), n(-2, 3), n('rest', 2)], [25, 26, 32, 33, 34], [28, 34, 37, 42, 44]],
      keys: [[30, 38, 46, 54], [FIRST_NOTE(1.5), FIRST_NOTE(2)], [n(1, 1.5), n(2, 2), n(-1, 2)], [n(1, 3), n(-1, 3), n('rest', 2)], [25, 26, 33]],
      drone: [[14, 22, 52], [26, 33, 34]], space: [near(16, 26), near(34, 50), [27, 36, 43], near(26, 40)],
    },
  },
  'first-light': {
    id: 'first-light', label: 'First light', seed: 1, home: { tonic: 8, mode: 'major' },
    chords: 'moving', high: false, style: 'song',
    loops: [
      '4:maj9 1b:add9 6:m7 5:sus4 4:add9 1b:maj9 6:m9 5:7sus4',
      '1:add9 5:sus4 6:m7 4:maj9 1:maj7 5:9sus4 6:m9 4:add9',
      '6:m9 4:add9 1:add9 5:sus4 6:m7 4:maj9 1b:add9 5:7sus4',
      '1:add9 4:add9 1b:add9 5:sus4 1:maj7 4:maj9 1b:add9 5:7sus4',
    ],
    motifs: { bells: ['open call', 'long first', 'two-note answer', 'arch'], keys: ['rocking three', 'one tone held, one moves'] },
    beat: [0.9, 1.2], chordSec: [15, 20], fadeIn: 8,
    bass: [41, 52], pad: [57, 76], air: [74, 87], bells: [74, 91], keys: [55, 72], drone: [36, 47],
    lead: { pad: 0.7, air: 0.6, drone: 0.4 }, // seconds these sounds take to arrive (measured)
    line: [60, 80], hands: 'piano', partner: 'bells',
    layered: ['keys', 'line'],
    vel: { pad: 54, air: 42, bells: 48, keys: 40, drone: 52, line: 54 },
    texture: 'motif', humanMs: 16,
    alleles: {
      time: [near(20, 36), near(24, 40), [18, 27, 35]], pad: pads.high,
      bells: [[FIRST_NOTE(1), FIRST_NOTE(1.5), FIRST_NOTE(2)], [n(1, 1), n(2, 1), n(1, 1.5), n(-1, 1)], [n(1, 1), n(1, 2), n(-1, 1), n(2, 2)],
        [n(-1, 3), n(1, 3), n(-2, 3), n('rest', 2)], [25, 26, 32, 33, 34], [28, 34, 37, 42, 44]],
      keys: [[30, 38, 46, 54], [FIRST_NOTE(1.5), FIRST_NOTE(2)], [n(1, 1.5), n(2, 2), n(-1, 2)], [n(1, 3), n(-1, 3), n('rest', 2)], [25, 26, 33]],
      drone: [[14, 22, 52], [26, 33, 34]], space: [near(16, 26), near(34, 50), [27, 36, 43], near(26, 40)],
    },
  },
  ethereal: {
    id: 'ethereal', label: 'Ethereal', seed: 1, home: { tonic: 4, mode: 'major' }, // home chord on A
    every: 30,
    chords: 'one', high: true, held: true, shade: true, noDrone: true, style: 'glow',
    loops: ['4:lyd 1:add9 6:m9 4:lyd 4:maj9 1:sus2 6:m7 4:add9', '4:lyd 6:m9 1:maj9 4:lyd 4:add9 6:m7 1:add9 4:maj9', '4:maj9 4:lyd 1:add9 6:m9 4:lyd 4:add9 1:69 6:m7'],
    motifs: { bells: ['long first', 'open call', 'two-note answer'], keys: ['third below'] },
    beat: [1.5, 2.1], chordSec: [20, 26], fadeIn: 14,
    bass: [48, 59], pad: [60, 76], air: [76, 90], bells: [72, 90], keys: [60, 76], drone: [45, 56],
    lead: { pad: 1.6, air: 2.2, drone: 0.4 },
    line: [69, 86], hands: 'mallet', lineRare: 1.8, partner: 'bells', talkFrom: 0.72,
    layered: ['bells'],
    vel: { pad: 52, air: 46, bells: 36, keys: 34, drone: 44, line: 44 },
    texture: 'glow', humanMs: 30, soft: 0.12, opens: [1900, 8000], // how the low-pass opens with the tide, Hz
    alleles: {
      time: [near(30, 46), near(30, 44), [34, 42, 51]], pad: pads.high,
      bells: [[FIRST_NOTE(3), FIRST_NOTE(2)], [n(1, 3), n(-1, 3), n(2, 3)], [n('rest', 2), n('rest', 3)], [n('rest', 2), n('rest', 3)], [24, 25, 26, 33], [0, 2, 8, 10]],
      keys: [[2, 6, 18, 24], [FIRST_NOTE(3)], [n(1, 3), n(-1, 3)], [n('rest', 3)], [17, 25]],
      drone: [[2, 4, 6], [34, 35]], space: [near(40, 54), near(18, 34), [44, 45, 53, 61], near(14, 26)],
    },
  },
  veil: {
    id: 'veil', label: 'Veil', seed: 1, home: { tonic: 2, mode: 'major' },
    every: 9, weather: withBed('wind-trees'),
    chords: 'one', high: true, noDrone: true, shade: true, style: 'clear', scales: ['open', 'open', 'open', 'open'],
    loops: ['1:62 4:62 1:sus2 5:62 1:5 4:sus2 1:62 5:sus2', '1:sus2 4:62 2:62 4:sus2 1:62 4:5 2:sus2 4:62', '1:62 6:sus2 4:62 1:sus2 1:62 6:5 4:sus2 1:62'],
    motifs: { bells: ['two-note answer', 'open call', 'drops'], keys: ['third below'] },
    beat: [1.2, 1.7], chordSec: [19, 25], fadeIn: 12,
    bass: [55, 66], pad: [66, 81], air: [79, 93], bells: [79, 96], keys: [66, 84], drone: [45, 56],
    lead: { pad: 1.5, air: 1.2, drone: 0.4 },
    line: [71, 88], hands: 'mallet', lineRare: 2, partner: 'keys', talkFrom: 0.6, short: 4,
    layered: ['bells', 'keys'],
    vel: { pad: 44, air: 72, bells: 36, keys: 34, drone: 40, line: 42 },
    texture: 'air', humanMs: 30, soft: 0.16, opens: [3200, 14000],
    alleles: {
      time: [near(26, 42), near(26, 40), [34, 42, 51]], pad: pads.high,
      bells: [[FIRST_NOTE(2), FIRST_NOTE(1)], [n(1, 2), n(-1, 2), n(2, 1)], [n('rest', 2), n(1, 2)], [n('rest', 2), n('rest', 3)], [25, 26, 33, 34], [8, 10, 18, 24]],
      keys: [[18, 22, 26, 30], [FIRST_NOTE(3), FIRST_NOTE(2)], [n(1, 3), n(-1, 2)], [n('rest', 3)], [17, 25]],
      drone: [[2, 4, 6], [34, 35]], space: [near(30, 44), near(18, 34), [27, 35, 43], near(20, 32)],
    },
  },
  alley: {
    id: 'alley', label: 'Alley', seed: 1, home: { tonic: 2, mode: 'minor' },
    every: 26, weather: withBed('rain-awning'),
    chords: 'one', high: false, style: 'shadow', homeColour: 'm7', scales: ['hirajoshi', 'insen', 'hirajoshi', 'insen'], shadow: true, shade: true,
    loops: ['1:m9 1:m11 6:maj7 1:m9 1:m7 1:5 4:m9 1:m9', '1:m9 6:maj9 1:m11 4:m9 1:m9 6:maj7 1:5 4:m7', '1:m11 1:m9 1:5 6:maj7 1:m9 1:m11 1:m7 6:sus2'],
    motifs: { bells: ['two-note answer', 'long first', 'late echo'], keys: ['one tone held, one moves', 'third below'] },
    beat: [1.2, 1.7], chordSec: [19, 26], fadeIn: 12,
    bass: [36, 47], pad: [50, 66], air: [65, 77], bells: [77, 93], keys: [55, 72], drone: [34, 45],
    lead: { pad: 0.8, air: 1.2, drone: 0.5 },
    line: [62, 81], hands: 'mallet', lineRare: 1.2, partner: 'keys', talkFrom: 0.2, short: 6,
    layered: ['keys', 'low', 'steel'],
    vel: { pad: 52, air: 34, bells: 34, keys: 50, drone: 78, line: 56, gesture: 60, dark: 54, low: 52, steel: 40, sweep: 52, cry: 48, strike: 56 },
    // a bamboo flute with its falls and trills; in the dark parts a deeper one
    solo: { breath: [2.8, 6.5], silence: [3, 9], often: 0.36, dark: { under: 0.42, range: [58, 72] },
      gestures: [{ note: 48, secs: 3.2, tones: [5] }, { note: 49, secs: 1.6 }, { note: 51, secs: 6.6, tones: [2] }, { note: 52, secs: 6.6, tones: [9, 2] }, { note: 53, secs: 6.5, tones: [9] },
        { note: 54, secs: 6.8, tones: [0, 2] }, { note: 55, secs: 6, tones: [9] }, { note: 56, secs: 6, tones: [10, 9] }, { note: 60, secs: 6.5, tones: [5, 7] }, { note: 61, secs: 2, tones: [2] }] },
    perc: 'little',
    guests: [
      { layer: 'low', role: 'depth', every: 95, when: ['rest', 'rise', 'fall'], range: [39, 51], secs: 6, busy: 5, room: [1.6, 2.4] },
      { layer: 'strike', role: 'depth', perc: true, at: 'turn', often: 0.55, every: 420, when: ['rest', 'rise', 'fall'], busy: 4,
        keys: [{ note: 48, secs: 2.4, far: 49 }, { note: 49, secs: 4.2, far: 51 }, { note: 51, secs: 3.1 }, { note: 50, secs: 1.4, far: 51 }, { note: 53, secs: 3.2 }] },
      { layer: 'steel', role: 'sparkle', every: 420, when: ['crest', 'fall'], range: [69, 83], tones: 'any', secs: 4, busy: 3 },
      { layer: 'sweep', role: 'sparkle', every: 760, when: ['rise', 'crest'], busy: 6, room: [2.5, 4], keys: [48, 49, 50, 52, 53, 54, 55].map((note) => ({ note, secs: 7, key: { tonic: 2, mode: 'minor' } })) },
      { layer: 'cry', role: 'voice', every: 1300, when: ['fall', 'rest'], busy: 5, room: [3, 3], keys: [{ note: 48, secs: 2.4, tones: [9] }, { note: 49, secs: 3.8, tones: [4, 5] }, { note: 50, secs: 2.8, tones: [4, 5] }] },
    ],
    texture: 'dark', humanMs: 26, soft: 0.06, opens: [1100, 3600],
    alleles: {
      time: [near(30, 46), near(26, 40), [26, 34, 43, 51]], pad: pads.low,
      bells: [[FIRST_NOTE(3), FIRST_NOTE(2)], [n(-1, 3), n(1, 2), n(-2, 3)], [n('rest', 2), n('rest', 3)], [n('rest', 2), n('rest', 3)], [24, 25, 33], [0, 2, 8, 10]],
      keys: [[18, 22, 26, 30], [FIRST_NOTE(2), FIRST_NOTE(3)], [n(-1, 2), n(1, 2)], [n(-1, 3), n('rest', 3)], [1, 9, 17, 25]],
      drone: [[14, 22, 34, 40], [26, 33, 35]], space: [near(40, 54), near(18, 34), [27, 36, 45], near(16, 30)],
    },
  },
  cavern: {
    id: 'cavern', label: 'Cavern', seed: 1, home: { tonic: 9, mode: 'minor' },
    every: 40, weather: withBed('vent-low'),
    chords: 'one', high: false, style: 'deep', pace: 1.3,
    loops: ['1:57 1:5 1:sus2 1:57 4:62 1:57 1:5 1:57', '1:5 1:57 7:62 1:57 1:sus2 1:57 4:57 1:57', '1:57 1:7sus4 1:57 1:5 1:57 7:sus2 1:57 1:sus2'],
    motifs: { bells: ['long first', 'late echo', 'two-note answer'], keys: ['third below'] },
    beat: [1.8, 2.4], chordSec: [21, 26], fadeIn: 16,
    bass: [33, 44], pad: [45, 64], air: [64, 76], bells: [76, 93], keys: [57, 71], drone: [33, 44],
    lead: { pad: 1.4, air: 1.4, drone: 0.5 },
    line: [64, 81], hands: 'mallet', lineRare: 2.5, partner: 'bells', talkFrom: 0.8, short: 3, lineSlow: 1.7,
    layered: [],
    vel: { pad: 54, air: 34, bells: 34, keys: 54, drone: 78, line: 38 },
    texture: 'deep', humanMs: 30, soft: 0.05, opens: [1000, 3200],
    alleles: {
      time: [near(34, 50), near(30, 44), [44, 51, 59]], pad: pads.low,
      bells: [[FIRST_NOTE(3)], [n(1, 3), n(-1, 3), n(2, 3)], [n('rest', 3)], [n('rest', 3)], [24, 25, 33], [0, 2, 8]],
      keys: [[18, 20, 24], [FIRST_NOTE(3)], [n(1, 3), n(-1, 3)], [n('rest', 3)], [17, 25]],
      drone: [[14, 22, 34, 38], [26, 33, 35]], space: [near(50, 60), near(18, 34), [53, 60, 61], near(16, 30)],
    },
  },
};
for (const [id, o] of Object.entries(OWN)) Object.assign(MOODS[id], o, { lead: { ...MOODS[id].lead, ...o.lead } });
for (const id of LEFT_OUT) delete MOODS[id];
const MOOD_IDS = Object.freeze(Object.keys(MOODS));

/** Do something with a mood that isn't among them (one from a file). */
function withMood(mood, fn) {
  const id = `~${mood.id}`;
  MOODS[id] = { ...mood, id };
  try { return fn(id); } finally { delete MOODS[id]; }
}

return { MOODS, MOOD_IDS, withMood };
})();

// ──────────── lib/harmony.js ────────────
AmbientLib['harmony'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Harmony: diatonic chords by function, their colours, names, and voicings that move as little as possible. Pure.
//
// Borrowed (NOTICE): LOW_INTERVAL_LIMITS (tables.js), passesLowIntervalLimits and the arrange-then-rank search in voicePad follow
// tonal's packages/voicing/place.ts (tonaljs/tonal, MIT), cut down to MIDI numbers.

const { ARRIVE, COLOUR_NAME, COLOUR_TONES, HOME_COLOUR, LOW_INTERVAL_LIMITS, MIN_GAP, PIVOTS, SAFE_COLOURS, SECOND_FROM, STABILITY, STYLES, VOICING, LINE_SCALES } = AmbientLib['tables'];
const { mod12 } = AmbientLib['theory'];



const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
/** The scale a line uses on a chord: the key's, or the mood's own (tables.js LINE_SCALES). */
const lineScale = (c) => (c.scale ? LINE_SCALES[c.scale].map((iv) => mod12(c.key.tonic + iv)) : scaleOf(c.key));
const scaleOf = (key) => SCALE[key.mode].map((iv) => mod12(key.tonic + iv));


const ROMAN = { major: ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii'], minor: ['i', 'ii', 'III', 'iv', 'v', 'VI', 'VII'] };
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLAT_KEYS = { major: new Set([5, 10, 3, 8, 1]), minor: new Set([2, 7, 0, 5, 10, 3]) };
function pcName(pc, key) {
  return (FLAT_KEYS[key.mode].has(key.tonic) ? FLAT : SHARP)[mod12(pc)];
}
const keyName = (key) => `${pcName(key.tonic, key)}${key.mode === 'minor' ? ' minor' : ' major'}`;

/** Eight codon values → eight chords as degrees and colours (key-free, except for the mode). */
function decodeLoop(values, mode, styleId = 'song') {
  const style = STYLES[styleId];
  const at = values.map((v, i) => style.places[mode][i][v >> 3]);
  const leaves = (style.chromatic && style.chromatic[mode]) || {};
  const out = [];
  let outside = 0;
  for (let i = 0; i < 8; i++) {
    const { deg } = at[i];
    let { over3 } = at[i];
    const table = style.colours[mode][deg];
    const prev = out[i - 1], next = at[(i + 1) % 8];
    // over its third a chord has a colour and keeps the third (no plain triad, no sus); the same chord twice in a row
    // takes another colour; a colour from outside the key only where it leads somewhere
    const ok = (x) => {
      if (over3 && /sus|^maj$|^min$/.test(x)) return false;
      if (prev && prev.deg === deg && prev.over3 === over3 && prev.colour === x) return false;
      const to = leaves[`${deg}:${x}`];
      return !to || (to.includes(next.deg) && outside < 2 && !(prev && prev.outside));
    };
    if (over3 && !table.some(ok)) over3 = false; // nothing fits over the third: over its root then
    let k = values[i] & 7;
    for (let n = 0; n < 8 && !ok(table[k]); n++) k = (k + 1) & 7;
    const colour = table[k], leaving = !!leaves[`${deg}:${colour}`];
    if (leaving) outside++;
    out.push({ deg, over3, colour, slot: i, ...(leaving ? { outside: true } : {}) });
  }
  return out;
}

/** A degree chord in a key: pitch classes (root first), bass, names. */
function chordIn(key, c) {
  const root = mod12(key.tonic + SCALE[key.mode][c.deg]);
  const tones = COLOUR_TONES[c.colour];
  const pcs = tones.map((t) => mod12(root + t));
  const bass = c.over3 ? mod12(root + tones[1]) : root;
  const name = pcName(root, key) + COLOUR_NAME[c.colour] + (c.over3 ? `/${pcName(bass, key)}` : '');
  return { ...c, slot: c.slot ?? null, key: { ...key }, root, pcs, bass, name, roman: ROMAN[key.mode][c.deg] };
}

/** The chord a piece stays on: the loop's first, in a colour that can stay. */
function homeChord(key, c) {
  return { ...chordIn(key, { ...c, over3: false, colour: c.home || HOME_COLOUR[c.colour] || c.colour }), home: true };
}

/** The pitch classes a line may use on a chord. On a home chord also the safe colours in the key, none a half step from a chord tone. */
function linePcs(c) {
  if (!c.home) return c.pcs;
  const has = (x) => c.pcs.includes(mod12(c.root + x));
  const kind = has(4) ? 'major' : has(3) ? 'minor' : 'open';
  const scale = scaleOf(c.key);
  const more = SAFE_COLOURS[kind].map((x) => mod12(c.root + x)).filter((pc) => scale.includes(pc) && !c.pcs.includes(mod12(pc + 1)) && !c.pcs.includes(mod12(pc - 1)));
  return [...new Set([...c.pcs, ...more])];
}

// ── key changes ──

/**
 * The way from the current chord's key to another: chords to play first, each in the key it belongs to. A pivot (a
 * chord both keys have) when there is one, then the new key's suspended fifth; then the loop starts again at home.
 */
function pivotPath(from, to) {
  const table = (a, b) => PIVOTS[`${a.mode.slice(0, 3)}>${b.mode.slice(0, 3)}`][mod12(b.tonic - a.tonic)] || {};
  const out = [];
  let at = from;
  const step = table(from, to);
  if (step.hop) at = { tonic: mod12(from.tonic + step.hop[0]), mode: step.hop[1] };
  for (const [a, b] of step.hop ? [[from, at], [at, to]] : [[from, to]]) {
    const old = scaleOf(a);
    const found = (table(a, b).via || []).map(([deg, colour]) => chordIn(b, { deg, over3: false, colour })).find((c) => c.pcs.every((pc) => old.includes(pc)));
    if (found) out.push({ ...found, pivot: true });
  }
  out.push({ ...chordIn(to, { deg: 4, over3: false, colour: ARRIVE }), pivot: true });
  return out;
}

/** Keys next door: a fifth either way, or the relative major / minor. */
function relatedKeys(key) {
  const rel = key.mode === 'major' ? { tonic: mod12(key.tonic + 9), mode: 'minor' } : { tonic: mod12(key.tonic + 3), mode: 'major' };
  return [{ tonic: mod12(key.tonic + 7), mode: key.mode }, { tonic: mod12(key.tonic + 5), mode: key.mode }, rel];
}

// ── voicing ──

/** True when two notes rub: a minor 2nd, a minor 9th or its compounds (the upper one a half step over the lower). */
function rubs(a, b) {
  return a !== b && Math.abs(a - b) % 12 === 1;
}

/** From tonal (MIT), on MIDI numbers: the lowest interval, counted from the (real or imagined) root, isn't too low. */
function passesLowIntervalLimits(midis, rootPc) {
  if (midis.length < 2) return true;
  const lowest = midis[0];
  const isRoot = mod12(lowest) === rootPc;
  const root = isRoot ? lowest : lowest - (mod12(lowest - rootPc) || 12);
  const upper = isRoot ? midis[1] : lowest;
  const limit = LOW_INTERVAL_LIMITS[upper - root];
  return limit === undefined || root >= limit;
}

/** Sum of the semitones each voice moves, low to low and up; a missing voice counts as its nearest neighbour. */
function motion(a, b) {
  if (!a || !a.length || !b.length) return 0;
  const long = a.length >= b.length ? a : b, short = a.length >= b.length ? b : a;
  const off = long.length - short.length;
  let best = Infinity;
  for (let k = 0; k <= off; k++) { // the shorter one lines up with the closest run of voices
    let s = 0;
    for (let i = 0; i < long.length; i++) s += Math.abs(long[i] - short[Math.min(short.length - 1, Math.max(0, i - k))]) * (i - k >= 0 && i - k < short.length ? 1 : 0.25);
    best = Math.min(best, s);
  }
  return best;
}

/** The bass note: in [lo, hi], nearest to the last bass (or the middle). */
function voiceBass(pc, lo, hi, prev) {
  const target = prev ?? (lo + hi) / 2;
  let best = null;
  for (let n = lo; n <= hi; n++) {
    if (mod12(n) !== pc) continue;
    const cost = Math.abs(n - target) + Math.abs(n - (lo + hi) / 2) * 0.3;
    if (!best || cost < best.cost) best = { n, cost };
  }
  return best ? best.n : null;
}

const least = (low) => MIN_GAP.find(([below]) => low < below)[1];

/**
 * The pad's upper voices: `count` chord tones in [lo, hi], none rubbing with each other or the bass, the colour tones
 * present, gaps no smaller than MIN_GAP allows, moving as little and as independently as possible from `prev`
 * (VOICING has the costs). `topRun`: how many chords in a row the last top note has been there.
 */
function voicePad(chord, o, tries = 0) {
  const { count, lo, hi, gap, prev, prevBass, topRun = 0, bass } = o;
  const V = VOICING;
  const tones = COLOUR_TONES[chord.colour];
  // what must be heard: the 3rd or suspension, then the colour (9, 7 or 6), the 5th, and the root last (the bass has it)
  const rank = [];
  const colour = tones.slice(2).filter((t) => t !== 7).sort((x, y) => (y >= 10 ? 1 : 0) - (x >= 10 ? 1 : 0) || y - x); // the 7th, then 9 and 13
  for (const t of chord.over3 ? [...colour, 0, 7] : [tones[1], ...colour, 7, 0]) if (tones.includes(t) && !rank.includes(t)) rank.push(t);
  const need = rank.map((t) => mod12(chord.root + t));
  const pick = need.slice(0, count);
  const doubles = [7, 0].filter((t) => tones.includes(t)).map((t) => mod12(chord.root + t)); // double 5th or root only
  while (pick.length < count) pick.push(doubles[pick.length % doubles.length]);
  const choices = pick.map((pc) => { const out = []; for (let n = lo; n <= hi; n++) if (mod12(n) === pc) out.push(n); return out; });
  let best = null;
  const mid = (lo + hi) / 2;
  const cost = (s) => {
    const all = bass == null ? s : [bass, ...s];
    if (tries < 2 && !passesLowIntervalLimits(all, bass == null ? chord.root : chord.bass)) return Infinity; // counted from the bass, as from a root
    let c = motion(prev, s) + Math.abs(s.reduce((x, y) => x + y, 0) / s.length - mid) * V.register;
    let seconds = 0;
    for (let k = 1; k < all.length; k++) {
      const g = all[k] - all[k - 1];
      if (g < 2) return Infinity;
      if (tries < 2 && g < least(all[k - 1]) && !(g === 2 && all[k - 1] >= SECOND_FROM && ++seconds <= 1)) return Infinity;
      if (bass != null && k === 1) { c += (Math.max(0, V.bassGap[0] - g) + Math.max(0, g - V.bassGap[1])) * V.bassGapCost; continue; }
      c += Math.abs(g - gap) * V.spacing + (g > 12 ? V.wide : 0) + (g === 2 ? V.second : 0);
    }
    c += Math.max(0, s.at(-1) - s[0] - V.spanMax) * V.spanCost;
    if (prev && prev.length === s.length) {
      const moves = s.map((n, i) => n - prev[i]);
      for (const m of moves) c += (Math.abs(m) > 4 ? V.leap4 : 0) + (Math.abs(m) > 7 ? V.leap7 : 0) + (m === 0 ? V.common : 0);
      const b = bass != null && prevBass != null ? bass - prevBass : 0;
      if (moves.every((m) => m > 0) || moves.every((m) => m < 0)) c += V.together;
      if (b !== 0) moves.forEach((m, i) => { const iv = mod12(s[i] - bass); if (m === b && (iv === 0 || iv === 7)) c += V.parallel; });
    }
    if (prev) {
      const d = Math.abs(s.at(-1) - prev.at(-1));
      c += Math.max(0, d - 2) * V.top + (d === 0 && topRun >= V.topMax ? V.topStuck : 0);
    }
    return c;
  };
  const walk = (i, v) => {
    if (i === choices.length) {
      const s = v.slice().sort((x, y) => x - y);
      if (bass != null && s[0] <= bass + 2) return;
      const c = cost(s);
      if (c < Infinity && (!best || c < best.cost)) best = { v: s, cost: c };
      return;
    }
    for (const n of choices[i]) {
      if (v.includes(n) || v.some((m) => rubs(m, n)) || (bass != null && rubs(bass, n))) continue;
      walk(i + 1, [...v, n]);
    }
  };
  walk(0, []);
  if (best) return best.v;
  if (tries === 0) return voicePad(chord, { ...o, lo: lo - 4, hi: hi + 4 }, 1); // a little more room
  if (tries === 1) return voicePad(chord, { ...o, lo: lo - 3, hi: hi + 3 }, 2);  // closer than liked
  return count > 3 ? voicePad(chord, { ...o, count: count - 1 }, 0) : [];
}

/** The tones a line may use in [lo, hi] that rub with none of `against`. */
function safeTones(chord, lo, hi, against = []) {
  const out = [];
  const pcs = linePcs(chord);
  for (let n = lo; n <= hi; n++) if (pcs.includes(mod12(n)) && !against.some((m) => rubs(m, n))) out.push(n);
  return out;
}

/** How stable a chord tone is as the end of a phrase (tables.js). */
const stability = (chord, note) => STABILITY[mod12(note - chord.root)] ?? 0;

return { COLOUR_TONES, lineScale, scaleOf, pcName, keyName, decodeLoop, chordIn, homeChord, linePcs, pivotPath, relatedKeys, rubs, passesLowIntervalLimits, motion, voiceBass, voicePad, safeTones, stability };
})();

// ──────────── lib/genome.js ────────────
AmbientLib['genome'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The genome (GENOME.md): a strand of A, C, G, T decides the music. Every strand decodes to something in key: codons
// pick from musical tables (harmony.js) and ranges (moods.js), never raw pitches. Pure functions; everything random
// comes from a seed, so the same call gives the same child.
//
//   random('rain', { seed: 7 })           a new organism
//   decode(org)                           → plan (what the engine plays)
//   mutate(org, { rate, locks, seed })    a close relative
//   breed(a, b, { locks, seed })          a child of two
//   litter(org, 6, { seed })              children that differ clearly from each other and from the parent
//   fromText('Anna', 'morning')           a name as DNA (always the same strand)
//   setCodon(org, 'bells', 2, 41)         one codon changed by hand
//   describe(org)                         → { harmony, time, pad, bells, keys, drone, space } in short words

const { Rng } = AmbientLib['rng'];
const { parseKey, PC_NAMES } = AmbientLib['theory'];
const { chordIn, decodeLoop } = AmbientLib['harmony'];
const { MOODS, MOOD_IDS } = AmbientLib['moods'];
const { TABLES, ANSWERS, FIRST, LENGTHS, MOTIFS, MOVES, STARTS, STYLES } = AmbientLib['tables'];

const LETTERS = 'ACGT';
/** The strand's layout, in order. */
const GENES = Object.freeze([
  { id: 'harmony', codons: 8 }, { id: 'time', codons: 3 }, { id: 'pad', codons: 4 }, { id: 'bells', codons: 6 },
  { id: 'keys', codons: 5 }, { id: 'drone', codons: 2 }, { id: 'space', codons: 4 },
].map((g, i, all) => Object.freeze({ ...g, start: all.slice(0, i).reduce((s, x) => s + x.codons, 0) })));
const GENE_IDS = Object.freeze(GENES.map((g) => g.id));
const CODONS = 32;
const DNA_LENGTH = CODONS * 3;
const gene = (id) => GENES.find((g) => g.id === id);

/** What each codon decides, for the interface: CODON_ROLES[gene][i]. */
const CODON_ROLES = Object.freeze({
  harmony: ['chord 1', 'chord 2', 'chord 3', 'chord 4', 'chord 5', 'chord 6', 'chord 7', 'chord 8'],
  time: ['chord length', 'pulse', 'rubato'],
  pad: ['register', 'voices and width', 'hand-over', 'top voice and swell'],
  bells: ['note 1', 'note 2', 'note 3', 'note 4', 'start and register', 'how often'],
  keys: ['how often', 'note 1', 'note 2', 'note 3', 'start and register'],
  drone: ['type', 'register and level'],
  space: ['rests', 'breathing', 'drift', 'variation'],
});

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const clean = (v) => clamp(Math.round(Number.isFinite(v) ? v : 0), 0, 63);

// ── letters and codons ──

const codonLetters = (v) => { v = clean(v); return LETTERS[v >> 4] + LETTERS[(v >> 2) & 3] + LETTERS[v & 3]; };
const codonValue = (s) => LETTERS.indexOf(s[0]) * 16 + LETTERS.indexOf(s[1]) * 4 + LETTERS.indexOf(s[2]);
const isDna = (s) => typeof s === 'string' && s.length === DNA_LENGTH && /^[ACGT]+$/.test(s);
const toDna = (values) => values.map(codonLetters).join('');
function values(dna) {
  const out = [];
  for (let i = 0; i < CODONS; i++) out.push(codonValue(dna.slice(i * 3, i * 3 + 3)));
  return out;
}
/** One gene's codon values. */
function geneValues(dna, id) {
  const g = gene(id);
  return values(dna).slice(g.start, g.start + g.codons);
}

/** An organism with some genes taken from another. */
function withGenes(org, from, ids) {
  const v = values(org.dna), f = values(from.dna);
  for (const g of GENES) if (ids.includes(g.id)) for (let i = 0; i < g.codons; i++) v[g.start + i] = f[g.start + i];
  return make({ tables: org.tables, dna: toDna(v), mood: org.mood, set: org.set, key: org.key, mode: org.mode, locks: org.locks, parents: org.parents, born: org.born });
}

// ── decoding ──

function motif(vals, first) {
  const notes = vals.map((v, i) => ({ move: (i === 0 ? FIRST : MOVES)[v >> 3], beats: LENGTHS[v & 7], codon: first + i }));
  if (notes.filter((n) => n.move !== null).length < 2) notes[1].move = MOVES[1]; // never a lone note: a falling pair
  let last = 0; // after a jump the line steps back the other way (THEORY rule 19)
  for (const n of notes) {
    if (n.move === null) continue;
    if (Math.abs(last) >= 2 && Math.sign(n.move) === Math.sign(last)) n.move = -Math.sign(last);
    last = n.move;
  }
  return notes;
}

/** The key an organism plays in when nothing else says: its own, else the mood's. */
function organismKey(org) {
  const p = parseKey(org.key);
  const home = MOODS[org.mood] ? MOODS[org.mood].home : MOODS[MOOD_IDS[0]].home;
  return { tonic: p ? p.tonic : home.tonic, mode: org.mode === 'major' || org.mode === 'minor' ? org.mode : home.mode };
}
/** Its name as Rig writes it ('Bb'). */
const organismKeyName = (org) => PC_NAMES[organismKey(org).tonic];

/**
 * An organism → a plan. Total: every strand of 96 letters gives a playable plan.
 * @param {object} org
 * @param {{key?: {tonic:number, mode:string}}} [opts] the key it sounds in, if not its own (following the song)
 */
function decode(org, { key } = {}) {
  const mood = MOODS[org.mood] || MOODS[MOOD_IDS[0]];
  const k = key || organismKey(org);
  const v = values(isDna(org.dna) ? org.dna : homeDna(mood.id));
  const at = (id, i) => v[gene(id).start + i];
  const f = (id, i) => at(id, i) / 63;
  const hi = (id, i) => (at(id, i) >> 3) / 7;
  const lo = (id, i) => (at(id, i) & 7) / 7;

  const loop = decodeLoop(v.slice(0, 8), k.mode, mood.style).map((c, i) => ({ ...c, codon: i, ...(i === 0 && mood.homeColour && k.mode === mood.home.mode ? { home: mood.homeColour } : {}) }));

  const beat = lerp(mood.beat[0], mood.beat[1], f('time', 1));
  const beats = Math.max(4, Math.round(lerp(mood.chordSec[0], mood.chordSec[1], f('time', 0)) / beat / (mood.bar || 2)) * (mood.bar || 2));
  const time = { beat, beats, chordSec: beat * beats, rubato: 0.02 + 0.1 * hi('time', 2), lean: lerp(-0.08, 0.16, lo('time', 2)) };

  const voices = [3, 4, 4, 3, 3, 4, 4, 3][at('pad', 1) & 7];
  const pad = {
    shift: Math.round(lerp(-4, 4, f('pad', 0))),
    voices,
    gap: lerp(3.5, 7.5, hi('pad', 1)),
    stagger: lerp(2, 5.5, hi('pad', 2)), // how long the voices take to move into the next chord
   
    order: ['up', 'out', 'up', 'down', 'in', 'up', 'out', 'top'][at('pad', 2) & 7],
    top: lerp(0.7, 1, hi('pad', 3)),      // how loud the top voice is beside the others
    swell: lerp(0.5, 1.6, lo('pad', 3)),  // how much the chords rise and fall over the loop; in Lofi, how loud the bed is
    comp: at('pad', 2) & 7, // how a Lofi chord is played (tables.js COMPS)
  };

  const often = at('bells', 5);
  const bells = {
    motif: motif([0, 1, 2, 3].map((i) => at('bells', i)), 0),
    start: STARTS[at('bells', 4) & 7],
    shift: Math.round(lerp(-5, 5, hi('bells', 4))),
    often: lerp(0.35, 1, (often >> 3) / 7),
    answer: ANSWERS[often & 7],
    codons: { start: 4, often: 5 },
  };

  const ko = at('keys', 0);
  const keys = ko < 16 ? { silent: true, codons: { often: 0 } } : {
    silent: false,
    motif: motif([1, 2, 3].map((i) => at('keys', i)), 1),
    start: STARTS[at('keys', 4) & 7],
    shift: Math.round(lerp(-4, 4, hi('keys', 4))),
    often: lerp(0.3, 0.95, (ko - 16) / 47),
    codons: { start: 4, often: 0 },
  };

  const dt = at('drone', 0);
  const drone = {
    type: mood.noDrone || dt < 10 ? 'off' : dt < 32 ? 'root' : dt < 48 ? 'root5' : 'home', // 'home' holds the key note while it fits
    low: (at('drone', 1) >> 3) >= 3, // low, or in the pad's own bass register
    level: lerp(0.75, 1.1, lo('drone', 1)),
  };

  const space = {
    rest: lerp(0, 0.5, f('space', 0)),                       // the chance that a chord passes without bells
    breath: 2 + (at('space', 1) >> 4), out: (at('space', 1) & 15) < 6 ? 1 : 0, // after so many chords, one of only pad
    driftSec: lerp(150, 480, hi('space', 2)), driftDepth: lerp(0.1, 0.5, lo('space', 2)),
    vary: lerp(0.1, 0.65, f('space', 3)),
    pace: lerp(0.82, 1.25, hi('space', 2)),                  // how long the waves of the tide are
    // the character of the nothing, each 0..1: echoes, which pad voice is in the light, a tone that leans aside, what comes back
    ripple: lerp(0.45, 1, lo('space', 0)), light: lerp(0.35, 1, lo('space', 3)), lean: lerp(0.3, 1, lo('space', 1)), memory: lerp(0.3, 1, lo('space', 2)),
  };
  return { mood: mood.id, key: k, harmony: loop, time, pad, bells, keys, drone, space, ...(mood.scales && k.mode === mood.home.mode ? { scale: mood.scales[at('keys', 4) >> 4] } : {}) };
}

/** The loop's chords in the plan's key, with names. */
const planChords = (plan) => plan.harmony.map((c) => chordIn(plan.key, c));

/** What the interface shows of a plan: the eight chords, and the genes that make no sound. */
function planShape(plan) {
  const silent = [];
  if (plan.keys.silent) silent.push('keys');
  if (plan.drone.type === 'off') silent.push('drone');
  return { chords: planChords(plan).map((c, i) => ({ name: c.name, roman: c.roman, codon: i })), silent };
}

// ── words ──

const pick3 = (x, a, b, c) => (x < 0.34 ? a : x < 0.67 ? b : c);
const stepWords = (m) => m.filter((n) => n.move !== null).length;

/** Short words per gene. */
function describe(org, opts) {
  const p = decode(org, opts);
  const chords = planChords(p).map((c) => c.name);
  const line = (l) => {
    let at = 0;
    const path = l.motif.filter((n) => n.move !== null).map((n) => (at += n.move));
    const shape = path.at(-1) > path[0] ? 'rising' : path.at(-1) < path[0] ? 'falling' : 'turning';
    return `${stepWords(l.motif)} notes, ${shape}`;
  };
  return {
    harmony: chords.join(' · '),
    time: MOODS[p.mood].bar ? `${Math.round(p.time.chordSec)} s chords, ${Math.round(60 / p.time.beat)} beats a minute${MOODS[p.mood].swing ? ', swung' : ''}`
      : `${Math.round(p.time.chordSec)} s chords, ${pick3(p.time.rubato * 8, 'steady', 'loose', 'very loose')}`,
    pad: `${p.pad.voices} voices, ${pick3((p.pad.gap - 3.5) / 4, 'close', 'open', 'wide')}, ${pick3((p.pad.shift + 4) / 8, 'low', 'middle', 'high')}`,
    bells: `${line(p.bells)}, ${pick3((p.bells.often - 0.35) / 0.65, 'rare', 'now and then', 'often')}`,
    keys: p.keys.silent ? 'silent' : `${line(p.keys)}, ${p.keys.often < 0.55 ? 'rare' : 'now and then'}`,
    drone: { off: 'off', root: 'root', root5: 'root and fifth', home: 'holds the key note' }[p.drone.type] + (p.drone.type === 'off' ? '' : p.drone.low ? ', low' : ''),
    space: `${pick3(p.space.rest * 2, 'few rests', 'some rests', 'many rests')}, ${pick3((p.space.vary - 0.1) / 0.55, 'repeats', 'varies', 'wanders')}`,
  };
}

// ── making organisms ──

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return (h ^ (h >>> 13)) >>> 0; };
const seedOf = hash;
const newSeed = () => (Math.floor(Math.random() * 4294967296)) >>> 0;
const rngOf = (o) => (o && o.rng) || new Rng(o && Number.isInteger(o.seed) ? o.seed : newSeed());

const SOFT = ['Soft', 'Slow', 'Pale', 'Quiet', 'Far', 'First', 'Blue', 'Open', 'Late', 'Warm', 'Silver', 'Low', 'Clear', 'Drifting', 'Hidden', 'Golden'];
const THING = ['Harbour', 'Window', 'Field', 'Lantern', 'River', 'Meadow', 'Hour', 'Garden', 'Shore', 'Cedar', 'Snow', 'Valley', 'Ember', 'Cloud', 'Orchard', 'Lake',
  'Hill', 'Moss', 'Tide', 'Linen', 'Feather', 'Stone', 'Porch', 'Bridge'];
const nameFor = (dna) => { const h = hash(dna); return `${SOFT[h % SOFT.length]} ${THING[(h >>> 8) % THING.length]}`; };

/** A mood's set of sounds by its id (moods.js `sets`), if it has it. An organism without one plays the first. */
const setOf = (mood, id) => (MOODS[mood]?.sets || []).find((x) => x.id === id) || null;
function make({ tables = TABLES, dna, mood, key, mode, locks = [], parents = [], name, born, set }) {
  return { v: 1, tables, id: `o${hash(`${dna}/${mood}/${parents.join()}`).toString(36)}${hash(dna + mood).toString(36).slice(0, 3)}`, name: name || nameFor(dna), mood, key, mode, dna, ...(setOf(mood, set) ? { set } : {}), locks: [...locks],
    parents: [...parents], born: born ?? Date.now(), kept: false };
}

/** A strand with what it needs beside it (moodfile.js). */
const asPiece = (o) => make(o);

/** The codon that gives a chord at a place in the loop ('IV' with a colour), or null. */
function chordCodon(rng, style, mode, place, want) {
  const m = /^(\d)(b?):(\S+)$/.exec(want);
  const deg = Number(m[1]) - 1, over3 = m[2] === 'b';
  const hs = STYLES[style].places[mode][place].map((c, i) => (c.deg === deg && c.over3 === over3 ? i : -1)).filter((i) => i >= 0);
  const ls = STYLES[style].colours[mode][deg].map((c, i) => (c === m[3] ? i : -1)).filter((i) => i >= 0);
  if (!hs.length || !ls.length) return null;
  return rng.pick(hs) * 8 + rng.pick(ls);
}
/** For the tests: every loop written in moods.js can be spelled. */
const canSpell = (style, mode, place, want) => chordCodon(new Rng(1), style, mode, place, want) !== null;

/** A motif of tables.js as codons: [its notes, the start tone's low half]; null where a length or move has no codon. */
function spellMotif(name, rng) {
  const m = MOTIFS[name];
  const any = (table, x) => { const at = table.map((y, i) => (y === x ? i : -1)).filter((i) => i >= 0); return at.length ? rng.pick(at) : null; };
  const notes = m.notes.map(([move, beats], i) => { const h = any(i === 0 ? FIRST : MOVES, move), l = any(LENGTHS, beats); return h === null || l === null ? null : h * 8 + l; });
  return { notes, start: any(STARTS, m.start) };
}

/** A place's codon, weighing its eight chords by how they follow the one before and lead to the next (tables.js STYLES next). */
function weighPlace(rng, style, mode, i, prev, next) {
  const { places, next: NEXT } = STYLES[style];
  const w = places[mode][i].map((c) => (prev === null ? 1 : prev === c.deg ? 2 : NEXT[mode][prev]?.[c.deg] ?? 2) * (next === null ? 1 : next === c.deg ? 2 : NEXT[mode][c.deg]?.[next] ?? 2));
  return rng.weighted(w) * 8 + rng.int(0, 7);
}
const degOf = (style, mode, i, v) => STYLES[style].places[mode][i][v >> 3].deg;

/** A loop: one of the mood's own, or (three in ten) a new one whose second half says the first again in other colours. */
function styleLoop(mood, rng) {
  const mode = mood.home.mode, st = mood.style;
  if (rng.chance(0.7)) return rng.pick(mood.loops).split(' ').map((want, i) => chordCodon(rng, st, mode, i, want) ?? rng.int(0, 63));
  const v = [];
  for (let i = 0; i < 4; i++) v.push(weighPlace(rng, st, mode, i, i ? degOf(st, mode, i - 1, v[i - 1]) : null, null));
  const fresh = rng.chance(0.6) ? rng.int(5, 7) : -1; // maybe one new chord the second time round
  for (let i = 4; i < 8; i++) {
    const same = STYLES[st].places[mode][i].map((c, h) => (c.deg === degOf(st, mode, i - 4, v[i - 4]) ? h : -1)).filter((h) => h >= 0);
    v.push(i === fresh || !same.length ? weighPlace(rng, st, mode, i, degOf(st, mode, i - 1, v[i - 1]), null) : rng.pick(same) * 8 + rng.int(0, 7));
  }
  return v;
}

/** A strand in a mood's style: a chord loop, motifs it likes, and codons from its ranges. */
function styleValues(mood, rng) {
  const out = styleLoop(mood, rng);
  for (const g of GENES.slice(1)) {
    const v = mood.alleles[g.id].map((a) => rng.pick(a));
    if (mood.motifs[g.id]) {
      const m = spellMotif(rng.pick(mood.motifs[g.id]), rng), first = g.id === 'keys' ? 1 : 0;
      m.notes.forEach((c, i) => { if (c !== null) v[first + i] = c; });
      v[4] = (v[4] & 56) | m.start;
    }
    out.push(...v);
  }
  return out;
}
/** A strand in a mood's style, always the same for a seed. */
const styleStrand = (mood, seed) => toDna(styleValues(mood, new Rng(seed)));
const homeDna = (id) => MOODS[id].strand || styleStrand(MOODS[id], MOODS[id].seed);

/** A new organism in a mood's style. */
function random(mood, opts = {}) {
  const m = MOODS[mood] || MOODS[MOOD_IDS[0]];
  const vals = styleValues(m, rngOf(opts));
  return make({ dna: toDna(vals), mood: m.id, key: opts.key || PC_NAMES[m.home.tonic], mode: opts.mode || m.home.mode, name: opts.name, born: opts.born });
}
/** The mood's own organism: what plays first. */
function home(mood, opts = {}) {
  const m = MOODS[mood] || MOODS[MOOD_IDS[0]];
  const o = random(m.id, { ...opts, seed: m.seed ?? 1, rng: undefined, name: opts.name || `${m.label}` });
  return m.strand ? make({ ...o, dna: m.strand }) : o; // a mood from a file brings its own piece
}

const isLocked = (locks, id) => Array.isArray(locks) && locks.includes(id);

/**
 * A close relative: some codons change. At a low rate a few change a lot (another codon the mood likes there); at a
 * high rate many change, most of them a little (one letter). Now and then a motif is turned as a whole instead.
 * @param {{rate?: number, locks?: string[], seed?: number}} [opts] rate 0..1, about the share of codons that change
 */
function mutate(org, opts = {}) {
  const rng = rngOf(opts);
  const rate = clamp(opts.rate ?? 0.15, 0.01, 1);
  const locks = opts.locks || org.locks || [];
  const free = GENES.filter((g) => !isLocked(locks, g.id));
  const v = values(org.dna);
  if (!free.length) return { ...org, locks: [...locks] };
  const m = MOODS[org.mood] || MOODS[MOOD_IDS[0]];
  const change = (g, i) => {
    const at = g.start + i, was = v[at];
    for (let k = 0; k < 12 && v[at] === was; k++) {
      if (rng.chance(0.15 + 0.5 * rate)) { // one letter
        const s = codonLetters(was).split('');
        s[rng.int(0, 2)] = rng.pick([...LETTERS]);
        v[at] = codonValue(s);
      } else if (g.id === 'harmony') {
        const mode = org.mode || m.home.mode, st = m.style, near = (j) => (j < 0 || j > 7 ? null : degOf(st, mode, j, v[j]));
        v[at] = rng.chance(0.4) ? (was & 56) | rng.int(0, 7) : weighPlace(rng, st, mode, i, near(i - 1), near(i + 1)); // a colour, or a chord that fits
      } else v[at] = rng.pick(m.alleles[g.id][i]);
    }
  };
  let n = 0;
  for (const g of free) {
    if (m.motifs[g.id] && rng.chance(rate)) { // the motif as a whole
      const first = g.start + (g.id === 'keys' ? 1 : 0), count = g.id === 'keys' ? 3 : 4;
      turnMotif(v, first, count, rng, m.motifs[g.id]);
      n++;
    }
    for (let i = 0; i < g.codons; i++) if (rng.chance(rate)) { change(g, i); n++; }
  }
  if (!n || toDna(v) === org.dna) { const g = rng.pick(free); change(g, rng.int(0, g.codons - 1)); }
  return make({ tables: org.tables, dna: toDna(v), mood: org.mood, set: org.set, key: org.key, mode: org.mode, locks, parents: [org.id], born: opts.born });
}
/** Musical mutations of a motif (THEORY rule 38): upside down, backwards, rotated, smoothed, or another shape. */
function turnMotif(v, first, count, rng, names) {
  const w = v.slice(first, first + count), moves = MOVES.map((x, i) => [x, i]);
  const find = (x) => moves.find(([y]) => y === x)?.[1] ?? 0;
  switch (rng.pick(['invert', 'reverse', 'rotate', 'smooth', 'new'])) {
    case 'invert': w.forEach((c, i) => { const x = MOVES[c >> 3]; if (i && x !== null) w[i] = find(x === 3 ? -2 : -x || 0) * 8 + (c & 7); }); break;
    case 'reverse': { const lens = w.map((c) => c & 7).reverse(); w.forEach((c, i) => { w[i] = (c & 56) | lens[i]; }); break; }
    case 'rotate': w.push(w.shift()); break;
    case 'smooth': w.forEach((c, i) => { const x = MOVES[c >> 3]; if (i && x !== null && Math.abs(x) > 1) w[i] = find(Math.sign(x)) * 8 + (c & 7); }); break;
    default: spellMotif(rng.pick(names), rng).notes.forEach((c, i) => { if (c !== null) w[i] = c; });
  }
  w.forEach((c, i) => { v[first + i] = c; });
}

/** A child of two: whole genes from one or the other, sometimes crossing over inside a gene. Locked genes are a's. */
function breed(a, b, opts = {}) {
  const rng = rngOf(opts);
  const locks = opts.locks || a.locks || [];
  const va = values(a.dna), vb = values(b.dna), v = va.slice();
  let fromB = 0, freeCodons = 0;
  for (const g of GENES) {
    if (isLocked(locks, g.id)) continue;
    freeCodons += g.codons;
    const first = rng.chance(0.5), cut = rng.chance(0.35) ? rng.int(1, g.codons - 1) : g.codons;
    for (let i = 0; i < g.codons; i++) if ((i < cut) === first) { v[g.start + i] = vb[g.start + i]; fromB++; }
  }
  // both parents must show: if one gave everything, hand a gene over
  const free = GENES.filter((g) => !isLocked(locks, g.id));
  if (free.length > 1 && (fromB === 0 || fromB === freeCodons)) {
    const g = rng.pick(free), src = fromB === 0 ? vb : va;
    for (let i = 0; i < g.codons; i++) v[g.start + i] = src[g.start + i];
  }
  return make({ tables: a.tables, dna: toDna(v), mood: a.mood, set: a.set, key: a.key, mode: a.mode, locks, parents: [a.id, b.id], born: opts.born });
}

/** How differently two strands sound, 0 (the same) to 1: codons that differ, with the genes one hears first counting more. */
const WEIGHT = { harmony: 3, bells: 3, time: 1.5, pad: 1.5, keys: 1.5, drone: 1, space: 0.8 };
function distance(a, b) {
  const va = values(a.dna), vb = values(b.dna);
  let s = 0, t = 0;
  for (const g of GENES) for (let i = 0; i < g.codons; i++) {
    const x = va[g.start + i], y = vb[g.start + i];
    t += WEIGHT[g.id];
    if (x !== y) s += WEIGHT[g.id] * (0.5 + 0.5 * Math.min(1, Math.abs(x - y) / 16));
  }
  return s / t;
}

/** `n` children that differ clearly from the parent and from each other (the most spread-out of many tries). */
function litter(org, n = 6, opts = {}) {
  const rng = rngOf(opts);
  const count = clamp(Math.round(n), 1, 12);
  const pool = [];
  for (let i = 0; i < count * 6; i++) pool.push(mutate(org, { rate: 0.2 + 0.5 * (i / (count * 6)), locks: opts.locks, rng, born: opts.born }));
  const out = [];
  // children differ in at least two genes from each other (THEORY rule 39), when that many are free
  const free = GENES.filter((g) => !isLocked(opts.locks || org.locks || [], g.id)).length;
  const genesApart = (a, b) => GENES.filter((g) => geneValues(a.dna, g.id).join() !== geneValues(b.dna, g.id).join()).length;
  const apart = (a, b) => (genesApart(a, b) >= Math.min(2, free) ? distance(a, b) : 0);
  while (out.length < count && pool.length) {
    let best = 0, score = -1;
    pool.forEach((c, i) => { const s = Math.min(distance(c, org) * 1.5, ...out.map((o) => apart(o, c))); if (s > score) { score = s; best = i; } });
    const [c] = pool.splice(best, 1);
    if (!out.some((o) => o.id === c.id)) out.push(c);
  }
  return out;
}

/** A word or a name as DNA: the same text always gives the same strand, in the mood's style. */
function fromText(text, mood, opts = {}) {
  const m = MOODS[mood] || MOODS[MOOD_IDS[0]];
  const t = String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 64);
  const seed = hash(t || m.id);
  const name = String(text ?? '').replace(/[\p{C}<>]/gu, '').trim().slice(0, 24);
  return random(m.id, { ...opts, rng: undefined, seed, name: name || undefined });
}

/** One codon set by hand (value 0–63). */
function setCodon(org, id, i, value, opts = {}) {
  const g = gene(id);
  if (!g || !Number.isInteger(i) || i < 0 || i >= g.codons || !Number.isFinite(value)) return org;
  const v = values(org.dna);
  if (v[g.start + i] === clean(value)) return org;
  v[g.start + i] = clean(value);
  return make({ tables: org.tables, dna: toDna(v), mood: org.mood, set: org.set, key: org.key, mode: org.mode, locks: org.locks, parents: [org.id], name: org.name, born: opts.born });
}

/** An organism from storage or a message, made safe; null if it isn't one. */
function sanitize(o) {
  if (!o || typeof o !== 'object' || !isDna(o.dna) || !MOODS[o.mood]) return null;
  const str = (x, n) => (typeof x === 'string' ? x.replace(/[\p{C}<>]/gu, '').slice(0, n) : '');
  const k = parseKey(o.key);
  const h = MOODS[o.mood].home;
  return { v: 1, tables: Number.isInteger(o.tables) && o.tables >= 1 && o.tables <= TABLES ? o.tables : 1, id: /^[a-z0-9]{1,24}$/i.test(o.id) ? o.id : `o${hash(o.dna).toString(36)}`, name: str(o.name, 24) || nameFor(o.dna), mood: o.mood,
    key: PC_NAMES[k ? k.tonic : h.tonic], mode: o.mode === 'minor' || o.mode === 'major' ? o.mode : h.mode, dna: o.dna, ...(setOf(o.mood, o.set) ? { set: o.set } : {}),
    locks: Array.isArray(o.locks) ? GENE_IDS.filter((g) => o.locks.includes(g)) : [],
    parents: Array.isArray(o.parents) ? o.parents.filter((p) => typeof p === 'string').slice(0, 2).map((p) => str(p, 24)) : [],
    born: Number.isFinite(o.born) ? o.born : 0, kept: o.kept === true };
}

return { LETTERS, GENES, GENE_IDS, CODONS, DNA_LENGTH, CODON_ROLES, codonLetters, codonValue, isDna, toDna, values, geneValues, withGenes, organismKey, organismKeyName, decode, planChords, planShape, describe, seedOf, newSeed, nameFor, setOf, asPiece, canSpell, spellMotif, styleStrand, random, home, mutate, breed, distance, litter, fromText, setCodon, sanitize };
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

// ──────────── lib/arc.js ────────────
AmbientLib['arc'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The arc: a mood that goes somewhere (Horizon). In place of a tide of figures over one chord, a written form: stages with their own
// chords, registers and strengths, one theme that comes back wider each time, a dominant that is held back, an arrival, and the way
// down. The form is data (`arc` in moods.js); this file lays it out in a key: every chord with its time, its floor, its bed and its
// strings, voice led from one to the next, and how long each tone holds. Pure.
//
// arc: {
//   theme: base (semitones the theme's first step lies over the tonic of the floor's register)
//   lines: {name: [[chord, beat, step, beats], ...]}   steps of the scale from the tonic (0; 7 = an octave up); four beats to a chord, however long it is
//   stages: [{name, chords: 'degree[b]:colour[@bass step] ...', secs: one a chord, full: [from, to] 0..1, ground: 'none' | 'root' | 'octaves', pad: [voices, low, high], strings: [voices, low, high],
//             line?, octaves?: true (the theme with its octave), double?: true (the strings sing it too), answer?: a line for the bells, soft?: velocity against the mood's, arrival?: true}]
// }

const { chordIn, rubs, scaleOf } = AmbientLib['harmony'];
const { mod12 } = AmbientLib['theory'];

const SPEC = /^([1-7])(b?):([a-z0-9]+)(?:@(-?\d{1,2}))?$/;
function parseChord(w) {
  const m = SPEC.exec(w);
  return m && { deg: Number(m[1]) - 1, over3: m[2] === 'b', colour: m[3], ...(m[4] === undefined ? {} : { bassStep: Number(m[4]) }) };
}
/** A step of the key's scale as a note, step 0 at `tonic`. */
function stepNote(tonic, scale, step) { const k = Math.floor(step / 7), i = step - 7 * k; return tonic + 12 * k + mod12(scale[i] - scale[0]); }

const least = (low) => (low < 50 ? 7 : low < 57 ? 5 : 3);
/** `n` tones of a chord from lo to hi: evenly spread, its third heard once, moving as little as possible from `prev`. */
function spread(chord, n, lo, hi, prev = null, others = []) {
  const third = chord.pcs.find((pc) => [3, 4].includes(mod12(pc - chord.root))), pool = [];
  for (let x = lo; x <= hi; x++) if (chord.pcs.includes(mod12(x)) && !others.some((y) => rubs(x, y))) pool.push(x);
  let best = null;
  const walk = (from, v) => {
    if (v.length === n) {
      const thirds = v.filter((x) => mod12(x) === third).length + others.filter((x) => mod12(x) === third).length, plain = v.filter((x) => mod12(x - chord.root) === 0 || mod12(x - chord.root) === 7).length;
      let c = (n > 2 && third !== undefined && !thirds ? 40 : 0) + Math.max(0, thirds - 1) * 3 - plain * 0.6 + new Set([0, 7].filter((i) => !v.some((x) => mod12(x - chord.root) === i))).size * 1.5;
      if (!others.length && !v.some((x) => mod12(x) === chord.root)) c += 40; // nobody else has the root
      c += chord.pcs.filter((pc) => ![0, 7].includes(mod12(pc - chord.root)) && pc !== third && !v.some((x) => mod12(x) === pc)).length * 7; // its colour is heard
      const ideal = (hi - lo) / Math.max(1, n);
      v.forEach((x, i) => { c += Math.abs(x - (lo + ideal * (i + 0.5))) * 0.22 + (others.includes(x) ? 2 : 0) + (i && x - v[i - 1] > 12 ? 2 : 0); });
      if (prev && prev.length) for (const x of v) c += Math.min(...prev.map((y) => Math.abs(x - y))) * 0.55;
      if (!best || c < best.c) best = { c, v: [...v] };
      return;
    }
    for (let i = from; i < pool.length; i++) if (!v.length || pool[i] - v.at(-1) >= least(v.at(-1))) walk(i + 1, [...v, pool[i]]);
  };
  walk(0, []);
  return best ? best.v : n > 1 ? spread(chord, n - 1, lo, hi, prev, others) : [];
}

/**
 * One arc in a key, from time 0.
 * @returns {{items: object[], secs: number, arrival: number, over: number}} items: chords (harmony.js chordIn) with at, end, stage, ground, pad, strings, full: [from, to];
 *   enter, until: when each of its tones ('ground 44') comes in and is let go
 */
function layArc(arc, key, rng, floor, before = null) {
  const scale = scaleOf(key), items = [];
  // the tonic nearest to the middle of the floor's register: bass steps count from it
  const mid = (floor[0] + floor[1]) / 2, tonic = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((o) => 12 * o + key.tonic).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
  let t = 0, prev = before;
  const pace = rng.range(0.96, 1.05);
  for (const s of arc.stages) {
    const words = s.chords.split(' '), total = s.secs.reduce((a, b) => a + b, 0);
    let done = 0;
    words.forEach((w, k) => {
      const spec = parseChord(w), c = chordIn(key, { ...spec, slot: null }), secs = s.secs[k] * pace * rng.range(0.98, 1.02);
      const near = [-7, 0].flatMap((o) => (spec.over3 ? [spec.deg + 2 + o] : [spec.deg + o])).sort((a, b) => Math.abs(a + 1.5) - Math.abs(b + 1.5))[0]; // the bass near the tonic, rather under it
      const step = spec.bassStep ?? near, bass = stepNote(tonic, scale, step);
      if (mod12(bass) !== c.bass) { c.bass = mod12(bass); c.name = `${c.name.split('/')[0]}${c.bass === c.root ? '' : `/${chordIn(key, { deg: ((step % 7) + 7) % 7, colour: '5' }).name.replace(/5$/, '')}`}`; }
      const ground = s.ground === 'none' ? [] : s.ground === 'octaves' && bass - 12 >= 28 ? [bass - 12, bass] : [bass];
      const pad = spread(c, s.pad[0], s.pad[1], s.pad[2], prev?.pad, ground), strings = s.strings?.[0] ? spread(c, s.strings[0], s.strings[1], s.strings[2], prev?.strings, [...ground, ...pad]) : [];
      const x = (d) => s.full[0] + ((s.full[1] - s.full[0]) * d) / total;
      const item = { ...c, bassNote: bass, stage: s, k, at: t, end: t + secs, ground, pad, strings, full: [x(done), x(done + s.secs[k])] };
      done += s.secs[k];
      t += secs;
      items.push(item);
      prev = item;
    });
  }
  // the hand-overs, from the floor up, one voice after another: when each tone comes (`enter`) and until when it holds (`until`)
  const tones = (it) => (it ? ['ground', 'pad', 'strings'].flatMap((l) => it[l].map((n) => `${l} ${n}`)) : []), pitch = (x) => Number(x.split(' ')[1]) - (x.startsWith('ground') ? 40 : 0);
  items.forEach((it) => { it.enter = new Map(); it.until = new Map(); });
  for (let i = 0; i <= items.length; i++) {
    const old = tones(items[i - 1] || before), now = tones(items[i]), T = items[i] ? items[i].at : t, len = items[i] ? items[i].end - items[i].at : 12;
    const out = old.filter((x) => !now.includes(x)).sort((a, b) => pitch(a) - pitch(b)), fresh = now.filter((x) => !old.includes(x)).sort((a, b) => pitch(a) - pitch(b)), n = Math.max(out.length, fresh.length, 1), step = Math.min(0.42, (len * 0.3) / n);
    // tones a half step apart don't sound together: the old one makes way first
    const rub = (x, list) => list.some((y) => rubs(Number(x.split(' ')[1]), Number(y.split(' ')[1])));
    fresh.forEach((x, k) => items[i].enter.set(x, rub(x, out) ? T - 0.45 : T + k * step - 0.9));
    out.forEach((x, k) => { for (let j = i - 1; j >= 0 && tones(items[j]).includes(x); j--) items[j].until.set(x, rub(x, fresh) ? T - 0.3 : T + k * step + 0.3); });
  }
  const first = items.findIndex((x) => x.stage.arrival), last = items.findLastIndex((x) => x.stage.arrival);
  return { items, secs: t, tonic, scale, arrival: first < 0 ? t : items[first].at, over: last < 0 ? t : items[last].end };
}

/** What is sung on a chord: [{at, note, secs, step}] from its line, `up` octaves higher. */
function sung(arc, item, name, base, scale, up = 0) {
  const beat = (item.end - item.at) / 4;
  return (arc.lines[name] || []).filter(([c]) => c === item.k).map(([, b, step, beats]) => ({ at: b * beat, note: stepNote(base + 12 * up, scale, step), secs: beats * beat, step }));
}

return { parseChord, stepNote, spread, layArc, sung };
})();

// ──────────── lib/moodshape.js ────────────
AmbientLib['moodshape'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The shape of a mood file (FORMAT.md): every value that makes a mood, with its place, unit, limits, default and the words it has in
// the readable view. One description for everything: moodfile.js checks JSON with it, moodtext.js writes and reads Markdown with it,
// tools/export-moods.mjs makes the JSON Schema from it. Data only.

const { MOODS } = AmbientLib['moods'];
const { parseKey, PC_NAMES } = AmbientLib['theory'];
const { COLOUR_TONES, LINE_SCALES, MOTIFS, STYLES } = AmbientLib['tables'];

const FORMAT = 'ambient-mood';
const VERSION = 1;
/** The rules by which the engine plays (engine.js, melody.js, legato.js, guests.js): a saved performance repeats note for note under the same number. */
const RULES = 1;

// ── kinds of value ──
// num: {t, min, max, unit, dp (decimals kept), def}; label: its name in the readable view; opt: may be left out
const num = (label, min, max, def, unit = '', dp = 3) => ({ t: 'num', label, min, max, def, unit, dp });
const int = (label, min, max, def, unit = '') => num(label, min, max, def, unit, 0);
const span = (label, min, max, def, unit = '', dp = 3) => ({ t: 'span', label, min, max, def, unit, dp }); // from, to
const notes = (label, def) => ({ t: 'notes', label, def });                 // two note names, low to high
const yes = (label, def = false) => ({ t: 'yes', label, def });
const one = (label, of, def) => ({ t: 'one', label, of, def });
const text = (label, max, def = '') => ({ t: 'text', label, max, def });
const list = (label, of, max, def = [], x = {}) => ({ t: 'list', label, of, max, def, ...x });
const obj = (fields, x = {}) => ({ t: 'obj', fields, ...x });
const opt = (s) => ({ ...s, opt: true });
const top = (s) => ({ ...s, top: true });                                   // shown at the head of the readable view

// ── names ──
/** The engine's layer ↔ the role a person reads. Their order is the order in which a file lists them if nothing else says. */
const ROLES = Object.freeze({ bed: 'pad', sparkle: 'bells', answer: 'keys', ground: 'drone', air: 'air', voice: 'line', under: 'shade', gestures: 'gesture', 'dark voice': 'dark', depth: 'low', drums: 'strike', glint: 'steel', sweeps: 'sweep', cries: 'cry', doubling: 'double' });
const ROLE_OF = Object.freeze(Object.fromEntries(Object.entries(ROLES).map(([r, l]) => [l, r])));
/** What a file that says nothing about them gets: any sound of a fitting kind. ('empty' leaves one out.) */
const USUAL = Object.freeze({ bed: 'pad', sparkle: 'bells', answer: 'piano', ground: 'drone', voice: 'piano' });
const ROLE_JOB = Object.freeze({ bed: 'middle, endless: the piece itself', under: 'a second colour under the bed', ground: 'low, long: the floor', air: 'high, long: light above the bed', voice: 'middle, phrases: the lead', 'dark voice': 'the lead when the tide is low', gestures: 'recorded ends of a breath',
  answer: 'another colour, phrases: replies', sparkle: 'high, short: rare points of light', depth: 'low, short: rare weight', drums: 'far drums', glint: 'a rare bright stroke', sweeps: 'rare runs', cries: 'very rare, far away', doubling: 'sings the theme along' });
/** Which roles may speak only now and then, each alone (guests.js). */
const GUESTS = Object.freeze(['depth', 'drums', 'glint', 'sweeps', 'cries']);
/** Rig's words for kinds of instruments (song topic, SONGMAKE.md). */
const KINDS = Object.freeze(['piano', 'keys', 'organ', 'pad', 'synth', 'lead', 'bells', 'guitar', 'bass', 'strings', 'choir', 'drone', 'wind', 'plucked', 'percussion', 'other']);
const MANNERS = Object.freeze(['drops', 'motif', 'pulse', 'lofi', 'glow', 'air', 'dark', 'deep']);
const DAYS = ['rise', 'crest', 'fall', 'rest'];

/** Distances a place may have in words (metres for Rig: 2.5, 6, 16, 45). */
const FAR = Object.freeze(['near', 'middle', 'far', 'horizon']);
/** Where a sound comes from, for Rig's Surround: around, one place (which may move), or places that its tones or its phrases take in turn. */
const WHERE = Object.freeze({ az: num('', -180, 180, 0, '', 0), el: num('', -30, 75, 0, '', 0), metres: num('', 2, 60, 6, '', 1), width: num('', 0, 120, 16, '', 0), secs: num('', 1, 120, 30, 's', 0), places: 16 });

/** One wish for an instrument: the exact one by id or name, or any of a kind. */
const WISH = obj({ id: opt(text('id', 80)), name: opt(text('name', 80)), kind: opt(one('kind', KINDS, 'other')), pack: opt(text('pack', 60)) });
/** A recording that sits on one key: which key, how long it is, the pitch classes it holds, one still farther away that may follow, the only key it fits. */
const RECORDING = obj({ on: { t: 'note', def: 'C3' }, seconds: num('', 0.1, 60, 3, 's'), holds: opt(list('', { t: 'pc' }, 12)), then: opt({ t: 'note', def: 'C3' }), inKey: opt({ t: 'key', def: 'D minor' }) });
const BAND = obj({ on: yes(''), type: one('', ['peak', 'lowShelf', 'highShelf', 'lowshelf', 'highshelf', 'notch', 'lowpass', 'highpass'], 'peak'), hz: int('', 20, 20000, 1000, 'Hz'), db: num('', -24, 24, 0), q: num('', 0.1, 18, 0.9) });

/** A place of the song, in the words, units and limits of Rig's own call for making songs (SONGMAKE.md). What is optional has Rig's default. */
const SOUND = obj({
  level: num('level', 0, 2, 0.8, 'dB'), pan: num('pan', -1, 1, 0, 'pan'), width: num('width', 0, 1.5, 1, '%'), octave: int('octave', -2, 2, 0), transpose: opt(int('transpose', -12, 12, 0)),
  range: opt(list('keys', int('', 0, 127, 0), 2, [0, 127], { exact: 2 })), velocity: opt(one('velocity curve', ['soft', 'normal', 'hard', 'fixed'], 'normal')), fixedVelocity: opt(int('fixed velocity', 1, 127, 100)),
  mono: opt(one('mono', ['off', 'lowest', 'highest'], 'off')), sustain: opt(yes('pedal', true)), attack: opt(num('attack', 0, 8, 0, 's')), release: num('release', 0.05, 8, 4, 's'),
  sends: obj({ reverb: num('room', 0, 1, 0.3, '%'), delay: num('echo', 0, 1, 0, '%'), chorus: num('chorus', 0, 1, 0, '%') }),
  eq: obj({ cutHz: int('low cut', 20, 20000, 20, 'Hz'), hiCutHz: int('high cut', 20, 20000, 20000, 'Hz'), low: opt(num('lows', -24, 24, 0)), high: opt(num('highs', -24, 24, 0)),
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`b${n}`, opt({ ...BAND, t: 'band', label: `eq ${n}` })])) }),
});
/** How a role plays. Not every role reads every line: FORMAT.md says which. */
const PLAYS = obj({
  range: opt(notes('plays', ['C4', 'C5'])), velocity: opt(int('velocity', 1, 90, 54)), arrives: opt(num('arrives after', 0, 8, 0.5, 's')), fadeIn: opt(num('fade in', 0, 10, 2.4, 's')), fadeCounts: opt(num('of which counts', 0, 10, 2.4, 's')),
  touch: opt(list('touch', num('', 0, 127, 1), 2, [1.8, 58], { exact: 2, words: ['times', 'around'] })), opens: opt(one('opens', ['in rests', 'always', 'never'], 'in rests')), overlaps: opt(yes('held and overlapping')), silent: opt(yes('silent')),
  breath: opt(span('one breath', 0.5, 20, [2.8, 6.5], 's')), silence: opt(span('then silence', 0, 120, [3, 9], 's')), under: opt(num('when the tide is under', 0, 1, 0.4, '%')), often: opt(num('how often', 0, 1, 0.3, '%')),
  every: opt(int('about every', 5, 36000, 300, 's')), when: opt(list('when', { t: 'one', of: DAYS, def: 'rise' }, 4)), atTurns: opt(yes('where the tide turns')), seconds: opt(num('rings', 0.1, 60, 5, 's')), busy: opt(num('stays alone for', 0, 60, 4, 's')),
  room: opt(list('quiet before and after', num('', 0, 60, 2.5, 's'), 2, [2.5, 3], { exact: 2, words: ['s before', 's after'] })), anyTone: opt(yes('any tone that agrees')),
  recordings: opt(list('recording', { ...RECORDING, t: 'recording' }, 32, [], { each: true })),
});
const ROLE = obj({ role: one('', Object.keys(ROLES), 'bed'), set: opt(text('in the set', 24)), empty: opt(text('empty because', 200)), places: list('place', int('', 1, 16, 1), 2, []), instrument: list('', { ...WISH, t: 'wish' }, 8, []), sound: opt(SOUND), plays: PLAYS, where: opt({ t: 'where', label: 'where' }) });

/** A recording under the music. */
const BED = { t: 'bed', fields: { id: { t: 'id', def: 'rain-leaves' }, level: num('', 0, 2, 1, '%'), where: opt({ t: 'where', label: 'where' }) } };

/** A tune: [chord of the stage from 0, beat of 4, step of the scale from the key note, beats]. */
const TUNE = { t: 'tune', fields: { name: text('', 24, 'theme'), notes: list('', { t: 'tuneNote' }, 64) } };
/** A stretch of the arc. */
const STAGE = { t: 'stage', fields: { name: text('', 24, 'stage'), chords: { t: 'chords', max: 16 }, seconds: list('', num('', 1, 120, 10), 16, [10]), full: { ...span('', 0, 1, [0, 1], '%'), free: true }, ground: one('', ['none', 'root', 'octaves'], 'root'), bed: list('', int('', 0, 127, 4), 3, [4, 55, 76], { exact: 3 }), strings: opt(list('', int('', 0, 127, 2), 3, [2, 62, 76], { exact: 3 })),
  sings: opt(text('', 24)), answers: opt(text('', 24)), octaves: opt(yes('')), doubled: opt(yes('')), arrival: opt(yes('')), strength: opt(num('', 0.3, 1.5, 1, 'times')) } };
const gap = (label, def) => obj({ from: num(`${label} begins at`, 0, 1, def[0], '%'), breath: num(`${label} pauses`, 0.05, 5, def[1], 'times'), rests: yes(`${label} goes on in rests`, def[2]) });
const CODONS = { t: 'codons', of: 64 };
const genes = (label, id, n) => list(label, CODONS, n, MOODS.night.alleles[id], { exact: n });

/** The whole file. */
const MOOD = obj({
  format: { t: 'const', is: FORMAT }, version: { t: 'const', is: VERSION }, rules: int('rules', 1, 1000, RULES), tables: int('tables', 1, 1000, 1),
  id: { t: 'id', label: 'id', def: 'mood' }, name: text('', 24, 'A mood'), about: text('', 600),
  play: obj({ busy: top(num('busy', 0, 1.5, 0.75, '%')), melody: top(one('melody', ['off', 'now', 'more'], 'now')) }), // what the controls are set to when someone chooses it
  harmony: obj({
    key: top({ t: 'pc', label: '', def: 'C' }), mode: top(one('', ['major', 'minor'], 'major')), movement: top(one('chords', ['one', 'slow', 'moving'], 'one')),
    style: one('style of harmony', Object.keys(STYLES), 'ambient'), homeColour: opt(one('home chord colour', Object.keys(COLOUR_TONES), 'm9')), darkens: opt(yes('the fifth darkens now and then')),
    scales: opt(list('scales of the voice', { t: 'one', of: Object.keys(LINE_SCALES), def: 'open' }, 4, [], { exact: 4 })), bassRange: notes('bass', ['F2', 'E3']), chordSeconds: span('one period', 2, 120, [18, 24], 's'), pulseSeconds: span('pulse', 0.2, 6, [0.9, 1.3], 's'),
    barBeats: opt(int('beats in a chord come in', 2, 16, 8)), swing: opt(num('swing', 0, 0.4, 0.1, '%')), loops: list('loop', { t: 'loop', max: 120 }, 12, ['1:add9 4:add9 6:m7 4:maj9 1:add9 4:add9 6:m7 4:maj9'], { each: true }),
  }, { title: 'Harmony' }),
  // a written form instead of the tide (arc.js): tunes, and the stages they are in
  arc: opt(obj({ base: int('the first step of a tune lies over the floor by', 0, 36, 12), tunes: list('tune', TUNE, 12, [], { each: true }), stages: list('stage', STAGE, 12, [], { each: true }) }, { title: 'The arc' })),
  form: obj({
    manner: one('manner', MANNERS, 'motif'), fadeIn: num('comes in over', 0, 60, 10, 's'), looseness: num('looseness of the hands', 0, 0.2, 0.02, 's'),
    tide: obj({ pace: num('waves last', 0.2, 10, 1, 'times'), big: span('a big wave', 10, 1200, [125, 200], 's'), small: span('a small wave', 10, 1200, [74, 100], 's'), smallChance: num('a small one after a big one', 0, 1, 0.4, '%'), bigHeight: span('height of a big one', 0, 1, [0.86, 1], '%'), smallHeight: span('height of a small one', 0, 1, [0.5, 0.66], '%'),
      risen: span('it has risen after', 0.05, 0.9, [0.5, 0.56], '%'), crest: span('it stays full for', 0, 0.5, [0.07, 0.12], '%'), bend: span('bend of the rise', 0.2, 4, [0.85, 1.25]), rest: span('rests', 0, 300, [7, 16], 's') }),
    swell: obj({ level: span('swells', 0.1, 2, [0.8, 1.27], 'dB'), tone: span('opens', 100, 20000, [1500, 6500], 'Hz', 0) }),
  }, { title: 'Tide' }),
  melody: obj({ hands: one('hands', ['piano', 'mallet'], 'mallet'), answeredBy: one('answered by', ['answer', 'sparkle'], 'answer'), gaps: num('gaps', 0.1, 20, 1, 'times'), from: num('begins when the tide is at', 0, 1, 0, '%'), longest: int('longest line', 2, 9, 9, 'notes'), slower: num('slower', 0.3, 5, 1, 'times'),
    now: gap('melody now', [0.17, 1, false]), more: gap('melody more', [0.1, 0.6, true]) }, { title: 'Melody' }),
  quiet: obj({ figures: one('small figures', ['now and then', 'with the chords'], 'now and then'), figureEvery: num('one about every', 1, 600, 20, 's'), echoes: num('echoes', 0, 3, 1, 'times'), light: num('one voice comes forward', 0, 3, 1, 'times'), leaning: num('a tone leans aside', 0, 3, 1, 'times'), memory: num('something comes back', 0, 3, 1, 'times'), murmur: num('murmur when busy', 0, 3, 1, 'times') }, { title: 'The quiet between' }),
  percussion: obj({ amount: top(one('percussion', ['off', 'little', 'more'], 'off')), little: num('strength of a little', 0, 10, 1, 'times'), more: num('strength of more', 0, 10, 2.2, 'times') }, { title: 'Percussion' }),
  weather: obj({ beds: top(list('weather', BED, 2, [], { each: true })), events: opt(list('weather event', BED, 24, [], { each: true })), level: num('beds play at', 0, 1, 0.8, '%'), breath: span('beds swell', 0, 1.5, [0.9, 1.1], '%'), fadeIn: num('beds fade in over', 0, 60, 7, 's'), fadeOut: num('beds fade out over', 0, 60, 6, 's'), room: num('beds in the room', 0, 1, 0.05, '%'),
    apart: int('events at least apart', 5, 7200, 80, 's'), every: int('an event about every', 5, 36000, 210, 's'), loud: span('events beside the bed', 0, 1, [0.22, 0.42], '%'), answers: num('the music answers', 0, 1, 0.75, '%') }, { title: 'Weather' }),
  volume: { ...num('volume', 0, 2, 0.63, 'dB'), top: true },
  fx: obj({
    reverb: obj({ size: num('room size', 0, 1, 0.85, '%'), damp: num('room damping', 0, 1, 0.5, '%'), predelay: num('room begins after', 0, 0.5, 0.045, 's'), level: num('room level', 0, 2, 1, 'dB'), lowCut: int('room low cut', 20, 2000, 250, 'Hz'), highCut: int('room high cut', 500, 20000, 5500, 'Hz') }),
    delay: obj({ time: num('echo time', 0.02, 3, 0.8, 's'), feedback: num('echo feedback', 0, 0.95, 0.38, '%'), pingpong: yes('echo side to side', true), tone: num('echo tone', 0, 1, 0.26, '%'), sync: text('echo sync', 8, 'off'), level: num('echo level', 0, 2, 0.7, 'dB') }),
    chorus: obj({ rate: num('chorus rate', 0.01, 10, 0.25), depth: num('chorus depth', 0, 1, 0.45, '%'), level: num('chorus level', 0, 2, 0.9, 'dB') }),
    lofi: obj({ amount: num('tape', 0, 1, 0, '%'), wow: num('tape wow', 0, 1, 0.5, '%'), flutter: num('tape flutter', 0, 1, 0.5, '%'), crackle: num('tape crackle', 0, 1, 0.3, '%'), bits: num('tape bits', 0, 1, 0.5, '%'), tone: num('tape tone', 0, 1, 0.5, '%'), saturation: num('tape saturation', 0, 1, 0.5, '%') }),
  }, { title: 'Room and echo' }),
  sets: list('set', { t: 'set', fields: { id: { t: 'id', def: 'set' }, label: text('', 24, 'Sounds') } }, 6, [], { each: true }),
  roles: list('', ROLE, 24, []),
  newPieces: obj({ motifs: obj({ sparkle: list('shapes of the sparkle', { t: 'one', of: Object.keys(MOTIFS), def: 'arch' }, 12, ['two-note answer']), answer: list('shapes of the answer', { t: 'one', of: Object.keys(MOTIFS), def: 'third below' }, 12, ['third below']) }),
    strand: obj({ time: genes('choices for the time', 'time', 3), pad: genes('choices for the bed', 'pad', 4), bells: genes('choices for the sparkle', 'bells', 6), keys: genes('choices for the answer', 'keys', 5), drone: genes('choices for the ground', 'drone', 2), space: genes('choices for the space', 'space', 4) }) }, { title: 'What New and Mutate choose from' }),
  piece: obj({ name: text('piece', 24), strand: { t: 'strand', label: 'strand' }, tables: int('its tables', 1, 1000, 1), key: { t: 'pc', label: '', def: 'C' }, mode: one('', ['major', 'minor'], 'major'), set: opt(text('its sounds', 24)),
    seed: opt(int('seed', 0, 4294967295, 1)), settings: opt(obj({ rules: int('played by rules', 1, 1000, RULES), sounding: { t: 'key', label: 'it sounded in', def: 'C major' }, chords: one('its chords', ['one', 'slow', 'moving'], 'one'), melody: one('its melody', ['off', 'now', 'more'], 'now'), percussion: one('its percussion', ['off', 'little', 'more'], 'off'),
      busy: num('its busy', 0, 1.5, 0.75, '%'), pad: num('bed amount', 0, 1.5, 1, '%'), bells: num('sparkle amount', 0, 1.5, 1, '%'), keys: num('answer amount', 0, 1.5, 1, '%'), drone: num('ground amount', 0, 1.5, 1, '%'), rain: yes('real rain under it'), fades: yes('soft starts', true) })) }, { title: 'This piece' }),
});

// ── small spellings ──
const noteName = (n) => `${PC_NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
/** 'D4', 'F#3', 'Bb2' → a MIDI note, or null. */
function noteNumber(s) {
  const m = /^\s*([A-Ga-g])\s*([#♯b♭]?)\s*(-?\d)\s*$/u.exec(typeof s === 'string' ? s : '');
  const k = m && parseKey(m[1] + m[2]);
  if (!k) return null;
  let n = (Number(m[3]) + 1) * 12 + k.tonic;
  if (/[b♭]/u.test(m[2]) && /c/i.test(m[1])) n -= 12; else if (/[#♯]/u.test(m[2]) && /b/i.test(m[1])) n += 12; // Cb4 is B3, B#3 is C4
  return n >= 0 && n <= 127 ? n : null;
}

return { FORMAT, VERSION, RULES, ROLES, ROLE_OF, USUAL, ROLE_JOB, GUESTS, KINDS, MANNERS, FAR, WHERE, WISH, RECORDING, SOUND, PLAYS, ROLE, MOOD, noteName, noteNumber };
})();

// ──────────── lib/where.js ────────────
AmbientLib['where'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Where each sound sits around the listener, for Rig's Surround (degrees: 0 in front, 90 right, 180 behind, -90 left; `el` up; `dist` near, middle, far,
// horizon or metres; `width` between its own left and right). A mood's file carries it as `where`. Rigs without Surround ignore it. Data only.

const at = (az, o = {}) => Object.freeze({ az, ...o });
/** The bed is all around: each tone keeps a place of its own, the lowest in front. */
const ROUND = Object.freeze({ each: 'tone', at: Object.freeze([at(0, { width: 120 }), at(-62), at(62), at(-100), at(115), at(-140), at(140), at(180)]) });
/** The usual staging, by engine layer. */
const STAGE = Object.freeze({
  drone: at(0), pad: ROUND, shade: at(180, { dist: 'far', width: 60 }), air: Object.freeze({ each: 'tone', at: Object.freeze([at(-45, { el: 52 }), at(45, { el: 52 }), at(-120, { el: 45 }), at(120, { el: 45 })]) }),
  line: at(18, { el: 4, width: 14 }), gesture: at(18, { el: 4, width: 14 }), dark: at(-24, { dist: 'far', width: 14 }), double: at(0, { width: 90 }), keys: at(-62, { el: 2, width: 18 }),
  bells: Object.freeze({ each: 'phrase', at: Object.freeze([at(48, { el: 40, dist: 'far' }), at(-112, { el: 28, dist: 'far' }), at(95, { el: 32, dist: 'far' }), at(-150, { el: 20, dist: 'far' })]) }),
  low: at(-35), strike: at(148, { dist: 'horizon' }), steel: at(78, { el: 12, dist: 'far' }), sweep: at(-100, { el: 5, dist: 'far' }), cry: at(118, { dist: 'horizon' }), chime: at(-78, { el: 14, dist: 'far' }),
});
const OWN = Object.freeze({
  rain: { line: at(16, { el: 4, width: 14 }), bells: at(-58, { el: 10, width: 18 }) },          // its small bells answer from the left
  lofi: { pad: at(0, { width: 60 }), drone: at(0), air: at(180, { dist: 'far', width: 90 }), line: at(35), keys: at(-40), bells: at(60, { el: 10 }), strike: at(0, { width: 50 }) }, // a small room, in front
  horizon: { shade: ROUND, bells: at(-50, { el: 6, dist: 'far' }), line: at(0, { width: 40 }) }, // the strings open all around; the theme is ahead of you
});
const whereOf = (mood, layer) => OWN[mood]?.[layer] || STAGE[layer] || null;

return { whereOf };
})();

// ──────────── lib/moodfile.js ────────────
AmbientLib['moodfile'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Mood files (FORMAT.md). The JSON holds everything that makes a mood, and one piece in it:
//
//   readJson(text)          → {file, notes} | {error}      parsed, limited, cleaned; notes say in plain words what was wrong
//   clean(value)            → {file, notes} | {error}      the same from an object: always a whole, valid file
//   moodOf(file)            → what the engine plays (as in moods.js), with the numbers of feel.js
//   pieceOf(file)           → the organism (genome.js)
//   songOf(file)            → {name, song} for Rig's songs.make (SONGMAKE.md)
//   fileOf(mood, sounds, …) → the file of a mood
//
// Text from outside is only ever compared, measured and copied; nothing in it is run, looked up or followed.

const { feelOf, TOUCHED, weatherOf } = AmbientLib['feel'];
const { whereOf } = AmbientLib['where'];
const { parseChord } = AmbientLib['arc'];
const { withMood } = AmbientLib['moods'];
const G = AmbientLib['genome'];
const { AmbientEngine } = AmbientLib['engine'];
const { COLOUR_NAME, STYLES, TABLES } = AmbientLib['tables'];
const { FORMAT, FAR, GUESTS, KINDS, MOOD, noteName, noteNumber, ROLE, ROLE_OF, ROLES, RULES, USUAL, VERSION, WHERE } = AmbientLib['moodshape'];
const { mod12, parseKey, PC_NAMES } = AmbientLib['theory'];
const { pcName } = AmbientLib['harmony'];

const MAX_CHARS = 200_000;
const MAX_NOTES = 40;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const round = (x, dp) => Number(x.toFixed(dp));
/** Text from outside as one plain line. */
const plain = (s, max) => s.replace(/[\p{C}\p{Zl}\p{Zp}<>`]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const quote = (v) => { const s = typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' || v === null ? String(v) : Array.isArray(v) ? 'a list' : 'something else'; return `"${plain(s, 40)}"`; };

/** How far apart two words are (edits), for "Did you mean ...?". */
function apart(a, b) {
  const d = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    d.push([i]);
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); // two letters swapped
    }
  }
  return d[a.length][b.length];
}
/** The word of `words` that was probably meant, or null. */
function meant(word, words) {
  const w = String(word).toLowerCase().slice(0, 40), all = words.map((x) => [x, apart(w, x.toLowerCase())]).sort((a, b) => a[1] - b[1])[0];
  return all && all[1] <= Math.max(1, Math.floor(Math.max(w.length, all[0].length) / 3)) ? all[0] : null;
}
const didYouMean = (word, words) => { const m = meant(word, words); return m ? ` Did you mean "${m}"?` : ''; };

// ── checking ──

/** What a layer has when the file says nothing about it. */
const PLAIN = Object.freeze({ pad: [[56, 74], 54, 0.5], air: [[72, 85], 38, 0.8], bells: [[76, 93], 40, 0], keys: [[52, 69], 38, 0], drone: [[36, 47], 52, 0.4], line: [[60, 79], 54, 0] });
/** What a sound is like when its role is all that is known: levels, room and tone as in the moods that come with it. */
const LIKE = Object.freeze({
  pad: { level: 0.8, release: 7, sends: { reverb: 0.24 }, eq: { cutHz: 190, hiCutHz: 3200 } }, shade: { level: 0.4, release: 7, sends: { reverb: 0.4 }, eq: { cutHz: 160, hiCutHz: 1500 } },
  air: { level: 0.4, release: 7, width: 0.6, sends: { reverb: 0.5 }, eq: { cutHz: 450, hiCutHz: 1800 } }, drone: { level: 0.8, release: 6, width: 0.2, sends: { reverb: 0 }, eq: { cutHz: 35, hiCutHz: 420 } },
  line: { level: 0.35, release: 2.2, pan: 0.04, width: 0.7, sends: { reverb: 0.4, delay: 0.16 }, eq: { cutHz: 120, hiCutHz: 4500 } }, bells: { level: 0.25, release: 5, pan: 0.18, sends: { reverb: 0.5, delay: 0.3 }, eq: { cutHz: 300, hiCutHz: 4000 } },
  keys: { level: 0.3, release: 4.5, pan: -0.15, width: 0.5, sends: { reverb: 0.32, delay: 0.1 }, eq: { cutHz: 110, hiCutHz: 3500 } },
});
const REST = { level: 0.3, release: 5, sends: { reverb: 0.7, delay: 0.15 }, eq: { cutHz: 60, hiCutHz: 3000 } };
/** `v` with what it lacks taken from `d`. */
const fill = (v, d) => { if (!isObj(v)) return v === undefined || v === null ? structuredClone(d) : v; const out = { ...v }; for (const k of Object.keys(d)) out[k] = isObj(d[k]) ? fill(out[k], d[k]) : out[k] ?? structuredClone(d[k]); return out; };
/** A role as someone wrote it, with what they left out. */
function whole(r) {
  if (!isObj(r) || typeof r.role !== 'string' || !own(ROLES, r.role)) return r;
  const l = ROLES[r.role], on = Array.isArray(r.places) && r.places.length > 0, out = { ...r }, plays = isObj(r.plays) ? { ...r.plays } : {};
  if (on) out.sound = fill(r.sound, LIKE[l] || REST);
  if (!r.set) {
    if (own(PLAIN, l)) { const [range, velocity, arrives] = PLAIN[l]; plays.range ??= range.map(noteName); plays.velocity ??= velocity; if (arrives) plays.arrives ??= arrives; }
    if (l === 'air') plays.opens ??= on ? 'in rests' : 'never';
    if (l === 'pad') { plays.fadeIn ??= 2.4; plays.fadeCounts ??= plays.fadeIn; }
    if (['line', 'bells', 'keys'].includes(l)) { plays.fadeIn ??= 0.07; plays.touch ??= [1.8, 58]; }
  }
  return { ...out, plays };
}
const dflt = (s) => {
  if (s.t === 'obj') return Object.fromEntries(Object.entries(s.fields).filter(([, f]) => !f.opt).map(([k, f]) => [k, dflt(f)]));
  if (s.t === 'const') return s.is;
  if (s.t === 'strand') return null;
  return Array.isArray(s.def) ? structuredClone(s.def) : s.def;
};
const range = (s, say) => (say.show ? `from ${say.show(s.min, s)} to ${say.show(s.max, s)}` : `from ${s.min} to ${s.max}`);

/** A value by its shape: cleaned, with everything that had to change noted. `bad` stands for "leave it out". */
const BAD = Symbol('bad');
function check(v, s, at, say) {
  const no = (why) => { say(at, why); return s.opt ? BAD : dflt(s); };
  switch (s.t) {
    case 'const': return s.is;
    case 'num': {
      if (typeof v !== 'number' || !Number.isFinite(v)) return no(`needs a number ${range(s, say)}, not ${quote(v)}`);
      const x = round(Math.min(s.max, Math.max(s.min, v)), s.dp);
      if (Math.abs(x - v) > 0.5 * 10 ** -s.dp + 1e-9) say(at, `goes ${range(s, say)}: ${say.show ? say.show(v, s) : v} became ${say.show ? say.show(x, s) : x}`);
      return x === 0 ? 0 : x;
    }
    case 'span': {
      if (!Array.isArray(v) || v.length !== 2) return no('needs two numbers, from and to');
      const [a, b] = v.map((x) => check(x, { ...s, t: 'num', opt: false, def: s.def[0] }, at, say));
      if (a <= b || s.free) return [a, b]; // free: it may also go down
      say(at, 'was the wrong way round: from the smaller to the larger');
      return [b, a];
    }
    case 'note': { const n = noteNumber(v); return n === null ? no(`needs a note such as D4, not ${quote(v)}`) : noteName(n); }
    case 'notes': {
      const n = Array.isArray(v) && v.length === 2 ? v.map(noteNumber) : [null];
      if (n.includes(null)) return no('needs two notes, such as D4 to A5');
      if (Math.abs(n[1] - n[0]) < 3) return no('needs at least a third between its two notes');
      return n.sort((a, b) => a - b).map(noteName);
    }
    case 'pc': { const k = typeof v === 'string' ? parseKey(v) : null; return k ? PC_NAMES[k.tonic] : no(`needs a note name such as D or Bb, not ${quote(v)}`); }
    case 'key': { const k = typeof v === 'string' ? parseKey(v) : null; return k ? `${PC_NAMES[k.tonic]} ${k.mode}` : no(`needs a key such as D minor, not ${quote(v)}`); }
    case 'yes': return typeof v === 'boolean' ? v : no(`needs yes or no, not ${quote(v)}`);
    case 'one': {
      if (s.of.includes(v)) return v;
      const x = typeof v === 'string' && s.of.find((y) => y.toLowerCase() === v.trim().toLowerCase());
      return x || no(`can't be ${quote(v)}.${typeof v === 'string' ? didYouMean(v, s.of) : ''} It is one of: ${s.of.slice(0, 24).join(', ')}`);
    }
    case 'text': { if (typeof v !== 'string') return no(`needs text, not ${quote(v)}`); const x = plain(v, s.max); if (plain(v, 1e4).length > s.max) say(at, `was longer than ${s.max} letters and was cut`); return x || (s.opt ? BAD : s.def); }
    case 'id': { const x = typeof v === 'string' ? v.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-+|-+$/g, '') : ''; return x || no(`needs a short name, not ${quote(v)}`); }
    case 'strand': { const x = typeof v === 'string' ? v.replace(/\s+/g, '').toUpperCase() : ''; if (G.isDna(x)) return x; say(at, `needs ${G.DNA_LENGTH} letters of A, C, G and T, and has ${x.length > 999 ? 'far too many' : x.length}: the mood's own piece plays instead`); return null; }
    case 'loop': {
      const w = typeof v === 'string' ? v.trim().split(/\s+/) : [];
      const bad = w.slice(0, 9).find((x) => { const m = /^([1-7])(b?):([a-z0-9]{1,6})$/.exec(x); return !m || !own(COLOUR_NAME, m[3]); });
      if (w.length !== 8 || bad) return no(bad ? `has a chord it doesn't know: ${quote(bad)}. One looks like 6:maj7, the step of the key and its colour` : `needs eight chords, and has ${w.length}`);
      return w.join(' ');
    }
    case 'chords': {
      const w = typeof v === 'string' ? v.trim().split(/\s+/).slice(0, 40) : [], bad = w.find((x) => { const c = parseChord(x); return !c || !own(COLOUR_NAME, c.colour); });
      if (!w[0] || bad || w.length > s.max) return no(bad ? `has a chord it doesn't know: ${quote(bad)}. One looks like 5b:maj, or 4:maj@0 for a held floor` : `needs 1 to ${s.max} chords`);
      return w.join(' ');
    }
    case 'tuneNote': {
      if (!Array.isArray(v) || v.length !== 4 || v.some((x) => typeof x !== 'number' || !Number.isFinite(x)) || !Number.isInteger(v[0]) || !Number.isInteger(v[2]) || v[0] < 0 || v[0] > 15 || v[1] < 0 || v[1] >= 4 || Math.abs(v[2]) > 28 || v[3] <= 0 || v[3] > 16) return no('needs four numbers for a note: the chord it is on, the beat (0 to 4), the step of the scale, its beats');
      return v.map((x) => round(x, 3) || 0);
    }
    case 'codons': {
      if (!Array.isArray(v) || !v.length || v.length > s.of || v.some((x) => !Number.isInteger(x) || x < 0 || x > 63)) return no(`needs whole numbers from 0 to 63, at most ${s.of} of them`);
      return [...v];
    }
    case 'where': { const x = cleanWhere(v, at, say); return x || no('needs "around", or a place such as { "az": 18, "dist": "middle" }'); }
    case 'list': {
      if (!Array.isArray(v)) return no('needs a list');
      if (s.exact && v.length !== s.exact) return no(`needs exactly ${s.exact}, and has ${v.length}`);
      if (v.length > s.max) say(at, `takes at most ${s.max}: the rest was left out`);
      const out = v.slice(0, s.max).map((x, i) => check(x, { ...s.of, opt: true }, v.length > 1 ? `${at} ${i + 1}` : at, say)).filter((x) => x !== BAD);
      if (s.exact && out.length !== s.exact) return s.opt ? BAD : dflt(s);
      return out.length ? out : s.opt ? BAD : s.def.length ? dflt(s) : out;
    }
    default: { // obj, and the small things made of fields
      if (!isObj(v)) return no('needs its fields in { }');
      for (const k of Object.keys(v).slice(0, 200)) if (!own(s.fields, k)) say(at, `has a field I don't know, ${quote(k)}.${didYouMean(k, Object.keys(s.fields))}`);
      const out = {};
      for (const [k, f] of Object.entries(s.fields)) {
        const has = own(v, k) && v[k] !== undefined && v[k] !== null;
        if (!has && f.opt) continue;
        const x = has ? check(v[k], f, at ? `${at}, ${k}` : k, say) : dflt(f);
        if (x !== BAD) out[k] = x;
      }
      return out;
    }
  }
}
/** A place around the listener (moodshape.js WHERE), or null. */
function cleanWhere(v, at, say, inside = false) {
  if (v === 'around' && !inside) return v;
  if (!isObj(v)) return null;
  const n = (k, x = v[k]) => check(x, WHERE[k], `${at}, ${k}`, say), out = {};
  for (const k of Object.keys(v).slice(0, 40)) if (!(inside ? ['az', 'el', 'dist', 'width'] : ['az', 'el', 'dist', 'width', 'to', 'secs', 'each', 'at']).includes(k)) say(at, `has a field I don't know, ${quote(k)}`);
  if (!inside && (v.each !== undefined || v.at !== undefined)) {
    const list = Array.isArray(v.at) ? v.at.slice(0, WHERE.places).map((x) => cleanWhere(x, at, say, true)).filter(Boolean) : [];
    return list.length ? { each: v.each === 'phrase' ? 'phrase' : 'tone', at: list } : null;
  }
  if (typeof v.az !== 'number') return null;
  out.az = n('az') === -180 ? 180 : n('az');
  if (v.el) out.el = n('el');
  if (FAR.includes(v.dist)) { if (v.dist !== 'middle') out.dist = v.dist; } else if (typeof v.dist === 'number') out.dist = n('metres', v.dist);
  if (typeof v.width === 'number') out.width = n('width');
  if (!inside && isObj(v.to) && typeof v.to.az === 'number') { const to = cleanWhere(v.to, at, say, true); if (to) { out.to = to; out.secs = v.secs === undefined ? WHERE.secs.def : n('secs'); } }
  return out;
}
/** Everyday words for Rig's kinds. */
const WORDS = Object.freeze({ flute: 'wind', flutes: 'wind', whistle: 'wind', koto: 'plucked', harp: 'plucked', zither: 'plucked', pluck: 'plucked', drum: 'percussion', drums: 'percussion', mallet: 'bells', bell: 'bells', chimes: 'bells', vibraphone: 'bells', voices: 'choir', vocal: 'choir', epiano: 'keys', rhodes: 'keys', string: 'strings', cello: 'strings', violin: 'strings', pads: 'pad', sound: 'other', instrument: 'other' });
/** 'any flute' → 'wind'; null when it isn't such a wish. */
function anyKind(text) {
  const w = /^(?:any|some|a) ([a-z]+)$/i.exec((text || '').trim())?.[1].toLowerCase();
  return !w ? null : KINDS.includes(w) ? w : own(WORDS, w) ? WORDS[w] : null;
}
/** Things that each line may be right about and that still don't fit together. */
function settle(f, say, given = {}) {
  const h = f.harmony, st = STYLES[h.style], used = new Map();
  const known = h.loops.filter((l) => l.split(' ').every((w, i) => G.canSpell(h.style, h.mode, i, w)));
  if (known.length < h.loops.length && own(isObj(given.harmony) ? given.harmony : {}, 'loops')) say('harmony, loops', `${h.loops.length - known.length} of them can't be played in the style "${h.style}" in ${h.mode} and ${known.length ? 'were left out' : 'a plain one is used'}`);
  if (!known.length) known.push(...['1:m9 6:maj7 4:m9 7:add9 1:m7 6:maj9 4:m7 5:7sus4'].filter((l) => l.split(' ').every((w, i) => G.canSpell(h.style, h.mode, i, w))));
  h.loops = known.length ? known : [Array.from({ length: 8 }, (_, i) => { const c = st.places[h.mode][i][0]; return `${c.deg + 1}${c.over3 ? 'b' : ''}:${st.colours[h.mode][c.deg][0]}`; }).join(' ')];
  const seen = new Set();
  if (f.arc) {
    const a = f.arc, tunes = new Set();
    a.tunes = a.tunes.filter((x) => x.notes.length && !tunes.has(x.name) && tunes.add(x.name));
    a.stages = a.stages.filter((x) => x.chords);
    for (const x of a.tunes) x.notes.sort((p, q) => p[0] - q[0]);
    for (const x of a.stages) {
      for (const k of ['octaves', 'doubled', 'arrival']) if (!x[k]) delete x[k];
      const n = x.chords.split(' ').length;
      while (x.seconds.length < n) x.seconds.push(x.seconds.at(-1));
      x.seconds.length = n;
      for (const k of ['bed', 'strings']) if (x[k]) { const [v, lo, hi] = x[k]; x[k] = [Math.min(v, k === 'bed' ? 5 : 4), Math.min(lo, hi, 96), Math.min(Math.max(lo, hi, Math.min(lo, hi, 96) + 12), 108)]; }
      for (const k of ['sings', 'answers']) if (x[k] && !tunes.has(x[k])) { say(`arc, stage ${x.name}`, `asks for a tune that isn't there, ${quote(x[k])}`); delete x[k]; }
    }
    if (!a.stages.length || !a.stages.some((x) => x.chords)) { say('arc', 'has no stages, so the mood follows its tide'); delete f.arc; }
  }
  f.roles = f.roles.filter((r) => {
    const k = `${r.role}/${r.set || ''}`;
    if (seen.has(k)) { say('roles', `has "${r.role}" twice${r.set ? ` in the set ${r.set}` : ''}: the first one counts`); return false; }
    seen.add(k);
    if (r.set && !f.sets.some((s) => s.id === r.set)) { say(`roles, ${r.role}`, `belongs to a set that isn't in the file, ${quote(r.set)}, and was left out`); return false; }
    for (const p of [...r.places]) if (used.has(p)) { say(`roles, ${r.role}`, `is on place ${p}, where "${used.get(p)}" is already`); r.places = r.places.filter((x) => x !== p); } else used.set(p, r.role);
    // names keep clear of the signs the readable view uses
    r.instrument = r.instrument.map(({ id, name, kind, pack }) => { const word = (t, bad) => t && plain(t.replace(bad, ' ').replace(/,\s+or\b/gi, ' or'), 80), i = word(id, /[{}|]/g), n = word(name, /[{}|[\]]/g), p = n && word(pack, /[{}|[\]()]/g), any = anyKind(n); if (/^(empty|none|nothing|-)$/i.test(n || '')) return i ? { id: i } : {}; if (any) return { ...(i ? { id: i } : {}), kind: any }; return { ...(i ? { id: i } : {}), ...(n ? { name: n } : {}), ...(kind ? { kind } : {}), ...(p ? { pack: p } : {}) }; }).filter((w) => w.id || w.name || w.kind);
    if (r.places.length && !r.instrument.length) { say(`roles, ${r.role}`, 'names no instrument, so it stays empty'); r.places = []; }
    return true;
  });
  // what it says nothing about: any sound of a fitting kind, a bed and a ground with their second copies while there is room
  for (const [role, kind] of Object.entries(USUAL)) {
    if (seen.has(`${role}/`)) continue;
    const free = Array.from({ length: 16 }, (_, i) => i + 1).filter((p) => !used.has(p)).slice(0, role === 'bed' || role === 'ground' ? 2 : 1);
    for (const p of free) used.set(p, role);
    f.roles.push(check(whole({ role, places: free, instrument: free.length ? [{ kind }] : [] }), ROLE, 'roles', say));
  }
  if (f.piece.tables > TABLES) say('piece, tables', `was made with newer tables (${f.piece.tables}) than this version has (${TABLES}): some chords may differ`);
  if (f.piece.set && !f.sets.some((s) => s.id === f.piece.set)) { say('piece, set', `asks for sounds the file doesn't have, ${quote(f.piece.set)}`); delete f.piece.set; }
  if (f.piece.settings && f.piece.settings.rules > RULES) say('piece, settings', 'was played by newer rules: the same piece, but not the same performance');
  return f;
}

/** An object as a whole, valid file. @returns {{file: object, notes: {at: string, why: string}[]} | {error: string}} */
function clean(v, show = null) {
  if (!isObj(v)) return { error: 'This is not a mood file.' };
  if (v.format !== FORMAT) return { error: `This is not a mood file: "format" should say "${FORMAT}".` };
  if (!Number.isInteger(v.version) || v.version < 1) return { error: 'This mood file doesn\'t say which version it is.' };
  if (v.version > VERSION) return { error: `This mood file is from a newer Ambient (format ${Math.min(v.version, 1e6)}, this one reads up to ${VERSION}). Update the plugin to use it.` };
  const notes = [], say = Object.assign((at, why) => { if (notes.length < MAX_NOTES) notes.push({ at, why }); }, { show });
  const { shown: _, ...rest } = v; // `shown` is worked out, for people: never read
  if (Array.isArray(rest.roles)) rest.roles = rest.roles.slice(0, 40).map(whole);
  const checked = check(rest, MOOD, '', say);
  checked.roles = checked.roles.map((r) => check(whole(r), ROLE, 'roles', say)); // what was left out because it was wrong
  const file = settle(checked, say, rest);
  if (!file.piece.strand) { // the same name, the same piece, and it begins at home if it can
    const m = moodOf(file), from = G.seedOf(file.name), all = Array.from({ length: 24 }, (_, i) => G.styleStrand(m, (from + i) >>> 0));
    const home = (dna) => withMood(m, (id) => G.decode(G.asPiece({ dna, mood: id, born: 0 })).harmony[0]);
    file.piece.strand = all.find((dna) => { const c = home(dna); return c.deg === 0 && !c.over3; }) || all[0];
  }
  if (!own(isObj(rest.piece) ? rest.piece : {}, 'name')) file.piece.name = file.name;
  if (!own(isObj(rest.piece) ? rest.piece : {}, 'key')) Object.assign(file.piece, { key: file.harmony.key, mode: file.harmony.mode });
  return { file, notes };
}
function readJson(text) {
  if (typeof text !== 'string') return { error: 'This is not a mood file.' };
  if (text.length > MAX_CHARS) return { error: `This is too long for a mood file: ${Math.round(text.length / 1000)} thousand letters, and at most ${MAX_CHARS / 1000} thousand are read.` };
  let v;
  try { v = JSON.parse(text); } catch (e) { const m = /position (\d+)/.exec(e.message), line = m ? text.slice(0, Number(m[1])).split('\n').length : 0; return { error: `This isn't whole JSON${line ? `: something is wrong in line ${line}` : ''}.` }; }
  return clean(v);
}

// ── the file as the engine's mood, a piece, a song ──

const midi = (pair) => pair.map(noteNumber);
const pcOf = (name) => parseKey(name).tonic;
const LAYERS = ['pad', 'air', 'bells', 'keys', 'drone', 'line'];
/** The name of a set's own place for a layer. */
const altName = (layer, i) => `${layer}Alt${i > 1 ? i : ''}`;
const recording = (r) => ({ note: noteNumber(r.on), secs: r.seconds, ...(r.holds ? { tones: r.holds.map(pcOf) } : {}), ...(r.then ? { far: noteNumber(r.then) } : {}), ...(r.inKey ? { key: parseKey(r.inKey) } : {}) });
/** The engine's mood (moods.js), with all its numbers in `feel`. */
function moodOf(f) {
  const h = f.harmony, role = (r) => f.roles.find((x) => x.role === r && !x.set), plays = (r) => role(r)?.plays || {}, on = (r) => !!role(r)?.places.length;
  const m = { id: f.id, label: f.name, home: { tonic: pcOf(h.key), mode: h.mode }, chords: h.movement, style: h.style, loops: [...h.loops], motifs: { bells: [...f.newPieces.motifs.sparkle], keys: [...f.newPieces.motifs.answer] },
    beat: [...h.pulseSeconds], chordSec: [...h.chordSeconds], fadeIn: f.form.fadeIn, bass: midi(h.bassRange), lead: {}, vel: {}, texture: f.form.manner, humanMs: round(f.form.looseness * 1000, 0), pace: f.form.tide.pace,
    hands: f.melody.hands, partner: ROLES[f.melody.answeredBy], lineRare: f.melody.gaps, talkFrom: f.melody.from, short: f.melody.longest, lineSlow: f.melody.slower, perc: f.percussion.amount,
    alleles: f.newPieces.strand, strand: f.piece.strand };
  if (h.homeColour) m.homeColour = h.homeColour;
  if (h.darkens) m.shadow = true;
  if (h.scales) m.scales = [...h.scales];
  if (f.arc) {
    m.arc = { lines: Object.fromEntries(f.arc.tunes.map((x) => [x.name, x.notes.map((n) => [...n])])), base: f.arc.base,
      stages: f.arc.stages.map((x) => ({ name: x.name, chords: x.chords, secs: [...x.seconds], full: [...x.full], ground: x.ground, pad: [...x.bed], ...(x.strings ? { strings: [...x.strings] } : {}), ...(x.sings ? { line: x.sings } : {}), ...(x.answers ? { answer: x.answers } : {}), ...(x.octaves ? { octaves: true } : {}), ...(x.doubled ? { double: true } : {}), ...(x.arrival ? { arrival: true } : {}), ...(x.strength ? { soft: x.strength } : {}) })) };
  }
  if (h.barBeats) m.bar = h.barBeats;
  if (h.swing) m.swing = h.swing;
  if (f.quiet.figures === 'now and then') m.every = f.quiet.figureEvery;
  for (const l of LAYERS) {
    const p = plays(ROLE_OF[l]), [r, v, lead] = PLAIN[l];
    m[l] = p.range ? midi(p.range) : [...r];
    m.vel[l] = p.velocity ?? v;
    if (lead) m.lead[l] = p.arrives ?? lead;
  }
  m.high = plays('air').opens === 'in rests' && on('air');
  if (plays('air').overlaps) m.held = true;
  if (plays('under').arrives) m.lead.shade = plays('under').arrives;
  if (plays('ground').silent || !on('ground')) m.noDrone = true;
  if (on('under')) m.shade = true;
  // the solo voice, its gestures and its darker partner
  const v = plays('voice');
  if (v.breath) {
    m.solo = { breath: [...v.breath], silence: [...(v.silence || [3, 9])] };
    if (on('gestures') && plays('gestures').recordings?.length) Object.assign(m.solo, { often: plays('gestures').often ?? 0.2, gestures: plays('gestures').recordings.map(recording) });
    if (on('dark voice')) m.solo.dark = { under: plays('dark voice').under ?? 0.4, range: midi(plays('dark voice').range || ['Bb3', 'C5']) };
  }
  for (const r of ['dark voice', 'gestures', 'under', 'doubling', ...GUESTS]) if (plays(r).velocity) m.vel[ROLES[r]] = plays(r).velocity;
  const guests = f.roles.filter((r) => GUESTS.includes(r.role) && !r.set && r.places.length).map(({ role: name, plays: p }) => ({ layer: ROLES[name], ...(name === 'drums' ? { perc: true } : {}), ...(p.atTurns ? { at: 'turn', often: p.often ?? 0.6 } : {}),
    ...(p.every ? { every: p.every } : {}), ...(p.when ? { when: [...p.when] } : {}), ...(p.recordings?.length ? { keys: p.recordings.map(recording) } : { range: midi(p.range || ['C2', 'C4']), secs: p.seconds ?? 5 }), ...(p.anyTone ? { tones: 'any' } : {}), ...(p.busy !== undefined ? { busy: p.busy } : {}), ...(p.room ? { room: [...p.room] } : {}) }));
  if (guests.length) m.guests = guests;
  if (f.sets.length) m.sets = f.sets.map((s, i) => { const mine = f.roles.filter((r) => r.set === s.id && r.places.length); return { id: s.id, label: s.label, ...(mine.length ? { places: Object.fromEntries(mine.map((r) => [ROLES[r.role], altName(ROLES[r.role], i)])) } : {}) }; });
  // the song's places, by layer: a second place is a copy that takes turns with the first (legato.js)
  m.places = [];
  for (const r of f.roles) {
    const i = r.set ? f.sets.findIndex((s) => s.id === r.set) : 0, l = r.set ? altName(ROLES[r.role], i) : ROLES[r.role];
    r.places.forEach((p, k) => { m.places[p - 1] = k ? `${l}2` : l; });
  }
  for (let i = 0; i < m.places.length; i++) m.places[i] ??= '-';
  // the numbers
  const bed = plays('bed'), t = f.form.tide, strike = {}, touch = {}, single = [1.8, 58];
  for (const l of ['line', 'dark', 'bells', 'keys', 'low', 'steel', 'double']) if (plays(ROLE_OF[l]).fadeIn) strike[l] = plays(ROLE_OF[l]).fadeIn;
  for (const l of [...TOUCHED, 'pad']) touch[l] = plays(ROLE_OF[l]).touch || single;
  m.sets?.forEach((s) => { for (const [l, name] of Object.entries(s.places || {})) touch[name] = f.roles.find((r) => r.set === s.id && ROLES[r.role] === l).plays.touch || single; });
  m.feel = { fadeIn: bed.fadeIn ?? 2.4, fadeCounts: bed.fadeCounts ?? bed.fadeIn ?? 2.4, swell: [...f.form.swell.level], opens: [...f.form.swell.tone], strike, touch, tide: { big: t.big, small: t.small, smallChance: t.smallChance, bigHeight: t.bigHeight, smallHeight: t.smallHeight, risen: t.risen, crest: t.crest, bend: t.bend, rest: t.rest },
    melody: { now: f.melody.now, more: f.melody.more }, quiet: { echoes: f.quiet.echoes, light: f.quiet.light, leaning: f.quiet.leaning, memory: f.quiet.memory, murmur: f.quiet.murmur }, percussion: { little: f.percussion.little, more: f.percussion.more }, answers: f.weather.answers };
  const seats = f.roles.filter((r) => r.where && !r.set).map((r) => [ROLES[r.role], r.where]);
  if (seats.length) m.where = Object.fromEntries(seats);
  const w = f.weather;
  m.weather = { beds: w.beds.map(({ id, level, where }) => ({ id, level, ...(where ? { where } : {}) })), level: w.level, breath: w.breath, fadeIn: w.fadeIn, fadeOut: w.fadeOut, room: w.room, apart: w.apart, every: w.every, loud: w.loud };
  return m;
}

/** The piece in a file, as an organism (genome.js). */
const pieceOf = (f, born = 0) => G.asPiece({ dna: f.piece.strand, tables: f.piece.tables, mood: f.id, name: f.piece.name || f.name, key: f.piece.key, mode: f.piece.mode, set: f.piece.set, born });

const uncut = ({ cutHz, hiCutHz, ...eq }) => ({ ...(cutHz > 20 ? { cutHz } : {}), ...(hiCutHz < 20000 ? { hiCutHz } : {}), ...eq });
/** The song, for Rig's songs.make (SONGMAKE.md). */
function songOf(f) {
  const last = Math.max(0, ...f.roles.flatMap((r) => r.places)), places = [];
  for (let n = 1; n <= last; n++) {
    const r = f.roles.find((x) => x.places.includes(n));
    places.push(r ? { instrument: r.instrument.map(({ pack, ...w }) => w), ...r.sound, eq: uncut(r.sound.eq) } : { instrument: [{ kind: 'other' }], empty: true });
  }
  const say = f.roles.flatMap((r) => r.places.map((p, k) => [p, `${p} ${r.role}${r.set ? ` (${f.sets.find((s) => s.id === r.set)?.label || r.set})` : ''}${k ? ', second copy' : ''}`])).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return { name: `Ambient · ${f.name}`, song: { key: `${f.harmony.key}${f.harmony.mode === 'minor' ? 'm' : ''}`, volume: f.volume, notes: `For the Ambient plugin. Places: ${say.join('; ')}. The copies take turns, so that long tones never stop. Change sounds and levels freely, copies alike; keep the order.`.slice(0, 2000), places, fx: f.fx } };
}

/** What a person likes to see and a program works out: the home chord and the piece's eight. Never read back. */
function shownOf(f) {
  return withMood(moodOf(f), (id) => {
    const org = G.asPiece({ ...pieceOf(f), mood: id }), e = new AmbientEngine({ seed: 1, organism: org });
    e.start(0);
    return { chords: G.planChords(G.decode(org)).map((c) => c.name), homeChord: { name: e.chord.name, notes: [...new Set(e.chord.held)].sort((a, b) => a - b).map((n) => { const name = pcName(mod12(n), e.key), b = /b$/.test(name) && mod12(n) === 11; return `${name}${Math.floor(n / 12) - 1 + (b ? 1 : 0)}`; }) } };
  });
}

// ── a mood as a file ──

const names = (pair) => pair.map(noteName);
const less = (o, d) => Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && JSON.stringify(v) !== JSON.stringify(d[k])));
/** Rig's defaults (SONGMAKE.md): not written. */
const RIG = Object.freeze({ transpose: 0, range: [0, 127], velocity: 'normal', mono: 'off', sustain: true, attack: 0 });
const unrecord = (k) => ({ on: noteName(k.note), seconds: k.secs, ...(k.tones ? { holds: k.tones.map((t) => PC_NAMES[t]) } : {}), ...(k.far ? { then: noteName(k.far) } : {}), ...(k.key ? { inKey: `${PC_NAMES[k.key.tonic]} ${k.key.mode}` } : {}) });

/**
 * A mood as a file.
 * @param {object} m as in moods.js
 * @param {{about?: string, sounds: Object<string, object>, instruments: (id: string) => {id, name, kind, pack}, fx: object, volume: number, layers: string[], empty?: object, piece: object, settings?: object, seed?: number}} o
 *   layers: the song's places in order (places.js songLayers); sounds: each layer's place as songs.make takes it, with its instrument's id; empty: why a role has no sound
 */
function fileOf(m, { about = '', busy, melody, sounds, instruments, fx, volume, layers, empty = {}, piece, settings, seed }) {
  const f = feelOf(m), w = weatherOf(m), sets = m.sets || [], roles = [];
  const places = (l) => [layers.indexOf(l), layers.indexOf(`${l}2`)].filter((i) => i >= 0).map((i) => i + 1);
  const guests = Object.fromEntries((m.guests || []).map((g) => [g.layer, g]));
  const has = { pad: { fadeIn: f.fadeIn, fadeCounts: f.fadeCounts }, air: { opens: m.high ? 'in rests' : layers.includes('air') ? 'always' : 'never', ...(m.held ? { overlaps: true } : {}) }, drone: { ...(m.noDrone ? { silent: true } : {}) },
    line: m.solo ? { breath: m.solo.breath, silence: m.solo.silence } : {}, gesture: m.solo?.gestures ? { often: m.solo.often, recordings: m.solo.gestures.map(unrecord) } : {}, dark: m.solo?.dark ? { under: m.solo.dark.under, range: names(m.solo.dark.range) } : {} };
  const role = (l, place, set) => {
    const g = guests[l], s = sounds[place], plays = {};
    if (!set) {
      if (m[l] && Array.isArray(m[l])) plays.range = names(m[l]);
      if (m.vel[l] !== undefined) plays.velocity = m.vel[l];
      if (m.lead[l] !== undefined) plays.arrives = m.lead[l];
      if (f.strike[l]) plays.fadeIn = f.strike[l];
      Object.assign(plays, has[l]);
      if (g) Object.assign(plays, less({ range: g.range && names(g.range), often: g.at === 'turn' ? g.often : undefined, every: g.every, when: g.when, atTurns: g.at === 'turn' || undefined, seconds: g.secs, busy: g.busy, room: g.room, anyTone: g.tones === 'any' || undefined, recordings: g.keys?.map(unrecord) }, {}));
    }
    if (f.touch[place]) plays.touch = [...f.touch[place]];
    const out = { role: ROLE_OF[l], ...(set ? { set } : {}), places: places(place), instrument: [], plays };
    if (s) {
      const { id, ...sound } = s, i = instruments(id);
      out.instrument = [{ id: i.id, name: i.name, pack: i.pack }, { kind: i.kind }];
      out.sound = less(sound, RIG);
      const where = (m.where && m.where[l]) || whereOf(m.id, l);
      if (where) out.where = where;
    } else out.empty = empty[ROLE_OF[l]] || 'not in this mood';
    roles.push(out);
  };
  const seen = new Set(), alt = new Map(sets.flatMap((s) => Object.entries(s.places || {}).map(([l, name]) => [name, [l, s.id]])));
  for (const l of layers) { const k = l.replace(/2$/, ''); if (!seen.has(k)) { seen.add(k); if (alt.has(k)) role(alt.get(k)[0], k, alt.get(k)[1]); else role(k, k); } }
  for (const l of LAYERS) if (!seen.has(l)) role(l, l);
  const file = {
    format: FORMAT, version: VERSION, rules: RULES, tables: TABLES, id: m.id, name: m.label, about, play: { busy, melody },
    harmony: { key: PC_NAMES[m.home.tonic], mode: m.home.mode, movement: m.chords, style: m.style, homeColour: m.homeColour, darkens: m.shadow, scales: m.scales, bassRange: names(m.bass), chordSeconds: m.chordSec, pulseSeconds: m.beat, barBeats: m.bar, swing: m.swing, loops: m.loops },
    arc: m.arc && { base: m.arc.base, tunes: Object.entries(m.arc.lines).map(([name, notes]) => ({ name, notes })), stages: m.arc.stages.map((x) => ({ name: x.name, chords: x.chords, seconds: x.secs, full: x.full, ground: x.ground, bed: x.pad, strings: x.strings, sings: x.line, answers: x.answer, octaves: x.octaves, doubled: x.double, arrival: x.arrival, strength: x.soft })) },
    form: { manner: m.texture, fadeIn: m.fadeIn, looseness: m.humanMs / 1000, tide: { pace: m.pace ?? 1, ...f.tide }, swell: { level: f.swell, tone: f.opens } },
    melody: { hands: m.hands, answeredBy: ROLE_OF[m.partner], gaps: m.lineRare ?? 1, from: m.talkFrom ?? 0, longest: m.short ?? 9, slower: m.lineSlow ?? 1, ...f.melody },
    quiet: { figures: m.every ? 'now and then' : 'with the chords', figureEvery: m.every, ...f.quiet }, percussion: { amount: m.perc || 'off', ...f.percussion },
    weather: { ...w, beds: w.beds.map((b) => ({ where: 'around', ...b })), answers: f.answers }, volume, fx, sets: sets.map(({ id, label }) => ({ id, label })), roles,
    newPieces: { motifs: { sparkle: m.motifs.bells, answer: m.motifs.keys }, strand: m.alleles },
    piece: { name: piece.name, strand: piece.dna, tables: piece.tables, key: piece.key, mode: piece.mode, set: piece.set, seed, settings },
  };
  return clean(JSON.parse(JSON.stringify(file)));
}
/** The file as text, with what is worked out for people at its end. */
const writeJson = (file) => `${JSON.stringify({ ...file, shown: shownOf(file) }, null, 2).replace(/\[\s+((?:-?[\d.]+|"[^"\n]{0,12}")(?:,\s+(?:-?[\d.]+|"[^"\n]{0,12}"))*)\s+\]/g, (_, x) => `[${x.replace(/\s*\n\s*/g, ' ')}]`)}\n`;

// ── playing it on the song that is there (before Rig can make songs) ──

const flat = (s) => String(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Two names of one instrument: capitals, accents, small slips and an added explanation in brackets don't matter. */
const sameName = (a, b) => { const x = flat(a), y = flat(b), short = (s) => flat(String(s).replace(/\s*\([^()]*\)\s*$/, '')); return !!x && !!y && (x === y || short(a) === short(b) || (Math.min(x.length, y.length) > 5 && apart(x, y) <= 1)); };

/**
 * Which of the current song's places each role plays on, and what to tell the user about the ones that aren't as the file wishes.
 * @param {object} f a file; @param {{place: number, name: string, kind: string, muted?: boolean}[]} places cleanPlaces() of the song
 * @returns {{on: Object<string, number>, notes: string[]}} on: engine layer → place (from 0); a role without one stays silent
 */
function fitToSong(f, places) {
  const on = {}, notes = [], taken = new Set(), free = () => places.filter((p) => !p.muted && !taken.has(p.place)), roles = f.roles.filter((r) => !r.set && r.places.length && r.instrument.length);
  const give = (r, p) => { on[ROLES[r.role]] = p.place; taken.add(p.place); };
  const label = (w) => w.name || (w.id ? w.id.replace(/^[a-z]+:/, '') : `any ${w.kind}`), left = [];
  // exact names first, on the place the file gives if it can, so that a loose wish never takes an exact one's sound
  for (const r of roles) {
    const p = r.instrument.filter((w) => w.name).map((w) => free().filter((x) => sameName(x.name, w.name)).sort((a, b) => Math.abs(a.place + 1 - r.places[0]) - Math.abs(b.place + 1 - r.places[0]))[0]).find(Boolean);
    if (p) { if (r.instrument[0].name && !sameName(p.name, r.instrument[0].name)) notes.push(`${label(r.instrument[0])} isn't in this song: ${r.role} plays ${p.name} instead.`); give(r, p); } else left.push(r);
  }
  for (const r of left) {
    const p = r.instrument.filter((w) => w.kind).map((w) => free().find((x) => x.kind === w.kind)).find(Boolean), first = r.instrument[0], named = first.name || first.id;
    if (p) { give(r, p); if (named) notes.push(`${label(first)} isn't in this song. Add it in Edit, or ${r.role} plays ${p.name || `the ${p.kind}`} instead.`); }
    else notes.push(named ? `${label(first)} isn't in this song. Add it in Edit; until then ${r.role} stays silent.` : `This song has no ${first.kind} left for ${r.role}, so it stays silent.`);
  }
  return { on, notes };
}

return { MAX_CHARS, plain, meant, didYouMean, anyKind, clean, readJson, moodOf, pieceOf, songOf, shownOf, fileOf, writeJson, sameName, fitToSong };
})();

// ──────────── lib/moodtext.js ────────────
AmbientLib['moodtext'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The readable view of a mood file (FORMAT.md): Markdown a person can read, change and share, made from the JSON and read back
// into it, value for value.
//
//   writeMd(file) → text          readMd(text) → {file, notes: [{line, why}]} | {error}
//   readMood(text) → either spelling, told apart by how it begins
//
// Reading is forgiving: the order of lines, capitals and headings don't matter, what is missing takes a sensible default, and a
// line that isn't understood is named and left out. Nothing in the text is run, looked up or followed.

const { anyKind, clean, didYouMean, MAX_CHARS, plain, readJson, shownOf } = AmbientLib['moodfile'];
const { FAR, FORMAT, MOOD, noteName, noteNumber, PLAYS, ROLE_JOB, ROLES, SOUND, VERSION } = AmbientLib['moodshape'];
const { parseKey } = AmbientLib['theory'];

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const NUM = '[-+−]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e-?\\d+)?';
const toNum = (s) => Number(s.replace('−', '-'));
const fix = (x, dp) => { const y = Number(x.toFixed(dp)); return y === 0 ? 0 : y; };

// ── numbers with their units ──

/** The shortest number that reads back as `x`. */
function shortest(value, back, x) {
  for (let d = 0; d <= 12; d++) { const y = Number(value.toFixed(d)); if (back(y) === x) return `${y}`; }
  return `${value}`;
}
const UNITS = {
  s: { show: (x) => `${x} s`, read: { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, ms: 0.001, min: 60, minutes: 60 } },
  '%': { show: (x, s) => `${shortest(x * 100, (y) => fix(y / 100, s.dp), x)} %`, read: { '%': 0.01, percent: 0.01 } },
  Hz: { show: (x) => (x >= 1000 ? `${x / 1000} kHz` : `${x} Hz`), read: { hz: 1, khz: 1000, k: 1000 } },
  times: { show: (x) => `${x} times`, read: { times: 1, x: 1 } },
  notes: { show: (x) => `${x} notes`, read: { notes: 1, note: 1 } },
  '': { show: (x) => `${x}`, read: {} },
};
const WORDS = { off: 0, none: 0, silent: 0, no: 0 };
const VELOCITY = { 'very soft': 30, soft: 40, medium: 54, middle: 54, loud: 70 }, SHARE = { 'a little': 0.15, little: 0.15, some: 0.3, half: 0.5, 'a lot': 0.6, much: 0.6, full: 1, all: 1 };

function showNum(x, s) {
  if (s.unit === 'dB') return x === 0 ? 'silent' : (() => { const d = shortest(20 * Math.log10(x), (y) => fix(10 ** (y / 20), s.dp), x); return `${Number(d) > 0 ? '+' : ''}${d} dB`; })();
  if (s.unit === 'pan') return x === 0 ? 'centre' : `${x < 0 ? 'L' : 'R'}${shortest(Math.abs(x) * 100, (y) => fix(y / 100, s.dp), Math.abs(x))}`;
  return UNITS[s.unit].show(x, s);
}
function readNum(t, s) {
  const w = t.trim().toLowerCase();
  if (s.unit === 'pan') {
    if (/^(centre|center|middle|c)$/.test(w)) return 0;
    const m = new RegExp(`^(l|r|left|right)?\\s*(${NUM})\\s*%?\\s*(l|r|left|right)?$`).exec(w), side = m && (m[1] || m[3]);
    return m ? fix((side ? (side[0] === 'l' ? -1 : 1) * Math.abs(toNum(m[2])) : toNum(m[2])) / (side || Math.abs(toNum(m[2])) > 1 ? 100 : 1), s.dp) : /^left$/.test(w) ? -0.5 : /^right$/.test(w) ? 0.5 : null;
  }
  if (own(WORDS, w) && s.min <= 0) return 0;
  if (s.label === 'velocity' && own(VELOCITY, w)) return VELOCITY[w];
  if (s.unit === '%' && own(SHARE, w)) return SHARE[w];
  const m = new RegExp(`^(?:about\\s+|~\\s*)?(${NUM})\\s*([a-z%]*)$`).exec(w);
  if (!m) return null;
  const x = toNum(m[1]);
  if (s.unit === 'dB') return !m[2] || m[2] === 'db' ? fix(10 ** (Math.min(x, 200) / 20), s.dp) : null;
  const { read } = UNITS[s.unit];
  if (!m[2]) return s.unit === '%' && Math.abs(x) > 1.5 ? fix(x / 100, s.dp) : x;
  if (!own(read, m[2])) return null;
  const y = x * read[m[2]];
  return s.unit === '%' ? fix(x / 100, s.dp) : m[2] === 's' || read[m[2]] === 1 ? x : fix(y, s.dp);
}

// ── values ──

const unit = (t) => /([a-z%]+)\s*$/i.exec(t)?.[1] || '';
/** 'little' reads better as 'a little'. */
const nice = (v) => (v === 'little' ? 'a little' : v);
const showWish = (w) => [w.name || (!w.id && w.kind ? `any ${w.kind}` : ''), w.pack ? `(${w.pack})` : w.name && /\)$/.test(w.name) ? '()' : '', w.id ? `{${w.id}}` : '', (w.name || w.id) && w.kind ? `[${w.kind}]` : ''].filter(Boolean).join(' ');
function readWish(t) {
  const out = {};
  let s = t.trim(), m;
  if ((m = /\s*\[([a-z]+)\]$/i.exec(s))) { out.kind = m[1].toLowerCase(); s = s.slice(0, m.index); }
  if ((m = /\s*\{([^{}]*)\}$/.exec(s))) { out.id = m[1].trim(); s = s.slice(0, m.index); }
  if (anyKind(s)) return { ...out, kind: anyKind(s) };
  if ((m = /\s*\(([^()]*)\)$/.exec(s))) { if (m[1].trim()) out.pack = m[1].trim(); s = s.slice(0, m.index); }
  if (s.trim()) out.name = s.trim();
  return out;
}
/** A place around the listener: "18 right, 4 up, far, 14 wide". */
function showSpot(p) {
  const az = p.az === 0 ? 'in front' : p.az === 180 ? 'behind' : `${Math.abs(p.az)} ${p.az < 0 ? 'left' : 'right'}`;
  return [az, ...(p.el ? [`${Math.abs(p.el)} ${p.el < 0 ? 'down' : 'up'}`] : []), ...(p.dist === undefined ? [] : [typeof p.dist === 'number' ? `${p.dist} m` : p.dist]), ...(p.width === undefined ? [] : [`${p.width} wide`])].join(', ');
}
const showWhere = (w) => (w === 'around' ? 'all around' : w.each ? `each ${w.each}: ${w.at.map(showSpot).join(' / ')}` : `${showSpot(w)}${w.to ? `, moving in ${w.secs} s to ${showSpot(w.to)}` : ''}`);
const SIDES = Object.freeze({ 'in front': 0, front: 0, ahead: 0, 'front left': -35, 'front right': 35, left: -90, right: 90, 'behind left': -140, 'behind right': 140, behind: 180 });
function readSpot(t) {
  const out = {};
  for (const part of t.toLowerCase().split(/\s*,\s*/).filter(Boolean)) {
    const m = new RegExp(`^(${NUM})\\s*(?:degrees\\s+)?(left|right|up|down|m|metres|wide)$`).exec(part);
    if (own(SIDES, part)) out.az = SIDES[part];
    else if (FAR.includes(part)) out.dist = part;
    else if (!m) return null;
    else if (m[2] === 'left' || m[2] === 'right') out.az = (m[2] === 'left' ? -1 : 1) * toNum(m[1]);
    else if (m[2] === 'up' || m[2] === 'down') out.el = (m[2] === 'down' ? -1 : 1) * toNum(m[1]);
    else if (m[2] === 'wide') out.width = toNum(m[1]);
    else out.dist = toNum(m[1]);
  }
  if (out.az === undefined) { if (!Object.keys(out).length) return null; out.az = 0; }
  return out;
}
function readWhere(t) {
  const w = t.trim(), m = /^each\s+(tone|phrase)\s*:\s*(.+)$/i.exec(w);
  if (/^(all around|around|everywhere)$/i.test(w)) return 'around';
  if (m) { const at = m[2].split(/\s*\/\s*/).slice(0, 40).map(readSpot); return at.includes(null) ? null : { each: m[1].toLowerCase(), at }; }
  const [a, b] = w.split(/,?\s*moving in\s+/i), spot = readSpot(a);
  if (!spot || b === undefined) return spot;
  const y = new RegExp(`^(${NUM})\\s*s\\s+to\\s+(.+)$`, 'i').exec(b), to = y && readSpot(y[2]);
  return to ? { ...spot, to, secs: toNum(y[1]) } : null;
}
/** A value as words. */
function show(v, s) {
  switch (s.t) {
    case 'num': return showNum(v, s);
    case 'span': { const [a, b] = v.map((x) => showNum(x, s)), u = unit(a); return u && u === unit(b) ? `${a.slice(0, -u.length).trim()} to ${b}` : `${a} to ${b}`; }
    case 'notes': return `${v[0]} to ${v[1]}`;
    case 'yes': return v ? 'yes' : 'no';
    case 'one': return nice(v);
    case 'strand': return v.match(/.../g).join(' ');
    case 'codons': return v.join(' ');
    case 'where': return showWhere(v);
    case 'wish': return showWish(v);
    case 'set': return `${v.label} (${v.id})`;
    case 'tune': { // chord by chord, each note 'beat step length'
      const by = [];
      for (const [c, b, st, d] of v.notes) (by[c] ||= []).push(`${b} ${st} ${d}`);
      return `${v.name}: ${Array.from(by, (x) => (x ? x.join(', ') : '-')).join(' | ')}`;
    }
    case 'stage': return [v.name, `chords ${v.chords}`, `seconds ${v.seconds.join(' ')}`, `full ${show(v.full, s.fields.full)}`, `ground ${v.ground}`, ...['bed', 'strings'].filter((k) => v[k]).map((k) => `${k} ${v[k][0]} from ${noteName(v[k][1])} to ${noteName(v[k][2])}`), ...(v.sings ? [`sings ${v.sings}`] : []), ...(v.answers ? [`answers ${v.answers}`] : []),
      ...(v.strength !== undefined ? [`strength ${v.strength}`] : []), ...(v.octaves ? ['in octaves'] : []), ...(v.doubled ? ['doubled'] : []), ...(v.arrival ? ['the arrival'] : [])].join('; ');
    case 'bed': return `${v.id} at ${showNum(v.level, s.fields.level)}${v.where !== undefined ? `, where: ${showWhere(v.where)}` : ''}`;
    case 'band': return `${v.type} ${v.db > 0 ? '+' : ''}${v.db} dB at ${showNum(v.hz, s.fields.hz)}, q ${v.q}${v.on ? '' : ', off'}`;
    case 'recording': return [`${v.on} for ${v.seconds} s`, ...(v.holds ? [`holds ${v.holds.join(' ')}`] : []), ...(v.then ? [`then ${v.then}`] : []), ...(v.inKey ? [`in ${v.inKey}`] : [])].join('; ');
    case 'list': return s.words ? v.map((x, i) => [`${x}`, s.words[i]]).map(([x, w], i) => (w === 'around' ? `${w} ${x}` : i && !w ? x : `${x} ${w}`)).join(s.words[1] === 'around' ? ' ' : ', ') : s.of.t === 'num' ? v.join(s.exact ? ' to ' : ', ') : v.map((x) => show(x, s.of)).join(' | ');
    default: return `${v}`;
  }
}
/** Words as a value, unchecked (moodfile.js does that); undefined: not understood. */
function read(t, s) {
  const w = t.trim(), low = w.toLowerCase();
  switch (s.t) {
    case 'num': return readNum(w, s) ?? undefined;
    case 'span': {
      const p = w.split(new RegExp(`\\s+to\\s+|\\s*[–—]\\s*|(?<=[\\d%a-z])\\s*-\\s*(?=[\\d.])`, 'i')).slice(0, 3);
      if (p.length > 2) return undefined;
      const u = unit(p.at(-1)), v = p.map((x) => readNum(/^[-+−\d.\s]+$/.test(x) && u ? `${x} ${u}` : x, s));
      return v.includes(null) ? undefined : v.length === 1 ? [v[0], v[0]] : v;
    }
    case 'notes': { const p = w.split(/\s+to\s+|\s*[–—]\s*|(?<=\d)\s*-\s*(?=[a-g])/i); return p.length === 2 ? p.map((x) => x.trim()) : undefined; }
    case 'yes': return /^(yes|on|true)$/.test(low) ? true : /^(no|off|false|never)$/.test(low) ? false : undefined;
    case 'one': return s.of.includes(w) ? w : s.of.find((x) => x.toLowerCase() === low || nice(x) === low) ?? w;
    case 'codons': return w ? w.split(/[\s,]+/).slice(0, 80).map(Number) : undefined;
    case 'where': return readWhere(w) ?? undefined;
    case 'wish': return readWish(w);
    case 'tune': {
      const m = /^([^:]{1,40}):\s*(.+)$/.exec(w);
      if (!m) return undefined;
      const notes = [];
      for (const [c, part] of m[2].split('|').slice(0, 40).entries()) for (const x of part.split(',').slice(0, 40)) { if (/^\s*-?\s*$/.test(x)) continue; const n = x.trim().split(/\s+/).map(Number); if (n.length !== 3 || n.some((y) => !Number.isFinite(y))) return undefined; notes.push([c, n[0], n[1], n[2]]); }
      return { name: m[1].trim(), notes };
    }
    case 'stage': {
      const [name, ...rest] = w.split(/\s*;\s*/), out = { name };
      for (const x of rest) {
        const m = /^(chords|seconds|full|ground|bed|strings|sings|answers|strength)\s+(.+)$/i.exec(x), k = m && m[1].toLowerCase();
        if (/^in octaves$/i.test(x)) out.octaves = true; else if (/^doubled$/i.test(x)) out.doubled = true; else if (/^the arrival$/i.test(x)) out.arrival = true;
        else if (!k) return undefined;
        else if (k === 'seconds') out.seconds = m[2].split(/\s+/).map(Number);
        else if (k === 'full') out.full = read(m[2], s.fields.full);
        else if (k === 'bed' || k === 'strings') { const y = /^(\d+) from (\S+) to (\S+)$/i.exec(m[2]); if (!y) return undefined; out[k] = [Number(y[1]), noteNumber(y[2]), noteNumber(y[3])]; }
        else out[k] = k === 'strength' ? Number(m[2]) : m[2];
      }
      return Object.values(out).some((x) => x === undefined || Number.isNaN(x)) ? undefined : out;
    }
    case 'set': { const m = /^(.*?)\s*\(([^()]*)\)$/.exec(w); return m ? { id: m[2], label: m[1] } : { id: w, label: w }; }
    case 'bed': {
      const [head, pos] = w.split(/,\s*where:?\s+/), m = /^(.*?)(?:\s+at\s+(.+))?$/i.exec(head), level = m[2] === undefined ? 1 : readNum(m[2], s.fields.level);
      if (level === null) return undefined;
      const where = pos === undefined ? undefined : readWhere(pos);
      return where === null ? undefined : { id: m[1], level, ...(where === undefined ? {} : { where }) };
    }
    case 'band': {
      const m = new RegExp(`^([a-z]+)\\s+(${NUM})\\s*db\\s+at\\s+(${NUM}\\s*k?hz)(?:,\\s*q\\s*(${NUM}))?(,\\s*off)?$`, 'i').exec(w);
      return m ? { on: !m[5], type: m[1], hz: readNum(m[3], s.fields.hz), db: toNum(m[2]), q: m[4] ? toNum(m[4]) : 0.9 } : undefined;
    }
    case 'recording': {
      const [head, ...rest] = w.split(/\s*;\s*/), m = new RegExp(`^([a-g][#b♯♭]?-?\\d)(?:\\s+for\\s+(${NUM})\\s*s)?$`, 'iu').exec(head);
      if (!m) return undefined;
      const out = { on: m[1], seconds: m[2] ? toNum(m[2]) : 3 };
      for (const x of rest) { const y = /^(holds|then|in)\s+(.+)$/i.exec(x); if (!y) return undefined; if (/^h/i.test(y[1])) out.holds = y[2].split(/[\s,]+/); else if (/^t/i.test(y[1])) out.then = y[2]; else out.inKey = y[2]; }
      return out;
    }
    case 'list': {
      if (/^(none|nowhere|-)$/.test(low)) return [];
      if (s.of.t === 'num') { const n = (w.match(new RegExp(NUM, 'g')) || []).slice(0, 40).map(toNum); return n.length ? n : undefined; }
      if (s.of.t === 'one' && s.of.of.some((x) => x.toLowerCase() === low)) return [read(w, s.of)];
      const out = w.split(w.includes('|') ? /\s*\|\s*/ : s.of.t === 'one' ? /\s*,\s*/ : /\s*\|\s*/).slice(0, 80).map((x) => read(x, s.of));
      return out.includes(undefined) ? undefined : out;
    }
    default: return w;
  }
}

// ── the lines ──

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
/** The few lines a person changes first. */
const TOP = ['chords', 'busy', 'melody', 'percussion', 'weather', 'volume'];
const TITLES = { quiet: 'The quiet between', newPieces: 'What New and Mutate choose from', piece: 'This piece' };
/** Every line outside the sounds: its words → [path, shape]. */
const LINES = new Map(), HEADS = new Set(['sounds', 'details', 'sound']);
/** Every line under a sound. */
const UNDER = new Map();
const put = (map, label, path, s) => { const k = norm(label); if (map.has(k)) throw new Error(`two lines are called "${label}"`); map.set(k, { path, s, label }); };
(function walk(s, path) {
  for (const [k, f] of Object.entries(s.fields)) {
    if (f.title) HEADS.add(norm(f.title));
    if (f.t === 'obj') walk(f, [...path, k]);
    else if (f.label && k !== 'roles') put(LINES, f.label, [...path, k], f);
  }
}(MOOD, []));
for (const [k, s] of [['sound', SOUND], ['plays', PLAYS]]) (function walk(o, path) { for (const [n, f] of Object.entries(o.fields)) if (f.t === 'obj') walk(f, [...path, n]); else put(UNDER, f.label, [...path, n], f); }(s, [k]));
for (const k of ['set', 'empty', 'places', 'where']) { const f = MOOD.fields.roles.of.fields[k]; put(UNDER, f.label, [k], f); }
const at = (o, path) => path.reduce((x, k) => (x === undefined || x === null ? undefined : x[k]), o);
const line = ({ path, s, label }, o) => { const v = at(o, path); return v === undefined || (s.t === 'list' && !v.length) ? (label === 'place' && o.instrument.length ? ['place: none'] : []) : s.each ? v.map((x) => `${label}: ${show(x, s.of)}`) : [`${label}: ${show(v, s)}`]; };
const under = (r, test) => [...UNDER.values()].filter((x) => test(x.path)).flatMap((x) => (x.s.each ? [] : line(x, r)));

function role(r) {
  const out = [`- ${r.role}: ${r.places.length || r.instrument.length ? r.instrument.map(showWish).join(', or ') || 'any instrument' : 'empty'}`], sub = (l) => { if (l.length) out.push(`  - ${l.join(', ')}`); };
  if (r.empty !== undefined) sub([`empty because: ${r.empty}`]);
  sub([...under(r, (p) => p[0] === 'places' || p[0] === 'set'), ...under(r, (p) => p[0] === 'sound' && p.length === 2)]);
  sub(under(r, (p) => p[0] === 'sound' && p.length === 3 && !/^b\d$/.test(p[2])));
  for (const l of under(r, (p) => p[0] === 'sound' && /^b\d$/.test(p[2]))) sub([l]);
  sub(under(r, (p) => p[0] === 'plays'));
  if (r.where !== undefined) sub([`where: ${showWhere(r.where)}`]);
  for (const l of line(UNDER.get('recording'), r)) sub([l]);
  return out;
}

/** The file as Markdown. */
function writeMd(f) {
  const { homeChord, chords } = shownOf(f), out = [`# ${f.name}`, ''];
  if (f.about) out.push(f.about, '');
  out.push(`- key: ${f.harmony.key} ${f.harmony.mode}`);
  for (const k of TOP) out.push(...line(LINES.get(k), f).map((l) => `- ${l}`));
  out.push(`- home chord: ${homeChord.name} (${homeChord.notes.join(' ')})`, `- song: Ambient · ${f.name}`, `- format: ${FORMAT} ${f.version}`, `- id: ${f.id}`, '', '## Details', '', '### Sounds', '');
  const jobs = f.roles.map((r) => r.role).filter((r, i, a) => a.indexOf(r) === i);
  for (const r of f.roles) out.push(...role(r));
  out.push('', `*${jobs.map((r) => `${r}: ${ROLE_JOB[r]}`).join('; ')}.*`);
  for (const [k, s] of Object.entries(MOOD.fields)) {
    if (!s.title || f[k] === undefined) continue;
    const lines = [...LINES.values()].filter((x) => x.path[0] === k && !x.s.top).flatMap((x) => line(x, f));
    if (k === 'piece') lines.splice(1, 0, `its key: ${f.piece.key} ${f.piece.mode}`, `chords of this piece: ${chords.join(' · ')}`);
    out.push('', `### ${TITLES[k] || s.title}`, '', ...lines.map((l) => `- ${l}`));
    if (k === 'weather' && f.sets.length) out.push('', '### Sets of sounds', '', ...f.sets.map((x) => `- set: ${show(x, { t: 'set' })}`));
  }
  out.push('', '### Numbers of the format', '', `- rules: ${f.rules}`, `- tables: ${f.tables}`);
  return `${out.join('\n')}\n`;
}

/** Lines that are worked out from the others: written for people, not read. */
const SHOWN = new Set(['home chord', 'song', 'chords of this piece']);
const LABELS = () => [...new Set([...LINES.values(), ...UNDER.values()].map((x) => x.label)), 'key', 'its key', 'format', 'id', ...SHOWN, ...Object.keys(ROLES)];

function readMd(text) {
  if (typeof text !== 'string') return { error: 'This is not a mood file.' };
  if (text.length > MAX_CHARS) return { error: `This is too long for a mood file: ${Math.round(text.length / 1000)} thousand letters, and at most ${MAX_CHARS / 1000} thousand are read.` };
  const raw = { format: FORMAT, version: VERSION, roles: [] }, notes = [], where = [], about = [];
  let name = null, cur = null, known = 0, body = false, version = null;
  const say = (n, why) => { if (notes.length < 40) notes.push({ line: n, why }); };
  const set = (o, path, v, n, base) => {
    let x = o;
    for (const k of path.slice(0, -1)) x = x[k] ??= {};
    x[path.at(-1)] = v;
    where.push([[...base, ...path], n]);
  };
  const one = (label, value, n, inside) => {
    const k = norm(label), v = value.trim(), x = (inside && cur && UNDER.get(k)) || null, g = x || LINES.get(k);
    if (g && !(own(ROLES, k) && !x)) {
      const o = x ? cur.o : raw, base = x ? ['roles', cur.i] : [];
      known++;
      if (!v) return say(n, `"${label}" says nothing.`);
      if (!g.s.each && at(o, g.path) !== undefined) return say(n, `"${label}" is there twice: the first one counts.`);
      const y = read(v, g.s.each ? g.s.of : g.s);
      if (y === undefined) return say(n, `I don't understand "${plain(v, 40)}" for "${label}".${hint(g.s)}`);
      if (g.s.each) { const l = at(o, g.path) || []; set(o, g.path, [...l, y], n, base); where.push([[...base, ...g.path, l.length], n]); } else set(o, g.path, y, n, base);
      return undefined;
    }
    if (own(ROLES, k)) {
      known++;
      const none = /^(empty|none|nothing|-)?$/i.test(v);
      cur = { i: raw.roles.length, o: { role: k, places: [], instrument: none ? [] : v.split(/\s*[,|]\s*or\s+|\s*\|\s*(?:or\s+)?/i).slice(0, 20).map(readWish), plays: {} }, placed: false, n };
      delete cur.o.places;
      raw.roles.push(cur.o);
      where.push([['roles', cur.i], n]);
      return undefined;
    }
    if (k === 'key' || k === 'its key') {
      known++;
      const y = parseKey(v);
      if (!y || !/^[a-g]\s*[#b♯♭]?\s*(m|min|minor|maj|major)?$/iu.test(v)) return say(n, `I don't understand the key "${plain(v, 24)}". It looks like D minor or Bb major.`);
      const p = k === 'key' ? 'harmony' : 'piece';
      set(raw, [p, 'key'], v.replace(/\s*(m|min|minor|maj|major)$/i, ''), n, []);
      return set(raw, [p, 'mode'], y.mode, n, []);
    }
    if (k === 'id') { known++; return set(raw, ['id'], v, n, []); }
    if (k === 'format') { const m = /^([a-z-]+)\s+(\d{1,6})/i.exec(v); known++; if (m) version = [m[1].toLowerCase(), Number(m[2])]; return undefined; }
    if (SHOWN.has(k)) return undefined;
    return say(n, `I don't know "${plain(label, 40)}".${didYouMean(label, LABELS())}`);
  };
  const lines = text.split(/\r\n?|\n/).slice(0, 5000);
  lines.forEach((l, i) => {
    const n = i + 1, head = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l), item = /^(\s*)(?:[-*+•])\s+(.*)$/.exec(l);
    if (head) {
      if (head[1] === '#' && name === null) name = head[2];
      else { body = true; cur = null; }
      return;
    }
    if (!l.trim() || /^\s*\*[^*].*\*\s*$/.test(l) || /^\s*(-{3,}|\*{3,}|>.*|<!--.*-->)\s*$/.test(l)) return;
    if (!item) { if (!body && !known) about.push(l.trim()); else if (/^[^:]{1,40}:\s*\S/.test(l)) pairs(l.trim(), n, /^\s{2,}/.test(l) || !!cur); else say(n, `I didn't understand this line: "${plain(l, 40)}".`); return; }
    pairs(item[2], n, item[1].length > 0 || !!cur);
  });
  function pairs(t, n, inside) {
    // several to a line: "level: -9 dB, pan: L12"
    const first = /^\s*([^:]{1,60}?)\s*:\s*(.*)$/.exec(t);
    if (!first) return say(n, `I didn't understand this line: "${plain(t, 40)}". A line looks like "chords: one".`);
    if (!inside || !cur || !UNDER.has(norm(first[1]))) return one(first[1], first[2], n, inside);
    if (['empty because', 'where'].includes(norm(first[1]))) return one(first[1], first[2], n, true);
    let rest = t;
    const cuts = [0];
    for (const m of rest.matchAll(/,\s+(?=([A-Za-z][A-Za-z0-9 ]{0,40}?)\s*:)/g)) cuts.push(m.index);
    cuts.forEach((c, i) => { const p = rest.slice(c, cuts[i + 1]).replace(/^,\s+/, ''), m = /^\s*([^:]{1,60}?)\s*:\s*(.*)$/.exec(p); if (m) one(m[1], m[2], n, true); else say(n, `I didn't understand "${plain(p, 40)}".`); });
    return undefined;
  }
  if (name === null || known < 1) return { error: 'This doesn\'t look like a mood. It begins with "# " and a name, and has lines such as "- key: D minor".' };
  if (version) { if (version[0] !== FORMAT) return { error: `This is not a mood file: its format is "${plain(version[0], 30)}".` }; raw.version = version[1]; }
  raw.name = name;
  if (raw.id === undefined) raw.id = name;
  if (about.length) raw.about = about.join(' ');
  // a sound without a place takes the next free one
  const taken = new Set(raw.roles.flatMap((r) => r.places || []));
  for (const r of raw.roles) if (r.sound === undefined && !r.instrument.length) r.places ??= [];
  for (const r of raw.roles) if (!r.places) { r.places = []; if (r.instrument.length) for (let p = 1; p <= 16; p++) if (!taken.has(p)) { taken.add(p); r.places = [p]; break; } }
  const res = clean(raw, showNum);
  if (res.error) return res;
  // which line each remark is about
  const spots = where.map(([path, n]) => [path.reduce((s, k, i) => (typeof k === 'number' ? (at(raw, path.slice(0, i)).length > 1 ? `${s} ${k + 1}` : s) : s ? `${s}, ${k}` : k), ''), n]);
  for (const { at: spot, why } of res.notes) {
    const hit = spots.filter(([s]) => spot === s || spot.startsWith(`${s}, `) || spot.startsWith(`${s} `)).sort((a, b) => b[0].length - a[0].length)[0] || spots.filter(([s]) => s.startsWith(spot))[0], label = hit && labelAt(spot);
    notes.push({ line: hit ? hit[1] : null, why: `${label || (hit ? 'this' : spot || 'the file')} ${why}.`.replace(/\.\.$/, '.') });
  }
  notes.sort((a, b) => (a.line ?? 1e9) - (b.line ?? 1e9));
  return { file: res.file, notes };
}
const HINTS = { num: (s) => `It needs a number, such as ${showNum(s.def ?? 1, s)}`, span: (s) => `It looks like ${show(s.def, s)}`, notes: () => 'It looks like D4 to A5', yes: () => 'It needs yes or no', where: () => 'It looks like "18 right, 4 up, far", "behind left" or "all around"', recording: () => 'It looks like "E3 for 6.6 s; holds A D"', band: () => 'It looks like "peak -3 dB at 3 kHz, q 0.9"' };
const hint = (s) => (own(HINTS, s.t) ? ` ${HINTS[s.t](s)}.` : '');
/** The words of the line a remark is about. */
function labelAt(spot) {
  const keys = spot.split(', ').map((k) => k.replace(/ \d+$/, '')), inRole = keys[0] === 'roles', map = inRole ? UNDER : LINES, path = inRole ? keys.slice(1) : keys;
  const x = [...map.values()].find((y) => y.path.join() === path.join()) || [...map.values()].find((y) => path.join().startsWith(`${y.path.join()},`));
  return x ? `"${x.label}"` : null;
}

/** One remark as a person reads it. */
const sayNote = (n) => (n.line ? `Line ${n.line}: ${n.why}` : n.at ? `${n.at}: ${n.why}` : n.why);
/** A mood from text, in either spelling. */
const readMood = (text) => (typeof text === 'string' && /^\s*\{/.test(text) ? readJson(text) : readMd(text));

return { showNum, writeMd, readMd, sayNote, readMood };
})();

// ──────────── window/js/dna.js ────────────
AmbientLib['dna'] = (() => {
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The strand's layout as GENOME.md fixes it, and small helpers on codons. Pure: no DOM.

const LETTERS = 'ACGT';

/** Genes in strand order. `row` is only where the window draws them: one thread in two runs. */
const GENES = Object.freeze([
  { id: 'harmony', name: 'Harmony', codons: 8, row: 0, about: 'the chords, in order' },
  { id: 'time', name: 'Time', codons: 3, row: 0, about: 'how long chords last, and the pulse' },
  { id: 'pad', name: 'Pad', codons: 4, row: 0, about: 'how the long notes swell' },
  { id: 'bells', name: 'Bells', codons: 6, row: 1, about: 'the small bright tune' },
  { id: 'keys', name: 'Keys', codons: 5, row: 1, about: 'a softer second tune' },
  { id: 'drone', name: 'Drone', codons: 2, row: 1, about: 'the low held note' },
  { id: 'space', name: 'Space', codons: 4, row: 1, about: 'rests and breathing room' },
]);

/** One entry per codon: {gene, i, g (gene index), row}. */
const CODONS = Object.freeze(GENES.flatMap((gene, g) =>
  Array.from({ length: gene.codons }, (_, i) => ({ gene: gene.id, i, g, row: gene.row }))));

const FIRST = Object.freeze(Object.fromEntries(GENES.map((x) => [x.id, CODONS.findIndex((c) => c.gene === x.id)])));

/** The harmony is four chords and a varied repeat of the same four: chord i answers chord i ± 4. */
const HALF = 4;
const partner = (k) => (CODONS[k] && CODONS[k].gene === 'harmony' ? (k + HALF) % (HALF * 2) : -1);

/** The place in the strand (0–31) of a gene's codon, or -1. */
function codonIndex(gene, i) {
  const g = GENES.find((x) => x.id === gene);
  return g && Number.isInteger(i) && i >= 0 && i < g.codons ? FIRST[gene] + i : -1;
}

/** 'GAT' → 35. Anything odd reads as A. */
function codonValue(text) {
  let v = 0;
  for (let i = 0; i < 3; i++) v = v * 4 + Math.max(0, LETTERS.indexOf(text ? text[i] : 'A'));
  return v;
}

/** 35 → 'GAT'. */
function codonText(v) {
  return LETTERS[(v >> 4) & 3] + LETTERS[(v >> 2) & 3] + LETTERS[v & 3];
}

/** The 32 codon values of a strand (missing ones read as 0). */
function codonValues(dna) {
  const s = typeof dna === 'string' ? dna : '';
  return CODONS.map((_, i) => codonValue(s.slice(i * 3, i * 3 + 3)));
}

/** Which genes differ between two strands: [{gene, changed, of}], in strand order. */
function difference(a, b) {
  const x = codonValues(a);
  const y = codonValues(b);
  const out = [];
  GENES.forEach((gene) => {
    let n = 0;
    for (let i = 0; i < gene.codons; i++) if (x[FIRST[gene.id] + i] !== y[FIRST[gene.id] + i]) n++;
    if (n) out.push({ gene: gene.id, changed: n, of: gene.codons });
  });
  return out;
}

/** A relative's difference from the playing one: "differs in bells, pad, space", the most changed first. */
function differenceWords(a, b) {
  const d = difference(a, b).sort((x, y) => y.changed / y.of - x.changed / x.of);
  return d.length ? `differs in ${d.map((x) => x.gene).join(', ')}` : 'has the same strand';
}

return { LETTERS, GENES, CODONS, HALF, partner, codonIndex, codonValue, codonText, codonValues, difference, differenceWords };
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
