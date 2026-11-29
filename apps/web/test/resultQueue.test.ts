import { describe, expect, it } from "vitest";
import type { TypingKeysCompleteRequest } from "@typeguru/contracts";
import { indexedDbStorage } from "../src/queue/indexedDbStorage";
import { BACKOFF_MS, classifyFailure, HIDDEN_KEEP_MS, localSummary, MAX_ATTEMPTS, memoryStorage, ResultQueue, type QueueItem } from "../src/queue/resultQueue";

const body: TypingKeysCompleteRequest = { activeMs: 30_000, charsTyped: 150, errors: 5, wordErrors: [5], keys: [{ letter: "e", hits: 20, misses: 1, meanMs: 220 }], timezone: "UTC" };
const fail = (status: number, message = "x") => Object.assign(new Error(message), { status });

function setup() {
  const clock = { ms: Date.parse("2026-03-02T12:00:00Z") };
  const queue = new ResultQueue(memoryStorage(), () => clock.ms);
  return { clock, queue };
}
const put = (q: ResultQueue, lessonId: string, ownerTag: string) => q.enqueue({ lessonId, ownerTag, body, summary: localSummary(body) });

describe("what is retried", () => {
  it("network errors, timeouts, 5xx (503 quota too), 408 and 429 are retried; 409 is discarded; other 4xx fail with the reason", () => {
    for (const s of [0, 500, 502, 503, 504, 408, 429]) expect(classifyFailure(s, "").kind).toBe("retry");
    expect(classifyFailure(409, "").kind).toBe("discard");
    // 404 / 409: the lesson was closed on the server (a newer start, or a log-in before it was saved)
    expect(classifyFailure(404, "").kind).toBe("discard");
    for (const s of [400, 401, 403, 413, 422]) expect(classifyFailure(s, "bad").kind).toBe("fail");
    expect(classifyFailure(400, "The request is too large")).toEqual({ kind: "fail", reason: "The request is too large" });
  });
});

describe("enqueue and the retry schedule", () => {
  it("keeps the result as not saved, and the first automatic try is 5 s later", async () => {
    const { clock, queue } = setup();
    const item = await put(queue, "L1", "tagA");
    expect(item.status).toBe("pending");
    expect(item.attempts).toBe(1);
    expect(item.nextAttemptAt).toBe(clock.ms + 5_000);
    expect(await queue.due(new Set(["tagA"]), false)).toEqual([]);
    clock.ms += 5_000;
    expect((await queue.due(new Set(["tagA"]), false)).map((i) => i.lessonId)).toEqual(["L1"]);
  });

  it("backs off 5 s, 30 s, 2 min, 10 min, then waits for the next page load, and gives up after 10 tries", async () => {
    const { clock, queue } = setup();
    const active = new Set(["tagA"]);
    await put(queue, "L1", "tagA");
    const sender = async () => {
      throw fail(503);
    };
    const waits: Array<number | null> = [];
    let tries = 1;
    for (;;) {
      const [item] = await queue.visible(active);
      if (item!.status !== "pending") break;
      if (item!.nextAttemptAt === null) {
        // not due by the clock, only at a page load
        clock.ms += 3_600_000;
        expect(await queue.flush(active, sender, false)).toEqual([]);
        await queue.flush(active, sender, true);
      } else {
        clock.ms = item!.nextAttemptAt;
        await queue.flush(active, sender);
      }
      tries++;
      const [after] = await queue.visible(active);
      waits.push(after!.nextAttemptAt === null ? null : after!.nextAttemptAt - clock.ms);
      if (tries > 20) throw new Error("never gives up");
    }
    expect(waits.slice(0, 4)).toEqual([30_000, 120_000, 600_000, null]);
    // the first wait (5 s) is the one from enqueue; the page-load tries follow
    expect(BACKOFF_MS).toEqual([5_000, 30_000, 120_000, 600_000]);
    const [last] = await queue.visible(active);
    expect(last!.status).toBe("failed");
    expect(last!.attempts).toBe(MAX_ATTEMPTS);
    expect(last!.reason).toMatch(/10 tries/);
  });

  it("a 4xx other than 408/429 stops at once with the server's reason; a 409 discards with a note", async () => {
    const { clock, queue } = setup();
    const active = new Set(["tagA"]);
    await put(queue, "L1", "tagA");
    await put(queue, "L2", "tagA");
    clock.ms += 5_000;
    await queue.flush(active, async (i) => {
      throw i.lessonId === "L1" ? fail(422, "Unknown time zone") : fail(409, "The lesson is already finished");
    });
    const [one, two] = await queue.visible(active);
    expect(one).toMatchObject({ lessonId: "L1", status: "failed", reason: "Unknown time zone" });
    expect(two).toMatchObject({ lessonId: "L2", status: "discarded" });
    expect(two!.reason).toMatch(/newer lesson/);
    // neither is tried again
    clock.ms += 10 * 3_600_000;
    expect(await queue.due(active, true)).toEqual([]);
    await queue.dismiss("L1");
    await queue.dismiss("L2");
    expect(await queue.visible(active)).toEqual([]);
  });

  it("a success removes the item", async () => {
    const { clock, queue } = setup();
    await put(queue, "L1", "tagA");
    clock.ms += 5_000;
    const done = await queue.flush(new Set(["tagA"]), async () => ({ ok: true }));
    expect(done).toEqual([{ lessonId: "L1", result: "saved" }]);
    expect(await queue.visible(new Set(["tagA"]))).toEqual([]);
  });
});

