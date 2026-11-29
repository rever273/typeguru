-- TG_009 review: expired sign-in sessions are removed by the daily clean-up; the index lets it find them without reading the table.
-- Rollback: DROP INDEX session_expires; DELETE FROM d1_migrations WHERE name = '0014_session_expiry.sql';
CREATE INDEX session_expires ON session(expiresAt);
