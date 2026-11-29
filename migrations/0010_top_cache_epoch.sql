-- Cross-data-centre invalidation for cached public Top rows.
-- Updating the singleton is atomic with each profile/name/delete change; all Workers read it from D1 before using their local cache.
-- Rollback: DROP TRIGGER top_epoch_profile_insert; DROP TRIGGER top_epoch_profile_update;
-- DROP TRIGGER top_epoch_profile_delete; DROP TRIGGER top_epoch_name_update;
-- DROP TRIGGER top_epoch_user_delete; DROP TABLE top_cache_epoch;
-- Deploy a Worker that no longer reads top_cache_epoch before rolling back this migration.
CREATE TABLE top_cache_epoch (id INTEGER PRIMARY KEY CHECK (id = 1), epoch INTEGER NOT NULL);
INSERT INTO top_cache_epoch (id, epoch) VALUES (1, 0);

CREATE TRIGGER top_epoch_profile_insert AFTER INSERT ON user_profile
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
CREATE TRIGGER top_epoch_profile_update AFTER UPDATE OF country, show_country ON user_profile
WHEN OLD.country IS NOT NEW.country OR OLD.show_country IS NOT NEW.show_country
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
CREATE TRIGGER top_epoch_profile_delete AFTER DELETE ON user_profile
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
CREATE TRIGGER top_epoch_name_update AFTER UPDATE OF name ON "user"
WHEN OLD.name IS NOT NEW.name
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
CREATE TRIGGER top_epoch_user_delete AFTER DELETE ON "user"
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;
