import type { AcquisitionReport, AcquisitionRow, AttributionTouch } from "@typeguru/contracts";
import type { Store } from "./store.js";

/**
 * Acquisition (D139, migration 0025): where practising people came from and how far they got. The rows exist only while the person allows
 * statistics (the browser deletes them when the choice is turned off), and every statement below is a no-op without an `acq_attribution` row,
 * so a person who never sent a touch costs a primary-key lookup and nothing more. All inserts are `OR IGNORE` on (owner, milestone): idempotent.
 */

export const ACQ_EVENTS = ["landing_visit", "practice_started", "first_practice_completed", "practice_5min", "registration_completed", "return_day_1", "return_day_7"] as const;
export type AcqEvent = (typeof ACQ_EVENTS)[number];

/** Quora click ids are opaque url-safe tokens; anything else is dropped rather than stored */
const QCLID = /^[A-Za-z0-9_.~-]{4,200}$/;
const CONTROL = new RegExp("[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]", "g");
const SELF = "(direct)";

/** a short, printable value (UTM text is arbitrary input: capped, stripped of control characters, never interpreted) */
function text(value: string | undefined, max: number): string | null {
  const v = (value ?? "").replace(CONTROL, "").trim().slice(0, max);
  return v === "" ? null : v;
}

/** the referring page without its query and fragment, http(s) only, and never this site itself */
function referrerOf(value: string | undefined, ownHost: string): { page: string; host: string } | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.host === ownHost) return null;
    return { page: `${u.origin}${u.pathname}`.slice(0, 200), host: u.hostname.replace(/^www\./, "") };
  } catch {
    return null;
  }
}

export interface CleanTouch {
  source: string;
  medium: string;
  campaign: string;
  content: string | null;
  term: string | null;
  qclid: string | null;
  referrer: string | null;
  /** true when the arrival carried a click id, a UTM source or an outside referrer: only then does it replace the last touch */
  marked: boolean;
}

/** a touch as stored: the source is the UTM source, else "quora" for a Quora click, else the referring site, else "(direct)" */
export function cleanTouch(touch: AttributionTouch, ownHost: string): CleanTouch {
  const qclid = touch.qclid && QCLID.test(touch.qclid) ? touch.qclid : null;
  const utmSource = text(touch.utmSource, 100)?.toLowerCase() ?? null;
  const ref = referrerOf(touch.referrer, ownHost);
  return {
    source: utmSource ?? (qclid ? "quora" : (ref?.host ?? SELF)),
    medium: text(touch.utmMedium, 100)?.toLowerCase() ?? "",
    campaign: text(touch.utmCampaign, 150) ?? "",
    content: text(touch.utmContent, 150),
    term: text(touch.utmTerm, 150),
    qclid,
    referrer: ref?.page ?? null,
    marked: Boolean(qclid || utmSource || ref),
  };
}

const utcDay = (iso: string): string => iso.slice(0, 10);

