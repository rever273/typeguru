import { describe, expect, it, vi } from "vitest";
import { KeysGame } from "../src/pages/KeyBuilder";
import { requestLesson } from "../src/pages/practice/requestLesson";
import { WorldPractice } from "../src/world/WorldPractice";

/** the window without a browser: React's hooks are plain values and it stands on a lesson; its effects' cleanups are kept to close it */
const closers = vi.hoisted(() => [] as Array<() => void>);
vi.hoisted(() => { Object.assign(globalThis, { location: { origin: "http://localhost", hostname: "localhost", pathname: "/", search: "" }, document: { body: {}, documentElement: {}, querySelector: () => null, addEventListener() {} }, window: { location: { pathname: "/" }, addEventListener() {}, removeEventListener() {}, clearTimeout() {} } }); });
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useState: (initial: unknown) => [(initial as { kind?: string } | null)?.kind === "loading" ? { kind: "lesson", plan: { lessonId: "a", tokens: [] }, round: 0 } : initial, () => {}],
  useRef: (current: unknown) => ({ current }),
  useCallback: (f: unknown) => f,
  useLayoutEffect: () => {},
  useEffect: (run: () => unknown) => {
    const close = run();
    if (typeof close === "function") closers.push(close as () => void);
  },
}));
vi.mock("react-dom", () => ({ createPortal: (node: unknown) => node }));
vi.mock("react-i18next", async (original) => ({ ...(await original<object>()), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../src/components/phone", () => ({ useMedia: () => false, TOUCH_QUERY: "" }));
vi.mock("../src/components/lastReport", () => ({ readLastReport: () => null, saveLastReport: () => {} }));
vi.mock("../src/hotkeys", () => ({ useHotkeys: () => ({ name: () => "P" }), hotkeyAction: () => null }));
vi.mock("../src/pages/KeyBuilder", () => ({ KeysGame: () => null }));
vi.mock("../src/pages/practice/requestLesson", () => ({ requestLesson: vi.fn(() => new Promise(() => {})) }));

type Node = { type?: unknown; props?: { children?: unknown; onResult?: (report: unknown) => void } };
const game = (node: unknown): Node | undefined => {
  if (Array.isArray(node)) return node.map(game).find(Boolean);
  const n = node as Node | null;
  return n?.type === KeysGame ? n : n?.props ? game(n.props.children) : undefined;
};

describe("a result answered after the lesson's window is closed (D28)", () => {
  it("asks for no next lesson", () => {
    const window = WorldPractice({ button: { current: null }, balance: 0, fmt: String, onClose() {}, onLook() {}, onNavigate() {} });
    const result = game(window)!.props!.onResult!;
    vi.mocked(requestLesson).mockClear();
    result({ result: {} });
    expect(requestLesson).toHaveBeenCalledTimes(1);
    for (const close of closers) close();
    result({ result: {} });
    expect(requestLesson).toHaveBeenCalledTimes(1);
  });
});
