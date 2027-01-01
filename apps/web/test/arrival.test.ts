import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** the browser side of arrivals (D204): what is read from the address, when the server is told, and that a "no" stops everything */
class Storage {
  data = new Map<string, string>();
  getItem = (k: string) => this.data.get(k) ?? null;
  setItem = (k: string, v: string) => void this.data.set(k, v);
  removeItem = (k: string) => void this.data.delete(k);
}

let storage: Storage;
let calls: Array<{ url: string; method: string; body: any }>;
let status = 200;

beforeEach(() => {
  vi.resetModules();
  storage = new Storage();
  calls = [];
  status = 200;
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, method: String(init.method), body: init.body ? JSON.parse(String(init.body)) : null });
    return new Response("{}", { status });
  });
});
afterEach(() => vi.unstubAllGlobals());

const load = () => import("../src/arrival");
const HOST = "typeguru.org";

describe("readTouch", () => {
  it("reads the query string as it is, and the referring page without its query", async () => {
    const { readTouch, isMarked } = await load();
    const t = readTouch("?ref=a1&campaign=c1&other=1", "https://www.example.com/How-to-type?x=1#y", HOST);
    expect(t).toEqual({ query: "ref=a1&campaign=c1&other=1", referrer: "https://www.example.com/How-to-type" });
    expect(isMarked(t)).toBe(true);
  });

  it("ignores this site as a referrer, a referrer that is not a web address, and an empty query; caps a long one", async () => {
    const { readTouch, isMarked } = await load();
    expect(readTouch("?", "https://typeguru.org/blog", HOST)).toEqual({});
    expect(readTouch("", "javascript:alert(1)", HOST)).toEqual({});
    expect(readTouch("", "", HOST)).toEqual({});
    expect(isMarked({})).toBe(false);
    expect(readTouch(`?c=${"x".repeat(900)}`, "", HOST).query).toHaveLength(500);
  });
});

describe("captureArrival", () => {
  it("tells the server about a marked first visit at once, with the first and the last touch, and does not repeat it on a reload", async () => {
    const { captureArrival } = await load();
    await captureArrival("?ref=a1&campaign=c1", "", HOST);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: "/api/v1/arrival", method: "POST", body: { first: { query: "ref=a1&campaign=c1" }, last: { query: "ref=a1&campaign=c1" } } });
    await captureArrival("?ref=a1&campaign=c1", "", HOST);
    expect(calls).toHaveLength(1);
  });

  it("keeps the first source for good and sends only a new marked arrival as the last one", async () => {
    const { captureArrival } = await load();
    await captureArrival("?campaign=old", "", HOST);
    await captureArrival("?campaign=new", "", HOST);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toEqual({ first: { query: "campaign=old" }, last: { query: "campaign=new" } });
    // a plain return visit (no marker) says nothing
    await captureArrival("", "", HOST);
    expect(calls).toHaveLength(2);
  });

  it("sends nothing for a visitor who arrived with nothing until the first lesson, then sends the first visit once", async () => {
    const { captureArrival, sendFirstArrival } = await load();
    await captureArrival("", "", HOST);
    await captureArrival("", "", HOST);
    expect(calls).toHaveLength(0);
    await sendFirstArrival();
    await sendFirstArrival();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({ first: {} });
  });

  it("a first visit that came through a link is sent with its own source even when the first lesson is what sends it", async () => {
    status = 503;
    const { captureArrival, sendFirstArrival } = await load();
    await captureArrival("?campaign=r", "", HOST);
    expect(calls).toHaveLength(1);
    status = 200;
    // the page was left without an answer: the first lesson sends it again, as the first touch of that visit
    await sendFirstArrival();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toEqual({ first: { query: "campaign=r" }, last: { query: "campaign=r" } });
    await sendFirstArrival();
    expect(calls).toHaveLength(2);
  });

  it("stores nothing and sends nothing after a \"no\", and for Global Privacy Control", async () => {
    storage.setItem("tg_analytics", "denied");
    const first = await load();
    await first.captureArrival("?ref=a1&campaign=c1", "", HOST);
    await first.sendFirstArrival();
    expect(calls).toHaveLength(0);
    expect(storage.data.has("tg_arrival")).toBe(false);
    vi.resetModules();
    storage.data.clear();
    vi.stubGlobal("navigator", { globalPrivacyControl: true });
    const second = await load();
    await second.captureArrival("?ref=a1", "", HOST);
    expect(calls).toHaveLength(0);
  });

  it("forgetting deletes what the browser kept and asks the server to delete its rows", async () => {
    const { captureArrival, forgetArrival } = await load();
    await captureArrival("?campaign=c1", "", HOST);
    expect(storage.data.has("tg_arrival")).toBe(true);
    await forgetArrival();
    expect(storage.data.has("tg_arrival")).toBe(false);
    expect(calls.at(-1)).toMatchObject({ url: "/api/v1/arrival", method: "DELETE" });
  });

  it("deleting waits for a send that is on its way, and a no given meanwhile writes nothing back", async () => {
    let release: () => void = () => undefined;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, method: String(init.method), body: init.body ? JSON.parse(String(init.body)) : null });
      if (init.method === "POST") await new Promise<void>((resolve) => (release = resolve));
      return new Response("{}", { status: 200 });
    });
    const { captureArrival, forgetArrival } = await load();
    const sending = captureArrival("?ref=a1&campaign=c1", "", HOST);
    const forgetting = forgetArrival();
    await Promise.resolve();
    expect(calls.map((c) => c.method)).toEqual(["POST"]);
    storage.setItem("tg_analytics", "denied");
    release();
    await sending;
    await forgetting;
    expect(calls.map((c) => c.method)).toEqual(["POST", "DELETE"]);
    expect(storage.data.has("tg_arrival")).toBe(false);
  });

  it("Global Privacy Control deletes what an earlier visit left", async () => {
    const first = await load();
    await first.captureArrival("?campaign=c1", "", HOST);
    expect(storage.data.has("tg_arrival")).toBe(true);
    calls.length = 0;
    vi.stubGlobal("navigator", { globalPrivacyControl: true });
    await first.captureArrival("", "", HOST);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(storage.data.has("tg_arrival")).toBe(false);
    expect(calls.map((c) => c.method)).toContain("DELETE");
  });

  it("a server that cannot be reached never throws into the page", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    });
    const { captureArrival, sendFirstArrival } = await load();
    await expect(captureArrival("?campaign=c1", "", HOST)).resolves.toBeUndefined();
    await expect(sendFirstArrival()).resolves.toBeUndefined();
  });

  it("holds a request that may create a guest until the arrival has its answer", async () => {
    let release: () => void = () => undefined;
    vi.stubGlobal("fetch", async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return new Response("{}", { status: 200 });
    });
    const { captureArrival, arrivalSettled } = await load();
    void captureArrival("?campaign=c1", "", HOST);
    let started = false;
    const start = arrivalSettled().then(() => (started = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(started).toBe(false);
    release();
    await start;
    expect(started).toBe(true);
  });

  it("gives up a hanging arrival after two seconds, so its late cookie cannot arrive", async () => {
    vi.useFakeTimers();
    let aborted = false;
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => {
        aborted = true;
        reject(new Error("aborted"));
      });
    }));
    const { captureArrival, arrivalSettled } = await load();
    void captureArrival("?campaign=c1", "", HOST);
    const settled = arrivalSettled();
    await vi.advanceTimersByTimeAsync(1999);
    expect(aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await settled;
    expect(aborted).toBe(true);
    vi.useRealTimers();
  });
});
