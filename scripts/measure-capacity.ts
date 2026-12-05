/**
 * Storage of the D1 database (TG_008, docs/capacity.md): the real migrations are applied to a local SQLite file (the same engine and page size
 * as D1), synthetic owners with realistic histories (1 to 300 lessons, lessons made by the real lesson rules of packages/core, written the way the
 * Worker writes them: insert as active, then complete) are added up to 100,000 lessons, and the size is read from the file (page_count * page_size)
 * and from dbstat per table and index. Nothing here is a real person's data; the file is in the temp folder and removed at the end.
 * Run: npx tsx scripts/measure-capacity.ts            (about 1 to 3 minutes; --lessons=25000 for a quick run)
 */
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { encodeKeys, encodeLetters, encodePairs } from "../apps/worker/src/factsCodec.js";
import { packReport } from "../apps/worker/src/packReport.js";
import { buildKeyData, completeLessonFrom, dailyDelta, emptyState, planLessonFrom, scalarsOf, serializeState, STATE_FORMAT_VERSION, type ActiveLesson, type OwnerState } from "../packages/core/src/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name: string, fallback: number): number => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback);
const TOTAL = arg("lessons", 100_000);
const dir = path.join(root, "content", "typing");
const data = buildKeyData(readFileSync(path.join(dir, "models", "model-en.data")), JSON.parse(readFileSync(path.join(dir, "models", "blacklist-en.json"), "utf8")) as string[], readFileSync(path.join(dir, "words-en.txt"), "utf8"));

let seed = 20261128;
const random = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const RULES = "keys-guided-v4";
const XP_RULE = "typing-keys-xp-v2";

// ---------- templates: three learners of different speed, 300 lessons each, with the state saved at checkpoints ----------
const CHECKPOINTS = [1, 2, 3, 5, 10, 20, 50, 100, 200, 300];
interface Lesson {
  keysJson: string;
  textJson: string;
  factsJson: string;
  pairsJson: string;
  targetCpm: number;
  activeMs: number;
  chars: number;
  errors: number;
  streak: number;
  xp: number;
  day: ReturnType<typeof dailyDelta>;
  reportJson: string;
}
interface Template {
  lessons: Lesson[];
  states: Map<number, { scalars: ReturnType<typeof scalarsOf>; core: string; rings: string; pairs: string; report: string }>;
}

function pairsOf(tokens: ReadonlyArray<{ text: string }>) {
  const counts = new Map<string, number>();
  for (const t of tokens) for (let i = 1; i < t.text.length; i++) counts.set(t.text.slice(i - 1, i + 1), (counts.get(t.text.slice(i - 1, i + 1)) ?? 0) + 1);
  return [...counts].map(([pair, count]) => ({ pair, count, totalMs: count * 120, errors: 0 }));
}

function template(baseMs: number): Template {
  const state: OwnerState = emptyState();
  const t: Template = { lessons: [], states: new Map() };
  let at = Date.parse("2026-01-05T08:00:00Z");
  for (let i = 0; i < 300; i++) {
    const plan = planLessonFrom(data, {}, state, random);
    const text = plan.tokens.map((x) => x.text).join(" ");
    const counts = new Map<string, number>();
    for (const ch of text) if (ch !== " ") counts.set(ch, (counts.get(ch) ?? 0) + 1);
    const ms = Math.max(110, baseMs - Math.min(i, 150));
    const errors = i % 9 === 0 ? 1 : 0;
    const req = { activeMs: text.length * ms, charsTyped: text.length + errors, errors, wordErrors: plan.tokens.map((_, k) => (i % 9 === 0 && k === 0 ? 1 : 0)), keys: [...counts].map(([letter, hits], k) => ({ letter, hits, misses: k === 0 ? errors : 0, meanMs: ms })), keyStats: pairsOf(plan.tokens) };
    const active: ActiveLesson = { id: `t${i}`, targetCpm: plan.targetCpm, open: plan.open, focused: plan.focused, tokens: plan.tokens, startedAt: new Date(at).toISOString(), activeMs: 0, charsTyped: 0, errors: 0 };
    const done = completeLessonFrom(data, {}, state, active, req as never, at + req.activeMs + 500, "UTC");
    const r = done.record;
    t.lessons.push({
      keysJson: encodeKeys(plan.open, plan.focused),
      textJson: JSON.stringify(plan.tokens),
      factsJson: encodeLetters(r.letters),
      pairsJson: encodePairs(r.pairs),
      targetCpm: plan.targetCpm,
      activeMs: r.activeMs,
      chars: r.charsTyped,
      errors: r.errors,
      streak: r.bestCharStreak ?? 0,
      xp: done.xp,
      day: dailyDelta(r, done.localDay),
      reportJson: JSON.stringify(done.result),
    });
    if (CHECKPOINTS.includes(i + 1)) {
      const s = serializeState(state);
      t.states.set(i + 1, { scalars: scalarsOf(state), core: s.core, rings: s.rings, pairs: s.pairs, report: JSON.stringify(done.result) });
    }
    at += 300_000;
  }
  return t;
}
const templates = [template(260), template(200), template(150)];
// the stored report is deflated (packReport.ts)
for (const tpl of templates) for (const st of tpl.states.values()) st.report = await packReport(st.report);
/** lesson and XP ids are 16 hex characters (compactId in app.ts) */
const hex16 = (): string => randomUUID().replaceAll("-", "").slice(0, 16);

