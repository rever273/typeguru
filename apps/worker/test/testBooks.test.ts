import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { TypingTestStartResponseSchema, type TestTyped } from "@typeguru/contracts";
import { bookCharacters, testTokens } from "@typeguru/core";
import { Jar, raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, typed, type Clock } from "./helpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-12-24T12:00:00Z") });
const SENTENCES = Array.from({ length: 30 }, (_, i) => (i % 2 ? "“Come in,” said Mr. Hart, “and shut the door - quickly!”" : `The ${["old", "tall", "quiet"][i % 3]} man looked at the grey sea and said nothing.`));
const FILES: Record<string, unknown> = {
  "index.json": { en: [{ id: "book", parts: 1 }] },
  "en/book-0.json": { title: "A Book", author: "A. Writer", runs: [SENTENCES], chapters: [[0, "Chapter I. The Sea"]] },
};
const shelf = () => ({ books: async (_: unknown, name: string) => FILES[name] ?? null });

const PRINTED: TestTyped = { kind: "books", minutes: 1, capitals: true, punctuation: true, numbers: true };
const PLAIN: TestTyped = { ...PRINTED, capitals: false, punctuation: false, numbers: false };
const WORDS: TestTyped = { ...PLAIN, kind: "words" };
const textOf = (tokens: ReadonlyArray<{ text: string }>) => tokens.map((t) => t.text).join(" ");

function player(app: ReturnType<typeof makeApp>, clock: Clock, jar: Jar) {
  const begin = async () => {
    const res = await raw(app, "POST", "/api/v1/tests/start", { jar, body: {} });
    expect(res.status).toBe(201);
    return TypingTestStartResponseSchema.parse(res.body);
  };
  type Plan = Awaited<ReturnType<typeof begin>>;
  const shown = (plan: Plan, choice: TestTyped) => testTokens(plan.words, plan.books ?? [], choice, plan.lang);
  /** types one of the issued texts; `claimed`: the one the request says it is */
  const send = async (plan: Plan, ms: number, choice: TestTyped, errorShare = 0, claimed = choice) => {
    const tokens = shown(plan, choice)!;
    const body = typed(clock, { lessonId: plan.testId, lessonNumber: 1, targetCpm: 0, goalCpm: 0, keys: [], tokens, lang: plan.lang } as never, ms);
    // wrong keys spread evenly over the words; no letter miss is claimed
    const wordErrors = tokens.map((t) => Math.round(t.text.length * errorShare));
    const errors = wordErrors.reduce((a, n) => a + n, 0);
    return raw(app, "POST", `/api/v1/tests/${plan.testId}/complete`, { jar, body: { ...body, errors, charsTyped: body.charsTyped + errors, wordErrors, typed: claimed } });
  };
  const finish = async (...args: Parameters<typeof send>) => {
    const res = await send(...args);
    expect(res.status).toBe(200);
    return res.body as { wpm: number; accuracy: number };
  };
  return { begin, shown, send, finish };
}

