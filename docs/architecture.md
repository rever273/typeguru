# Architecture

TypeGuru is one Cloudflare Worker that serves the API under `/api/*`, and Workers Static Assets that serve the single-page app.
Everything is on one origin, so the browser needs no CORS and the guest cookie is first-party.

```
browser (React, Vite)  --/api/v1/*-->  Worker (Hono)  -->  D1 (SQLite)
        |                                   |
   keystrokes stay here             packages/core (pure lesson algorithms)
```

## Layout

| Folder | What it is |
| --- | --- |
| `packages/core` | Pure TypeScript: the generator of made-up words, guided lessons (which keys are open, which is focused), speed and accuracy statistics, forecasts, XP and levels. No `node:*`, no database, no HTTP; chance and time are passed in, so results are reproducible. |
| `packages/contracts` | Zod schemas and types of every request and response, one module per subject (`keys`, `settings`, `statistics`, `typingTest`, `top`, `chat`, `world` ...) behind `src/index.ts`. The Worker validates with them; the web app only uses the types. |
| `apps/worker` | The Worker: Hono routes, the guest cookie, D1 queries (`src/store.ts`), the bundled lesson data. See *Worker code map*. |
| `apps/web` | React 19 + Vite: Practice (Key Builder), Test, Statistics, Top, Chat, Settings, TypeWorld (Three.js, its own bundle). Plain CSS and one SVG chart component. See *Web code map*. |
| `migrations` | D1 migrations, numbered in order. |
| `content/typing` | The word lists (`words-*.txt`) and the data of made-up words cut from them (`pieces-*.txt`, see "Made-up words"). |

## Request flow of a lesson

1. `POST /api/v1/keys/start`: the Worker reads the owner's settings and state in one D1 batch, `core` picks the open keys
   and builds the text, and one atomic batch stores the new active lesson (any older active one becomes `interrupted`).
2. The browser shows the text and measures typing locally using the input event timestamps. Events that share a timestamp still
   count as input. Their individual interval is unavailable. **No request is made per keystroke.**
3. `POST /api/v1/keys/:id/complete`: one request with the counters, the per-letter facts and the letter-pair facts of the lesson. The
   Worker checks it against the text it issued (the whole text typed, every letter reported exactly once with the right number of
   presses, plausible time, pairs that exist in the text), folds the lesson into the owner's state, and in one atomic batch marks the
   lesson completed, appends the XP row, adds the day's figures and writes the new state. `UNIQUE(xp_events.lesson_id)` makes a second
   completion of the same lesson a replay: the stored report of the owner's latest lesson, no second XP.
4. The report (new keys, next-key progress, forecast) comes from the state; the statistics from the state plus the latest lessons.

Per-key lesson speeds appear in reports and the statistics grid when the mean interval is 40–3,000 ms, the same range used by
progression. Raw timing facts and press counts are retained. The Worker logs completion failures with a request reference, phase,
HTTP status and error code. An unsuccessful D1 write can be tried again while the lesson is active.

## Opening letters

Rules `typeguru-keys-v11` (D252), code in `packages/core/src/guided/`. Every rule has examples that can be checked by hand in `packages/core/test/keyBuilder.test.ts`.

**When a letter opens.** The first six letters are open from the start. The next one opens when every open key types at the target speed, every open key has
enough timed lessons (one while 6-8 keys are open, two with 9-10, three from 11), and the keyboard as a whole is accurate enough. A letter that has ever been
open stays open, also under a higher target; a key that slows down can come into focus again.

**The latest presses.** Speed and errors are taken over the latest presses, each counted once whatever lesson it was in: the newest part in full, the part before
it a tenth less for every lesson it is older, anything older not at all.

| Figure | Presses | In full | Fading |
| --- | --- | --- | --- |
| a key's speed | its clean presses (correct, no wrong key before them, pauses over 3 s not timed) | 100 | 100 |
| a key's errors | all its presses | 100 | 100 |
| the errors of the keyboard | those of all letters together (some 125 a lesson) | 1000 | 1000 |

So a letter met once in a lesson and one met thirty times are judged alike, and one slow or wrong press moves a figure by its share of the presses. A lesson
reports a key's mean time and its wrong presses, not each press, so its presses count as equal. The sizes for the keyboard come from simulated learners.

**Errors and chance.** What is judged is the lower Wilson bound of the error rate over the presses behind it: an error rate that luck alone could give somebody
within the limit does not hold a letter back. Only the errors of the keyboard decide about the next letter; a key's own errors count for the focus and are shown.

**Focus.** A letter opened by progress (past the first six) is in focus for its first three timed lessons. Otherwise it is the open key with the lowest score: 80% its
speed against the target (capped at the target), 20% its errors, allowing for chance. Three words in four of a lesson contain the letter in focus; the others are
drawn from the open letters only. With every letter open the keys are judged against the goal speed, and a key that is often wrong comes into focus for that alone.

**Capitals, marks and numbers** (`textExtras.ts`) replace or dress words by the shares in the settings. A punctuation mark is weighed by how often the books of the
Test mode have it in that language (`private/scripts/count-marks.mjs`): the square root of the count in 1000 words, at least 1, so a comma comes four times as often
as a semicolon in English and not fifteen times. The other symbols are together about one mark in six. In Spanish a word that asks or exclaims has both signs: `¿casa?`, `¡casa!`.

Lessons keep the version of the rules they were made by; saved reports, XP and levels are not touched by a new version, only the derived state is made again.

**Speed of a lesson and of a test.** A lesson's time is its active time: intervals over 3 s between keys are pauses and are left out. A test (D134) counts every moment from its first key to its last, pauses included, as typing tests do.

## Made-up words

