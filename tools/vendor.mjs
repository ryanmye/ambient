// Copies the plugin's worlds, pictures and knots into js/ambient-look.js and its genome and mood files into js/ambient-lib.js, unchanged except for two things: each
// module sits in a function of its own, so that the page also works when opened as a file (browsers refuse modules
// there), and imports read from the modules before it. Comments stay; the licence line at the
// top of each becomes the one the plugin is published under.
//
// What the pictures take from the plugin's scenes (js/ambient-look.js, `shared`) comes along by itself, but only the functions they
// really use: the scenes themselves aren't on the page.
//
//   node tools/vendor.mjs <the plugin's folder>     best the one inside the public download
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const from = process.argv[2];
if (!from) { console.error('usage: node tools/vendor.mjs <plugin folder>'); process.exit(2); }
const lib = (...n) => n.map((x) => `lib/${x}.js`), win = (...n) => n.map((x) => `window/js/${x}.js`);
// what every visitor needs for the cloths and pictures, and what only the strand and the mood files need (js/page.js loads it then)
const BUNDLES = {
  'ambient-look.js': { files: [...lib('rng', 'guests', 'feel', 'tide'), ...win('knots', 'looks', 'cloth', 'ship', 'pictures')], shared: win('pictures')[0], more: { looks: ['WORLDS'] },
    head: "const AmbientLib = {};\n// Only a mood that isn't one of its own would make looks.js ask for its numbers.\nAmbientLib.moods = { MOODS: {} };\n", given: ['moods'] },
  'ambient-lib.js': { files: [...lib('theory', 'tables', 'own', 'moods', 'harmony', 'genome', 'arc', 'moodshape', 'where', 'moodfile', 'moodtext'), ...win('dna')], more: {},
    head: "// Needs ambient-look.js before it. The engine that plays is left out: this page only reads and draws, so shownOf() and writeMd() don't work here.\nAmbientLib.engine = {};\n", given: ['engine', 'rng', 'guests', 'feel', 'knots'] },
};

