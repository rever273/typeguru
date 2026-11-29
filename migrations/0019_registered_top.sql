-- The registered-only Level view walks its own partial index without scanning guest rows.
CREATE INDEX leaderboard_level_registered ON leaderboard(xp_total DESC, xp_reached_at ASC, seed ASC)
WHERE hidden = 0 AND xp_total > 0 AND substr(seed, 1, 1) <> 'g';
