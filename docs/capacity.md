# Capacity of TypeGuru on Cloudflare Free

What one deployment on the Free plan can carry, measured, and what to watch. This is a capacity check, **not a promise** of service at any traffic.
The numbers come from the local runtime (Miniflare D1, Node 22, SQLite 3.50, 4 KB pages like D1); real Workers CPU and the real D1 accounting of
index reads can only be measured after the first deploy (last section). Reproduce: `npm run test:worker` (rows per operation, query plans),
`npx tsx scripts/measure-capacity.ts` (storage, about 40 s), `npx tsx scripts/capacity-model.ts` (scenarios).

## Official limits (verified 2026-11-28 from the Cloudflare and Resend documentation)

| Resource | Free limit |
| --- | --- |
| Workers requests | 100,000 a day; 10 ms CPU per request; 50 subrequests (D1 queries) per invocation, a `batch()` counts as one; 5 Cron Triggers |
| Static assets | not counted as Worker requests (only `/api/*` runs the Worker first) |
| D1 | 500 MB per database (5 GB per account, 10 databases); 5,000,000 rows read and 100,000 rows written a day, an index entry is a row; over the quota queries fail until 00:00 UTC |
| Durable Objects (SQLite) | 100,000 requests a day (an incoming WebSocket message counts 1/20); 13,000 GB-s; 5,000,000 rows read and 100,000 rows written a day; 5 GB |
| Resend | 100 mails a day, 3,000 a month |
| Turnstile | unlimited verifications, 20 widgets |

SPEC 10.2 listed the same numbers; none differed.

## Storage

Synthetic owners with realistic histories (45% of owners have 1-3 lessons, 30% 4-20, 18% 21-100, 7% 101-300; mean 33; 15% accounts; 10% of the
lessons interrupted), lessons produced by the real lesson rules, written the way the Worker writes them, up to **100,000 lessons**
(`npx tsx scripts/measure-capacity.ts`). A first measurement found 4,369 bytes per lesson; a row of 2.1 KB leaves a 4 KB page half empty, so the format
was compacted before the first deploy (migration 0009, D99-D101). Both measurements:

| Per lesson, blended | Before | After |
| --- | --- | --- |
| `key_lessons` table | 3,220 | 908 |
| owner state (`owner_state`; per owner 19.5 KB before, 14 KB after) | 608 | 428 |
| `key_lessons_owner_finished` index | 208 | 120 |
| `xp_events` row and its two indexes | 261 | 158 |
| `key_lessons` primary-key index | 50 | 27 |
| **Total** | **4,369** | **1,659** (2.63 times smaller) |

Where a finished lesson row went (average bytes of a column): issued text 737 to 2 (kept only while the lesson is active, then `[]`), letter-pair facts
965 to 516, letter facts 239 to 123, keys 100 to 44, ids and times 153 to 106 (16-hex lesson ids instead of 36-character UUIDs, 32-hex guest owner ids instead of
64); the stored report of the latest lesson (6-11 KB per owner) is deflated, 5.8 KB to 0.8 KB for a one-lesson owner. Nothing derived changed: the raw
facts are the same numbers in a shorter spelling (strings such as `e5x1:210` for a letter, `th2:500!1` for a pair, readable together with the version 1 arrays),
the reducers and their accumulators are untouched.

| Lessons | Owners | Database file (after) | Bytes per lesson |
| --- | --- | --- | --- |
| 12,500 | about 380 | 20.9 MB | 1,671 |
| 25,000 | about 760 | 41.7 MB | 1,668 |
| 50,000 | 1,502 | 83.1 MB | 1,662 |
| 100,000 | 3,055 | 165.9 MB | 1,659 |

Linear, so the extrapolation is a multiplication: **500 MB holds about 301,000 lessons** (before: 114,000). **1,000,000 lessons = 1.7 GB and 5,000,000 lessons =
8.3 GB: neither fits in 500 MB.** An owner with **1 lesson costs about 3 KB**, with 10 lessons about 18 KB, with 100 lessons about 190 KB, with 300 lessons
about 450 KB (a lesson is about 1.2 KB with its indexes, the owner state 1.8 KB at 1 lesson, 5.6 KB at 10, 68 KB at 100, 80 KB at 300). Other tables are negligible (an account's auth rows about 1 KB,
`owner_daily` about 130 bytes per active day). The cost: 1 more row written per lesson for the owner index of migration 0008 and about 0.3 ms of CPU for the report compression.

