-- Migration 0055 (D204): events for an optional outside service, written in the same batch as what they describe.
-- Changes
--   tracked_owners  one row per owner whose arrival was accepted while statistics were allowed; only these owners produce events. It goes
--                   with the owner (foreign key) and on sign-in moves to the account; turning statistics off or deleting the account removes it.
--                   Seeded from acq_attribution, the table the arrivals were kept in before.
--   event_outbox    the events not yet delivered, in order (id). A row is deleted when the service accepted it; a failed delivery waits and is
--                   tried again. No foreign key: the event that an account was deleted must outlive the account.
--   acq_attribution, acq_events and quora_conversions are no longer written; a later migration drops them.
-- Rollback: DROP TABLE event_outbox; DROP TABLE tracked_owners; DELETE FROM d1_migrations WHERE name = '0055_event_outbox.sql';
-- Do not edit after it has been applied anywhere; add a new numbered migration instead.

CREATE TABLE tracked_owners (
  owner_id TEXT PRIMARY KEY NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  since    TEXT NOT NULL
) WITHOUT ROWID;

INSERT OR IGNORE INTO tracked_owners(owner_id, since)
SELECT a.owner_id, a.first_at FROM acq_attribution a JOIN owners o ON o.id = a.owner_id WHERE o.deleting_at IS NULL;

CREATE TABLE event_outbox (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL CHECK (kind IN ('arrival', 'practice_started', 'lesson_completed', 'signed_in', 'forget', 'erase')),
  owner_id   TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  next_at    TEXT NOT NULL
);
CREATE INDEX event_outbox_due ON event_outbox(next_at);
CREATE INDEX event_outbox_owner ON event_outbox(owner_id);