`packages/core/src/pseudoWords.ts` (D250). A made-up word is a chain of three-letter pieces of real words that share two letters: one that starts words,
any number that stand inside, one that ends them. A piece counts when at least 0.02% of the words of the list have it in that place, so every start, ending,
letter pair and doubled letter is a usual one. For the open letters, the focus and the length (3 to 8) the weights of all ways to finish a word are summed from
its end backwards; the draw follows them, never meets a dead end, and knows at once when there is no word (Spanish `k` and `w`: the lesson then takes real words).
A drawn word is refused when it is real (the word list, or the hashed filter made of large dictionaries), rude, hard to read, or a common word with two
letters swapped. `text.ts` mixes them with real words: at most 35% of a text when the learner has not chosen a share, and never the same made-up word twice.
Pairs the learner is slow at or often gets wrong (`weakPairs.ts`, from the totals in `owner_state.pairs_json`, a column of the row that `start` reads anyway)
come up to three times as often. Offline practice has no such totals and follows the language alone.

The data, `content/typing/pieces-*.txt`, is built by `scripts/build-pieces.ts` and has to be built again after a change of a word list or of the rude roots.

## Data model

Every private row has an `owner_id`: for a guest the SHA-256 of the random id in the `tg_guest` cookie. The owner always comes from the
cookie, never from a URL or a body, so one guest cannot read or complete another's lessons.

| Table | Content |
| --- | --- |
| `owners` | id (hash), kind (`guest`/`user`), created and last seen (created on the first write) |
| `owner_settings` | one JSON row of typing settings per owner |
| `key_lessons` | one row per lesson: status, target speed, open keys, counters and per-letter and letter-pair facts; v1 JSON arrays and v2 JSON strings are readable. Issued text is retained while active and cleared when finished. |
| `xp_events` | append-only XP ledger, one row per completed lesson |
| `owner_state` | **derived**, one row per owner: what the reducers have folded from the finished lessons (per-key speed and errors with the latest lessons they are taken from, the errors of the keyboard, the latest samples, forecast ring, letter-pair totals, counters, XP total, bests) and the report of the latest lesson |
| `owner_daily` | **derived**, one row per owner and day: lessons, active time, characters, speed and accuracy sums, most open keys |

Finished lessons never change and are never deleted (triggers); they and the XP ledger are the source of truth.

## Derived state, aggregates and rebuild

Replaying the whole history on every request would cost rows and CPU that grow with every lesson, and D1 bills rows scanned. So the
figures are a **running state** per owner (`packages/core/src/state.ts`): one pure reducer, `foldLesson`, updated when a lesson
is completed. Reading the history from rows (tests, tools) is the same reducer folded over the rows, so there is one implementation.

- **Hot routes** (`/me`, `/keys/overview`, `/keys/start`, `/keys/:id/complete`, `/keys/:id/abort`) read the owner's state row and nothing
  that grows with the history: 1 to 3 rows each, 9 rows for `complete`. `/stats` reads the latest 300 finished lessons and, for a window
  with more lessons than that, one row per active day; its response says `granularity: "day"` then.
- **Consistency.** The state row carries `seq` = completed lessons folded in; the writer of a lesson sets `seq + 1` and a database trigger
  aborts the whole batch if somebody else changed it first. An interrupted lesson is counted by a trigger in the same transaction.
- **Rebuild.** The state has a format version and a rules version. If the row is missing or either differs, the Worker replays the raw
  lessons through the same reducer in pages of 200 (one page per request, the position is kept in the row). Practice keeps working from
  what has been folded so far, with every letter that was open before (they are carried over first), and the statistics say `rebuilding: true`. Changing a rule therefore costs one replay per active owner,
  never a request that scans a history. Merging guests into accounts uses the same rebuild on the merged lessons.
- **Indexes.** Finished lessons of an owner in time order are one partial index; the XP total lives in the state (the ledger keeps its
  `UNIQUE(lesson_id)`), so a lesson writes few index entries.



## Accounts

Sign-in is [Better Auth](https://www.better-auth.com/) mounted at `/api/auth/*` (same origin), on D1 through the library's own D1 support:
**Google** (scopes `openid email profile`, state and PKCE) and **e-mail one-time codes** (6 digits, 10 minutes, five tries per code, stored
hashed). Sessions are rows of the `session` table behind an HttpOnly, SameSite=Lax cookie (`tg.session_token`, `__Secure-` on https).
Tables come from `migrations/0003_auth.sql`.

- **Owner resolution** (`apps/worker/src/owner.ts`): a request with a valid session is the account whose owner id is the user id
  (`owners.kind = user`); otherwise the guest of the `tg_guest` cookie. Every private route calls the same two helpers; no id from
  the URL or the body is ever an owner. A guest cookie whose guest was merged into an account is nobody. Logging out ends the session and
  expires the guest cookie too.
- **Display name** is independent of Google or the e-mail name (default `Typist-XXXX`), 2-24 characters, validated by one shared function
  (`checkDisplayName`). The e-mail address is never shown publicly.
- **Anti-abuse**: Turnstile is verified on the server for every code request; fixed-window counters in D1 (`rate_limits`, keys are hashes)
  limit codes per address and per IP, guesses, sign-in starts and new guests per IP. A limit "per IP" counts an IPv6 address by its /64 network.
- **Deleting an account** sets `owners.deleting_at`, the only thing that lets the append-only triggers of lessons and XP allow a delete,
  then removes the data in bounded chunks (resumable, idempotent) and finally the user, sessions and owner row.
- **Mail**: Resend over HTTPS in production; with `APP_ENV=development` or `test` mails go to an in-memory sink read through
  `GET /api/dev/mail` (404 in every other environment, including an unset one).

## Guest merge and the unsaved-results queue

- **Merge** (`apps/worker/src/merge.ts`, migration 0005, D56-D60, D65). On a successful sign-in from a browser that has a guest cookie (for
  Google also a signed short-lived `tg_merge` cookie) one row in `merges` (PK = guest) locks the merge and `owners.merged_into` marks the
  guest. The guest's active lesson is interrupted; finished lessons and their XP rows are MOVED to the account in pages of 200 (triggers allow
  an owner change only guest -> that account while the merge is `moving`); then the account's state is rebuilt from all its facts in time
  order by the ordinary resumable rebuild; a final batch drops the guest's derived rows and keeps its owner row as a tombstone. Every
  step is guarded and idempotent: a failure, a second callback or parallel requests just continue the merge, which the account's next
  requests do (`/stats` says `rebuilding` meanwhile). A guest is merged at most once; the old guest cookie is nobody afterwards.
  A 2000-lesson merge reads about 44,000 and writes about 6,000 rows (tg005-report.md).
