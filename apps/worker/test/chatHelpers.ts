import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import type { ChatRole, ChatServerEvent } from "@typeguru/contracts";
import { DEFAULT_LIMITS, signIdentity, type ChatIdentity, type ChatRoom } from "../src/chat.js";

const SECRET = (env as unknown as { BETTER_AUTH_SECRET: string }).BETTER_AUTH_SECRET;
const CHAT = (env as unknown as { CHAT: DurableObjectNamespace }).CHAT;
export const roomStub = () => CHAT.get(CHAT.idFromName("global"));

export const ident = (seed: string | null, extra: Partial<ChatIdentity> = {}): ChatIdentity => ({ seed, name: seed ? `Name-${seed}` : "Guest", level: 3, role: null, canSend: seed !== null, exp: seed ? Date.now() + 600_000 : null, iat: Date.now(), ...extra });
export const asRole = (seed: string, role: ChatRole): ChatIdentity => ident(seed, { role });

/** one browser tab: the events it received, in order, and how it was closed */
export class Tab {
  events: ChatServerEvent[] = [];
  closed: { code: number; reason: string } | null = null;
  constructor(readonly ws: WebSocket) {
    ws.accept();
    ws.addEventListener("message", (e) => {
      this.events.push(JSON.parse(String(e.data)) as ChatServerEvent);
    });
    ws.addEventListener("close", (e) => {
      this.closed = { code: e.code, reason: e.reason };
      // answering the close lets the room finish its side
      try {
        ws.close(e.code === 1005 ? 1000 : e.code, e.reason);
      } catch {
        // already closed
      }
    });
  }
  say(event: unknown): void {
    this.ws.send(typeof event === "string" ? event : JSON.stringify(event));
  }
  async until<T extends ChatServerEvent>(pred: (e: ChatServerEvent) => e is T, from = 0, ms = 3000): Promise<T> {
    const end = Date.now() + ms;
    for (;;) {
      const found = this.events.slice(from).find(pred);
      if (found) return found;
      if (Date.now() > end) throw new Error(`timed out; got ${JSON.stringify(this.events.slice(from))}`);
      await new Promise((r) => setTimeout(r, 5));
    }
  }
  /** the next event of a type at or after position `from` (default: from the start) */
  async next<K extends ChatServerEvent["t"]>(t: K, from = 0): Promise<Extract<ChatServerEvent, { t: K }>> {
    return this.until((e): e is Extract<ChatServerEvent, { t: K }> => e.t === t, from);
  }
  async closedWith(ms = 3000): Promise<{ code: number; reason: string }> {
    const end = Date.now() + ms;
    while (!this.closed) {
      if (Date.now() > end) throw new Error("not closed");
      await new Promise((r) => setTimeout(r, 5));
    }
    return this.closed;
  }
  /** sends and returns the answer: the first event after it (an error or the message itself), except somebody else's message, which may still be on its way */
  async ask(event: unknown): Promise<ChatServerEvent> {
    const from = this.events.length;
    const own = (await this.next("hello")).you.seed;
    this.say(event);
    return this.until((e): e is ChatServerEvent => e.t !== "msg" || e.m.seed === own, from);
  }
}

export async function open(identity: ChatIdentity): Promise<Tab> {
  const res = await roomStub().fetch("https://chat.internal/ws", { headers: { Upgrade: "websocket", "X-Chat-Identity": await signIdentity(SECRET, identity) } });
  if (res.status !== 101 || !res.webSocket) throw new Error(`no socket: ${res.status}`);
  const tab = new Tab(res.webSocket);
  await tab.next("hello", 0).catch(() => undefined);
  return tab;
}

export async function inRoom<R>(fn: (room: ChatRoom, sql: SqlStorage) => R | Promise<R>): Promise<R> {
  return runInDurableObject(roomStub(), (room: ChatRoom, state) => fn(room, state.storage.sql));
}

/** an empty room with the default limits (the object lives on between tests, so it is cleaned instead of recreated) */
export async function resetRoom(): Promise<void> {
  await inRoom((room, sql) => {
    room.limits = { ...DEFAULT_LIMITS };
    room.now = () => Date.now();
    for (const t of ["reports", "sanctions", "mod_log", "messages"]) sql.exec(`DELETE FROM ${t}`);
    for (const s of room["ctx"].getWebSockets()) s.close(1000, "reset");
  });
}
