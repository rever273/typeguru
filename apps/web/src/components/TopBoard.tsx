import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TypingLanguage } from "@typeguru/contracts";
import type { Note } from "../i18n/errors";
import { AdminBadge, useAdminSeeds } from "./AdminBadge";
import { Avatar } from "./Avatar";
import { Flag } from "./Flag";
import { boardLines, type Ranked } from "./topOrder";
import { TopList, usePhone } from "./TopList";
import { Place } from "./Place";
import { TYPING } from "./typingLanguages";
import { LevelEmblem, levelTitle } from "./XpBadge";

/** what every board knows about the person of a row */
export interface BoardRow extends Ranked {
  hasAvatar?: boolean;
  name: string;
  country: string | null;
  level: number;
  demo?: boolean;
  langs: TypingLanguage[];
}

export interface BoardColumn<R, O extends string> {
  key: string;
  head: string;
  title?: string;
  className?: string;
  /** columns next to each other with the same group stand under one head (an empty text: under an empty one) */
  group?: string;
  cell: (row: R) => ReactNode;
  cellTitle?: (row: R) => string;
  /** the order of the board this column stands for */
  order?: O;
  /** the figure of the order; null = the row has none and stays after the others, whichever way the list is turned */
  value?: (row: R) => number | null;
  /** the order on a phone: its button, the figure on the right with a note under it, a few words under the name */
  phone?: { label?: string; value?: (row: R) => ReactNode; note: (row: R) => ReactNode; about: (row: R) => ReactNode };
}

interface Props<R, O extends string> {
  board: { data: { rows: R[]; me: R | R[] | null; mySeed: string | null } | null; stale: boolean; error: Note | null };
  columns: readonly BoardColumn<R, O>[];
  /** the order the board opens with */
  first: O;
  /** the order inside a layout; without it the one chosen last */
  insideLayout?: O;
  /** the name of an order in the ranks of the rows */
  rankOf?: (order: O) => string;
  personHead: string;
  empty: string;
  testId: string;
  onOpen?: (row: R) => void;
}

const layoutName = (lang: string): string => TYPING[lang as TypingLanguage].name;

/** the name cell: the name, and under it the country and the title of the level; with `onOpen` it opens the person's card */
function Person({ row: r, mine, onOpen }: { row: BoardRow; mine: boolean; onOpen?: () => void }) {
  const { t } = useTranslation();
  const admins = useAdminSeeds();
  const inner = (
    <>
      <Avatar seed={r.seed} hasAvatar={r.hasAvatar ?? false} size={36} />
      <span className="top-person-lines">
        <span className="top-person-name">
          <span>{r.name}</span>
          {admins.has(r.seed) && <AdminBadge />}
          {mine && <small className="badge top-you">{t("top.you")}</small>}
          {r.demo && !r.name.endsWith(" (Demo)") && <small className="badge muted">{t("top.demo")}</small>}
        </span>
        <span className="top-person-about">
          {r.country ? <Flag code={r.country} /> : <span className="top-no-flag" title={t("top.noCountry")}><i className="pi pi-globe" aria-hidden="true" /></span>}
          <span>{levelTitle(r.level)}</span>
        </span>
      </span>
    </>
  );
  return (
    <td className="top-person">
      {onOpen ? <button type="button" className="top-person-button" onClick={onOpen} title={t("top.cardOpen", { name: r.name })} data-testid="top-person">{inner}</button> : <span className="top-person-button">{inner}</span>}
    </td>
  );
}

/** the level and the layouts of a person, the same in every board */
export function usePersonColumns(group?: string): { level: BoardColumn<BoardRow, never>; layout: BoardColumn<BoardRow, never> } {
  const { t } = useTranslation();
  return {
    level: { key: "level", head: t("common.level"), group, className: "top-level", cell: (r) => <><LevelEmblem level={r.level} /><span className="visually-hidden">{r.level}</span></> },
    layout: {
      key: "layout", head: t("top.layout"), group,
      cell: (r) => (
        <span className="top-layouts">
          {r.langs.map((l) => <span key={l} title={layoutName(l)}><Flag code={TYPING[l].flag} decorative /><span className="visually-hidden">{layoutName(l)}</span></span>)}
        </span>
      ),
    },
  };
}