- **Unsaved results** (`apps/web/src/queue`, D61-D64). A `complete` that fails retryably (network, timeout, 5xx, 503 quota, 408, 429) is kept
  in IndexedDB with an opaque per-owner tag from `/me` and shown as "Not saved yet — will retry"; retries after 5 s, 30 s, 2 min, 10 min,
  then at page loads, 10 tries at most. The server's idempotent replay makes retries safe. Items are shown and sent only for the current
  identity (its tag or the tags of guests it absorbed). If `start` fails the page offers "Practise offline": a lesson made in the browser
  from the last open keys, never saved, no XP, never queued.

## Top boards, XP v2, country and avatar (TG_006)

- **XP.** `typing-keys-xp-v2` is paid per word of the issued text: +3 without a wrong key, +1 with one, -1 with two or more, never below 0 for a lesson.
  The browser sends `wordErrors` (one number per word; a space belongs to the word after it) and the server validates them against the issued
  text and the lesson's wrong keys and computes the XP itself. The ledger keeps the rule of every row (`rule_version`), old rows are never rewritten.
  Levels use `curve-v3`: the step from level n to n + 1 costs 100 + 10 n^2 XP (110, 140, 190 ... 1100 at level 10; about 57 typical lessons to level 10), derived from the total, nothing stored; see decisions D92-D93 (D67-D69 are the superseded v2).
- **Projection.** The owner state holds the last 10 qualifying lessons and the best Speed and Accuracy windows. Each lesson in those
  windows must have at least 8 keys open. Accuracy windows also need an average of at least 30 WPM. The displayed open-key count comes
  from the last lesson in the window. The Worker updates projections with completed lessons, rebuilds and merges. Guests appear on Level
  under a pseudonym. Speed and Accuracy are for registered accounts. Each board uses an indexed top-100 query. Column sorting reorders
  the returned rows in the browser and keeps their official ranks. The Top rules version triggers a lazy replay of existing results
  when the owner next uses a route that resolves their state.
