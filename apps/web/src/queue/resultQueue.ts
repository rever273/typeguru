import type { TypingKeysCompleteRequest } from "@typeguru/contracts";

/**
 * The queue of lesson results the server could not take (TG_005, D61-D64): kept in the browser (IndexedDB, key = lesson id) with the opaque tag
 * of the owner they belong to. Pure logic over a storage adapter, so it is tested without a browser. The server's replay of `complete` is
 * idempotent (D36), so sending an item twice never pays XP twice.
 */

/** what the page shows for a result that is not saved: only counters the browser has, never a server figure */
export interface LocalSummary {
  wpm: number;
  accuracy: number;
  errors: number;
  chars: number;
  activeMs: number;
}

export interface QueueItem {
  lessonId: string;
  /** the opaque owner tag of the lesson (Me.ownerTag at the time); the items of another owner are neither shown nor sent */
  ownerTag: string;
  /** the exact body of the complete request (the time zone is part of it) */
  body: TypingKeysCompleteRequest;
  summary: LocalSummary;
  createdAt: number;
  /** tries so far, the first (failed) one included */
  attempts: number;
  /** when the next automatic try is due; null = on the next page load */
  nextAttemptAt: number | null;
  status: "pending" | "failed" | "discarded";
  /** the reason shown for a failed or discarded item */
  reason?: string;
}

export interface QueueStorage {
  put(item: QueueItem): Promise<void>;
  all(): Promise<QueueItem[]>;
  remove(lessonId: string): Promise<void>;
}

/** 5 s, 30 s, 2 min, 10 min; after that only when the page is loaded again */
export const BACKOFF_MS = [5_000, 30_000, 120_000, 600_000];
export const MAX_ATTEMPTS = 10;
/** items of an owner who has not come back are dropped after a week */
export const HIDDEN_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

const DISCARD_NOTE = "This result could not be counted: its lesson was already closed on the server. That happens when a newer lesson was started, or when you logged in before the result was saved.";

/** the server answer for a lesson that was saved earlier (not the latest one any more): the result is saved, nothing more to do */
const ALREADY_SAVED_CODE = "LESSON_ALREADY_COMPLETED";

/** the stored reason of an item that ran out of tries; the page translates it */
export const TRIES_REASON = "It could not be saved after 10 tries. Check your connection.";

type Outcome = { kind: "retry" } | { kind: "discard"; note: string } | { kind: "fail"; reason: string };

/** what to do with a failed send: network, timeout, 5xx (503 quota included), 408 and 429 are retried; 409 means a newer lesson replaced it; other 4xx stop */
export function classifyFailure(status: number, message: string): Outcome {
  if (status === 0 || status >= 500 || status === 408 || status === 429) return { kind: "retry" };
  // the lesson was closed on the server before this result arrived: a newer lesson was started, or the person logged in (which ends a guest lesson
  // that is still active) before the result was saved; either way it cannot be counted any more
  if (status === 409 || status === 404) return { kind: "discard", note: DISCARD_NOTE };
  return { kind: "fail", reason: message || `The server refused it (${status}).` };
}

export function memoryStorage(): QueueStorage {
  const items = new Map<string, QueueItem>();
  return {
    put: async (i) => void items.set(i.lessonId, structuredClone(i)),
    all: async () => [...items.values()].map((i) => structuredClone(i)),
    remove: async (id) => void items.delete(id),
  };
}

interface SendError {
  status: number;
  message: string;
  code?: string;
}

export class ResultQueue {
  constructor(
    private readonly storage: QueueStorage,
    private readonly now: () => number = Date.now,
  ) {}

  /** a result whose first send just failed (retryably): it waits for its first automatic try */
  async enqueue(item: Pick<QueueItem, "lessonId" | "ownerTag" | "body" | "summary">): Promise<QueueItem> {
    const full: QueueItem = { ...item, createdAt: this.now(), attempts: 1, nextAttemptAt: this.now() + BACKOFF_MS[0]!, status: "pending" };
    await this.storage.put(full);
    return full;
  }

  /** the items that belong to the current identity (its own tag and the tags of the guests it absorbed) */
  async visible(active: ReadonlySet<string>): Promise<QueueItem[]> {
    return (await this.storage.all()).filter((i) => active.has(i.ownerTag)).sort((a, b) => a.createdAt - b.createdAt);
  }

  /** whether any result is still to be sent, whoever it belongs to (asked before the identity is known) */
  async waiting(): Promise<boolean> {
    return (await this.storage.all()).some((i) => i.status === "pending");
  }

  /** pending items of the current identity that are due now; `pageLoad` also takes the ones that wait for the next page load */
  async due(active: ReadonlySet<string>, pageLoad: boolean): Promise<QueueItem[]> {
    const now = this.now();
    return (await this.visible(active)).filter((i) => i.status === "pending" && (i.nextAttemptAt === null ? pageLoad : i.nextAttemptAt <= now));
  }

