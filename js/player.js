// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The player: a mood fades in, another crossfades, and each piece crosses into its next round before it ends.
// Over http the fades run on the audio clock (Web Audio); opened as a file the browser doesn't allow that, so there the
// elements' own volume is moved instead. Both follow the same curve.

const FADE = { first: 4, change: 6, pause: 0.7, timer: 30 };

class Player {
  /** @param {{overlap: number, changed: () => void}} o */
  constructor({ overlap = 12, changed = () => {} }) {
    Object.assign(this, { overlap, changed });
    this.volume = 0.8;
    this.mood = null;       // what the page is on
    this.playing = false;
    this.waiting = false;   // asked for, not sounding yet
    this.error = '';
    this.endsAt = 0;        // when the timer stops it, ms
    this.token = 0;
    this.decks = Array.from({ length: 4 }, () => this.deck());
    this.top = null;        // the deck that carries the mood
    this.master = { from: 1, to: 1, at: 0, sec: 0 };
    this.web = /^http/.test(location.protocol) && !!(window.AudioContext || window.webkitAudioContext);
  }

  deck() {
    const el = new Audio();
    el.preload = 'auto';
    const d = { el, ramp: { from: 0, to: 0, at: 0, sec: 0 }, gain: null, busy: false };
    el.addEventListener('timeupdate', () => this.round(d));
    el.addEventListener('ended', () => { if (d === this.top && this.playing) this.next(d); else this.free(d); });
    return d;
  }

  /** Must run inside a click: browsers only let sound start from one. */
  unlock() {
    if (this.web && !this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.out = this.ctx.createGain();
      this.meter = this.ctx.createAnalyser();
      this.meter.fftSize = 2048;
      this.out.connect(this.meter).connect(this.ctx.destination);
      this.out.gain.value = this.volume;
      for (const d of this.decks) {
        d.gain = this.ctx.createGain();
        d.gain.gain.value = 0;
        this.ctx.createMediaElementSource(d.el).connect(d.gain).connect(this.out);
      }
    }
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume();
    if (!this.unlocked) {   // every element has to have been started by a click once, for the ones that follow by themselves
      this.unlocked = true;
      const silence = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
      for (const d of this.decks) { d.el.src = silence; d.el.play().catch(() => {}); }
    }
  }

  now() { return this.ctx ? this.ctx.currentTime : performance.now() / 1000; }

  /** Where a ramp is at time t: a quarter of a sine either way, so that two that cross stay equally loud. */
  static value(r, t) {
    const x = r.sec ? Math.min(1, Math.max(0, (t - r.at) / r.sec)) : 1;
    return r.to >= r.from ? r.from + (r.to - r.from) * Math.sin(x * Math.PI / 2) : r.to + (r.from - r.to) * Math.cos(x * Math.PI / 2);
  }

  ramp(holder, key, node, to, sec) {
    const t = this.now();
    const r = { from: Player.value(holder[key], t), to, at: t, sec };
    holder[key] = r;
    if (node) {
      const curve = Float32Array.from({ length: 65 }, (_, i) => Player.value(r, t + sec * i / 64) * (holder === this ? this.volume : 1));
      node.gain.cancelScheduledValues(0);
      node.gain.setValueCurveAtTime(curve, t, Math.max(0.02, sec));
    } else this.drive();
  }

  fade(d, to, sec) { this.ramp(d, 'ramp', d.gain, to, sec); }