describe("the queue belongs to the identity", () => {
  it("after a logout the previous owner's items are not shown and not sent; they come back with that owner", async () => {
    const { clock, queue } = setup();
    await put(queue, "L1", "tagA");
    clock.ms += 5_000;
    const sent: string[] = [];
    const send = async (i: QueueItem) => void sent.push(i.lessonId);
    // another identity (a new guest, or someone else's account) is active
    expect(await queue.visible(new Set(["tagB"]))).toEqual([]);
    expect(await queue.flush(new Set(["tagB"]), send, true)).toEqual([]);
    expect(await queue.flush(new Set(), send, true)).toEqual([]);
    expect(sent).toEqual([]);
    expect(await queue.nextWake(new Set(["tagB"]))).toBeNull();
    // the owner returns
    await queue.flush(new Set(["tagA"]), send);
    expect(sent).toEqual(["L1"]);
  });

  it("hidden items are dropped after 7 days, visible ones never by age", async () => {
    const { clock, queue } = setup();
    await put(queue, "mine", "tagA");
    await put(queue, "theirs", "tagB");
    clock.ms += HIDDEN_KEEP_MS - 1;
    expect(await queue.prune(new Set(["tagA"]))).toBe(0);
    clock.ms += 2;
    expect(await queue.prune(new Set(["tagA"]))).toBe(1);
    expect((await queue.visible(new Set(["tagA", "tagB"]))).map((i) => i.lessonId)).toEqual(["mine"]);
  });

  it("after a merge the account's merged tags make the guest's items its own: they are sent under the account", async () => {
    const { clock, queue } = setup();
    await put(queue, "guest-lesson", "tagGuest");
    clock.ms += 5_000;
    const sent: string[] = [];
    const send = async (i: QueueItem) => void sent.push(i.lessonId);
    // signed in to an account that has not absorbed this guest: nothing happens
    await queue.flush(new Set(["tagAccount"]), send);
    expect(sent).toEqual([]);
    // /me of the account lists the guest tag it absorbed
    await queue.flush(new Set(["tagAccount", "tagGuest"]), send);
    expect(sent).toEqual(["guest-lesson"]);
  });
});

