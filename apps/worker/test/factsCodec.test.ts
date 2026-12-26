import { env } from "cloudflare:workers";
import { TYPING_LANGUAGES, TYPING_PROFILES } from "@typeguru/contracts";
import { describe, expect, it } from "vitest";
import { decodeKeys, decodeLetters, decodePairs, encodeKeys, encodeLetters, encodePairs } from "../src/factsCodec.js";
import { packReport, unpackReport } from "../src/packReport.js";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, typed, type Clock } from "./helpers.js";
import { guestOwnerId } from "../src/guest.js";
import { seedLessons } from "./seed.js";

/** facts_version 2 (D99): lossless, valid JSON, version 1 rows still read, a finished lesson keeps no issued text */
describe("compact lesson facts", () => {
  const letters = [{ letter: "e", hits: 12, misses: 0, meanMs: 213 }, { letter: "t", hits: 4, misses: 2, meanMs: 0 }];
  const pairs = [{ pair: "th", count: 3, totalMs: 612, errors: 0 }, { pair: "e-", count: 1, totalMs: 90, errors: 2 }];

  it("round-trips letters, pairs and keys, as JSON the table accepts", () => {
    expect(decodeLetters(JSON.parse(encodeLetters(letters)))).toEqual(letters);
    expect(decodePairs(JSON.parse(encodePairs(pairs)))).toEqual(pairs);
    expect(decodeLetters(JSON.parse(encodeLetters([])))).toEqual([]);
    expect(decodeKeys(JSON.parse(encodeKeys(["e", "t", "a"], "t")))).toEqual({ open: ["e", "t", "a"], focused: "t" });
    expect(decodeKeys(JSON.parse(encodeKeys(["e"], null)))).toEqual({ open: ["e"], focused: null });
    expect(encodeLetters(letters).length).toBeLessThan(JSON.stringify(letters.map((k) => [k.letter, k.hits, k.misses, k.meanMs])).length);
  });

  it("keeps every letter of every typing language, and its pairs", () => {
    for (const lang of TYPING_LANGUAGES) for (const letter of TYPING_PROFILES[lang].alphabet) {
      const own = [{ letter, hits: 5, misses: 1, meanMs: 200 }], pair = [{ pair: `${letter}${letter}`, count: 2, totalMs: 300, errors: 1 }];
      expect(decodeLetters(JSON.parse(encodeLetters(own))), `${lang} ${letter}`).toEqual(own);
      expect(decodePairs(JSON.parse(encodePairs(pair))), `${lang} ${letter}`).toEqual(pair);
    }
  });

  it("still reads the arrays of facts_version 1", () => {
    expect(decodeLetters([["e", 12, 0, 213], ["t", 4, 2, 0]])).toEqual(letters);
    expect(decodePairs([["th", 3, 612, 0], ["e-", 1, 90, 2]])).toEqual(pairs);
    expect(decodeKeys({ open: ["e", "t"], focused: "e" })).toEqual({ open: ["e", "t"], focused: "e" });
    expect(decodeLetters(null)).toEqual([]);
  });

  it("a stored report is deflated, valid JSON and comes back identical; a plain one of an earlier version is read too", async () => {
    const report = JSON.stringify({ lessonId: "x", keys: Array.from({ length: 26 }, (_, i) => ({ letter: String.fromCharCode(97 + i), cpm: 200 + i, accuracy: 0.97 })) });
    const packed = await packReport(report);
    expect(() => JSON.parse(packed)).not.toThrow();
    expect(packed.length).toBeLessThan(report.length / 2);
    expect(await unpackReport(packed)).toEqual(JSON.parse(report));
    expect(await unpackReport(report)).toEqual(JSON.parse(report));
  });

  it("a finished lesson through the API keeps compact facts and no issued text; the replay answers the same", async () => {
    const clock: Clock = { ms: Date.parse("2026-03-02T12:00:00Z") };
    const app = makeApp(clock);
    const jar = new Jar();
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const active = (await env.DB.prepare("SELECT text_json, keys_json FROM key_lessons").first<{ text_json: string; keys_json: string }>())!;
    expect(JSON.parse(active.text_json).length).toBeGreaterThan(5);
    expect(typeof JSON.parse(active.keys_json).open).toBe("string");
    const body = typed(clock, plan, 200);
    const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body });
    expect(done.status).toBe(200);
    const row = (await env.DB.prepare("SELECT text_json, facts_json, pairs_json, facts_version FROM key_lessons").first<Record<string, string | number>>())!;
    expect(row.text_json).toBe("[]");
    expect(row.facts_version).toBe(2);
    expect(typeof JSON.parse(String(row.facts_json))).toBe("string");
    const again = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body });
    expect(again.body).toEqual(done.body);
    expect(await count("key_lessons", "text_json = '[]'")).toBe(1);
    // an interrupted lesson drops its text too
    const second = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    await raw(app, "POST", `/api/v1/keys/${second.lessonId}/abort`, { jar, body: {} });
    expect(await count("key_lessons", "text_json = '[]'")).toBe(2);
  });

  it("rebuilds and merges mixed v1 and v2 history without changing raw facts or derived state", async () => {
    const clock: Clock = { ms: Date.parse("2026-03-02T12:00:00Z") };
    const app = makeApp(clock, { rebuild: { pageSize: 2, pagesPerRequest: 10 } });
    const jar = new Jar();
    const cookie = await seedLessons(3, "a".repeat(64));
    jar.set("tg_guest", cookie);
    const guest = await guestOwnerId(cookie);
    const plan = (await raw(app, "POST", "/api/v1/keys/start", { jar, body: {} })).body;
    const pair = plan.tokens.find((token: { text: string }) => token.text.length >= 2).text.slice(0, 2);
    const done = await raw(app, "POST", `/api/v1/keys/${plan.lessonId}/complete`, { jar, body: typed(clock, plan, 200, { keyStats: [{ pair, count: 1, totalMs: 200, errors: 0 }], bestCharStreak: 3 }) });
    expect(done.status).toBe(200);

    const facts = async (owner: string) => (await env.DB.prepare("SELECT id, status, keys_json, text_json, facts_version, facts_json, pairs_json, active_ms, chars_typed, errors, best_char_streak, local_day FROM key_lessons WHERE owner_id = ?1 ORDER BY id").bind(owner).all()).results;
    const state = (owner: string) => env.DB.prepare("SELECT seq, xp_total, lessons_done, interrupted, state_json, rings_json, pairs_json FROM owner_state WHERE owner_id = ?1").bind(owner).first();
    const beforeFacts = await facts(guest);
    expect(beforeFacts.map((row) => row.facts_version).sort()).toEqual([1, 1, 1, 2]);
    expect(decodePairs(JSON.parse(String(beforeFacts.find((row) => row.facts_version === 2)!.pairs_json)))).toEqual([{ pair, count: 1, totalMs: 200, errors: 0 }]);
    const beforeState = await state(guest);
    await env.DB.prepare("UPDATE owner_state SET state_version = 0 WHERE owner_id = ?1").bind(guest).run();
    expect((await raw(app, "GET", "/api/v1/stats?days=30&timezone=UTC", { jar })).body.rebuilding).toBe(false);
    expect(await facts(guest)).toEqual(beforeFacts);
    expect(await state(guest)).toEqual(beforeState);

    await signInByEmail(app, clock, "mixed@example.test", jar);
    const user = (await env.DB.prepare('SELECT id FROM "user" WHERE email = ?1').bind("mixed@example.test").first<{ id: string }>())!.id;
    expect(await facts(user)).toEqual(beforeFacts);
    expect(await facts(guest)).toEqual([]);
    expect(await state(user)).toEqual(beforeState);
  });
});
