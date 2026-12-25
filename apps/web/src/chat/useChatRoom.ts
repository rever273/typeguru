/** The page's side of the chat room: the socket with its reconnects, the messages, and what the room says about this person. */
import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_MAX_CHARS, type ChatMessage, type ChatReport, type ChatSanction, type ChatSanctionRow, type ChatServerEvent } from "@typeguru/contracts";
import * as api from "../api";
import i18n from "../i18n";
import { note, type Note } from "../i18n/errors";
import { actionForClose, backoffMs, MAX_TRIES, mergeMessages, shouldNotifyMessage } from "./logic";
import { ChatNotificationSound, readChatSound, saveChatSound } from "./notificationSound";

type Status = "connecting" | "connected" | "reconnecting" | "offline" | "full" | "elsewhere";
export type You = Extract<ChatServerEvent, { t: "hello" }>["you"];

const PING_MS = 50_000;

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

/** the notification sound: its switch, and a sound the browser allows only after the page was used */
function useChatSound() {
  const [soundEnabled, setSoundEnabled] = useState(readChatSound);
  const soundEnabledRef = useRef(soundEnabled);
  const sound = useRef(new ChatNotificationSound());

  useEffect(() => {
    if (!soundEnabled) return;
    const unlock = () => sound.current.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, [soundEnabled]);
  useEffect(() => () => sound.current.close(), []);
  const change = (enabled: boolean) => {
    soundEnabledRef.current = enabled;
    setSoundEnabled(enabled);
    saveChatSound(enabled);
    if (enabled) sound.current.unlock();
  };
  return { soundEnabled, soundEnabledRef, sound, change };
}

export function useChatRoom() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [photos, setPhotos] = useState<Record<string, boolean>>({});
  const lookedUp = useRef(new Set<string>());
  const [reports, setReports] = useState<ChatReport[] | null>(null);
  const [sanctions, setSanctions] = useState<ChatSanctionRow[] | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const { soundEnabled, soundEnabledRef, sound, change: changeSound } = useChatSound();
  const mySeed = useRef<string | null>(null);
  const seen = useRef(new Set<number>());
  const [you, setYou] = useState<You | null>(null);
  const [sanction, setSanction] = useState<ChatSanction | null>(null);
  const [notice, setNotice] = useState<Note | null>(null);
  const [more, setMore] = useState(false);
  const [reported, setReported] = useState<ReadonlySet<number>>(new Set());
  const socket = useRef<WebSocket | null>(null);
  const attempt = useRef(0);
  const deleted = useRef<Set<number>>(new Set());
  const gone = useRef(false);
  const timers = useRef<{ retry?: number; ping?: number }>({});
  const openedAt = useRef(0);
  const helloSeen = useRef(false);

  const add = useCallback((incoming: ChatMessage[]) => {
    incoming.forEach((m) => seen.current.add(m.id));
    setMessages((prev) => mergeMessages(prev, incoming, deleted.current));
  }, []);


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

  const send = (event: object) => {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return setNotice(note("chat.notConnected"));
    ws.send(JSON.stringify(event));
  };
  const older = () => {
    const first = messages[0];
    if (!first) return;
    api.fetchChatHistory(first.id).then((h) => { add(h.messages); setMore(h.more); }).catch(() => setNotice(note("chat.olderFailed")));
  };
  const reconnect = () => {
    attempt.current = 0;
    connect();
  };
  return { messages, photos, setPhotos, reports, setReports, sanctions, setSanctions, status, soundEnabled, changeSound, you, sanction, notice, setNotice, more, reported, send, older, reconnect };
}