  /** Without Web Audio: move the elements' volume, many times a second while something changes. */
  drive() {
    if (this.web || this.driver) return;   // with Web Audio the elements stay at full volume
    const step = () => {
      const t = this.now(), m = Player.value(this.master, t) * this.volume;
      for (const d of this.decks) d.el.volume = Math.min(1, Math.max(0, Player.value(d.ramp, t) * m));
      if ([this.master, ...this.decks.map((d) => d.ramp)].every((r) => t > r.at + r.sec)) { clearInterval(this.driver); this.driver = 0; }
    };
    this.driver = setInterval(step, 40);
    step();
  }

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.ctx) {
      const g = this.out.gain, t = this.now();
      g.cancelScheduledValues(0);
      g.setTargetAtTime(Player.value(this.master, t + this.master.sec) * this.volume, t, 0.04);
    } else this.drive();
  }

  free(d) {
    d.busy = false;
    d.el.pause();
    if (d === this.top) this.top = null;
  }

  spare() {
    return this.decks.find((d) => !d.busy) || this.decks.filter((d) => d !== this.top).sort((a, b) => Player.value(a.ramp, this.now()) - Player.value(b.ramp, this.now()))[0];
  }

  /** Put a take on a free deck and wait until it runs. */
  async start(url) {
    const d = this.spare();
    d.busy = true;
    clearTimeout(d.timer);
    d.url = url;
    d.handed = false;
    this.fade(d, 0, 0);
    d.el.src = url;
    try { await d.el.play(); } catch (e) { if (d.url === url) d.busy = false; throw e; }
    return d;
  }

  drop(d, sec) {
    this.fade(d, 0, sec);
    clearTimeout(d.timer);
    d.timer = setTimeout(() => this.free(d), sec * 1000 + 120);
  }

  /** Choose a mood: {id, label, takes}. The one that plays goes on until the new one is really there. */
  async play(mood) {
    this.unlock();
    const token = ++this.token;
    const again = this.mood && this.mood.id === mood.id && this.top;
    const before = this.top && this.playing ? this.top.mood : null;
    this.mood = mood;
    this.error = '';
    if (again) return this.resume();
    this.waiting = true;
    this.changed();
    const take = Math.floor(Math.random() * mood.takes.length);
    let d;
    try { d = await this.start(mood.takes[take]); } catch (e) {
      if (token !== this.token) return undefined;
      this.waiting = false;
      this.error = `${mood.label} could not be played.`;
      if (before) this.mood = before;          // it never stopped
      this.changed();
      return undefined;
    }
    if (token !== this.token) { this.free(d); return undefined; }
    const old = this.decks.filter((x) => x !== d && x.busy);
    const live = this.playing && old.length;
    for (const x of old) if (live) this.drop(x, FADE.change); else this.free(x);
    d.take = take;
    d.mood = mood;
    this.top = d;
    this.ramp(this, 'master', this.ctx ? this.out : null, 1, live ? 0.2 : 0);
    this.fade(d, 1, live ? FADE.change : FADE.first);
    this.playing = true;
    this.waiting = false;
    this.changed();
    return undefined;
  }

  /** How long two rounds of a mood sound together: a piece with a beat (overlap in moods.json) takes a short one. */
  crossing(d) { return Math.min(d.mood?.overlap ?? this.overlap, d.el.duration / 3); }

  /** Before a take ends the next round comes in, at equal power: together they are as loud as one. */
  round(d) {
    const cross = this.crossing(d), left = d.el.duration - d.el.currentTime;
    if (d === this.top && this.playing && !d.handed && left < cross) this.next(d);
  }

  async next(d) {
    const { mood } = this, token = this.token;
    d.handed = true;
    const take = (d.take + 1) % mood.takes.length;
    try {
      const n = await this.start(mood.takes[take]);
      if (token !== this.token) { if (n !== this.top) this.free(n); return; }
      n.take = take;
      n.mood = mood;
      this.top = n;
      const sec = Math.min(this.crossing(d), Math.max(0.5, d.el.duration - d.el.currentTime - 0.05));
      this.fade(n, 1, sec);
      this.drop(d, sec);
      this.rounds = (this.rounds || 0) + 1;
    } catch { d.handed = false; }
  }

  pause(sec = FADE.pause) {
    if (!this.playing) return;
    this.playing = false;
    this.token++;
    this.waiting = false;
    this.ramp(this, 'master', this.ctx ? this.out : null, 0, sec);
    clearTimeout(this.stopper);
    this.stopper = setTimeout(() => { for (const d of this.decks) if (d.busy) d.el.pause(); }, sec * 1000 + 80);
    this.setTimer(0);
    this.changed();
  }

  resume() {
    if (this.playing || !this.mood) return undefined;
    if (!this.top) return this.play(this.mood);
    this.unlock();
    clearTimeout(this.stopper);
    for (const d of this.decks) if (d.busy) d.el.play().catch(() => {});
    this.playing = true;
    this.ramp(this, 'master', this.ctx ? this.out : null, 1, 1.6);
    this.changed();
    return undefined;
  }

  /** Fade away after so many seconds; 0 = never. */
  setTimer(sec) {
    clearTimeout(this.timer);
    this.endsAt = sec ? Date.now() + sec * 1000 : 0;
    if (sec) {
      const tail = Math.min(FADE.timer, sec / 2);
      this.timer = setTimeout(() => this.pause(tail), (sec - tail) * 1000);
    }
    this.changed();
  }

  /** How loud it is just now, about 0 to 1, for the light on the page; null when that can't be known. */
  level() {
    if (!this.meter || !this.playing) return null;
    this.buffer ||= new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(this.buffer);
    let s = 0;
    for (const x of this.buffer) s += x * x;
    const db = 10 * Math.log10(s / this.buffer.length / Math.max(0.0025, this.volume * this.volume) + 1e-9);
    return Math.min(1, Math.max(0, (db + 35) / 15));
  }
}
