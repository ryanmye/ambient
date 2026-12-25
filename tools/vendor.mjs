// Copies the plugin's worlds, pictures and knots into js/ambient-look.js and its genome and mood files into js/ambient-lib.js, unchanged except for two things: each
// module sits in a function of its own, so that the page also works when opened as a file (browsers refuse modules
// there), and imports read from the modules before it. Comments stay; the licence line at the
// top of each becomes the one the plugin is published under.
//
//   node tools/vendor.mjs <the plugin's folder>     best the one inside the public download
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const from = process.argv[2];
if (!from) { console.error('usage: node tools/vendor.mjs <plugin folder>'); process.exit(2); }
const lib = (...n) => n.map((x) => `lib/${x}.js`), win = (...n) => n.map((x) => `window/js/${x}.js`);
// what every visitor needs for the cloths and pictures, and what only the strand and the mood files need (js/page.js loads it then)
const BUNDLES = {
  'ambient-look.js': { files: [...lib('rng', 'guests', 'feel', 'tide'), ...win('knots', 'looks', 'cloth', 'ship', 'pictures')], more: { looks: ['WORLDS'] },
    head: "const AmbientLib = {};\n// Only a mood that isn't one of its own would make looks.js ask for its numbers.\nAmbientLib.moods = { MOODS: {} };\n", given: ['moods'] },
  'ambient-lib.js': { files: [...lib('theory', 'tables', 'own', 'moods', 'harmony', 'genome', 'arc', 'moodshape', 'where', 'moodfile', 'moodtext'), ...win('dna')], more: {},
    head: "// Needs ambient-look.js before it. The engine that plays is left out: this page only reads and draws, so shownOf() and writeMd() don't work here.\nAmbientLib.engine = {};\n", given: ['engine', 'rng', 'guests', 'feel', 'knots'] },
};

for (const [to, { files, more, head, given }] of Object.entries(BUNDLES)) {
const done = new Set(given);
const out = [`// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0\n// Copied from the Ambient plugin by tools/vendor.mjs: do not edit here. Licence and notices: ../LICENSE, ../NOTICE\n\n${head}`];
for (const f of files) {
  const id = basename(f, '.js');
  const names = [...(more[basename(f, '.js')] || [])];
  const code = readFileSync(join(from, f), 'utf8')
    .replace(/^\/\/ (Private\. All rights reserved\.|SPDX-License-Identifier: .*)\n(\/\/ Copyright .*\n)?/, '// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0\n')
    .replace(/label: '[A-Z][a-z]+ glass'/, "label: 'Glass voice'")   // as the public build says it
    // moods that are places are written round by round by code that the page doesn't need: here they have only a name and a look
    .replace("import { scenes } from './scenes/index.js';\n", 'const scenes = () => ({});\n')
    // what stands behind the cords of the plugin's window isn't on the page
    .replace(/^export const PIECES = Object\.freeze\(\{\n[\s\S]*?^\}\);$/m, 'export const PIECES = {};')
    .replace(/fromText\('\w+', 'morning'\)/, "fromText('Anna', 'morning')")
    .replace(/^import \{([^}]*)\} from '(?:\.\.?\/)+(?:lib\/)?([\w-]+)\.js';$/gm, (_, list, m) => `const {${list}} = AmbientLib['${m}'];`)
    .replace(/^import \* as (\w+) from '\.\/([\w-]+)\.js';$/gm, (_, as, m) => `const ${as} = AmbientLib['${m}'];`)
    .replace(/^export \{([^}]*)\};$/gm, (_, list) => { names.push(...list.split(',').map((s) => s.trim())); return ''; })
    .replace(/^export (const|function|class) (\w+)/gm, (_, kind, name) => { names.push(name); return `${kind} ${name}`; });
  if (/^(import|export) /m.test(code)) throw new Error(`${f}: an import or export this tool doesn't know`);
  if (/all rights reserved/i.test(code)) throw new Error(`${f}: its licence line is one this tool doesn't know`);
  for (const [, need] of code.matchAll(/AmbientLib\['([\w-]+)'\]/g)) if (!done.has(need)) throw new Error(`${f} needs ${need}, which isn't copied before it`);
  done.add(id);
  out.push(`// ──────────── ${f} ────────────\nAmbientLib['${id}'] = (() => {\n${code}\nreturn { ${[...new Set(names)].join(', ')} };\n})();\n`);
}
writeFileSync(new URL(`../js/${to}`, import.meta.url), out.join('\n'));
console.log(`js/${to}: ${files.length} modules, ${Math.round(out.join('\n').length / 1024)} KB`);
}
