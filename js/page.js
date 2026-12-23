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
  const { SAYS, drawPicture, Pictures } = AmbientLib.pictures, { lookOf } = AmbientLib.looks;
  const moods = data.moods.map((m) => ({ ...m, says: SAYS[m.id] || '' }));
  const heard = moods.filter((m) => m.takes && m.takes.length), shown = heard.filter((m) => m.cloth);   // what plays, and which of it hangs at the top
  for (const m of heard) m.look = clothOf(m.id);
  /** A mood's name: a Chinese one with what it means beside it. */
  function named(el, m) {
    if (!m.en) { el.textContent = m.label; return; }
    const zh = document.createElement('span'), en = document.createElement('span');
    zh.lang = 'zh-Hans';
    zh.textContent = m.label;
    en.className = 'en';
    en.textContent = m.en;
    el.replaceChildren(zh, ' ', en);
  }
  const plainName = (m) => (m.en ? `${m.label}, ${m.en}` : m.label);
  const name = $('h1').textContent;
  const title = document.title;

  // ── the player and what it says ──

  const player = new Player({ overlap: data.overlap, changed: () => say() });
  const intro = $('#now-line').textContent, more = $('#now-note').innerHTML;
  let said = '';
  function say() {
    const m = player.mood;
    const on = player.playing || player.waiting;
    $('#go').classList.toggle('is-on', on);
    $('#go').setAttribute('aria-label', on ? 'Pause' : 'Play');
    if (m) named($('#mood-now'), m); else $('#mood-now').textContent = 'Quiet';
    const state = player.error || (player.waiting ? 'coming in' : player.playing ? (player.endsAt ? left() : 'playing') : m ? 'paused' : 'pick one');
    $('#mood-state').textContent = state;
    $('#now-line').textContent = m ? `${m.says}.` : intro;
    if (m) $('#now-note').textContent = NOTE[m.sounds] || ''; else $('#now-note').innerHTML = more;
    const moved = say.open !== m, was = moved && say.open !== undefined ? hero.measure() : null;
    say.open = m;
    for (const x of shown) {
      x.hang.classList.toggle('on', x === m);
      x.hang.setAttribute('aria-pressed', x === m && on);
    }
    for (const x of heard) if (x.listen) {
      x.listen.setAttribute('aria-pressed', x === m && on);
      $('span', x.listen).textContent = x === m && on ? 'Playing' : 'Listen';
      x.li.classList.toggle('on', x === m && on);
      others.live($('canvas', x.li), x === m && player.playing ? 1 : 0);
    }
    if (moved) hero.slide(was);
    if (!player.endsAt && $('#timer').value !== '0') $('#timer').value = '0';
    const news = player.error || (m && !player.waiting ? `${plainName(m)}, ${player.playing ? 'playing' : 'paused'}` : '');
    if (news !== said) { said = news; $('#live').textContent = news; }
    document.title = player.playing ? `${plainName(m)} · ${title}` : title;
    if (navigator.mediaSession) {
      navigator.mediaSession.metadata = m && window.MediaMetadata ? new MediaMetadata({ title: plainName(m), artist: name }) : null;
      navigator.mediaSession.playbackState = player.playing ? 'playing' : 'paused';
    }
    colour();
  }
  function left() {
    const min = Math.ceil((player.endsAt - Date.now()) / 60000);
    return min > 1 ? `stops in ${min} minutes` : 'stops in a minute';
  }

  /** @param {{u: number, v: number}} [at] where the cloth was touched, 0–1 across and down; by keyboard it begins at the thread */
  function choose(m, at = { u: 0.5, v: 0.1 }) {
    if (player.mood === m && (player.playing || player.waiting)) { player.pause(); hero.stir(m, at, -0.3); } else { player.play(m); hero.stir(m, at, 1); }
    strand?.chosen(m.id);
  }
  // two halves of one line: beside each other on a wide screen, under each other on a phone
  const rows = [0, 1].map(() => $('#line').appendChild(Object.assign(document.createElement('div'), { className: 'row' })));
  for (const m of shown) {
    m.hang = document.createElement('button');
    m.hang.type = 'button';
    m.hang.className = 'hang';
    m.hang.dataset.mood = m.id;
    m.hang.innerHTML = '<i></i><b></b>';
    m.hang.lastChild.textContent = m.label;
    m.hang.style.setProperty('--ca', m.look.a);
    m.hang.style.setProperty('--cb', m.look.c);
    m.hang.addEventListener('click', (e) => choose(m, e.detail ? hero.spot(m, e) : undefined));
    m.hang.style.setProperty('--len', [0.94, 0.84, 0.98, 0.88, 1, 0.86, 0.95, 0.9][shown.indexOf(m) % 8]);
    rows[shown.indexOf(m) < shown.length / 2 ? 0 : 1].append(m.hang);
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

  // The page takes on the world of the mood that plays, light or dark as that mood is; or it stays dark, or light, for who prefers that.
  const HOWS = ['mood', 'dark', 'light'], HOW = { mood: 'As the mood', dark: 'Dark', light: 'Light' };
  let how = 'mood';
  try { if (HOWS.includes(localStorage.getItem('theme'))) how = localStorage.getItem('theme'); } catch { /* as the mood, then */ }
  const world = () => worldOf(player.mood ? player.mood.id : null, how);
  const day = () => !world().dark;
  let strand = null;
  function colour() {
    const look = world(), s = root.style;
    if (colour.was !== look) {
      const first = colour.was === undefined, turns = !first && colour.was.dark !== look.dark, m = player.mood;
      const set = () => {
        if (world() !== look) return;
        root.dataset.theme = look.dark ? 'dark' : 'light';
        for (const [k, v] of [['--ground', look.ground], ['--ink', look.ink], ['--soft', look.soft], ['--hair', look.line], ['--raised', look.raised], ['--accent', look.accent], ['--accent-ink', look.accentInk]]) s.setProperty(k, v);
        $('meta[name="theme-color"]').content = look.ground;
        strand?.layout();
        breath.ink();
      };
      const r = m && (m.hang || m.li).getBoundingClientRect(), room = document.createElement('div');
      room.innerHTML = '<i></i>';
      room.className = first || calm.matches ? 'room' : turns ? 'room new turns' : 'room new';
      for (const [k, v] of [['--g', look.ground], ['--t', look.top], ['--p', look.air], ['--q', look.lamp], ['--x', r && r.width ? `${Math.round(((r.left + r.width / 2) / innerWidth) * 100)}%` : '50%']]) room.style.setProperty(k, v);
      room.dataset.k = lightOf(look);
      $('#rooms').append(room);
      glow(true);
      void room.offsetWidth;
      room.classList.remove('new');
      setTimeout(() => { while (room.isConnected && room.previousElementSibling) room.previousElementSibling.remove(); }, calm.matches ? 0 : 5200);
      colour.was = look;
      // from light to dark the words change over half way, when both grounds are still near enough to read them on
      clearTimeout(colour.wait);
      if (turns && !calm.matches) colour.wait = setTimeout(set, 420); else set();
    }
    hero.wake();
  }
  /** The light in the room, as strong as the music is just now. */
  function glow(all) {
    const k = 0.62 + 0.38 * hero.tide;
    if (!all && Math.abs(k - glow.was) < 0.004) return;
    glow.was = k;
    for (const i of $$('#rooms i')) i.style.opacity = (k * i.parentElement.dataset.k).toFixed(4);
  }
  function theme() {
    const next = HOWS[(HOWS.indexOf(how) + 1) % 3];
    $('#theme span').textContent = HOW[how];
    $('#theme').setAttribute('aria-label', `Colours: ${HOW[how].toLowerCase()}. Change to ${HOW[next].toLowerCase()}`);
  }
  $('#theme').addEventListener('click', () => {
    how = HOWS[(HOWS.indexOf(how) + 1) % 3];
    try { if (how === 'mood') localStorage.removeItem('theme'); else localStorage.setItem('theme', how); } catch { /* not remembered then */ }
    theme();
    colour();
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
    ink() { this.view.sketch(world(), day()); this.wake(); },
    wake() { if (this.seen && !document.hidden) this.tick.wake(); },
    tick: ticker((dt) => {
      const me = breath, m = player.mood, to = m ? { a: m.look.tide || m.look.c, b: m.look.b } : { a: '#8d8371', b: '#cfc6b4' }, k = ease.still ? 1 : 1 - Math.exp(-dt * 0.9);
      if (!me.seen || document.hidden) return '';
      me.look ||= { a: [...hexRgb(to.a)], b: [...hexRgb(to.b)] };
      let far = 0;
      for (const c of ['a', 'b']) hexRgb(to[c]).forEach((x, i) => { const d = x - me.look[c][i]; me.look[c][i] += d * k; far = Math.max(far, Math.abs(d)); });
      const lit = player.playing ? 0.75 + 0.25 * hero.tide : 0.4;
      far = Math.max(far, Math.abs(lit - me.lit));
      me.lit += (lit - me.lit) * k;
      if (player.playing && !ease.still) me.t += dt;
      me.view.draw(me.look, me.lit, me.t, day() ? 1 : 0);
      return !ease.still && (player.playing || far > 0.004) ? 'slow' : '';
    }),
  };

  // ── the cloths ──

  const SLIDE = 2.4;                                           // seconds in which a cloth opens and the others make room
  const soft = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2) * 0.55 + (1 - (1 - x) ** 3) * 0.45;
  const hero = {
    box: $('#listen'), state: new Map(), tide: 0, seen: true, sliding: 1, day: 0,
    start() {
      try { this.cloths = new Cloths($('#cloths')); } catch { root.classList.add('flat'); return; }
      shown.forEach((m, i) => {
        const s = { lit: 0, open: 0, over: false, weather: 0, t: 8 + i * 5, sheet: new Sheet(m.look.air, i + 1.7), to: null, from: null,
          pic: m.look.picture === undefined ? null : { canvas: document.createElement('canvas'), t: 0, live: 0, since: 1 } };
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
      if (i < 0) return;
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
      const light = day() ? 1 : 0;
      const go = (a, b, k) => (Math.abs(b - a) < 0.003 ? b : a + (b - a) * (1 - Math.exp(-dt * k)));
      me.day = go(me.day, light, still ? 9 : 2.6);
      if (me.day !== light) slow = true;
      const list = [];
      for (const [m, s] of me.state) {
        if (!s.at || !s.at.w) continue;
        const mine = on && m === player.mood;
        const lit = mine ? 0.92 + 0.16 * (still ? 0.4 : me.tide) : s.over ? 0.62 : m === player.mood ? 0.45 : player.playing ? 0.12 : 0.3;
        s.lit = go(s.lit, lit, still ? 5 : mine ? 0.9 : 1.6);
        s.open = go(s.open, mine ? 1 : 0, still ? 5 : 1.1);
        s.weather = still ? 0 : go(s.weather, mine && player.playing ? 1 : 0, 0.7);
        if (still) { s.sheet.rest(); s.moved = true; }
        else {
          s.t += dt * s.weather;                                // a cloth's own clock runs only while its mood is in the air
          s.moved = s.sheet.move(dt, { weather: s.weather, swell: me.tide });
          if (s.sheet.speed > 9 || s.sheet.puffs.length || s.sheet.dent.now !== s.sheet.dent.to) fast = true;
          else if (s.sheet.speed > 0.3) slow = true;
        }
        if (s.weather > 0) slow = true;
        const pic = s.pic;
        if (pic) {                                              // the picture moves with its mood, and a little under a hand
          pic.live = still ? 0 : go(pic.live, mine && player.playing ? 1 : s.over ? 0.7 : 0, 1.4);
          pic.t += dt * pic.live;
          pic.since += dt;
          if (pic.live > 0) slow = true;
          if (!me.cloths.textures.has(pic.canvas) || (pic.live > 0 && pic.since > 0.09)) {
            const px = 1 / Math.min(3, devicePixelRatio || 1);
            drawPicture(pic.canvas, m.id, lookOf(m.id), { w: 500 * px, h: 300 * px, t: pic.t, live: pic.live });
            me.cloths.paint(pic.canvas);
            pic.since = 0;
          }
          pic.scale = Math.max(s.at.w / 98, s.at.w / (m.look.span || 62) * (1 - s.open) + s.at.w / 98 * s.open);
          pic.hem = m.look.picture === 'hem';
          pic.y = m.look.picture === 'top' ? 30 * pic.scale + 2 : m.look.picture === 'hem' ? s.at.h - 30 * pic.scale - 9 : s.at.h * m.look.picture;
        }
        if (Math.abs(lit - s.lit) > 0.02 || (s.open !== 0 && s.open !== 1)) slow = true; else if (s.lit !== lit) slow = true;
        list.push({ ...s.at, look: m.look, seed: m.look.pattern * 1.37 + 0.4, lit: s.lit, open: s.open, t: s.t, slit: s.sheet.gap, floor: Math.min(300, me.size[1] * 0.32), bend: s.moved || me.sliding < 1 || s.shaped !== s.at ? s.sheet.shape(s.at.w, s.at.h) : s.sheet.out, picture: pic });
        s.shaped = s.at;
      }
      me.cloths.resize(me.size[0], me.size[1], ease.size);
      me.cloths.draw(list, me.day);
      return fast ? 'fast' : slow ? 'slow' : '';
    }),
  };

  /** The thread each row hangs on, in the plugin's two plies. */
  function threads() {
    $('#threads')?.remove();
    const box = $('#line'), w = box.clientWidth;
    const rows = [...new Set($$('.hang', box).filter((e) => e.offsetWidth).map((e) => e.offsetTop))];
    const path = (y) => `M0 ${y}Q${w / 2} ${y + 17} ${w} ${y}`;
    box.insertAdjacentHTML('afterbegin', `<svg id="threads" aria-hidden="true" width="${w}" height="${box.clientHeight}" style="position:absolute;left:0;top:0;z-index:1;pointer-events:none;overflow:visible" fill="none">${rows.map((y) => `<path d="${path(y)}" stroke="var(--soft)" stroke-width="3"/><path d="${path(y)}" stroke="var(--ground)" stroke-opacity=".55" stroke-width="1.2" stroke-dasharray="4 5"/>`).join('')}</svg>`);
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

  // ── the other moods ──

  const others = new Pictures(() => { moving ||= requestAnimationFrame(movePictures); });
  let moving = 0, before = 0;
  function movePictures(now) {
    moving = others.frame(Math.min(0.05, (now - before) / 1000 || 0.016)) ? requestAnimationFrame(movePictures) : 0;
    before = now;
  }
  // five rows, as in the plugin; their names are for those who can't see that they belong together
  const { GROUPS, groupOf } = AmbientLib.looks;
  for (const [group, title] of GROUPS) {
    const here = moods.filter((m) => groupOf(m.id) === group);
    if (!here.length) continue;
    const row = document.createElement('div'), ul = document.createElement('ul');
    row.className = 'wallrow';
    ul.setAttribute('aria-label', title);
    row.append(ul);
    $('#wall').append(row);
    for (const m of here) {
      const li = document.createElement('li'), look = lookOf(m.id), box = document.createElement('div');
      box.innerHTML = '<canvas aria-hidden="true"></canvas><h3></h3><p></p>';
      li.append(box);
      named($('h3', li), m);
      $('p', li).textContent = m.says;
      for (const [k, v] of [['--g', look.ground], ['--t', look.top], ['--i', look.ink], ['--s', look.soft]]) li.style.setProperty(k, v);
      if (heard.includes(m)) {
        m.listen = document.createElement('button');
        m.listen.type = 'button';
        m.listen.className = 'hear';
        m.listen.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path class="p1" d="M2.5 1v10l8-5z"/><path class="p2" d="M3.5 1.5v9M8.5 1.5v9"/></svg><span>Listen</span>';
        m.listen.setAttribute('aria-label', `Listen to ${plainName(m)}`);
        m.listen.addEventListener('click', () => choose(m));
        box.append(m.listen);
      }
      li.addEventListener('pointerenter', () => others.live($('canvas', li), 1));
      li.addEventListener('pointerleave', () => { if (player.mood !== m || !player.playing) others.live($('canvas', li), 0); });
      ul.append(li);
      m.li = li;
    }
  }
  function drawOthers() {
    others.still = ease.still;
    for (const m of moods) { const c = $('canvas', m.li), w = c.clientWidth; if (w) others.put(c, { id: m.id, look: lookOf(m.id), w, h: w * 0.6, values: [] }); }
  }
  // each one stirs for a moment when it comes into view
  const greet = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting || ease.still) return;
    greet.unobserve(e.target);
    const c = $('canvas', e.target);
    setTimeout(() => others.live(c, 1), 200 + 400 * Math.random());
    setTimeout(() => { if (!e.target.matches(':hover') && !e.target.classList.contains('on')) others.live(c, 0); }, 2600);
  }), { threshold: 0.6 });
  for (const m of moods) greet.observe(m.li);
