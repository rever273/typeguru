import { afterEach, describe, expect, it, vi } from "vitest";
import { openFirstView } from "../src/world/page/firstView";

vi.hoisted(() => { Object.assign(globalThis, { location: { origin: "http://localhost", hostname: "localhost", pathname: "/", search: "" } }); });
vi.mock("../src/api", async (original) => ({
  ...(await original<object>()),
  fetchWorldState: async () => ({ revision: 1, signedIn: true, wallet: {}, home: [40, 40] }),
}));

afterEach(() => void vi.unstubAllGlobals());

describe("TypeWorld: the first view", () => {
  const open = async (leave: boolean) => {
    vi.stubGlobal("window", { location: { search: "", pathname: "/world" }, history: { state: null, replaceState() {} } });
    const run = { closed: false, phase: "state", placed: false, atHome: false };
    const start = vi.fn();
    openFirstView({
      engine: { setView() {} },
      // the ground is on its way: the person may leave meanwhile
      sync: { begin() {}, start, warm: async () => {}, ensure: async () => void (run.closed = leave) },
      run,
      progress: 0,
      host: { current: { clientHeight: 900 } },
      offer: false,
      directLink: { current: false },
      serverWallet: { current: null },
      setState() {},
      setLoading() {},
      setFailed() {},
      show() {},
      openHomeIdeas() {},
    } as unknown as Parameters<typeof openFirstView>[0]);
    await new Promise((ok) => setTimeout(ok, 20));
    return start;
  };

  it("starts the polling once the ground is there, and not when the page was left while it loaded", async () => {
    expect(await open(false)).toHaveBeenCalledTimes(1);
    expect(await open(true)).not.toHaveBeenCalled();
  });
});
