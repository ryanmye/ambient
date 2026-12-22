# Ambient: the listening page

Quiet music that keeps going by itself, for [Worship Rig](https://ryanmye.github.io/worship-rig/). This is its page:
<https://ryanmye.github.io/ambient/>. Plain HTML, CSS and JavaScript; no build, no trackers, nothing loaded from elsewhere.

    node tools/serve.mjs          # http://127.0.0.1:8620/ambient/
    node --test test/site.test.mjs   # needs Playwright; see the top of test/site.test.mjs

- `site.json`: name, title, address, and `download`. While `download` is empty the page says the download is almost here; with a
  link in it, the button and the steps appear.
- `moods.json`: which moods can be heard, and which mood files are the examples.
- After changing either, or a file in `moods/`: `node tools/sync.mjs`.
- `js/ambient-lib.js` is copied from the plugin by `tools/vendor.mjs`.

## Licences

The page and the plugin's code in it: [PolyForm Noncommercial 1.0.0](LICENSE). Mood files: [MIT](moods/LICENSE). Recordings: for
listening on the page, [all rights reserved](audio/LICENSE). Everyone whose work is in it: [NOTICE](NOTICE) and the page's
last section.
