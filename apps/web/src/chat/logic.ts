import { CHAT_MAX_WPM, CHAT_WPM_MIN_CHARS, type ChatMessage } from "@typeguru/contracts";

/** the typing of the message being written: characters typed one by one, the time of those intervals, how many of them were timed */
export interface TypingMeter { chars: number; timed: number; ms: number; last: number | null }
export const emptyMeter = (): TypingMeter => ({ chars: 0, timed: 0, ms: 0, last: null });
/** a longer gap is thinking, not typing (as in a lesson) */
const PAUSE_MS = 3000;

/** one change of the input. A paste or an inserted name is not typing; corrections cost time but add nothing */
export function meterStep(m: TypingMeter, before: string, after: string, now: number): TypingMeter {
  if (after === "") return emptyMeter();
  const added = after.length - before.length;
  if (added > 1) return { ...m, last: null };
  const gap = m.last !== null && now - m.last <= PAUSE_MS ? now - m.last : null;
  const typed = added === 1 ? 1 : 0;
  return { chars: m.chars + typed, timed: m.timed + (gap === null ? 0 : typed), ms: m.ms + (gap ?? 0), last: now };
}

/** words per minute of the message, or undefined when too little of it was typed to say */
export function meterWpm(m: TypingMeter, text: string): number | undefined {
  if (m.chars < CHAT_WPM_MIN_CHARS || m.chars < text.length / 2 || m.ms < 1000) return undefined;
  const wpm = Math.round(m.timed / 5 / (m.ms / 60_000));
  return wpm >= 1 && wpm <= CHAT_MAX_WPM ? wpm : undefined;
}

/** reconnect delay: 1 s, 2 s, 4 s ... capped at 60 s, with up to half of it removed at random so a restarted room is not hit by everybody at once */
export const backoffMs = (attempt: number, random: () => number = Math.random): number => {
  const base = Math.min(60_000, 1000 * 2 ** Math.max(0, attempt));
  return Math.round(base * (0.5 + random() * 0.5));
};
/** after this many failed tries in a row the page stops and offers a "Reconnect" button */
export const MAX_TRIES = 8;

/** adds messages to a list without duplicates (by id), oldest first; a deleted id is dropped */
export function mergeMessages(list: ChatMessage[], incoming: ChatMessage[], deleted: ReadonlySet<number> = new Set()): ChatMessage[] {
  const byId = new Map<number, ChatMessage>();
  for (const m of list) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].filter((m) => !deleted.has(m.id)).sort((a, b) => a.id - b.id);
}

/** Only a new live message from somebody else gets a notification. */
export function shouldNotifyMessage(message: ChatMessage, enabled: boolean, mySeed: string | null, seen: ReadonlySet<number>, deleted: ReadonlySet<number>): boolean {
  return enabled && message.seed !== mySeed && !seen.has(message.id) && !deleted.has(message.id);
}

/** the close codes of the room that mean "do not just retry blindly" (see CHAT_CLOSE) */
export type CloseAction = "retry" | "retry-now" | "stop-full" | "stop";
export function actionForClose(code: number): CloseAction {
  if (code === 4001) return "stop-full";
  // the permission ended, or the person signed out elsewhere: connect again at once and be checked again (a signed-out person comes back as a guest)
  if (code === 4002 || code === 4003) return "retry-now";
  // opened in another tab: this one stays quiet instead of fighting for the place
  if (code === 4004) return "stop";
  return "retry";
}