  /** the earliest time a timer should wake up, or null */
  async nextWake(active: ReadonlySet<string>): Promise<number | null> {
    const times = (await this.visible(active)).filter((i) => i.status === "pending" && i.nextAttemptAt !== null).map((i) => i.nextAttemptAt!);
    return times.length ? Math.min(...times) : null;
  }

  /** one try of one item with the given sender (it throws a SendError when the server did not take it); returns what happened to the item */
  async attempt(item: QueueItem, send: (item: QueueItem) => Promise<unknown>): Promise<"saved" | QueueItem> {
    try {
      await send(item);
    } catch (e) {
      const err = e as Partial<SendError>;
      // already saved by an earlier try whose answer was lost: treat it as saved
      if (err.code === ALREADY_SAVED_CODE) {
        await this.storage.remove(item.lessonId);
        return "saved";
      }
      const outcome = classifyFailure(typeof err.status === "number" ? err.status : 0, err.message ?? "");
      const next: QueueItem = { ...item, attempts: item.attempts + 1 };
      if (outcome.kind === "discard") Object.assign(next, { status: "discarded", reason: outcome.note });
      else if (outcome.kind === "fail") Object.assign(next, { status: "failed", reason: outcome.reason });
      else if (next.attempts >= MAX_ATTEMPTS) Object.assign(next, { status: "failed", reason: TRIES_REASON });
      else next.nextAttemptAt = next.attempts <= BACKOFF_MS.length ? this.now() + BACKOFF_MS[next.attempts - 1]! : null;
      await this.storage.put(next);
      return next;
    }
    await this.storage.remove(item.lessonId);
    return "saved";
  }

  /** tries every due item once, one after the other (force: every pending item of the identity, due or not) */
  async flush(active: ReadonlySet<string>, send: (item: QueueItem) => Promise<unknown>, pageLoad = false, force = false): Promise<Array<{ lessonId: string; result: "saved" | QueueItem }>> {
    const out: Array<{ lessonId: string; result: "saved" | QueueItem }> = [];
    const items = force ? (await this.visible(active)).filter((i) => i.status === "pending") : await this.due(active, pageLoad);
    for (const item of items) out.push({ lessonId: item.lessonId, result: await this.attempt(item, send) });
    return out;
  }

  private inflight: Promise<unknown> | null = null;

  /**
   * flush with a single flight: a trigger (timer, online event, page load, button) that arrives while a flush runs joins it instead of
   * sending the same items in parallel; a forced flush (before a new lesson or a log-in) waits for the running one and then makes its own try.
   */
  async flushOnce(active: ReadonlySet<string>, send: (item: QueueItem) => Promise<unknown>, opts: { pageLoad?: boolean; force?: boolean } = {}): Promise<Array<{ lessonId: string; result: "saved" | QueueItem }>> {
    while (this.inflight) {
      if (!opts.force) return (await this.inflight.catch(() => [])) as Array<{ lessonId: string; result: "saved" | QueueItem }>;
      await this.inflight.catch(() => undefined);
    }
    const run = this.flush(active, send, opts.pageLoad ?? false, opts.force ?? false).finally(() => {
      this.inflight = null;
    });
    this.inflight = run;
    return run;
  }

  /** a failed or discarded item the person has seen */
  dismiss(lessonId: string): Promise<void> {
    return this.storage.remove(lessonId);
  }

  /** makes an item due now (the "Retry now" button); a failed one gets a fresh start */
  async retryNow(lessonId: string): Promise<void> {
    const item = (await this.storage.all()).find((i) => i.lessonId === lessonId);
    if (item) await this.storage.put({ ...item, status: "pending", reason: undefined, attempts: Math.min(item.attempts, MAX_ATTEMPTS - 1), nextAttemptAt: this.now() });
  }

  /** drops the items of owners who are not here and have been away for a week */
  async prune(active: ReadonlySet<string>): Promise<number> {
    const cutoff = this.now() - HIDDEN_KEEP_MS;
    let n = 0;
    for (const i of await this.storage.all()) {
      if (!active.has(i.ownerTag) && i.createdAt < cutoff) {
        await this.storage.remove(i.lessonId);
        n++;
      }
    }
    return n;
  }
}

/** the figures a page shows for a lesson that is not saved (the same rules as the live speed: correct characters over active time) */
export function localSummary(c: { activeMs: number; charsTyped: number; errors: number }): LocalSummary {
  const correct = Math.max(0, c.charsTyped - c.errors);
  return {
    wpm: c.activeMs > 0 ? Math.round((correct / 5 / (c.activeMs / 60000)) * 10) / 10 : 0,
    accuracy: c.charsTyped > 0 ? correct / c.charsTyped : 0,
    errors: c.errors,
    chars: c.charsTyped,
    activeMs: c.activeMs,
  };
}
