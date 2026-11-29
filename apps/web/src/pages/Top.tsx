import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import * as api from "../api";
import i18n from "../i18n";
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

/** The three boards of the accounts: Level, Speed and Accuracy. A guest sees them too and is told how to appear. */
export function Top({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [board, setBoard] = useState<TopBoard>("level");
  const [hideGuests, setHideGuests] = useState(false);
  const [data, setData] = useState<TopResponse | null>(null);
  const [error, setError] = useState<Note | null>(null);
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
  const line = (r: TopRow, mine: boolean) => (
    <tr key={`${r.rank}-${r.seed}-${r.langs.join()}`} className={mine ? "top-me" : undefined} data-testid={mine ? "top-row-me" : "top-row"}>
      <td>{r.rank > 0 ? r.rank : "—"}</td>
      <td className="top-person"><Avatar seed={r.seed} hasAvatar={r.hasAvatar} /> <span>{r.name}{r.guest && ` (${t("top.temporary")})`}</span> {r.country && <Flag code={r.country} />}</td>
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
      <p className="muted small">{t(current.hint)}</p>
      {data && board !== "level" && !data.mySeed && <p className="small" data-testid="top-guest-hint">{t("top.guestHint")} <a href="/login" onClick={(e) => { e.preventDefault(); onNavigate("/login"); }}>{t("common.logIn")}</a></p>}
      {error && <p role="alert">{error.text()}</p>}
      {!data && !error && <p className="muted">{t("common.loading")}</p>}
      {board === "level" && <label className="top-filter"><input type="checkbox" checked={hideGuests} onChange={(e) => setHideGuests(e.target.checked)} /> {t("top.hideGuests")}</label>}
      {data && data.rows.length === 0 && <p className="card muted" data-testid="top-empty">{t(hideGuests && board === "level" ? "top.emptyRegistered" : "top.empty")}</p>}
      {data && data.rows.length > 0 && (
        <div className="card">
          <table className="data-table top-table">
            <thead>
              <tr>
                <th>#</th><th>{t("top.typist")}</th><th>{t("top.layout")}</th><th>{t("common.level")}</th>
                {board === "level" && <th>XP</th>}
                <th>WPM</th><th>{t("common.accuracy")}</th>
                {withOpen && <th>{t("top.openKeys")}</th>}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => line(r, r.seed === data.mySeed))}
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
