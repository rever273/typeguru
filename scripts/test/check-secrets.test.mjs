// node --test scripts/test/check-secrets.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "check-secrets.mjs");

/** a made-up repository with made-up values in its ignored .env */
function run(files) {
  const root = mkdtempSync(path.join(tmpdir(), "check-secrets-"));
  try {
    mkdirSync(path.join(root, "scripts"));
    copyFileSync(script, path.join(root, "scripts", "check-secrets.mjs"));
    writeFileSync(path.join(root, ".gitignore"), ".env\n");
    writeFileSync(path.join(root, ".env"), "APP_URL=http://localhost:1\nBING_API_KEY=qqbing-made-up-0001\nOTHER_OAUTH_TOKEN=wwoauth-made-up-0002\n");
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, name), text);
    execFileSync("git", ["init", "-q"], { cwd: root });
    const out = spawnSync(process.execPath, [path.join(root, "scripts", "check-secrets.mjs")], { cwd: root, encoding: "utf8" });
    return { code: out.status, output: out.stdout };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("finds a leaked value of a variable it has no name for, also in a file with a non-Latin name", () => {
  // a Cyrillic file name, which git quotes unless asked for -z
  const { code, output } = run({ "notes.txt": "key: qqbing-made-up-0001\n", "\u0437\u0430\u043c\u0435\u0442\u043a\u0438.txt": "wwoauth-made-up-0002\n" });
  assert.equal(code, 1);
  assert.match(output, /BING_API_KEY: FOUND in notes\.txt/);
  assert.match(output, /OTHER_OAUTH_TOKEN: FOUND/);
  assert.doesNotMatch(output, /made-up/);
});

test("says nothing of an address that is no secret", () => {
  const { code, output } = run({ "notes.txt": "see http://example.test\n" });
  assert.equal(code, 0);
  assert.doesNotMatch(output, /APP_URL/);
});
