// After changing site.json (name, title, address, download link) moods.json or moods/*.md: node tools/sync.mjs
// It writes the name, the title and the download link into index.html, and copies of moods.json and the mood
// files into js/moods-copy.js, for pages opened as a file (where a browser may not fetch).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const at = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(at(p), 'utf8');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export function build(change = {}) {
  const site = { ...JSON.parse(read('site.json')), ...change };
  let html = read('index.html');
  const swap = (re, to) => { if (!re.test(html)) throw new Error(`index.html: nothing matches ${re}`); re.lastIndex = 0; html = html.replace(re, to); };
  swap(/(<title>)[^<]*/, (_, a) => a + esc(site.title));
  swap(/(<meta property="og:title" content=")[^"]*/, (_, a) => a + esc(site.title));
  swap(/(<(\w+)[^>]*\sdata-name(?:\s[^>]*)?>)[^<]*/g, (_, a) => a + esc(site.name));
  swap(/(<link rel="canonical" href=")[^"]*/, (_, a) => a + esc(site.address));
  swap(/(<meta property="og:url" content=")[^"]*/, (_, a) => a + esc(site.address));
  swap(/(<meta property="og:image" content=")[^"]*/, (_, a) => `${a + esc(site.address)}og.jpg`);
  // the download section has two states: without a link it says that the download is almost here
  if (site.download && !/^https:\/\//.test(site.download)) throw new Error('site.json: download should be an https address, or "" while there is none');
  swap(/<div data-when="soon"[^>]*>/, `<div data-when="soon"${site.download ? ' hidden' : ''}>`);
  swap(/<div data-when="out"[^>]*>/, `<div data-when="out"${site.download ? '' : ' hidden'}>`);
  swap(/<a class="btn" id="get-it"[^>]*>/, `<a class="btn" id="get-it"${site.download ? ` href="${esc(site.download)}"` : ''}>`);
  const files = Object.fromEntries(readdirSync(at('moods')).filter((f) => f.endsWith('.md')).sort().map((f) => [f.slice(0, -3), read(`moods/${f}`)]));
  const moods = `// Written by tools/sync.mjs from moods.json and moods/*.md.\nconst MOODS_COPY = ${JSON.stringify(JSON.parse(read('moods.json')))};\nconst MOOD_FILES = ${JSON.stringify(files, null, 2)};\n`;
  return { 'index.html': html, 'js/moods-copy.js': moods };
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  for (const [p, text] of Object.entries(build())) writeFileSync(at(p), text);
  console.log('index.html and js/moods-copy.js are up to date');
}
