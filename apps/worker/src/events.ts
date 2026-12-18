import type { Arrival } from "@typeguru/contracts";
import type { Context } from "hono";
import type { Env } from "./env.js";
import type { AppEnv } from "./types.js";
import type { Store } from "./store.js";

/**
 * Events for an optional outside service (D204), bound as EVENTS (a service binding; typeguru.org binds a private Worker of its own). Without
 * the binding nothing here writes or sends anything.
 *
 * Only an owner in `tracked_owners` produces events: one whose arrival was accepted while statistics were allowed. The events are written into
 * `event_outbox` in the same batch as what they describe, and delivered in order afterwards (`deliverEvents`, after the response and every
 * minute); a row leaves the outbox only when the service accepted it. Turning statistics off and deleting the account drop the owner's
 * undelivered events and queue one event that says so, which the service must honour for everything older.
 */
export type EventKind = "arrival" | "practice_started" | "lesson_completed" | "signed_in" | "forget" | "erase";

/** what the service receives: an array of these, oldest first */
export interface OutboxEvent {
  id: number;
  kind: EventKind;
  owner: string;
  at: string;
  body: Record<string, unknown>;
}

export const eventsOn = (env: Pick<Env, "EVENTS">): boolean => Boolean(env.EVENTS);

const TRACKED = "EXISTS (SELECT 1 FROM tracked_owners WHERE owner_id = ?1)";

/** an arrival (the first one this browser saw, and the latest one that came through a link): the owner is tracked from now on */
export function arrivalStatements(s: Store, owner: string, arrival: Arrival, host: string, nowIso: string): D1PreparedStatement[] {
  return [
    s.prepare("INSERT OR IGNORE INTO tracked_owners(owner_id, since) VALUES (?1, ?2)", owner, nowIso),
    s.prepare(
      "INSERT INTO event_outbox(kind, owner_id, body, created_at, next_at) VALUES ('arrival', ?1, ?2, ?3, ?3)",
      owner, JSON.stringify({ ...arrival, host }), nowIso,
    ),
  ];
}

/** a lesson was started (skipped whole for an owner that is not tracked) */
export const practiceStartedStatement = (s: Store, owner: string, lessonId: string, nowIso: string): D1PreparedStatement =>
  s.prepare(
    `INSERT INTO event_outbox(kind, owner_id, body, created_at, next_at) SELECT 'practice_started', ?1, json_object('lessonId', ?2), ?3, ?3 WHERE ${TRACKED}`,
    owner, lessonId, nowIso,
  );

/**
 * A lesson was completed, written after the lesson and the state were saved in the same batch: the owner's local day, whether it is the owner's
 * first completed lesson ever, and the active typing time over all layouts so far.
 */
export const lessonCompletedStatement = (s: Store, owner: string, lessonId: string, localDay: string, nowIso: string): D1PreparedStatement =>
  s.prepare(
    `INSERT INTO event_outbox(kind, owner_id, body, created_at, next_at)
     SELECT 'lesson_completed', ?1, json_object('lessonId', ?2, 'localDay', ?3,
       'firstEver', json(CASE WHEN EXISTS (SELECT 1 FROM key_lessons WHERE owner_id = ?1 AND status = 'completed' AND id <> ?2) THEN 'false' ELSE 'true' END),
       'activeMs', (SELECT COALESCE(SUM(active_ms_total), 0) FROM owner_state WHERE owner_id = ?1)), ?4, ?4
     WHERE ${TRACKED}`,
    owner, lessonId, localDay, nowIso,
  );

/**
 * A sign-in from a browser whose guest (proved by its cookie, as for the merge) or account is tracked: the event names both, and whether the
 * account is new (created after `registeredAfterIso`); the guest's tracking moves to the account. Idempotent. `guest` may be null.
 */
export function signedInStatements(s: Store, guest: string | null, user: string, nowIso: string, registeredAfterIso: string): D1PreparedStatement[] {
  const other = guest && guest !== user ? guest : null;
  const statements = [
    s.prepare(
      `INSERT INTO event_outbox(kind, owner_id, body, created_at, next_at)
       SELECT 'signed_in', ?1, json_object('guest', ?2, 'registered', json(CASE WHEN EXISTS (SELECT 1 FROM "user" WHERE id = ?1 AND createdAt >= ?4) THEN 'true' ELSE 'false' END)), ?3, ?3
       WHERE EXISTS (SELECT 1 FROM tracked_owners WHERE owner_id IN (?1, ?2))`,
      user, other, nowIso, registeredAfterIso,
    ),
  ];
  if (other) {
    statements.push(
      s.prepare(
        `INSERT OR IGNORE INTO tracked_owners(owner_id, since) SELECT ?2, since FROM tracked_owners WHERE owner_id = ?1
           AND EXISTS (SELECT 1 FROM owners WHERE id = ?2 AND deleting_at IS NULL)`,
        other, user,
      ),
      s.prepare("DELETE FROM tracked_owners WHERE owner_id = ?1 AND EXISTS (SELECT 1 FROM tracked_owners WHERE owner_id = ?2)", other, user),
      // the guest's undelivered events follow the person (they keep their order: all are older than the signed_in event), so a later
      // forget or erase of the account drops them too
      s.prepare("UPDATE event_outbox SET owner_id = ?2 WHERE owner_id = ?1", other, user),
    );
  }
  return statements;
}

/**
 * Statistics turned off (`forget`) or the account deleted (`erase`): one event says so (sent even when the owner is no longer tracked, so
 * nothing the service holds outlives the choice), naming the guests whose sign-in into this owner was not delivered yet (the service may
 * hold their rows under the guest id); then the owner's other undelivered events go and the owner is not tracked any more.
 */
