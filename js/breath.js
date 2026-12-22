// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Ten minutes of the tide, as the water line on a long cloth: the curve is the plugin's own (lib/tide.js), the same
// kind of wave its music rises and falls with. The beads are a sketch of how many notes there are, not a recording.

class Breath {
  /** @param {HTMLCanvasElement} cloth @param {HTMLCanvasElement} beads drawn over it */
  constructor(cloth, beads) {
    this.cloth = cloth;
    this.beads = beads;
    try { this.gl = new Cloths(cloth, 96); } catch { this.gl = null; }
  }

  /** @param {number} size pixels to a point @returns {number} how many minutes fit */
  layout(size) {
    this.w = this.beads.clientWidth;
    this.h = this.beads.clientHeight;
    const minutes = this.w < 700 ? 5 : 10;
    this.span = minutes * 60;
    const tide = new AmbientLib.tide.Tide({ seed: 11 });
    this.level = (x) => tide.at((x / this.w) * this.span + 6).level;
    this.heights = Float32Array.from({ length: 49 }, (_, i) => this.level((i / 48) * this.w));
    this.gl?.resize(this.w, this.h, size);
    return minutes;
  }

  y(l) { return (this.h - 8) * (0.83 - 0.58 * l); }

  draw(look, lit, t, day) {
    if (!this.w) return;
    if (this.gl) { this.gl.drawTide(this.heights, look, lit, t, day); return; }
    const ctx = fit(this.cloth, this.w, this.h);
    ctx.fillStyle = `rgb(${look.a.map((x) => Math.round(x * 255))})`;
    ctx.beginPath();
    ctx.moveTo(0, this.h);
    for (let x = 0; x <= this.w; x += 3) ctx.lineTo(x, this.y(this.level(x)));
    ctx.lineTo(this.w, this.h);
    ctx.fill();
  }

  /** Rain for a while, and the notes: more of them as it rises. */
  sketch(ink, day) {
    if (!this.w) return;
    const { w, h, span } = this, rng = new AmbientLib.rng.Rng(77);
    const ctx = fit(this.beads, w, h);
    ctx.strokeStyle = day ? 'rgba(40,60,80,.4)' : 'rgba(255,255,255,.34)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < w * 0.5; i++) {
      const u = rng.range(0.53, 0.97), x = u * w;
      if (!rng.chance(Math.min(1, (u - 0.53) / 0.14, (0.97 - u) / 0.14))) continue;
      const y = rng.range(16, this.y(this.level(x)) - 34), l = rng.range(5, 15);
      if (y > 14) { ctx.moveTo(x, y); ctx.lineTo(x, y + l); }
    }
    ctx.stroke();
    for (let s = 4; s < span - 3;) {
      const x = (s / span) * w, l = this.level(x), k = 0.42 + 0.22 * l;
      ctx.save();
      ctx.translate(x, Math.max(18, this.y(l) - 16 - rng.range(0, 40) * (0.3 + l)));
      ctx.scale(k, k);
      ctx.globalAlpha = 0.7 + 0.3 * l;
      AmbientLib.knots.drawKnot(ctx, rng.int(0, 3), ink, l > 0.6 ? 0.8 : 0.3);
      ctx.restore();
      s += rng.range(0.6, 1.4) * (60 / (4 + 11 * l));
    }
  }
}
