import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { typingGoal, type TypingKeysStartResponse } from "@typeguru/contracts";
import { createApp, type Deps } from "../src/app.js";

export interface Clock {
  ms: number;
}

/** an app with a controllable clock, deterministic ids and a seeded random source */
export function makeApp(clock: Clock, extra: Partial<Deps> = {}) {
  let n = 0;
  let seed = 17;
  const app = createApp({ now: () => new Date(clock.ms), newId: () => `id-${String(++n).padStart(5, "0")}`, random: () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648), tileCache: { match: async () => undefined, put: async () => {} }, ...extra });
  return app;
}

export type App = ReturnType<typeof makeApp>;

export interface Reply<T = any> {
  status: number;
  body: T;
  headers: Headers;
  cookie: string | null;
}

/** one API call as a browser would make it; `cookie` is the value of the tg_guest cookie (null = none) */
export async function call<T = any>(app: App, method: string, path: string, opts: { cookie?: string | null; body?: unknown; raw?: string; origin?: string; https?: boolean; vars?: Record<string, string> } = {}): Promise<Reply<T>> {
  const headers: Record<string, string> = {};
  if (opts.cookie) headers.Cookie = `tg_guest=${opts.cookie}`;
  if (opts.origin) headers.Origin = opts.origin;
  const hasBody = opts.body !== undefined || opts.raw !== undefined;
  if (hasBody) headers["Content-Type"] = "application/json";
  const url = `${opts.https ? "https" : "http"}://example.test${path}`;
  const res = await app.fetch(new Request(url, { method, headers, body: hasBody ? (opts.raw ?? JSON.stringify(opts.body)) : undefined }), { ...env, ...(opts.vars ?? {}) } as typeof env);
  const text = await res.text();
  const set = res.headers.get("Set-Cookie");
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers, cookie: set ? (/tg_guest=([0-9a-f]+)/.exec(set)?.[1] ?? null) : null };
}

/** the whole text typed cleanly, every key at `ms` per press; the clock moves on by the time it took */
export function typed(clock: Clock, lesson: TypingKeysStartResponse, ms: number, extra: Record<string, unknown> = {}) {
  const text = lesson.tokens.map((t) => t.text).join(" ");
  const counts = new Map<string, number>();
  for (const ch of text) {
    const key = lesson.lang ? typingGoal(lesson.lang, ch) : /^[a-zа-я]$/.test(ch) ? ch : null;
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  clock.ms += text.length * ms;
  return { activeMs: text.length * ms, charsTyped: text.length, errors: 0, wordErrors: lesson.tokens.map(() => 0), keys: [...counts].map(([letter, hits]) => ({ letter, hits, misses: 0, meanMs: ms })), ...extra };
}

export async function count(table: string, where = "1=1"): Promise<number> {
  return ((await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).first<{ n: number }>())!.n);
}

const migrations = (env as unknown as { TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }).TEST_MIGRATIONS;

/**
 * An empty local database with the real migrations applied (finished lessons cannot be deleted, so the tables are dropped child first
 * and created again by the migrations).
 */
export async function resetDb(before?: string): Promise<void> {
  for (const table of ["site_switches", "world_removal_marks", "community_idea_optout", "community_ideas", "event_outbox", "tracked_owners", "chat_survey", "world_sign_texts", "world_letter_spends", "world_letter_drops", "world_letter_album", "world_letter_progress", "world_home_visits", "world_build_celebrations", "world_tower", "site_stats", "world_home_chunks", "world_homes", "community_reserved", "community_shares", "community_queue", "community_builds", "quora_conversions", "acq_events", "acq_attribution", "leaderboard_practice", "leaderboard_tests", "leaderboard_test", "typing_tests", "world_actions", "world_blocks", "world_chunks", "world_wallet", "world_blocked", "world_perf_reports", "world_presence", "world_celebrations", "world_meta", "merges", "leaderboard_lang", "leaderboard", "user_profile", "user_roles", "rate_limits", "verification", "account", "session", "user", "owner_daily", "owner_state", "xp_events", "key_lessons", "owner_settings", "owners", "top_cache_epoch", "d1_migrations"]) await env.DB.prepare(`DROP TABLE IF EXISTS ${table}`).run();
  await applyD1Migrations(env.DB, before ? migrations.filter((m) => m.name < before) : migrations);
}

/** the rest of the migrations, on the database as a test left it */
export async function applyRest(): Promise<void> {
  await applyD1Migrations(env.DB, migrations);
}
