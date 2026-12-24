-- D236: the Books kind of the Test mode, the personal bests of plain texts and of texts with anything added, and the Test board from 85% accuracy.
-- Apply BEFORE the Worker that uses it; the Worker before it works with this schema too (it writes the defaults).
-- Tests of 85-90% finished between this migration and the new Worker are not on the board, and all tests of that time count as plain: run the UPDATE and the INSERT below
-- once more after the deploy.
-- Rollback: DROP INDEX typing_tests_best; the columns may stay. For the board: run the INSERT below with 90 instead of 85, without its last WHERE and
-- with seed = excluded.seed (it puts back the best tests from 90%), then DELETE FROM leaderboard_test WHERE acc < 90.
-- Once the old Worker is back: DELETE FROM typing_tests WHERE status = 'active' (it cannot read the unfinished tests of the new one);
-- a Test page that was open meanwhile has to be reloaded.

-- 'words' = random common words, 'books' = a passage of a book
ALTER TABLE typing_tests ADD COLUMN kind TEXT NOT NULL DEFAULT 'words' CHECK (kind IN ('words', 'books'));
-- 1: the typed text had a capital, a mark or a number, 0: small letters alone. Each of the two groups has its own personal best
ALTER TABLE typing_tests ADD COLUMN has_extra INTEGER NOT NULL DEFAULT 0 CHECK (has_extra IN (0, 1));
-- the passages of books issued with an unfinished test, next to its words in text_json; the finished test keeps in text_json the text that was typed
ALTER TABLE typing_tests ADD COLUMN passage_json TEXT;

-- the personal best: the fastest test of an owner, a layout and a group (walks from the fastest to the first one accurate enough)
CREATE INDEX typing_tests_best ON typing_tests(owner_id, lang, has_extra, wpm DESC) WHERE status = 'completed' AND plausible = 1;

-- the finished tests so far: their text is kept as [{"text": "word", ...}, ...]
UPDATE typing_tests SET has_extra = 1
WHERE status = 'completed' AND EXISTS (SELECT 1 FROM json_each(typing_tests.text_json) w WHERE json_extract(w.value, '$.text') GLOB '*[^a-zа-яñáéíóúü]*');

-- tests of 85-90% that were not counted so far enter the board; the public seed of an account is the one of its rows in Top
-- (an account without any row there has never finished a lesson nor had a test on the board: it enters with its next test)
INSERT INTO leaderboard_test(user_id, lang, seed, wpm, acc, at, updated_at)
SELECT t.owner_id, t.lang, COALESCE(l.seed, b.seed), t.wpm, t.accuracy * 100, t.ended_at, t.ended_at
FROM (
  SELECT owner_id, lang, wpm, accuracy, ended_at, ROW_NUMBER() OVER (PARTITION BY owner_id, lang ORDER BY wpm DESC, accuracy DESC, ended_at ASC) AS n
  FROM typing_tests WHERE status = 'completed' AND plausible = 1 AND accuracy * 100 >= 85
) t
JOIN owners o ON o.id = t.owner_id AND o.kind = 'user' AND o.deleting_at IS NULL
LEFT JOIN leaderboard l ON l.user_id = t.owner_id
LEFT JOIN (SELECT user_id, MIN(seed) AS seed FROM leaderboard_test GROUP BY user_id) b ON b.user_id = t.owner_id
WHERE t.n = 1 AND COALESCE(l.seed, b.seed) IS NOT NULL
ON CONFLICT(user_id, lang) DO UPDATE SET wpm = excluded.wpm, acc = excluded.acc, at = excluded.at, updated_at = excluded.updated_at
  WHERE excluded.wpm > leaderboard_test.wpm;
