-- Avoid invalidating every Top cache for accounts that have no leaderboard row.
-- A row outside today's top 100 may still occur in a cached board, so test for any leaderboard row, not only the current top 100.
-- Rollback: restore the five triggers from 0010 and drop top_epoch_leaderboard_delete. Invalidate the epoch after restoring them.
DROP TRIGGER top_epoch_profile_insert;
DROP TRIGGER top_epoch_profile_update;
DROP TRIGGER top_epoch_profile_delete;
DROP TRIGGER top_epoch_name_update;
DROP TRIGGER top_epoch_user_delete;
CREATE TRIGGER top_epoch_profile_insert AFTER INSERT ON user_profile
WHEN EXISTS (SELECT 1 FROM leaderboard WHERE user_id = NEW.user_id)
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
CREATE TRIGGER top_epoch_profile_update AFTER UPDATE OF country, show_country ON user_profile
WHEN (OLD.country IS NOT NEW.country OR OLD.show_country IS NOT NEW.show_country)
 AND EXISTS (SELECT 1 FROM leaderboard WHERE user_id = NEW.user_id)
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
CREATE TRIGGER top_epoch_profile_delete AFTER DELETE ON user_profile
WHEN EXISTS (SELECT 1 FROM leaderboard WHERE user_id = OLD.user_id)
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
CREATE TRIGGER top_epoch_name_update AFTER UPDATE OF name ON "user"
WHEN OLD.name IS NOT NEW.name AND EXISTS (SELECT 1 FROM leaderboard WHERE user_id = NEW.id)
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
CREATE TRIGGER top_epoch_user_delete AFTER DELETE ON "user"
WHEN EXISTS (SELECT 1 FROM leaderboard WHERE user_id = OLD.id)
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
CREATE TRIGGER top_epoch_leaderboard_delete AFTER DELETE ON leaderboard
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1;
