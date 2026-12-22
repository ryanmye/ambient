// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The strand on the page: the plugin's knots on its thread, laid out for a page. The first eight cords, the chords, are
// large and can be pulled; the other twenty-four hang small beside each other with their names. The knots, the letters
// and what they mean come from the plugin (ambient-lib.js); the drawing of cords follows its window/js/strand.js.

const DYES = {
  dark: { dye: ['#c4634d', '#6f93b5', '#c9a650', '#7c9f71'], lit: ['#ff9a7f', '#a9d0f2', '#ffdf87', '#b2dba4'], deep: ['#7c3526', '#3f5c77', '#8d7132', '#486440'],
    cord: '#857567', ply: '#b8a896', thread: '#cfc1ad', threadPly: '#8f806f' },
  light: { dye: ['#b04c36', '#3f6c96', '#b58a1c', '#54794a'], lit: ['#cf5638', '#3a7ab2', '#cf9b1f', '#538746'], deep: ['#7a2a19', '#1f4465', '#775707', '#2f4f28'],
    cord: '#8d7f72', ply: '#c0b5a9', thread: '#5d4f43', threadPly: '#a39587' },
};

function strokes(ctx, list, path) {
  for (const [style, width, dash] of list) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    path();
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** One cord with its three knots; (x, y) is where it is tied, `drop` how far down the first knot is. */
function drawCord(ctx, x, y, drop, s, value, look, level, sway) {
  const end = y + drop + 55 * s;
  strokes(ctx, [[look.cord, 2.4 * s, []], [look.ply, 1.1 * s, [2.4 * s, 3.2 * s]]], () => {
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + sway * 0.2, y + drop * 0.6, x + sway, end);
  });
  strokes(ctx, [[look.cord, Math.max(0.6, s), []]], () => {
    for (const f of [-2.6, 0, 2.6]) { ctx.moveTo(x + sway, end - 2 * s); ctx.lineTo(x + sway + f * s, end + 5 * s); }
  });
  strokes(ctx, [[look.cord, 2.4 * s, []]], () => { ctx.moveTo(x - 2.4 * s, y - 3 * s); ctx.lineTo(x - 1.4 * s, y + 3.6 * s); ctx.moveTo(x + 1.6 * s, y - 3 * s); ctx.lineTo(x + 1.8 * s, y + 3.6 * s); });
  [(value >> 4) & 3, (value >> 2) & 3, value & 3].forEach((letter, j) => {
    const ky = y + drop + j * 21 * s, u = (ky - y) / (end - y);
    ctx.save();
    ctx.translate(x + sway * u * u, ky);
    ctx.scale(s * (1 + 0.12 * level), s * (1 + 0.12 * level));
    AmbientLib.knots.drawKnot(ctx, letter, look, level);
    ctx.restore();
  });
}

function fit(canvas, w, h) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

