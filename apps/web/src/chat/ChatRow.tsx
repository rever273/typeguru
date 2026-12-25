/** One line of the chat: the time, the person and the text. */
import { useTranslation } from "react-i18next";
import { fmtSpeed } from "../components/KeyMeters";
import type { ChatMessage } from "@typeguru/contracts";
import { currentLocale } from "../i18n";
import { AdminBadge } from "../components/AdminBadge";
import { Avatar } from "../components/Avatar";
import type { SpeedUnit } from "../components/KeyMeters";
import type { You } from "./useChatRoom";

export const time = (at: number) => new Date(at).toLocaleTimeString(currentLocale(), { hour: "2-digit", minute: "2-digit" });

/** one message; the names of others are buttons while the person may write, and a moderator has tools of their own */
export function ChatRow({ message: m, you, writable, isAdmin, hasAvatar, reported, unit, onMention, onRemoveAvatar, send }: {
  message: ChatMessage;
  you: You | null;
  writable: boolean;
  isAdmin: boolean;
  hasAvatar: boolean;
  /** this person has reported it already */
  reported: boolean;
  unit: SpeedUnit;
  onMention: (name: string) => void;
  onRemoveAvatar: (seed: string, name: string) => void;
  send: (event: object) => void;
}) {
  const { t } = useTranslation();
  const role = you?.role ?? null;
  return (
    <li className={`chat-row${m.seed === you?.seed ? " chat-mine" : ""}`}>
      <span className="chat-time">{time(m.at)}</span>
      <Avatar seed={m.seed} size={20} hasAvatar={hasAvatar} />
      {writable && m.seed !== you?.seed ? (
        <button type="button" className="chat-name chat-name-button" title={t("chat.mention", { name: m.name })} onClick={() => onMention(m.name)}>{m.name}</button>
      ) : (
        <span className="chat-name">{m.name}</span>
      )}
      {isAdmin && <AdminBadge />}
      <span className="chat-level" title={t("common.level")}>L{m.level}</span>
      {m.wpm !== undefined && <span className="chat-level" title={t("chat.wpmTitle")}>{fmtSpeed(m.wpm * 5, unit)}</span>}
      <span className="chat-text">{m.text}</span>
      <span className="chat-tools">
        {you?.seed && m.seed !== you.seed && !reported && <button type="button" className="chat-link" onClick={() => send({ t: "report", id: m.id })}>{t("chat.report")}</button>}
        {role && m.seed !== you?.seed && (
          <>
            <button type="button" className="chat-link" onClick={() => send({ t: "delete", id: m.id })}>{t("chat.delete")}</button>
            <button type="button" className="chat-link" onClick={() => send({ t: "mute", seed: m.seed, minutes: 10 })}>{t("chat.mute10")}</button>
            <button type="button" className="chat-link" onClick={() => send({ t: "mute", seed: m.seed, minutes: 1440 })}>{t("chat.mute24")}</button>
            <button type="button" className="chat-link" onClick={() => send({ t: "ban", seed: m.seed })}>{t("chat.ban")}</button>
            {hasAvatar && <button type="button" className="chat-link" onClick={() => onRemoveAvatar(m.seed, m.name)}>{t("chat.removeAvatar")}</button>}
          </>
        )}
      </span>
    </li>
  );
}
