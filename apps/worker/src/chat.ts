import { DurableObject } from "cloudflare:workers";
import { CHAT_CLOSE, CHAT_MAX_CHARS, CHAT_PAGE, ChatClientEventSchema, type ChatClientEvent, type ChatHistory, type ChatMessage, type ChatReport, type ChatRole, type ChatSanction, type ChatServerEvent } from "@typeguru/contracts";
import type { Env } from "./env.js";
import { hmacHex } from "./guest.js";

/**
 * The global chat room (TG_007, D79-D90): ONE SQLite-backed Durable Object that uses the WebSocket Hibernation API, so an idle room costs no
 * duration. The browser never reaches it directly: the Worker checks the origin and the session and passes a signed identity (no user id, no
 * e-mail, no address - only the public seed, name, level, role and the time the permission ends). Heartbeats are answered by the runtime itself
 * (setWebSocketAutoResponse), so they never wake the object or touch storage. The history, the reports and the moderation log live in this
 * object's own SQLite; nothing is mirrored to D1.
 */

/** the limits of the room; tests change them on the instance */
interface ChatLimits {
  /** messages per window per person; the next one is a breach and starts the cooldown */
  rateMessages: number;
  rateWindowMs: number;
  cooldownMs: number;
  /** the same text from the same person within this time is refused */
  repeatMs: number;
  socketsPerUser: number;
  /** sockets of the whole room; beyond it a new one is told "Chat is full" and closed (history over HTTP still works) */
  maxSockets: number;
  retentionMs: number;
  maxRows: number;
  /** the rows removed by one clean-up batch, and the batches per alarm */
  cleanBatch: number;
  cleanBatches: number;
  /** reports one person may file per 10 minutes */
  reportsPer10Min: number;
  logRetentionMs: number;
}
export const DEFAULT_LIMITS: ChatLimits = {
  rateMessages: 5,
  rateWindowMs: 30_000,
  cooldownMs: 60_000,
  repeatMs: 60_000,
  socketsPerUser: 3,
  // measured in tests/measure (docs/internal/tg007-report.md): one room fans a message out to this many sockets well inside a request's budget
  maxSockets: 300,
  retentionMs: 30 * 86_400_000,
  maxRows: 5000,
  cleanBatch: 500,
  cleanBatches: 4,
  reportsPer10Min: 20,
  logRetentionMs: 90 * 86_400_000,
};
/** a signed identity is valid this long (the Worker made it just before the upgrade) */
const IDENTITY_TTL_MS = 60_000;
/** the longest a connection keeps the permissions it was opened with: a role, a ban or a revoked session is noticed at the next connection */
export const CHAT_REAUTH_MS = 30 * 60_000;
const HOUR = 3_600_000;
const MAX_FRAME = 4096;

/** what the Worker tells the room about the person behind a socket */
export interface ChatIdentity {
  seed: string | null;
  name: string;
  level: number;
  role: ChatRole | null;
  canSend: boolean;
  /** epoch ms after which this identity may not send (null for a guest, who never can) */
  exp: number | null;
  iat: number;
  /** the writer's typing speed shown by their messages: the average speed of practice (WPM) in their fastest language; absent before any practice */
  wpm?: number;
  /** moderators only: the public seeds of everybody who holds a role (online or not), so a moderator cannot sanction staff (D91); at most STAFF_MAX */
  staff?: string[];
}
/** the staff list must fit the 2 KB of a socket attachment (24 characters a seed) */
export const STAFF_MAX = 40;
interface Attachment extends ChatIdentity {
  at: number;
}

const b64 = (s: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const unb64 = (s: string): string => new TextDecoder().decode(Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)));

export async function signIdentity(secret: string, identity: ChatIdentity): Promise<string> {
  const body = b64(JSON.stringify(identity));
  return `${body}.${await hmacHex(secret, `chat-identity|${body}`)}`;
}

async function verifyIdentity(secret: string, token: string | null, nowMs: number): Promise<ChatIdentity | null> {
  if (!token) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac || (await hmacHex(secret, `chat-identity|${body}`)) !== mac) return null;
  try {
    const id = JSON.parse(unb64(body)) as ChatIdentity;
    return typeof id.iat === "number" && Math.abs(nowMs - id.iat) <= IDENTITY_TTL_MS && typeof id.name === "string" ? id : null;
  } catch {
    return null;
  }
}

