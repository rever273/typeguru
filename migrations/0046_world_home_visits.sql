-- TypeWorld guests: a walker of an open world page that happens to pass a finished home knocks and goes in for a moment. The visitor's own
-- page reports its own character's visit; one visit counts per visitor (the session owner), home and UTC day. Only the counts are public:
-- world_homes.guests_total (all time, raised by the trigger below in the same statement as the visit) and the rows of today.
-- world_home_visits keeps only the last two UTC days (the visit route deletes older rows) and goes with the visitor's account or the home.
-- Rollback (after reverting the Worker): DROP TRIGGER world_home_visit_count; DROP TABLE world_home_visits; ALTER TABLE world_homes DROP COLUMN guests_total;
ALTER TABLE world_homes ADD COLUMN guests_total INTEGER NOT NULL DEFAULT 0 CHECK (guests_total >= 0);

CREATE TABLE world_home_visits (
  home_id INTEGER NOT NULL REFERENCES world_homes(id) ON DELETE CASCADE,
  visitor TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  -- UTC day number (milliseconds since the epoch / 86400000)
  day INTEGER NOT NULL,
  PRIMARY KEY (home_id, day, visitor)
) WITHOUT ROWID;
CREATE INDEX world_home_visits_day ON world_home_visits(day);
CREATE INDEX world_home_visits_visitor ON world_home_visits(visitor);

CREATE TRIGGER world_home_visit_count AFTER INSERT ON world_home_visits
BEGIN
  UPDATE world_homes SET guests_total = guests_total + 1 WHERE id = NEW.home_id;
END;
