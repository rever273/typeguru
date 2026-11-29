import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChatClientEvent, ChatReport, ChatSanctionRow } from "@typeguru/contracts";
import { Avatar } from "./Avatar";

type View = "reports" | "sanctions";

function Action({ icon, label, danger = false, onClick }: { icon: string; label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`mod-action${danger ? " mod-danger" : ""}`} onClick={onClick}>
      <i className={`pi ${icon}`} aria-hidden="true" /> {label}
    </button>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="mod-empty"><i className="pi pi-check-circle" aria-hidden="true" /> {text}</p>;
}

/**
 * The moderators' panel under the chat: the open reports or the mutes and bans in force, one at a time. The room decides who may do what;
 * this only sends the requests. `onRemoved` takes an entry off the list at once, before the room's answer.
 */
export function ChatModeration({ reports, sanctions, photos, ownSeed, onRemoveAvatar, send, onUnban, onDismiss, nameOf, timeOf }: {
  reports: ChatReport[] | null;
  sanctions: ChatSanctionRow[] | null;
  /** which of the seeds the chat has looked up have a photo */
  photos: Record<string, boolean>;
  ownSeed: string | null;
  onRemoveAvatar: (seed: string, name: string) => void;
  send: (event: ChatClientEvent) => void;
  onUnban: (seed: string) => void;
  onDismiss: (id: number) => void;
  nameOf: (name: string) => string;
  timeOf: (at: number) => string;
}) {
  const { t } = useTranslation();
  const [view, setView] = useState<View | null>(null);
  // a list is asked for again every time its tab is pressed
  const show = (next: View) => { setView(next); send({ t: next }); };
  const removeAvatar = (seed: string, name: string) =>
    photos[seed] && seed !== ownSeed ? <Action icon="pi-image" label={t("chat.removeAvatar")} danger onClick={() => onRemoveAvatar(seed, name)} /> : null;
  const tab = (id: View, icon: string, label: string, count: number | undefined) => (
    <button type="button" role="tab" aria-selected={view === id} className={view === id ? "on" : ""} onClick={() => show(id)} data-testid={`mod-tab-${id}`}>
      <i className={`pi ${icon}`} aria-hidden="true" /> {label}
      {count !== undefined && count > 0 && <span className="mod-count">{count}</span>}
    </button>
  );

  return (
    <div className="card chat-mod" data-testid="chat-mod">
      <div className="mod-head">
        <h3><i className="pi pi-shield" aria-hidden="true" /> {t("chat.moderation")}</h3>
        <div className="segmented mod-tabs" role="tablist" aria-label={t("chat.moderation")}>
          {tab("reports", "pi-flag", t("chat.showReports"), reports?.length)}
          {tab("sanctions", "pi-ban", t("chat.showSanctions"), sanctions?.length)}
        </div>
      </div>

      {view === "reports" && reports && (reports.length === 0 ? <Empty text={t("chat.noReports")} /> : (
        <ul className="mod-list">
          {reports.map((r) => (
            <li key={r.id} className="mod-item">
              <Avatar seed={r.seed} size={32} hasAvatar={photos[r.seed] ?? false} />
              <div className="mod-body">
                <p className="mod-who"><strong>{r.name}</strong> <span className="mod-badge">{t("chat.reportCount", { count: r.reports })}</span> <span className="muted small">{timeOf(r.at)}</span></p>
                <blockquote className="mod-text">{r.text}</blockquote>
                <div className="mod-actions">
                  <Action icon="pi-trash" label={t("chat.delete")} danger onClick={() => send({ t: "delete", id: r.id })} />
                  <Action icon="pi-times" label={t("chat.dismiss")} onClick={() => { send({ t: "dismiss", id: r.id }); onDismiss(r.id); }} />
                  <Action icon="pi-volume-off" label={t("chat.mute10")} onClick={() => send({ t: "mute", seed: r.seed, minutes: 10 })} />
                  <Action icon="pi-ban" label={t("chat.ban")} danger onClick={() => send({ t: "ban", seed: r.seed })} />
                  {removeAvatar(r.seed, r.name)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ))}

      {view === "sanctions" && sanctions && (sanctions.length === 0 ? <Empty text={t("chat.noSanctions")} /> : (
        <ul className="mod-list" data-testid="chat-sanctions">
          {sanctions.map((s) => (
            <li key={`${s.seed}-${s.kind}`} className="mod-item mod-item-row">
              <Avatar seed={s.seed} size={32} hasAvatar={photos[s.seed] ?? false} />
              <div className="mod-body">
                <p className="mod-who"><strong>{nameOf(s.name)}</strong> <span className={`mod-badge${s.kind === "ban" ? " mod-badge-danger" : ""}`}>{s.kind === "ban" ? t("chat.isBanned") : t("chat.mutedUntil", { time: s.until ? timeOf(s.until) : "?" })}</span></p>
              </div>
              {removeAvatar(s.seed, nameOf(s.name))}
              <Action icon="pi-unlock" label={t("chat.unban")} onClick={() => { send({ t: "unban", seed: s.seed }); onUnban(s.seed); }} />
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
