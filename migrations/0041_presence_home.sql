-- TG_013 stage 9: an open world page of a signed-in owner with a finished home and a visible leaderboard entry says which home is theirs, by the
-- home's opaque public key (the key every viewer already receives with the plots in view); never an account id. The value is refreshed by every
-- heartbeat, so a later hidden entry or a deleted home clears it within the minute, and the plots read re-checks visibility itself.
-- Rollback (after reverting the Worker): DROP INDEX world_presence_home; ALTER TABLE world_presence DROP COLUMN home_key;
ALTER TABLE world_presence ADD COLUMN home_key TEXT CHECK (home_key IS NULL OR length(home_key) = 24);
CREATE INDEX world_presence_home ON world_presence(home_key, seen_ms) WHERE home_key IS NOT NULL;
