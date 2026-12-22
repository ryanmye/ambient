// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The page: ties the cloths, the player, the strand and the text together.

(async () => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const root = document.documentElement;
  // Reduced motion: nothing moves by itself, only the light changes. And on a machine that finds the cloth heavy it is drawn
  // coarser, then less often, and in the end it hangs still too.
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const ease = {
    level: 0, slow: 0,
    get still() { return calm.matches || this.level === 3; },
    get size() { return this.level ? 0.7 : Math.min(innerWidth < 761 ? 2 : 1.5, devicePixelRatio || 1); },
    /** The time between two pictures while something really moves. */
    took(ms) {
      if (ms > 1000) return;                                   // the tab was away
      this.slow = Math.max(0, this.slow + (ms > (this.level > 1 ? 70 : 34) ? 1 : -1));
      if (this.slow > 12) { this.level++; this.slow = 0; layout(); }
    },
  };
  /** Draws only while there is something to draw: `draw` answers 'fast' (every picture), 'slow' (twenty a second) or nothing. */
  function ticker(draw) {
    let raf = 0, timer = 0, last = 0, pace = '';
    const ask = () => { timer = 0; raf ||= requestAnimationFrame(frame); };
    function frame(now) {
      raf = 0;
      const ms = now - last;
      if (pace === 'fast' && ms < (ease.level > 1 ? 30 : 13)) { ask(); return; }
      if (pace === 'fast') ease.took(ms);
      last = now;
      pace = draw(pace ? Math.min(0.1, ms / 1000) : 0.016) || '';
      if (pace === 'fast') ask(); else if (pace) timer ||= setTimeout(ask, 44);
    }
    return { wake() { clearTimeout(timer); ask(); }, get pace() { return pace; } };
  }
  const NOTE = { extra: 'Recorded with extra sounds that don\'t come with the download.', free: 'Recorded with the sounds in the download.' };

  let data = MOODS_COPY;
  if (/^http/.test(location.protocol)) {
    try { const r = await fetch('moods.json'); if (r.ok) data = await r.json(); } catch { /* the copy will do */ }
  }
  const moods = new Map(data.moods.map((m) => [m.id, { ...m, look: LOOKS[m.id] || LOOKS.none }]));
  const shown = [...moods.values()].filter((m) => m.takes && m.takes.length);
  const name = $('h1').textContent;
  const title = document.title;

  // ── the player and what it says ──

  const player = new Player({ overlap: data.overlap, changed: () => say() });
  const intro = $('#now-line').textContent, more = $('#now-note').textContent;
  let said = '';
  function say() {
    const m = player.mood;
    const on = player.playing || player.waiting;
    $('#go').classList.toggle('is-on', on);
    $('#go').setAttribute('aria-label', on ? 'Pause' : 'Play');
    $('#mood-now').textContent = m ? m.label : 'Quiet';
    const state = player.error || (player.waiting ? 'coming in' : player.playing ? (player.endsAt ? left() : 'playing') : m ? 'paused' : 'pick one');
    $('#mood-state').textContent = state;
    $('#now-line').textContent = m ? m.says : intro;
    $('#now-note').textContent = m ? NOTE[m.sounds] || '' : more;
    const moved = say.open !== m, was = moved && say.open !== undefined ? hero.measure() : null;
    say.open = m;
    for (const x of shown) {
      x.hang.classList.toggle('on', x === m);
      x.hang.setAttribute('aria-pressed', x === m && on);
    }
    if (moved) hero.slide(was);
    if (!player.endsAt && $('#timer').value !== '0') $('#timer').value = '0';
    const news = player.error || (m && !player.waiting ? `${m.label}, ${player.playing ? 'playing' : 'paused'}` : '');
    if (news !== said) { said = news; $('#live').textContent = news; }
    document.title = player.playing ? `${m.label} · ${title}` : title;
    if (navigator.mediaSession) {
      navigator.mediaSession.metadata = m && window.MediaMetadata ? new MediaMetadata({ title: m.label, artist: name }) : null;
      navigator.mediaSession.playbackState = player.playing ? 'playing' : 'paused';
    }
    colour(m);
  }
  function left() {
    const min = Math.ceil((player.endsAt - Date.now()) / 60000);
    return min > 1 ? `stops in ${min} minutes` : 'stops in a minute';
  }

  /** @param {{u: number, v: number}} [at] where the cloth was touched, 0–1 across and down; by keyboard it begins at the thread */
  function choose(m, at = { u: 0.5, v: 0.1 }) {
    if (player.mood === m && (player.playing || player.waiting)) { player.pause(); hero.stir(m, at, -0.3); } else { player.play(m); hero.stir(m, at, 1); }
    if (!touched) load(m.id);
  }
  for (const m of shown) {
    m.hang = document.createElement('button');
    m.hang.type = 'button';
    m.hang.className = 'hang';
    m.hang.dataset.mood = m.id;
    m.hang.innerHTML = '<i></i><b></b>';
    m.hang.lastChild.textContent = m.label;
    m.hang.style.setProperty('--ca', m.look.a);
    m.hang.style.setProperty('--cb', m.look.b);
    m.hang.addEventListener('click', (e) => choose(m, e.detail ? hero.spot(m, e) : undefined));
    $('#line').append(m.hang);
  }
  $('#line').addEventListener('keydown', (e) => {
    const list = shown.map((m) => m.hang).sort((a, b) => a.offsetTop - b.offsetTop || a.offsetLeft - b.offsetLeft);
    const i = list.indexOf(document.activeElement);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (i >= 0 && list[to]) { e.preventDefault(); list[to].focus(); }
  });
  $('#go').addEventListener('click', () => {
    if (player.mood || shown.length) choose(player.mood || shown[0]);
  });
  const volume = $('#volume');
  const setVolume = () => { volume.style.setProperty('--v', `${volume.value}%`); player.setVolume((volume.value / 100) ** 1.5); };
  volume.addEventListener('input', setVolume);
  setVolume();
  $('#timer').addEventListener('change', (e) => {
    const min = +e.target.value;
    player.setTimer(min * 60);
    e.target.value = String(min);
  });
  setInterval(() => { if (player.endsAt && player.playing) $('#mood-state').textContent = left(); }, 5000);
  if (navigator.mediaSession) {
    navigator.mediaSession.setActionHandler('play', () => player.resume());
    navigator.mediaSession.setActionHandler('pause', () => player.pause());
  }

  // ── colour ──

  const day = () => root.dataset.theme === 'light';
  function colour(m) {
    const look = m ? m.look : LOOKS.none, s = root.style, ground = day() ? look.light : look.dark;
    if (colour.was !== look) {
      s.setProperty('--ground', ground);
      s.setProperty('--a', look.a);
      s.setProperty('--b', look.b);
      $('meta[name="theme-color"]').content = ground;
      const r = m && m.hang.getBoundingClientRect(), room = document.createElement('div');
      room.innerHTML = '<i></i>';
      room.className = colour.was === undefined || calm.matches ? 'room' : 'room new';
      for (const [k, v] of [['--g', ground], ['--p', look.a], ['--q', look.b], ['--x', r && r.width ? `${Math.round(((r.left + r.width / 2) / innerWidth) * 100)}%` : '50%']]) room.style.setProperty(k, v);
      $('#rooms').append(room);
      glow(true);
      void room.offsetWidth;
      room.classList.remove('new');
      setTimeout(() => { while (room.isConnected && room.previousElementSibling) room.previousElementSibling.remove(); }, room.className === 'room' && calm.matches ? 0 : 5200);
      colour.was = look;
      breath.wake();
    }
    hero.wake();
  }
  /** The light in the room, as strong as the music is just now. */
  function glow(all) {
    const k = (day() ? 0.3 : 0.34) * (0.62 + 0.38 * hero.tide);
    if (!all && Math.abs(k - glow.was) < 0.0015) return;
    glow.was = k;
    for (const i of $$('#rooms i')) i.style.opacity = k.toFixed(4);
  }
  function theme() {
    const b = $('#theme');
    b.setAttribute('aria-pressed', day());
    $('span', b).textContent = day() ? 'Dark' : 'Light';
    b.setAttribute('aria-label', day() ? 'Switch to dark' : 'Switch to light');
    b.removeAttribute('aria-pressed');
  }
  $('#theme').addEventListener('click', () => {
    root.dataset.theme = day() ? 'dark' : 'light';
    try { localStorage.setItem('theme', root.dataset.theme); } catch { /* not remembered then */ }
    theme();
    colour.was = null;
    colour(player.mood);
    breath.ink();
    drawStrand();
  });

  const breath = {
    view: new Breath($('#breath'), $('#breath-beads')), lit: 0.4, t: 8, seen: false, look: null,
    start() {
      new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; this.wake(); }).observe($('#breath'));
      this.wake();
    },
    layout() {
      $('#breath-cap').textContent = `${this.view.layout(ease.size) === 5 ? 'Five' : 'Ten'} minutes, left to right. The waves are drawn by the plugin's own tide; the beads are only a sketch.`;
      this.ink();
    },
    ink() { this.view.sketch(DYES[day() ? 'light' : 'dark'], day()); this.wake(); },
    wake() { if (this.seen && !document.hidden) this.tick.wake(); },
    tick: ticker((dt) => {
      const me = breath, to = colour.was || LOOKS.none, k = ease.still ? 1 : 1 - Math.exp(-dt * 0.9);
      if (!me.seen || document.hidden) return '';
      me.look ||= { a: [...hexRgb(to.a)], b: [...hexRgb(to.b)] };
      let far = 0;
      for (const c of ['a', 'b']) hexRgb(to[c]).forEach((x, i) => { const d = x - me.look[c][i]; me.look[c][i] += d * k; far = Math.max(far, Math.abs(d)); });
      const lit = player.playing ? 0.75 + 0.25 * hero.tide : 0.4;
      far = Math.max(far, Math.abs(lit - me.lit));
      me.lit += (lit - me.lit) * k;
      if (player.playing && !ease.still) me.t += dt;
      me.view.draw(me.look, me.lit, me.t, day());
      return !ease.still && (player.playing || far > 0.004) ? 'slow' : '';
    }),
  };

  // ── the cloths ──

  const SLIDE = 2.4;                                           // seconds in which a cloth opens and the others make room
  const soft = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2) * 0.55 + (1 - (1 - x) ** 3) * 0.45;
  const hero = {
    box: $('#listen'), state: new Map(), tide: 0, seen: true, sliding: 1,
    start() {
      try { this.cloths = new Cloths($('#cloths')); } catch { root.classList.add('flat'); return; }
      shown.forEach((m, i) => {
        const s = { lit: 0, open: 0, over: false, weather: 0, t: 8 + i * 5, sheet: new Sheet(m.look.air, i + 1.7), to: null, from: null };
        this.state.set(m, s);
        for (const [t, v] of [['pointerenter', true], ['focus', true], ['pointerleave', false], ['blur', false]]) m.hang.addEventListener(t, () => { s.over = v; this.wake(); });
        const hand = (on) => (e) => { if (ease.still) return; const p = this.spot(m, e); s.sheet.touch(p.u, p.v, on && p.v < 1); this.wake(); };
        m.hang.addEventListener('pointermove', hand(true), { passive: true });
        for (const t of ['pointerleave', 'pointercancel', 'pointerup']) m.hang.addEventListener(t, (e) => { if (t !== 'pointerup' || e.pointerType !== 'mouse') hand(false)(e); });
      });
      new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; this.wake(); }).observe(this.box);
      this.place();
      // someone opened the door
      if (!ease.still) [...this.state.values()].forEach((s, i) => s.sheet.puff(0.5, 0.1, 0.3, 0.5 + i * 0.22));
    },
    /** Where a pointer is on a cloth, 0–1 across and down. */
    spot(m, e) {
      const s = this.state.get(m), r = s && s.at, b = this.origin;
      return r ? { u: Math.min(1, Math.max(0, (e.clientX + scrollX - b.x - r.x) / r.w)), v: Math.max(0, (e.clientY + scrollY - b.y - r.y) / r.h) } : { u: 0.5, v: 0.1 };
    },
    /** Read from the page where every cloth belongs. Only when the page changes: the pictures between are reckoned. */
    place() {
      if (!this.cloths) return;
      const box = this.box.getBoundingClientRect(), line = $('#line').getBoundingClientRect();
      this.origin = { x: box.left + scrollX, y: box.top + scrollY };
      this.size = [box.width, box.height];
      for (const [m, s] of this.state) {
        const el = m.hang.firstElementChild, r = el.getBoundingClientRect(), u = (r.left + r.width / 2 - line.left) / line.width;
        s.to = { x: r.left - box.left, y: r.top - box.top + 34 * u * (1 - u), w: r.width, h: r.height };
        s.at ||= s.to;
      }
      if (this.sliding >= 1) for (const s of this.state.values()) s.at = s.to;
    },
    measure() { return this.cloths && !ease.still ? [...this.state.values()].map((s) => ({ ...s.at })) : null; },
    /** From where they are to where they belong now. */
    slide(from) {
      this.sliding = from ? 0 : 1;
      this.place();
      if (from) [...this.state.values()].forEach((s, i) => { s.from = from[i]; s.at = from[i]; });
      this.labels();
      this.wake();
    },
    labels() {
      for (const [m, s] of this.state) {
        const d = this.sliding < 1 ? s.at.x + s.at.w / 2 - s.to.x - s.to.w / 2 : 0;
        m.hang.lastElementChild.style.transform = d ? `translateX(${d.toFixed(2)}px)` : '';
      }
    },
    /** The air of a mood reaches its cloth where it was touched; the others stir later and less. */
    stir(m, at, strength) {
      if (!this.cloths || ease.still) return;
      const i = shown.indexOf(m);
      shown.forEach((x, k) => {
        const far = Math.abs(k - i);
        this.state.get(x).sheet.puff(far ? (k > i ? 0 : 1) : at.u, at.v, strength * (far ? 0.3 / far : 1), far ? 0.25 + 0.3 * far : 0.04);
      });
    },
    wake() { if (this.cloths && this.seen && !document.hidden) this.tick.wake(); },
    tick: ticker((dt) => {
      const me = hero, still = ease.still, on = player.playing || player.waiting;
      if (!me.seen || document.hidden || !me.origin) return '';
      let fast = false, slow = false;
      if (me.sliding < 1) {
        me.sliding = still ? 1 : Math.min(1, me.sliding + dt / SLIDE);
        const k = soft(me.sliding);
        for (const s of me.state.values()) s.at = me.sliding < 1 && s.from ? Object.fromEntries(['x', 'y', 'w', 'h'].map((n) => [n, s.from[n] + (s.to[n] - s.from[n]) * k])) : s.to;
        me.labels();
        fast = me.sliding < 1;
      }
      const go = (a, b, k) => (Math.abs(b - a) < 0.003 ? b : a + (b - a) * (1 - Math.exp(-dt * k)));
      const list = [];
      for (const [m, s] of me.state) {
        if (!s.at || !s.at.w) continue;
        const mine = on && m === player.mood;
        const lit = mine ? 0.92 + 0.16 * (still ? 0.4 : me.tide) : s.over ? 0.62 : m === player.mood ? 0.45 : player.playing ? 0.12 : 0.3;
        s.lit = go(s.lit, lit, still ? 5 : mine ? 0.9 : 1.6);
        s.open = go(s.open, mine ? 1 : 0, still ? 5 : 1.1);
        s.weather = still ? 0 : go(s.weather, mine && player.playing ? 1 : 0, 0.7);
        if (still) s.sheet.rest();
        else {
          s.t += dt * s.weather;                                // a cloth's own clock runs only while its mood is in the air
          s.sheet.move(dt, { weather: s.weather, swell: me.tide });
          if (s.sheet.speed > 9 || s.sheet.puffs.length || s.sheet.dent.now !== s.sheet.dent.to) fast = true;
          else if (s.sheet.speed > 0.3) slow = true;
        }
        if (s.weather > 0) slow = true;
        if (Math.abs(lit - s.lit) > 0.02 || (s.open !== 0 && s.open !== 1)) slow = true; else if (s.lit !== lit) slow = true;
        list.push({ ...s.at, look: m.look, seed: m.look.pattern * 1.37 + 0.4, lit: s.lit, open: s.open, t: s.t, slit: s.sheet.gap, floor: Math.min(300, me.size[1] * 0.32), bend: s.sheet.shape(s.at.w, s.at.h) });
      }
      me.cloths.resize(me.size[0], me.size[1], ease.size);
      me.cloths.draw(list, day());
      return fast ? 'fast' : slow ? 'slow' : '';
    }),
  };

  /** The thread each row hangs on, in the plugin's two plies. */
  function threads() {
    $('#threads')?.remove();
    const box = $('#line'), w = box.clientWidth;
    const rows = [...new Set($$('.hang', box).filter((e) => e.offsetWidth).map((e) => e.offsetTop))];
    const path = (y) => `M0 ${y}Q${w / 2} ${y + 17} ${w} ${y}`;
    box.insertAdjacentHTML('afterbegin', `<svg id="threads" aria-hidden="true" width="${w}" height="${box.clientHeight}" style="position:absolute;left:0;top:0;z-index:1;pointer-events:none;overflow:visible" fill="none">${rows.map((y) => `<path d="${path(y)}" stroke="var(--soft)" stroke-width="3"/><path d="${path(y)}" stroke="var(--ground)" stroke-opacity=".5" stroke-width="1.2" stroke-dasharray="4 5"/>`).join('')}</svg>`);
  }

  // the room breathes with what is sounding; where that can't be measured, with a slow wave of its own
  setInterval(() => {
    if (!player.playing) { hero.tide *= 0.9; } else {
      const l = player.level();
      const to = l === null ? 0.5 + 0.5 * Math.sin(performance.now() / 14000) : l;
      hero.tide += (to - hero.tide) * 0.09;
    }
    if (!ease.still) glow();
    if (hero.tide < 0.001) hero.tide = 0;
  }, 400);

  // ── the strand and its text ──

  const { genome } = AmbientLib;
  const paper = $('#mood-text');
  const pretty = (x) => x.replace(/([A-G])#/g, '$1♯').replace(/([A-G])b/g, '$1♭');
  let piece = null;           // what the text says; while it can't be read, what it said last
  let touched = false;
  const cords = new Cords({
    box: $('#cords'), canvas: $('#cords canvas'), still: () => ease.still, look: () => DYES[day() ? 'light' : 'dark'],
    shown: () => showChord(),
    pulled: (i, value) => {
      touched = true;
      paper.value = MoodText.withStrand(paper.value, MoodText.setCodon(piece, i, value));
      readText();
    },
  });
  function showChord() {
    if (!piece) return;
    const c = piece.chords[cords.at];
    $('#chord-name').textContent = pretty(c.name);
    $('#chord-tones').textContent = pretty(c.tones.join(' '));
    $('#chord-hint').textContent = !piece.one ? 'Pull a cord up or down: its chord changes. This piece walks through all eight.'
      : cords.at ? 'This piece stays on its first chord. The others wait until you let the chords move.' : 'Pull a cord up or down: its chord changes. This piece stays on the first one.';
  }

  const GENE = { time: 'Time', pad: 'Pad', bells: 'Bells', keys: 'Keys', drone: 'Low note', space: 'Space' };
  const words = (id, w) => (id === 'time' && piece.one ? w.replace(/^.*?, /, '') : w).replace('off', 'none').replace('root and fifth', 'two notes, a fifth apart').replace('root', 'the chord\'s own').replace('holds the key note', 'holds the home note');
  $('#genes').innerHTML = Object.entries(GENE).map(([id, label]) => `<div data-gene="${id}"><canvas aria-hidden="true"></canvas><b>${label}</b><span></span></div>`).join('');
  function drawStrand() {
    if (!piece) return;
    const v = genome.values(piece.org.dna), look = DYES[day() ? 'light' : 'dark'];
    for (const g of genome.GENES.slice(1)) {
      const el = $(`[data-gene="${g.id}"]`), canvas = $('canvas', el);
      canvas.style.width = `${26 + (g.codons - 1) * 23}px`;
      drawGene(canvas, v.slice(g.start, g.start + g.codons), look, piece.silent.includes(g.id));
      $('span', el).textContent = words(g.id, piece.says[g.id]);
    }
    cords.set(v, piece.chords.map((c) => ({ name: pretty(c.name), tones: c.tones.map(pretty) })), piece.one);
    showChord();
  }

  const line = (text, cls) => { const el = document.createElement('p'); el.textContent = text; if (cls) el.className = cls; return el; };
  function readText() {
    const r = MoodText.read(paper.value);
    const out = [];
    if (r.error) out.push(line(r.error, 'note'));
    else {
      piece = r;
      const { file } = r, h = file.harmony;
      out.push(line(`${file.name}, in ${pretty(`${h.key} ${h.mode}`)}.`));
      out.push(line(r.one ? `It stays on one chord, ${pretty(r.chords[0].name)}.`
        : `${h.movement === 'slow' ? 'Slowly, it' : 'It'} goes round ${[...new Set(r.chords.map((c) => pretty(c.name)))].join(', ')}.`));
      if (file.weather.beds.length) out.push(line(`Outside: ${file.weather.beds.map((b) => b.id.replace(/-/g, ' ')).join(' and ')}.`));
      const ul = document.createElement('ul');
      for (const [role, job] of MoodText.jobs(file)) {
        const li = document.createElement('li'), b = document.createElement('b');
        b.textContent = role;
        li.append(b, ` ${job}`);
        ul.append(li);
      }
      out.push(ul);
      for (const n of r.notes.slice(0, 4)) out.push(line(n, 'note'));
      const word = file.name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'mood';
      $('#file-name').textContent = `${word}.md`;
    }
    const now = out.map((el) => el.textContent).join();
    if (now !== readText.was) { readText.was = now; $('#reading').replaceChildren(...out); }
    drawStrand();
  }
  let shelf = data.examples[0];
  function load(id) {
    if (!MOOD_FILES[id]) return;
    shelf = id;
    paper.value = MOOD_FILES[id];
    readText();
    $$('#shelf button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mood === id));
  }
  for (const id of data.examples) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.mood = id;
    b.textContent = MoodText.read(MOOD_FILES[id]).file.name;
    b.addEventListener('click', () => { touched = true; $('#word').value = ''; load(id); });
    $('#shelf').append(b);
  }
  paper.addEventListener('input', () => { touched = true; readText(); });
  $('#word').addEventListener('input', (e) => {
    const word = e.target.value.replace(/[<>`]/g, '').trim();
    touched = true;
    paper.value = word ? MoodText.named(MOOD_FILES[shelf], word) : MOOD_FILES[shelf];
    readText();
  });
  $('#copy').addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(paper.value); ok = true; } catch {
      paper.select();
      try { ok = document.execCommand('copy'); } catch { /* they can still copy the selection */ }
    }
    $('#copy').textContent = ok ? 'Copied' : 'Selected';
    clearTimeout(readText.back);
    readText.back = setTimeout(() => { $('#copy').textContent = 'Copy'; }, 2200);
  });

  // ── go ──

  function layout() {
    hero.sliding = 1;
    hero.place();
    threads();
    cords.layout();
    drawStrand();
    breath.layout();
    hero.wake();
  }
  theme();
  hero.start();
  breath.start();
  say();
  load(shelf);
  cords.pick(0);
  layout();
  let wait;
  addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(layout, 160); });
  document.addEventListener('visibilitychange', () => { hero.wake(); breath.wake(); });
  calm.addEventListener('change', () => { hero.wake(); breath.wake(); });
  document.fonts?.ready.then(() => { hero.place(); hero.wake(); cords.layout(); });
  root.dataset.ready = '';
  window.ambient = { player, hero, breath, ease };   // for the tests
})();
