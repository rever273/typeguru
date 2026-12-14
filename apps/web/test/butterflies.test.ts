import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Butterflies, favoured } from "../src/world/butterflies";

/** flower beds along a row: `n` of them that draw butterflies, and as many that do not */
function beds(n: number, wanted = true): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let x = 0; out.length < n; x++) {
    const v = new THREE.Vector3(x, 1, 0);
    if (favoured(v) === wanted) out.push(v);
  }
  return out;
}

describe("butterflies", () => {
  it("only about one flower bed in five draws one", () => {
    const all = Array.from({ length: 2000 }, (_, i) => new THREE.Vector3(i % 50, 1, Math.floor(i / 50)));
    const share = all.filter(favoured).length / all.length;
    expect(share).toBeGreaterThan(0.14);
    expect(share).toBeLessThan(0.26);
  });

  it("one to a chosen bed in view, at most four, none over the other beds, gone when the beds leave the view", () => {
    const b = new Butterflies();
    b.update(0.1, 0, () => beds(10, false));
    expect(b.count).toBe(0);
    b.update(10, 10, () => [...beds(10, false), ...beds(2)]);
    expect(b.count).toBe(2);
    b.update(10, 20, () => beds(20));
    expect(b.count).toBe(4);
    b.update(10, 30, () => []);
    for (let t = 0; t < 3; t += 0.1) b.update(0.1, 40 + t, () => []);
    expect(b.count).toBe(0);
    b.dispose();
  });

  it("stays while its bed is still in view, whatever order the beds come in", () => {
    const b = new Butterflies();
    const shown = beds(2);
    b.update(0.1, 0, () => shown);
    for (let t = 0; t < 40; t += 0.5) b.update(0.5, t, () => [...shown].reverse());
    expect(b.count).toBe(2);
    b.dispose();
  });
});