- **Top since D246 (migration 0068).** Three tabs. `GET /api/v1/top/practice?lang=&hideGuests=1` reads `leaderboard_practice` (per person one row a layout and one, `lang = ''`, over all; guests included, an average above `TOP_MAX_WPM` left out; written in the lesson's batch and by a rebuild, removed with the Level row by its foreign key) and returns everybody among the first 100 by XP, time, speed, accuracy or lessons with their places, so the page orders without a request. `GET /api/v1/top/test?lang=` does the same for `leaderboard_tests` (accounts; best test per layout, kind and group; orders: average, words, books, the accuracy of each kind, number of tests). `/top/builders` gives the places by blocks and by time building. The caller's own row comes with its counted place when it is outside the first 100 (amends D93). All orders and places are made in the Worker (`topBoards.ts`, one code for the three boards) from the figures of everybody, read once and kept for 1 to 10 minutes; names and hidden people are read again with every board, once a minute. What follows about the `level|speed|accuracy` boards is history, except the epoch, the cache and the privacy rules; `leaderboard_lang` still serves the home plaque.
- **Reading and privacy.** (The boards themselves changed with D246, see the entry above.) Every board reads one shared D1 cache epoch before using its data centre's 60-second cached board. Migrations 0010–0011 change the epoch atomically when a ranked account’s name, country visibility or country changes, or when a ranked account/profile or leaderboard row is removed, invalidating every data centre's cached board on its next request. A cached guest request reads one D1 row; a signed-in account outside the top also reads its own row. Results and ranking changes may remain cached for up to 60 seconds. Public rows contain an avatar seed, never an id or e-mail; external responses are `no-store`. On rollback, deploy a Worker that does not use the epoch first, then roll back migrations 0011 and 0010 and wait at least 60 seconds before reapplying it, so old versioned cache entries expire.
- **Profile.** `user_profile` holds the country of the latest sign-in (Cloudflare's `request.cf.country`) and the "Show my country in Top" switch.
  Avatars are either a Google-hosted image URL, a JPEG resized in the browser and validated by the Worker (up to 128x128 and 24,000 encoded characters), or a browser-generated DiceBear Clay fallback. Only an account session may change its image. Removing the image opts out of automatic Google pictures until the user uploads another. Public images are addressed by the existing opaque avatar seed; migration 0015 adds its indexed lookup and a Top cache invalidation trigger. Chat batches seed lookups, then loads only existing images. Images stop being served when deletion begins and are deleted with the user; browsers may keep a fetched picture for up to 10 minutes (`Cache-Control: public, max-age=600`, so that pages of avatars do not spend the Workers request quota). Uploads must be sequential, single-scan JPEG. A moderator can remove somebody's picture (`POST /api/v1/moderation/avatar/remove` with the public seed; the role is read from the database, staff cannot be targeted, the action is in the chat's moderation log); the person may upload another. Google-hosted pictures cause viewers' browsers to contact Google. Avatar writes are limited to 20 per account per hour; storage and request costs must be monitored on D1 Free. Rollback: deploy a Worker that does not require the new profile columns, then remove the trigger, index and columns as documented in the migration; existing user.image values must be cleared or explicitly handled by the older code.
- **Deploy.** Migration `0006_top.sql` recreates `xp_events` (CHECK amount >= 0) and adds `leaderboard` and `user_profile`; the state format becomes 2,
  so every stored state is rebuilt once, lazily, and the account's row appears when its rebuild finishes.

## Global chat (TG_007)

- **One room**: `ChatRoom`, a SQLite-backed Durable Object (`wrangler.jsonc`: binding `CHAT`, migration tag `v1`), WebSocket Hibernation API.
  `GET /api/v1/chat/ws` (Worker): origin = APP_URL, per-IP limit, owner from the session cookie, then the room gets a signed identity (public seed,
  name, level, role, `canSend`, `exp`; never an id, e-mail or address). Guests read; writing needs a signed-in account with a confirmed e-mail.
  A permission lasts at most 30 minutes (then the socket is closed with 4002 and the page reconnects, which looks the session up again);
  logout and account deletion close the sockets at once. An event refused for the ended permission is sent once more by the page
  after the reconnect, to the same person only and within a minute.
- **Storage** is the room's own SQLite: messages (30 days, 5000 rows, cleaned by an alarm: hourly while somebody is connected), reports, sanctions, moderation log. Heartbeats
  (`ping`/`pong`) are answered by the runtime. `GET /api/v1/chat/history?before=` pages 50 over HTTP (it also works when the room is full).
- **Limits** (constants in `apps/worker/src/chat.ts`): 5 messages / 30 s then a 60 s cooldown, no identical text within 60 s, 3 sockets per person
  (the oldest is closed), 300 sockets per room, 300 characters of plain text. Moderators (D1 `user_roles`, set by SQL by hand, see migration 0007)
  delete, mute (10 min / 24 h) and ban; everything is checked in the room.
- **Page**: `/chat` (`apps/web/src/pages/Chat.tsx`, pure logic in `src/chat/logic.ts`). Quotas, measurements and the scaling note: `docs/internal/tg007-report.md`.
- **Feedback**: the first question is available after saved completed practice. Opening chat after seven days from the first answer or skip shows a second question. A third is available fourteen days after the second answer or skip. Each profile gets up to three distinct questions from the twelve-question bank. The difficulty question requires three completed lessons and the TypeWorld home question requires a current plot. The API resolves the profile from its session. D1 migration 0052 stores one impression and at most one response per profile and question, with a snapshot of completed lessons, active practice time and profile age. Guest merges deduplicate responses and owner deletion removes them. An optional plain-text comment of up to 500 characters can be added within 15 minutes. The admin panel shows per-question distributions, averages and experience groups plus up to 50 recent comments.
- **Deploy**: the Durable Object migration (tag v1) is applied by the first deploy that contains the class; never rename or remove the class afterwards.

## Why these choices

- **Hono** is small, runs on Workers without a Node layer and has no cold-start cost worth measuring. Fastify (used by the original
  app) relies on Node internals.
- **D1** is the database that comes with the Cloudflare plan and gives asynchronous SQLite with batched atomic writes.
- **`@cloudflare/vite-plugin`** runs Vite and the Worker (Miniflare with local D1) together, so development has the same single origin as
  production and the same Worker code.
- **Derived state next to raw facts** instead of recomputing from the history: constant rows and CPU per request, and the raw lessons
  stay the only source of truth, so the state can be thrown away and rebuilt.
- **Facts in the lesson row** instead of a row per key: a lesson has up to 26 letters and about a hundred letter pairs, so a row per
  fact would multiply D1 reads and writes by tens (the plan counts rows).
- **Server-generated text**: the server knows what was issued, so it can refuse a completion that does not match it.

## Interface languages

The page is translated with react-i18next: `apps/web/src/i18n/locales/{en,ru,zh,es,hi,de,fr,pt}.ts`, English bundled and the others fetched when chosen (most TypeWorld texts come with the world page: `i18n/sharedWorldTexts.ts`), English by default, the choice kept in the browser (the language of a `/xx/` address is kept too when nothing was chosen, D281). `apps/web/test/i18n.test.ts` checks that every locale has the same keys, values and plural forms. The Worker answers in English; the page translates errors by their code (`i18n/errors.ts`). The text to type follows the typing layout, not the interface.

## What was left out on purpose

Words/Meteor Rain, Finger Drills, Dictation, translations, speech and everything not about touch typing.
Direct messages, other rooms, files, images and reactions in the chat.

## Deploy notes (state and rules versions)

- Apply `0002_owner_state.sql` and switch the Worker to the version that uses it in one step, without a period where an old Worker still
  writes lessons: the old code does not fold lessons into `owner_state`. If it happens anyway, the next `start` or `complete` notices that
  the state does not end at the owner's latest completed lesson (one indexed row) and rebuilds it.
- A state is valid only for its `state_version` and `rules_version`. While two Worker versions with different rules run side by side
  (a rolling deploy), each one rebuilds the state to its own version when it meets the other's, so the state can flip back and forth; this
  costs extra rebuild pages only, never wrong figures. Finish the rollout quickly.
- An active lesson does not hold a rebuild (D277): it finishes when no finished lesson of the layout ended after its cursor, and the lesson is
  folded by its own `complete`. A `complete` that read the state before a rebuild finished is refused by a trigger and tried once more.

## D1 round trips (TG_006b)
A route reads in ONE `db.batch` and writes in ONE batch. The owner checks ride in the first read batch (`readBatch` in `owner.ts`, `writeBatch` in `app.ts`): a guest merged away or an account being deleted is detected from the guard row of that batch, before anything is written. An account additionally pays the auth library's session lookup (2 trips) and the merge check (1; not on `/top` or the lesson writes). Measured per route in `apps/worker/test/roundtrips.test.ts` (a counting D1 wrapper, `d1count.ts`) and recorded in `docs/internal/tg006b-report.md`.

## Typing layouts

English, Russian, Spanish, German, French and Brazilian Portuguese. `key_lessons`, `owner_state`, `owner_daily` and `leaderboard_lang` are keyed by
training ID. The XP ledger and Level board are shared. A start uses the settings; completion uses the ID on the issued lesson
or test. Migration 0027 widens the IDs without changing the existing records.
The rules of a language are in `packages/core/src/languages/`, its letters in `TYPING_PROFILES`. See [adding a typing language or a keyboard layout](typing-layouts.md).

## Worker code map

`apps/worker/src`; the order in which routes and middleware are registered is kept in `app.ts` and `world.ts`.

| Area | Files |
| --- | --- |
| Assembly | `index.ts` (entry, cron), `app.ts` (`createApp`), `routes/middleware.ts`, `routes/appRequest.ts` (what the routes share) |
| Practice and account routes | `routes/`: `lessonRoutes`, `lessonComplete` (the completion batch), `testRoutes`, `settingsRoutes`, `profileRoutes`, `statsRoutes`, `meRoutes`, `arrivalRoutes`, `adminRoutes`; `topRoutes.ts`, `chatRoutes.ts`, `authRoutes.ts` |
| World, reading | `world.ts` (assembly), `world/worldMap` (chunks, tiles), `world/worldReads` (state, block, changes) |
| World, changes | `world/worldEdits` (`act`: who, limits, idempotent outcome), `worldBuild`, `worldDestroy` (and undo), `worldLeave`, `worldRules` (refusal codes), `worldRemovalChecks` |
| World, homes | `worldHomes.ts` with `world/worldHomeState`, `worldHomeStart`, `worldHomePlant`, `worldHomePublic` |
| World, care and administrators | `worldCare.ts` with `world/worldRestore`, `worldSweep`; `world/worldAdmin`, `worldReports`, `worldPresence`, `worldAdminClear.ts` |

## Web code map

Where to look first in `apps/web/src` (each file opens with a comment saying what it holds):

| Area | Files |
| --- | --- |
| API client | `api.ts` (every request), `queue/` (results kept and resent when the network fails), `offline/` (lessons without a server) |
| Key Builder, page | `pages/Practice.tsx` (start, language, results) with `pages/practice/`; `pages/KeyBuilder.tsx` (one lesson or test: sends the result, places the parts) |
| Key Builder, lesson | `pages/lesson/`: `typingEngine.ts` (judging, timing, counters, pairs; no React), `useLessonKeys.ts` (the keyboard), `useLessonPause.ts`, `useFocusMode.ts`, `LessonText.tsx`, the bar (`LessonBarHead`, `PracticeTiles`, `TestTiles`) |
| Reports | `pages/KeysResult.tsx` with `pages/report/` (next key, unlocks, figures); `pages/TypingTest.tsx` with `pages/test/` |
| Drawn keyboard | `components/TypingKeyboard.tsx`, `drawnHands.tsx`, `keyboardMaps.tsx`, `keyboardParts.tsx`, `keyboardGeometry.ts`; also `KeyChips.tsx`, `KeyMeters.tsx` |
| Settings | `pages/Settings.tsx`; in `pages/settings/`: `useSavedSettings.ts` (server-saved), `MainSettings`, `GoalSettings`, `SettingsDisplay` with `KeyboardSettings`, `TextSettings`, `WordStyleSettings` (kept in the browser), `AccountCard`, `DeleteAccount`, `controls` |
| Keyboard shortcuts | `hotkeys.ts` (the actions and default keys of the menu, the practice and TypeWorld, which keys are refused, the choice kept in the browser), `pages/settings/HotkeySettings.tsx` (its window), `components/menuKeys.ts` (opens the pages of the menu; shows their keys while Alt is held) |
| Chat | `pages/Chat.tsx`, `chat/useChatRoom.ts` (the connection and the messages), `chat/ChatRow.tsx` |
| Styles | `styles/`, loaded in the order of the numbers, a later file wins. `05-typing.css`, `06-brand.css` and `08-world.css` only list their parts in `typing/`, `brand/` and `world/`; the order of the lists matters (`world/workspace.css` stays last). World styles load with its page |
| Formatting, i18n | `format.ts` (times, day labels), `i18n/` (every interface text, eight locales; TypeWorld texts in `i18n/locales/world/`) |
| TypeWorld page | `world/WorldPage.tsx` puts the subjects together; each subject is a hook in `world/page/` (`useWorldEngine` start and wiring, `useWorldPointer` clicks, `useBlockInHand`, `usePalette`, `useOwnHome`, `usePlanting`, `useTryOnMap`, `useGuideProjects`, `useSharedLand`, `useWorldWallet` ...) with its small components (`WorldPalette`, `WorldNotice`, `WorldTip` ...). `world/useWorldChanges.ts` builds and destroys (queue, Undo) with `useChangeQuotes`, `useChangePreview`, `useChangeHistory`, `changeAnswers`. The windows are `world/World*.tsx`; storage keys and shared types in `world/worldPageConfig.ts` |
| TypeWorld engine | `world/engine.ts` (`WorldEngine`: public calls, order of the parts, frame loop); its parts in `world/scene/`: `blockMap`, `blockLooks`, `blockMeshes`, `joinedMeshes`, `loadedChunks`, `farView` (blocks), `viewCamera`, `pointerInput`, `pickBlock`, `framePace`, `sunlight`, `seaSurface`, `cutaway` (view), `buildGhost`, `designGhosts`, `cellMarks`, `homeSites`, `homeSigns`, `monumentSite`, `nameBoards`, `pictures` (drawn on the map), `livingWorld`, `sightPlaces`, `clickEffects`, `placeSounds` (life and sound) |
| TypeWorld looks | `world/shapes.ts` (geometry of a block, cache) with `world/shapeSets/` (`make` finds the form; one table per theme; `far` = light forms) and `world/animParts.ts`; `world/textures.ts` (entry) with `world/surfaces/` (`paint` = pattern to painter, painters by theme, `materials`, `layers`); shaders in `world/motions.ts`, `motionShader.ts`, `sky.ts`, `water.ts`; `coast.ts`, `mergedParts.ts`, `layeredParts.ts`, `overview.ts` (far view), `growth.ts`, `viewChunks.ts`, `viewLoader.ts` |
| TypeWorld data | `world/sync.ts` (chunks and changes from the server), `world/guide.ts` and `world/homeFit.ts` (plans checked against loaded chunks), `world/ideas.ts`, `world/goals/` (daily task, project goal) |
| TypeWorld life | `world/walkers.ts`, `world/streetLife.ts`, `world/ambient.ts` with `world/life/` (`walkways`, `walker`, `walkerFigures`, `roads`, `skySights`), `world/sealife.ts`, `world/kraken.ts`, `world/homeLife.ts`, `world/letterDrops.ts`, `world/albumBook.ts`; click reactions: `world/interactions.ts` with `world/interactionSets/` (build and step of each piece side by side) |

## TypeWorld (migration 0020)

A shared 3D building world on the second menu item (`/world`), loaded as its own bundle with Three.js only when opened.

- **Points.** A completed lesson pays its issued text length (= correctly typed characters; wrong keys add nothing) into `world_wallet` of
  its owner, by an upsert in the same atomic completion batch as the XP row, so a replay never pays twice. Guests earn too; their wallet
  and standing guest blocks join the account in the merge's final batch. Guests may place up to 15 paid blocks; undo restores a slot. Guest edits are rate limited and guests may remove only their own blocks. Protected homes and saved Ideas guides require sign-in. Lessons before `world_meta.activation_at` (the time 0020 was
  applied) pay nothing.
