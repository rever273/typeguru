// Effects that are not a reaction of one piece: the fireworks of a finished build and the letters of a typed word lighting up.
import * as THREE from "three";
import { blockType } from "@typeguru/core";
import { shapeGeometry } from "../shapes";
import { sphereSpark } from "../worldLife";
import type { Effect, Movement, PartKit, Spot } from "./effect";

/** the sparks of a finished build: a coloured ball, or a fountain of all colours for the daily one */
export function buildCelebration(group: THREE.Group, kit: PartKit, daily: boolean): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(kit.geo, kit.mat(0xffffff), 40);
  mesh.frustumCulled = false;
  const color = new THREE.Color();
  for (let i = 0; i < mesh.count; i++) {
    mesh.setColorAt(i, daily ? color.setHSL(i / mesh.count, 0.9, 0.63) : color.setHex(i % 3 === 0 ? 0xffd45e : i % 3 === 1 ? 0x70ffdb : 0xbb9dff));
  }
  group.add(mesh);
  return mesh;
}
function stepCelebration(e: Effect, t: number, pose: THREE.Object3D, daily: boolean): void {
  const mesh = e.parts[0] as THREE.InstancedMesh;
  const radius = 2.8 * (1 - (1 - t) ** 3);
  for (let i = 0; i < mesh.count; i++) {
    if (daily) {
      const angle = i * 2.4;
      pose.position.set(Math.cos(angle) * radius * .7, radius * (1 + i % 4 * .2) - 3 * t * t, Math.sin(angle) * radius * .7);
    } else sphereSpark(pose.position, i, mesh.count, i % 2 ? radius : radius * 0.66, t * t);
    pose.scale.setScalar(0.14 * (1 - t));
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}
export const celebrationMovement = (kit: PartKit, daily: boolean): Movement => ({
  step: (e, k) => stepCelebration(e, k, kit.pose, daily),
  still: (e) => stepCelebration(e, 0.38, kit.pose, daily),
});

/** bright copies of the letters over the standing ones (their shared glyph geometry) and one instanced mesh of sparks */
export function buildWord(e: Effect, kit: PartKit, cells: readonly Spot[]): void {
  cells.forEach((c, i) => {
    const t = blockType(c.type);
    if (!t) return;
    const glow = kit.mat(new THREE.Color().setHSL((i / cells.length) * 0.8, 1, 0.62).getHex(), 0);
    glow.blending = THREE.AdditiveBlending;
    glow.depthWrite = false;
    glow.transparent = true;
    const m = new THREE.Mesh(shapeGeometry(t), [glow, glow]);
    m.userData.shared = true;
    m.userData.delay = i * 0.09;
    m.position.set(c.x, c.y + (c.drop ?? 0), c.z);
    m.rotation.y = (c.rot * Math.PI) / 2;
    e.group.add(m);
    e.parts.push(m);
  });
  const sparks = new THREE.InstancedMesh(kit.geo, kit.mat(0xfff3b0), Math.min(48, cells.length * 6));
  sparks.frustumCulled = false;
  sparks.visible = !e.still;
  e.group.add(sparks);
  e.parts.push(sparks);
}
function stepWord(e: Effect, pose: THREE.Object3D): void {
  const sparks = e.parts[e.parts.length - 1] as THREE.InstancedMesh;
  const letters = e.parts.slice(0, -1);
  letters.forEach((m) => {
    const u = e.still ? 0.5 : Math.max(0, Math.min(1, (e.t - (m.userData.delay as number)) / 0.9));
    const hop = e.still ? 0 : Math.sin(Math.PI * Math.min(1, u * 1.6)) * 0.35;
    m.userData.baseY ??= m.position.y;
    m.position.y = (m.userData.baseY as number) + hop;
    m.scale.setScalar(1.02 + hop * 0.15);
    ((m.material as THREE.MeshBasicMaterial[])[0]!).opacity = 0.85 * Math.sin(Math.PI * u) * Math.min(1, (e.length - e.t) / 0.4);
  });
  if (!sparks.visible) return;
  const k = e.t / e.length;
  for (let i = 0; i < sparks.count; i++) {
    const from = letters[i % Math.max(1, letters.length)];
    if (!from) break;
    const a = i * 2.39996;
    const r = 0.25 + k * 1.1;
    pose.position.set(from.position.x + Math.cos(a) * r, ((from.userData.baseY as number | undefined) ?? from.position.y) + 0.6 + k * 1.6 * (0.6 + (i % 3) * 0.3), from.position.z + Math.sin(a) * r);
    pose.scale.setScalar(0.07 * (1 - k));
    pose.updateMatrix();
    sparks.setMatrixAt(i, pose.matrix);
  }
  sparks.instanceMatrix.needsUpdate = true;
}
export const wordMovement = (kit: PartKit): Movement => ({
  step: (e) => stepWord(e, kit.pose),
  still: (e) => stepWord(e, kit.pose),
});
