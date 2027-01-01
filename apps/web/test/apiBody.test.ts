import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/arrival", () => ({ sendFirstArrival: async () => undefined, arrivalSettled: async () => undefined }));

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const answering = (status: number, body: string) => vi.stubGlobal("fetch", async () => new Response(body, { status }));
const call = async () => (await import("../src/api")).fetchStanding("en");

describe("the body of an answer", () => {
  it("cut short on a good answer is a lost connection, not an empty result", async () => {
    answering(200, '{"lessonId": "l');
    await expect(call()).rejects.toMatchObject({ code: "NETWORK", status: 0 });
  });

  it("may be a literal null, and a refusal without JSON keeps its status", async () => {
    answering(200, "null");
    await expect(call()).resolves.toBeNull();
    vi.resetModules();
    answering(404, "<html>not found</html>");
    await expect(call()).rejects.toMatchObject({ code: "HTTP_404", status: 404 });
  });

  it("has a longer limit of its own, and one that never ends fails after it", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async (_path: string, init: { signal: AbortSignal }) => ({
      ok: true,
      status: 200,
      json: () => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
    }));
    let outcome: unknown = "waiting";
    void call().catch((e: unknown) => (outcome = e));
    // past the limit of the headers: a large answer is still arriving
    await vi.advanceTimersByTimeAsync(45_000);
    expect(outcome).toBe("waiting");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(outcome).toMatchObject({ code: "NETWORK" });
  });
});
