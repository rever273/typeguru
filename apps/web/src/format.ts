import i18n from "./i18n";

/** Total time: seconds below a minute, minutes below an hour, hours and minutes up to 100 h, whole hours beyond that. */
export function fmtTotalTime(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return i18n.t("units.s", { value: s });
  const minutes = Math.round(s / 60);
  if (minutes < 60) return i18n.t("units.min", { value: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours >= 100) return i18n.t("units.h", { value: Math.round(s / 3600) });
  const rest = minutes % 60;
  return rest === 0 ? i18n.t("units.h", { value: hours }) : i18n.t("units.hMin", { h: hours, min: rest });
}

/** a short lesson time, to the second */
export function fmtDuration(ms: number): string {
  const sec = Math.round(ms / 1000);
  return sec >= 60 ? i18n.t("units.durationMinSec", { min: Math.floor(sec / 60), sec: sec % 60 }) : i18n.t("units.durationSec", { sec });
}
