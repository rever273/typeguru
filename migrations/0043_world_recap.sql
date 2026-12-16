-- TG_013 stage 8: "While you were away" reads the newest hand builds after a revision. This covering partial index lists hand builds by
-- revision (0034's world_actions_hand_builds starts with the owner, so it cannot serve that read) and holds no monument work and no removals,
-- so the bounded read never walks past monument rows however many there are.
-- Rollback: revert the Worker's /world/recap route first (it names the index with INDEXED BY), then DROP INDEX world_actions_hand_recent;
CREATE INDEX world_actions_hand_recent ON world_actions(id, owner_id) WHERE kind = 'build' AND community = 0;
