-- TypeWorld "online": one row per open world page, written by its heartbeat once a minute. The viewer id is a random number the page makes
-- for itself (never stored in the browser, no account or IP is attached); "online" counts rows seen in the last 150 seconds, rows older
-- than 10 minutes are removed by the next heartbeat, and the table is capped (the Worker inserts nothing while 3000 are fresh).
-- Rollback: DROP TABLE world_presence; an older Worker never reads it.
CREATE TABLE world_presence (
  viewer TEXT PRIMARY KEY,
  seen_ms INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX world_presence_seen ON world_presence(seen_ms);
