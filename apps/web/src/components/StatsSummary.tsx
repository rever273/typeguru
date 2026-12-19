import { useTranslation } from "react-i18next";
import { currentLocale } from "../i18n";
import { fmtTotalTime } from "../format";
import { fmtSpeed, type SpeedUnit } from "./KeyMeters";

interface SummaryFigures {
  totalActiveMs: number;
  attempts: number;
  completed: number;
  /** the Top card counts only completed lessons, so it shows the days with lessons where Statistics shows attempts */
  activeDays?: number;
  avgWpm: number | null;
  maxWpm: number | null;
  avgAccuracy: number | null;
  totalChars: number;
  bestCharStreak: number | null;
  openKeys: number;
  totalKeys: number;
  currentCpm: number;
  goalCpm: number;
}

/** The ten totals of the Statistics page, in one order; the Top card shows exactly the same blocks. */
export function StatsSummary({ figures: s, unit }: { figures: SummaryFigures; unit: SpeedUnit }) {
  const { t } = useTranslation();
  const u = unit.toUpperCase();
  const stat = (num: string, label: string, title?: string, main = false) => <div className={main ? "stat stat-main" : "stat"} title={title}><span className="stat-num">{num}</span><span className="stat-label">{label}</span></div>;
  return (
    <div className="stat-grid-2">
      {/* the grid fills column by column: each pair below is one column, the first of the pair on the top row */}
      {stat(fmtTotalTime(s.totalActiveMs / 1000), t("stats.totalTime"))}
      {stat(String(s.completed), t("stats.completed"))}
      {stat(fmtSpeed(s.currentCpm, unit, false), t("stats.current", { unit: u, goal: fmtSpeed(s.goalCpm, unit, false) }), t("stats.currentTitle"))}
      {stat(s.avgAccuracy === null ? "—" : `${Math.round(s.avgAccuracy)}%`, t("stats.avgAccuracy"))}
      {stat(s.avgWpm === null ? "—" : fmtSpeed(s.avgWpm * 5, unit, false), t("stats.avgSpeed", { unit: u }), t("stats.avgSpeedTitle"), true)}
      {stat(s.totalChars.toLocaleString(currentLocale()), t("stats.chars"), t("stats.charsTitle"))}
      {stat(s.maxWpm === null ? "—" : fmtSpeed(s.maxWpm * 5, unit, false), t("stats.bestSpeed", { unit: u }))}
      {stat(String(s.bestCharStreak ?? "?"), t("stats.streak"), t("stats.streakTitle"))}
      {stat(`${s.openKeys} / ${s.totalKeys}`, t("stats.openKeys"), t("stats.openKeysTitle", { total: s.totalKeys }))}
      {s.activeDays === undefined ? stat(String(s.attempts), t("stats.attempts")) : stat(String(s.activeDays), t("stats.activeDays"), t("stats.activeDaysTitle"))}
    </div>
  );
}
