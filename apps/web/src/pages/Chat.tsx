import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fmtSpeed, useSpeedUnit } from "../components/KeyMeters";
import { CHAT_MAX_CHARS, type ChatMessage, type ChatReport, type ChatSanction, type ChatSanctionRow, type ChatServerEvent } from "@typeguru/contracts";
import * as api from "../api";
import i18n, { currentLocale } from "../i18n";
import { note, type Note } from "../i18n/errors";
import { AdminBadge, useAdminSeeds } from "../components/AdminBadge";
import { Avatar, bumpAvatarVersion } from "../components/Avatar";
import { ChatModeration } from "../components/ChatModeration";
import { ChatSurvey, ChatSurveyAdmin, ChatWelcome } from "../components/ChatSurvey";
import { actionForClose, backoffMs, emptyMeter, MAX_TRIES, mergeMessages, meterStep, meterWpm, shouldNotifyMessage } from "../chat/logic";
import { ChatNotificationSound, readChatSound, saveChatSound } from "../chat/notificationSound";

type Status = "connecting" | "connected" | "reconnecting" | "offline" | "full" | "elsewhere";
type You = Extract<ChatServerEvent, { t: "hello" }>["you"];

const PING_MS = 50_000;
const time = (at: number) => new Date(at).toLocaleTimeString(currentLocale(), { hour: "2-digit", minute: "2-digit" });

function sanctionText(s: ChatSanction): string {
  if (s.kind === "ban") return i18n.t("chat.banned");
  const left = s.until ? Math.max(1, Math.ceil((s.until - Date.now()) / 60_000)) : 0;
  return s.kind === "mute" ? i18n.t("chat.muted", { minutes: left }) : i18n.t("chat.cooldown");
}

/** a refusal of the room in the interface language; in English its own, more precise words */
function chatError(ev: Extract<ChatServerEvent, { t: "error" }>): Note {
  return {
    text: () => {
      if (i18n.language === "en") return ev.message;
      const code = ev.code === "RATE_LIMITED" && ev.retryAfterSec ? "TOO_FAST" : ev.code;
      return i18n.t(i18n.exists(`chatErrors.${code}`) ? `chatErrors.${code}` : "chatErrors.generic", { max: CHAT_MAX_CHARS, seconds: ev.retryAfterSec });
    },
  };
}

/** the room's placeholder for a person whose messages are all gone */
const NO_MESSAGES_NAME = "(no messages left)";

