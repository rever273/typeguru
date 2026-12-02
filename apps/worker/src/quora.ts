import type { Env } from "./env.js";
import { Store } from "./store.js";

/**
 * The Quora Conversion API (docs/quora-ads.md, D139). One conversion per person: the first completed lesson of someone who arrived with a Quora
 * click id. The row of `quora_conversions` is the queue and the memory of what was sent, so a conversion is never sent twice (the event id is
 * the same on every retry, and a row that is 'sent' is never claimed again). Nothing here can stop a lesson: it runs after the lesson was saved,
 * inside `waitUntil`, and every failure only leaves the row for the daily retry.
 *
 * Sent: the account id, the event name, our event id, the time and the click id. Never the typed text, keystrokes, e-mail, IP or user agent.
 */
export const QUORA_ENDPOINT = "https://api.quora.com/ads/v0/conversion";
/** Quora's PixelCategory for "a person did the thing we want" (the other names are shop events); first_practice_completed is a lead */
export const QUORA_EVENT_NAME = "GenerateLead";
/** tries in total, and the time after which a conversion is given up (Quora would not credit a very old click anyway) */
export const QUORA_MAX_ATTEMPTS = 6;
const GIVE_UP_MS = 7 * 86_400_000;
/** minutes to wait after the Nth failed try (the daily Cron Trigger is the one that retries, so these are lower bounds) */
const BACKOFF_MINUTES = [5, 30, 120, 360, 720];
/** pauses between the tries made in the request that found the conversion (the lesson was saved and answered long before) */
export const QUORA_REQUEST_DELAYS_MS = [1500, 4000];
const REQUEST_TIMEOUT_MS = 5000;
/** a claimed row is not claimed again for this long, whatever happens to the claimer */
const LEASE_MS = 10 * 60_000;

/** the integration is on only with both secrets and without the switch set to "0" */
export const quoraEnabled = (env: Pick<Env, "QUORA_CONVERSION_API_TOKEN" | "QUORA_ACCOUNT_ID" | "QUORA_CONVERSIONS">): boolean =>
  Boolean(env.QUORA_CONVERSION_API_TOKEN) && Number.isSafeInteger(Number(env.QUORA_ACCOUNT_ID)) && Number(env.QUORA_ACCOUNT_ID) > 0 && env.QUORA_CONVERSIONS !== "0";

interface Claimed {
  event_id: string;
  click_id: string;
  occurred_at: string;
  attempts: number;
  created_at: string;
}

type Outcome = "sent" | "retry" | "drop";

