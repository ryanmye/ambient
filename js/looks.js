// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The worlds of the moods are the plugin's own (ambient-look.js); here is what the page adds to them: the cloth that hangs for
// each mood, and a darker or lighter take of a world for someone who asked the page to stay dark or light.

/** How each mood's cloth looks. a and c: what the dye lets through at the top and at the hem; b (and w): the pattern, kept clear of
 *  it; pattern: its place in cloth.js; wind: how much the pattern itself drifts; picture: where the plugin's picture sits on it, 'top',
 *  'hem' or 0–1 from top to hem; span: how much of its width a closed cloth shows; scene: with the sky of its card, which melts into the dye. air is how the cloth takes the air (air.js): give (how easily it is moved), damp (how soon it is still
 *  again), breeze (its own slow air while it plays), lift (how much a swell of the music raises it), drops (small knocks), gusts. */
const CLOTHS = {
  rain: { a: '#5a99a3', c: '#2c5e66', b: '#a6dcf0', pattern: 0, wind: 0.45, air: { give: 0.75, damp: 2.9, breeze: 0.1, lift: 0.6, drops: 1 } },
  morning: { a: '#fccb84', c: '#e97b43', b: '#ffe9bf', pattern: 1, wind: 0.6, picture: 0.6, air: { give: 1.1, damp: 1.8, breeze: 0.6, lift: 1.3 } },
  night: { a: '#1a306e', c: '#2c56b4', b: '#dde4f0', pattern: 2, wind: 0.3, picture: 0.25, air: { give: 0.85, damp: 2.3, breeze: 0.05, lift: 0.5 } },
  garden: { a: '#cdeea0', c: '#7cc84a', b: '#f3ffdc', pattern: 5, wind: 0.75, picture: 'hem', air: { give: 1.15, damp: 1.8, breeze: 0.8, lift: 1.2 } },
  ethereal: { a: '#c9d6f2', c: '#9db6e6', b: '#ffffff', pattern: 6, wind: 0.45, picture: 0.45, air: { give: 1.2, damp: 1.8, breeze: 0.6, lift: 1.3 } },
  veil: { a: '#a9d8dc', c: '#8cc8cf', b: '#fbffff', pattern: 7, wind: 1.0, picture: 'top', air: { give: 1.3, damp: 1.7, breeze: 0.9, lift: 1.5 } },
  alley: { a: '#1d0a14', c: '#0d0812', b: '#ff3148', w: '#2fd6dc', pattern: 8, wind: 0.25, picture: 'top', air: { give: 1, damp: 2, breeze: 0.15, lift: 0.7, gusts: 1 } },
  cavern: { a: '#22333e', c: '#4b6c7e', b: '#c4e8ef', pattern: 9, wind: 0.1, picture: 'top', air: { give: 0.7, damp: 2.6, breeze: 0.05, lift: 0.4 } },
  dock: { a: '#0c1236', c: '#101a4c', b: '#ffc98a', w: '#5fd8ff', pattern: 15, wind: 0.3, picture: 'hem', span: 86, scene: true, air: { give: 0.75, damp: 2.4, breeze: 0.08, lift: 0.8, gusts: 1 } },
  immortals: { a: '#06264e', c: '#1f8f86', b: '#d8f0b0', pattern: 16, wind: 0.5, picture: 0.42, span: 76, scene: true, air: { give: 1.2, damp: 1.8, breeze: 0.6, lift: 1.3 } },
  space: { a: '#1c1250', c: '#0d0828', b: '#f3e6bd', pattern: 12, wind: 0.08, picture: 0.4, span: 74, air: { give: 0.8, damp: 2.3, breeze: 0.08, lift: 0.5 } },
  reentry: { a: '#0d0b1c', c: '#4f9bea', b: '#ffe9c6', w: '#ff7d63', pattern: 13, wind: 0.3, air: { give: 0.95, damp: 2.1, breeze: 0.25, lift: 1.2 } },
};
/** Any other mood gets a plain cloth in its own colours, with its picture. */
function clothOf(id) {
  if (CLOTHS[id]) return CLOTHS[id];
  const w = AmbientLib.looks.lookOf(id);
  return (CLOTHS[id] = { a: w.dark ? AmbientLib.looks.mix(w.top, w.air, 0.35) : w.top, c: AmbientLib.looks.mix(w.ground, w.air, 0.4), b: w.lamp, pattern: 14, wind: 0.2, picture: 0.45, air: { give: 1, damp: 2, breeze: 0.2, lift: 0.8 } });
}

const { WORLDS } = AmbientLib.looks;
// before anything plays: undyed wool, by lamplight or by day
WORLDS['none/dark'] = { top: '#191715', ground: '#110f0e', ink: '#f0eae0', air: '#8d8371', lamp: '#cfc6b4', dye: ['#c4634d', '#6f93b5', '#c9a650', '#7c9f71'] };
WORLDS['none/light'] = { top: '#eeede8', ground: '#e2e1da', ink: '#211c18', air: '#b9ae98', lamp: '#fffdf6', dye: ['#b04c36', '#3f6c96', '#b58a1c', '#54794a'] };

/** @param {string|null} id a mood, or none @param {'mood'|'dark'|'light'} how as the mood is, or always dark or light */
function worldOf(id, how) {
  const { lookOf, mix } = AmbientLib.looks;
  if (!id) return lookOf(`none/${how === 'light' ? 'light' : 'dark'}`);
  const own = lookOf(id);
  if (how === 'mood' || own.dark === (how === 'dark')) return own;
  const key = `${id}/${how}`, w = WORLDS[id], far = how === 'dark' ? '#000000' : '#ffffff', hue = AmbientLib.looks.contrast(w.air, '#ffffff') < 1.3 ? mix(w.top, '#000000', 0.25) : w.air, air = how === 'dark' ? hue : mix(w.air, '#a09c94', 0.6);
  WORLDS[key] ||= { ...w, air, top: mix(air, far, how === 'dark' ? 0.76 : 0.82), ground: mix(air, far, how === 'dark' ? 0.86 : 0.7), ink: how === 'dark' ? '#f4f0e6' : mix(w.air, '#000000', 0.86) };
  return lookOf(key);
}

/** How strong the light of the room may get at its brightest (its opacity), so that the quieter words can still be read in it. */
function lightOf(world) {
  const { contrast, mix } = AmbientLib.looks;
  for (let k = 0.36; k > 0.1; k -= 0.02) if ([world.top, world.ground].every((g) => contrast(world.soft, mix(g, world.air, k * 0.8)) >= 4.5)) return k;
  return 0.1;
}

const rgbs = new Map();
/** '#rrggbb' as three numbers from 0 to 1. */
const hexRgb = (h) => { if (!rgbs.has(h)) rgbs.set(h, [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)); return rgbs.get(h); };

/** A canvas made ready to draw on in points. */
function fit(canvas, w, h) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}
