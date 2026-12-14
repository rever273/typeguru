# Third-party notices

## Keybr (AGPL-3.0)

[Keybr](https://github.com/aradzie/keybr.com) inspired TypeGuru's approach to learning one key at a time. TypeGuru has its own
application and adapts selected parts of the Keybr source. Copyright remains with the respective contributors.

- The English and Russian letter-transition models and scrambled blacklists are in
  [content/typing/models](content/typing/models/). The bundled [upstream licence](content/typing/models/LICENSE) applies to those files.
- The Spanish blacklist in the same folder comes from [this upstream revision](https://github.com/aradzie/keybr.com/blob/2e241481af73e08b233bfcd85e6f3b8902b15903/packages/keybr-phonetic-model/lib/blacklist/blacklist-es.json).
- The adapted phonetic generation and sampling code (`packages/core/src/phonetic.ts`) comes from
  `packages/keybr-phonetic-model/lib` and `packages/keybr-rand/lib`.
- The guided lessons, smoothing and learning-rate forecast in `packages/core/src/guided.ts`, `text.ts` and `mangle.ts`
  adapt code from `packages/keybr-lesson/lib`, `packages/keybr-result/lib` and the punctuation weights in
  `packages/keybr-phonetic-model/lib/letter.ts`. TypeGuru changes the lesson and progression rules for its own practice flow.
- The forecast in `packages/core/src/regression.ts` adapts code from `packages/keybr-math/lib`. The regression and linear-equation
  solver are MIT-licensed, Copyright (c) Tom Alexander. The licence is reproduced in
  [third-party/regression-MIT.txt](third-party/regression-MIT.txt).

## Word lists

Built by `scripts/build-wordlist.mjs` (changes made: filtering, ordering by frequency, ё written as е, offensive words removed). The
derived lists are shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

- Frequencies (both languages): [FrequencyWords](https://github.com/hermitdave/FrequencyWords) by Hermit Dave, 2018 OpenSubtitles lists;
  its content is CC BY-SA 4.0 (its code is MIT).
- English valid words: the English Speller Database (SCOWL), Australian spelling, size 50, Copyright 2000-2026 Kevin Atkinson and others;
  the notice is reproduced in `third-party/scowl-COPYRIGHT.txt`.
- Russian valid words: [russian-words](https://github.com/danakt/russian-words), MIT, Copyright (c) 2020 Danakt Frost
  (`third-party/russian-words-LICENSE.txt`).
- Russian spellings are also checked against [dictionary-ru](https://github.com/wooorm/dictionaries/tree/main/dictionaries/ru)
  (BSD-3-Clause) with `nspell`. Both are local build inputs and are not bundled.
- keybr.com's blacklists (AGPL-3.0) were applied to remove offensive words.

The Spanish list `content/typing/words-es.txt` and its derived `content/typing/models/model-es.data` use
[FrequencyWords Spanish 2018](https://github.com/hermitdave/FrequencyWords/blob/bd9e23103f0a7f89b4c604ecf8638e6f62ee0211/content/2018/es/es_50k.txt)
by Hermit Dave, based on OpenSubtitles. Both outputs are shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
`scripts/build-spanish-data.mjs` keeps the source order, normalises spelling to NFC, filters words and removes the frequency column.
The word-list build checks candidate spellings using [RLA-ES](https://github.com/sbosio/rla-es) via `dictionary-es@4.0.0` and
`nspell@2.1.5`. The spelling dictionary and checker are local build inputs and are not bundled. Spanish dictionary words retain accents.
The optional transition-model build uses base letters for invented words.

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

## TypeWorld (3D world)

- `three` 0.187.0 (MIT, Copyright © 2010-2026 three.js authors): rendering, the orbit camera controls (`three/addons/controls/OrbitControls.js`).
  Bundled into the separately loaded World page; its licence text is part of the published `third-party-licenses.txt`.
- All block textures, shapes and icons are drawn by TypeGuru's own code at run time (`apps/web/src/world/`); no textures or models are downloaded.
