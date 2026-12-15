-- TG_013 stage 7: a home's plaque and personal cosmetics. Additive; deploy before the Worker.
-- plaque_stats: the owner's explicit consent (default 0 = off) to show typing highlights on the public plaque. Even when 1, the highlights are
--   shown only while the owner is visible on the leaderboard (leaderboard.hidden = 0), with the leaderboard's own metrics.
-- plaque_style / mailbox_finish: cosmetic choices. The Worker validates them against the owner's progress (the existing achievements and the
--   lifetime characters); the CHECKs only keep the vocabulary closed. Nothing here grants XP or affects practice or building.
-- Rollback: the columns may stay unused; ALTER TABLE world_homes DROP COLUMN plaque_stats, plaque_style, mailbox_finish (one per statement).
ALTER TABLE world_homes ADD COLUMN plaque_stats INTEGER NOT NULL DEFAULT 0 CHECK (plaque_stats IN (0, 1));
ALTER TABLE world_homes ADD COLUMN plaque_style TEXT NOT NULL DEFAULT 'starter' CHECK (plaque_style IN ('starter', 'keyboard', 'speed', 'accuracy'));
ALTER TABLE world_homes ADD COLUMN mailbox_finish TEXT NOT NULL DEFAULT 'plain' CHECK (mailbox_finish IN ('plain', 'bronze', 'silver', 'gold', 'crystal'));