/** The global chat: a compact list, one input, a connection indicator. Everything the page shows is plain text; a failure here never touches practice. */
export function Chat({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [photos, setPhotos] = useState<Record<string, boolean>>({});
  const lookedUp = useRef(new Set<string>());
  const [reports, setReports] = useState<ChatReport[] | null>(null);
  const [sanctions, setSanctions] = useState<ChatSanctionRow[] | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const [soundEnabled, setSoundEnabled] = useState(readChatSound);
  const soundEnabledRef = useRef(soundEnabled);
  const sound = useRef(new ChatNotificationSound());
  const mySeed = useRef<string | null>(null);
  const seen = useRef(new Set<number>());
  const [you, setYou] = useState<You | null>(null);
  const [sanction, setSanction] = useState<ChatSanction | null>(null);
  const [notice, setNotice] = useState<Note | null>(null);
  const { t } = useTranslation();
  const [unit] = useSpeedUnit();
  const [more, setMore] = useState(false);
  const [text, setText] = useState("");
  // re-evaluates "is the mute over" when its time comes (the server refuses a send in force anyway)
  const [clock, setClock] = useState(() => Date.now());
  const [reported, setReported] = useState<ReadonlySet<number>>(new Set());
  const socket = useRef<WebSocket | null>(null);
  const meter = useRef(emptyMeter());
  const input = useRef<HTMLInputElement | null>(null);
  const attempt = useRef(0);
  const deleted = useRef<Set<number>>(new Set());
  const gone = useRef(false);
  const timers = useRef<{ retry?: number; ping?: number }>({});
  const openedAt = useRef(0);
  const helloSeen = useRef(false);
  const list = useRef<HTMLUListElement | null>(null);
  const stick = useRef(true);

  const add = useCallback((incoming: ChatMessage[]) => {
    incoming.forEach((m) => seen.current.add(m.id));
    setMessages((prev) => mergeMessages(prev, incoming, deleted.current));
  }, []);

  useEffect(() => {
    if (!soundEnabled) return;
    const unlock = () => sound.current.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, [soundEnabled]);
  useEffect(() => () => sound.current.close(), []);

  useEffect(() => {
    // authors of the messages and, for a moderator, the people in the reports and the sanctions
    const seeds = [...new Set([...messages, ...(reports ?? []), ...(sanctions ?? [])].map((m) => m.seed))].filter((seed) => /^[0-9a-f]{24}$/.test(seed) && !lookedUp.current.has(seed));
    for (let i = 0; i < seeds.length; i += 50) {
      const batch = seeds.slice(i, i + 50);
      batch.forEach((seed) => lookedUp.current.add(seed));
      void api.lookupAvatars(batch).then(({ seeds: found }) => setPhotos((previous) => ({ ...previous, ...Object.fromEntries(batch.map((seed) => [seed, found.includes(seed)])) }))).catch(() => batch.forEach((seed) => lookedUp.current.delete(seed)));
    }
  }, [messages, reports, sanctions]);

  const connect = useCallback(() => {
    if (gone.current) return;
    window.clearTimeout(timers.current.retry);
    window.clearInterval(timers.current.ping);
    socket.current?.close();
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/api/v1/chat/ws`);
    } catch {
      setStatus("offline");
      return;
    }
    socket.current = ws;
    ws.onopen = () => {
      openedAt.current = Date.now();
      setStatus("connected");
      // a heartbeat the runtime answers by itself: it never wakes the room or touches its storage
      timers.current.ping = window.setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), PING_MS);
    };
    ws.onmessage = (e) => {
      if (socket.current !== ws) return;
      if (typeof e.data !== "string" || e.data === "pong") return;
      let ev: ChatServerEvent;
      try {
        ev = JSON.parse(e.data) as ChatServerEvent;
      } catch {
        return;
      }
      if (ev.t === "hello") {
        attempt.current = 0;
        mySeed.current = ev.you.seed;
        setYou(ev.you);
        setSanction(ev.you.sanction);
        add(ev.messages);
        // the first hello says whether older messages exist; later ones (after a reconnect) must not undo pages already loaded
        setMore((m) => (helloSeen.current ? m : ev.more));
        helloSeen.current = true;
        setNotice(null);
      } else if (ev.t === "msg") {
        const notify = shouldNotifyMessage(ev.m, soundEnabledRef.current, mySeed.current, seen.current, deleted.current);
        add([ev.m]);
        if (notify) sound.current.play();
      }
      else if (ev.t === "del") {
        deleted.current.add(ev.id);
        setMessages((prev) => prev.filter((m) => m.id !== ev.id));
        setReports((r) => r && r.filter((x) => x.id !== ev.id));
      } else if (ev.t === "avatarRemoved") setPhotos((p) => ({ ...p, [ev.seed]: false }));
      else if (ev.t === "error") setNotice(chatError(ev));
      else if (ev.t === "sanction") {
        // only the sanction changes; whether the identity may write at all (signed in, confirmed address) stays what the server said in hello
        setSanction(ev.sanction);
      } else if (ev.t === "reported") {
        setReported((s) => new Set(s).add(ev.id));
        setNotice(note("chat.thanks"));
      } else if (ev.t === "reports") setReports(ev.items);
      else if (ev.t === "sanctions") setSanctions(ev.items);
    };
    ws.onclose = (e) => {
      window.clearInterval(timers.current.ping);
      if (gone.current || socket.current !== ws) return;
      const action = actionForClose(e.code);
      if (action === "stop-full") return setStatus("full");
      if (action === "stop") return setStatus("elsewhere");
      // an immediate reconnect only after a connection that lived a while (a loop of instant closes must back off)
      const lived = Date.now() - openedAt.current > 5000;
      if (action === "retry-now" && lived) {
        attempt.current = 0;
        timers.current.retry = window.setTimeout(connect, 300);
        return setStatus("reconnecting");
      }
      attempt.current += 1;
      if (attempt.current > MAX_TRIES) return setStatus("offline");
      setStatus("reconnecting");
      timers.current.retry = window.setTimeout(connect, backoffMs(attempt.current - 1));
    };
  }, [add]);

  useEffect(() => {
    gone.current = false;
    connect();
    // a sign-in or sign-out in the header: connect again as the new identity (the room closes the old socket on logout itself)
    const again = () => {
      attempt.current = 0;
      connect();
    };
    const online = () => socket.current?.readyState !== WebSocket.OPEN && again();
    window.addEventListener("tg:auth", again);
    window.addEventListener("online", online);
    return () => {
      gone.current = true;
      window.clearTimeout(timers.current.retry);
      window.clearInterval(timers.current.ping);
      window.removeEventListener("tg:auth", again);
      window.removeEventListener("online", online);
      socket.current?.close(1000, "left");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the room is full or unreachable: the history can still be read over plain HTTP
  useEffect(() => {
    if ((status === "full" || status === "offline") && messages.length === 0) {
      api.fetchChatHistory().then((h) => { add(h.messages); setMore(h.more); }).catch(() => undefined);
    }
  }, [status, messages.length, add]);

  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = (event: object) => {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return setNotice(note("chat.notConnected"));
    ws.send(JSON.stringify(event));
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    const wpm = meterWpm(meter.current, value);
    send({ t: "send", text: value, ...(wpm === undefined ? {} : { wpm }) });
    meter.current = emptyMeter();
    setText("");
    setNotice(null);
  };
  /** a click on a name addresses that person, as chats have always done */
  const mention = (name: string) => {
    const next = `${text}${text && !text.endsWith(" ") ? " " : ""}${name}, `.slice(0, CHAT_MAX_CHARS);
    // the inserted name is not typing
    meter.current = { ...meter.current, last: null };
    setText(next);
    // after React has put the text in, so the caret lands behind the name
    window.requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(next.length, next.length); });
  };
  const removeAvatar = (seed: string, name: string) => {
    if (!window.confirm(t("chat.removeAvatarConfirm", { name }))) return;
    api.removeAvatarOf(seed)
      .then(() => { bumpAvatarVersion(); setPhotos((p) => ({ ...p, [seed]: false })); })
      .catch(() => setNotice(note("chat.removeAvatarFailed")));
  };
  const older = () => {
    const first = messages[0];
    if (!first) return;
    api.fetchChatHistory(first.id).then((h) => { add(h.messages); setMore(h.more); }).catch(() => setNotice(note("chat.olderFailed")));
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
          <button type="button" className="btn chat-reconnect" onClick={() => { attempt.current = 0; connect(); }}>{t("chat.reconnect")}</button>
        )}
        <label className="chat-sound"><input type="checkbox" checked={soundEnabled} onChange={(e) => { const enabled = e.target.checked; soundEnabledRef.current = enabled; setSoundEnabled(enabled); saveChatSound(enabled); if (enabled) sound.current.unlock(); }} /> {t('chat.soundNotifications')}</label>
      </div>
      <div className="card chat-card">
        {more && <button type="button" className="btn chat-older" onClick={older}>{t("chat.older")}</button>}
        <ul className="chat-list" ref={list} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }} aria-label={t("chat.messages")} data-testid="chat-list">
          {messages.length === 0 && <li className="muted chat-empty">{t("chat.empty")}</li>}
          {messages.map((m) => (
            <li key={m.id} className={`chat-row${m.seed === you?.seed ? " chat-mine" : ""}`}>
              <span className="chat-time">{time(m.at)}</span>
              <Avatar seed={m.seed} size={20} hasAvatar={photos[m.seed] ?? false} />
              {writable && m.seed !== you?.seed ? (
                <button type="button" className="chat-name chat-name-button" title={t("chat.mention", { name: m.name })} onClick={() => mention(m.name)}>{m.name}</button>
              ) : (
                <span className="chat-name">{m.name}</span>
              )}
              {admins.has(m.seed) && <AdminBadge />}
              <span className="chat-level" title={t("common.level")}>L{m.level}</span>
              {m.wpm !== undefined && <span className="chat-level" title={t("chat.wpmTitle")}>{fmtSpeed(m.wpm * 5, unit)}</span>}
              <span className="chat-text">{m.text}</span>
              <span className="chat-tools">
                {you?.seed && m.seed !== you.seed && !reported.has(m.id) && <button type="button" className="chat-link" onClick={() => send({ t: "report", id: m.id })}>{t("chat.report")}</button>}
                {role && m.seed !== you?.seed && (
                  <>
                    <button type="button" className="chat-link" onClick={() => send({ t: "delete", id: m.id })}>{t("chat.delete")}</button>
                    <button type="button" className="chat-link" onClick={() => send({ t: "mute", seed: m.seed, minutes: 10 })}>{t("chat.mute10")}</button>
                    <button type="button" className="chat-link" onClick={() => send({ t: "mute", seed: m.seed, minutes: 1440 })}>{t("chat.mute24")}</button>
                    <button type="button" className="chat-link" onClick={() => send({ t: "ban", seed: m.seed })}>{t("chat.ban")}</button>
                    {photos[m.seed] && <button type="button" className="chat-link" onClick={() => removeAvatar(m.seed, m.name)}>{t("chat.removeAvatar")}</button>}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
        {notice && <p className="chat-notice small" role="status" data-testid="chat-notice">{notice.text()}</p>}
        {needsLogin ? (
          <p className="small">{t("chat.logInToWrite")} <a href="/login" onClick={(e) => { e.preventDefault(); onNavigate("/login"); }}>{t("common.logIn")}</a></p>
        ) : hint ? (
          <p className="small muted">{hint}</p>
        ) : null}
        <ChatWelcome />
        <form className="chat-form" onSubmit={submit}>
          <input ref={input} className="ym-disable-keys" type="text" value={text} maxLength={CHAT_MAX_CHARS} onChange={(e) => { meter.current = meterStep(meter.current, text, e.target.value, performance.now()); setText(e.target.value); }} placeholder={writable ? t("chat.placeholder") : t("chat.readOnly")} disabled={!writable || status !== "connected"} aria-label={t("chat.message")} autoComplete="off" data-testid="chat-input" />
          <button type="submit" className="btn btn-primary" disabled={!writable || status !== "connected" || text.trim() === ""}>{t("chat.send")}</button>
          <span className="muted small chat-count">{text.length}/{CHAT_MAX_CHARS}</span>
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
