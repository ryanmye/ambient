// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Writes sounds.html, "Where the sounds come from", from the sounds.json of the public download. Nothing on that page is
// written by hand.
//   node tools/sounds.mjs <sounds.json>
import { readFileSync, writeFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync(process.argv[2], 'utf8')), here = (p) => new URL(`../${p}`, import.meta.url);
if (doc.format !== 'ambient-sounds' || doc.version !== 1) throw new Error(`not a list this tool knows: ${doc.format} ${doc.version}`);
const site = JSON.parse(readFileSync(here('site.json'), 'utf8')), order = JSON.parse(readFileSync(here('moods.json'), 'utf8')).moods;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const a = (to, words) => { if (!/^https:\/\//.test(to)) throw new Error(`not an https address: ${to}`); return `<a href="${esc(to)}">${words}</a>`; };
const withLinks = (s) => esc(s).replace(/https:\/\/[^\s)]+[^\s).,]/g, (u) => a(u, u.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')));

// one bell in four pitches, or three stretches of one recording, are one sound to a reader
const all = [], twin = new Map();
for (const s of doc.sounds) {
  if (!s.sources?.length) throw new Error(`${s.id}: no source`);
  const out = /^(nature|space)$/.test(s.kind), name = out ? s.name.replace(/, \d+$/, '') : s.name, k = out ? `${name}|${s.sources.map((x) => x.link).join()}` : s.id;
  if (twin.has(k)) { const t = twin.get(k); t.times++; t.moods = [...new Set([...t.moods, ...s.moods])]; continue; }
  const x = { ...s, name, times: 1 };
  twin.set(k, x);
  all.push(x);
}
const ids = Object.keys(doc.moods), moodList = [...order.map((m) => m.id).filter((id) => ids.includes(id)), ...ids.filter((id) => !order.some((m) => m.id === id))];
const name = (m) => { const x = order.find((y) => y.id === m); return x?.en ? `<span lang="zh-Hans">${esc(x.label)}</span> ${esc(x.en)}` : esc(doc.moods[m]); };
const licence = (s) => `${s.licenceLink ? a(s.licenceLink, esc(s.licence)) : esc(s.licence)}`;
const moods = (x) => (x.moods.length ? x.moods.map((m) => `<a href="#mood-${m}">${name(m)}</a>`).join(', ') : x.kind === 'nature' || x.kind === 'space' ? 'for any mood you like' : 'songs of version 1.0');
const placed = new Set(), anchor = (x) => { if (placed.has(x.id)) return ''; placed.add(x.id); return ` id="${esc(x.id)}"`; };

// ── instruments: under each place they were taken from ──
const places = new Map();
for (const x of all.filter((s) => !/^(nature|space)$/.test(s.kind) && !s.made)) for (const s of x.sources) { if (!places.has(s.id)) places.set(s.id, { s, list: [] }); places.get(s.id).list.push([x, s]); }
// two parts of one library, or two files of one maker, stand together
const groups = new Map();
const single = [...places.values()].filter(({ s }) => s.collection === 'Freesound');   // each of these is one person's own
for (const { s, list } of places.values()) { if (s.collection === 'Freesound') continue; const k = `${s.maker}|${s.licence}|${s.collection || s.id}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push({ s, list }); }
const instruments = [...groups.values()].sort((p, q) => q.flatMap((g) => g.list).length - p.flatMap((g) => g.list).length).map((g) => {
  const { s } = g[0], many = g.length > 1;
  const head = many ? esc(s.maker) : a(s.link, esc(s.title));
  const by = many ? `${g.map(({ s: t }) => a(t.link, `“${esc(t.title)}”`)).join(', ')}. ${licence(s)}.` : `${s.title.startsWith(s.maker) ? '' : `${esc(s.maker)}. `}${licence(s)}.${s.about ? ` Here: ${esc(s.about)}.` : ''}`;
  const rows = new Map();
  for (const { list } of g) for (const [x, t] of list) { const r = rows.get(x.id) || { x, from: [] }; if (t.recording && t.recording !== x.name) r.from.push(t.recording); rows.set(x.id, r); }
  return `  <section>\n    <h3>${head}</h3>\n    <p class="by">${by}</p>\n    <ul>\n${[...rows.values()].map(({ x, from }) => `      <li${anchor(x)}><b>${esc(x.name)}</b>${from.length ? ` <span>${esc(from.join('; '))}</span>` : ''} <i>${moods(x)}</i></li>`).join('\n')}\n    </ul>\n  </section>`;
});

if (single.length) instruments.push(`  <section>\n    <h3>${a('https://freesound.org/', 'Freesound')}</h3>\n    <p class="by">Played and shared by the people named here.</p>\n    <ul>\n${single.flatMap(({ s, list }) => list.map(([x]) => `      <li${anchor(x)}><b>${esc(x.name)}</b> <span>${a(s.link, `“${esc(s.title)}”`)} by ${esc(s.maker)}. ${licence(s)}.</span> <i>${moods(x)}</i></li>`)).join('\n')}\n    </ul>\n  </section>`);

// ── what we made ourselves ──
const made = all.filter((x) => x.made), ours = made[0]?.sources[0];
const own = !made.length ? '' : `  <section>\n    <h3>Made for ${esc(site.name)}</h3>\n    <p class="by">Nobody recorded these. A program adds them up from sine waves and noise. Free to use with ${esc(site.name)}, ${licence(ours)}.</p>\n    <ul>\n${made.map((x) => `      <li${anchor(x)}><b>${esc(x.name)}</b> <i>${moods(x)}</i></li>`).join('\n')}\n    </ul>\n  </section>`;

// ── outdoors and space: each recording has its own maker ──
const out = all.filter((x) => /^(nature|space)$/.test(x.kind) && !x.made);
const part = (title, note, list) => (list.length ? `  <section>\n    <h3>${title}</h3>\n    <p class="by">${note}</p>\n    <ul>\n${list.map((x) => `      <li${anchor(x)}><b>${esc(x.name)}</b>${x.times > 1 ? `, ${x.times} times` : ''} <span>${x.sources.map((s) => `${a(s.link, `“${esc(s.title)}”`)} by ${esc(s.maker)}. ${licence(s)}.`).join(' ')}</span> <i>${moods(x)}</i></li>`).join('\n')}\n    </ul>\n  </section>` : '');
const where = (x) => x.sources[0].collection || '', aporee = out.filter((x) => /aporee/.test(where(x))), parks = out.filter((x) => /NPS/.test(where(x))), space = out.filter((x) => x.kind === 'space'), free = out.filter((x) => where(x) === 'Freesound'), rest = out.filter((x) => ![...aporee, ...parks, ...space, ...free].includes(x));
const outdoors = [
  part('Listeners around the world', `Recorded by the people named below for ${a('https://aporee.org/maps/', 'radio aporee ::: maps')}, a map of sounds, and kept by the Internet Archive.`, aporee),
  part('National parks', 'From the sound libraries of the US National Park Service.', parks),
  part('Far out', 'Radio waves received by spacecraft, made audible.', space),
  part('Freesound', `Shared by the people named below on ${a('https://freesound.org/', 'Freesound')}.`, free),
  part('Old film libraries and others', 'Kept by the Internet Archive.', rest),
].filter(Boolean);

const byMood = moodList.map((m) => { const l = all.filter((x) => x.moods.includes(m)); return `    <div id="mood-${m}"><dt>${name(m)}</dt><dd>${l.filter((x, i) => l.findIndex((y) => y.name === x.name) === i).map((x) => `<a href="#${esc(x.id)}">${esc(x.name)}</a>`).join(', ') || '–'}</dd></div>`; });
const played = all.filter((x) => !/^(nature|space)$/.test(x.kind)).length;
const html = `<!doctype html>
<!-- Written by tools/sounds.mjs from the sounds.json of the download. Not by hand. -->
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark light">
<title>Where the sounds come from · ${esc(site.name)}</title>
<meta name="description" content="Every sound of ${esc(site.name)}: who made it, under which licence, and which moods use it.">
<link rel="canonical" href="${esc(site.address)}sounds.html">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="style.css">
<script>try { if (localStorage.getItem('theme') === 'light') document.documentElement.dataset.theme = 'light'; } catch (e) { /* stays dark */ }</script>
</head>
<body class="sounds">
<a class="skip" href="#top">Skip to the text</a>
<header class="top"><a class="brand" href="index.html">${esc(site.name)}</a></header>
<main id="top">
  <h1>Where the sounds come from</h1>
  <p class="lead">Every sound in the download, who made it, and the moods that use it: ${played} instruments and sets of drums, and ${all.length - played} recordings from outdoors and from space. Our thanks to all of these people.</p>
  <h2>Mood by mood</h2>
  <dl>
${byMood.join('\n')}
  </dl>
  <h2>Instruments</h2>
${instruments.join('\n')}
${own}
  <h2>Outdoors and beyond</h2>
${outdoors.join('\n')}
  <h2>What was done to them</h2>
  <p>All were cut, filtered and levelled. Instruments were tuned to A = 440 and set in notes; long recordings were joined end to beginning. The file <code>sounds.json</code> in
    the download says it for each one.</p>
  <h2>In their words</h2>
${doc.notices.map((n) => `  <p${/[가-힯]/.test(n.text) ? ' lang="ko"' : ''}>${withLinks(n.text)}</p>`).join('\n')}
</main>
<footer><p><a href="index.html">Back to ${esc(site.name)}</a></p></footer>
</body>
</html>
`;
for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) if (!html.includes(`id="${id}"`)) throw new Error(`nothing has the id ${id}`);
writeFileSync(here('sounds.html'), html);
console.log(`sounds.html: ${all.length} sounds, ${places.size} places instruments come from, ${made.length} of our own, ${out.length} from outdoors and space; ${moodList.length} moods; ${Math.round(html.length / 1024)} KB`);
