import { afterEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { readStatsUnit, saveStatsUnit, speedValue } from "../src/components/statsSpeed";
import { KeyboardSection } from "../src/pages/TypingKeyboardAnalytics";
import type { TypingKeyboardAnalytics } from "@typeguru/contracts";

// Exercise the real charts with the reviewed synthetic fixture, without a browser or a Worker.
const fixture = JSON.parse(readFileSync(new URL("../../../packages/core/test/fixtures/scenario-default.json", import.meta.url), "utf8"));
const keyboard = fixture.analytics.all.keyboard as TypingKeyboardAnalytics;
Object.assign(globalThis, { React });
afterEach(() => vi.unstubAllGlobals());

describe("statistics speed units", () => {
  it("defaults to WPM, persists a CPM choice, and handles unavailable storage", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
    expect(readStatsUnit()).toBe("wpm");
    saveStatsUnit("cpm");
    expect(readStatsUnit()).toBe("cpm");
    saveStatsUnit("wpm");
    expect(readStatsUnit()).toBe("wpm");
    vi.stubGlobal("localStorage", { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } });
    expect(readStatsUnit()).toBe("wpm");
    expect(() => saveStatsUnit("cpm")).not.toThrow();
  });
  it("converts CPM for chart geometry without losing fractional speeds", () => {
    expect(speedValue(275, "wpm")).toBe(55);
    expect(speedValue(275, "cpm")).toBe(275);
    expect(speedValue(2.5, "wpm")).toBe(0.5);
  });
  it("renders every keyboard chart and forecast in the selected unit", () => {
    const wpm = renderToStaticMarkup(React.createElement(KeyboardSection, { data: keyboard, unit: "wpm" }));
    const cpm = renderToStaticMarkup(React.createElement(KeyboardSection, { data: keyboard, unit: "cpm" }));
    expect(wpm).toContain("55 WPM");
    expect(wpm).not.toContain(" CPM");
    expect(cpm).toContain("275 CPM");
    expect(cpm).not.toContain(" WPM");
    expect(wpm).toContain("Learning curve");
    expect(cpm).toContain("Learning curve");
  });
  it("renders the lesson speed chart and key tooltips in the selected unit", async () => {
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
    const { KeyBuilderCharts } = await import("../src/pages/Statistics");
    const { KeyChips } = await import("../src/pages/KeyBuilder");
    const series = fixture.analytics.all.series.keyProgress;
    const wpm = renderToStaticMarkup(React.createElement(KeyBuilderCharts, { series, perDay: false, speedUnit: "wpm" }));
    const cpm = renderToStaticMarkup(React.createElement(KeyBuilderCharts, { series, perDay: false, speedUnit: "cpm" }));
    expect(wpm).toContain("WPM");
    expect(wpm).not.toContain("CPM");
    expect(cpm).toContain("CPM");
    expect(cpm).not.toContain("WPM");
    const kb = fixture.analytics.all.summary.keyBuilder;
    const props = { keys: kb.keys, targetCpm: kb.targetCpm, goalCpm: kb.goalCpm };
    const chipsWpm = renderToStaticMarkup(React.createElement(KeyChips, { ...props, unit: "wpm" }));
    const chipsCpm = renderToStaticMarkup(React.createElement(KeyChips, { ...props, unit: "cpm" }));
    expect(chipsWpm).toContain("WPM");
    expect(chipsWpm).not.toContain("CPM");
    expect(chipsCpm).toContain("CPM");
    expect(chipsCpm).not.toContain("WPM");
  });

});
