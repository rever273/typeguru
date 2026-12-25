/** Contracts: chat (TG_007). */
import { z } from "zod";

/** the limits of the one global chat room; the server enforces them, the page only shows them */
export const CHAT_MAX_CHARS = 300;
export const CHAT_PAGE = 50;

/** a message as everybody sees it: the public avatar seed and the name and level of the moment it was sent; never an id, e-mail or address */
export const ChatMessageSchema = z.object({ id: z.number().int(), seed: z.string(), name: z.string(), level: z.number().int(), text: z.string(), at: z.number(), /** the speed the writer's browser measured while this message was typed; absent when it could not be measured */ wpm: z.number().int().optional() }).strict();
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ChatRoleSchema = z.enum(["moderator", "admin"]);
export type ChatRole = z.infer<typeof ChatRoleSchema>;

/** a faster "typing speed" of a message is not believed */
export const CHAT_MAX_WPM = 300;
/** shorter messages have no meaningful speed */
export const CHAT_WPM_MIN_CHARS = 10;

/** what the browser may send over the socket (the server validates every field again) */
export const ChatClientEventSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("send"), text: z.string().max(2000), wpm: z.number().int().min(1).max(CHAT_MAX_WPM).optional() }).strict(),
  z.object({ t: z.literal("report"), id: z.number().int() }).strict(),
  z.object({ t: z.literal("delete"), id: z.number().int() }).strict(),
  z.object({ t: z.literal("mute"), seed: z.string().max(64), minutes: z.union([z.literal(10), z.literal(1440)]) }).strict(),
  z.object({ t: z.literal("ban"), seed: z.string().max(64) }).strict(),
  z.object({ t: z.literal("unban"), seed: z.string().max(64) }).strict(),
  z.object({ t: z.literal("reports") }).strict(),
  z.object({ t: z.literal("sanctions") }).strict(),
  z.object({ t: z.literal("dismiss"), id: z.number().int() }).strict(),
]);
export type ChatClientEvent = z.infer<typeof ChatClientEventSchema>;

export interface ChatSanction {
  kind: "mute" | "ban" | "cooldown";
  /** epoch ms; null = until a moderator lifts it */
  until: number | null;
}
export interface ChatReport {
  id: number;
  seed: string;
  name: string;
  text: string;
  at: number;
  reports: number;
}
/** a mute or ban in force, as a moderator sees it (the name is the latest one the person wrote under, if any message is left) */
export interface ChatSanctionRow {
  seed: string;
  name: string;
  kind: "mute" | "ban";
  until: number | null;
}
/** what the server sends over the socket */
export type ChatServerEvent =
  | { t: "hello"; /** canSend is the permission of the identity (signed in, confirmed address); a mute or ban in force is `sanction`, which the page combines with it */
  you: { seed: string | null; name: string; level: number; role: ChatRole | null; canSend: boolean; sanction: ChatSanction | null }; messages: ChatMessage[]; more: boolean }
  | { t: "msg"; m: ChatMessage }
  | { t: "del"; id: number }
  | { t: "error"; code: string; message: string; retryAfterSec?: number }
  | { t: "sanction"; sanction: ChatSanction | null }
  /** a moderator removed this person's picture */
  | { t: "avatarRemoved"; seed: string }
  | { t: "reported"; id: number }
  | { t: "reports"; items: ChatReport[] }
  | { t: "sanctions"; items: ChatSanctionRow[] }
  | { t: "ok"; action: string };

export interface ChatHistory {
  messages: ChatMessage[];
  more: boolean;
}

/** close codes of the socket (4000-4999 are ours) */
export const CHAT_CLOSE = { full: 4001, reauth: 4002, signedOut: 4003, replaced: 4004, badMessage: 1009 } as const;