$('#wall-n').textContent = `${['Twenty', 'Twenty-one', 'Twenty-two', 'Twenty-three', 'Twenty-four', 'Twenty-five', 'Twenty-six', 'Twenty-seven', 'Twenty-eight', 'Twenty-nine', 'Thirty'][moods.length - 20] || moods.length} moods`;

  // ── the film of the window: only when it can be seen, and never by itself for someone who wants no motion ──

  const film = $('#film'), filmButton = $('#film-go');
  let wanted = !calm.matches;
  const filmState = () => { filmButton.textContent = film.paused ? 'Play the film' : 'Pause the film'; };
  for (const t of ['play', 'pause']) film.addEventListener(t, filmState);
  filmButton.addEventListener('click', () => { wanted = film.paused; if (wanted) film.play().catch(() => {}); else film.pause(); });
  new IntersectionObserver(([e]) => { if (e.isIntersecting && wanted) film.play().catch(() => {}); else film.pause(); }, { threshold: 0.35 }).observe(film);
  filmState();

  // ── the strand and the mood files: the plugin's library comes when someone comes near ──

  const script = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });
  let coming = null;
  function bringStrand() {
    coming ||= (async () => {
      for (const f of ['ambient-lib', 'mood-text', 'strand', 'strand-page']) await script(`js/${f}.js`);
      strand = startStrand({ examples: data.examples, still: () => ease.still, look: world });
      if (player.mood) strand.chosen(player.mood.id);
      root.dataset.strand = '';
    })();
    return coming;
  }
  const near = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { near.disconnect(); bringStrand(); } }, { rootMargin: '900px 0px' });
  for (const id of ['#strand', '#text']) near.observe($(id));

  // ── go ──

  function layout() {
    hero.sliding = 1;
    hero.place();
    threads();
    strand?.layout();
    drawOthers();
    breath.layout();
    hero.wake();
  }
  theme();
  hero.start();
  breath.start();
  say();
  layout();
  let wait, wide = innerWidth;
  addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => { if (innerWidth !== wide || innerWidth > 760) { wide = innerWidth; layout(); } }, 160); });
  document.addEventListener('visibilitychange', () => { hero.wake(); breath.wake(); });
  calm.addEventListener('change', () => { wanted = !calm.matches && wanted; if (calm.matches) film.pause(); hero.wake(); breath.wake(); });
  document.fonts?.ready.then(() => { hero.place(); hero.wake(); strand?.layout(); });
  root.dataset.ready = '';
  window.ambient = { player, hero, breath, ease, bringStrand };   // for the tests
})();
