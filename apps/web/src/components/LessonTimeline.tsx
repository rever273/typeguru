import { useTranslation } from "react-i18next";
import { isKeyTiming, timeToSpeed } from "@typeguru/core";
import { Chart } from "./Chart";
import { fmtSpeed, type SpeedUnit } from "./KeyMeters";

export interface LessonPosition {
  /** Time since the previous accepted character, including corrections. Null after a pause or at the start. */
  ms: number | null;
  errors: number;
}

const PACE_WINDOW = 8;

export function LessonTimeline({ positions, text, unit }: { positions?: LessonPosition[]; text: string; unit: SpeedUnit }) {
  const { t } = useTranslation();
  let recent: number[] = [];
  let timed = 0;
  let totalMs = 0;
  const points = positions?.map(({ ms, errors }, i) => {
    // an untimed position (a pause) is drawn at 0 and leaves the local pace as it was, so the line neither breaks nor jumps after it
    if (ms != null) {
      recent = [...recent.slice(1 - PACE_WINDOW), ms];
      timed++;
      totalMs += ms;
    }
    const elapsed = recent.reduce((total, interval) => total + interval, 0);
    const recentMean = elapsed / recent.length;
    const overallMean = totalMs / timed;
    const speed = ms == null ? (timed > 0 ? 0 : null) : isKeyTiming(recentMean) ? timeToSpeed(recentMean) : null;
    const average = isKeyTiming(overallMean) ? timeToSpeed(overallMean) : null;
    return {
      key: String(i),
      label: String(i + 1),
      line: speed,
      line3: timed >= PACE_WINDOW ? average : null,
      marker: errors > 0,
      tip: [
        t("lessonReport.point", { position: i + 1, key: text[i] === " " ? t("lessonReport.space") : text[i] }),
        t("lessonReport.pace", { speed: speed == null || ms == null ? "—" : fmtSpeed(speed, unit) }),
        t("lessonReport.averagePace", { speed: average == null ? "—" : fmtSpeed(average, unit) }),
        t("lessonReport.delay", { delay: ms == null ? "—" : t("lessonReport.milliseconds", { value: ms }) }),
        t("lessonReport.wrong", { count: errors }),
      ],
    };
  });
  return (
    <section className="keys-lesson-timeline" aria-label={t("lessonReport.timeline")}>
      <h3>{t("lessonReport.timeline")}</h3>
      {points?.length ? (
        <>
          <div className="keys-timeline-legend">
            <span className="pace">{t("lessonReport.paceLegend", { unit: unit.toUpperCase() })}</span>
            <span className="average">{t("lessonReport.averageLegend")}</span>
            <span className="mistake">{t("lessonReport.errorLegend")}</span>
          </div>
          <Chart ariaLabel={t("lessonReport.timelineAria")} height={200} points={points}
            line={{ color: "var(--accent)", format: (v) => fmtSpeed(v, unit, false), max: points.every((p) => p.line == null) ? 100 : undefined }}
            line3={{ color: "var(--timeline-average)", width: 1.4, dash: "4 4", behind: true }}
            inspectWithArrows />
        </>
      ) : <p className="muted">{t("lessonReport.timelineUnavailable")}</p>}
    </section>
  );
}