Levers still open if storage is the limit: a smaller owner state (the per-key sample rings of the learning-rate fit are 70 KB for a long history; rounding them
would change the fit and is not done), a shorter guest retention than 30 days, dropping the xp_events id and its index (a WITHOUT ROWID table keyed by lesson,
about 50 bytes), Workers Paid (the owner's decision; check the D1 pricing page).

## Rows per operation

Guest Level participation adds an indexed leaderboard projection on completed lessons. The practice row below was remeasured locally; the older scenario estimates elsewhere in this document predate this change and must be recalculated for current traffic.

Local D1 metadata, summed over the routes and the sign-in library. Writes include index entries. Reads through an index are counted by D1 with the index entry too
(the local runtime does not), so treat reads as "up to twice" in production. History length does not matter for the hot routes (tested at 100,000 lessons).

| Operation | Guest rows read / written | Account rows read / written |
| --- | --- | --- |
| Practice lesson (start + complete, 2 requests) | 24 / 14 | 40 / 20 |
| First start of a new guest (extra, with the per-IP limit) | +3 / +5 | |
| Open the app (me, settings, overview: 3 requests) | about 6 / 0 | about 13 / 0 |
| Statistics, 7 / 30 days / all time, 100 lessons | 104 / 0 | 104 / 0 |
| Statistics, 2,000 lessons | 311 / 0 (at most the latest 300 lessons and one row per active day) | 308 / 0 |
| Top, cold (before the added epoch read) | 200 / 0 | 205 / 0 |
| Top, versioned cache (local test bounds) | ≤2 / 0 | ≤10 / 0 (own row) |
| Sign-in by e-mail code, new person (2 requests) | | 30 / 25 |
| Sign-in with Google, new person | | 35 / 26 (with the Google picture) |
| Sign-in, returning person (code / Google) | | 31 / 21 and 35 / 18 |
| Guest merge on sign-in, 200 lessons (2 requests) | | 4,670 / 631 |
| Guest merge, 2,000 lessons (8 requests) | | 46,736 / 6,070 |
| Rebuild of the state after a rules bump, 2,000 lessons (11 requests, one page each) | | 7,556 / 41 |
| Account deletion, 200 lessons / 2,000 lessons (1 request each) | | 2,830 / 409 and 28,094 / 4,015 |
| Guest clean-up, 10 lessons per guest (50 guests, one run) | 10,282 / 1,100 | |
| Chat, per user-hour (Durable Object) | 6 DO requests, 200 rows read, 36 rows written; about 2 Worker requests and 3 D1 rows | |

Deletes are cheaper locally than in production: the local runtime reports 2.2 rows written per removed lesson, but a removed lesson is 2 rows and 4 index
entries (about 6-7 on D1); the model uses 7.

**Two storage-layer findings of this task (migration 0008).** (1) Deleting an owner row made SQLite look for child rows in `xp_events` and `key_lessons`
through foreign keys that had no usable index (a partial index cannot serve that lookup): every deleted owner row read both whole tables, 200,000 rows at
100,000 lessons, enough to burn the daily read quota after a few dozen guests. Fixed by rebuilding `xp_events` without the unused owner foreign key and by making
`key_lessons_owner_finished` a plain index; the price is +1 row written per lesson (12 instead of 11 for a guest practice lesson). (2) The account deletion used
the same scan; it now goes through the shared guarded erase of the clean-up.

## Scenarios

Model over the measured numbers (`scripts/capacity-model.ts`). Assumptions: 70% guests, 30% accounts; each user opens the app once (3 requests + auth
config), views statistics once and Top with probability 0.3; 10% of the users are new guests, 3% sign in (60% by code; 40% of them new accounts, half of
those bring a guest with 5 lessons); 10% open the chat for 15 minutes; in the steady state every guest lesson is removed once by the clean-up after
30 days. Rows read are shown as measured and doubled.

| DAU | Lessons per user | Worker requests | D1 rows written | D1 rows read (x1 / x2) | DO requests | Mails | First quota to break |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 3 | 1,145 (1%) | 5,568 (6%) | 48,143 / 96,286 (2%) | 15 | 2.3 (2%) | none |
| 100 | 10 | 2,545 (3%) | 18,238 (18%) | 71,803 / 143,606 (3%) | 15 | 2.3 | none |
| 1,000 | 3 | 11,446 (11%) | 55,680 (56%) | 481,430 / 962,860 (19%) | 150 | 23 (23%) | D1 rows written 56% |
| 1,000 | 10 | 25,446 (25%) | 182,380 (**182%**) | 718,030 / 1,436,060 (29%) | 150 | 23 | **D1 rows written** |
| 5,000 | 3 | 57,230 (57%) | 278,400 (**278%**) | 2,407,150 / 4,814,300 (96%) | 750 | 117 (**117%**) | **D1 rows written** (then reads, mails) |
| 5,000 | 10 | 127,230 (**127%**) | 911,900 (**912%**) | 3,590,150 / 7,180,300 (**144%**) | 750 | 117 | **D1 rows written**, then Worker requests |

DAU at which a quota is reached: **D1 rows written at about 1,800 (3 lessons) or 550 (10 lessons)**; Worker requests at 8,700 / 3,900; D1 rows read (doubled) at
5,200 / 3,500; Resend 100 mails a day at about 4,300 (code logins only); Durable Object requests far away (670,000). Turnstile has no quota.

Storage is the next to break in time: with the compact format 500 MB is reached after 265 days at 1,000 DAU with 3 lessons (31 days with 10 lessons), 3,279 days at 100 DAU with 3 lessons; guest data leaves after 30 days but accounts keep everything, and about 301,000 lessons is the ceiling.

Practical reading: Free carries **a few hundred daily users practising 10 lessons, or about 1,800 practising 3, for rows written; and about 301,000 stored
lessons in total**. Beyond that the choices are Workers Paid (owner decision), a smaller row (levers above), or a shorter guest retention.

## Query plans

`apps/worker/test/queryPlans.test.ts` records every statement of a broad run (guest and account practice, statistics, Top, sign-in by code and Google, sign-out,
merge, rebuild, deletion, clean-up) and explains each of the 98: none scans `key_lessons`, `xp_events`, `owner_daily`, `owner_state`, the leaderboard, the
auth tables or `merges`, and none sorts through a temp b-tree except four named, bounded cases (the code rows of one address, the unfinished merges of one
account, and the chunk selection of the clean-up inside a group of at most 50 guests). The one scan of a growing table is the daily clean-up's look for idle
guests in `owners` (stops at 500 matches; about one row read per owner a day; an index on `last_seen_at` would add a written row to every lesson start, which
is the scarcer quota). A synthetic database of 100,000 lessons proves the point: every route of an owner with 2,000 lessons reads the same rows (a difference
of at most 2) as in an empty database; the clean-up of 20 guests reads 1,000 rows more, the size of the owners table.

## Guest clean-up

Daily Cron Trigger (03:17 UTC). Removes guests (not merged, no merge in progress) whose last lesson or setting write is over 30 days old, with all their rows,
through the same guarded path as account deletion (`deleting_at`, then chunks of 200). Merge tombstones and accounts are never touched. A run stops at about
**20% of the daily write quota** (20,000 rows, counted from D1's own metadata) or before 40 D1 queries (the limit is 50), and the next run continues. One run
handles up to 500 guests: with 5-lesson guests about 330 by the write budget. If more guests expire per day than that, the backlog grows; raise the
constants (and accept more write quota) or add a second schedule. It also deletes expired rate-limit counters and library rows (up to 400 each per run).
It writes one JSON line per run (`cleanup`: owners, lessons, rows read/written, queries, database size, stop reason) and `console.warn`s at 70% and 90% of 500 MB.

## To measure after the first deploy

CPU on real Workers cannot be measured before deploying; target **under 10 ms per request** (the Free limit). In the dashboard (Workers & Pages, Metrics,
CPU time p50/p99; Workers Logs) check, with the first real traffic: cold start and first request of an isolate (the keybr model and word index are built at
module start, measured 24-30 ms in Node; it counts against start-up, not the request), a warm `start`, `complete` (measured 2.2 ms of core CPU in Node), statistics
(4.5 ms core at 2,000 lessons), the first request of a signed-in browser (auth instance), and the chat connect. Also compare the **rows read** the D1 dashboard
reports for statistics and Top with the table above (index entries), and the rows written of a deletion with the estimate of 7 per lesson. Measure again after the
first week and update this file.

TOP privacy update: each request now reads one shared cache-version row; local tests bound cached guest reads at 2 and cached signed-in reads at 10. A profile change updates that row atomically and causes the next board request in each data centre to read the full leaderboard. Cold reads add the epoch read to the historical values in the table. Production D1 reads and CPU still need measurement before release.

## Registered-only Level filter

Migration 0019 adds a partial index for registered Level rows. In Miniflare, creating it on a test board with 101 guests and one account reported 104 rows read and two written; creation scans the existing leaderboard once. Account lesson start plus completion measured 39 rows read / 21 written (previous local measurement: 40 / 20); guest lessons remained 24 / 14. An isolated SQLite test with 10,000 registered rows and 10,000 guest rows used about 500 KB for the index, approximately 50 bytes per indexed row. These local figures do not measure production D1 accounting or Worker CPU.
