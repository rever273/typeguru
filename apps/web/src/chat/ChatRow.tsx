/** One line of the chat: the time, the person and the text. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fmtSpeed } from "../components/KeyMeters";
import type { ChatMessage } from "@typeguru/contracts";
import { currentLocale } from "../i18n";
import { AdminBadge } from "../components/AdminBadge";
import { Avatar } from "../components/Avatar";
import type { SpeedUnit } from "../components/KeyMeters";
import { usePopover } from "../components/usePopover";
import { chatParts, emojiPicture, onlyPictures } from "./emoji";
import type { MentionPart } from "./mentions";
import type { You } from "./useChatRoom";

export const time = (at: number) => new Date(at).toLocaleTimeString(currentLocale(), { hour: "2-digit", minute: "2-digit" });

/** messages of one person within this long stand under one head */
const TOGETHER_MS = 5 * 60_000;
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
/** the time beside a message: short in every language, so it stays on one line */
const shortTime = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/** one of the quiet tones of the chat, by the last digit of the person's number: the same person always has the same one */
export const toneOf = (seed: string): number => (Number.parseInt(seed.slice(-1), 16) || 0) % 7;
export const follows = (before: ChatMessage | undefined, m: ChatMessage): boolean => !!before && before.seed === m.seed && m.at - before.at < TOGETHER_MS && sameDay(before.at, m.at);
/** the mean speed of the messages that stand under one head from `from` on, or undefined when none of them says it */
export function speedTogether(messages: readonly ChatMessage[], from: number): number | undefined {
  const said: number[] = [];
  for (let i = from; i < messages.length && (i === from || follows(messages[i - 1], messages[i]!)); i++) if (messages[i]!.wpm !== undefined) said.push(messages[i]!.wpm!);
  return said.length ? Math.round(said.reduce((sum, wpm) => sum + wpm, 0) / said.length) : undefined;
}
/** "today", "yesterday" or the date above the first message of a day; null inside a day */
export function dayAbove(before: ChatMessage | undefined, m: ChatMessage, now = Date.now()): string | null {
  if (before && sameDay(before.at, m.at)) return null;
  const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
  const ago = Math.round((midnight(now) - midnight(m.at)) / 86_400_000);
  return ago <= 1 ? new Intl.RelativeTimeFormat(currentLocale(), { numeric: "auto" }).format(-ago, "day") : new Date(m.at).toLocaleDateString(currentLocale(), { day: "numeric", month: "long" });
}

/** the height of one line of the menu (07-chat.css) */
const MENU_ITEM_PX = 38;

/** the actions with one message behind a button that is always there, so nothing moves when the mouse passes */
function RowMenu({ items, onClosed }: { items: Array<{ label: string; danger?: boolean; run: () => void }>; onClosed: () => void }) {
  const { t } = useTranslation();
  const { open, setOpen, toggle, root } = usePopover();
  const closed = useRef(onClosed);
  closed.current = onClosed;
  const [place, setPlace] = useState({ top: 0, right: 0 });
  // the menu stands over the page, not inside the scrolled list, so it is never cut off; it goes when the list moves
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); closed.current(); };
  }, [open, setOpen]);
  return (
    <div className="chat-menu" ref={root}>
      <button type="button" className="chat-menu-button" aria-haspopup="menu" aria-expanded={open} aria-label={t("chat.actions")} title={t("chat.actions")} data-testid="chat-menu"
        onClick={(e) => {
          const at = e.currentTarget.getBoundingClientRect(), height = items.length * MENU_ITEM_PX + 12;
          setPlace({ top: Math.max(8, at.bottom + height > window.innerHeight - 8 ? at.top - height : at.bottom), right: window.innerWidth - at.right });
          toggle();
        }}><i className="pi pi-more" aria-hidden="true" /></button>
      {open && (
        <div className="chat-menu-list" role="menu" style={place}>
          {items.map((item) => <button key={item.label} type="button" role="menuitem" className={item.danger ? "danger" : undefined} onClick={() => { setOpen(false); item.run(); }}>{item.label}</button>)}
        </div>
      )}
    </div>
  );
}

