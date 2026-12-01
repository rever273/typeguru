import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { TOP_MIN_OPEN, TOP_WINDOW } from "@typeguru/core";
import * as api from "../api";
import i18n, { currentLocale } from "../i18n";
import { errorNote, type Note } from "../i18n/errors";
import type { TopBoard, TopResponse, TopRow } from "../api";
import { Avatar } from "../components/Avatar";
import { Flag } from "../components/Flag";
import { TYPING } from "../components/typingLanguages";

const BOARDS: Array<{ id: TopBoard; label: string; hint: string; icon: string }> = [
  { id: "level", label: "common.level", icon: "pi-star", hint: "top.hintLevel" },
  { id: "speed", label: "top.speed", icon: "pi-bolt", hint: "top.hintSpeed" },
  { id: "accuracy", label: "common.accuracy", icon: "pi-bullseye", hint: "top.hintAccuracy" },
];

const fmtNum = (v: number | null, digits = 1) => (v === null ? "—" : v.toFixed(digits));

const yourBest = (board: TopBoard, r: TopRow): string => (board === "level" ? i18n.t("top.bestLevel", { xp: r.xp, level: r.level }) : board === "speed" ? i18n.t("top.bestSpeed", { value: fmtNum(r.wpm) }) : i18n.t("top.bestAccuracy", { value: fmtNum(r.accuracy) }));
const entryText = (board: TopBoard, v: number): string => (board === "level" ? i18n.t("top.entryLevel", { value: v }) : board === "speed" ? i18n.t("top.entrySpeed", { value: v.toFixed(1) }) : i18n.t("top.entryAccuracy", { value: v.toFixed(1) }));

type SortColumn = "rank" | "name" | "langs" | "level" | "xp" | "wpm" | "accuracy" | "open";
type Sort = { column: SortColumn; ascending: boolean };

const rankSort: Sort = { column: "rank", ascending: true };
const qualification = { open: TOP_MIN_OPEN, lessons: TOP_WINDOW };