- **Paid changes.** `POST /world/build` and `/world/destroy` validate the payload, price it from the catalog in `packages/core/src/world/` (public side: `world.ts`)
  and make ONE insert into `world_actions`. Its BEFORE trigger checks every rule (balance, free cell, the first block at (0,0,0), new land
  touching land on a side, land under every block above sea level, contact with another block, no foundation removal under a block, the
  exact block id of a destroy, the daily limit of foreign destroys, the success rate, the read-only switches); its AFTER trigger debits the
  wallet, changes exactly one block and updates `world_chunks` and `world_meta`. A refusal rolls back everything and costs nothing. The
  owner and request id are unique, so a retry returns the stored outcome. The log is append-only and doubles as the audit.
- **Sync.** The page reads the chunks in view once (`/world/chunks`, ≤ 64 per request) and then only the actions after its revision
  (`/world/changes?since=`, a primary-key range read; 0 rows when nothing changed), every 8 s while visible, 30 s after two quiet minutes.
- **Rendering.** One `InstancedMesh` per block type, procedural canvas textures, an orthographic camera with orbit controls, render on demand,
  picking by walking the grid along the ray. Nothing runs on other pages or in a hidden tab.
- **Operations.** `UPDATE world_meta SET mode = 'read_only' | 'no_destroy' | 'open'`; `INSERT INTO world_blocked(owner_id, created_at)`;
  `foreign_destroy_limit` (default 30 per 24 h). Account deletion deletes the wallet and anonymises blocks and audit rows.
