import { createHash } from "node:crypto";

const hash = (value) => createHash("sha256").update(value).digest("hex");

/** Known operator-managed history is matched by digest; no names or database contents are printed. */
export function checkMigrationHistory(expectedFiles, applied, operatorDigest) {
  const expected = expectedFiles.filter((name) => hash(name) !== operatorDigest).sort();
  const privateRows = applied.filter((name) => hash(name) === operatorDigest);
  if (privateRows.length > 1 || applied.some((name, i) => i > 0 && applied[i - 1] >= name)) throw new Error("Production migrations do not match this commit; deploy stopped");
  const publicRows = applied.filter((name) => hash(name) !== operatorDigest);
  if (expected.length !== publicRows.length || expected.some((name, i) => name !== publicRows[i])) throw new Error("Production migrations do not match this commit; deploy stopped");
  if (privateRows.length) {
    const number = privateRows[0].match(/^\d+/)?.[0];
    if (!number || expected.some((name) => name.match(/^\d+/)?.[0] === number)) throw new Error("Migration number conflict; deploy stopped");
  }
  return privateRows.length === 1;
}

/** The deployment must choose its expected baseline independently of the database response. */
export function checkBaselinePresence(present, mode) {
  if (mode !== "required" && mode !== "none") throw new Error("Invalid deployment baseline policy; deploy stopped");
  if (present !== (mode === "required")) throw new Error("Production baseline does not match deployment policy; deploy stopped");
}

/** Pin the actual schema, not only a migration history entry. */
export function checkOperatorSchema(rows, expectedDigest) {
  const selected = rows.filter((row) => (row.type === "table" && row.name === "user") || row.type === "trigger");
  selected.sort((a, b) => a.type < b.type ? -1 : a.type > b.type ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  if (hash(JSON.stringify(selected.map((row) => [row.type, row.name, row.sql]))) !== expectedDigest) throw new Error("Production schema does not match the approved baseline; deploy stopped");
}
