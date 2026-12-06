import { describe, expect, it } from "vitest";
import { actionForClose, backoffMs, mergeMessages, shouldNotifyMessage } from "../src/chat/logic";

const m = (id: number) => ({ id, seed: "s", name: "n", level: 1, text: `t${id}`, at: id });

describe("chat client logic", () => {
  it("backs off exponentially, capped at 60 s, with jitter", () => {
    expect(backoffMs(0, () => 1)).toBe(1000);
    expect(backoffMs(0, () => 0)).toBe(500);
    expect(backoffMs(3, () => 1)).toBe(8000);
    expect(backoffMs(20, () => 1)).toBe(60_000);
    expect(backoffMs(20, () => 0)).toBe(30_000);
  });
  it("merges without duplicates, in id order, and drops deleted ids", () => {
    const merged = mergeMessages([m(3), m(1)], [m(2), m(3), m(4)], new Set([4]));
    expect(merged.map((x) => x.id)).toEqual([1, 2, 3]);
  });
  it("maps close codes to what the page does", () => {
    expect(actionForClose(4001)).toBe("stop-full");
    expect(actionForClose(4002)).toBe("retry-now");
    expect(actionForClose(4003)).toBe("retry-now");
    expect(actionForClose(4004)).toBe("stop");
    expect(actionForClose(1006)).toBe("retry");
  });
  it("notifies only for a new message from another person when enabled", () => {
    expect(shouldNotifyMessage(m(1), true, 'other', new Set(), new Set())).toBe(true);
    expect(shouldNotifyMessage(m(1), true, null, new Set(), new Set())).toBe(true);
    expect(shouldNotifyMessage(m(1), false, 'other', new Set(), new Set())).toBe(false);
    expect(shouldNotifyMessage(m(1), true, 's', new Set(), new Set())).toBe(false);
    expect(shouldNotifyMessage(m(1), true, 'other', new Set([1]), new Set())).toBe(false);
    expect(shouldNotifyMessage(m(1), true, 'other', new Set(), new Set([1]))).toBe(false);
  });
});
