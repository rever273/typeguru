-- Anonymous appearance palette and three shared celebration clocks. Deploy before the Worker.
-- Rollback after reverting the Worker: DROP TABLE world_celebrations; ALTER TABLE world_presence DROP COLUMN costume;
ALTER TABLE world_presence ADD COLUMN costume INTEGER NOT NULL DEFAULT 0 CHECK(costume BETWEEN 0 AND 99);
CREATE TABLE world_celebrations (
  kind TEXT PRIMARY KEY CHECK(kind IN ('speed','accuracy','letter')),
  seen_ms INTEGER NOT NULL
) WITHOUT ROWID;