/** one message; the names of others are buttons while the person may write, and a moderator has more actions in the menu */
export function ChatRow({ message: m, before, speed, you, writable, isAdmin, hasAvatar, reported, unit, mentionsIn, onMention, onRemoveAvatar, onMenuClosed, send }: {
  message: ChatMessage;
  /** the message above it */
  before: ChatMessage | undefined;
  /** the typing speed of the messages under this head */
  speed: number | undefined;
  you: You | null;
  writable: boolean;
  isAdmin: boolean;
  hasAvatar: boolean;
  /** this person has reported it already */
  reported: boolean;
  unit: SpeedUnit;
  /** the text split at the names of people it speaks to */
  mentionsIn: (text: string) => MentionPart[];
  onMention: (name: string) => void;
  onRemoveAvatar: (seed: string, name: string) => void;
  /** the list stood still for the open menu: it may go to its end again */
  onMenuClosed: () => void;
  send: (event: object) => void;
}) {
  const { t } = useTranslation();
  const role = you?.role ?? null;
  const mine = m.seed === you?.seed;
  const together = follows(before, m);
  const day = dayAbove(before, m);
  const parts = chatParts(m.text);
  const items = [
    ...(you?.seed && !mine && !reported ? [{ label: t("chat.report"), run: () => send({ t: "report", id: m.id }) }] : []),
    ...(role && !mine ? [
      { label: t("chat.delete"), run: () => send({ t: "delete", id: m.id }) },
      { label: t("chat.mute10"), run: () => send({ t: "mute", seed: m.seed, minutes: 10 }) },
      { label: t("chat.mute24"), run: () => send({ t: "mute", seed: m.seed, minutes: 1440 }) },
      ...(hasAvatar ? [{ label: t("chat.removeAvatar"), run: () => onRemoveAvatar(m.seed, m.name) }] : []),
      { label: t("chat.ban"), danger: true, run: () => send({ t: "ban", seed: m.seed }) },
    ] : []),
  ];
  return (
    <>
      {day && <li className="chat-day"><span>{day}</span></li>}
      <li className={`chat-row${mine ? " chat-mine" : ""}${together ? " chat-together" : ""}`} data-tone={mine ? undefined : toneOf(m.seed)}>
        {together ? <span className="chat-time chat-time-side">{shortTime(m.at)}</span> : <Avatar seed={m.seed} size={38} hasAvatar={hasAvatar} />}
        <div className="chat-body">
          {!together && (
            <div className="chat-head">
              {writable && !mine ? (
                <button type="button" className="chat-name chat-name-button" title={t("chat.mention", { name: m.name })} onClick={() => onMention(m.name)}>{m.name}</button>
              ) : (
                <span className="chat-name">{m.name}</span>
              )}
              {isAdmin && <AdminBadge />}
              <span className="chat-level chat-level-own">{t("common.level")} {m.level}</span>
              {speed !== undefined && <span className="chat-level" title={t("chat.wpmTitle")}>{fmtSpeed(speed * 5, unit)}</span>}
              <span className="chat-time">{time(m.at)}</span>
            </div>
          )}
          <span className={`chat-text${onlyPictures(parts) ? " chat-large" : ""}`}>
            {parts.map((part, i) => ("text" in part ? mentionsIn(part.text).map((piece, j) => (piece.seed === undefined ? piece.text : (
              <span key={`${i}-${j}`} className={`chat-mention${piece.seed === you?.seed ? " chat-mention-you" : ""}`} data-tone={piece.seed === you?.seed ? undefined : toneOf(piece.seed)}>{piece.text}</span>
            ))) : <img key={i} src={emojiPicture(part.emoji)} alt={`:${part.emoji}:`} title={`:${part.emoji}:`} />))}
          </span>
        </div>
        {items.length > 0 && <RowMenu items={items} onClosed={onMenuClosed} />}
      </li>
    </>
  );
}