/** The three boards of the accounts: Level, Speed and Accuracy. A guest sees them too and is told how to appear. */
export function Top({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [board, setBoard] = useState<TopBoard>("level");
  const [hideGuests, setHideGuests] = useState(false);
  const [data, setData] = useState<TopResponse | null>(null);
  const [error, setError] = useState<Note | null>(null);
  const [sorts, setSorts] = useState<Partial<Record<TopBoard, Sort>>>({});
  const { t } = useTranslation();

  useEffect(() => {
    let off = false;
    setData(null);
    setError(null);
    api.fetchTop(board, hideGuests)
      .then((r) => { if (!off) setData(r); })
      .catch((e) => { if (!off) setError(errorNote(e)); });
    return () => { off = true; };
  }, [board, hideGuests]);

  const current = BOARDS.find((b) => b.id === board)!;
  const withOpen = board !== "level";
  const sort = sorts[board] ?? rankSort;
  const sortValue = (row: TopRow) => sort.column === "langs"
    ? row.langs.map((language) => TYPING[language].name).join(", ")
    : row[sort.column];
  const rows = data?.rows.slice().sort((a, b) => {
    const av = sortValue(a);
    const bv = sortValue(b);
    if (av == null) return bv == null ? a.rank - b.rank : 1;
    if (bv == null) return -1;
    const order = typeof av === "number" && typeof bv === "number"
      ? av - bv
      : String(av).localeCompare(String(bv), currentLocale());
    return order === 0 ? a.rank - b.rank : order * (sort.ascending ? 1 : -1);
  });
  const header = (column: SortColumn, label: string, title?: string) => {
    const active = sort.column === column;
    const ascending = active ? !sort.ascending : column === "rank" || column === "name" || column === "langs";
    return (
      <th scope="col" aria-sort={active ? (sort.ascending ? "ascending" : "descending") : undefined}>
        <button type="button" className="top-sort" onClick={() => setSorts((previous) => ({ ...previous, [board]: { column, ascending } }))} title={title}>
          {label} <i className={`pi ${active ? (sort.ascending ? "pi-sort-up" : "pi-sort-down") : "pi-sort-alt"}`} aria-hidden="true" />
        </button>
      </th>
    );
  };
  const line = (r: TopRow, mine: boolean) => (
    <tr key={`${r.rank}-${r.seed}-${r.langs.join()}`} className={mine ? "top-me" : undefined} data-testid={mine ? "top-row-me" : "top-row"}>
      <td>{r.rank > 0 ? r.rank : "—"}</td>
      <td className="top-person">
        <Avatar seed={r.seed} hasAvatar={r.hasAvatar} />{" "}
        <span>{r.name}{r.guest && ` (${t("top.temporary")})`}</span>{" "}
        {r.demo && !r.name.endsWith(" (Demo)") && <small className="badge muted">{t("top.demo")}</small>}
        {r.country && <Flag code={r.country} />}
      </td>
      <td><span className="top-layouts">{r.langs.map((l) => <span key={l} title={TYPING[l].name}><Flag code={TYPING[l].flag} decorative /><span className="visually-hidden">{TYPING[l].name}</span></span>)}</span></td>
      <td>{r.level}</td>
      {board === "level" && <td>{r.xp}</td>}
      <td>{fmtNum(r.wpm)}</td>
      <td>{r.accuracy === null ? "—" : `${r.accuracy.toFixed(1)}%`}</td>
      {withOpen && <td>{r.open ?? "—"}</td>}
    </tr>
  );

  return (
    <section aria-label={t("nav.top")} className="top-page ym-hide-content">
      <div className="tab-group" role="tablist" aria-label={t("top.board")}>
        {BOARDS.map((b) => (
          <button key={b.id} type="button" role="tab" aria-selected={board === b.id} className={`tab${board === b.id ? " tab-on" : ""}`} onClick={() => setBoard(b.id)} data-testid={`top-tab-${b.id}`}><i className={`pi ${b.icon}`} aria-hidden="true" /> {t(b.label)}</button>
        ))}
      </div>
      <p className="muted small">{t(current.hint, qualification)}</p>
      {data && board !== "level" && !data.mySeed && <p className="small" data-testid="top-guest-hint">{t("top.guestHint")} <a href="/login" onClick={(e) => { e.preventDefault(); onNavigate("/login"); }}>{t("common.logIn")}</a></p>}
      {error && <p role="alert">{error.text()}</p>}
      {!data && !error && <p className="muted">{t("common.loading")}</p>}
      {board === "level" && <label className="top-filter"><input type="checkbox" checked={hideGuests} onChange={(e) => setHideGuests(e.target.checked)} /> {t("top.hideGuests")}</label>}
      {rows?.length === 0 && <p className="card muted" data-testid="top-empty">{t(board === "level" ? (hideGuests ? "top.emptyRegistered" : "top.emptyLevel") : "top.empty", qualification)}</p>}
      {data && data.rows.length > 0 && (
        <div className="card">
          <table className="data-table top-table">
            <thead>
              <tr>
                {header("rank", "#")}{header("name", t("top.typist"))}{header("langs", t("top.layout"))}{header("level", t("common.level"))}
                {board === "level" && header("xp", "XP")}
                {header("wpm", "WPM")}{header("accuracy", t("common.accuracy"))}
                {withOpen && header("open", t("top.openKeys"), t("top.openKeysTip"))}
              </tr>
            </thead>
            <tbody>
              {rows?.map((r) => line(r, r.seed === data.mySeed))}
              {data.me && line(data.me.row, true)}
            </tbody>
          </table>
        </div>
      )}
      {data && data.me && (
        <p className="small muted" data-testid="top-entry">
          {t("top.yourBest", { value: yourBest(board, data.me.row) })}{" "}
          {data.me.entryRequirement === null ? t("top.freePlaces") : t("top.toEnter", { value: entryText(board, data.me.entryRequirement) })}
        </p>
      )}
    </section>
  );
}