// ---------- the database ----------
const file = path.join(tmpdir(), `typeguru-capacity-${process.pid}.db`);
const db = new DatabaseSync(file);
db.exec("PRAGMA journal_mode = WAL");
for (const f of readdirSync(path.join(root, "migrations")).filter((n) => n.endsWith(".sql")).sort()) db.exec(readFileSync(path.join(root, "migrations", f), "utf8"));

const q = {
  owner: db.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?, ?, ?, ?)"),
  lessonStart: db.prepare("INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at, facts_version) VALUES (?, ?, 'active', ?, ?, ?, ?, ?, 2)"),
  lessonDone: db.prepare("UPDATE key_lessons SET status = 'completed', ended_at = ?, active_ms = ?, chars_typed = ?, errors = ?, best_char_streak = ?, facts_version = 2, facts_json = ?, pairs_json = ?, local_day = ?, text_json = '[]' WHERE id = ?"),
  lessonInterrupted: db.prepare("UPDATE key_lessons SET status = 'interrupted', ended_at = ?, local_day = ?, active_ms = ?, chars_typed = ?, errors = ?, text_json = '[]' WHERE id = ?"),
  xp: db.prepare("INSERT INTO xp_events(id, owner_id, lesson_id, amount, rule_version, created_at) VALUES (?, ?, ?, ?, ?, ?)"),
  daily: db.prepare("INSERT INTO owner_daily(owner_id, day, lessons, interrupted, active_ms, active_seconds, chars, errors, wpm_sum, acc_sum, acc_n, max_open, last_target_cpm, best_streak) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
  state: db.prepare(
    "INSERT INTO owner_state(owner_id, state_version, rules_version, seq, last_lesson_id, last_ended_at, xp_total, lessons_done, interrupted, active_ms_total, chars_total, chars_correct_total, errors_total, best_wpm, best_accuracy, best_streak, rebuild_cursor, state_json, rings_json, pairs_json, last_report_lesson, last_report_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)",
  ),
  settings: db.prepare("INSERT INTO owner_settings(owner_id, json, updated_at) VALUES (?, ?, ?)"),
  user: db.prepare('INSERT INTO "user"(id, name, email, emailVerified, image, createdAt, updatedAt) VALUES (?, ?, ?, 1, NULL, ?, ?)'),
  account: db.prepare("INSERT INTO account(id, accountId, providerId, userId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)"),
  session: db.prepare("INSERT INTO session(id, expiresAt, token, createdAt, updatedAt, userId) VALUES (?, ?, ?, ?, ?, ?)"),
  profile: db.prepare("INSERT INTO user_profile(user_id, country, show_country, updated_at) VALUES (?, ?, 1, ?)"),
  board: db.prepare("INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, speed_wpm, speed_acc, speed_open, speed_at, acc_acc, acc_wpm, acc_open, acc_at, hidden, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)"),
};

/** lessons of one owner: 45% 1-3, 30% 4-20, 18% 21-100, 7% 101-300 (mean about 29) */
function lessonsOf(): number {
  const r = random();
  if (r < 0.45) return 1 + Math.floor(random() * 3);
  if (r < 0.75) return 4 + Math.floor(random() * 17);
  if (r < 0.93) return 21 + Math.floor(random() * 80);
  return 101 + Math.floor(random() * 200);
}
const ACCOUNT_SHARE = 0.15;
const SETTINGS_SHARE = 0.4;
const INTERRUPTED_SHARE = 0.1;

