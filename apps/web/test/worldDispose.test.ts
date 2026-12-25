import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WalkerFigures } from "../src/world/life/walkerFigures";
import { bumpTexture, disposePictures, faceTexture } from "../src/world/surfaces/pictures";

afterEach(() => vi.unstubAllGlobals());

describe("what the world frees", () => {
  it("frees the pictures and the reliefs of the surfaces when the page closes", () => {
    const context = new Proxy({}, { get: (_t, name) => (String(name).startsWith("create") ? () => ({ addColorStop: () => {} }) : () => {}), set: () => true });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
    const face = { p: "plain", c: "#336699" } as const;
    const made = [faceTexture(face), bumpTexture(face)];
    const freed = made.map((t) => { const gone = vi.fn(); t.addEventListener("dispose", gone); return gone; });
    expect(bumpTexture(face)).toBe(made[1]);
    disposePictures();
    for (const gone of freed) expect(gone).toHaveBeenCalledTimes(1);
    expect(bumpTexture(face)).not.toBe(made[1]);
    disposePictures();
  });

  it("keeps the letters' material of the walkers while the crowd grows, and frees it at the end", () => {
    const figures = new WalkerFigures(new THREE.Group());
    const gone = vi.fn();
    (figures as unknown as { magic: THREE.Material }).magic.addEventListener("dispose", gone);
    figures.reserve(1);
    figures.reserve(30);
    expect(gone).not.toHaveBeenCalled();
    figures.dispose();
    expect(gone).toHaveBeenCalledTimes(1);
  });
});