describe("texts of the Test mode (D236, D245)", () => {
  it("gives every text with one start and takes the one that was typed, in its form", async () => {
    const clock = start();
    const { begin, shown, finish, send } = player(makeApp(clock, shelf()), clock, new Jar());
    const plan = await begin();
    expect(plan.best).toEqual({ plain: null, extra: null });
    expect(plan.books).toHaveLength(3);
    expect(plan.books![0]).toMatchObject({ title: "A Book", author: "A. Writer", chapter: "Chapter I. The Sea" });
    // about one, two and three minutes at the base speed of 200 characters
    for (const minutes of [1, 2, 3] as const)
      for (const kind of ["words", "books"] as const) {
        const { length } = textOf(shown(plan, { ...PLAIN, kind, minutes })!);
        expect(Math.abs(length - 200 * minutes), `${kind} ${minutes}: ${length}`).toBeLessThan(60 * minutes);
      }
    const printed = plan.books![0]!.text;
    const plain = textOf(shown(plan, PLAIN)!);
    expect(printed).toMatch(/[A-Z]/);
    const allowed = bookCharacters("en", PLAIN);
    expect([...plain].every((ch) => ch === " " || allowed.has(ch))).toBe(true);
    // another text than the one that was typed does not fit the figures
    expect((await send(plan, 200, PRINTED, 0, PLAIN)).status).toBe(400);
    expect((await send(plan, 200, PLAIN, 0, { ...PLAIN, minutes: 2 })).status).toBe(400);
    expect((await finish(plan, 200, PLAIN)).wpm).toBe(60);
    const row = await env.DB.prepare("SELECT kind, has_extra, text_json, passage_json FROM typing_tests").first<Record<string, unknown>>();
    expect(row).toMatchObject({ kind: "books", has_extra: 0, passage_json: null });
    expect(textOf(JSON.parse(String(row!.text_json)))).toBe(plain);
    // the same result again, whatever a repeated request says
    expect((await finish(plan, 100, PRINTED)).wpm).toBe(60);
    expect(await count("typing_tests")).toBe(1);
  });

  it("keeps two personal bests: of plain texts, and of texts with anything added", async () => {
    const clock = start();
    const app = makeApp(clock, shelf());
    const { begin, finish } = player(app, clock, new Jar());
    await finish(await begin(), 300, PRINTED); // 40 WPM
    await finish(await begin(), 240, PLAIN); // 50 WPM
    expect((await begin()).best).toEqual({ plain: 50, extra: 40 });
    await finish(await begin(), 200, { ...WORDS, numbers: true }); // 60 WPM, with numbers alone
    expect((await begin()).best).toEqual({ plain: 50, extra: 60 });
    await finish(await begin(), 100, PRINTED, 0.4); // 120 WPM, but far below the accuracy that counts
    // the numbers are on, but this passage has none: it is a plain text
    await finish(await begin(), 150, { ...PLAIN, numbers: true });
    expect((await begin()).best).toEqual({ plain: 80, extra: 60 });
    // nobody else sees it
    expect((await player(app, clock, new Jar()).begin()).best).toEqual({ plain: null, extra: null });
  });

  it("shows another passage when the numbers of a story are switched off", async () => {
    const clock = start();
    const quiet = SENTENCES.map((s) => s.replace("nothing", "very little"));
    const numbered = SENTENCES.map((s) => s.replace("nothing", "7 words"));
    const files: Record<string, unknown> = { ...FILES, "en/book-0.json": { title: "A Book", author: "A. Writer", runs: [quiet, ...Array.from({ length: 9 }, () => numbered)] } };
    const { begin, shown, finish } = player(makeApp(clock, { books: async (_: unknown, name: string) => files[name] ?? null }), clock, new Jar());
    let seen = 0;
    for (let i = 0; i < 8; i++) {
      const plan = await begin();
      const withNumbers = textOf(shown(plan, PRINTED)!);
      const without = textOf(shown(plan, { ...PRINTED, numbers: false })!);
      expect(without).not.toMatch(/\d/);
      if (!/\d/.test(withNumbers)) continue;
      seen++;
      expect(without).not.toBe(withNumbers);
      await finish(plan, 200, { ...PRINTED, numbers: false });
    }
    expect(seen).toBeGreaterThan(0);
  });

  it("does not follow the lesson text settings", async () => {
    const clock = start();
    const app = makeApp(clock, shelf());
    const jar = new Jar();
    expect((await raw(app, "PUT", "/api/v1/settings", { jar, body: { typingKeysWords: 300, typingKeysCapitals: 100, typingKeysPunctuation: 100, typingKeysNumbers: 100 } })).status).toBe(200);
    const { begin, shown } = player(app, clock, jar);
    const text = textOf(shown(await begin(), WORDS)!);
    expect(text).toMatch(/^[a-z ]+$/);
    expect(text.length).toBeLessThan(230);
  });

  it("finishes a test that the Worker before D245 has started", async () => {
    const clock = start();
    const app = makeApp(clock, shelf());
    const jar = new Jar();
    const { begin } = player(app, clock, jar);
    const plan = await begin();
    const tokens = [{ text: "Old,", kind: "word" }, { text: "text", kind: "word" }];
    await env.DB.prepare("UPDATE typing_tests SET text_json = ?1, passage_json = NULL").bind(JSON.stringify(tokens)).run();
    const body = typed(clock, { lessonId: plan.testId, lessonNumber: 1, targetCpm: 0, goalCpm: 0, keys: [], tokens, lang: "en" } as never, 200);
    expect((await raw(app, "POST", `/api/v1/tests/${plan.testId}/complete`, { jar, body })).status).toBe(200);
  });

  it("puts a book on the Test board, from 85% accuracy", async () => {
    const clock = start();
    const app = makeApp(clock, shelf());
    const jar = await signInByEmail(app, clock, "reader@example.test");
    const { begin, finish } = player(app, clock, jar);
    const done = await finish(await begin(), 200, PRINTED, 0.15);
    expect(done.accuracy).toBeGreaterThanOrEqual(0.85);
    expect(done.accuracy).toBeLessThan(0.9);
    const board = (await raw(app, "GET", "/api/v1/top/test", { jar })).body;
    expect(board.rows).toHaveLength(1);
    expect(board.rows[0].tests.books.extra.wpm).toBe(done.wpm);
    expect(board.rows[0].ranks).toMatchObject({ "books-all": 1, "books-extra": 1, "average-all": 1, "average-extra": 1 });
    expect(Object.keys(board.rows[0].ranks).filter((o) => /plain/.test(o))).toEqual([]);
  });

  it("gives words alone when the site has no books, and takes no passage then", async () => {
    const clock = start();
    const { begin, send, finish } = player(makeApp(clock, { books: async () => null }), clock, new Jar());
    const plan = await begin();
    expect(plan.books).toBeUndefined();
    expect((await send(plan, 200, WORDS, 0, PRINTED)).status).toBe(400);
    await finish(plan, 200, WORDS);
  });
});