/** A board of Top: the same loading, orders, places, own row, table and phone list for Practice, Test and Builders; a board says only what its columns are. */
export function TopBoard<R extends BoardRow, O extends string>({ board: { data, stale, error }, columns, first, insideLayout, rankOf = (o) => o, personHead, empty, testId, onOpen }: Props<R, O>) {
  const { t } = useTranslation();
  const phone = usePhone();
  // a second click on the same column turns the list over; ordered by layout, a figure decides inside one
  const [sort, setSort] = useState({ column: first as string, order: first, ascending: false });
  if (error) return <p role="alert">{error.text()}</p>;
  // the place of the list is kept: without it the scrollbar and the footer would move the whole page when the list comes
  if (!data) return <p className="muted board-loading">{t("common.loading")}</p>;
  // a phone has no button for the layouts
  const byLayout = sort.column === "layout" && !phone;
  const order = byLayout && insideLayout ? insideLayout : sort.order;
  const by = (column: BoardColumn<R, O>) => setSort((s) => ({ column: column.key, order: column.order ?? s.order, ascending: s.column === column.key && !s.ascending }));
  const figure = columns.find((c) => c.order === order)!;
  const lines = boardLines(data.rows, [data.me ?? []].flat() as R[], rankOf(order), data.mySeed, { ascending: sort.ascending, layoutName: byLayout ? layoutName : undefined, hasFigure: (r) => figure.value!(r) !== null });
  if (lines.length === 0) return <p className="card muted" data-testid="top-empty">{empty}</p>;

  if (phone) {
    const { phone: shown } = figure;
    const items = lines.map(({ row, place, mine, foot }) => ({
      ...row, key: `${row.seed}-${row.langs.join()}`, hasAvatar: row.hasAvatar ?? false, rank: place, mine, foot, onOpen: onOpen && (() => onOpen(row)),
      value: (shown?.value ?? figure.cell)(row), note: shown?.note(row), about: shown?.about(row),
    }));
    const orders = columns.filter((c) => c.phone).map((c) => ({ id: c.key, label: c.phone!.label ?? c.head, on: c === figure, onSort: () => by(c) }));
    return <TopList rows={items.filter((r) => !r.foot)} last={items.find((r) => r.foot)} orders={orders} ascending={sort.ascending} stale={stale} />;
  }

  const head = (c: BoardColumn<R, O>, rowSpan?: number, className?: string) => {
    const on = sort.column === c.key;
    return (
      <th key={c.key} scope="col" rowSpan={rowSpan} className={className} title={c.title} aria-sort={on ? (sort.ascending ? "ascending" : "descending") : undefined}>
        {c.order || c.key === "layout"
          ? <button type="button" className="top-sort" onClick={() => by(c)} data-testid={`top-sort-${c.key}`}>{c.head} <i className={`pi ${on ? (sort.ascending ? "pi-sort-up" : "pi-sort-down") : "pi-sort-alt"}`} aria-hidden="true" /></button>
          : c.head}
      </th>
    );
  };
  const grouped = columns.filter((c) => c.group !== undefined);
  const span = grouped.length ? 2 : undefined;
  return (
    <div className={`card top-table-card${stale ? " top-stale" : ""}`} aria-busy={stale}>
      <table className="data-table top-table" data-testid={testId}>
        <thead>
          <tr>
            <th scope="col" rowSpan={span}>#</th>
            <th scope="col" rowSpan={span}>{personHead}</th>
            {columns.map((c, i) => {
              if (c.group === undefined) return head(c, span, c.className);
              if (i > 0 && columns[i - 1]!.group === c.group) return null;
              const width = grouped.filter((g) => g.group === c.group).length;
              return c.group ? <th key={c.key} scope="colgroup" colSpan={width} className="top-group">{c.group}</th> : <th key={c.key} colSpan={width} />;
            })}
          </tr>
          {grouped.length > 0 && <tr>{grouped.map((c) => head(c))}</tr>}
        </thead>
        <tbody>
          {lines.map(({ row, place, mine, foot }) => (
            <tr key={foot ? "me" : `${row.seed}-${row.langs.join()}`} className={mine ? "top-me" : undefined} data-testid={foot ? "top-row-me" : "top-row"}>
              <td className="top-place"><Place place={place} size={25} /></td>
              <Person row={row} mine={mine} onOpen={onOpen && (() => onOpen(row))} />
              {columns.map((c) => <td key={c.key} className={c.className} title={c.cellTitle?.(row)}>{c.cell(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
