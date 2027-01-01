import { afterEach, describe, expect, it, vi } from "vitest";

// the hook is run without a renderer: its effects at once, its refs as plain objects
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useEffect: (run: () => void) => void run(),
  useRef: <T>(current: T) => ({ current }),
}));

afterEach(() => vi.unstubAllGlobals());

/** a window of the page: whether it holds the lesson, or is inside it */
const box = (holds: boolean, inside: boolean, { size = 100, visibility = "visible", opacity = 1 } = {}) => ({
  querySelector: () => (holds ? {} : null),
  closest: () => (inside ? {} : null),
  getBoundingClientRect: () => ({ width: size, height: size }),
  checkVisibility: () => opacity > 0,
  visibility,
});

describe("keys of a lesson with a window open", () => {
  it("are left to a window over it, not to the lesson's own report or the window that holds it", async () => {
    let onKey: (ev: unknown) => void = () => {};
    let open: ReturnType<typeof box>[] = [];
    const quiet = { addEventListener: () => {}, removeEventListener: () => {} };
    vi.stubGlobal("window", { ...quiet, addEventListener: (name: string, fn: (ev: unknown) => void) => { if (name === "keydown") onKey = fn; }, setInterval: () => 0, clearInterval: () => {} });
    vi.stubGlobal("document", { ...quiet, querySelectorAll: () => open, body: { classList: { contains: () => false } }, documentElement: { toggleAttribute: () => {} } });
    vi.stubGlobal("getComputedStyle", (element: { visibility: string }) => element);
    const { useLessonKeys } = await import("../src/pages/lesson/useLessonKeys");
    const closeReport = vi.fn();
    const togglePause = vi.fn();
    const reportOpenRef = { current: false };
    const pausedRef = { current: false };
    const press = vi.fn();
    const resume = vi.fn();
    useLessonKeys({
      plan: { lessonId: "l", lessonNumber: 5 } as never, lang: "en", text: "abc", test: false, offline: false,
      engine: { current: { pos: 0, errors: 0, charsTyped: 0, lastKeyTime: null } } as never, finishing: { current: false },
      pause: { pausedRef, setPaused: () => {}, reportOpenRef, togglePause, resume, closeReport } as never,
      press, showLayoutNotice: () => {}, setFocusMode: () => {}, onToggleKeyboard: () => {},
    });
    const keyDown = (key: string, code: string) => {
      const ev = { key, code, timeStamp: 1, repeat: false, target: null, getModifierState: () => false, preventDefault: vi.fn(), stopPropagation: () => {} };
      onKey(ev);
      return ev.preventDefault.mock.calls.length > 0;
    };
    const escape = () => keyDown("Escape", "Escape");
    const keys = () => [keyDown("a", "KeyA"), keyDown(" ", "Space"), keyDown("Enter", "Enter")];
    // under an invitation nothing is typed and no default is prevented: Space and Enter press its buttons
    open = [box(false, false)];
    expect(keys()).toEqual([false, false, false]);
    pausedRef.current = true;
    expect(keys()).toEqual([false, false, false]);
    expect([press.mock.calls.length, resume.mock.calls.length]).toEqual([0, 0]);
    pausedRef.current = false;
    // a window nobody sees takes no keys
    for (const unseen of [{ size: 0 }, { visibility: "hidden" }, { opacity: 0 }]) {
      open = [box(false, false, unseen)];
      expect(keyDown("a", "KeyA")).toBe(true);
    }
    expect(press).toHaveBeenCalledTimes(3);
    // an invitation, alone and over the report
    open = [box(false, false)];
    expect(escape()).toBe(false);
    reportOpenRef.current = true;
    open = [box(false, true), box(false, false)];
    expect(escape()).toBe(false);
    expect([closeReport.mock.calls.length, togglePause.mock.calls.length]).toEqual([0, 0]);
    // the report alone is closed by Esc
    open = [box(false, true)];
    expect(escape()).toBe(true);
    expect(closeReport).toHaveBeenCalledTimes(1);
    // the window over TypeWorld holds the lesson: Esc pauses
    reportOpenRef.current = false;
    open = [box(true, false)];
    expect(escape()).toBe(true);
    expect(togglePause).toHaveBeenCalledTimes(1);
  });
});
