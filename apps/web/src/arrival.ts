import type { Arrival, ArrivalTouch } from "@typeguru/contracts";
import { readChoice } from "./analytics";

/**
 * How this visitor reached the site (D204): the query string and the referring page of the first visit are kept in this browser, and sent to our
 * own server once, together with the latest arrival that came through a link. Off for a visitor who turned statistics off (or sends Global
 * Privacy Control): nothing is stored or sent, and turning them off deletes what the server holds.
 */
const STORAGE_KEY = "tg_arrival";
/** the key of the format before D204, removed when found */
const OLD_KEY = "tg_attribution";

interface Stored {
  first: ArrivalTouch;
  /** the server has the first arrival */
  sent: boolean;
  /** the last arrival through a link the server was told about (so a reload does not repeat it) */
  lastSig: string;
}

/** what a page address and the referrer say; the referrer is the outside page without its query and fragment, never this site */
export function readTouch(search: string, referrer: string, ownHost: string): ArrivalTouch {
  const touch: ArrivalTouch = {};
  const query = search.replace(/^\?/, "").trim();
  if (query) touch.query = query.slice(0, 500);
  try {
    const url = new URL(referrer);
    if ((url.protocol === "https:" || url.protocol === "http:") && url.host !== ownHost) touch.referrer = `${url.origin}${url.pathname}`.slice(0, 300);
  } catch {
    /* no referrer */
  }
  return touch;
}

/** a query string or an outside referrer: the arrival came through a link someone placed */
export const isMarked = (t: ArrivalTouch): boolean => Boolean(t.query || t.referrer);

const signature = (t: ArrivalTouch): string => JSON.stringify([t.query, t.referrer]);

function load(): Stored | null {
  try {
    localStorage.removeItem(OLD_KEY);
    const raw = localStorage.getItem(STORAGE_KEY);
    const v = raw ? (JSON.parse(raw) as Stored) : null;
    return v && typeof v === "object" && v.first && typeof v.first === "object" ? v : null;
  } catch {
    return null;
  }
}

function save(stored: Stored): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    /* storage unavailable: the arrival is sent from memory this once */
  }
}

let inFlight: Promise<void> | null = null;
/** gives up the request on its way */
let cancel: (() => void) | null = null;
/** the first touch of this browser, when the browser has it but the server does not (a failed request is simply tried again at the next call) */
let memory: Stored | null = null;

async function post(body: Arrival): Promise<boolean> {
  const stop = new AbortController();
  cancel = () => stop.abort();
  const timer = setTimeout(cancel, 5000);
  try {
    const res = await fetch("/api/v1/arrival", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", keepalive: true, signal: stop.signal });
    // an answer left unread keeps its request open until the time limit above
    await res.text();
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** before a request that may create a guest: after two seconds the arrival is given up, so its late cookie cannot replace that guest */
export async function arrivalSettled(): Promise<void> {
  if (!inFlight) return;
  const timer = setTimeout(() => cancel?.(), 2000);
  await inFlight.catch(() => undefined);
  clearTimeout(timer);
}

/**
 * Called when a page loads. The first visit is remembered; a visit that came through a link (or the first visit, if it did) is sent now. A visitor
 * who arrived with nothing (typed the address, a bookmark) is sent at the first lesson instead (`sendFirstArrival`), so bots that only open the home
 * page cost the server nothing.
 */
export function captureArrival(search = window.location.search, referrer = document.referrer, ownHost = window.location.host): Promise<void> {
  if (readChoice() === "denied") {
    // a browser that says no (also Global Privacy Control) holds nothing: what an earlier visit left here and on the server goes
    if (load() || memory) void forgetArrival();
    return Promise.resolve();
  }
  const touch = readTouch(search, referrer, ownHost);
  const marked = isMarked(touch);
  let stored = load() ?? memory;
  if (!stored) {
    stored = { first: touch, sent: false, lastSig: "" };
    save(stored);
  }
  memory = stored;
  const kept = stored;
  if (!kept.sent ? !(marked || isMarked(kept.first)) : !marked || signature(touch) === kept.lastSig) return Promise.resolve();
  return (inFlight ??= send(kept, marked ? touch : undefined).finally(() => {
    inFlight = null;
  }));
}

async function send(stored: Stored, last: ArrivalTouch | undefined): Promise<void> {
  if (!(await post({ first: stored.first, ...(last ? { last } : {}) }))) return;
  // a "no" given while the request was on its way: nothing is written back
  if (readChoice() === "denied") return;
  stored.sent = true;
  if (last) stored.lastSig = signature(last);
  save(stored);
}

/** before the first lesson: the server must know how this person arrived before the lesson starts (gives it up after two seconds, never fails) */
export async function sendFirstArrival(): Promise<void> {
  if (readChoice() === "denied") return;
  const stored = load() ?? memory;
  if (stored?.sent) return;
  if (!stored) await captureArrival();
  const pending = load() ?? memory;
  if (!pending || pending.sent) return;
  inFlight ??= send(pending, isMarked(pending.first) ? pending.first : undefined).finally(() => {
    inFlight = null;
  });
  await arrivalSettled();
}

/** the visitor turned statistics off: what this browser kept and what the server holds about how they arrived is deleted */
export async function forgetArrival(): Promise<void> {
  memory = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* nothing kept */
  }
  // a send still on its way is awaited first, so the deletion cannot be overtaken by it
  await inFlight?.catch(() => undefined);
  await fetch("/api/v1/arrival", { method: "DELETE", credentials: "same-origin", keepalive: true, signal: AbortSignal.timeout(5000) }).catch(() => undefined);
}
