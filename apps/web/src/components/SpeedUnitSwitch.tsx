import { useId } from "react";
import { useTranslation } from "react-i18next";
import { useSpeedUnit, type SpeedUnit } from "./KeyMeters";

const UNITS: readonly SpeedUnit[] = ["wpm", "cpm"];
const ICON: Record<SpeedUnit, string> = { wpm: "pi-align-left", cpm: "pi-hashtag" };
const TITLE: Record<SpeedUnit, string> = { wpm: "next.wpmTitle", cpm: "next.cpmTitle" };

/**
 * The CPM / WPM choice. Every switch shares one setting (see useSpeedUnit), so a change in the practice bar, a report, the test or the
 * statistics changes the unit everywhere.
 *  - bar: the small pair in the practice bar (does not take the focus from the lesson)
 *  - buttons: two buttons, as in the lesson report
 *  - segmented: a radio group, as in the statistics and the test report
 */
export function SpeedUnitSwitch({ variant, className = "" }: { variant: "bar" | "buttons" | "segmented"; className?: string }) {
  const { t } = useTranslation();
  const [unit, setUnit] = useSpeedUnit();
  const name = useId();
  const label = (u: SpeedUnit) => (
    <>
      <i className={`pi ${ICON[u]} unit-icon`} aria-hidden="true" /> {u.toUpperCase()}
    </>
  );
  if (variant === "segmented")
    return (
      <div className={`segmented speed-unit-switch ${className}`} role="radiogroup" aria-label={t("common.speedUnit")}>
        {UNITS.map((u) => (
          <label key={u} className={unit === u ? "on" : ""} title={t(TITLE[u])}>
            <input type="radio" name={name} checked={unit === u} onChange={() => setUnit(u)} /> {label(u)}
          </label>
        ))}
      </div>
    );
  const bar = variant === "bar";
  return (
    <span className={`${bar ? "kbar-units" : "actions keys-unit-switch"} speed-unit-switch ${className}`} role="group" aria-label={t("common.speedUnit")}>
      {UNITS.map((u) => (
        <button
          key={u}
          type="button"
          className={bar ? (u === unit ? "on" : "") : `btn${u === unit ? " btn-primary" : ""}`}
          aria-pressed={u === unit}
          title={t(TITLE[u])}
          onMouseDown={bar ? (ev) => ev.preventDefault() : undefined}
          onClick={() => setUnit(u)}
        >
          {label(u)}
        </button>
      ))}
    </span>
  );
}
