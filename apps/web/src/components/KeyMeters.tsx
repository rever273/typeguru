import { useSyncExternalStore, type CSSProperties } from "react";
import i18n from "../i18n";

/**
 * The bars of the Key Builder report, in one place.
 *  - ProgressBar: a plain 0–100% bar (keys open, progress to the next key).
 *  - SpeedMeter: a speed from 0 up, with a tick at the target and one at the goal.
 *  - ErrorMeter: a share of wrong presses from 0% up (green up to the limit, red beyond it), with a tick at the limit.
 * A meter's scale is set by the caller, so the bars of one column can be compared with each other.
 */

export type SpeedUnit = "cpm" | "wpm";

/**
 * One speed unit for the whole app (practice bar, reports, test, statistics, Top, tips, toasts), kept in this browser only.
 * The older separate choice of the statistics page is read once, when no shared choice exists yet.
 */
const UNIT_KEY = "tg_speed_unit";
const OLD_KEYS = ["tg_keys_unit", "tg_stats_speed_unit"];
const parseUnit = (v: string | null): SpeedUnit | null => (v === "wpm" || v === "cpm" ? v : null);
export const readUnit = (): SpeedUnit => {
  try {
    const now = parseUnit(localStorage.getItem(UNIT_KEY));
    if (now) return now;
    for (const k of OLD_KEYS) {
      const old = parseUnit(localStorage.getItem(k));
      if (old) return old;
    }
  } catch { /* unavailable */ }
  return "wpm";
};
let current: SpeedUnit | null = null;
const listeners = new Set<() => void>();
const getUnit = (): SpeedUnit => (current ??= readUnit());
export const saveUnit = (u: SpeedUnit): void => {
  current = u;
  try { localStorage.setItem(UNIT_KEY, u); } catch { /* unavailable */ }
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  // another tab changed the unit
  const onStorage = (e: StorageEvent) => {
    if (e.key !== UNIT_KEY) return;
    current = parseUnit(e.newValue) ?? current;
    l();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
};
/** the chosen speed unit and its setter; every component using it follows a change made anywhere */
export function useSpeedUnit(): [SpeedUnit, (u: SpeedUnit) => void] {
  return [useSyncExternalStore(subscribe, getUnit, () => "wpm"), saveUnit];
}

/** a speed given in CPM, written in the chosen unit (WPM = CPM ÷ 5) */
export function fmtSpeed(cpm: number, unit: SpeedUnit, withUnit = true): string {
  const v = unit === "wpm" ? Math.round((cpm / 5) * 10) / 10 : Math.round(cpm);
  return withUnit ? `${v} ${unit.toUpperCase()}` : String(v);
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const pc = (v: number): string => `${(clamp01(v) * 100).toFixed(1)}%`;

/** a bar from empty to full; the colour runs from red to green with the fill */
export function ProgressBar({ value, label }: { value: number; label: string }) {
  const v = clamp01(value);
  const style = { "--w": `${Math.round(v * 100)}%`, "--hue": Math.round(clamp01((v - 0.4) / 0.6) * 120) } as CSSProperties;
  return (
    <span className="keys-bar" style={style} role="img" aria-label={`${label}: ${Math.round(v * 100)}%`}>
      <i />
    </span>
  );
}

interface Mark {
  at: number;
  kind: "target" | "goal" | "limit";
  title: string;
}

function Meter({ max, fills, marks, label }: { max: number; fills: Array<{ from: number; to: number; color: string }>; marks: Mark[]; label: string }) {
  const at = (v: number) => clamp01(v / max);
  return (
    <span className="kmeter" role="img" aria-label={label} title={label}>
      <span className="kmeter-fills">
        {fills.filter((f) => f.to > f.from).map((f, i) => (
          <i key={i} style={{ left: pc(at(f.from)), width: `${((at(f.to) - at(f.from)) * 100).toFixed(1)}%`, background: f.color }} />
        ))}
      </span>
      {marks.map((m) => <b key={m.kind} className={`kmeter-mark ${m.kind}`} style={{ left: pc(at(m.at)) }} title={m.title} />)}
    </span>
  );
}

/** `max` = the scale of the bar, at least the goal; the fill goes from red (half the target) to green (the target) */
export function SpeedMeter({ cpm, targetCpm, goalCpm, max, unit, label, showTarget = true }: { cpm: number; targetCpm: number; goalCpm: number; max: number; unit: SpeedUnit; label: string; showTarget?: boolean }) {
  // red for a slow key, yellow when it is close, green only once the target is reached
  const r = cpm / targetCpm;
  const hue = r >= 1 ? 125 : Math.round(clamp01((r - 0.5) / 0.5) * 55);
  const scale = Math.max(max, goalCpm, cpm);
  return (
    <Meter
      max={scale}
      fills={[{ from: 0, to: cpm, color: `hsl(${hue} 65% 45%)` }]}
      marks={[
        ...(showTarget ? [{ at: targetCpm, kind: "target" as const, title: i18n.t("meters.target", { speed: fmtSpeed(targetCpm, unit) }) }] : []),
        { at: goalCpm, kind: "goal", title: i18n.t("meters.goal", { speed: fmtSpeed(goalCpm, unit) }) },
      ]}
      label={showTarget ? i18n.t("meters.speedLabel", { label, speed: fmtSpeed(cpm, unit), target: fmtSpeed(targetCpm, unit), goal: fmtSpeed(goalCpm, unit) }) : `${label}: ${fmtSpeed(cpm, unit)}. ${i18n.t("meters.goal", { speed: fmtSpeed(goalCpm, unit) })}`}
    />
  );
}

/** a test under way against the personal best: the tick is the best, the fill turns green once it is passed; without a best the bar is empty */
export function BestMeter({ cpm, bestCpm, unit, label }: { cpm: number; bestCpm: number | null; unit: SpeedUnit; label: string }) {
  if (bestCpm === null) return <Meter max={1} fills={[]} marks={[]} label={`${label}: ${fmtSpeed(cpm, unit)}`} />;
  const best = `${i18n.t("test.best")} ${fmtSpeed(bestCpm, unit)}`;
  return (
    <Meter
      max={Math.max(bestCpm * 1.25, cpm)}
      fills={[{ from: 0, to: cpm, color: cpm > bestCpm ? "hsl(125 60% 42%)" : "hsl(48 90% 50%)" }]}
      marks={[{ at: bestCpm, kind: "goal", title: best }]}
      label={`${label}: ${fmtSpeed(cpm, unit)}. ${best}`}
    />
  );
}

/** `rate`, `limit` and `max` are shares (0.05 = 5%); the bar starts at 0% wrong (the aim) and the tick is the limit from Settings */
export function ErrorMeter({ rate, limit, max, label }: { rate: number; limit: number; max: number; label: string }) {
  const scale = Math.max(max, limit, rate, 1e-9);
  return (
    <Meter
      max={scale}
      fills={[
        { from: 0, to: Math.min(rate, limit), color: rate > limit ? "hsl(48 90% 50%)" : "hsl(125 60% 42%)" },
        { from: limit, to: rate, color: "hsl(2 70% 52%)" },
      ]}
      marks={[{ at: limit, kind: "limit", title: i18n.t("meters.limit", { percent: Math.round(limit * 1000) / 10 }) }]}
      label={i18n.t("meters.errorLabel", { label, rate: Math.round(rate * 1000) / 10, limit: Math.round(limit * 1000) / 10 })}
    />
  );
}
