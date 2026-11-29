import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { checkBaselinePresence, checkMigrationHistory, checkOperatorSchema } from "../migration-integrity.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const publicMigrations = ["0001_base.sql", "0002_more.sql", "0004_next.sql"];
const operator = "0003_operator.sql";
const id = hash(operator);

test("accepts the approved history and ignores its local-only file", () => {
  assert.equal(checkMigrationHistory([...publicMigrations, operator], ["0001_base.sql", "0002_more.sql", operator, "0004_next.sql"], id), true);
  assert.equal(checkMigrationHistory(publicMigrations, publicMigrations, id), false);
});

test("rejects missing, unknown, duplicated, reordered and conflicting migrations", () => {
  const invalid = [
    ["0001_base.sql", "0004_next.sql"],
    ["0001_base.sql", "0002_more.sql", "0003_unapproved.sql", "0004_next.sql"],
    ["0001_base.sql", "0002_more.sql", operator, operator, "0004_next.sql"],
    ["0001_base.sql", operator, "0002_more.sql", "0004_next.sql"],
  ];
  for (const applied of invalid) assert.throws(() => checkMigrationHistory(publicMigrations, applied, id));
  assert.throws(() => checkMigrationHistory([...publicMigrations, "0003_other.sql"], ["0001_base.sql", "0002_more.sql", operator, "0003_other.sql", "0004_next.sql"], id));
});

test("baseline presence must match the explicitly selected policy", () => {
  assert.doesNotThrow(() => checkBaselinePresence(true, "required"));
  assert.doesNotThrow(() => checkBaselinePresence(false, "none"));
  assert.throws(() => checkBaselinePresence(false, "required"));
  assert.throws(() => checkBaselinePresence(true, "none"));
  assert.throws(() => checkBaselinePresence(false, "other"));
});

test("requires all approved schema objects and rejects modified SQL", () => {
  const rows = [
    { type: "table", name: "user", sql: "CREATE TABLE user(id)" },
    { type: "trigger", name: "guard", sql: "CREATE TRIGGER guard" },
    { type: "trigger", name: "unrelated", sql: "CREATE TRIGGER unrelated" },
  ];
  const signature = hash(JSON.stringify(rows.map((r) => [r.type, r.name, r.sql])));
  assert.doesNotThrow(() => checkOperatorSchema(rows, signature));
  assert.throws(() => checkOperatorSchema(rows.slice(0, 1), signature));
  assert.throws(() => checkOperatorSchema([rows[0], { ...rows[1], sql: "modified" }, rows[2]], signature));
  assert.throws(() => checkOperatorSchema(rows.filter((r) => r.type !== "table"), signature));
  assert.throws(() => checkOperatorSchema([...rows, { type: "trigger", name: "extra", sql: "CREATE TRIGGER extra" }], signature));
});