async function post(env: Env, fetchFn: typeof fetch, row: Claimed): Promise<{ outcome: Outcome; http: number }> {
  const body = {
    account_id: Number(env.QUORA_ACCOUNT_ID),
    conversion: { event_name: QUORA_EVENT_NAME, event_id: row.event_id, timestamp: Date.parse(row.occurred_at) * 1000, click_id: row.click_id },
    user: {},
    // Quora answers 400 "device: Field required" without it (checked against the live API on 2026-12-02); empty on purpose: no user agent, language or device id
    device: {},
  };
  try {
    const res = await fetchFn(QUORA_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.QUORA_CONVERSION_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    // the answer is not read: only its status matters, and nothing in it is stored or logged
    await res.body?.cancel().catch(() => undefined);
    if (res.status >= 200 && res.status < 300) return { outcome: "sent", http: res.status };
    // a busy or failing service, and a refused token (the owner may fix the secret within the week): try again later
    if (res.status === 408 || res.status === 429 || res.status >= 500 || res.status === 401 || res.status === 403) return { outcome: "retry", http: res.status };
    return { outcome: "drop", http: res.status };
  } catch {
    return { outcome: "retry", http: 0 };
  }
}

const sleep = (ms: number): Promise<void> => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

/**
 * Sends the conversion of one owner if it is due: claim (atomic, with a lease), try, then record the result. `delaysMs` are the pauses between
 * further tries inside this call (none for the daily retry). Returns the final state of the row, or null when it was not due or not pending.
 */
export async function deliverConversion(env: Env, store: Store, fetchFn: typeof fetch, owner: string, now: () => Date, delaysMs: readonly number[] = []): Promise<"sent" | "pending" | "failed" | null> {
  if (!quoraEnabled(env)) return null;
  const nowIso = now().toISOString();
  const lease = new Date(now().getTime() + LEASE_MS).toISOString();
  const [claim] = await store.batch([
    store.prepare(
      "UPDATE quora_conversions SET attempts = attempts + 1, next_attempt_at = ?2 WHERE owner_id = ?1 AND status = 'pending' AND next_attempt_at <= ?3 RETURNING event_id, click_id, occurred_at, attempts, created_at",
      owner,
      lease,
      nowIso,
    ),
  ]);
  const row = claim!.results[0] as unknown as Claimed | undefined;
  if (!row) return null;
  let tries = 1;
  let result = await post(env, fetchFn, row);
  for (const delay of delaysMs) {
    if (result.outcome !== "retry") break;
    await sleep(delay);
    tries++;
    result = await post(env, fetchFn, row);
  }
  const attempts = row.attempts + tries - 1;
  const finishedAt = now().toISOString();
  const aged = now().getTime() - Date.parse(row.created_at) > GIVE_UP_MS;
  const status = result.outcome === "sent" ? "sent" : result.outcome === "drop" || attempts >= QUORA_MAX_ATTEMPTS || aged ? "failed" : "pending";
  const wait = new Date(now().getTime() + (BACKOFF_MINUTES[Math.min(attempts, BACKOFF_MINUTES.length) - 1] ?? 720) * 60_000).toISOString();
  await store.batch([
    store.prepare(
      "UPDATE quora_conversions SET status = ?2, attempts = ?3, last_http = ?4, next_attempt_at = ?5, finished_at = ?6 WHERE event_id = ?1 AND status = 'pending'",
      row.event_id,
      status,
      attempts,
      result.http,
      status === "pending" ? wait : finishedAt,
      status === "pending" ? null : finishedAt,
    ),
  ]);
  // one line, and only when something went wrong: no ids, no click id, never the token
  if (status !== "sent") console.warn(JSON.stringify({ quora: status === "failed" ? "gave-up" : "will-retry", http: result.http, attempts }));
  return status;
}

/** the daily retry (Cron Trigger): due conversions, a few per run, then the sweep of finished and expired rows */
export async function runQuoraRetries(env: Env, fetchFn: typeof fetch, now: Date, limit = 20): Promise<{ tried: number }> {
  const store = new Store(env.DB, env);
  const nowIso = now.toISOString();
  let tried = 0;
  if (quoraEnabled(env)) {
    const [due] = await store.batch([store.prepare("SELECT owner_id FROM quora_conversions WHERE status = 'pending' AND next_attempt_at <= ?1 ORDER BY next_attempt_at LIMIT ?2", nowIso, limit)]);
    for (const r of due!.results) {
      await deliverConversion(env, store, fetchFn, String(r.owner_id), () => now);
      tried++;
    }
  }
  await store.batch([
    // a conversion that could not be sent for a week is dropped; the finished ones are forgotten after 90 days (the click id goes with them)
    store.prepare("UPDATE quora_conversions SET status = 'failed', finished_at = ?1 WHERE status = 'pending' AND created_at < ?2", nowIso, new Date(now.getTime() - GIVE_UP_MS).toISOString()),
    store.prepare("DELETE FROM quora_conversions WHERE owner_id IN (SELECT owner_id FROM quora_conversions WHERE status <> 'pending' AND finished_at < ?1 LIMIT 200)", new Date(now.getTime() - 90 * 86_400_000).toISOString()),
  ]);
  return { tried };
}