/** the first touch is written once; the last touch only replaces itself when this arrival was marked; landing_visit once */
export function touchStatements(s: Store, owner: string, first: CleanTouch, last: CleanTouch | null, nowIso: string): D1PreparedStatement[] {
  const statements = [
    s.prepare(
      `INSERT OR IGNORE INTO acq_attribution(owner_id, first_at, first_source, first_medium, first_campaign, first_content, first_term, first_qclid, first_referrer)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
      owner, nowIso, first.source, first.medium, first.campaign, first.content, first.term, first.qclid, first.referrer,
    ),
  ];
  if (last?.marked) {
    statements.push(
      s.prepare(
        "UPDATE acq_attribution SET last_at = ?2, last_source = ?3, last_medium = ?4, last_campaign = ?5, last_qclid = ?6, last_referrer = ?7 WHERE owner_id = ?1",
        owner, nowIso, last.source, last.medium, last.campaign, last.qclid, last.referrer,
      ),
    );
  }
  statements.push(milestoneStatement(s, owner, "landing_visit", utcDay(nowIso), nowIso));
  return statements;
}

/** one milestone, once per owner, and only for an owner that is being measured */
export const milestoneStatement = (s: Store, owner: string, event: AcqEvent, day: string, nowIso: string): D1PreparedStatement =>
  s.prepare("INSERT OR IGNORE INTO acq_events(owner_id, event, day, at) SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM acq_attribution WHERE owner_id = ?1)", owner, event, day, nowIso);

/**
 * The milestones of a completed lesson, in the lesson's own batch (after the state was saved), as ONE statement that is skipped whole for a person
 * without a source row (the constant EXISTS is tested before the sub-query is opened): the first completed lesson, 5 minutes of active typing (the
 * sum over all layouts), and a return day. `localDay` is the owner's day: the first completed lesson is stored with it and the return days are
 * counted from it (day 1 = the next local day, day 7 = the seventh). The Quora conversion is queued by the statement BEFORE it, only while there is no
 * first_practice_completed row yet, so it exists at most once per person. Returns the statements and the position of the queueing one (-1 when the
 * integration is off). "First" is the owner's first completed lesson EVER (no other completed lesson exists): someone who practised before they were measured, or
 * whose first touch arrived late, never produces a first completion or a conversion.
 */
export function completionStatements(s: Store, owner: string, lessonId: string, nowIso: string, localDay: string, conversion: { eventId: string } | null): { statements: D1PreparedStatement[]; queueAt: number } {
  const statements: D1PreparedStatement[] = [];
  let queueAt = -1;
  if (conversion) {
    queueAt = 0;
    statements.push(
      s.prepare(
        `INSERT OR IGNORE INTO quora_conversions(owner_id, event_id, click_id, occurred_at, next_attempt_at, created_at)
         SELECT ?1, ?2, COALESCE(a.last_qclid, a.first_qclid), ?3, ?3, ?3 FROM acq_attribution a
         WHERE a.owner_id = ?1 AND COALESCE(a.last_qclid, a.first_qclid) IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM acq_events WHERE owner_id = ?1 AND event = 'first_practice_completed')
           AND NOT EXISTS (SELECT 1 FROM key_lessons WHERE owner_id = ?1 AND status = 'completed' AND id <> ?4)`,
        owner, conversion.eventId, nowIso, lessonId,
      ),
    );
  }
  statements.push(
    s.prepare(
      `INSERT OR IGNORE INTO acq_events(owner_id, event, day, at)
       SELECT ?1, m.event, m.day, ?3 FROM (
         SELECT 'first_practice_completed' AS event, ?2 AS day WHERE NOT EXISTS (SELECT 1 FROM key_lessons WHERE owner_id = ?1 AND status = 'completed' AND id <> ?5)
         UNION ALL SELECT 'practice_5min', ?4 WHERE (SELECT COALESCE(SUM(active_ms_total), 0) FROM owner_state WHERE owner_id = ?1) >= 300000
         UNION ALL SELECT 'return_day_' || d, ?2 FROM (SELECT CAST(ROUND(julianday(?2) - julianday(f.day)) AS INTEGER) AS d FROM acq_events f WHERE f.owner_id = ?1 AND f.event = 'first_practice_completed') WHERE d IN (1, 7)
       ) m WHERE EXISTS (SELECT 1 FROM acq_attribution WHERE owner_id = ?1)`,
      owner, localDay, nowIso, utcDay(nowIso), lessonId,
    ),
  );
  return { statements, queueAt };
}

/** the person turned statistics off: nothing about where they came from is kept, and a conversion that has not gone out yet never will */
export const forgetStatements = (s: Store, owner: string): D1PreparedStatement[] => [
  s.prepare("DELETE FROM acq_events WHERE owner_id = ?1", owner),
  s.prepare("DELETE FROM acq_attribution WHERE owner_id = ?1", owner),
  s.prepare("DELETE FROM quora_conversions WHERE owner_id = ?1 AND status = 'pending'", owner),
];

/**
 * A sign-in from a browser with a guest (proof: the guest cookie of the request, as for the merge): the guest's source and milestones become the
 * account's. An account that already has a first touch keeps it (the first source is never overwritten); milestones are unioned; a queued conversion
 * follows the person. A brand-new account (created in the last ten minutes) gets registration_completed. Idempotent: the guest's rows are gone after
 * the first run. `guest` may be null: only the registration check runs then.
 */
export function signInStatements(s: Store, guest: string | null, user: string, nowIso: string, registeredAfterIso: string): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  if (guest && guest !== user) {
    statements.push(
      s.prepare(
        `INSERT OR IGNORE INTO acq_attribution(owner_id, first_at, first_source, first_medium, first_campaign, first_content, first_term, first_qclid, first_referrer, last_at, last_source, last_medium, last_campaign, last_qclid, last_referrer)
         SELECT ?2, first_at, first_source, first_medium, first_campaign, first_content, first_term, first_qclid, first_referrer, last_at, last_source, last_medium, last_campaign, last_qclid, last_referrer FROM acq_attribution WHERE owner_id = ?1
           AND EXISTS (SELECT 1 FROM owners WHERE id = ?2 AND deleting_at IS NULL)`,
        guest, user,
      ),
      s.prepare("INSERT OR IGNORE INTO acq_events(owner_id, event, day, at) SELECT ?2, event, day, at FROM acq_events WHERE owner_id = ?1 AND EXISTS (SELECT 1 FROM acq_attribution WHERE owner_id = ?2)", guest, user),
      s.prepare("UPDATE OR IGNORE quora_conversions SET owner_id = ?2 WHERE owner_id = ?1 AND EXISTS (SELECT 1 FROM acq_attribution WHERE owner_id = ?2)", guest, user),
      s.prepare("DELETE FROM quora_conversions WHERE owner_id = ?1 AND status = 'pending' AND EXISTS (SELECT 1 FROM quora_conversions WHERE owner_id = ?2)", guest, user),
      s.prepare("DELETE FROM acq_events WHERE owner_id = ?1 AND EXISTS (SELECT 1 FROM acq_attribution WHERE owner_id = ?2)", guest, user),
      s.prepare("DELETE FROM acq_attribution WHERE owner_id = ?1 AND EXISTS (SELECT 1 FROM acq_attribution WHERE owner_id = ?2)", guest, user),
    );
  }
  statements.push(
    s.prepare(
      `INSERT OR IGNORE INTO acq_events(owner_id, event, day, at)
       SELECT ?1, 'registration_completed', substr(?2, 1, 10), ?2 WHERE EXISTS (SELECT 1 FROM acq_attribution WHERE owner_id = ?1)
         AND EXISTS (SELECT 1 FROM "user" WHERE id = ?1 AND createdAt >= ?3)`,
      user, nowIso, registeredAfterIso,
    ),
  );
  return statements;
}

/**
 * The daily sweep: click ids and referring pages are removed from first touches that are over 90 days old (a click id is an advertising identifier;
 * the row of a cleaned-up guest has no owner any more, but the id would stay). Only the band that crossed 90 days in the last 7 days is read, so a night
 * costs the rows of a week, not of the whole table; the source, medium and campaign stay for the report.
 */
export async function sweepAcquisition(s: Store, now: Date): Promise<number> {
  const old = new Date(now.getTime() - 90 * 86_400_000).toISOString();
  const from = new Date(now.getTime() - 97 * 86_400_000).toISOString();
  const [res] = await s.batch([
    s.prepare(
      `UPDATE acq_attribution SET first_qclid = NULL, last_qclid = NULL, first_referrer = NULL, last_referrer = NULL
       WHERE owner_id IN (SELECT owner_id FROM acq_attribution WHERE first_at >= ?1 AND first_at < ?2 AND (first_qclid IS NOT NULL OR last_qclid IS NOT NULL OR first_referrer IS NOT NULL OR last_referrer IS NOT NULL) LIMIT 1000)`,
      from, old,
    ),
  ]);
  return res!.meta.changes ?? 0;
}

/** an account's rows go with the account */
export const eraseAccountStatements = (s: Store, owner: string): D1PreparedStatement[] => [
  s.prepare("DELETE FROM acq_events WHERE owner_id = ?1", owner),
  s.prepare("DELETE FROM acq_attribution WHERE owner_id = ?1", owner),
  s.prepare("DELETE FROM quora_conversions WHERE owner_id = ?1", owner),
];

/** the admin report: cohorts by the day of the first touch, grouped by first source, medium and campaign */
export async function acquisitionReport(s: Store, from: string, to: string, quoraOn: boolean): Promise<AcquisitionReport> {
  const start = `${from}T00:00:00.000Z`;
  const end = new Date(Date.parse(`${to}T00:00:00.000Z`) + 86_400_000).toISOString();
  const [rows, quora] = await s.batch([
    s.prepare(
      `SELECT s AS source, m AS medium, c AS campaign, COUNT(*) AS visitors, SUM(st) AS started, SUM(fc) AS first_completed, SUM(m5) AS five_min, SUM(rg) AS registered, SUM(d1) AS day1, SUM(d7) AS day7 FROM (
         SELECT a.owner_id, a.first_source AS s, a.first_medium AS m, a.first_campaign AS c,
           COALESCE(MAX(e.event = 'practice_started'), 0) AS st, COALESCE(MAX(e.event = 'first_practice_completed'), 0) AS fc, COALESCE(MAX(e.event = 'practice_5min'), 0) AS m5,
           COALESCE(MAX(e.event = 'registration_completed'), 0) AS rg, COALESCE(MAX(e.event = 'return_day_1'), 0) AS d1, COALESCE(MAX(e.event = 'return_day_7'), 0) AS d7
         FROM acq_attribution a LEFT JOIN acq_events e ON e.owner_id = a.owner_id WHERE a.first_at >= ?1 AND a.first_at < ?2 GROUP BY a.owner_id)
       GROUP BY s, m, c ORDER BY visitors DESC, s, m, c LIMIT 300`,
      start, end,
    ),
    s.prepare("SELECT status, COUNT(*) AS n FROM quora_conversions WHERE created_at >= ?1 AND created_at < ?2 GROUP BY status", start, end),
  ]);
  const by = (status: string): number => Number(quora!.results.find((r) => r.status === status)?.n ?? 0);
  return {
    from,
    to,
    rows: rows!.results.map((r): AcquisitionRow => ({
      source: String(r.source), medium: String(r.medium), campaign: String(r.campaign), visitors: Number(r.visitors), started: Number(r.started), firstCompleted: Number(r.first_completed),
      fiveMinutes: Number(r.five_min), registered: Number(r.registered), day1: Number(r.day1), day7: Number(r.day7),
    })),
    quora: { enabled: quoraOn, pending: by("pending"), sent: by("sent"), failed: by("failed") },
  };
}

/** an administrator is an account with the role 'admin' (user_roles, written by hand, migration 0007) */
export async function isAdmin(s: Store, userId: string): Promise<boolean> {
  return (await s.prepare("SELECT 1 AS yes FROM user_roles WHERE user_id = ?1 AND role = 'admin'", userId).first()) !== null;
}