/** plain text, NFC, trimmed, 1..300 characters, no control, line-separator or bidi-override characters; null = refused */
function cleanChatText(raw: string): string | null {
  const text = raw.normalize("NFC").trim();
  if (text === "" || [...text].length > CHAT_MAX_CHARS) return null;
  return /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(text) ? null : text;
}

/** 2: messages.wpm */
const SCHEMA_VERSION = 2;
const SCHEMA = [
  // ids are never reused (AUTOINCREMENT), so a report or a "load older" cursor can never point at another message
  "CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, user_seed TEXT NOT NULL, name TEXT NOT NULL, level INTEGER NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL, deleted_at INTEGER)",
  "CREATE INDEX IF NOT EXISTS messages_by_user ON messages(user_seed, created_at)",
  "CREATE TABLE IF NOT EXISTS reports (message_id INTEGER NOT NULL, reporter_seed TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (message_id, reporter_seed)) WITHOUT ROWID",
  "CREATE INDEX IF NOT EXISTS reports_by_reporter ON reports(reporter_seed, created_at)",
  // mute / ban / cooldown of a person (by public seed); until NULL = until a moderator lifts it
  "CREATE TABLE IF NOT EXISTS sanctions (user_seed TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('mute','ban','cooldown')), until INTEGER, PRIMARY KEY (user_seed, kind)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS mod_log (id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL, mod_seed TEXT NOT NULL, target_seed TEXT, message_id INTEGER, created_at INTEGER NOT NULL)",
];

