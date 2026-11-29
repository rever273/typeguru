-- TG_010 review: the anomaly mark of one language is kept apart from the account-wide `hidden` copied into every language row, so that a
-- rebuild that clears a language's mark also clears the account's.
ALTER TABLE leaderboard_lang ADD COLUMN own_hidden INTEGER NOT NULL DEFAULT 0 CHECK (own_hidden IN (0, 1));
UPDATE leaderboard_lang SET own_hidden = hidden;
