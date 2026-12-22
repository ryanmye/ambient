// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Mood files on the page. The reader is the plugin's own (moodtext.js and moodfile.js in ambient-lib.js), so what it says
// here it says there; this only joins it to the strand and puts it into sentences.

const MoodText = (() => {
  const { genome, harmony, moods, moodfile, moodtext, moodshape } = AmbientLib;
  const spaced = (dna) => dna.match(/.{3}/g).join(' ');
  const lineOf = (key) => new RegExp(`^([-*+•]\\s*${key}\\s*:\\s*).*$`, 'im');
  const put = (text, key, value) => (lineOf(key).test(text) ? text.replace(lineOf(key), (_, head) => head + value) : null);

  /** @returns {{file, org, one: boolean, chords: {name, tones}[], says: object, silent: string[], notes: string[]} | {error: string}} */
  function read(text) {
    const r = moodtext.readMood(text);
    if (r.error) return r;
    const { file } = r;
    return moods.withMood(moodfile.moodOf(file), (id) => {
      const org = { ...moodfile.pieceOf(file), mood: id };
      const plan = genome.decode(org);
      const list = genome.planChords(plan);
      const one = file.harmony.movement === 'one';
      if (one) list[0] = harmony.homeChord(plan.key, plan.harmony[0]);
      return {
        file, org, one, plan, notes: r.notes.map(moodtext.sayNote),
        chords: list.map((c) => ({ name: c.name, tones: c.pcs.map((pc) => harmony.pcName(pc, plan.key)) })),
        says: genome.describe(org), silent: genome.planShape(plan).silent,
      };
    });
  }

  /** Another strand in a text; the line that names its chord follows, the rest stays as it was written. */
  function withStrand(text, dna) {
    const out = put(text, 'strand', spaced(dna)) ?? `${text.trimEnd()}\n- strand: ${spaced(dna)}\n`;
    const r = read(out);
    return r.error ? out : put(out, 'home chord', r.chords[0].name) ?? out;
  }

  /** The same mood under another name: without a strand, the reader makes one from the name, always the same. */
  function named(text, name) {
    const bare = text.replace(/^#\s.*$/m, () => `# ${name}`).replace(/^[-*+•]\s*strand\s*:.*\n?/im, '');
    const r = read(bare);
    return r.error ? text : withStrand(text.replace(/^#\s.*$/m, () => `# ${name}`), r.org.dna);
  }

  const setCodon = (r, i, value) => genome.toDna(genome.values(r.org.dna).map((v, k) => (k === i ? value : v)));
  const jobs = (file) => file.roles.filter((r) => r.places.length && !r.set).map((r) => [r.role, moodshape.ROLE_JOB[r.role]]);
  return { read, withStrand, named, setCodon, jobs };
})();
