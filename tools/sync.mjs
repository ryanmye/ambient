// After changing site.json (name, title, address, how to install) moods.json or moods/*.md: node tools/sync.mjs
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
  swap(/(<(\w+)[^>]*\sdata-needs(?:\s[^>]*)?>)[^<]*/g, (_, a) => a + esc(site.needs));
  // the install part has three states: in Rig's own list, a folder to download, or not yet
  for (const k of ['download', 'older']) if (site[k] && !/^https:\/\//.test(site[k])) throw new Error(`site.json: ${k} should be an https address, or "" while there is none`);
  if (site.catalogue && !(site.download && site.older)) throw new Error('site.json: with "catalogue" true, "download" and "older" are still needed, for the ways by hand');
  const state = site.catalogue ? 'catalogue' : site.download ? 'folder' : 'soon';
  for (const k of ['soon', 'catalogue', 'folder']) swap(new RegExp(`<div data-when="${k}"[^>]*>`), `<div data-when="${k}"${k === state ? '' : ' hidden'}>`);
  // a link in a part that isn't shown has no address, so that nothing on the page leads nowhere
  const link = (id, to) => swap(new RegExp(`(<a (?:class="btn" )?id="${id}")[^>]*>`), (_, a) => `${a}${to ? ` href="${esc(to)}"` : ''}>`);
  link('get-it', state === 'folder' ? site.download : '');
  link('get-zip', state === 'catalogue' ? site.download : '');
  link('get-old', state === 'catalogue' ? site.older : '');
  const files = Object.fromEntries(readdirSync(at('moods')).filter((f) => f.endsWith('.md')).sort().map((f) => [f.slice(0, -3), read(`moods/${f}`)]));
  const moods = `// Written by tools/sync.mjs from moods.json and moods/*.md.\nconst MOODS_COPY = ${JSON.stringify(JSON.parse(read('moods.json')))};\nconst MOOD_FILES = ${JSON.stringify(files, null, 2)};\n`;
  return { 'index.html': html, 'js/moods-copy.js': moods };
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  for (const [p, text] of Object.entries(build())) writeFileSync(at(p), text);
  console.log('index.html and js/moods-copy.js are up to date');
}
