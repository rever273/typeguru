import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSpeedUnit } from "../components/KeyMeters";
import { CHAT_MAX_CHARS, type ChatSanction } from "@typeguru/contracts";
import * as api from "../api";
import i18n from "../i18n";
import { note } from "../i18n/errors";
import { useAdminSeeds } from "../components/AdminBadge";
import { bumpAvatarVersion } from "../components/Avatar";
import { ChatModeration } from "../components/ChatModeration";
import { ChatSurvey, ChatSurveyAdmin, ChatWelcome } from "../components/ChatSurvey";
import { emptyMeter, meterStep, meterWpm } from "../chat/logic";
import { ChatRow, follows, speedTogether, time } from "../chat/ChatRow";
import { EmojiPicker } from "../chat/EmojiPicker";
import { emojiPicture } from "../chat/emoji";
import { mentionFinder } from "../chat/mentions";
import { useChatRoom } from "../chat/useChatRoom";

function sanctionText(s: ChatSanction): string {
  if (s.kind === "ban") return i18n.t("chat.banned");
  const left = s.until ? Math.max(1, Math.ceil((s.until - Date.now()) / 60_000)) : 0;
  return s.kind === "mute" ? i18n.t("chat.muted", { minutes: left }) : i18n.t("chat.cooldown");
}

/** the room's placeholder for a person whose messages are all gone */
const NO_MESSAGES_NAME = "(no messages left)";

