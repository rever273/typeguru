# Third-party notices

## keybr.com (AGPL-3.0)

- `content/typing/keybr/model-en.data` (English letter-transition table), `content/typing/keybr/blacklist-en.json` (scrambled
  blacklist) and the licence text `content/typing/keybr/LICENSE`.
- Algorithms taken from keybr.com (https://github.com/aradzie/keybr.com), reduced and adapted: the phonetic word generator
  (`packages/core/src/phonetic.ts`), guided lessons, smoothed key times and learning-rate forecast (`guided.ts`), the polynomial
  regression (`regression.ts`, whose regression and linear-equation solver are MIT-licensed, Copyright (c) Tom Alexander), and the
  text rules of `text.ts`, capital letters and punctuation with the punctuator weights (`mangle.ts`).
- TypeGuru is released under the same licence (AGPL-3.0) for this reason.

## Word lists: `content/typing/words-en.txt`, `words-ru.txt`, `obscene-ru.txt`

Built by `scripts/build-wordlist.mjs` (changes made: filtering, ordering by frequency, ё written as е, offensive words removed). The
derived lists are shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

- Frequencies (both languages): [FrequencyWords](https://github.com/hermitdave/FrequencyWords) by Hermit Dave, 2018 OpenSubtitles lists;
  its content is CC BY-SA 4.0 (its code is MIT).
- English valid words: the English Speller Database (SCOWL), Australian spelling, size 70, Copyright 2000-2026 Kevin Atkinson and others;
  the notice is reproduced in `third-party/scowl-COPYRIGHT.txt`.
- Russian valid words: [russian-words](https://github.com/danakt/russian-words), MIT, Copyright (c) 2020 Danakt Frost
  (`third-party/russian-words-LICENSE.txt`).
- keybr.com's blacklists (AGPL-3.0) were applied to remove offensive words.

## Sounds: `apps/web/public/sounds`

Kenney "Interface Sounds" (https://kenney.nl/assets/interface-sounds), CC0 1.0. See `apps/web/public/sounds/CREDITS.txt`.

## Fonts and icons

- PrimeIcons 7.0.0 by PrimeTek (MIT) is bundled for interface icons; the copyright and licence are reproduced in `third-party/primeicons-LICENSE.txt`. Version 8 is not used because its licence is different.
- The interface uses the system font stack; no web font is shipped.

## npm dependencies

Dependencies have their own licences; `package-lock.json` lists exact versions and declared licences. The dependency tree also includes LGPL-3.0-or-later and MPL-2.0 packages, as well as MIT, Apache-2.0 and other permissive licences. The licence texts of the libraries bundled into the page are published with each build as `/third-party-licenses.txt`. The DiceBear styles package has per-style terms; only the Clay style listed below is used.

## Avatars and flags

- `jpeg-js` 0.4.4 (BSD-3-Clause, Copyright Eugene Ware): server-side validation of uploaded avatars; see `third-party/jpeg-js-LICENSE.txt`.
- `@dicebear/core` 11.0.0 (MIT, DiceBear). The "Clay" avatar style is imported from `@dicebear/styles` 11.0.0: "Clay" (https://www.dicebear.com) by "DiceBear", licensed under CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). Only the Clay definition is bundled; the package's other styles carry other licences and are not used.
- `flag-icons` 7.6.0 (MIT, Panayiotis Lipiridis): individual flag SVGs, loaded on demand (Top and the language switcher).

## Interface languages

- `i18next` 27.2.10 and `react-i18next` 18.0.3 (MIT, i18next contributors).

## Russian typing

- `content/typing/keybr/model-ru.data`, `blacklist-ru.json`: keybr.com (AGPL-3.0). The word lists are described above.

## TypeWorld (3D world)

- `three` 0.187.0 (MIT, Copyright © 2010-2026 three.js authors): rendering, the orbit camera controls (`three/addons/controls/OrbitControls.js`).
  Bundled into the separately loaded World page; its licence text is part of the published `third-party-licenses.txt`.
- All block textures, shapes and icons are drawn by TypeGuru's own code at run time (`apps/web/src/world/`); no textures or models are downloaded.
