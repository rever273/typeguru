import type { AttributionRequest, AttributionTouch } from "@typeguru/contracts";
import { readChoice } from "./analytics";

/**
 * Where this visitor came from (D139): the Quora click id, the UTM parameters and the referring page of the first visit are kept in this browser,
 * and sent to our own server once, together with the latest arrival that came through a link. Nothing goes to Quora from the browser: the server
 * reports the one conversion itself, and only for someone who arrived with a click id. Off for a visitor who turned statistics off (or sends Global
 * Privacy Control): nothing is stored or sent, and turning them off deletes what the server holds.
 */
const STORAGE_KEY = "tg_attribution";

interface Stored {
  first: AttributionTouch;
  /** the server has the first touch */
  sent: boolean;
  /** the last marked arrival the server was told about (so a reload does not repeat it) */
  lastSig: string;
}

const PARAMS = { qclid: "qclid", utmSource: "utm_source", utmMedium: "utm_medium", utmCampaign: "utm_campaign", utmContent: "utm_content", utmTerm: "utm_term" } as const;

/** what a page address and the referrer say; the referrer is the outside page without its query and fragment, never this site */
export function readTouch(search: string, referrer: string, ownHost: string): AttributionTouch {
  const params = new URLSearchParams(search);
  const touch: AttributionTouch = {};
  for (const [key, name] of Object.entries(PARAMS) as Array<[keyof typeof PARAMS, string]>) {
    const value = params.get(name)?.trim();
    if (value) touch[key] = value.slice(0, 150);
  }
  try {
    const url = new URL(referrer);
    if ((url.protocol === "https:" || url.protocol === "http:") && url.host !== ownHost) touch.referrer = `${url.origin}${url.pathname}`.slice(0, 300);
  } catch {
    /* no referrer */
  }
  return touch;
}

/** a click id, a campaign source or an outside referrer: the arrival came through a link someone placed */
export const isMarked = (t: AttributionTouch): boolean => Boolean(t.qclid || t.utmSource || t.referrer);

const signature = (t: AttributionTouch): string => JSON.stringify([t.qclid, t.utmSource, t.utmMedium, t.utmCampaign, t.utmContent, t.utmTerm, t.referrer]);

function load(): Stored | null {
  try {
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
/** the first touch of this browser, when the browser has it but the server does not (a failed request is simply tried again at the next call) */
let memory: Stored | null = null;

async function post(body: AttributionRequest): Promise<boolean> {
  try {
    const res = await fetch("/api/v1/attribution", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin", keepalive: true, signal: AbortSignal.timeout(5000) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Called when a page loads. The first visit is remembered; a visit that came through a link (or the first visit, if it did) is sent now. A visitor
 * who arrived with nothing (typed the address, a bookmark) is sent at the first lesson instead (`sendFirstTouch`), so bots that only open the home
 * page cost the server nothing.
 */
export function captureLanding(search = window.location.search, referrer = document.referrer, ownHost = window.location.host): Promise<void> {
  if (readChoice() === "denied") {
    // a browser that says no (also Global Privacy Control) holds nothing: what an earlier visit left here and on the server goes
    if (load() || memory) void forgetAttribution();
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

async function send(stored: Stored, last: AttributionTouch | undefined): Promise<void> {
  if (!(await post({ first: stored.first, ...(last ? { last } : {}) }))) return;
  // a "no" given while the request was on its way: nothing is written back
  if (readChoice() === "denied") return;
  stored.sent = true;
  if (last) stored.lastSig = signature(last);
  save(stored);
}

/** before the first lesson: the server must know where this person came from before it counts "practice started" (waits at most two seconds, never fails) */
export async function sendFirstTouch(): Promise<void> {
  if (readChoice() === "denied") return;
  const stored = load() ?? memory;
  if (stored?.sent) return;
  if (!stored) await captureLanding();
  const pending = load() ?? memory;
  if (!pending || pending.sent) return;
  await Promise.race([inFlight ?? send(pending, isMarked(pending.first) ? pending.first : undefined), new Promise<void>((resolve) => setTimeout(resolve, 2000))]).catch(() => undefined);
}

/** the visitor turned statistics off: what this browser kept and what the server holds about where they came from is deleted */
export async function forgetAttribution(): Promise<void> {
  memory = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* nothing kept */
  }
  // a send still on its way is awaited first, so the deletion cannot be overtaken by it
  await inFlight?.catch(() => undefined);
  await fetch("/api/v1/attribution", { method: "DELETE", credentials: "same-origin", keepalive: true, signal: AbortSignal.timeout(5000) }).catch(() => undefined);
}