const stats = { owners: 0, accounts: 0, lessons: 0, interrupted: 0, daily: 0, settings: 0 };
const snapshots: Array<{ lessons: number; owners: number; fileBytes: number }> = [];
const fileBytes = (): number => {
  const pages = Number((db.prepare("PRAGMA page_count").get() as { page_count: number }).page_count);
  const size = Number((db.prepare("PRAGMA page_size").get() as { page_size: number }).page_size);
  return pages * size;
};
const nextSnapshot = [TOTAL / 8, TOTAL / 4, TOTAL / 2, TOTAL];
let owner = 0;
let clock = Date.parse("2026-02-01T00:00:00Z");

db.exec("BEGIN");
while (stats.lessons < TOTAL) {
  const n = Math.min(lessonsOf(), TOTAL - stats.lessons);
  const isAccount = random() < ACCOUNT_SHARE;
  const tpl = templates[owner % templates.length]!;
  const id = isAccount ? randomUUID().replaceAll("-", "") : sha(`guest-${owner}-${seed}`).slice(0, 32);
  const base = clock + owner * 90_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  if (isAccount) {
    q.user.run(id, `Typist-${(owner % 46656).toString(36).toUpperCase().padStart(4, "0")}`, `person${owner}@example.test`, iso(base), iso(base));
    q.account.run(randomUUID(), `acc-${owner}`, "google", id, iso(base), iso(base));
    q.session.run(randomUUID(), iso(base + 60 * 86_400_000), randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "").slice(0, 8), iso(base), iso(base), id);
    q.profile.run(id, "DE", iso(base));
    stats.accounts++;
  }
  q.owner.run(id, isAccount ? "user" : "guest", iso(base), iso(base + n * 300_000));
  if (random() < SETTINGS_SHARE) {
    q.settings.run(id, JSON.stringify({ typingKeysTargetWpm: 40 + Math.floor(random() * 40) }), iso(base));
    stats.settings++;
  }
  let completed = 0;
  let lastId = "";
  let xpTotal = 0;
  const days = new Map<string, ReturnType<typeof dailyDelta>>();
  for (let j = 0; j < n; j++) {
    const l = tpl.lessons[j % tpl.lessons.length]!;
    const lid = hex16();
    const began = base + j * 300_000;
    const ended = began + l.activeMs + 2_000;
    q.lessonStart.run(lid, id, RULES, l.targetCpm, l.keysJson, l.textJson, iso(began));
    const day = iso(ended).slice(0, 10);
    if (random() < INTERRUPTED_SHARE) {
      q.lessonInterrupted.run(iso(ended), day, Math.floor(l.activeMs / 3), Math.floor(l.chars / 3), 0, lid);
      stats.interrupted++;
      const d = days.get(day) ?? { ...l.day, lessons: 0, interrupted: 0, activeMs: 0, activeSeconds: 0, chars: 0, errors: 0, wpmSum: 0, accSum: 0, accN: 0 };
      d.interrupted++;
      days.set(day, d);
    } else {
      q.lessonDone.run(iso(ended), l.activeMs, l.chars, l.errors, l.streak, l.factsJson, l.pairsJson, day, lid);
      q.xp.run(hex16(), id, lid, l.xp, XP_RULE, iso(ended));
      completed++;
      lastId = lid;
      xpTotal += l.xp;
      const d = days.get(day);
      if (d) {
        d.lessons += 1;
        d.activeMs += l.day.activeMs;
        d.activeSeconds += l.day.activeSeconds;
        d.chars += l.day.chars;
        d.errors += l.day.errors;
        d.wpmSum += l.day.wpmSum;
        d.accSum += l.day.accSum;
        d.accN += l.day.accN;
      } else days.set(day, { ...l.day, day });
    }
    stats.lessons++;
  }
  for (const [day, d] of days) {
    q.daily.run(id, day, d.lessons, d.interrupted, d.activeMs, d.activeSeconds, d.chars, d.errors, d.wpmSum, d.accSum, d.accN, d.maxOpen, d.lastTargetCpm, d.bestStreak);
    stats.daily++;
  }
  // the owner's state is that of the template at the checkpoint just below the history length (the size of the state depends on the open keys)
  const cp = [...CHECKPOINTS].reverse().find((c) => c <= Math.max(1, completed)) ?? 1;
  const st = tpl.states.get(cp)!;
  if (completed > 0) {
    q.state.run(id, STATE_FORMAT_VERSION, RULES, completed, lastId, iso(base + n * 300_000), xpTotal, completed, n - completed, st.scalars.activeMsTotal, st.scalars.charsTotal, st.scalars.charsCorrectTotal, st.scalars.errorsTotal, st.scalars.bestWpm, st.scalars.bestAccuracy, st.scalars.bestStreak, st.core, st.rings, st.pairs, lastId, st.report, iso(base));
    if (isAccount) q.board.run(id, sha(`seed-${id}`).slice(0, 12), xpTotal, iso(base), 30.5, 97.2, 12, iso(base), 99.1, 28.2, 12, iso(base), iso(base));
  }
  stats.owners++;
  owner++;
  if (nextSnapshot.length && stats.lessons >= nextSnapshot[0]!) {
    db.exec("COMMIT");
    snapshots.push({ lessons: stats.lessons, owners: stats.owners, fileBytes: fileBytes() });
    nextSnapshot.shift();
    db.exec("BEGIN");
  }
}
db.exec("COMMIT");

