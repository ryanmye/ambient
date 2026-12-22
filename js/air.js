// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// How a cloth moves: a sheet that hangs from its thread, pulled straight by its own weight, with air on both sides. The
// weight of what hangs below makes a wave quick near the thread and slow, wide and tall near the hem, as in a real
// curtain; the air takes its strength, so it is over in three or four seconds. Everything else is a push: the puff of
// air when a mood is chosen, the music's slow loudness, and each mood's own weather (`air` in looks.js).
//
// Units: u and v run 0–1 across and down the cloth, z is how far it stands out towards you, in points.

const SHEET = { NX: 18, NY: 22, STEP: 1 / 60, PULL: 0.62 };   // PULL: how heavy; a wave needs about a second and a half to the hem

/** Smooth random values between -1 and 1 that never come round again within an evening. */
function drift(x, y, seed) {
  const h = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
  const f = a * a * (3 - 2 * a), g = b * b * (3 - 2 * b);
  const top = h(i, j) + (h(i + 1, j) - h(i, j)) * f, low = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * f;
  return (top + (low - top) * g) * 2 - 1;
}

class Sheet {
  /** @param {{give: number, damp: number, breeze: number, lift: number, drops?: number, gusts?: number}} air @param {number} seed */
  constructor(air, seed) {
    this.air = air;
    this.seed = seed;
    const n = (SHEET.NX + 1) * (SHEET.NY + 1);
    this.z = new Float32Array(n);
    this.vel = new Float32Array(n);
    this.push = new Float32Array(n);
    /** What the shader reads for each corner of the mesh: z, how far the hem side is lifted, slope down, slope across. */
    this.out = new Float32Array(n * 4);
    this.puffs = [];
    this.dent = { u: 0.5, v: 0.5, now: 0, to: 0 };
    this.time = 0;
    this.left = 0;
    this.speed = 0;          // the fastest corner, points a second
    this.gust = null;
    this.nextGust = 4;
    this.gap = 0;            // how far a slit opens by itself
  }

  /** A puff of air that arrives at (u, v) and runs down to the hem. */
  puff(u, v, strength, delay = 0) {
    this.puffs = this.puffs.filter((p) => p.from + 3 > this.time).slice(-3);
    const at = Math.min(0.72, Math.max(0.04, v)), way = 1.1 - at; // the shorter its way, the sooner and stronger it blows
    this.puffs.push({ u, at, force: 840 * strength / way ** 0.85, soft: 0.55 * way, from: this.time + delay });
  }

  /** The nearest part gives way to a hand; `on` false lets it come back. */
  touch(u, v, on) {
    if (on) { this.dent.u = u; this.dent.v = v; }
    this.dent.to = on ? 1 : 0;
  }

  /**
   * @param {number} dt seconds @param {{weather: number, swell: number}} o both 0–1: is its mood in the air, how loud it is now
   * @returns {boolean} whether it still moves
   */
  move(dt, { weather, swell }) {
    this.left = Math.min(0.1, this.left + dt);
    while (this.left >= SHEET.STEP) { this.left -= SHEET.STEP; this.step(weather, swell); }
    const d = this.dent;
    d.now += (d.to - d.now) * (1 - Math.exp(-dt * (d.to ? 7 : 3.2)));
    if (Math.abs(d.to - d.now) < 0.004) d.now = d.to;
    return this.speed > 0.3 || this.puffs.length > 0 || d.now !== d.to;
  }

