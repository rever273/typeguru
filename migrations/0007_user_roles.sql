-- Migration 0007: chat moderators (TG_007, decisions D79-D90).
-- Changes
--   user_roles   one row per account that may moderate the chat. There is NO route that writes it: the owner sets it with SQL by hand, e.g.
--                  npx wrangler d1 execute typeguru --local --command "INSERT INTO user_roles(user_id, role) VALUES ('<user id>', 'moderator')"
--                (use --remote only on the owner's own deployment; find the id with: SELECT id, name FROM "user" WHERE email = '<address>').
--                A role is read when the chat connects and applies to that connection until it reconnects (at most 30 minutes).
--                Deleted with the account.
-- Rollback: DROP TABLE user_roles; DELETE FROM d1_migrations WHERE name = '0007_user_roles.sql';
-- The chat history, reports and moderation log live in the ChatRoom Durable Object (its own SQLite), not in D1; see wrangler.jsonc migration v1.
-- Do not edit after it has been applied anywhere; add a new numbered migration instead.

CREATE TABLE user_roles (
  user_id TEXT PRIMARY KEY NOT NULL,
  role    TEXT NOT NULL CHECK (role IN ('moderator', 'admin'))
) WITHOUT ROWID;
