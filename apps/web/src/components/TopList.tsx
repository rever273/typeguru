import { useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TypingLanguage } from "@typeguru/contracts";
import { Avatar } from "./Avatar";
import { AdminBadge, useAdminSeeds } from "./AdminBadge";
import { Flag } from "./Flag";
import { LevelEmblem } from "./XpBadge";
import { TYPING } from "./typingLanguages";

const query = typeof window === "undefined" ? undefined : window.matchMedia?.("(max-width: 1020px)");
/** a screen too narrow for the widest table (Test, ten columns): Top shows a list there */
export const usePhone = (): boolean => useSyncExternalStore((changed) => { query?.addEventListener("change", changed); return () => query?.removeEventListener("change", changed); }, () => query?.matches ?? false, () => false);

export interface ListRow {
  key: string;
  seed: string;
  hasAvatar: boolean;
  name: string;
  level: number;
  langs: readonly TypingLanguage[];
  rank: number | undefined;
  mine: boolean;
  /** the figure the list is ordered by, and what stands under it */
  value: ReactNode;
  note: ReactNode;
  /** a few words under the name */
  about: ReactNode;
  onOpen?: () => void;
}

export interface ListOrder {
  id: string;
  label: string;
  on: boolean;
  onSort: () => void;
}

/**
 * Top on a phone: one figure at a time. The buttons choose it and with it the order; a person is one line with the place, the face with the level,
 * the name and that figure, the rest is on the person's card. `last` is the caller's own row from beyond the list.
 */
export function TopList({ rows, last, orders, ascending = false, stale = false }: { rows: readonly ListRow[]; last?: ListRow | null; orders?: readonly ListOrder[]; ascending?: boolean; stale?: boolean }) {
  const { t } = useTranslation();
  const admins = useAdminSeeds();
  const line = (r: ListRow, foot = false) => {
    const inner = (
      <>
        <span className={`top-list-rank${r.rank && r.rank <= 3 ? ` top-list-rank-${r.rank}` : ""}`}>{r.rank ?? "—"}</span>
        <span className="top-list-face"><Avatar seed={r.seed} hasAvatar={r.hasAvatar} size={42} /><LevelEmblem level={r.level} /><span className="visually-hidden">{t("common.level")} {r.level}</span></span>
        <span className="top-list-who">
          <span className="top-list-name"><b>{r.name}</b>{admins.has(r.seed) && <AdminBadge />}{r.mine && <small className="badge top-you">{t("top.you")}</small>}</span>
          <span className="top-list-about">
            {r.langs.map((l) => <span key={l} className="top-list-flag"><Flag code={TYPING[l].flag} decorative /><span className="visually-hidden">{TYPING[l].name}</span></span>)}
            <span>{r.about}</span>
          </span>
        </span>
        <span className="top-list-value"><b>{r.value}</b><small>{r.note}</small></span>
      </>
    );
    return (
      <li key={foot ? "me" : r.key} className={`${r.mine ? "top-list-me" : ""}${foot ? " top-list-foot" : ""}`} data-testid={foot ? "top-row-me" : "top-row"}>
        {r.onOpen ? <button type="button" onClick={r.onOpen} title={t("top.cardOpen", { name: r.name })} data-testid="top-person">{inner}</button> : <div>{inner}</div>}
      </li>
    );
  };
  return (
    <div className={stale ? "top-stale" : undefined} aria-busy={stale}>
      {orders && (
        <div className="top-list-orders" role="group" aria-label={t("top.order")}>
          {orders.map((o) => (
            <button key={o.id} type="button" aria-pressed={o.on} onClick={o.onSort} data-testid={`top-sort-${o.id}`}>
              {o.label}{o.on && <i className={`pi ${ascending ? "pi-sort-up" : "pi-sort-down"}`} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
      <ol className="top-list">
        {rows.map((r) => line(r))}
        {last && line(last, true)}
      </ol>
    </div>
  );
}
