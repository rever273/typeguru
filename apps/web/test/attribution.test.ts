import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** the browser side of acquisition (D139): what is read from the address, when the server is told, and that a "no" stops everything */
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

const load = () => import("../src/attribution");
const HOST = "typeguru.org";

describe("readTouch", () => {
  it("reads the click id and the UTM parameters, and the referring page without its query", async () => {
    const { readTouch, isMarked } = await load();
    const t = readTouch("?qclid=abc123&utm_source=quora&utm_medium=cpc&utm_campaign=c1&utm_content=a&utm_term=typing&other=1", "https://www.quora.com/How-to-type?x=1#y", HOST);
    expect(t).toEqual({ qclid: "abc123", utmSource: "quora", utmMedium: "cpc", utmCampaign: "c1", utmContent: "a", utmTerm: "typing", referrer: "https://www.quora.com/How-to-type" });
    expect(isMarked(t)).toBe(true);
  });

  it("ignores this site as a referrer, a referrer that is not a web address, and blank values; caps long ones", async () => {
    const { readTouch, isMarked } = await load();
    expect(readTouch("?utm_source=%20%20", "https://typeguru.org/blog", HOST)).toEqual({});
    expect(readTouch("", "javascript:alert(1)", HOST)).toEqual({});
    expect(readTouch("", "", HOST)).toEqual({});
    expect(isMarked({})).toBe(false);
    expect(readTouch(`?utm_campaign=${"x".repeat(500)}`, "", HOST).utmCampaign).toHaveLength(150);
  });
});

describe("captureLanding", () => {
  it("tells the server about a marked first visit at once, with the first and the last touch, and does not repeat it on a reload", async () => {
    const { captureLanding } = await load();
    await captureLanding("?qclid=abc123&utm_source=quora&utm_campaign=c1", "", HOST);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: "/api/v1/attribution", method: "POST", body: { first: { qclid: "abc123", utmSource: "quora", utmCampaign: "c1" }, last: { qclid: "abc123", utmSource: "quora", utmCampaign: "c1" } } });
    await captureLanding("?qclid=abc123&utm_source=quora&utm_campaign=c1", "", HOST);
    expect(calls).toHaveLength(1);
  });

  it("keeps the first source for good and sends only a new marked arrival as the last one", async () => {
    const { captureLanding } = await load();
    await captureLanding("?utm_source=quora&utm_campaign=old", "", HOST);
    await captureLanding("?utm_source=newsletter&utm_campaign=new", "", HOST);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toEqual({ first: { utmSource: "quora", utmCampaign: "old" }, last: { utmSource: "newsletter", utmCampaign: "new" } });
    // a plain return visit (no marker) says nothing
    await captureLanding("", "", HOST);
    expect(calls).toHaveLength(2);
  });

  it("sends nothing for a visitor who arrived with nothing until the first lesson, then sends the first visit once", async () => {
    const { captureLanding, sendFirstTouch } = await load();
    await captureLanding("", "", HOST);
    await captureLanding("", "", HOST);
    expect(calls).toHaveLength(0);
    await sendFirstTouch();
    await sendFirstTouch();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({ first: {} });
  });

  it("a first visit that came through a link is sent with its own source even when the first lesson is what sends it", async () => {
    status = 503;
    const { captureLanding, sendFirstTouch } = await load();
    await captureLanding("?utm_source=reddit", "", HOST);
    expect(calls).toHaveLength(1);
    status = 200;
    // the page was left without an answer: the first lesson sends it again, as the first touch of that visit
    await sendFirstTouch();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toEqual({ first: { utmSource: "reddit" }, last: { utmSource: "reddit" } });
    await sendFirstTouch();
    expect(calls).toHaveLength(2);
  });

  it("stores nothing and sends nothing after a \"no\", and for Global Privacy Control", async () => {
    storage.setItem("tg_analytics", "denied");
    const first = await load();
    await first.captureLanding("?qclid=abc123&utm_source=quora", "", HOST);
    await first.sendFirstTouch();
    expect(calls).toHaveLength(0);
    expect(storage.data.has("tg_attribution")).toBe(false);
    vi.resetModules();
    storage.data.clear();
    vi.stubGlobal("navigator", { globalPrivacyControl: true });
    const second = await load();
    await second.captureLanding("?qclid=abc123", "", HOST);
    expect(calls).toHaveLength(0);
  });

  it("forgetting deletes what the browser kept and asks the server to delete its rows", async () => {
    const { captureLanding, forgetAttribution } = await load();
    await captureLanding("?utm_source=quora", "", HOST);
    expect(storage.data.has("tg_attribution")).toBe(true);
    await forgetAttribution();
    expect(storage.data.has("tg_attribution")).toBe(false);
    expect(calls.at(-1)).toMatchObject({ url: "/api/v1/attribution", method: "DELETE" });
  });

  it("deleting waits for a send that is on its way, and a no given meanwhile writes nothing back", async () => {
    let release: () => void = () => undefined;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, method: String(init.method), body: init.body ? JSON.parse(String(init.body)) : null });
      if (init.method === "POST") await new Promise<void>((resolve) => (release = resolve));
      return new Response("{}", { status: 200 });
    });
    const { captureLanding, forgetAttribution } = await load();
    const sending = captureLanding("?qclid=abc123&utm_source=quora", "", HOST);
    const forgetting = forgetAttribution();
    await Promise.resolve();
    expect(calls.map((c) => c.method)).toEqual(["POST"]);
    storage.setItem("tg_analytics", "denied");
    release();
    await sending;
    await forgetting;
    expect(calls.map((c) => c.method)).toEqual(["POST", "DELETE"]);
    expect(storage.data.has("tg_attribution")).toBe(false);
  });

  it("Global Privacy Control deletes what an earlier visit left", async () => {
    const first = await load();
    await first.captureLanding("?utm_source=quora", "", HOST);
    expect(storage.data.has("tg_attribution")).toBe(true);
    calls.length = 0;
    vi.stubGlobal("navigator", { globalPrivacyControl: true });
    await first.captureLanding("", "", HOST);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(storage.data.has("tg_attribution")).toBe(false);
    expect(calls.map((c) => c.method)).toContain("DELETE");
  });

  it("a server that cannot be reached never throws into the page", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    });
    const { captureLanding, sendFirstTouch } = await load();
    await expect(captureLanding("?utm_source=quora", "", HOST)).resolves.toBeUndefined();
    await expect(sendFirstTouch()).resolves.toBeUndefined();
  });
});
