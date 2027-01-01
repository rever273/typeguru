import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchMe } from "../src/api";
import { useWorldViewer } from "../src/world/goals/projectGoal";
import { useGuideProjects } from "../src/world/page/useGuideProjects";
import { useTryOnMap } from "../src/world/page/useTryOnMap";

/** React's effects run at once and state is a plain value; what a hook sets is kept */
const set = vi.hoisted(() => [] as unknown[]);
vi.hoisted(() => { Object.assign(globalThis, { location: { origin: "http://localhost", hostname: "localhost", pathname: "/", search: "" } }); });
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useState: (initial: unknown) => [typeof initial === "function" ? (initial as () => unknown)() : initial, (v: unknown) => void set.push(v)],
  useRef: (current: unknown) => ({ current }),
  useEffect: (run: () => unknown) => void run(),
  useMemo: (make: () => unknown) => make(),
}));
vi.mock("react-i18next", async (original) => ({ ...(await original<object>()), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../src/api", async (original) => ({ ...(await original<object>()), fetchMe: vi.fn() }));
vi.mock("../src/world/homeFit", async (original) => ({ ...(await original<object>()), evaluateFit: () => ({ tone: "ok", ghost: [], marks: [] }) }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("TypeWorld: who is looking", () => {
  it("is asked again after an answer that did not come: after a pause or on focus, not from a hidden page and not at every focus", async () => {
    vi.useFakeTimers();
    const page = { hidden: false };
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    vi.stubGlobal("document", page);
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem() {}, removeItem() {} });
    const ask = vi.mocked(fetchMe);
    ask.mockRejectedValue(new Error("offline"));
    useWorldViewer(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(set.at(-1)).toBeNull();
    target.dispatchEvent(new Event("focus"));
    expect(ask).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(ask).toHaveBeenCalledTimes(2);
    page.hidden = true;
    await vi.advanceTimersByTimeAsync(600_000);
    expect(ask).toHaveBeenCalledTimes(2);
    page.hidden = false;
    ask.mockResolvedValue({ guest: false, ownerTag: "abc" } as Awaited<ReturnType<typeof fetchMe>>);
    target.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    expect(set.at(-1)).toBe("abc");
    target.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("a building tried on the map stays there, with a message, while it cannot be saved", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    const state = { signedIn: true } as never;
    const guides = useGuideProjects(state, null, null);
    const setTryTarget = vi.fn();
    const show = vi.fn();
    const none = () => {};
    const { guideFromTry } = useTryOnMap({
      engineRef: { current: { setPlanGhost: none } as never }, syncRef: { current: null }, state, balanceNow: 0, guides, show,
      trial: { tryTarget: { kind: "idea", id: "x" }, tryAnchor: { x: 0, z: 0 }, pinned: true, tryPlan: {}, tryRot: 0, draft: {}, setTryTarget, setTryReport: none } as never,
      plots: { refreshPlots: { current: none } } as never, isMine: () => false, onHover: { current: none }, lastHover: { current: null }, clearPreview: none, setHome: none, setIdeasOpen: none, setIdeasTab: none, onNavigate: none,
    });
    guideFromTry();
    expect(setTryTarget).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith({ key: "world.errors.NETWORK", tone: "bad" });
  });
});
