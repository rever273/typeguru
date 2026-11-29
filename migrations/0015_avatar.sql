-- Avatar choices are per account. Rollback: deploy a version that does not use these columns first;
-- an older version does not show pictures, so also erase them: UPDATE "user" SET image = NULL;
-- DROP TRIGGER top_epoch_avatar_update; DROP INDEX user_profile_avatar_seed; ALTER TABLE user_profile DROP COLUMN avatar_seed;
-- ALTER TABLE user_profile DROP COLUMN avatar_mode; DELETE FROM d1_migrations WHERE name = '0015_avatar.sql';
ALTER TABLE user_profile ADD COLUMN avatar_seed TEXT;
ALTER TABLE user_profile ADD COLUMN avatar_mode TEXT NOT NULL DEFAULT 'google' CHECK (avatar_mode IN ('google', 'custom', 'default'));
CREATE UNIQUE INDEX user_profile_avatar_seed ON user_profile(avatar_seed) WHERE avatar_seed IS NOT NULL;
CREATE TRIGGER top_epoch_avatar_update AFTER UPDATE OF image ON "user"
WHEN OLD.image IS NOT NEW.image AND EXISTS (SELECT 1 FROM leaderboard WHERE user_id = NEW.id)
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
