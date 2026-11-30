import { beforeEach, describe, expect, it } from "vitest";
import { forgetLastReport, readLastReport, REPORT_KEPT_MS, saveLastReport } from "../src/components/lastReport";
import type { KeysReport } from "../src/pages/KeyBuilder";

const store = new Map<string, string>();
Object.assign(globalThis, { sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
const report = { result: { lessonId: "a" }, tokens: [], presses: {} } as unknown as KeysReport;

describe("the last report of the tab", () => {
  beforeEach(() => store.clear());

  it("stays for half an hour and then is gone", () => {
    saveLastReport(report, 1000);
    expect(readLastReport(1000 + REPORT_KEPT_MS - 1)).toEqual(report);
    expect(readLastReport(1000 + REPORT_KEPT_MS)).toBeNull();
  });

  it("keeps the timeline with a new report and still reads earlier reports", () => {
    saveLastReport(report);
    expect(readLastReport()?.timeline).toBeUndefined();
    const withTimeline = { ...report, timeline: [{ ms: null, errors: 0 }, { ms: 173, errors: 2 }] };
    saveLastReport(withTimeline);
    expect(readLastReport()).toEqual(withTimeline);
  });

  it("is gone when forgotten, and a broken value is no report", () => {
    saveLastReport(report);
    forgetLastReport();
    expect(readLastReport()).toBeNull();
    store.set("tg_last_report", "{");
    expect(readLastReport()).toBeNull();
  });
});
