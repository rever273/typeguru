import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fmtDuration } from "../format";
import { fmtSpeed, useSpeedUnit } from "./KeyMeters";
import i18n from "../i18n";
import { dismissItem, retryNow, useQueueItems } from "../queue/queueRuntime";
import { BACKOFF_MS, MAX_ATTEMPTS, TRIES_REASON, type LocalSummary, type QueueItem } from "../queue/resultQueue";

/** the stored reason is English (it is kept in the browser); the server's own words are only shown in English */
const failedReason = (item: QueueItem): string => {
  if (item.attempts >= MAX_ATTEMPTS && item.reason === TRIES_REASON) return i18n.t("unsaved.tooManyTries");
  return i18n.language === "en" ? (item.reason ?? "") : i18n.t("unsaved.refused");
};

/** the results of this person that the server has not taken yet: honest status, never shown as saved */
export function UnsavedNotice() {
  const items = useQueueItems();
  const { t } = useTranslation();
  const [unit] = useSpeedUnit();
  // the wording of "next try" moves on by itself
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 5000);
    return () => window.clearInterval(t);
  }, []);
  if (items.length === 0) return null;
  return (
    <div data-testid="unsaved-results">
      {items.map((i) => (
        <div key={i.lessonId} className={`notice ${i.status === "pending" ? "notice-warning" : "notice-info"} small`} role="status">
          {i.status === "pending" && (
            <>
              <b>{t("unsaved.pendingTitle")}</b> {t("unsaved.pendingText", { speed: fmtSpeed(i.summary.wpm * 5, unit) })}{" "}
              {i.nextAttemptAt === null ? t("unsaved.onNextOpen") : i.nextAttemptAt <= Date.now() ? t("unsaved.tryingNow") : t("unsaved.nextTry", { time: fmtDuration(i.nextAttemptAt - Date.now()) })}{" "}
              <button type="button" className="btn" onClick={() => void retryNow(i.lessonId)}>{t("unsaved.retryNow")}</button>
            </>
          )}
          {i.status === "failed" && (
            <>
              <b>{t("unsaved.failedTitle")}</b> {failedReason(i)}{" "}
              <button type="button" className="btn" onClick={() => void retryNow(i.lessonId)}>{t("common.tryAgain")}</button>{" "}
              <button type="button" className="btn" onClick={() => void dismissItem(i.lessonId)}>{t("unsaved.dismiss")}</button>
            </>
          )}
          {i.status === "discarded" && (
            <>
              <b>{t("unsaved.notCounted")}</b> {t("unsaved.discarded")}{" "}
              <button type="button" className="btn" onClick={() => void dismissItem(i.lessonId)}>{t("unsaved.ok")}</button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

const retrySchedule = (): string => i18n.t("unsaved.schedule", { times: BACKOFF_MS.map((m) => fmtDuration(m)).join(", ") });

/** the result of a lesson the server did not take (or an offline one): only what the browser counted, plainly marked */
export function LocalResultView({ summary, mode, onNext, onDone }: { summary: LocalSummary; mode: "unsaved" | "offline"; onNext: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [unit] = useSpeedUnit();
  return (
    <section className="typing-page" aria-label={t("unsaved.resultLabel")} data-testid="local-result">
      <h2>{t("unsaved.finished")}</h2>
      {mode === "unsaved" ? (
        <p className="notice notice-warning small" role="status" data-testid="not-saved">
          <b>{t("unsaved.pendingTitle")}</b> {t("unsaved.unreachable", { schedule: retrySchedule() })}
        </p>
      ) : (
        <p className="notice notice-warning small" role="status" data-testid="offline-result">
          <b>{t("unsaved.offlineTitle")}</b> {t("unsaved.offlineText")}
        </p>
      )}
      <div className="stats-row">
        <div className="stat typing-stat"><span className="stat-num">{fmtSpeed(summary.wpm * 5, unit, false)}</span><span className="stat-label">{unit.toUpperCase()}</span></div>
        <div className="stat typing-stat"><span className="stat-num">{Math.round(summary.accuracy * 1000) / 10}%</span><span className="stat-label">{t("common.accuracy")}</span></div>
        <div className="stat typing-stat"><span className="stat-num">{summary.errors}</span><span className="stat-label">{t("common.errors")}</span></div>
        <div className="stat typing-stat"><span className="stat-num">{fmtDuration(summary.activeMs)}</span><span className="stat-label">{t("common.time")}</span></div>
      </div>
      <p className="actions">
        <button className="btn btn-primary" onClick={onNext} data-testid="local-next">{mode === "offline" ? t("unsaved.anotherOffline") : t("report.nextLesson")}</button>{" "}
        <button className="btn" onClick={onDone}>{t("unsaved.done")}</button>
      </p>
    </section>
  );
}