// ---------- results ----------
const objects = db.prepare("SELECT name, SUM(pgsize) AS bytes, SUM(payload) AS payload, COUNT(*) AS pages FROM dbstat GROUP BY name ORDER BY bytes DESC").all() as Array<{ name: string; bytes: number; payload: number; pages: number }>;
const rowCount = (t: string): number => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n);
const total = fileBytes();
const out = {
  environment: { node: process.version, sqlite: (db.prepare("SELECT sqlite_version() AS v").get() as { v: string }).v, pageSize: 4096 },
  population: { ...stats, accountShare: ACCOUNT_SHARE, lessonsPerOwner: +(stats.lessons / stats.owners).toFixed(1), interruptedShare: +(stats.interrupted / stats.lessons).toFixed(3) },
  fileBytes: total,
  bytesPerLessonBlended: Math.round(total / stats.lessons),
  snapshots: snapshots.map((s) => ({ ...s, bytesPerLesson: Math.round(s.fileBytes / s.lessons) })),
  objects: objects.map((o) => ({ name: o.name, bytes: o.bytes, payload: o.payload, perLesson: +(o.bytes / stats.lessons).toFixed(1) })),
  rows: Object.fromEntries(["owners", "key_lessons", "xp_events", "owner_state", "owner_daily", "owner_settings", "user", "account", "session", "user_profile", "leaderboard"].map((t) => [t, rowCount(t === "user" ? '"user"' : t)])),
  avgRowBytes: Object.fromEntries(
    [
      ["key_lessons", "SELECT AVG(LENGTH(id) + LENGTH(owner_id) + LENGTH(keys_json) + LENGTH(text_json) + LENGTH(started_at) + LENGTH(COALESCE(ended_at, '')) + LENGTH(COALESCE(facts_json, '')) + LENGTH(COALESCE(pairs_json, '')) + 40) FROM key_lessons"],
      ["owner_state", "SELECT AVG(LENGTH(state_json) + LENGTH(rings_json) + LENGTH(pairs_json) + LENGTH(COALESCE(last_report_json, '')) + 200) FROM owner_state"],
      ["owner_daily", "SELECT 90"],
    ].map(([n, sql]) => [n, Math.round(Number(Object.values(db.prepare(sql!).get() as Record<string, number>)[0]))]),
  ),
  keyLessonsColumns: db.prepare("SELECT ROUND(AVG(LENGTH(keys_json))) AS keys_json, ROUND(AVG(LENGTH(text_json))) AS text_json, ROUND(AVG(LENGTH(facts_json))) AS facts_json, ROUND(AVG(LENGTH(pairs_json))) AS pairs_json, ROUND(AVG(LENGTH(id) + LENGTH(owner_id) + LENGTH(started_at) + LENGTH(ended_at) + LENGTH(local_day))) AS ids_and_times FROM key_lessons").get(),
  stateBytesByCheckpoint: Object.fromEntries(CHECKPOINTS.map((c) => [c, (() => { const s = templates[0]!.states.get(c)!; return { core: s.core.length, rings: s.rings.length, pairs: s.pairs.length, report: s.report.length }; })()])),
};
console.log("CAPACITY-STORAGE " + JSON.stringify(out));
db.close();
for (const suffix of ["", "-wal", "-shm"]) rmSync(file + suffix, { force: true });
