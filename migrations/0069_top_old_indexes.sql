-- D246: the indexes of the Level, Speed and Accuracy boards, which no query reads since Top has Practice, Test and Builders (0068). Each cost writes
-- with every lesson. No data changes. Apply it with 0068: the Worker before it still answers without them, only by a scan of these small tables.
-- Rollback: create them again as in 0006 (leaderboard_level), 0019 (leaderboard_level_registered) and 0027 (the four of leaderboard_lang).
DROP INDEX leaderboard_level;
DROP INDEX leaderboard_level_registered;
DROP INDEX leaderboard_lang_speed;
DROP INDEX leaderboard_lang_accuracy;
DROP INDEX leaderboard_layout_speed;
DROP INDEX leaderboard_layout_accuracy;
