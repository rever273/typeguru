import { env } from "cloudflare:workers";
import { guestOwnerId } from "../src/guest.js";
import { keyData } from "../src/keyData.js";

/**
 * Raw facts for a synthetic owner, written straight into the tables (2000 HTTP calls would be slow and prove nothing): the lessons of
 * a learner who slowly gets faster and opens a new key every few lessons, their XP rows and nothing derived. The owner state is built
 * from them by a rebuild, exactly as it is for data that existed before the state tables.
 */
export const DAY0 = Date.parse("2026-01-05T08:00:00Z");

export async function seedLessons(n: number, cookie = "a".repeat(64), opts: { start?: number; every?: number; spacingMs?: number; prefix?: string; owner?: string; kind?: "guest" | "user"; openStart?: number; activeMs?: number } = {}): Promise<string> {
  const owner = opts.owner ?? (await guestOwnerId(cookie));
  const letters = keyData().lettersByFrequency;
  const start = opts.start ?? DAY0;
  const spacing = opts.spacingMs ?? 300_000;
  const every = opts.every ?? 8;
  const nowIso = new Date(start).toISOString();
  await env.DB.prepare("INSERT OR IGNORE INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, ?3, ?2, ?2)").bind(owner, nowIso, opts.kind ?? "guest").run();
  let statements: D1PreparedStatement[] = [];
  const flush = async () => {
    if (statements.length) await env.DB.batch(statements);
    statements = [];
  };
  for (let i = 0; i < n; i++) {
    const open = letters.slice(0, Math.min(26, (opts.openStart ?? 6) + Math.floor(i / every)));
    const id = `${opts.prefix ?? "seed"}-${String(i).padStart(6, "0")}`;
    const ended = new Date(start + i * spacing).toISOString();
    const began = new Date(start + i * spacing - 40_000).toISOString();
    const facts = open.map((l, k) => {
      const hits = 4 + ((i + k * 7) % 9);
      return [l, hits, (i + k) % 11 === 0 ? 1 : 0, Math.max(60, 330 - Math.min(i, 200) - ((k * 5) % 40))];
    });
    const chars = facts.reduce((a, f) => a + (f[1] as number), 0) + 24;
    const pairs = open.slice(0, 12).flatMap((a, k) => open.slice(k, k + 3).map((b) => [a + b, 2 + (i % 3), 600 + k * 20, (i + k) % 13 === 0 ? 1 : 0]));
    statements.push(
      env.DB.prepare(
        "INSERT INTO key_lessons(id, owner_id, status, rules_version, target_cpm, keys_json, text_json, started_at, ended_at, active_ms, chars_typed, errors, best_char_streak, facts_version, facts_json, pairs_json) VALUES (?1, ?2, 'completed', 'keys-guided-v4', 200, ?3, '[]', ?4, ?5, ?6, ?7, 0, ?8, 1, ?9, ?10)",
      ).bind(id, owner, JSON.stringify({ open, focused: open[open.length - 1] }), began, ended, opts.activeMs ?? 36_000, chars, 20 + (i % 40), JSON.stringify(facts), JSON.stringify(pairs)),
      env.DB.prepare("INSERT INTO xp_events(id, owner_id, lesson_id, amount, rule_version, created_at) VALUES (?1, ?2, ?3, ?4, 'typing-keys-xp-v1', ?5)").bind(`x-${id}`, owner, id, Math.max(1, Math.round(chars / 10)), ended),
    );
    if (statements.length >= 100) await flush();
  }
  await flush();
  return cookie;
}