/** What stands behind the cords of the plugin's window isn't on the page. */
const source = (f) => readFileSync(join(from, f), 'utf8').replace(/^export const PIECES = Object\.freeze\(\{\n[\s\S]*?^\}\);$/m, 'export const PIECES = {};').replace(/; export (?=const |function |class )/g, ';\nexport ');
/** A module cut into what stands at its top level: each piece with its comment, and the names it gives. */
function pieces(code) {
  const out = []; let now = null;
  for (const l of code.split('\n')) {
    const starts = /^(export )?(const|let|function|class) /.test(l), says = /^\/[/*]/.test(l);
    if (says && !(now && now.says && !now.on)) { now = { text: [], says: true }; out.push(now); } else if (starts && !(now && now.says && !now.on)) { now = { text: [] }; out.push(now); } else if (!now) { now = { text: [] }; out.push(now); }
    if (starts) now.on = true; now.text.push(l);
  }
  return out.map(({ text }) => { const t = text.join('\n'), line = text.find((l) => /^(export )?(const|let|function|class) /.test(l)) || ''; return { text: t, always: !line || /^(export )?const \{/.test(line), names: line ? given_(t.slice(t.indexOf(line))) : [] }; });
}
/** The names a declaration gives: one for a function or a class, for a const all that stand at its own level. */
function given_(t) {
  const head = /^(?:export )?(const|let|function|class) (\w+)/.exec(t), names = head ? [head[2]] : []; if (!head || /function|class/.test(head[1])) return names;
  let deep = 0; for (let i = head[0].length; i < t.length; i++) { const c = t[i]; if (c === "'" || c === '`' || c === '"') { for (i++; t[i] !== c; i++) if (t[i] === '\\') i++; } else if (c === '/' && t[i + 1] === '/') { while (t[i] !== '\n' && i < t.length) i++; } else if (c === '/' && /[(,=:[!&|?{};]\s*$/.test(t.slice(Math.max(0, i - 3), i))) { for (i++; t[i] !== '/'; i++) { if (t[i] === '\\') i++; else if (t[i] === '[') while (t[i] !== ']') i++; } } else if ('([{'.includes(c)) deep++; else if (')]}'.includes(c)) deep--; else if (c === ';' && !deep) break; else if (c === ',' && !deep) { const m = /^,\s*(\w+)\s*=/.exec(t.slice(i)); if (m) names.push(m[1]); } }
  return names;
}
const IMPORT = /^import \{([^}]*)\} from '([^']+)';$/gm, has = (text, name) => new RegExp(`(?<![\\w$])(?<!(?:^|[^.])\\.)${name}(?![\\w$])`).test(text), bare = (text) => text.replace(/^\s*\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
/** The modules `f` uses that aren't given: only what is used of them, in the order in which they need each other. */
function shared(f, given) {
  const want = new Map(), kept = new Map(), needs = (path, body, src) => [...src.matchAll(IMPORT)].map(([, list, at]) => [join(path, '..', at), list.split(',').map((x) => x.trim().split(' as ')).filter((x) => has(body, x.at(-1))).map((x) => x[0])]).filter(([, l]) => l.length);
  const ask = (path, src, body) => { let new_ = false; for (const [m, names] of needs(path, body, src)) { if (given.has(basename(m, '.js'))) continue; const w = want.get(m) || want.set(m, new Set()).get(m); for (const n of names) if (!w.has(n)) { w.add(n); new_ = true; } } return new_; };
  ask(f, source(f), bare(source(f).replace(IMPORT, '')));
  for (let again = true; again;) { again = false; for (const [m, names] of [...want]) { const src = source(m), all = pieces(src.replace(IMPORT, '')), keep = new Set(all.filter((x) => x.always || x.names.some((n) => names.has(n)))); for (let more = true; more;) { more = false; const body = bare([...keep].map((x) => x.text).join('\n')); for (const x of all) if (!keep.has(x) && x.names.some((n) => has(body, n))) { keep.add(x); more = true; } } const text = all.filter((x) => keep.has(x)).map((x) => x.text).join('\n'); kept.set(m, { text, src }); if (ask(m, src, bare(text))) again = true; } }
  const order = [], put = (m, way = []) => { if (order.includes(m)) return; if (way.includes(m)) throw new Error(`${m} and ${way.at(-1)} need each other`); const { text, src } = kept.get(m); for (const [d] of needs(m, bare(text), src)) if (kept.has(d)) put(d, [...way, m]); order.push(m); }; for (const m of kept.keys()) put(m);
  return new Map(order.map((m) => { const { text, src } = kept.get(m), lines = [...src.matchAll(IMPORT)].map(([, list, at]) => [list.split(',').map((x) => x.trim()).filter((x) => has(bare(text), x.split(' as ').at(-1))), at]).filter(([l]) => l.length).map(([l, at]) => `import { ${l.join(', ')} } from '${at}';`); return [m, `// ${/^\/\/ (Private|SPDX)[^\n]*/.exec(src)[0].slice(3)}\n//\n// Only what the pictures use of it.\n\n${lines.join('\n')}\n${text.replace(/^\/\/ (Private|SPDX)[^\n]*\n(\/\/[^\n]*\n)*/, '')}`]; }));
}

for (const [to, { files: named, shared: by, more, head, given }] of Object.entries(BUNDLES)) {
const done = new Set(given), extra = by ? shared(by, new Set([...given, ...named.map((f) => basename(f, '.js'))])) : new Map(), files = named.flatMap((f) => (f === by ? [...extra.keys(), f] : [f]));
const out = [`// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0\n// Copied from the Ambient plugin by tools/vendor.mjs: do not edit here. Licence and notices: ../LICENSE, ../NOTICE\n\n${head}`];
for (const f of files) {
  const id = basename(f, '.js');
  const names = [...(more[basename(f, '.js')] || [])];
  const code = (extra.get(f) ?? source(f))
    .replace(/^\/\/ (Private\. All rights reserved\.|SPDX-License-Identifier: .*)\n(\/\/ Copyright .*\n)?/, '// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0\n')
    .replace(/label: '[A-Z][a-z]+ glass'/, "label: 'Glass voice'")   // as the public build says it
    // moods that are places are written round by round by code that the page doesn't need: here they have only a name and a look
    .replace("import { scenes } from './scenes/index.js';\n", 'const scenes = () => ({});\n')
    .replace(/fromText\('\w+', 'morning'\)/, "fromText('Anna', 'morning')")
    .replace(/^import \{([^}]*)\} from '(?:\.\.?\/)+(?:lib\/)?([\w-]+)\.js';$/gm, (_, list, m) => `const {${list.replace(/(\w+) as (\w+)/g, '$1: $2')}} = AmbientLib['${m}'];`)
    .replace(/^import \* as (\w+) from '\.\/([\w-]+)\.js';$/gm, (_, as, m) => `const ${as} = AmbientLib['${m}'];`)
    .replace(/^export \{([^}]*)\};$/gm, (_, list) => { names.push(...list.split(',').map((s) => s.trim())); return ''; })
    .replace(/^export (const|function|class) (\w+)/gm, (_, kind, name, at, all) => { names.push(...given_(all.slice(at))); return `${kind} ${name}`; });
  if (/^(import|export) /m.test(code)) throw new Error(`${f}: an import or export this tool doesn't know`);
  if (/all rights reserved/i.test(code)) throw new Error(`${f}: its licence line is one this tool doesn't know`);
  for (const [, need] of code.matchAll(/AmbientLib\['([\w-]+)'\]/g)) if (!done.has(need)) throw new Error(`${f} needs ${need}, which isn't copied before it`);
  done.add(id);
  out.push(`// ──────────── ${f} ────────────\nAmbientLib['${id}'] = (() => {\n${code}\nreturn { ${[...new Set(names)].join(', ')} };\n})();\n`);
}
writeFileSync(new URL(`../js/${to}`, import.meta.url), out.join('\n'));
console.log(`js/${to}: ${files.length} modules, ${Math.round(out.join('\n').length / 1024)} KB`);
}
