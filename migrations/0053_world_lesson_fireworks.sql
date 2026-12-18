-- Keep the existing clock values and allow the new lesson firework kinds.
CREATE TABLE world_celebrations_next (
  kind TEXT PRIMARY KEY CHECK(kind IN ('speed','accuracy','letter','small','medium','colorful')),
  seen_ms INTEGER NOT NULL
) WITHOUT ROWID;
INSERT INTO world_celebrations_next SELECT kind, seen_ms FROM world_celebrations;
DROP TABLE world_celebrations;
ALTER TABLE world_celebrations_next RENAME TO world_celebrations;
