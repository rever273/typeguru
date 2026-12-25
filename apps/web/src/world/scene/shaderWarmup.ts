import * as THREE from "three";
import { blockType } from "@typeguru/core";
import { tuftGeometry, tuftMaterial } from "../ambient";
import { materialsOf } from "./blockSurfaces";
import { cubeMaterial, mergedMaterial, shapeMaterial } from "../textures";

/** the longest the first blocks wait for their shaders */
const SHADERS_WAIT_MS = 2_500;
/** and when they are asked for without a first frame */
const SHADERS_START_MS = 1_000;

/**
 * 2026-12-23: a first visit builds some twenty shader programs, and drawing with one the graphics driver has not finished stops the page until
 * it has: one after another these stops made a second and a half. So once the sea is on the screen the programs of the blocks are asked for,
 * and the driver builds them side by side while the map is being fetched; the blocks are drawn when they are ready (WorldEngine.rebuild).
 */
export class ShaderWarmup {
  private state: "none" | "building" | "ready" = "none";
  private disposed = false;

  /** `redraw`: asks for a frame, once the programs are there */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    private readonly redraw: () => void,
  ) {}

  get ready(): boolean {
    return this.state === "ready";
  }
  /** asked for after the first frame; under a panel that covers the world there is none, but the palette's pictures wait for them */
  startSoon(): void {
    if (this.state === "none") setTimeout(() => this.start(), SHADERS_START_MS);
  }
  start(): void {
    if (this.state !== "none" || this.disposed) return;
    this.state = "building";
    const begin = () => {
      if (this.state === "ready") return;
      this.state = "ready";
      this.redraw();
    };
    // a driver that never answers must not keep the blocks hidden
    setTimeout(begin, SHADERS_WAIT_MS);
    const geometry = new THREE.BufferGeometry();
    // the program depends on the material, on which of these three the shape has, and on its mesh being instanced and tinted
    for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
    const instanced = (materials: THREE.Material | THREE.Material[], shape = geometry) => {
      const mesh = new THREE.InstancedMesh(shape, materials, 1);
      if (shape === geometry) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      return mesh;
    };
    const surfaces = (id: string, corners = false) => () => instanced(materialsOf(blockType(id)!, false, corners));
    const samples: Array<() => THREE.Object3D> = [
      () => instanced(cubeMaterial()),
      () => instanced(shapeMaterial(false)),
      () => instanced(shapeMaterial(true)),
      () => new THREE.Mesh(geometry, mergedMaterial()),
      () => instanced(tuftMaterial(blockType("grass")!), tuftGeometry()),
      // surfaces with a shader of their own that most views hold
      surfaces("glass_block"),
      surfaces("oak_tree"),
      surfaces("magic_portal"),
      surfaces("lava", true),
      surfaces("magma_rock", true),
      surfaces("rocky_ground", true),
    ];
    const asked: Array<Promise<unknown>> = [];
    // one at a time, so that asking (the surface's picture, the program's text) never stops the page for long either
    const next = () => {
      if (this.disposed) return;
      const sample = samples.shift();
      if (!sample) {
        geometry.dispose();
        void Promise.all(asked).then(begin, begin);
        return;
      }
      try {
        asked.push(this.renderer.compileAsync(sample(), this.camera, this.scene));
      } catch {
        // drawn without: the block's first frame builds it
      }
      setTimeout(next, 0);
    };
    setTimeout(next, 0);
  }

  dispose(): void {
    this.disposed = true;
  }
}