- **Homes, preview stage (TG_013 stages 1-3, client only).** `packages/core/src/homePlans.ts` (modules in `homes/`) builds eight families of homes (cottage,
  modern, nordic, townhouse, mediterranean, japanese, castle, beach house) deterministically from a versioned recipe (family, size,
  floors, roof, door, porch, side room, chimney, quarter turn, and every material by block id). Each element carries a role (wall, trim,
  window, door, roof slope, roof cube, chimney, ...) and a required flag; `ROLE_SETS` lists the compatible pieces per role (frozen per
  recipe version) and a wall never satisfies a window. Chimneys are real blocks (`chimney_brick/stone/dark`, shape `chimney`, topless).
  The "My Home" tab of Ideas is the designer; "Try on the map" shows a temporary instanced ghost (`WorldEngine.setPlanGhost`, not
  picked, not occupied, never synced) with markers for the home, yard and tree space, checked locally by `homeFit.ts` against loaded
  chunks: green fits, yellow needs land (counted separately, never auto-filled), red names the obstruction, grey is not loaded. Nothing is
  debited, reserved or stored by the server yet; protected plots are a later, separate Level 2 stage. A draft recipe and a try kept
  through sign-in live in this browser's local storage only.
- **Home plots and protection (TG_013 stage 4, migration 0036).** `world_homes` holds one row per account (`pending`, `building`, `completed`) with the plot rectangle, the footprint core and the saved recipe; `world_home_chunks` indexes it by chunk. `POST /api/v1/world/home/start` (account required, idempotent by `requestId`) only records a choice and protects nothing; it refuses ground with foreign structures, monument land, open ocean and plots that overlap a protecting one. Protection starts in the same transaction as the first paid hand build by the owner inside the footprint (trigger `world_home_progress`), so a refused build, an empty balance or an abandoned preview reserves nothing. While a plot protects, trigger `world_home_guard` refuses other players' build, destroy and undo inside the rectangle (`HOME_PROTECTED`), except for their own blocks placed before protection started; explicit admin mode and the monument queue are exempt. Two claims over the same ground cannot both commit (`PLOT_TAKEN`; the loser's choice is dropped on its next read). Protection lapses lazily after 7 days without a paid build in the footprint (compared against the action time on every lookup, no scheduled job); a pending choice lapses after 60 minutes. `GET /api/v1/world/home` is the owner's own state, `GET /api/v1/world/homes?keys=cx:cz,...` lists public rectangles only. Account deletion removes both tables' rows.
- **Building guide (TG_013 stage 5, client only).** `apps/web/src/world/guide.ts` reads the chunks already loaded in the page (no extra server call, no D1 scan) and describes a plan standing at an anchor: land, structure and tree progress, the next legal placement (land that touches ground first, then the lowest supported layer), compatible materials, obstructions that keep a piece unmet, and the cost left after the balance. It draws the picture of what is missing (missing, one layer, whole, or hidden) and recomputes from current occupancy once a second and when the balance changes, so edits, undo, remote changes, rollbacks and a reload all reconcile. An ordinary plan kept as a guide is stored in local storage per account (D285), claims no land and never touches a home; the account's home guide is rebuilt from the server recipe and plot, and the server alone decides completion. "Practise" leaves a local mark so that returning shows one dismissible note when the balance now covers the rest of the project; the lesson, XP and wallet rules are untouched.
- **Personal tree and completed homes (TG_013 stage 6, migration 0037).** `POST /api/v1/world/home/plant {requestId, species, x, z, expectedRevision}` (account required, idempotent by `requestId`) is the only way a home completes. One `UPDATE` turns the `building` row into `completed` only if, inside that same statement, the revision is the one the owner saw, the plot has not lapsed, every required land cell and required block stands (the owner's own, a compatible type), and the tree's yard cell has ground and an empty column; otherwise nothing changes and the Worker explains why (`STRUCTURE_INCOMPLETE`, `HOME_CHANGED`, `HOME_NOT_ACTIVE`, `TREE_POSITION`, `TREE_BLOCKED`, `HOME_COMPLETE`). Completion never expires, records the tree and the name plaque cell, and stops all architecture checks. The tree and plaque are fixtures of the row, not world blocks: trigger `world_home_fixtures` refuses (`HOME_FIXTURE`) building anywhere in the tree column and destroying or undoing its ground, including in admin mode (0042). The plaque cell and its supporting wall retain the admin exception. Planting checks six cells of clearance. Growth uses the owner's lifetime validated characters, `SUM(owner_state.chars_total)` over languages (the counter the lesson fold already keeps, so merged and earlier progress count and no new aggregate is needed); stage thresholds 0 / 10k / 50k / 250k / 1M are in `packages/core/src/homeTree.ts`. `world_homes.tree_chars_hw` is a monotonic high-water mark raised by triggers on `owner_state`, so a rebuild or merge in progress can never shrink a tree and public reads need no join; `GET /api/v1/world/homes` returns species, cell, stage and plaque cell only. The client draws trees and, once the structure stands, offers the planting step in the guide panel.
- **My Home, plaque and cosmetics (TG_013 stage 7, migration 0038).** `GET /api/v1/world/home/:key/plaque` (opaque 24-hex key, per-IP throttled, read-only, `no-store`) returns the day the home was finished, the plaque ornament and the plot; a display name only where the leaderboard would show one (a hidden entry gives a generic plaque); typing highlights (characters, the leaderboard's speed and accuracy, level) only when the owner consented (`world_homes.plaque_stats`, default off) and is visible on the board. It never carries an owner id, e-mail or label, and a deleting or merged account has no plaque. `PUT /api/v1/world/home/settings` (owner, completed home) saves the consent, the plaque ornament and the mailbox finish; cosmetics are earned by the existing D172 achievements (alphabet, 50 WPM, flawless lesson) and by lifetime characters (10k/50k/250k/1M) and the Worker rejects an unearned choice (`COSMETIC_LOCKED`); they grant no XP and affect nothing else. The client adds a Home button and panel (go home, continue building, copy link, open at home preference kept in local storage), a minimap marker, the plaque on the wall (click its wall to read it) and the `?home=<key>` link; explicit `?x&z` links win over the preference, and a link that no longer leads anywhere says so and opens as usual. The mailbox finish is saved now and drawn with the mailbox in stage 10.
- **Typing statistics tower (TG_013 stage 11, migrations 0039-0040).** `site_stats` keeps the site's practice figures: one row per UTC day plus a `total` row, written by an `AFTER UPDATE OF status ON key_lessons` trigger on the single active-to-completed transition (so a replay, an interrupted lesson or a guest-to-account merge changes nothing) and backfilled from the completed lessons; account deletion does not subtract from it. `world_tower` holds the one site (5x7 cells) with a status of `active`, `none` or `off`. `GET /api/v1/world/tower` (public, per-IP throttled, cached 60 s) returns the site and today's characters, the all-time characters and today's finished lessons, two primary-key rows once the site is chosen. The first read after a deployment chooses the site automatically: the nearest free rectangle to the land centroid that keeps 12 cells from every block, plot, community build and monument zone; D1 triggers re-check that margin on every write of an active site and refuse any build, destroy or undo inside the footprint plus a one-cell ring (`TOWER_SITE`). `UPDATE world_tower SET status='off' WHERE id=1` hides it and releases the ground at once; setting it back to `active` is revalidated. The client draws the tower from `apps/web/src/world/tower.ts`: four screens share one canvas texture that rotates through the figures every six seconds and is redrawn only when the text changes; a hidden tab neither polls nor redraws, and figures older than 15 minutes show a dash.
- **People at their homes and signs of a lesson (TG_013 stage 9, migration 0041).** `world_presence.home_key` holds, for a signed-in owner with a finished home and a visible leaderboard entry (`leaderboard.hidden = 0`; a missing entry counts as hidden), that home's opaque public key, refreshed by every heartbeat inside the same upsert (no extra statement). `GET /api/v1/world/homes` (the plots in view, already re-read once a minute) adds to a finished home of a visible owner two optional fields: `residents`, the open pages of that owner in the last 150 s, and `practisedAgo`, seconds since the owner's last finished lesson when that was within 15 minutes (`owner_state.last_ended_at`). No account id, costume or name is sent, and the crowd response is unchanged. The client anchors one person per such home only when a real sidewalk runs by it (joined pavement of at least 8 tiles with at least 4 tiles within two cells of the plot); that person looks like the home's key (never the owner's costume), stays within 8 cells of the sidewalk tile nearest the home, stands for all the owner's open pages (they are taken out of the general crowd, so the total stays correct), counts inside the 40-walker cap (at most 12 residents), and with no suitable sidewalk nothing changes. Signs of a lesson (`homeLife.ts`): windows glow for 10 minutes, a chimney smokes faintly for 15 and the plaque glows for 90 seconds after the finished lesson; they are drawn only with the plots data, move only inside the existing ambient step, and are still (smoke off in the simple look) with reduced motion.
- **While you were away (TG_013 stage 8, migration 0043).** `GET /api/v1/world/recap?since=<revision>` (public, its own per-IP limit of 6 reads per 10 minutes, `no-store`) reads in one batch the newest 3,000 hand builds after that revision through the covering partial index `world_actions_hand_recent` (no monument work, no removals), joins the blocks still standing, drops the viewer's own and groups the rest into at most five places (8x8 buckets joined across chunk borders, fewer than three blocks ignored except at the viewer's home, home first, then by size; `packages/core/src/recap.ts`). It returns positions and counts only, never an owner. The last visit (time and revision) is kept per sign-in context (`me.ownerTag`) in local storage and refreshed every minute while the page is visible, so the server stores nothing per viewer. After more than 24 hours and a newer revision the page offers a short tour (the visit counts as seen only once See or Skip is chosen): each place is centred, its chunks are loaded and its surviving changed cells pulse gold three times (still with reduced motion); it advances itself, and any touch, wheel, Escape or a hidden tab stops it. A direct link and any open panel or build mode suppress the offer. Worst case: about 6,000 rows read per offer, nothing written.
- **Interactive objects and the postal van (TG_013 stage 10, client only).** In looking mode a click on a mailbox, street lamp, wall lantern, great bell, fountain, door, lighthouse lamp, telescope, rocket, globe or wall clock plays a short local effect (`apps/web/src/world/interactions.ts` and `interactionSets/`; 2.5 s cooldown per object, at most six at once, a still glow with reduced motion, an own animation frame loop only while an effect plays). Nothing is sent or stored. A mailbox also shows one public figure in turn (the tower's figures when fresh, the blocks, land and builders in view). A postal van occasionally joins the street traffic, stops once beside a mailbox one or two cells from its lane and drops a letter. The mailbox finish saved in stage 7 (bronze, silver, gold, crystal) is returned with a completed home in the plots read (only for an owner visible on the leaderboard, like the residents) and drawn on every mailbox inside that plot for everyone. There are no cat, piano or vending-machine blocks yet, so those objects are deferred.
- **Ideas cards.** The Simple and Complex tabs show each idea as a card: picture, name and description, and a column with the points needed (sum of block prices), the block count and the size.

## Acquisition and Quora conversions (migration 0025)

Where a practising person came from and how far they got is kept in three tables (`acq_attribution`, `acq_events`, `quora_conversions`), written by statements
that ride inside the existing lesson batches (`apps/worker/src/acquisition.ts`) and by `POST /api/v1/attribution`; the one Quora conversion is sent after the
lesson response (`apps/worker/src/quora.ts`).

- **Build celebrations (migration 0045).** A finished Ideas guide closes after its required cells are confirmed. An account can announce a short visual effect once per recent standing hand build near the proposed centre, limited to four requests per minute. The server validates the action and proximity, while the browser evaluates the local template. Completing a protected home queues its effect in the same transaction as planting. The existing World presence response carries up to 24 anonymous positions from the last 150 seconds. Removing the source block withdraws its event from subsequent responses. The client plays each event in view once and uses a still burst with reduced motion. Effects carry no rewards and do not change map cells.
- **Lesson fireworks (migrations 0035, 0053 and 0054).** The Worker compares a saved lesson's correct typing speed with the player's prior average on the same layout. With more than 10% errors, a lesson at 90% to 100% of the average qualifies for a small burst. A slower lesson with that error rate produces no burst. A lesson at or above that average with zero errors triggers a larger, multicoloured burst. Other lessons get the medium burst, including lessons without a usable baseline. Across all players and firework kinds, only the first qualifying lesson after each 15-second cooldown advances a shared clock. World presence carries recent clocks. The client considers only the newest firework and draws it at the shared, randomly selected ground column when its bounds intersect the camera view. Unlocking a letter still triggers applause.
