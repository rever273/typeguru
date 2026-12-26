# Adding a typing language or a keyboard layout

Two different things are called a layout:

- **A typing language** (`TYPING_PROFILES`): its own words, letters, progress and statistics. Now: English, Russian, Spanish, German, French,
  Brazilian Portuguese.
- **An arrangement of the keys for a language we have** (Dvorak, Canadian French...): only the drawing and the finger hints. Lessons, progress and
  statistics go by the character and do not depend on it. What is typed comes from the system layout, so a press is judged by its character, whatever
  is drawn.

Do not take code or tables from other typing trainers. Every source and its licence goes to [Third-party notices](../THIRD_PARTY_NOTICES.md).

## A keyboard layout

1. Add it to `LAYOUTS` in `scripts/keyboard-layouts.mjs`: from xkeyboard-config (`fromXkb`; `withAccents` when the language has dead keys or letters
   outside a-z), or typed in by hand from what its author publishes (`byHand`). Its comment says which files it needs. A new
   language or alphabet there: `ALPHABET`, `LETTERS` (accented letters), `FILES` (includes that are read), `NAMED` and `DEAD` (names of characters and accents), and
   the type of `STANDARD_LAYOUTS` it writes. Run it; the lines of
   the other layouts in `keyboardLetterLayouts.ts` must not change.
2. Name it in every interface language: `settings.layout_<id>`, with `_` for `-`.
3. Compare the drawing with a picture of the system layout, Shift and AltGr included: xkeyboard-config and Windows differ in places (`prefer`, `own`, `dead`).
   Add what is special to `apps/web/test/accentedLayouts.test.ts`.
4. If it is what shops sell in one country, name the country in `BY_COUNTRY` of `keyboardGeometry.ts`: browsers from there start with it. When Apple sells another keyboard there, name it in `BY_COUNTRY_MAC` too.

How a letter is found on a layout, in this order: a replacement (`standIn`: Swiss German has no ß, so s is typed), a key of its own, plain or with
Shift (for a capital only when Shift gives that capital), a dead key and the base letter, AltGr, a dead key that is under AltGr itself. A mark that is on a dead key
is that key and the space bar. Neo reaches its symbols with keys of its own (`third`).

## A typing language

1. **Profile**: `packages/contracts/src/typingProfiles.ts`, a stable ID (two letters where possible). A letter with a key of its own on the usual board is a
   training letter (ñ, ß, é); a letter made with a dead key is an alias of its base letter: it counts for that letter, but must still be typed exactly.
   At most 32 letters. `noCapital`: letters whose capital the usual system layout cannot type.
2. **Words**: `scripts/word-lists/<lang>.ts` (frequencies, Hunspell dictionary, names and other words to leave out), then
   `npx tsx scripts/build-word-list.ts <lang> <folder with the dictionary>`. Read the first 3,000 words one by one: the first 1,000 are the typing test. Rude words:
   `packages/core/src/badWords/languages/<lang>.ts`, registered in `roots.ts`.
3. **Made-up words**: `npx tsx scripts/build-pieces.ts <folder> <lang>`, after every change of the words or of the rude roots.
4. **Rules**: `packages/core/src/languages/<lang>.ts`, registered in `index.ts` there: order of the letters (rules in `letterOrder.ts`), vowels, marks counted in books, marks
   that cannot be typed, elision.
5. **Data in the bundles**: `apps/worker/src/keyData.ts`, `apps/web/src/offline/keyData<Lang>.ts` and `offlinePlan.ts`.
6. **Keyboard**: the standard layout in `STANDARD` of `scripts/keyboard-layouts.mjs` and `KEYBOARD_LAYOUTS` of `keyboardGeometry.ts`, the alternatives as above.
7. **Texts** in every interface language: `game.layoutHint_<lang>`, `game.help_<lang>`, `settings.layout_standard_<lang>`. New letters also need a drawing in
   `apps/web/src/world/voxelFont.ts` (letters of TypeWorld).
8. **Books** of the typing test are kept outside this repository.
9. **Checks**: `packages/core/test/languages.test.ts` walks all languages and finds a missing table; add the language to the tests of the letters outside a-z
   (`apps/worker/test/typingLanguage.test.ts`) and a test of its own like `spanish.test.ts`. Then by hand: a lesson, a test with words and with a book, an offline lesson,
   statistics, Top filtered by the language, a change of the language in the middle of a lesson, a guest merge. Type the letters outside a-z in every way people have: own key,
   dead key, AltGr, Option on a Mac, a phone (`typedWithModifier`, `takesDeadKey` in `keyboardGeometry.ts`, `appended` in `touchTyping.tsx`).

Never write a list of languages or a range of letters (`[a-z]`) into other code: use `TYPING_LANGUAGES`, `TYPING_PROFILES` and `typingGoal`. Such a range once
stored ñ and lost it when reading. No API or database change is needed for a new ID.

Spanish has an older script of its own, `scripts/build-spanish-data.mjs`. To refresh its list, install its two spelling-check dependencies in an ignored directory with
`npm install --prefix var/spanish/lexicon --no-save --ignore-scripts nspell@2.1.5 dictionary-es@4.0.0`, then run
`npx tsx scripts/build-spanish-data.mjs var/spanish/es_50k.txt var/spanish/lexicon` using the pinned FrequencyWords input from the notices.

## An interface language

Independent of the typing languages, but a typing language without an interface and a home page brings few people.

1. Texts: `apps/web/src/i18n/locales/<lang>.ts`, `world/<lang>.ts`, `chatSurvey/<lang>.ts`; register them in `i18n/index.ts` (`LANGUAGES`, `LOADERS`), `i18n/allResources.ts`,
   `locales/chatSurvey.ts` and `apps/web/vite.config.ts`.
2. Address: `HOME_PATHS` and `HTML_LANG` in `apps/web/src/seo/site.ts`. A visitor of `/<lang>/` whom the server does not know starts in the typing language of the same ID.
3. The search texts and the sitemap of the hosted site are kept outside this repository; without them neutral English ones are used.
4. A language without a blog links to the English one; `BlogSiteLanguage` names those that have one.
5. `apps/web/test/i18n.test.ts` compares keys, values, tags and plural forms. Look at every page at 320 px: German and French are long.

## Migration and rollback

0027 copies raw lesson facts, XP and the per-layout projections with their IDs intact. It recreates their indexes and triggers,
including one active lesson per owner and protection for finished records. Run `npm run db:migrate:local` on a disposable database
or pass a scratch state directory to `node scripts/layout-migration.mjs --local`. Verify counts and row contents before and after,
the XP foreign key, immutable records and the board indexes. Check available D1 rows written before applying to a populated database.

Deployments with the optional operator schema must stage the reviewed SQL before applying 0027. Set the staged filename to
`0027_typing_profiles.sql` and generate its contents with `node scripts/layout-migration.mjs --prepare <private-output-file>` from a
checkout containing that extension. Compare the staged SQL and verify that the two attached triggers are present at its end.
Apply it as the same numbered Wrangler migration in a private staging migrations directory. Keep the ordinary checked-in file
for clean installations. Verify migration history and the operational schema after applying.

0072 gives the letter album the same rule for IDs.

Set the Worker variable `DISABLED_TYPING_LAYOUTS=es` (or several, by commas) to suspend new starts in a language. Issued lessons and tests can finish and saved
results stay accessible. Once results of a new language exist, use a compatible Worker for rollback and keep the widened schema.
