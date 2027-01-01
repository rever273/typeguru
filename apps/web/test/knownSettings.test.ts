import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/arrival", () => ({ sendFirstArrival: async () => undefined, arrivalSettled: async () => undefined }));
// the hook is run without a renderer: its first values are what a new lesson shows
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useEffect: () => {},
  useState: <T>(value: T | (() => T)) => [typeof value === "function" ? (value as () => T)() : value, () => {}],
  useRef: <T>(current: T) => ({ current }),
}));

/** the answers the test releases by hand, in the order of the requests */
let pending: ((body: unknown) => void)[];
beforeEach(() => {
  vi.resetModules();
  pending = [];
  vi.stubGlobal("window", { dispatchEvent: () => true });
  // storage blocked: every access throws, and nothing here may need it
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => pending.push((body) => resolve(new Response(JSON.stringify(body))))));
});
const load = async () => ({ api: await import("../src/api"), hook: (await import("../src/pages/lesson/useLessonSettings")).useLessonSettings });
type Api = Awaited<ReturnType<typeof load>>["api"];
const quiet = { values: { typingSoundsEnabled: false, typingDailyGoalMinutes: 0, typingKeysMinAccuracy: 90 } };
/** one request and its answer */
const answered = async <T>(call: () => Promise<T>, body: unknown): Promise<T> => {
  const count = pending.length;
  const asking = call();
  await vi.waitFor(() => expect(pending).toHaveLength(count + 1));
  pending[count]!(body);
  return asking;
};
const me = async (api: Api, ownerTag: string | null, guest = true) => {
  await new Promise((r) => setTimeout(r, 0)); // the shared request of the task before is let go
  await answered(api.fetchMe, { guest, ownerTag });
};
const settings = (api: Api) => answered(api.fetchSettings, quiet);
const plan = (api: Api, ownerTag: string) => answered(api.startTypingKeys, { lessonId: "l", keys: [], tokens: [], ownerTag });

describe("the settings a new lesson starts with", () => {
  it("are the last answer, and the defaults before the first one", async () => {
    const { api, hook } = await load();
    expect(hook("en", false, false).soundsRef.current).toBe(true);
    await settings(api);
    const lesson = hook("en", false, false);
    expect([lesson.soundsRef.current, lesson.dailyGoal, lesson.minAccuracy]).toEqual([false, 0, 0.9]);
  });

  it("stay when a guest gets the first tag, and are not used for a second one from /me or a plan", async () => {
    const { api, hook } = await load();
    await me(api, null);
    await settings(api);
    await plan(api, "first");
    expect(api.knownSettings("first")).toEqual(quiet.values);
    expect(hook("en", false, false, "first").soundsRef.current).toBe(false);
    expect(api.knownSettings("second")).toBeNull();
    expect(hook("en", false, false, "second").soundsRef.current).toBe(true);
    await me(api, "second");
    expect(api.knownSettings()).toBeNull();
    await settings(api);
    await plan(api, "third");
    expect(api.knownSettings("third")).toBeNull();
    expect(api.knownSettings()).toBeNull();
  });

  it("are dropped when /me finds a guest without a tag where an account was", async () => {
    const { api } = await load();
    await me(api, null, false);
    await settings(api);
    await me(api, null);
    expect(api.knownSettings()).toBeNull();
  });

  it("are dropped at a log-in or log-out, and so is a late answer for the earlier person", async () => {
    const { api } = await load();
    await settings(api);
    api.announceAuth(false);
    expect(api.knownSettings()).toEqual(quiet.values);
    const late = api.fetchSettings();
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    api.announceAuth();
    expect(api.knownSettings()).toBeNull();
    pending[1]!(quiet);
    await late;
    expect(api.knownSettings()).toBeNull();
  });

  it("does not file a late answer under the person a plan has just named", async () => {
    const { api } = await load();
    await plan(api, "first");
    const late = api.fetchSettings();
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    await plan(api, "second");
    pending[1]!(quiet);
    await late;
    expect(api.knownSettings()).toBeNull();
  });

  it("are not replaced by a read older than a save", async () => {
    const { api } = await load();
    const read = api.fetchSettings();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const saved = api.savePracticeSettings("1", quiet.values);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[1]!(quiet);
    await saved;
    pending[0]!({ values: { typingSoundsEnabled: true } });
    await read;
    expect(api.knownSettings()).toEqual(quiet.values);
  });
});
