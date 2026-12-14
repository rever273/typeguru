import { describe, expect, it } from "vitest";
import type { TypingKeyState } from "../src/api";
import { focusReason } from "../src/components/focusReason";

const key = (over: Partial<TypingKeyState>): TypingKeyState => ({ letter: "q", included: true, focused: true, confidence: 1, bestConfidence: 1, cpm: 300, lessons: 5, errorRate: 0.02, readiness: 1, speedReady: true, ...over });

describe("focusReason", () => {
  it("names speed, errors or both", () => {
    expect(focusReason(key({ speedReady: false, cpm: 262 }), 300, 0.05, 3)).toEqual({ slowCpm: 262, moreLessons: 0, errorRate: null });
    expect(focusReason(key({ errorRate: 0.08 }), 300, 0.05, 3)).toEqual({ slowCpm: null, moreLessons: 0, errorRate: 0.08 });
    expect(focusReason(key({ speedReady: false, cpm: 262, errorRate: 0.08 }), 300, 0.05, 3)).toEqual({ slowCpm: 262, moreLessons: 0, errorRate: 0.08 });
  });
  it("a key at the speed is focused for its errors even within the limit", () => {
    expect(focusReason(key({ errorRate: 0.03 }), 300, 0.05, 3)?.errorRate).toBe(0.03);
  });
  it("tells that a fast or unseen key needs more lessons", () => {
    expect(focusReason(key({ speedReady: false, lessons: 1 }), 300, 0.05, 3)).toEqual({ slowCpm: null, moreLessons: 2, errorRate: null });
    expect(focusReason(key({ speedReady: false, cpm: null, lessons: 0, errorRate: null }), 300, 0.05, 1)?.moreLessons).toBe(1);
  });
  it("says nothing without a key or a verdict", () => {
    expect(focusReason(undefined, 300, 0.05, 3)).toBeNull();
    expect(focusReason(key({ speedReady: undefined }), 300, 0.05, 3)).toBeNull();
  });
});
