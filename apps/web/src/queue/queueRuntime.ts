import { useEffect, useState } from "react";
import * as api from "../api";
import type { Me } from "../api";
import { adoptMarks } from "../components/cheers";
import { indexedDbStorage } from "./indexedDbStorage";
import { classifyFailure, localSummary, ResultQueue, type LocalSummary, type QueueItem } from "./resultQueue";

/**
 * The browser side of the unsaved-results queue: one queue per page, bound to the identity `/me` reports. Items are sent only while the
 * current `ownerTag` (or one of the `mergedTags`) is theirs; after a logout the previous owner's items are neither shown nor sent.
 */
const queue = new ResultQueue(indexedDbStorage());
let active: ReadonlySet<string> = new Set();
let pageLoadDone = false;
let timer: number | undefined;
let items: QueueItem[] = [];
const listeners = new Set<() => void>();

const tell = (): void => listeners.forEach((l) => l());

async function refresh(): Promise<void> {
  items = await queue.visible(active);
  tell();
}

const send = (item: QueueItem) => api.sendComplete(item.lessonId, item.body);

async function run(pageLoad: boolean, force = false): Promise<void> {
  const done = await queue.flushOnce(active, send, { pageLoad, force });
  if (done.some((d) => d.result === "saved")) api.announceXp();
  await refresh();
  window.clearTimeout(timer);
  const wake = await queue.nextWake(active);
  if (wake !== null) timer = window.setTimeout(() => void run(false), Math.max(1000, wake - Date.now()));
}

/** called whenever `/me` has been read: binds the queue to the identity, tries what waits for the page load once, clears away old items */
function setIdentity(me: Me): void {
  adoptMarks(me.ownerTag, me.mergedTags);
  active = new Set([me.ownerTag, ...me.mergedTags].filter((t): t is string => Boolean(t)));
  const first = !pageLoadDone;
  pageLoadDone = true;
  void queue.prune(active).then(() => run(first));
}

/** the Me of the page registers here, so every `/me` read rebinds the queue */
api.onMe(setIdentity);
window.addEventListener("online", () => void run(true));

/** the first send of a finished lesson failed: keep it, tell the page it is not saved */
export async function keepUnsaved(lessonId: string, ownerTag: string | undefined, body: Parameters<typeof api.sendComplete>[1]): Promise<{ summary: LocalSummary; queued: boolean }> {
  const summary = localSummary(body);
  if (!ownerTag) return { summary, queued: false };
  await queue.enqueue({ lessonId, ownerTag, body, summary });
  // the lesson's owner is the current identity: make sure its tag counts as active even if `/me` has not been read since
  active = new Set([...active, ownerTag]);
  await run(false);
  return { summary, queued: true };
}

/**
 * One try for every pending result of the current identity, due or not, one at a time (each send has the 20 s timeout of the API client).
 * Called before a new lesson starts (a newer start closes the old lesson on the server) and before a log-in (signing in closes the active
 * lesson of a guest), so a result that can still be saved is saved first.
 */
export const flushPending = (): Promise<void> => run(true, true);

/** how many results of the current identity are not saved (waiting or failed) */
export const unsavedCount = (): number => items.filter((i) => i.status !== "discarded").length;

/** true when a failed send should be kept and retried (and the result shown as "not saved yet") */
export const isRetryable = (e: unknown): boolean => e instanceof api.ApiRequestError && classifyFailure(e.status, e.message).kind === "retry";

export const retryNow = async (lessonId: string): Promise<void> => {
  await queue.retryNow(lessonId);
  await run(true);
};
export const dismissItem = async (lessonId: string): Promise<void> => {
  await queue.dismiss(lessonId);
  await refresh();
};

/** the items of the current identity, kept up to date */
export function useQueueItems(): QueueItem[] {
  const [, setN] = useState(0);
  useEffect(() => {
    const l = () => setN((n) => n + 1);
    listeners.add(l);
    void refresh();
    return () => void listeners.delete(l);
  }, []);
  return items;
}
