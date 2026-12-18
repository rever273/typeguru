-- D196: the text of a name board (core: shape "nameBoard"). The first signed-in, verified account to write on a board owns its text: only
-- that account may change or erase it (an administrator may erase it). The text is checked by the Worker (length, characters, a word list)
-- before it is stored. It goes with its board: removing the block deletes the row (ON DELETE CASCADE); an account deletion deletes the
-- account's texts (worldForgetStatements). No trigger, so the production schema digest is unchanged.
-- A later migration that rebuilds world_blocks (create, copy, drop) would cascade-delete every text: use PRAGMA defer_foreign_keys there.
-- Rollback (after reverting the Worker): DROP TABLE world_sign_texts;
CREATE TABLE world_sign_texts (
  block_id INTEGER PRIMARY KEY REFERENCES world_blocks(id) ON DELETE CASCADE,
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 32),
  author_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX world_sign_texts_author ON world_sign_texts(author_id);
