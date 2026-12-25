# Adding a typing layout

Spanish (Spain) is the reference profile. Follow these steps when adding another layout with the existing input methods:

1. Add a stable ID to `packages/contracts/src/typingProfiles.ts`. Keep the training ID, language and physical layout separate.
   Define the training alphabet and any symbol aliases. An alias affects progress and statistics. The learner still has to type the
   exact issued character. For example, Spanish `á` records the key goal `a`, and typing `a` for `á` counts as an error.
2. Supply an NFC word list whose words use every training goal, rude roots (`packages/core/src/badWords/roots.ts`), the vowels in
   `packages/core/src/pseudoWords.ts` and a large dictionary in `scripts/build-pieces.ts`, with documented sources and licences. That script then
   builds the data of made-up words.
   Register the pack in `apps/worker/src/keyData.ts` and the lazy loader in `apps/web/src/offline/offlinePlan.ts`.
   Use `scripts/build-spanish-data.mjs` as an example of a reproducible build. To refresh the Spanish list, install its two
   spelling-check dependencies in an ignored directory with
   `npm install --prefix var/spanish/lexicon --no-save --ignore-scripts nspell@2.1.5 dictionary-es@4.0.0`, then run
   `npx tsx scripts/build-spanish-data.mjs var/spanish/es_50k.txt var/spanish/lexicon` using the pinned FrequencyWords input from
   [Third-party notices](../THIRD_PARTY_NOTICES.md). Run
   `npx tsx scripts/build-pieces.ts var/spanish/lexicon` afterwards.
3. Supply the physical keys, geometry, home positions, Shift and AltGr mappings and any dead-key sequences in
   `apps/web/src/components/TypingKeyboard.tsx`. Only generate punctuation the selected layout can enter. Add the layout hint and
   practice help in all interface languages. Test a real keyboard for any new input sequence.
4. Verify a complete lesson, a test, offline generation, statistics and the filtered boards. Test language switching after issue
   and a guest merge. No API or D1 schema change is needed for a new ID with the existing methods. The fast word index supports
   up to 32 training keys per layout.

The layout is independent of the interface locale. Adding a second physical variant of the same language requires a decision on
whether it shares progress or gets a separate training ID. The first Spanish profile uses a distinct ID and the Spain ISO keyboard.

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

Set the Worker variable `DISABLED_TYPING_LAYOUTS=es` to suspend new Spanish starts. Issued lessons and tests can finish and saved
results stay accessible. Once Spanish results exist, use a compatible Worker for rollback and keep the widened schema.
