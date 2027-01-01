import { hmacHex, sha256Hex } from "./guest.js";
import type { Store } from "./store.js";

/**
 * Fixed-window rate limits kept in D1 (table rate_limits). One atomic upsert per check (1 row written), so a refused request costs the
 * same as an allowed one. The key is the HMAC-SHA256 of "scope|value" under the server secret (an e-mail address or IP is never stored, and
 * a copy of the table cannot be checked against a list of known addresses); a row disappears after its window. The IP is used for limits
 * only, never as an identity.
 */
export interface Limit {
  scope: string;
  max: number;
  windowSeconds: number;
}

/** the limits of the anti-abuse rules (SPEC 6.3, D24) */
export const LIMITS = {
  /** a new e-mail code: one per 60 seconds and five per hour for an address */
  otpResend: { scope: "otp-resend", max: 1, windowSeconds: 60 },
  otpPerEmail: { scope: "otp-email", max: 5, windowSeconds: 3600 },
  /** per IP (a school or office shares one): codes sent, and wrong-code attempts */
  otpPerIp: { scope: "otp-ip", max: 20, windowSeconds: 3600 },
  signInPerIp: { scope: "signin-ip", max: 30, windowSeconds: 600 },
  /** wrong guesses at one address's code, beyond the five per code the library enforces */
  verifyPerEmail: { scope: "verify-email", max: 20, windowSeconds: 3600 },
  avatarPerAccount: { scope: "avatar-account", max: 20, windowSeconds: 3600 },
  /** anonymous POST /keys/start creates an owner row: new guests per IP */
  newGuestPerIp: { scope: "guest-ip", max: 60, windowSeconds: 3600 },
  /** chat (TG_007): socket attempts and history pages per IP (a school shares one) */
  chatConnectPerIp: { scope: "chat-ws-ip", max: 40, windowSeconds: 600 },
  chatHistoryPerIp: { scope: "chat-hist-ip", max: 120, windowSeconds: 600 },
  /** TypeWorld paid changes per account, refused ones included (the trigger separately allows 8 successful changes per 2 seconds) */
  worldBuildCelebration: { scope: "world-build-celebration", max: 4, windowSeconds: 60 },
  worldGuestPerIp: { scope: "world-guest-ip", max: 45, windowSeconds: 3600 },
  worldPerAccount: { scope: "world-account", max: 600, windowSeconds: 300 },
  /** TypeWorld "who built this" lookups per IP (the page asks for the block under the cursor, once per block, after a pause) */
  worldInfoPerIp: { scope: "world-info-ip", max: 900, windowSeconds: 600 },
  /** D196: name board texts written, changed or erased per account (refused ones included) */
  worldSignPerAccount: { scope: "world-sign-account", max: 20, windowSeconds: 3600 },
  /** TG_013 stage 8: "While you were away" reads per IP (up to ~6,000 rows each; a page asks at most once, after a day away) */
  worldRecapPerIp: { scope: "world-recap-ip", max: 6, windowSeconds: 600 },
  /** D211: the list of the community idea's missing cells (cached by the idea's version; a page asks every two minutes while it is open and visible) */
  communityCellsPerIp: { scope: "community-cells-ip", max: 600, windowSeconds: 600 },
  /** TypeWorld chunk snapshots per IP (up to 64 chunks each; a page keeps what it read, so it asks only for new ground) */
  worldChunksPerIp: { scope: "world-chunks-ip", max: 600, windowSeconds: 600 },
  /** TypeWorld tiles read from the database per IP (4×4 chunks each; tiles found in the cache are not counted) */
  worldTilesPerIp: { scope: "world-tiles-ip", max: 2400, windowSeconds: 600 },
  /** D157: lag reports per IP (a person presses the button when the world is slow; a few are plenty) */
  worldReportPerIp: { scope: "world-report-ip", max: 3, windowSeconds: 600 },
  /** TypeWorld guests: home visits reported by a page for its own walker, per owner (a walker meets a few homes an hour; one counts per home a day) */
  worldVisitPerOwner: { scope: "world-visit", max: 60, windowSeconds: 3600 },
  /** D226: a person's own lost blocks asked for and put back (a page asks once when it opens) */
  worldLostPerOwner: { scope: "world-lost", max: 60, windowSeconds: 600 },
  /** TG_014: letters picked up per account (at most 15 lie around a home; a page asks once per click) */
  worldLetterPerOwner: { scope: "world-letter", max: 240, windowSeconds: 3600 },
} as const satisfies Record<string, Limit>;

/** one customer has at least a /64 of IPv6: its first four groups are counted. IPv4 counts whole, also as ::ffff:a.b.c.d */
export function networkOf(ip: string): string {
  const v4 = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (v4) return v4[1]!;
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("%")[0]!.split("::").map((s) => s.split(":").filter(Boolean));
  const groups = tail ? [...head!, ...Array<string>(Math.max(0, 8 - head!.length - tail.length)).fill("0"), ...tail] : head!;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

/** counts one hit; true = allowed. A window that has passed starts again at 1. */
export async function hit(store: Store, limit: Limit, value: string, nowMs: number, secret?: string): Promise<boolean> {
  // the scopes that end in -ip are given an address; they count its network
  const who = limit.scope.endsWith("-ip") ? networkOf(value) : value;
  // without a secret (local development only) the key is a plain hash
  const key = secret ? await hmacHex(secret, `${limit.scope}|${who}`) : await sha256Hex(`${limit.scope}|${who}`);
  const end = nowMs + limit.windowSeconds * 1000;
  // opportunistic clean-up, for about 1 hit in 8 (decided by the key itself, so no random source is needed): at most 100 counters whose window
  // has passed, and at most 100 library rows (e-mail codes, OAuth states) past their expiry, both through an index
  const sweep = parseInt(key.slice(0, 2), 16) % 8 === 0;
  const [row] = await store.batch([
    store.prepare(
      `INSERT INTO rate_limits(key, window_end, count) VALUES (?1, ?2, 1)
       ON CONFLICT(key) DO UPDATE SET count = CASE WHEN window_end <= ?3 THEN 1 ELSE count + 1 END, window_end = CASE WHEN window_end <= ?3 THEN ?2 ELSE window_end END
       RETURNING count`,
      key,
      end,
      nowMs,
    ),
    store.prepare("DELETE FROM rate_limits WHERE ?2 AND key IN (SELECT key FROM rate_limits WHERE window_end < ?1 LIMIT 100)", nowMs, sweep ? 1 : 0),
    store.prepare("DELETE FROM verification WHERE ?2 AND id IN (SELECT id FROM verification WHERE expiresAt < ?1 LIMIT 100)", new Date(nowMs).toISOString(), sweep ? 1 : 0),
  ]);
  return Number(row!.results[0]?.count) <= limit.max;
}
