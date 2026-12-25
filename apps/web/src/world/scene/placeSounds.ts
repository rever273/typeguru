import * as THREE from "three";
import { REGION, type BlockMap } from "./blockMap";
import type { Cell } from "../construction";
import type { ViewCamera } from "./viewCamera";
import type { Ambient } from "../worldSounds";

/** How well the places of the world are heard from where the camera is (the sounds themselves are worldSounds.ts). */

export const SILENCE = { fountain: 0, construction: 0, traffic: 0 };

/** 0..1 for each place that sounds: how near the middle of the view the nearest one is, and how close the camera has come */
export function placeSounds(view: ViewCamera, map: BlockMap, sites: () => Cell[], nearestCar: (x: number, z: number) => number): Record<Ambient, number> {
  // 2026-12-21: quieter overall: a place is heard only with the camera close (zoom) and the view's middle near it (distance), both falling off steeply
  const close = THREE.MathUtils.smoothstep(view.camera.zoom, 0.7, 1.8) ** 1.5;
  if (close <= 0) return { ...SILENCE };
  const t = view.controls.target;
  const near = (d: number, reach: number) => Math.max(0, 1 - d / reach) ** 2 * close;
  const FOUNTAIN_REACH = 10;
  let fountain = Infinity;
  for (let rz = Math.floor((t.z - FOUNTAIN_REACH) / REGION); rz <= Math.floor((t.z + FOUNTAIN_REACH) / REGION); rz++)
    for (let rx = Math.floor((t.x - FOUNTAIN_REACH) / REGION); rx <= Math.floor((t.x + FOUNTAIN_REACH) / REGION); rx++)
      for (const b of map.byGroup.get(`fountain|${rx}:${rz}`) ?? []) fountain = Math.min(fountain, Math.hypot(b.x - t.x, b.z - t.z));
  let site = Infinity;
  for (const c of sites()) site = Math.min(site, Math.hypot(c.x - t.x, c.z - t.z));
  return { fountain: near(fountain, FOUNTAIN_REACH), construction: near(site, 20), traffic: near(nearestCar(t.x, t.z), 12) };
}

/** 0..1: how well a sound at (x, z) is heard: near the middle of the view and with the camera close (as soundLevels) */
export function soundLevelAt(view: ViewCamera, x: number, z: number): number {
  // 2026-12-21: the sound grows as the camera comes close (zoom) to the source (its distance from the middle of the view), and is faint otherwise
  const close = THREE.MathUtils.smoothstep(view.camera.zoom, 0.6, 1.7) ** 1.5;
  const t = view.controls.target;
  return Math.max(0, 1 - Math.hypot(x - t.x, z - t.z) / 20) ** 2 * close;
}