export class ChatRoom extends DurableObject<Env> {
  limits: ChatLimits = { ...DEFAULT_LIMITS };
  now: () => number = () => Date.now();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // answered by the runtime without waking the object: a heartbeat costs no duration and no storage
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    void ctx.blockConcurrencyWhile(async () => this.upgrade());
  }

  /** one key read after a wake-up (reading sqlite_master would cost a row per table); the schema is created or upgraded once */
  private upgrade(): void {
    if (this.ctx.storage.kv.get("schema") === SCHEMA_VERSION) return;
    for (const statement of SCHEMA) this.sql(statement);
    // added after the first version; the column is already there when a rolled-back version had lowered the stored schema number
    if (!this.sql("PRAGMA table_info(messages)").some((c) => c.name === "wpm")) this.sql("ALTER TABLE messages ADD COLUMN wpm INTEGER");
    this.ctx.storage.kv.put("schema", SCHEMA_VERSION);
  }

  private sql(query: string, ...bindings: unknown[]): Array<Record<string, unknown>> {
    return this.ctx.storage.sql.exec(query, ...bindings).toArray() as Array<Record<string, unknown>>;
  }

  // ---------- HTTP (only the Worker can call these) ----------

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/ws") return this.openSocket(request);
    if (url.pathname === "/history") return Response.json(this.history(Number(url.searchParams.get("before")) || null));
    if (url.pathname === "/revoke" && request.method === "POST") {
      const { seed } = (await request.json()) as { seed?: string };
      if (seed) this.closeSeed(seed, CHAT_CLOSE.signedOut, "Signed out");
      return Response.json({ ok: true });
    }
    // a moderator removed a picture (the Worker did, after checking the role): it goes into the log, and open chats stop showing it
    if (url.pathname === "/avatar-removed" && request.method === "POST") {
      const { by, seed } = (await request.json()) as { by?: string; seed?: string };
      if (by && seed) {
        this.sql("INSERT INTO mod_log(action, mod_seed, target_seed, message_id, created_at) VALUES ('remove avatar', ?1, ?2, NULL, ?3)", by, seed, this.now());
        this.broadcast({ t: "avatarRemoved", seed });
        await this.ensureAlarm(this.now());
      }
      return Response.json({ ok: true });
    }
    // the account is gone: its messages, reports and sanctions go with it
    if (url.pathname === "/purge" && request.method === "POST") {
      const { seed } = (await request.json()) as { seed?: string };
      if (seed) {
        this.closeSeed(seed, CHAT_CLOSE.signedOut, "Account deleted");
        for (const q of ["DELETE FROM reports WHERE message_id IN (SELECT id FROM messages WHERE user_seed = ?1)", "DELETE FROM reports WHERE reporter_seed = ?1", "DELETE FROM messages WHERE user_seed = ?1", "DELETE FROM sanctions WHERE user_seed = ?1", "DELETE FROM mod_log WHERE mod_seed = ?1 OR target_seed = ?1"]) this.sql(q, seed);
      }
      return Response.json({ ok: true });
    }
    return new Response("Not found", { status: 404 });
  }

  private async openSocket(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    const secret = this.env.BETTER_AUTH_SECRET;
    const now = this.now();
    const identity = secret ? await verifyIdentity(secret, request.headers.get("X-Chat-Identity"), now) : null;
    if (!identity) return new Response("Forbidden", { status: 403 });

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    // sockets that are already closing do not count (they are on their way out)
    const open = () => this.ctx.getWebSockets().filter((s) => s.readyState === WebSocket.READY_STATE_OPEN);
    // at most N sockets per person: the oldest ones are dropped first (a stale socket of a lost network must not lock its owner out, and a
    // person who already has N may replace one even in a full room)
    if (identity.seed) {
      const mine = open().filter((s) => s !== server && (s.deserializeAttachment() as Attachment | null)?.seed === identity.seed);
      mine.sort((a, b) => ((a.deserializeAttachment() as Attachment).at ?? 0) - ((b.deserializeAttachment() as Attachment).at ?? 0));
      while (mine.length >= this.limits.socketsPerUser) this.close(mine.shift()!, CHAT_CLOSE.replaced, "Opened in another tab");
    }
    // a room that is full (moderators still get in): the person is told and the socket closed; history over HTTP keeps working
    if (open().length > this.limits.maxSockets && !identity.role) {
      this.tell(server, { t: "error", code: "CHAT_FULL", message: "Chat is full, try later." });
      server.close(CHAT_CLOSE.full, "Chat is full");
      return new Response(null, { status: 101, webSocket: client });
    }
    const attachment: Attachment = { ...identity, at: now };
    server.serializeAttachment(attachment);
    const sanction = identity.seed ? this.activeSanction(identity.seed, now) : null;
    const { messages, more } = this.history(null);
    this.tell(server, { t: "hello", you: { seed: identity.seed, name: identity.name, level: identity.level, role: identity.role, canSend: identity.canSend, sanction }, messages, more });
    await this.ensureAlarm(now);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------- WebSocket (Hibernation API) ----------

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (typeof data !== "string" || data.length > MAX_FRAME) return this.close(ws, CHAT_CLOSE.badMessage, "Message too large");
    const who = ws.deserializeAttachment() as Attachment | null;
    if (!who) return this.close(ws, 1008, "Unknown connection");
    const now = this.now();
    let json: unknown;
    try {
      json = JSON.parse(data);
    } catch {
      return this.tell(ws, { t: "error", code: "BAD_MESSAGE", message: "That message was not understood." });
    }
    const event = ChatClientEventSchema.safeParse(json);
    if (!event.success) return this.tell(ws, { t: "error", code: "BAD_MESSAGE", message: "That message was not understood." });
    // the permission has an end: after it the person must reconnect (the Worker looks the session up again then)
    // a signed-in identity always has an end; one without it is treated as expired
    if (who.seed && (who.exp === null || now >= who.exp)) {
      this.tell(ws, { t: "error", code: "SESSION_EXPIRED", message: "Reconnecting to check your sign-in." });
      return this.close(ws, CHAT_CLOSE.reauth, "Reconnect");
    }
    const e = event.data;
    try {
      if (e.t === "send") return this.send(ws, who, e.text, now);
      if (e.t === "report") return this.report(ws, who, e.id, now);
      return this.moderate(ws, who, e, now);
    } catch (err) {
      // storage refused (the daily quota of the Free plan, or a fault): the person is told, practice is unaffected
      console.error(JSON.stringify({ chat: "event failed", error: err instanceof Error ? err.message : String(err) }));
      this.tell(ws, { t: "error", code: "CHAT_BUSY", message: "Chat is busy, try again later." });
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.close(ws, code === 1005 || code === 1006 ? 1000 : code, reason);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.close(ws, 1011, "Error");
  }

  // ---------- sending ----------

  private send(ws: WebSocket, who: Attachment, raw: string, now: number): void {
    if (!who.seed || !who.canSend) return this.tell(ws, { t: "error", code: "NOT_ALLOWED", message: "Log in to write in the chat." });
    const sanction = this.activeSanction(who.seed, now);
    if (sanction) return this.tell(ws, { t: "error", code: sanction.kind === "ban" ? "BANNED" : sanction.kind === "mute" ? "MUTED" : "COOLDOWN", message: sanction.kind === "ban" ? "You cannot write in the chat." : sanction.kind === "mute" ? "You are muted for a while." : "Chat is paused for you for a minute.", retryAfterSec: sanction.until ? Math.ceil((sanction.until - now) / 1000) : undefined });
    const text = cleanChatText(raw);
    if (!text) return this.tell(ws, { t: "error", code: "INVALID_TEXT", message: `A message is 1 to ${CHAT_MAX_CHARS} characters of plain text.` });
    const l = this.limits;
    const recent = Number(this.sql("SELECT COUNT(*) AS n FROM messages WHERE user_seed = ?1 AND created_at > ?2", who.seed, now - l.rateWindowMs)[0]!.n);
    if (recent >= l.rateMessages) {
      this.sql("INSERT INTO sanctions(user_seed, kind, until) VALUES (?1, 'cooldown', ?2) ON CONFLICT(user_seed, kind) DO UPDATE SET until = excluded.until", who.seed, now + l.cooldownMs);
      return this.tell(ws, { t: "error", code: "RATE_LIMITED", message: `You are sending too fast. Chat is paused for you for ${Math.round(l.cooldownMs / 1000)} seconds.`, retryAfterSec: Math.ceil(l.cooldownMs / 1000) });
    }
    if (this.sql("SELECT 1 FROM messages WHERE user_seed = ?1 AND created_at > ?2 AND text = ?3 LIMIT 1", who.seed, now - l.repeatMs, text).length > 0) return this.tell(ws, { t: "error", code: "DUPLICATE", message: "You just sent that." });
    // only what the writer's browser says (the room never sees the keystrokes): shown next to the message, used for nothing else
    // the writer's own average speed from the signed identity (owner, 2026-12-15); a figure a browser still sends with the message is ignored
    const wpm = who.wpm;
    const id = Number(this.sql("INSERT INTO messages(user_seed, name, level, text, created_at, wpm) VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING id", who.seed, who.name, who.level, text, now, wpm ?? null)[0]!.id);
    this.broadcast({ t: "msg", m: { id, seed: who.seed, name: who.name, level: who.level, text, at: now, ...(wpm === undefined ? {} : { wpm }) } });
  }

  private report(ws: WebSocket, who: Attachment, id: number, now: number): void {
    if (!who.seed) return this.tell(ws, { t: "error", code: "NOT_ALLOWED", message: "Log in to report a message." });
    const msg = this.sql("SELECT user_seed FROM messages WHERE id = ?1 AND deleted_at IS NULL", id)[0];
    if (!msg || msg.user_seed === who.seed) return this.tell(ws, { t: "error", code: "NOT_FOUND", message: "That message cannot be reported." });
    if (Number(this.sql("SELECT COUNT(*) AS n FROM reports WHERE reporter_seed = ?1 AND created_at > ?2", who.seed, now - 600_000)[0]!.n) >= this.limits.reportsPer10Min) return this.tell(ws, { t: "error", code: "RATE_LIMITED", message: "Too many reports. Try again later." });
    // one report per person per message: the second is quietly the same answer
    this.sql("INSERT OR IGNORE INTO reports(message_id, reporter_seed, created_at) VALUES (?1, ?2, ?3)", id, who.seed, now);
    this.tell(ws, { t: "reported", id });
  }

  // ---------- moderation (the role comes from the signed identity only) ----------

  private moderate(ws: WebSocket, who: Attachment, e: Exclude<ChatClientEvent, { t: "send" } | { t: "report" }>, now: number): void {
    if (!who.role || !who.seed) return this.tell(ws, { t: "error", code: "FORBIDDEN", message: "Only moderators can do that." });
    const log = (action: string, target: string | null, messageId: number | null) => this.sql("INSERT INTO mod_log(action, mod_seed, target_seed, message_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5)", action, who.seed, target, messageId, now);
    if (e.t === "reports") {
      const rows = this.sql("SELECT m.id, m.user_seed, m.name, m.text, m.created_at, COUNT(*) AS n FROM reports r JOIN messages m ON m.id = r.message_id WHERE m.deleted_at IS NULL GROUP BY m.id ORDER BY MAX(r.created_at) DESC LIMIT 50");
      const items: ChatReport[] = rows.map((r) => ({ id: Number(r.id), seed: String(r.user_seed), name: String(r.name), text: String(r.text), at: Number(r.created_at), reports: Number(r.n) }));
      return this.tell(ws, { t: "reports", items });
    }
    if (e.t === "delete") {
      const res = this.ctx.storage.sql.exec("UPDATE messages SET deleted_at = ?2 WHERE id = ?1 AND deleted_at IS NULL", e.id, now);
      if (res.rowsWritten === 0) return this.tell(ws, { t: "error", code: "NOT_FOUND", message: "That message is already gone." });
      log("delete", null, e.id);
      this.sql("DELETE FROM reports WHERE message_id = ?1", e.id);
      this.broadcast({ t: "del", id: e.id });
      return this.tell(ws, { t: "ok", action: "delete" });
    }
    if (e.t === "dismiss") {
      this.sql("DELETE FROM reports WHERE message_id = ?1", e.id);
      log("dismiss", null, e.id);
      return this.tell(ws, { t: "ok", action: "dismiss" });
    }
    if (e.t === "sanctions") {
      const rows = this.sql("SELECT s.user_seed, s.kind, s.until, (SELECT name FROM messages m WHERE m.user_seed = s.user_seed ORDER BY m.id DESC LIMIT 1) AS name FROM sanctions s WHERE s.kind IN ('mute', 'ban') AND (s.until IS NULL OR s.until > ?1) LIMIT 100", now);
      return this.tell(ws, { t: "sanctions", items: rows.map((r) => ({ seed: String(r.user_seed), name: r.name === null ? "(no messages left)" : String(r.name), kind: r.kind as "mute" | "ban", until: r.until === null ? null : Number(r.until) })) });
    }
    // sanctions: a known person (an author still in the history, somebody who is connected, or somebody already sanctioned: a ban outlives
    // the messages), never oneself, never staff (online or not, D91)
    const known = this.sql("SELECT 1 FROM messages WHERE user_seed = ?1 LIMIT 1", e.seed).length > 0 || this.sql("SELECT 1 FROM sanctions WHERE user_seed = ?1 LIMIT 1", e.seed).length > 0 || this.ctx.getWebSockets().some((s) => (s.deserializeAttachment() as Attachment | null)?.seed === e.seed);
    if (e.seed === who.seed || !known) return this.tell(ws, { t: "error", code: "NOT_FOUND", message: "Unknown person." });
    if ((who.staff ?? []).includes(e.seed) || this.ctx.getWebSockets().some((s) => { const a = s.deserializeAttachment() as Attachment | null; return a?.seed === e.seed && a.role; })) return this.tell(ws, { t: "error", code: "FORBIDDEN", message: "You cannot sanction a moderator." });
    if (e.t === "unban") {
      this.sql("DELETE FROM sanctions WHERE user_seed = ?1 AND kind IN ('ban', 'mute', 'cooldown')", e.seed);
      log("unban", e.seed, null);
    } else {
      const kind = e.t === "ban" ? "ban" : "mute";
      const until = e.t === "ban" ? null : now + e.minutes * 60_000;
      this.sql("INSERT INTO sanctions(user_seed, kind, until) VALUES (?1, ?2, ?3) ON CONFLICT(user_seed, kind) DO UPDATE SET until = excluded.until", e.seed, kind, until);
      log(e.t === "ban" ? "ban" : `mute ${e.minutes}m`, e.seed, null);
    }
    for (const s of this.ctx.getWebSockets()) if ((s.deserializeAttachment() as Attachment | null)?.seed === e.seed) this.tell(s, { t: "sanction", sanction: this.activeSanction(e.seed, now) });
    this.tell(ws, { t: "ok", action: e.t });
  }

  /** the strongest sanction in force (ban, then mute, then cooldown); expired rows are ignored and removed by the clean-up */
  private activeSanction(seed: string, now: number): ChatSanction | null {
    const rows = this.sql("SELECT kind, until FROM sanctions WHERE user_seed = ?1", seed);
    let found: ChatSanction | null = null;
    const rank = { ban: 3, mute: 2, cooldown: 1 } as const;
    for (const r of rows) {
      const until = r.until === null ? null : Number(r.until);
      if (until !== null && until <= now) continue;
      const kind = r.kind as ChatSanction["kind"];
      if (!found || rank[kind] > rank[found.kind]) found = { kind, until };
    }
    return found;
  }

  // ---------- history ----------

  private history(before: number | null): ChatHistory {
    const rows = this.sql("SELECT id, user_seed, name, level, text, created_at, wpm FROM messages WHERE deleted_at IS NULL AND (?1 IS NULL OR id < ?1) ORDER BY id DESC LIMIT ?2", before, CHAT_PAGE + 1);
    const messages: ChatMessage[] = rows.slice(0, CHAT_PAGE).map((r) => ({ id: Number(r.id), seed: String(r.user_seed), name: String(r.name), level: Number(r.level), text: String(r.text), at: Number(r.created_at), ...(r.wpm == null ? {} : { wpm: Number(r.wpm) }) })).reverse();
    return { messages, more: rows.length > CHAT_PAGE };
  }

  // ---------- sockets ----------

  private tell(ws: WebSocket, event: ChatServerEvent): void {
    try {
      ws.send(JSON.stringify(event));
    } catch {
      // a socket that is already closing
    }
  }

  private broadcast(event: ChatServerEvent): void {
    const text = JSON.stringify(event);
    for (const s of this.ctx.getWebSockets()) {
      try {
        s.send(text);
      } catch {
        // closing
      }
    }
  }

  private close(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      // already closed
    }
  }

  private closeSeed(seed: string, code: number, reason: string): void {
    for (const s of this.ctx.getWebSockets()) if ((s.deserializeAttachment() as Attachment | null)?.seed === seed) this.close(s, code, reason);
  }

  // ---------- clean-up (one alarm at most once an hour) ----------

  private async ensureAlarm(now: number): Promise<void> {
    const next = await this.ctx.storage.getAlarm();
    // an empty room set its alarm for when the oldest message ages out; with somebody here it is hourly again
    if (next === null || next > now + HOUR) await this.ctx.storage.setAlarm(now + HOUR);
  }

  async alarm(): Promise<void> {
    const now = this.now();
    const l = this.limits;
    // sockets whose permission ended are closed now (a quiet socket would otherwise stay until its next message)
    for (const s of this.ctx.getWebSockets()) {
      const a = s.deserializeAttachment() as Attachment | null;
      if (a?.exp != null && now >= a.exp) this.close(s, CHAT_CLOSE.reauth, "Reconnect");
    }
    for (let i = 0; i < l.cleanBatches; i++) {
      const old = this.ctx.storage.sql.exec("DELETE FROM messages WHERE id IN (SELECT id FROM messages WHERE created_at < ?1 ORDER BY id LIMIT ?2)", now - l.retentionMs, l.cleanBatch).rowsWritten;
      const over = this.sql("SELECT id FROM messages ORDER BY id DESC LIMIT 1 OFFSET ?1", l.maxRows)[0];
      const trimmed = over ? this.ctx.storage.sql.exec("DELETE FROM messages WHERE id IN (SELECT id FROM messages WHERE id <= ?1 ORDER BY id LIMIT ?2)", Number(over.id), l.cleanBatch).rowsWritten : 0;
      if (old === 0 && trimmed === 0) break;
    }
    // reports of messages that are gone, and sanctions and log rows past their time
    this.sql("DELETE FROM reports WHERE message_id NOT IN (SELECT id FROM messages)");
    this.sql("DELETE FROM sanctions WHERE until IS NOT NULL AND until <= ?1", now);
    this.sql("DELETE FROM mod_log WHERE id IN (SELECT id FROM mod_log WHERE created_at < ?1 LIMIT ?2)", now - l.logRetentionMs, l.cleanBatch);
    // the next run: hourly while somebody is connected; with nobody here, when the oldest message expires (an empty room needs no alarm)
    if (this.ctx.getWebSockets().length > 0) return this.ctx.storage.setAlarm(now + HOUR);
    const oldest = this.sql("SELECT MIN(created_at) AS t FROM messages")[0]?.t;
    if (oldest != null) await this.ctx.storage.setAlarm(Math.max(Number(oldest) + l.retentionMs, now + HOUR));
  }
}
