-- D133: the Top card of a person is found by its public seed, so the seed gets an index (no scan of the whole board).
-- Rollback: DROP INDEX leaderboard_seed; nothing depends on it.
CREATE INDEX leaderboard_seed ON leaderboard(seed);
