import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ident, inRoom, open, resetRoom, type Tab } from "./chatHelpers.js";

// Fan-out measurement (TG_007): N simulated read-only sockets and one writer; the time from sending a message until the last socket has it.
// The numbers (local Miniflare, one machine) go to docs/internal/tg007-report.md; the assertions only check that every socket got every message.
const tabs: Tab[] = [];
beforeEach(resetRoom);
afterEach(() => {
  for (const t of tabs.splice(0)) {
    try {
      t.ws.close(1000, "done");
    } catch {
      // closed
    }
  }
});

describe("fan-out of one room", () => {
  for (const n of [50, 300]) {
    it(`delivers every message to ${n} sockets`, async () => {
      await inRoom((room) => { room.limits.maxSockets = 2000; room.limits.rateMessages = 1000; });
      const writer = await open(ident("writer"));
      tabs.push(writer);
      const readers: Tab[] = [];
      const t0 = performance.now();
      for (let i = 0; i < n; i++) readers.push(await open(ident(null)));
      tabs.push(...readers);
      const connectMs = performance.now() - t0;
      const messages = 20;
      const times: number[] = [];
      for (let m = 0; m < messages; m++) {
        const start = performance.now();
        writer.say({ t: "send", text: `message ${m}` });
        for (const r of readers) await r.until((e): e is Extract<typeof e, { t: "msg" }> => e.t === "msg" && e.m.text === `message ${m}`, 0, 10_000);
        times.push(performance.now() - start);
      }
      times.sort((a, b) => a - b);
      // measured on a development machine (timer step 8 ms): 50 sockets 16 ms, 150 sockets 10 ms, 300 sockets 22 ms, 1000 sockets 78 ms (max of 20 messages)
      expect(times[times.length - 1]!, `slowest fan-out to ${n} sockets, connect ${connectMs} ms`).toBeLessThan(2000);
      expect(readers.every((r) => r.events.filter((e) => e.t === "msg").length === messages)).toBe(true);
    }, 60_000);
  }
});
