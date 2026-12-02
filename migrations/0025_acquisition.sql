-- Migration 0025 (D139): where a practising person came from, the milestones of that person, and the Quora Conversion API queue.
-- Changes
--   acq_attribution   one row per owner that did not turn analytics off: first touch (source, medium, campaign, content, term, Quora click id,
--                     referrer, time) that is never overwritten, and the last touch, which is. A row EXISTS only while the person allows it: turning the
--                     choice off in the browser deletes it, and with no row nothing below is recorded.
--   acq_events        one row per owner and milestone (landing_visit, practice_started, first_practice_completed, practice_5min, registration_completed,
--                     return_day_1, return_day_7); `day` is the owner's local day for first_practice_completed and the return days, the UTC day otherwise.
--                     Per-lesson facts (every practice start and completion) stay in key_lessons: nothing is duplicated here.
--   quora_conversions one row per owner at most: the conversion to send to Quora (event id, click id, time), its status and retries.
--   None of the three has a foreign key to owners: a clean-up of an idle guest keeps its anonymous counts (the owner id is a hash of a random cookie);
--   an account deletion removes the account's rows (accountDelete.ts). A guest's rows move to the account on sign-in (acquisition.ts).
-- Rollback: DROP TABLE quora_conversions; DROP TABLE acq_events; DROP TABLE acq_attribution; DELETE FROM d1_migrations WHERE name = '0025_acquisition.sql';
-- Do not edit after it has been applied anywhere; add a new numbered migration instead.

CREATE TABLE acq_attribution (
  owner_id        TEXT PRIMARY KEY NOT NULL,
  first_at        TEXT NOT NULL,
  first_source    TEXT NOT NULL,
  first_medium    TEXT NOT NULL DEFAULT '',
  first_campaign  TEXT NOT NULL DEFAULT '',
  first_content   TEXT,
  first_term      TEXT,
  first_qclid     TEXT,
  first_referrer  TEXT,
  last_at         TEXT,
  last_source     TEXT,
  last_medium     TEXT,
  last_campaign   TEXT,
  last_qclid      TEXT,
  last_referrer   TEXT
) WITHOUT ROWID;
CREATE INDEX acq_attribution_first_at ON acq_attribution(first_at);

CREATE TABLE acq_events (
  owner_id TEXT NOT NULL,
  event    TEXT NOT NULL CHECK (event IN ('landing_visit', 'practice_started', 'first_practice_completed', 'practice_5min', 'registration_completed', 'return_day_1', 'return_day_7')),
  day      TEXT NOT NULL,
  at       TEXT NOT NULL,
  PRIMARY KEY (owner_id, event)
) WITHOUT ROWID;

CREATE TABLE quora_conversions (
  owner_id        TEXT PRIMARY KEY NOT NULL,
  event_id        TEXT NOT NULL,
  click_id        TEXT NOT NULL,
  occurred_at     TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  last_http       INTEGER,
  created_at      TEXT NOT NULL,
  finished_at     TEXT
) WITHOUT ROWID;
CREATE UNIQUE INDEX quora_conversions_event ON quora_conversions(event_id);
CREATE INDEX quora_conversions_due ON quora_conversions(next_attempt_at) WHERE status = 'pending';