  step(weather, swell) {
    const { NX, NY, STEP, PULL } = SHEET, { air, z, vel, push } = this, W = NX + 1;
    const t = (this.time += STEP);
    push.fill(0);
    this.puffs = this.puffs.filter((p) => t < p.from + 3);
    for (const p of this.puffs) {
      const age = t - p.from;
      if (age < 0) continue;
      // it runs just as fast as a wave does in this cloth, so it is one wave that it raises, and lets go of near the hem
      p.at += Math.sqrt(PULL * Math.max(0.2, 1.1 - 0.8 * p.at)) * STEP;
      if (p.at > 1.3) { p.from = -9; continue; }
      const rise = Math.min(1, age / p.soft), force = p.force * air.give * rise * rise * (3 - 2 * rise) * (1.15 - 0.95 * Math.min(1, p.at));
      const wide = 0.32 + 0.5 * age;
      for (let x = 0; x <= NX; x++) {
        const side = Math.abs(x / NX - p.u), at = p.at - 0.17 * side, a = force * (0.25 + 0.75 * Math.exp(-((side / wide) ** 2)));   // an arc around the hand
        for (let y = 1; y <= NY; y++) {
          const d = (y / NY - at) / 0.16;
          if (d < 2.8 && d > -2.8) push[y * W + x] += a * d * Math.exp(-d * d);     // pushes out in front, lets back in behind
        }
      }
    }
    let gust = 0;
    if (weather > 0.02) {
      const breeze = 34 * air.breeze * weather, lift = 13 * air.lift * swell * weather;
      if (air.gusts) {
        if (!this.gust && t > this.nextGust) this.gust = { from: t, way: Math.random() < 0.5 ? 1 : -1, strength: (0.5 + 0.5 * Math.random()) * air.gusts, sec: 2.6 + Math.random() * 1.6 };
        if (this.gust) {
          const k = (t - this.gust.from) / this.gust.sec;
          if (k >= 1) { this.gust = null; this.nextGust = t + 6 + 13 * Math.random(); } else gust = this.gust.strength * Math.sin(k * Math.PI) ** 2 * weather;
        }
      }
      for (let y = 1; y <= NY; y++) {
        const v = y / NY;
        for (let x = 0; x <= NX; x++) {
          const u = x / NX;
          let f = lift * v + breeze * drift(u * 0.9 + t * 0.07, v * 0.8 - t * 0.16, this.seed);
          if (gust) { const c = (t - this.gust.from) / this.gust.sec * 1.8 - 0.4; f += 44 * gust * Math.exp(-((((this.gust.way > 0 ? u : 1 - u) - c) / 0.42) ** 2)) * (0.25 + 0.75 * v); }
          push[y * W + x] += f;
        }
      }
      // heavy drops: each one a small knock
      if (air.drops && Math.random() < STEP * 1.7 * air.drops * weather) {
        const du = Math.random(), dv = 0.15 + 0.8 * Math.random(), k = 7 + 9 * Math.random();
        for (let y = 1; y <= NY; y++) for (let x = 0; x <= NX; x++) vel[y * W + x] -= k * Math.exp(-(((x / NX - du) / 0.12) ** 2) - (((y / NY - dv) / 0.07) ** 2));
      }
    }
    this.gap += (gust * 9 + Math.abs(z[NY * W + NX / 2]) * 0.16 - this.gap) * 0.06;

    let speed = 0;
    const down = PULL * NY * NY, across = 0.8 * NX * NX, still = Math.exp(-air.damp * STEP);
    for (let y = 1; y <= NY; y++) {
      // how hard the cloth is pulled straight just above and just below here: the weight that hangs under it
      const above = 1.1 - 0.8 * ((y - 0.5) / NY), below = 1.1 - 0.8 * ((y + 0.5) / NY);
      for (let x = 0; x <= NX; x++) {
        const i = y * W + x, here = z[i], v = vel[i];
        const up = here - z[i - W], dn = y < NY ? z[i + W] - here : 0;
        const l = x ? z[i - 1] : here, r = x < NX ? z[i + 1] : here;
        // the air also smooths small crinkles
        const crease = vel[i - W] + (y < NY ? vel[i + W] : v) + (x ? vel[i - 1] : v) + (x < NX ? vel[i + 1] : v) - 4 * v;
        push[i] += down * (below * dn - above * up) + across * (l + r - 2 * here) + 3.2 * crease;
      }
    }
    for (let i = W; i < z.length; i++) {
      vel[i] = (vel[i] + push[i] * STEP) * still;
      z[i] += vel[i] * STEP;
      const s = Math.abs(vel[i]);
      if (s > speed) speed = s;
    }
    this.speed = speed;
  }

  /** Fill `out` for a cloth of w × h points. */
  shape(w, h) {
    const { NX, NY } = SHEET, { z, out, dent } = this, W = NX + 1;
    const hollow = -9 * dent.now * Math.sqrt(this.air.give), ru = 62 / w, rv = 62 / h;
    const at = this.total ||= new Float32Array(z.length);
    for (let y = 0, i = 0; y <= NY; y++) for (let x = 0; x <= NX; x++, i++) {
      at[i] = z[i];
      if (hollow && y) at[i] += hollow * Math.exp(-(((x / NX - dent.u) / ru) ** 2) - (((y / NY - dent.v) / rv) ** 2));
    }
    for (let x = 0; x <= NX; x++) {
      let lift = 0;
      for (let y = 0; y <= NY; y++) {
        const i = y * W + x;
        const step = y ? (at[i] - at[i - W]) * NY / h : 0;
        lift += 0.5 * Math.min(0.2, step * step) * h / NY;     // a bent cloth is as long as before, so its hem comes up
        out[i * 4] = at[i];
        out[i * 4 + 1] = lift;
        out[i * 4 + 2] = (at[Math.min(NY, y + 1) * W + x] - at[Math.max(0, y - 1) * W + x]) * NY / h / (y && y < NY ? 2 : 1);
        out[i * 4 + 3] = (at[y * W + Math.min(NX, x + 1)] - at[y * W + Math.max(0, x - 1)]) * NX / w / (x && x < NX ? 2 : 1);
      }
    }
    return out;
  }

  /** Hang straight at once (reduced motion). */
  rest() {
    this.z.fill(0);
    this.vel.fill(0);
    this.puffs = [];
    this.dent.now = this.dent.to = this.speed = this.gap = 0;
  }
}
