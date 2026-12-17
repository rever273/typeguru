import { useTranslation } from "react-i18next";
import { currentLocale } from "../i18n";
import { Chart } from "./Chart";

type Day = { date: string; cumulativeChars?: number };

/** the all-time total of characters typed, through each day of the window */
export function CumulativeCharacters({ data }: { data: Day[] }) {
  const { t } = useTranslation();
  if (!data.length) return null;
  const label = t("stats.cumulative");
  const locale = currentLocale();
  return (
    <div>
      <h4 className="chart-title">{label}</h4>
      <Chart
        ariaLabel={label}
        line={{ color: "var(--tone-purple)", format: (v) => Math.round(v).toLocaleString(locale) }}
        legend={t("stats.cumulativeLegend")}
        points={data.map((d) => ({ key: d.date, label: new Date(d.date + "T00:00:00").toLocaleDateString(locale, { day: "numeric", month: "short" }), line: d.cumulativeChars ?? 0, tip: [d.date, t("stats.total", { value: (d.cumulativeChars ?? 0).toLocaleString(locale) })] }))}
      />
    </div>
  );
}
