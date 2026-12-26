import { beforeEach, expect, it, vi } from "vitest";

vi.mock("../src/arrival", () => ({ sendFirstArrival: async () => undefined }));

let asked: number;
beforeEach(() => {
  vi.resetModules();
  asked = 0;
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ guest: true, xp: { total: ++asked } }), { status: 200 }));
});

it("asks once for everybody who wants to know at the same moment, and anew for whoever asks later", async () => {
  const { fetchMe, onMe } = await import("../src/api");
  const heard = vi.fn();
  onMe(heard);
  const slow = fetchMe();
  expect(fetchMe()).toBe(slow);
  await slow;
  expect(asked).toBe(1);
  expect(heard).toHaveBeenCalledTimes(1);
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect((await fetchMe()).xp.total).toBe(2);
});

it("does not hand a request that began earlier to somebody who asks after a change", async () => {
  const { fetchMe } = await import("../src/api");
  let answer!: (r: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (answer = resolve)));
  const before = fetchMe();
  const first = answer;
  await new Promise((resolve) => setTimeout(resolve, 5));
  const after = fetchMe();
  expect(after).not.toBe(before);
  first(new Response("{}", { status: 200 }));
  answer(new Response("{}", { status: 200 }));
  await Promise.all([before, after]);
});
