import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TypingKeysCompleteRequest } from "@typeguru/contracts";
import { localSummary, memoryStorage, ResultQueue, type QueueStorage } from "../src/queue/resultQueue";

/** the queue of the page with the real API client: a kept result goes only with its owner's session, and before the next lesson */
const kept = vi.hoisted(() => ({ storage: null as unknown as QueueStorage }));
vi.mock("../src/queue/indexedDbStorage", () => ({ indexedDbStorage: () => kept.storage }));
vi.mock("../src/components/cheers", () => ({ adoptMarks: () => {} }));
vi.mock("../src/arrival", () => ({ sendFirstArrival: async () => undefined, arrivalSettled: async () => undefined }));

const body: TypingKeysCompleteRequest = { activeMs: 30_000, charsTyped: 150, errors: 5, wordErrors: [5], keys: [{ letter: "e", hits: 20, misses: 1, meanMs: 220 }], timezone: "UTC" };
let log: string[];
let who: string;
let slow: Promise<void> | null;

beforeEach(async () => {
  vi.resetModules();
  log = [];
  who = "tagA";
  slow = null;
  kept.storage = memoryStorage();
  await new ResultQueue(kept.storage).enqueue({ lessonId: "kept", ownerTag: "tagA", body, summary: localSummary(body) });
  const page = Object.assign(new EventTarget(), { setTimeout: () => 0, clearTimeout: () => {} });
  vi.stubGlobal("window", page);
  vi.stubGlobal("fetch", async (path: string) => {
    if (path.endsWith("/me")) {
      const tag = who;
      if (slow) await slow;
      return new Response(JSON.stringify({ ownerTag: tag, mergedTags: [] }));
    }
    log.push(path.replace("/api/v1/keys/", ""));
    return new Response(JSON.stringify({ lessonId: "next", keys: [], tokens: [] }));
  });
});

describe("a kept result", () => {
  it("is sent before the next lesson is asked for, also when /me has not answered yet", async () => {
    let answer = () => {};
    slow = new Promise((resolve) => (answer = resolve));
    const { requestLesson } = await import("../src/pages/practice/requestLesson");
    const started = requestLesson();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(log).toEqual([]);
    answer();
    await started;
    expect(log).toEqual(["kept/complete", "start"]);
  });

  it("is not sent once somebody else is here, and is not dropped", async () => {
    const api = await import("../src/api");
    const { flushPending } = await import("../src/queue/queueRuntime");
    // /me asked for before the log-out answers after it: it does not bind the queue again
    let answer = () => {};
    slow = new Promise((resolve) => (answer = resolve));
    const early = api.fetchMe();
    who = "tagB";
    api.announceAuth();
    const flushed = flushPending();
    answer();
    await Promise.all([early, flushed]);
    expect(log).toEqual([]);
    expect((await kept.storage.all()).map((i) => i.status)).toEqual(["pending"]);
  });

  it("is not sent after somebody known has logged out", async () => {
    const api = await import("../src/api");
    const { flushPending } = await import("../src/queue/queueRuntime");
    await api.fetchMe();
    who = "tagB";
    api.announceAuth();
    await flushPending();
    expect(log).toEqual([]);
    expect((await kept.storage.all()).map((i) => i.status)).toEqual(["pending"]);
  });

  it("failing after the log-out is kept but not sent, and goes when its owner is back", async () => {
    const api = await import("../src/api");
    const { flushPending, keepUnsaved } = await import("../src/queue/queueRuntime");
    await kept.storage.remove("kept");
    await api.fetchMe();
    who = "tagB";
    api.announceAuth();
    await api.fetchMe();
    await keepUnsaved("late", "tagA", body);
    await flushPending();
    expect(log).toEqual([]);
    expect((await kept.storage.all()).map((i) => [i.lessonId, i.status])).toEqual([["late", "pending"]]);
    who = "tagA";
    api.announceAuth();
    await api.fetchMe();
    await flushPending();
    expect(log).toEqual(["late/complete"]);
    expect(await kept.storage.all()).toEqual([]);
  });

  it("is neither sent nor dropped when the log-out happens while the list is being sent", async () => {
    await new ResultQueue(kept.storage).enqueue({ lessonId: "kept2", ownerTag: "tagA", body, summary: localSummary(body) });
    const api = await import("../src/api");
    const { flushPending } = await import("../src/queue/queueRuntime");
    await api.fetchMe();
    const real = fetch;
    let answer = () => {};
    vi.stubGlobal("fetch", async (path: string) => {
      if (!path.endsWith("/complete")) return real(path);
      log.push(path);
      await new Promise<void>((resolve) => (answer = resolve));
      return new Response("{}", { status: 404 });
    });
    const flushed = flushPending();
    await vi.waitFor(() => expect(log).toHaveLength(1));
    who = "tagB";
    api.announceAuth();
    answer();
    await flushed;
    expect(log).toHaveLength(1);
    expect((await kept.storage.all()).map((i) => i.status)).toEqual(["pending", "pending"]);
  });
});

describe("a lesson start overtaken by a log-out", () => {
  it("is asked once more, and the second plan is the one shown", async () => {
    await kept.storage.remove("kept");
    const api = await import("../src/api");
    const { requestLesson } = await import("../src/pages/practice/requestLesson");
    let starts = 0;
    let answer = () => {};
    const real = fetch;
    vi.stubGlobal("fetch", async (path: string) => {
      if (!path.endsWith("/start")) return real(path);
      const n = ++starts;
      if (n === 1) await new Promise<void>((resolve) => (answer = resolve));
      return new Response(JSON.stringify({ lessonId: `plan${n}`, keys: [], tokens: [] }));
    });
    const started = requestLesson();
    await vi.waitFor(() => expect(starts).toBe(1));
    api.announceAuth();
    answer();
    expect((await started).lessonId).toBe("plan2");
    expect(starts).toBe(2);
  });
});
