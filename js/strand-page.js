// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// The strand and the mood files: the cords, the text, and what ties them together. page.js loads this, and the
// plugin's library with it, when someone comes near.

/** @param {{examples: string[], still: () => boolean, look: () => object}} page look: the colours of the page now */
function startStrand(page) {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const { genome } = AmbientLib;
  const paper = $('#mood-text');
  const pretty = (x) => x.replace(/([A-G])#/g, '$1♯').replace(/([A-G])b/g, '$1♭');
  let piece = null;           // what the text says; while it can't be read, what it said last
  let touched = false;
  const cords = new Cords({
    box: $('#cords'), canvas: $('#cords canvas'), still: page.still, look: page.look,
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
  }

  const GENE = { time: 'Time', pad: 'Pad', bells: 'Bells', keys: 'Keys', drone: 'Low note', space: 'Space' };
  $('#genes').innerHTML = Object.entries(GENE).map(([id, label]) => `<div data-gene="${id}"><canvas aria-hidden="true"></canvas><b>${label}</b></div>`).join('');
  function drawStrand() {
    if (!piece) return;
    const v = genome.values(piece.org.dna), look = page.look();
    for (const g of genome.GENES.slice(1)) {
      const el = $(`[data-gene="${g.id}"]`), canvas = $('canvas', el);
      canvas.style.width = `${26 + (g.codons - 1) * 23}px`;
      drawGene(canvas, v.slice(g.start, g.start + g.codons), look, piece.silent.includes(g.id));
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
      const { file } = r;
      for (const n of r.notes.slice(0, 4)) out.push(line(n, 'note'));
      const word = file.name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'mood';
      $('#file-name').textContent = `${word}.md`;
    }
    const now = out.map((el) => el.textContent).join();
    if (now !== readText.was) { readText.was = now; $('#reading').replaceChildren(...out); }
    drawStrand();
  }
  let shelf = page.examples[0];
  function load(id) {
    if (!MOOD_FILES[id]) return;
    shelf = id;
    paper.value = MOOD_FILES[id];
    readText();
    $$('#shelf button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mood === id));
  }
  for (const id of page.examples) {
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

  load(shelf);
  cords.pick(0);
  cords.layout();
  drawStrand();
  return {
    layout() { cords.layout(); drawStrand(); },
    /** A mood was chosen: its file, unless the visitor has begun on one of their own. */
    chosen(id) { if (!touched) load(id); },
  };
}
