import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/arrival", () => ({ sendFirstArrival: async () => undefined, arrivalSettled: async () => undefined }));

/** the server's settings row, answered as the worker does: a change with an old revision is refused */
let row: { revision: number; values: Record<string, unknown> };
let log: string[];
let hold: Promise<void> | null;
beforeEach(() => {
  vi.resetModules();
  row = { revision: 4, values: { typingKeysNumbers: 50 } };
  log = [];
  hold = null;
  vi.stubGlobal("fetch", async (path: string, init: { method: string; body?: string }) => {
    const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (init.method === "PUT") {
      const { revision, values } = JSON.parse(init.body!) as { revision: string; values: Record<string, unknown> };
      if (hold) await hold;
      if (revision !== String(row.revision)) return answer(409, { error: { code: "SETTINGS_CHANGED", message: "" } });
      row = { revision: row.revision + 1, values: { ...row.values, ...values } };
      log.push(`saved ${JSON.stringify(values)}`);
      return answer(200, { values: row.values, revision: String(row.revision) });
    }
    if (path.endsWith("/start")) {
      log.push(`start ${JSON.stringify(row.values)}`);
      return answer(201, { lessonId: "l", keys: [], tokens: [] });
    }
    return answer(200, { values: row.values, revision: String(row.revision) });
  });
});

describe("a settings change", () => {
  it("is on the server before a lesson or a test started right after it, and before the page reads it again", async () => {
    const api = await import("../src/api");
    let release = () => {};
    hold = new Promise((resolve) => (release = resolve));
    const saved = api.changePracticeSettings("4", { typingKeysNumbers: 0 });
    const read = api.fetchPracticeSettings();
    const started = [api.startTypingKeys(), api.startTest()];
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(log).toEqual([]);
    release();
    await Promise.all([saved, ...started]);
    expect(log).toEqual(['saved {"typingKeysNumbers":0}', 'start {"typingKeysNumbers":0}', 'start {"typingKeysNumbers":0}']);
    expect((await read).values.typingKeysNumbers).toBe(0);
  });

  it("made while the last one is being saved is put on top of it, with the revision it could not know", async () => {
    const api = await import("../src/api");
    const first = api.changePracticeSettings("4", { typingKeysNumbers: 10 });
    const second = api.changePracticeSettings("4", { typingKeysNumbers: 0, typingKeysPunctuation: 0 });
    await Promise.all([first, second]);
    expect(row.values).toEqual({ typingKeysNumbers: 0, typingKeysPunctuation: 0 });
  });

  it("that fails is reported and does not hold up the next request", async () => {
    const api = await import("../src/api");
    const works = globalThis.fetch;
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    const failed = api.changePracticeSettings("4", { typingKeysNumbers: 0 });
    await expect(failed).rejects.toMatchObject({ code: "NETWORK" });
    vi.stubGlobal("fetch", works);
    await api.startTypingKeys();
    expect(log).toEqual(['start {"typingKeysNumbers":50}']);
  });
});