/** The global chat: a compact list, one input, a connection indicator. Everything the page shows is plain text; a failure here never touches practice. */
export function Chat({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useTranslation();
  const [unit] = useSpeedUnit();
  const [text, setText] = useState("");
  const { messages, photos, setPhotos, reports, setReports, sanctions, setSanctions, status, soundEnabled, changeSound, you, sanction, notice, setNotice, more, reported, send, older, reconnect } = useChatRoom(setText);
  // the reader too: somebody may speak to a person who has not written here yet
  const mentionsIn = useMemo(() => mentionFinder(you?.seed ? [...messages, { name: you.name, seed: you.seed }] : messages), [messages, you]);
  // re-evaluates "is the mute over" when its time comes (the server refuses a send in force anyway)
  const [clock, setClock] = useState(() => Date.now());
  const meter = useRef(emptyMeter());
  const input = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLUListElement | null>(null);
  const stick = useRef(true);

  // the newest message stays in view while the reader is at the end; an open menu of a message holds the list still
  const toEnd = () => {
    const el = list.current;
    if (el && stick.current && !el.querySelector(".chat-menu-list")) el.scrollTop = el.scrollHeight;
  };
  useEffect(toEnd, [messages]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    const wpm = meterWpm(meter.current, value);
    // not connected: the text stays in the field
    if (!send({ t: "send", text: value, ...(wpm === undefined ? {} : { wpm }) })) return;
    meter.current = emptyMeter();
    setText("");
    setNotice(null);
  };
  /** a click on a name addresses that person, as chats have always done */
  const mention = (name: string) => put(`${text}${text && !text.endsWith(" ") ? " " : ""}${name}, `.slice(0, CHAT_MAX_CHARS));
  /** a picture goes where the caret is; one that no longer fits is left out */
  const pick = (code: string) => {
    const at = input.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, at)}:${code}:${text.slice(input.current?.selectionEnd ?? at)}`;
    if (next.length <= CHAT_MAX_CHARS) put(next, at + code.length + 2);
  };
  const put = (next: string, caret = next.length) => {
    // what is put in is not typing
    meter.current = { ...meter.current, last: null };
    setText(next);
    // after React has put the text in, so the caret lands behind it
    window.requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(caret, caret); });
  };
  const removeAvatar = (seed: string, name: string) => {
    if (!window.confirm(t("chat.removeAvatarConfirm", { name }))) return;
    api.removeAvatarOf(seed)
      .then(() => { bumpAvatarVersion(); setPhotos((p) => ({ ...p, [seed]: false })); })
      .catch(() => setNotice(note("chat.removeAvatarFailed")));
  };

  const admins = useAdminSeeds();
  const role = you?.role ?? null;
  const blocking = sanction && sanction.kind !== "cooldown" && (sanction.until === null || sanction.until > clock) ? sanction : null;
  useEffect(() => {
    if (!sanction || sanction.until === null) return;
    const wait = sanction.until - Date.now();
    if (wait <= 0) return setClock(Date.now());
    const t = window.setTimeout(() => setClock(Date.now()), wait + 50);
    return () => window.clearTimeout(t);
  }, [sanction]);
  const writable = Boolean(you?.canSend) && !blocking;
  const statusClass = status === "connected" ? "chat-dot-on" : status === "reconnecting" || status === "connecting" ? "chat-dot-wait" : "chat-dot-off";
  const needsLogin = Boolean(you && !you.seed);
  const hint = !you || needsLogin ? null : blocking ? sanctionText(blocking) : !you.canSend ? t("chat.confirmEmail") : null;

  return (
    <section aria-label={t("nav.chat")} className="chat-page ym-hide-content">
      <div className="chat-status" data-testid="chat-status">
        <span aria-live="polite"><span className={`chat-dot ${statusClass}`} aria-hidden="true" /> {t(`chat.status.${status}`)}</span>
        {(status === "offline" || status === "elsewhere" || status === "full") && (
          <button type="button" className="btn chat-reconnect" onClick={reconnect}>{t("chat.reconnect")}</button>
        )}
        <label className="chat-sound"><input type="checkbox" checked={soundEnabled} onChange={(e) => changeSound(e.target.checked)} /> {t('chat.soundNotifications')}</label>
      </div>
      <div className="card chat-card">
        {more && <button type="button" className="btn chat-older" onClick={older}>{t("chat.older")}</button>}
        <ul className="chat-list" ref={list} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }} aria-label={t("chat.messages")} data-testid="chat-list">
          {messages.length === 0 && <li className="muted chat-empty"><img src={emojiPicture("bell")} alt="" width={72} height={72} />{t("chat.empty")}</li>}
          {messages.map((m, i) => (
            <ChatRow
              key={m.id}
              message={m}
              before={messages[i - 1]}
              speed={follows(messages[i - 1], m) ? undefined : speedTogether(messages, i)}
              you={you}
              writable={writable}
              isAdmin={admins.has(m.seed)}
              hasAvatar={photos[m.seed] ?? false}
              reported={reported.has(m.id)}
              unit={unit}
              mentionsIn={mentionsIn}
              onMention={mention}
              onRemoveAvatar={removeAvatar}
              onMenuClosed={toEnd}
              send={send}
            />
          ))}
        </ul>
        {notice && <p className="chat-notice small" role="status" data-testid="chat-notice">{notice.text()}</p>}
        {needsLogin ? (
          <p className="small">{t("chat.logInToWrite")} <a href="/login" onClick={(e) => { e.preventDefault(); onNavigate("/login"); }}>{t("common.logIn")}</a></p>
        ) : hint ? (
          <p className="small muted">{hint}</p>
        ) : null}
        <ChatWelcome />
        {writable && status === "connected" && text === "" && (
          <div className="chat-starters">
            {([1, 2, 3] as const).map((n) => <button key={n} type="button" onClick={() => put(t(`chat.starter${n}`))}>{t(`chat.starter${n}`)}</button>)}
          </div>
        )}
        <form className="chat-form" onSubmit={submit}>
          <EmojiPicker disabled={!writable || status !== "connected"} onPick={pick} />
          <input ref={input} className="ym-disable-keys" type="text" value={text} maxLength={CHAT_MAX_CHARS} onChange={(e) => { meter.current = meterStep(meter.current, text, e.target.value, performance.now()); setText(e.target.value); }} placeholder={writable ? t("chat.placeholder") : t("chat.readOnly")} disabled={!writable || status !== "connected"} aria-label={t("chat.message")} autoComplete="off" data-testid="chat-input" />
          <button type="submit" className="btn btn-primary" disabled={!writable || status !== "connected" || text.trim() === ""}>{t("chat.send")}</button>
          {text.length > CHAT_MAX_CHARS * 0.7 && <span className="muted small chat-count">{text.length}/{CHAT_MAX_CHARS}</span>}
        </form>
        <p className="muted small">{t("chat.rules")}</p>
      </div>
      <ChatSurvey />
      {role === "admin" && <ChatSurveyAdmin />}
      {role && (
        <ChatModeration
          reports={reports}
          sanctions={sanctions}
          photos={photos}
          ownSeed={you?.seed ?? null}
          onRemoveAvatar={removeAvatar}
          send={send}
          onDismiss={(id) => setReports((x) => x && x.filter((y) => y.id !== id))}
          onUnban={(seed) => setSanctions((x) => x && x.filter((y) => y.seed !== seed))}
          nameOf={(name) => (name === NO_MESSAGES_NAME ? t("chat.noMessagesLeft") : name)}
          timeOf={time}
        />
      )}
    </section>
  );
}
