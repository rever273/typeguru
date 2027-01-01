import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError, worldBuild } from "../src/api";
import type { Hover } from "../src/world/engine";
import { useWorldChanges, type WorldChangesDeps } from "../src/world/useWorldChanges";

/** the change hook with its quotes, preview and history replaced: React's hooks are plain values, a queued change is run by the test */
const queued = vi.hoisted(() => [] as Array<() => Promise<unknown>>);
vi.hoisted(() => { Object.assign(globalThis, { location: { origin: "http://localhost", hostname: "localhost", pathname: "/", search: "" } }); });
vi.mock("react", async (original) => ({ ...(await original<object>()), useRef: (current: unknown) => ({ current }) }));
vi.mock("react-i18next", async (original) => ({ ...(await original<object>()), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../src/api", async (original) => ({ ...(await original<object>()), worldBuild: vi.fn() }));
vi.mock("../src/world/page/useChangeQuotes", () => ({
  useChangeQuotes: () => ({ quoteOf: () => ({ price: 30, factor: null }), refusal: () => null, isMine: () => false, supportOf: () => null, targetOf: () => null, ownBuilt: { current: new Map() }, revisedRemovalPrices: { current: new Map() }, takenUp: { current: new Set() } }),
}));
vi.mock("../src/world/page/useChangePreview", () => ({ useChangePreview: () => ({ placeTag() {}, preview() {} }) }));
vi.mock("../src/world/page/useChangeHistory", () => ({
  useChangeHistory: () => ({
    undo: null,
    setUndo() {},
    steps: { add: () => ({ state: "waiting", go: Promise.resolve() }), waitingBuild() {}, sent() {}, forget() {}, stored() {} },
    unanswered: { current: new Map() },
    showUndo() {},
    refreshUndo() {},
    bringBack() {},
    sendGap: async () => {},
    enqueue: async (run: () => Promise<unknown>) => (queued.push(run), true),
  }),
}));

/** the block that is under the mouse after the click, and the one it rested on before */
const underNow = { kind: "water", x: 1, z: 1 } as Hover;
const before = { kind: "water", x: 9, z: 9 } as Hover;

function page(pointed: Hover) {
  const seen: Hover[] = [];
  const deps = {
    engineRef: { current: { pointed: () => pointed, blockById: () => undefined, blockAt: () => undefined } },
    syncRef: { current: { addPending: () => undefined, dropPending() {}, showPending: () => undefined, applyOwn() {}, confirmPending() {}, hide() {}, unhide() {}, poll: async () => {} } },
    live: { current: { state: { signedIn: true, canEdit: true, mode: "normal", wallet: { balance: 100, built: 5 } }, typeId: "red_brick", rot: 0, adminOn: false, mode: "build" } },
    lastHover: { current: before },
    onHover: { current: (h: Hover) => void seen.push(h) },
    shiftRef: { current: false },
    wallets: { owed: { current: 0 }, seq: { current: { sent: 0 } }, serverWallet: { current: null }, showBalance() {}, applyServer() {} },
    inFlight: { current: new Set() },
    albumHaveRef: { current: {} },
    soundRef: { current: false },
    projectBuild: { current: null },
    restoreProject: { current() {} },
    refreshOwnLetters: { current() {} },
    refreshPlots: { current() {} },
    daily: { capture: () => null, placed() {}, removed() {} },
    lockOf: () => null,
    show() {},
    fmt: String,
    setState() {},
    setEditedWorld() {},
    setRecent() {},
    setFirstBlock() {},
    dismissInvite() {},
    inviteDismissed: true,
    plotTrees: [],
  } as unknown as WorldChangesDeps;
  return { seen, deps };
}
const click = { kind: "build", x: 2, y: 0, z: 2, rot: 0 } as const;

beforeEach(() => void (queued.length = 0));

describe("TypeWorld: a change made with a mouse that stays where it is", () => {
  it("looks again at what is under the pointer, not at what was there before", async () => {
    const { seen, deps } = page(underNow);
    // eslint-disable-next-line react-hooks/rules-of-hooks -- the hooks are the stand-ins above
    await useWorldChanges(deps).act(click);
    expect(seen).toEqual([underNow]);
  });
});

describe("TypeWorld: the server names a lower price for a build (D151)", () => {
  it("builds at that price without another click", async () => {
    vi.mocked(worldBuild).mockRejectedValueOnce(new ApiRequestError("PRICE_CHANGED", "price", 409, { price: 15 })).mockRejectedValue(new ApiRequestError("CELL_OCCUPIED", "taken", 409));
    const { deps } = page(underNow);
    // eslint-disable-next-line react-hooks/rules-of-hooks -- the hooks are the stand-ins above
    await useWorldChanges(deps).act(click);
    await queued[0]!();
    expect(vi.mocked(worldBuild).mock.calls.map(([body]) => body.price)).toEqual([30, 15]);
  });
});
