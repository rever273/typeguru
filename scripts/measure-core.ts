/**
 * CPU cost of the pure core in Node (V8, the same engine as Workers) with the owner state of TG_003: loading the lesson data (a cold
 * isolate pays this once, at module start), generating the text of a lesson, and what each route does with a state of a given history:
 * start (plan), complete (read + fold + report + write), statistics (latest 300 lessons + state), and reading / writing the stored state.
 * A Worker request on Cloudflare Free may use 10 ms of CPU; D1 is not included here (the Worker tests report the D1 rows).
 * Run: npx tsx scripts/measure-core.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildKeyData, completeLessonFrom, deserializeState, emptyState, foldInterrupted, foldLesson, keyLessonText, keysOverviewFrom, planLessonFrom, scalarsOf, serializeState, statsFrom, STATS_LESSONS, type ActiveLesson, type KeyData, type LessonRecord, type OwnerState } from "../packages/core/src/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// the work is synchronous and CPU-bound, so the wall clock (high resolution) is its CPU time
const cpu = () => performance.now();
const time = <T>(fn: () => T): [T, number] => {
  const a = cpu();
  const r = fn();
  return [r, Math.round((cpu() - a) * 100) / 100];
};
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
const sample = (fn: () => void, times = 9): number => median(Array.from({ length: times }, () => time(fn)[1]));

const dir = path.join(root, "content", "typing");
const model = readFileSync(path.join(dir, "models", "model-en.data"));
const blacklist = JSON.parse(readFileSync(path.join(dir, "models", "blacklist-en.json"), "utf8")) as string[];
const words = readFileSync(path.join(dir, "words-en.txt"), "utf8");

let seed = 5;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

const [data, loadMs] = time((): KeyData => buildKeyData(model, blacklist, words));
console.log(`load data (module start of a cold isolate, once): ${loadMs} ms`);

/** the letter pairs inside the words of a text, 120 ms each */
function pairsOf(tokens: ReadonlyArray<{ text: string }>) {
  const counts = new Map<string, number>();
  for (const t of tokens) for (let i = 1; i < t.text.length; i++) counts.set(t.text.slice(i - 1, i + 1), (counts.get(t.text.slice(i - 1, i + 1)) ?? 0) + 1);
  return [...counts].map(([pair, count]) => ({ pair, count, totalMs: count * 120, errors: 0 }));
}

/** a learner who gets faster and opens keys as the algorithm says; lessons are folded one by one (the way the Worker does it) */
function history(n: number): { state: OwnerState; records: LessonRecord[]; at: number } {
  const state = emptyState();
  const records: LessonRecord[] = [];
  let at = Date.parse("2026-01-05T08:00:00Z");
  for (let i = 0; i < n; i++) {
    const plan = planLessonFrom(data, {}, state, random);
    const text = plan.tokens.map((t) => t.text).join(" ");
    const counts = new Map<string, number>();
    for (const ch of text) if (ch !== " ") counts.set(ch, (counts.get(ch) ?? 0) + 1);
    const ms = 250 - Math.min(i, 120);
    const errors = i % 9 === 0 ? 1 : 0;
    const req = { activeMs: text.length * ms, charsTyped: text.length + errors, errors, keys: [...counts].map(([letter, hits], k) => ({ letter, hits, misses: k === 0 ? errors : 0, meanMs: ms })), keyStats: pairsOf(plan.tokens) };
    const active: ActiveLesson = { id: `l${i}`, targetCpm: plan.targetCpm, open: plan.open, focused: plan.focused, tokens: plan.tokens, startedAt: new Date(at).toISOString(), activeMs: 0, charsTyped: 0, errors: 0 };
    const done = completeLessonFrom(data, {}, state, active, req, at + req.activeMs + 500, "UTC");
    records.push(done.record);
    if (i % 11 === 10) {
      foldInterrupted(state);
      records.push({ ...done.record, id: `i${i}`, status: "interrupted", letters: [], pairs: [], bestCharStreak: null });
    }
    at += 300_000;
  }
  return { state, records, at };
}

// text generation alone: the part of `start` that does not depend on the history
const open = new Set(data.lettersByFrequency.slice(0, 20));
const textMs = sample(() => void keyLessonText(data.words, data.wordSet, data.model, { letters: open, focused: "q" }, 80, random), 15);
const cold = median(data.lettersByFrequency.slice(0, 20).map((focused) => time(() => void keyLessonText(data.words, data.wordSet, data.model, { letters: new Set(data.lettersByFrequency.slice(0, 21)), focused }, 80, random))[1]));
console.log(`lesson text (20 open keys, 80 words): ${textMs} ms with the word pool of the filter cached, ${cold} ms when the pool is found first (once per filter and isolate)`);

for (const n of [1, 100, 2000]) {
  const { state, records, at } = history(n);
  const stored = serializeState(state);
  const bytes = { core: stored.core.length, rings: stored.rings.length, pairs: stored.pairs.length };
  const lean = () => deserializeState(scalarsOf(state), { core: stored.core });
  const full = () => deserializeState(scalarsOf(state), stored);
  const readLean = sample(lean);
  const readFull = sample(full);
  const write = sample(() => void serializeState(state));
  const start = sample(() => void planLessonFrom(data, {}, lean(), random));
  const overview = sample(() => void keysOverviewFrom(data, {}, lean()));
  let reportBytes = 0;
  const complete = sample(() => {
    const st = full();
    const plan = planLessonFrom(data, {}, st, random);
    const text = plan.tokens.map((t) => t.text).join(" ");
    const counts = new Map<string, number>();
    for (const ch of text) if (ch !== " ") counts.set(ch, (counts.get(ch) ?? 0) + 1);
    const req = { activeMs: text.length * 200, charsTyped: text.length, errors: 0, keys: [...counts].map(([letter, hits]) => ({ letter, hits, misses: 0, meanMs: 200 })), keyStats: [] };
    const active: ActiveLesson = { id: "x", targetCpm: plan.targetCpm, open: plan.open, focused: plan.focused, tokens: plan.tokens, startedAt: new Date(at).toISOString(), activeMs: 0, charsTyped: 0, errors: 0 };
    const done = completeLessonFrom(data, {}, st, active, req, at + req.activeMs + 500, "UTC");
    serializeState(st);
    reportBytes = JSON.stringify(done.result).length;
  });
  const recent = records.slice(-STATS_LESSONS);
  const stats = sample(() => void statsFrom(data, {}, { state: full(), recent, daily: n > STATS_LESSONS ? [] : null, rebuilding: false }, { days: 30, timezone: "UTC", now: new Date(at) }), 5);
  console.log(
    `${String(n).padStart(4)} lessons: state ${bytes.core}+${bytes.rings}+${bytes.pairs} bytes (core+rings+pairs) | read lean ${readLean} ms, read full ${readFull} ms, write ${write} ms | start ${start} ms | overview ${overview} ms | complete (read+fold+report+write) ${complete} ms (report ${reportBytes} bytes) | statistics ${stats} ms`,
  );
}

// a rebuild page: folding 200 lessons (what one request does after a rules change)
const pageRecords = history(200).records.filter((r) => r.status === "completed");
const page = sample(() => {
  const st = emptyState();
  for (const r of pageRecords) foldLesson(st, r, r.endedAt.slice(0, 10), 10);
}, 5);
console.log(`rebuild page (fold of ${pageRecords.length} lessons): ${page} ms`);
