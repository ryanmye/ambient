// Copies the plugin's genome library and knot drawing into js/ambient-lib.js, unchanged except for two things: each
// module sits in a function of its own, so that the page also works when opened as a file (browsers refuse modules
// there), and imports read from the modules before it. Comments stay; the licence line at the
// top of each becomes the one the plugin is published under.
//
//   node tools/vendor.mjs <the plugin's folder>
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const from = process.argv[2];
if (!from) { console.error('usage: node tools/vendor.mjs <plugin folder>'); process.exit(2); }
const FILES = ['rng', 'theory', 'tables', 'guests', 'feel', 'own', 'moods', 'harmony', 'genome', 'tide', 'arc', 'moodshape', 'where', 'moodfile', 'moodtext'].map((n) => `lib/${n}.js`)
  .concat(['window/js/dna.js', 'window/js/knots.js']);

const done = new Set();
const out = ['// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0\n// Copied from the Ambient plugin by tools/vendor.mjs: do not edit here. Licence and notices: ../LICENSE, ../NOTICE\n\nconst AmbientLib = {};\n// The engine that plays is left out: this page only reads and draws, so shownOf() and writeMd() don\'t work here.\nAmbientLib.engine = {};\n'];
for (const f of FILES) {
  const id = basename(f, '.js');
  const names = [];
  const code = readFileSync(join(from, f), 'utf8')
    .replace(/^\/\/ (Private\. All rights reserved\.|SPDX-License-Identifier: .*)\n(\/\/ Copyright .*\n)?/, '// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0\n')
    .replace(/fromText\('\w+', 'morning'\)/, "fromText('Anna', 'morning')")
    .replace(/^import \{([^}]*)\} from '\.\/([\w-]+)\.js';$/gm, (_, list, m) => `const {${list}} = AmbientLib['${m}'];`)
    .replace(/^import \* as (\w+) from '\.\/([\w-]+)\.js';$/gm, (_, as, m) => `const ${as} = AmbientLib['${m}'];`)
    .replace(/^export \{([^}]*)\};$/gm, (_, list) => { names.push(...list.split(',').map((s) => s.trim())); return ''; })
    .replace(/^export (const|function|class) (\w+)/gm, (_, kind, name) => { names.push(name); return `${kind} ${name}`; });
  if (/^(import|export) /m.test(code)) throw new Error(`${f}: an import or export this tool doesn't know`);
  if (/all rights reserved/i.test(code)) throw new Error(`${f}: its licence line is one this tool doesn't know`);
  for (const [, need] of code.matchAll(/AmbientLib\['([\w-]+)'\]/g)) if (need !== 'engine' && !done.has(need)) throw new Error(`${f} needs ${need}, which isn't copied before it`);
  done.add(id);
  out.push(`// ──────────── ${f} ────────────\nAmbientLib['${id}'] = (() => {\n${code}\nreturn { ${[...new Set(names)].join(', ')} };\n})();\n`);
}
const to = new URL('../js/ambient-lib.js', import.meta.url);
writeFileSync(to, out.join('\n'));
console.log(`js/ambient-lib.js: ${FILES.length} modules`);
