import { describe, expect, it, vi } from "vitest";
import { admitSound, MAX_LATE_MS, MIN_GAP_MS, playSlip, RETRY_MS } from "../src/practiceSounds";
import { placementSound } from "../src/world/blockSounds";

it("selects placement sounds by material and gives unique and indoor objects a chime", () => {
  expect(placementSound("grass")).toBe("soft");
  expect(placementSound("bench")).toBe("wood");
  expect(placementSound("red_brick")).toBe("solid");
  expect(placementSound("wall_clock")).toBe("special");
  expect(placementSound("fountain")).toBe("special");
});

describe("key sounds", () => {
  it("plays one sound for a burst of keys handled at once", () => {
    const played = Array.from({ length: 40 }, (_, i) => admitSound("shoot", 1000 + i * 0.5, 1000 + i * 0.5)).filter(Boolean);
    expect(played).toHaveLength(1);
  });

  it("stays silent for keys that waited while the page was stalled, however slowly they are handled afterwards", () => {
    const pressed = 5000;
    const handled = Array.from({ length: 20 }, (_, i) => admitSound("incorrect", pressed + MAX_LATE_MS + 1 + i * 50, pressed + i));
    expect(handled).toEqual(Array(20).fill(false));
  });

  it("keeps every key of fast typing", () => {
    const at = (i: number) => 9000 + i * (MIN_GAP_MS + 20);
    expect(Array.from({ length: 10 }, (_, i) => admitSound("shoot", at(i), at(i)))).toEqual(Array(10).fill(true));
  });
});

it("answers a wrong Shift with two notes going up, and with nothing when sounds are off or the key is old", async () => {
  const notes: number[] = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  vi.stubGlobal("AudioContext", class {
    state = "running";
    currentTime = 0;
    createGain() { return { gain: param(), connect: (to: unknown) => to }; }
    createOscillator() { const frequency = param(); return { frequency, connect: (to: unknown) => to, start: () => notes.push(frequency.value), stop() {} }; }
  });
  playSlip(false, performance.now());
  playSlip(true, performance.now() - MAX_LATE_MS - 50);
  await Promise.resolve();
  expect(notes).toEqual([]);
  playSlip(true, performance.now());
  await Promise.resolve();
  expect(notes).toHaveLength(2);
  expect(notes[1]).toBeGreaterThan(notes[0]!);
});

it("asks again for a sound file that did not load, instead of staying silent for the whole visit", async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
  let started = 0, asked = 0, online = false;
  vi.stubGlobal("AudioContext", class {
    state = "running";
    decodeAudioData = async () => ({});
    createGain() { return { gain: {}, connect() {} }; }
    createBufferSource() { return { connect: (to: unknown) => to, start: () => started++ }; }
  });
  vi.stubGlobal("fetch", async () => { asked++; if (!online) throw new TypeError("offline"); return new Response("x"); });
  const { playSound } = await import("../src/practiceSounds");
  const press = async () => { vi.advanceTimersByTime(100); playSound("shoot"); for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setImmediate(r)); };
  await press();
  online = true;
  await press();
  expect([asked, started]).toEqual([1, 0]);
  vi.advanceTimersByTime(RETRY_MS);
  await press();
  await press();
  expect([asked, started]).toEqual([2, 2]);
  vi.useRealTimers();
});
