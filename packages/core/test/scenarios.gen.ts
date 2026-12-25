/**
 * Records the scenarios of baseline.test.ts: npx tsx packages/core/test/scenarios.gen.ts
 * A seeded, made-up typist plays through lessons of the present code; fixtures/scenario-*.json keeps the texts, what the typist sent, hashes of
 * every plan and report, some of them in full, and the statistics at the end. The test plays the same again and compares. Record anew only after
 * an intended change of a rule, when the hand-made examples of keyBuilder.test.ts and state.test.ts hold, and say why in decisions.md.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { typingGoal } from "@typeguru/contracts";
import { buildStats, completeLesson, keysOverview, lessonText, lessonXpV1, levelFromTotalV1, planLesson, type ActiveLesson, type KeySettings, type LessonRecord } from "../src/index.js";
import { abortedRecord, hash, honestWordErrors, loadData, repoRoot, seeded, withoutId } from "./helpers.js";

interface Typist { startMs: number; bestMs: number; startErrors: number; learning: number }
const scenarios: Array<{ name: string; lang: "en" | "es"; seed: number; lessons: number; settings: KeySettings; timezone: string; startAt: string; typist: Typist }> = [
  { name: "default", lang: "en", seed: 311, lessons: 50, settings: {}, timezone: "UTC", startAt: "2026-03-02T12:00:00Z", typist: { startMs: 420, bestMs: 190, startErrors: 0.06, learning: 45 } },
  {
    name: "custom", lang: "es", seed: 522, lessons: 40, timezone: "Australia/Brisbane", startAt: "2026-03-02T02:00:00Z",
    settings: { typingKeysTargetWpm: 30, typingKeysGoalWpm: 60, typingKeysMinAccuracy: 90, typingKeysCapitals: 20, typingKeysPunctuation: 25, typingKeysNumbers: 10 },
    typist: { startMs: 560, bestMs: 260, startErrors: 0.13, learning: 40 },
  },
];

for (const { name, lang, seed, lessons, settings, timezone, startAt, typist } of scenarios) {
  const data = loadData(lang);
  const chance = seeded(seed);
  const hand = seeded(seed * 7 + 1);
  /** presses of a letter so far */
  const practised = new Map<string, number>();
  const records: LessonRecord[] = [];
  const steps: unknown[] = [];
  let clock = Date.parse(startAt);
  let xp = 0;
  let opened = 0;
  for (let i = 0; i < lessons; i++) {
    const startedAt = new Date(clock).toISOString();
    const plan = planLesson(data, settings, records, chance);
    const text = lessonText(plan.tokens);
    const active: ActiveLesson = { id: `L${i}`, targetCpm: plan.targetCpm, open: plan.open, focused: plan.focused, tokens: plan.tokens, startedAt, activeMs: 0, charsTyped: 0, errors: 0 };
    const startHash = hash(withoutId({ lessonId: "x", ...plan.start }));
    const written = plan.tokens.map((t) => (t.kind === "pseudo" ? "~" : "") + t.text).join(" ");
    if (i % 11 === 7) {
      const abort = { activeMs: 5000 + Math.floor(hand() * 9000), charsTyped: 20 + Math.floor(hand() * 40), errors: Math.floor(hand() * 4) };
      clock += abort.activeMs + 1500;
      const at = new Date(clock).toISOString();
      steps.push({ kind: "abort", startedAt, at, abort, text: written, startHash });
      records.push(abortedRecord(active, abort, at));
      clock += 60_000;
      continue;
    }
    const facts = new Map<string, { hits: number; misses: number; total: number; clean: number }>();
    const pairs = new Map<string, { count: number; totalMs: number; errors: number }>();
    let activeMs = 0;
    let before = "";
    for (const ch of text) {
      const letter = typingGoal(lang, ch);
      const seen = letter ? practised.get(letter) ?? 0 : 0;
      const skill = Math.exp(-seen / typist.learning);
      const ms = Math.round((typist.bestMs + (typist.startMs - typist.bestMs) * skill) * (0.75 + hand() * 0.5));
      activeMs += ms;
      if (letter) {
        const missed = hand() < typist.startErrors * (0.35 + 0.65 * skill);
        const f = facts.get(letter) ?? { hits: 0, misses: 0, total: 0, clean: 0 };
        facts.set(letter, f);
        f.hits++;
        if (missed) f.misses++;
        else {
          f.total += ms;
          f.clean++;
        }
        practised.set(letter, seen + 1);
        if (before) {
          const pair = pairs.get(before + letter) ?? { count: 0, totalMs: 0, errors: 0 };
          pairs.set(before + letter, pair);
          if (missed) pair.errors++;
          else {
            pair.count++;
            pair.totalMs += ms;
          }
        }
      }
      before = letter ?? "";
    }
    const errors = [...facts.values()].reduce((sum, f) => sum + f.misses, 0);
    const request = {
      activeMs, charsTyped: text.length + errors, errors,
      keys: [...facts].map(([letter, f]) => ({ letter, hits: f.hits, misses: f.misses, meanMs: f.clean ? Math.round(f.total / f.clean) : 0 })),
      keyStats: [...pairs].map(([pair, p]) => ({ pair, ...p })),
      bestCharStreak: Math.max(1, Math.floor(text.length / (errors + 1))),
    };
    clock += activeMs + 500;
    const at = new Date(clock).toISOString();
    const done = completeLesson(data, settings, records, active, { ...request, wordErrors: honestWordErrors(active.tokens, request, lang) }, clock, timezone);
    const result = withoutId(done.result);
    // every lesson that opens a letter, and a few others, are kept in full
    const full = [0, 1, 5].includes(i) || done.result.newKeys.length > 0 && opened++ % 4 === 0 ? { full: { start: withoutId({ lessonId: "x", ...plan.start }), result } } : {};
    steps.push({ kind: "complete", startedAt, at, request, text: written, startHash, resultHash: hash(result), ...full });
    records.push(done.record);
    xp += lessonXpV1(text.length);
    // a pause of an hour or two now and then, so the lessons fall on several days
    clock += i % 6 === 5 ? 7_200_000 + Math.floor(hand() * 3_600_000) : 45_000;
  }
  const endAt = new Date(clock).toISOString();
  const stats = (days: number | null) => buildStats(data, settings, records, { days, timezone, now: new Date(endAt) });
  const fixture = {
    name, lang, seed, settings, timezone, startAt, endAt, steps,
    analytics: { all: stats(null), d7: hash(stats(7)), d30: hash(stats(30)) },
    overview: keysOverview(data, settings, records),
    xpTotal: xp,
    levelAtEnd: levelFromTotalV1(xp),
  };
  writeFileSync(path.join(repoRoot, "packages", "core", "test", "fixtures", `scenario-${name}.json`), JSON.stringify(fixture));
  console.log(name, records.length, "lessons", fixture.overview);
}
