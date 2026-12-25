import { afterEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { speedValue } from "../src/components/statsSpeed";
import { readUnit, saveUnit } from "../src/components/KeyMeters";
import { KeyboardSection } from "../src/pages/TypingKeyboardAnalytics";
import type { TypingKeyboardAnalytics } from "@typeguru/contracts";
import { emptyTally, foldKey, keyFiguresOf, keyState, lessonKeysOf } from "@typeguru/core";

// Exercise the real charts with the reviewed synthetic fixture, without a browser or a Worker.
const fixture = JSON.parse(readFileSync(new URL("../../../packages/core/test/fixtures/scenario-default.json", import.meta.url), "utf8"));
const keyboard = fixture.analytics.all.keyboard as TypingKeyboardAnalytics;
Object.assign(globalThis, { React });
afterEach(() => vi.unstubAllGlobals());

describe("statistics speed units", () => {
  it("fills by goal readiness and distinguishes focus, newly opened and next keys", async () => {
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
    const { KeyChips } = await import("../src/components/KeyChips");
    const base = fixture.analytics.all.summary.keyBuilder.keys[0];
    const keys = ["e", "n", "i", "a"].map((letter, i) => ({
      ...base, letter, included: i < 2, focused: i === 0, cpm: i === 0 ? 200 : null, goalReadiness: 0.72,
    }));
    const previousKeys = keys.map((k, i) => ({ ...k, included: i === 0, goalReadiness: 0.6 }));
    const html = renderToStaticMarkup(React.createElement(KeyChips, { keys, previousKeys, targetCpm: 200, goalCpm: 300, unit: "cpm" }));
    expect(html).toContain("--fill:72%;--before:60%");
    expect(html).toContain("keys-heat-key focused");
    expect(html).toContain("keys-heat-key fresh");
    expect(html.match(/just-opened/g)).toHaveLength(1);
    expect(html.match(/is-next/g)).toHaveLength(1);
  });
  it("shows that a key still needs speed when rounding makes it look on target", async () => {
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
    const { KeyChips } = await import("../src/components/KeyChips");
    const tally = foldKey(emptyTally(), { index: 0, at: 0, hits: 20, misses: 0, meanMs: 60_000 / 199.6 });
    const [key] = lessonKeysOf(["e"], (letter) => keyFiguresOf(letter, tally), { targetCpm: 200 });
    const state = keyState(key!, 375);
    expect(state).toMatchObject({ cpm: 200, readiness: 1, speedReady: false });
    const html = renderToStaticMarkup(React.createElement(KeyChips, { keys: [state], targetCpm: 200, goalCpm: 375, unit: "cpm" }));
    expect(html).toContain("needs speed");
    expect(html).not.toContain(" · reached");
  });
  it("keeps one unit for the whole app: defaults to WPM, takes an older choice, persists, handles unavailable storage", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
    expect(readUnit()).toBe("wpm");
    store.set("tg_keys_unit", "cpm");
    expect(readUnit()).toBe("cpm");
    saveUnit("wpm");
    expect(store.get("tg_speed_unit")).toBe("wpm");
    expect(readUnit()).toBe("wpm");
    vi.stubGlobal("localStorage", { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } });
    expect(readUnit()).toBe("wpm");
    expect(() => saveUnit("cpm")).not.toThrow();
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
    const { KeyChips } = await import("../src/components/KeyChips");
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
