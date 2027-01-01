/**
 * The report of the last lesson, kept for a short while in this browser tab, so that "Last report" is still there after a look at another
 * page or a reload. It is only what the screen already showed; signing in or out forgets it, so it is never shown to somebody else.
 */
import { filterReportKeySpeeds } from "@typeguru/core";
import type { KeysReport } from "../pages/KeysResult";

const KEY = "tg_last_report";
export const REPORT_KEPT_MS = 30 * 60_000;

export function saveLastReport(report: KeysReport, now = Date.now()): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ at: now, report }));
  } catch {
    /* unavailable or full: the report is kept only while the page is open */
  }
}

export function readLastReport(now = Date.now()): KeysReport | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { at: number; report: KeysReport } | null;
    if (!saved || now - saved.at >= REPORT_KEPT_MS) return null;
    filterReportKeySpeeds(saved.report.result);
    return saved.report;
  } catch {
    return null;
  }
}

export function forgetLastReport(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* unavailable */
  }
}

// registered once for the whole app, before any page listens: the practice page reads the report again when it is mounted for another person
if (typeof window !== "undefined") window.addEventListener("tg:auth", forgetLastReport);
