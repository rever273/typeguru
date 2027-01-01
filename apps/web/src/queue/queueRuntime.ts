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
/** `/me` has answered since the page loaded and since somebody else last came: `active` says who is here */
let known = false;
let timer: number | undefined;
let items: QueueItem[] = [];
const listeners = new Set<() => void>();

const tell = (): void => listeners.forEach((l) => l());

async function refresh(): Promise<void> {
  items = await queue.visible(active);
  tell();
}

/** the tags of those who were here before somebody else came: a lesson of theirs that fails late does not bind the queue to them again */
let left: ReadonlySet<string> = new Set();

/** a result goes only while its owner is here: otherwise, and when somebody else comes during the request, it counts as not reached */
const send = async (item: QueueItem) => {
  const at = api.personCount();
  const later = () => new api.ApiRequestError("NETWORK", "", 0);
  if (!active.has(item.ownerTag)) throw later();
  return api.sendComplete(item.lessonId, item.body).catch((e: unknown) => {
    throw at === api.personCount() ? e : later();
  });
};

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
  known = true;
  void queue.prune(active).then(() => run(first));
}

/** the Me of the page registers here, so every `/me` read rebinds the queue */
api.onMe(setIdentity);
window.addEventListener("online", () => void run(true));
// somebody else is here now (a log-in, a log-out): nobody until `/me` has answered, so a kept result is not sent without its owner's session
window.addEventListener("tg:auth", (e) => {
  if (!(e as CustomEvent<{ other: boolean }>).detail.other) return;
  known = false;
  left = new Set([...left, ...active]);
  active = new Set();
  void refresh();
});

/** the first send of a finished lesson failed: keep it, tell the page it is not saved */
export async function keepUnsaved(lessonId: string, ownerTag: string | undefined, body: Parameters<typeof api.sendComplete>[1]): Promise<{ summary: LocalSummary; queued: boolean }> {
  const summary = localSummary(body);
  if (!ownerTag) return { summary, queued: false };
  await queue.enqueue({ lessonId, ownerTag, body, summary });
  // the lesson's owner is the current identity: make sure its tag counts as active even if `/me` has not been read since
  if (!left.has(ownerTag)) active = new Set([...active, ownerTag]);
  await run(false);
  return { summary, queued: true };
}

/**
 * One try for every pending result of the current identity, due or not, one at a time (each send has the 20 s timeout of the API client).
 * Called before a new lesson starts (a newer start closes the old lesson on the server) and before a log-in (signing in closes the active
 * lesson of a guest), so a result that can still be saved is saved first. While the identity is not known yet (just after a reload) and a
 * result is kept, `/me` is waited for.
 */
export const flushPending = async (): Promise<void> => {
  // asked at once, so the header's own question is shared; waited for only when something is kept
  const me = known ? null : api.fetchMe().catch(() => undefined);
  if (me && (await queue.waiting())) await me;
  await run(true, true);
};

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
