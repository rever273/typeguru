import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AcquisitionReport, AcquisitionRow } from "@typeguru/contracts";
import * as api from "../api";
import { errorNote } from "../i18n/errors";

const day = (offsetDays: number): string => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const percent = (part: number, whole: number): string => (whole > 0 ? `${Math.round((1000 * part) / whole) / 10}%` : "–");

type Counts = Pick<AcquisitionRow, "visitors" | "started" | "firstCompleted" | "fiveMinutes" | "registered" | "day1" | "day7">;

/** the sources report for accounts with the admin role (D139); anybody else gets the page of an unknown address */
export function Acquisition({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useTranslation();
  const [from, setFrom] = useState(day(-29));
  const [to, setTo] = useState(day(0));
  const [report, setReport] = useState<AcquisitionReport | null>(null);
  const [state, setState] = useState<"loading" | "denied" | "failed" | "ready">("loading");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let current = true;
    setState("loading");
    api
      .fetchAcquisition(from, to)
      .then((r) => {
        if (!current) return;
        setReport(r);
        setState("ready");
      })
      .catch((e: unknown) => {
        if (!current) return;
        if (e instanceof api.ApiRequestError && e.status === 404) return setState("denied");
        setProblem(errorNote(e).text());
        setState("failed");
      });
    return () => {
      current = false;
    };
  }, [from, to]);

  if (state === "denied")
    return (
      <section className="card" data-testid="not-found">
        <h2>{t("notFound.title")}</h2>
        <p className="muted">{t("notFound.text")}</p>
        <p><a className="btn btn-primary" href="/" onClick={(e) => { e.preventDefault(); onNavigate("/"); }}>{t("notFound.back")}</a></p>
      </section>
    );

  const sum = (key: keyof Counts): number => (report?.rows ?? []).reduce((n, r) => n + r[key], 0);
  const cells = (r: Counts) => (
    <>
      <td>{r.visitors}</td>
      <td>{r.started}</td>
      <td>{r.firstCompleted}</td>
      <td>{r.fiveMinutes}</td>
      <td>{r.registered}</td>
      <td>{percent(r.started, r.visitors)}</td>
      <td>{percent(r.day1, r.firstCompleted)}</td>
      <td>{percent(r.day7, r.firstCompleted)}</td>
    </>
  );

  return (
    <section className="card" data-testid="acquisition">
      <h2>{t("acquisition.title")}</h2>
      <p className="muted">{t("acquisition.note")}</p>
      <p>
        <label>{t("acquisition.from")} <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>{" "}
        <label>{t("acquisition.to")} <input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
      </p>
      {state === "loading" ? <p className="muted">{t("common.loading")}</p> : null}
      {state === "failed" ? <p role="alert">{problem}</p> : null}
      {state === "ready" && report ? (
        <>
          <p className="muted" data-testid="acquisition-quora">
            {report.quora.enabled ? t("acquisition.quora", { sent: report.quora.sent, pending: report.quora.pending, failed: report.quora.failed }) : t("acquisition.quoraOff")}
          </p>
          {report.rows.length === 0 ? (
            <p className="muted">{t("acquisition.none")}</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("acquisition.source")}</th>
                    <th>{t("acquisition.medium")}</th>
                    <th>{t("acquisition.campaign")}</th>
                    <th>{t("acquisition.visitors")}</th>
                    <th>{t("acquisition.started")}</th>
                    <th>{t("acquisition.firstDone")}</th>
                    <th>{t("acquisition.fiveMin")}</th>
                    <th>{t("acquisition.registered")}</th>
                    <th>{t("acquisition.rate")}</th>
                    <th>{t("acquisition.day1")}</th>
                    <th>{t("acquisition.day7")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={`${r.source}|${r.medium}|${r.campaign}`}>
                      <td>{r.source}</td>
                      <td>{r.medium || "–"}</td>
                      <td>{r.campaign || "–"}</td>
                      {cells(r)}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={3}>{t("acquisition.total")}</th>
                    {cells({ visitors: sum("visitors"), started: sum("started"), firstCompleted: sum("firstCompleted"), fiveMinutes: sum("fiveMinutes"), registered: sum("registered"), day1: sum("day1"), day7: sum("day7") })}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