class Cords {
  /** @param {{box: HTMLElement, canvas: HTMLCanvasElement, still: () => boolean, look: () => object, pulled: (i: number, value: number, done: boolean) => void, shown: (i: number) => void}} o */
  constructor(o) {
    Object.assign(this, o);
    this.values = Array(8).fill(0);
    this.cords = this.values.map(() => ({ drop: 0, swing: 0, level: 0 }));
    this.at = 0;
    this.drag = null;
    this.els = this.values.map((_, i) => {
      const el = document.createElement('div');
      el.className = 'cord';
      el.tabIndex = i ? -1 : 0;
      el.setAttribute('role', 'slider');
      el.setAttribute('aria-orientation', 'vertical');
      el.setAttribute('aria-valuemin', 0);
      el.setAttribute('aria-valuemax', 63);
      el.setAttribute('aria-label', `Chord ${i + 1} of 8`);
      el.innerHTML = '<span aria-hidden="true"></span>';
      el.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        this.drag = { i, y: e.clientY, was: this.values[i], id: e.pointerId };
        el.setPointerCapture(e.pointerId);
        this.pick(i);
      });
      el.addEventListener('pointermove', (e) => {
        const d = this.drag;
        if (!d || d.id !== e.pointerId) return;
        const v = Math.min(63, Math.max(0, d.was - Math.round((e.clientY - d.y) / 4)));
        if (v !== this.values[i]) this.put(i, v, false);
      });
      const up = () => { if (this.drag && this.drag.i === i) { const moved = this.values[i] !== this.drag.was; this.drag = null; this.cords[i].swing = 1; if (moved) this.pulled(i, this.values[i], true); this.wake(); } };
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, up);
      el.addEventListener('focus', () => this.pick(i));
      el.addEventListener('keydown', (e) => {
        const step = { ArrowUp: 1, ArrowDown: -1, PageUp: 8, PageDown: -8 }[e.key];
        const go = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: 7 }[e.key];
        if (step) { e.preventDefault(); this.cords[i].swing = 0.7; this.put(i, Math.min(63, Math.max(0, this.values[i] + step)), true); }
        if (go !== undefined && this.els[go]) { e.preventDefault(); this.els[go].focus(); }
      });
      this.box.append(el);
      return el;
    });
  }

  pick(i) {
    this.at = i;
    this.els.forEach((el, k) => { el.tabIndex = k === i ? 0 : -1; el.classList.toggle('on', k === i); });
    this.shown(i);
    this.wake();
  }

  put(i, v, done) {
    this.values[i] = v;
    this.pulled(i, v, done);
    this.wake();
  }

  /** @param {number[]} values the first eight codons @param {{name, tones}[]} chords @param {boolean} one only the first sounds */
  set(values, chords, one) {
    values.slice(0, 8).forEach((v, i) => { if (v !== this.values[i] && !(this.drag && this.drag.i === i)) { this.values[i] = v; this.cords[i].swing = 0.8; } });
    this.one = one;
    this.els.forEach((el, i) => {
      el.firstChild.textContent = chords[i].name;
      el.classList.toggle('rest', one && i > 0);
      el.setAttribute('aria-valuenow', this.values[i]);
      el.setAttribute('aria-valuetext', `${chords[i].name}: ${chords[i].tones.join(', ')}`);
    });
    this.wake();
  }

  layout() {
    this.w = this.box.clientWidth;
    this.h = this.box.clientHeight;
    this.size = Math.min(1.75, Math.max(1.15, this.w / 640));
    this.sag = 6 + this.w * 0.012;
    this.ctx = null;
    this.wake();
  }

  wake() { if (!this.raf && this.w) { this.last = performance.now(); this.raf = requestAnimationFrame((t) => this.frame(t)); } }

  frame(now) {
    this.raf = 0;
    const dt = Math.min(0.05, (now - this.last) / 1000), t = now / 1000, still = this.still();
    this.last = now;
    const ctx = fit(this.canvas, this.w, this.h);
    const look = this.look(), s = this.size, top = 44, pitch = this.w / 8;
    const thread = (x) => top + 4 * this.sag * (x / this.w) * (1 - x / this.w);
    let moving = false;
    this.cords.forEach((c, i) => {
      const room = Math.max(20, this.h - top - this.sag - 78 * s);
      const to = 16 * s + room * (1 - this.values[i] / 63);
      c.drop = still || !c.drop ? to : c.drop + (to - c.drop) * (1 - Math.exp(-dt * 11));
      const lit = i === this.at ? 1 : 0;
      c.level = still ? lit : c.level + (lit - c.level) * (1 - Math.exp(-dt * 7));
      c.swing = still || c.swing < 0.02 ? 0 : c.swing * Math.exp(-dt * 1.6);
      if (Math.abs(to - c.drop) > 0.3 || c.swing || Math.abs(lit - c.level) > 0.02) moving = true;
      const x = pitch * (i + 0.5);
      ctx.globalAlpha = this.one && i > 0 && i !== this.at ? 0.66 : 1;
      drawCord(ctx, x, thread(x), c.drop, s, this.values[i], look, c.level, Math.sin(t * 2.6 + i) * c.swing * 5);
    });
    ctx.globalAlpha = 1;
    strokes(ctx, [[look.thread, 4, []], [look.threadPly, 1.6, [4, 5]]], () => { for (let x = -6; x <= this.w + 6; x += 6) ctx.lineTo(x, thread(x)); });
    if (moving) this.raf = requestAnimationFrame((n) => this.frame(n));
  }
}

/** One gene in small: its cords on a bit of thread. */
function drawGene(canvas, values, look, silent) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w) return;
  const ctx = fit(canvas, w, h);
  const s = 0.62, pitch = 23;
  ctx.globalAlpha = silent ? 0.35 : 1;
  values.forEach((v, i) => drawCord(ctx, 13 + i * pitch, 6, 9 + 24 * (1 - v / 63), s, v, look, 0, 0));
  strokes(ctx, [[look.thread, 2.4, []], [look.threadPly, 1, [3, 4]]], () => { ctx.moveTo(0, 6); ctx.lineTo(13 * 2 + (values.length - 1) * pitch, 6); });
}
