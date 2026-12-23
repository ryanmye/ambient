# Ambient: the listening page

Quiet music that keeps going by itself, for [Worship Rig](https://ryanmye.github.io/worship-rig/). This is its page:
<https://ryanmye.github.io/ambient/>. Plain HTML, CSS and JavaScript; no build, no trackers, nothing loaded from elsewhere.

    node tools/serve.mjs          # http://127.0.0.1:8620/ambient/
    node --test test/site.test.mjs   # needs Playwright; see the top of test/site.test.mjs

- `site.json`: name, title, address, and how to install. `catalogue: true` shows Worship Rig's own plugin list first and the way by hand
  second; `false` shows only the way by hand, with `download`; with no `download` either, the page says it is almost here. `older` is
  the zip for older versions of Worship Rig, which take the plugin and its sounds one by one.
- `moods.json`: all the moods. One with `takes` can be heard, and one with `cloth: true` also hangs at the top. `en` says a name in
  English; `overlap` is for a piece with a beat, which should cross into its next round quickly.
- `moods/`: the mood files one can read on the page.
- After changing any of these: `node tools/sync.mjs`.
- `js/ambient-look.js` (worlds, pictures) and `js/ambient-lib.js` (strands, mood files) are copied from the plugin:
  `node tools/vendor.mjs <the folder "Ambient" of the download>`.
- `sounds.html`, where the sounds come from: `node tools/sounds.mjs <the download's sounds.json>`.
- `tools/cut.py` cuts a recording for the page; about -21 LUFS, all alike.

## Licences

The page and the plugin's code in it: [PolyForm Noncommercial 1.0.0](LICENSE). Mood files: [MIT](moods/LICENSE). Recordings: for
listening on the page, [all rights reserved](audio/LICENSE). Everyone whose work is in it: [NOTICE](NOTICE) and the page's
last section.