export const goneStatements = (s: Store, owner: string, kind: "forget" | "erase", nowIso: string): D1PreparedStatement[] => [
  s.prepare(
    `INSERT INTO event_outbox(kind, owner_id, body, created_at, next_at)
     VALUES (?2, ?1, json_object('guests', (SELECT json_group_array(g) FROM (SELECT DISTINCT json_extract(body, '$.guest') AS g FROM event_outbox
       WHERE owner_id = ?1 AND kind = 'signed_in' AND json_extract(body, '$.guest') IS NOT NULL))), ?3, ?3)`,
    owner, kind, nowIso,
  ),
  s.prepare("DELETE FROM event_outbox WHERE owner_id = ?1 AND kind NOT IN ('forget', 'erase')", owner),
  s.prepare("DELETE FROM tracked_owners WHERE owner_id = ?1", owner),
];

/**
 * The site's own acquisition tables of D139 (no longer written; a later migration drops them after their rows were copied to the service):
 * until then statistics-off and account deletion still clear an owner's rows there, with or without a service.
 */
export const legacyAcquisitionStatements = (s: Store, owner: string, kind: "forget" | "erase"): D1PreparedStatement[] => [
  s.prepare("DELETE FROM acq_events WHERE owner_id = ?1", owner),
  s.prepare("DELETE FROM acq_attribution WHERE owner_id = ?1", owner),
  kind === "erase" ? s.prepare("DELETE FROM quora_conversions WHERE owner_id = ?1", owner) : s.prepare("DELETE FROM quora_conversions WHERE owner_id = ?1 AND status = 'pending'", owner),
];

/** events per delivery, and how long a claimed batch is left alone by other deliveries */
const BATCH = 100;
const LEASE_MS = 2 * 60_000;
/** minutes to wait after the Nth failed delivery (then once an hour) */
const BACKOFF_MINUTES = [1, 5, 15, 30, 60];
/** an event the service has not accepted for a week is dropped (the cron), so one bad row cannot hold an owner's events for ever */
const GIVE_UP_MS = 7 * 86_400_000;

/**
 * Sends the due events and deletes the ones the service accepted. Per owner the order holds: a row is not claimed while an older row of
 * the same owner waits (backing off, or claimed by another delivery), and a batch is sent oldest first. The batch is claimed first (its rows
 * are moved past a lease), so two deliveries never send the same row at once; the service must still accept a repeated event (an answer that
 * was lost). Returns the number of events delivered.
 */
export async function deliverEvents(env: Pick<Env, "EVENTS">, s: Store, now: Date): Promise<number> {
  const service = env.EVENTS;
  if (!service) return 0;
  const nowIso = now.toISOString();
  const [claim] = await s.batch([
    s.prepare(
      `UPDATE event_outbox SET next_at = ?2, attempts = attempts + 1
       WHERE id IN (SELECT o.id FROM event_outbox o WHERE o.next_at <= ?1
         AND NOT EXISTS (SELECT 1 FROM event_outbox p WHERE p.owner_id = o.owner_id AND p.id < o.id AND p.next_at > ?1) ORDER BY o.id LIMIT ?3)
       RETURNING id, kind, owner_id, body, created_at, attempts`,
      nowIso, new Date(now.getTime() + LEASE_MS).toISOString(), BATCH,
    ),
  ]);
  const rows = claim!.results as Array<{ id: number; kind: EventKind; owner_id: string; body: string; created_at: string; attempts: number }>;
  if (!rows.length) return 0;
  rows.sort((a, b) => a.id - b.id);
  const events: OutboxEvent[] = rows.map((r) => ({ id: r.id, kind: r.kind, owner: r.owner_id, at: r.created_at, body: JSON.parse(r.body) as Record<string, unknown> }));
  let ok = false;
  try {
    const res = await service.fetch("https://events.internal/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(events) });
    await res.body?.cancel().catch(() => undefined);
    ok = res.ok;
  } catch {
    ok = false;
  }
  const ids = JSON.stringify(rows.map((r) => r.id));
  if (ok) {
    await s.batch([s.prepare("DELETE FROM event_outbox WHERE id IN (SELECT value FROM json_each(?1))", ids)]);
    return rows.length;
  }
  const tries = Math.max(...rows.map((r) => r.attempts));
  const wait = BACKOFF_MINUTES[Math.min(tries, BACKOFF_MINUTES.length) - 1]!;
  await s.batch([s.prepare("UPDATE event_outbox SET next_at = ?2 WHERE id IN (SELECT value FROM json_each(?1))", ids, new Date(now.getTime() + wait * 60_000).toISOString())]);
  console.warn(JSON.stringify({ events: "delivery failed", count: rows.length, tries }));
  return 0;
}

/** the cron: events older than a week are given up (one warning line with their number) */
export async function dropStaleEvents(s: Store, now: Date): Promise<number> {
  const [res] = await s.batch([s.prepare("DELETE FROM event_outbox WHERE created_at < ?1", new Date(now.getTime() - GIVE_UP_MS).toISOString())]);
  const n = res!.meta.changes ?? 0;
  if (n) console.warn(JSON.stringify({ events: "given up", count: n }));
  return n;
}

/** delivers after the response (waitUntil); without an execution context (the tests call the app directly) it waits here */
export async function deliverAfter(c: Context<AppEnv>): Promise<void> {
  if (!eventsOn(c.env)) return;
  const task = deliverEvents(c.env, c.get("store"), c.get("deps").now()).then(() => undefined, () => undefined);
  try {
    c.executionCtx.waitUntil(task);
  } catch {
    await task;
  }
}