describe("single flight, forced flush and already-saved answers", () => {
  it("overlapping triggers share one flush: each item is sent once", async () => {
    const { clock, queue } = setup();
    const active = new Set(["tagA"]);
    await put(queue, "L1", "tagA");
    await put(queue, "L2", "tagA");
    clock.ms += 5_000;
    const sent: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const send = async (i: QueueItem) => {
      sent.push(i.lessonId);
      await gate;
    };
    const a = queue.flushOnce(active, send);
    const b = queue.flushOnce(active, send, { pageLoad: true });
    const c = queue.flushOnce(active, send);
    release();
    await Promise.all([a, b, c]);
    expect(sent).toEqual(["L1", "L2"]);
    expect(await queue.visible(active)).toEqual([]);
  });

  it("a forced flush tries items that are not due yet, after the running flush", async () => {
    const { queue } = setup();
    const active = new Set(["tagA"]);
    await put(queue, "L1", "tagA");
    const sent: string[] = [];
    expect(await queue.flushOnce(active, async () => void sent.push("x"))).toEqual([]);
    await queue.flushOnce(active, async (i) => void sent.push(i.lessonId), { force: true });
    expect(sent).toEqual(["L1"]);
  });

  it("LESSON_ALREADY_COMPLETED counts as saved; a 404 discards with the truthful note", async () => {
    const { queue } = setup();
    const active = new Set(["tagA"]);
    await put(queue, "L1", "tagA");
    await put(queue, "L2", "tagA");
    await queue.flush(active, async (i) => {
      throw i.lessonId === "L1" ? Object.assign(fail(409, "saved"), { code: "LESSON_ALREADY_COMPLETED" }) : fail(404, "Unknown Key Builder lesson");
    }, false, true);
    const left = await queue.visible(active);
    expect(left.map((i) => i.lessonId)).toEqual(["L2"]);
    expect(left[0]).toMatchObject({ status: "discarded" });
    expect(left[0]!.reason).toMatch(/logged in before the result was saved/);
  });
});

describe("retries are safe", () => {
  it("a result the server stored but whose answer was lost is sent again and the XP is paid once (idempotent replay)", async () => {
    const { clock, queue } = setup();
    const active = new Set(["tagA"]);
    // a stand-in for the server: the ledger is keyed by lesson (UNIQUE lesson_id), a repeated complete returns the stored report
    const ledger = new Map<string, number>();
    const reports = new Map<string, { xp: number }>();
    let dropAnswer = true;
    const server = async (i: QueueItem) => {
      if (!reports.has(i.lessonId)) {
        ledger.set(i.lessonId, 15);
        reports.set(i.lessonId, { xp: 15 });
      }
      if (dropAnswer) {
        dropAnswer = false;
        throw fail(0, "network");
      }
      return reports.get(i.lessonId);
    };
    // the first send (by the page) stored it but the answer was lost
    await expect(server({ lessonId: "L1" } as QueueItem)).rejects.toBeTruthy();
    await put(queue, "L1", "tagA");
    clock.ms += 5_000;
    await queue.flush(active, server);
    expect(await queue.visible(active)).toEqual([]);
    // a second flush finds nothing to send
    await queue.flush(active, server, true);
    expect([...ledger.values()].reduce((a, b) => a + b, 0)).toBe(15);
  });

  it("the stored body is sent exactly as it was (the same time zone and counters)", async () => {
    const { clock, queue } = setup();
    await put(queue, "L1", "tagA");
    clock.ms += 5_000;
    let seen: unknown = null;
    await queue.flush(new Set(["tagA"]), async (i) => void (seen = i.body));
    expect(seen).toEqual(body);
  });
});

describe("local figures and storage", () => {
  it("the local summary uses correct characters over active time and never a server figure", () => {
    expect(localSummary({ activeMs: 60_000, charsTyped: 200, errors: 0 })).toMatchObject({ wpm: 40, accuracy: 1 });
    expect(localSummary({ activeMs: 0, charsTyped: 0, errors: 0 })).toMatchObject({ wpm: 0, accuracy: 0 });
  });

  it("without IndexedDB (Node, some private modes) the storage still works in memory", async () => {
    const s = indexedDbStorage();
    await put(new ResultQueue(s), "L1", "tagA");
    expect((await s.all()).map((i) => i.lessonId)).toEqual(["L1"]);
    await s.remove("L1");
    expect(await s.all()).toEqual([]);
  });
});
