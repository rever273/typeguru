// Reaction to a click: the treasure chest and its three surprises.
import * as THREE from "three";
import { blockType } from "@typeguru/core";
import { chestPartGeometry } from "../shapes";
import { faceMaterial } from "../textures";
import { sm, type ChestFx, type Effect, type PartKit, type Reaction } from "./effect";

/**
 * The chest has no gold in it. It is replaced by its own two halves: the lid swings up on the back hinge, a lining of straw rises to
 * the rim, and one of three surprises comes out: a rubber duck with bubbles, a jack-in-the-box with confetti, or a cat with hearts.
 */
function buildChest(e: Effect, kit: PartKit): void {
  const variant = e.variant ?? 0;
  const lid = new THREE.Group();
  lid.position.set(0, 0.34, -0.25);
  const item = new THREE.Group();
  const head = new THREE.Group();
  e.group.add(lid, item);
  const fx: ChestFx = { variant, lid, hay: [], item, head, spring: [], bits: [] };
  e.chest = fx;
  // the standing chest is taken out of the scene while this plays, and its own two halves (same geometry and surfaces) stand in for it
  const type = blockType(e.type ?? "treasure_chest");
  if (type && e.hidesBlock) {
    const materials = type.faces.map((f) => faceMaterial(f));
    const base = new THREE.Mesh(chestPartGeometry(type, "base"), materials);
    const top = new THREE.Mesh(chestPartGeometry(type, "lid"), materials);
    for (const m of [base, top]) m.castShadow = m.receiveShadow = true;
    e.group.add(base);
    lid.add(top);
  }
  for (const [x, w, h, d, c] of [[0, 0.6, 0.27, 0.36, 0xd9b45a], [-0.17, 0.24, 0.31, 0.3, 0xc99f45], [0.19, 0.22, 0.29, 0.28, 0xe6c46c]] as const) {
    const m = kit.part(e, c, w, h, d, x, 0.36, 0);
    m.userData.h = h;
    fx.hay.push(m);
  }
  const into = (c: number, w: number, h: number, d: number, x: number, y: number, z: number, parent: THREE.Object3D = item, o = 1) =>
    kit.part(e, c, w, h, d, x, y, z, o, parent);
  const extras = (n: number, c: (i: number) => number, o = 1) => {
    for (let i = 0; i < n; i++) fx.bits.push(into(c(i), 0.05, 0.05, 0.05, 0, -5, 0, e.group, o));
  };
  if (variant === 0) {
    // a rubber duck
    into(0xffd83a, 0.27, 0.16, 0.21, 0, 0.08, 0);
    into(0xf2c01e, 0.05, 0.1, 0.13, -0.15, 0.1, -0.01);
    into(0xf2c01e, 0.05, 0.1, 0.13, 0.15, 0.1, -0.01);
    into(0xffd83a, 0.09, 0.07, 0.07, 0, 0.17, -0.12);
    into(0xffd83a, 0.15, 0.15, 0.15, 0, 0.23, 0.05);
    into(0xff8a2a, 0.11, 0.045, 0.07, 0, 0.215, 0.16);
    for (const x of [-0.055, 0.055]) into(0x1c1c28, 0.03, 0.03, 0.02, x, 0.265, 0.13);
    extras(6, () => 0xbfeaff, 0.75);
  } else if (variant === 1) {
    // a jack-in-the-box on a spring, with confetti
    for (let i = 0; i < 7; i++) fx.spring.push(into(0xaeb4be, 0.1, 0.022, 0.1, 0, 0, 0));
    item.add(head);
    into(0xffd9b0, 0.27, 0.25, 0.25, 0, 0.125, 0, head);
    into(0xd63a3a, 0.2, 0.1, 0.2, 0, 0.3, 0, head);
    into(0xd63a3a, 0.12, 0.08, 0.12, 0, 0.38, 0, head);
    into(0xffd23a, 0.06, 0.06, 0.06, 0, 0.44, 0, head);
    into(0xe0382e, 0.06, 0.06, 0.05, 0, 0.115, 0.14, head);
    for (const x of [-0.06, 0.06]) into(0x1c1c28, 0.04, 0.05, 0.02, x, 0.17, 0.13, head);
    into(0x1c1c28, 0.14, 0.025, 0.02, 0, 0.055, 0.13, head);
    const palette = [0xff5a7a, 0x5ad8ff, 0xffd23a, 0x7bdc6b, 0xc08cff];
    extras(10, i => palette[i % palette.length]!);
  } else {
    // a cat peeking over the rim, with hearts
    item.add(head);
    into(0xf0a04b, 0.3, 0.22, 0.2, 0, 0.11, 0, head);
    for (const x of [-0.1, 0.1]) {
      into(0xf0a04b, 0.08, 0.11, 0.06, x, 0.27, 0, head);
      into(0xff9eb4, 0.04, 0.07, 0.02, x, 0.265, 0.03, head);
    }
    for (const x of [-0.07, 0.07]) {
      into(0x7bdc6b, 0.065, 0.065, 0.02, x, 0.14, 0.1, head);
      into(0x1c1c28, 0.02, 0.05, 0.02, x, 0.14, 0.11, head);
    }
    into(0xff7d9c, 0.04, 0.03, 0.02, 0, 0.09, 0.105, head);
    for (const s of [-1, 1]) for (const dy of [-0.012, 0.014]) into(0xfff6e8, 0.12, 0.008, 0.008, s * 0.2, 0.085 + dy, 0.1, head);
    for (const x of [-0.1, 0.1]) into(0xffe1b8, 0.09, 0.06, 0.09, x, -0.02, 0.15, item);
    extras(3, () => 0xff5a7a);
  }
}

function stepChest(e: Effect, k: number): void {
  const fx = e.chest;
  if (!fx) return;
  const t = e.t;
  const angle = 1.95 * sm(k, 0, 0.12) * (1 - sm(k, 0.86, 0.96));
  fx.lid.rotation.x = -angle;
  const lining = sm(angle, 0.05, 0.6);
  for (const m of fx.hay) {
    const h = m.userData.h as number;
    m.visible = lining > 0.01;
    m.scale.y = Math.max(0.001, h * lining);
    m.position.y = 0.36 + 0.5 * h * lining;
  }
  const r = sm(k, 0.14, 0.42) * (1 - sm(k, 0.78, 0.9));
  const { item, head, spring, bits } = fx;
  item.visible = r > 0.001;
  for (const m of bits) m.visible = false;
  if (fx.variant === 0) {
    // the duck bobs up and hops; bubbles rise out of the chest
    item.position.set(0, 0.45 + 0.2 * r + 0.08 * r * Math.abs(Math.sin(t * 7)), 0);
    item.rotation.z = Math.sin(t * 7) * 0.12 * r;
    bits.forEach((m, i) => {
      const s = (t * 0.75 + i / bits.length) % 1;
      m.visible = r > 0.2;
      m.position.set(Math.sin(i * 2.1) * 0.28, 0.6 + s * 1.0, Math.cos(i * 1.7) * 0.14);
      m.scale.setScalar(0.05 + 0.04 * (i % 3));
      (m.material as THREE.MeshBasicMaterial).opacity = 0.75 * Math.sin(Math.PI * s) * r;
    });
  } else if (fx.variant === 1) {
    // the spring shoots out and the head rocks on it; confetti bursts
    const stretch = r * 0.62 + 0.05 * r * Math.sin(t * 13);
    item.position.set(0, 0.5, 0);
    spring.forEach((m, i) => m.position.set(0, (i / (spring.length - 1)) * stretch, 0));
    head.position.y = stretch + 0.01;
    head.rotation.set(Math.sin(t * 6) * 0.1 * r, 0, Math.sin(t * 9) * 0.2 * r);
    const burst = sm(k, 0.3, 0.34) * (1 - sm(k, 0.7, 0.86));
    bits.forEach((m, i) => {
      const s = Math.min(1, Math.max(0, (k - 0.3) / 0.4));
      const a = i * 2.4;
      const out = 0.15 + 0.5 * (1 - (1 - s) ** 2);
      m.visible = burst > 0.01;
      m.position.set(Math.cos(a) * out, 0.9 + 0.45 * Math.sin(Math.PI * s * 0.8) * (0.5 + (i % 3) * 0.3) - 0.6 * s * s, Math.sin(a) * out);
      m.scale.setScalar(0.06 * burst);
      m.rotation.set(t * 5 + i, t * 4, 0);
    });
  } else {
    // the cat looks up, wiggles its ears, and hearts float away
    item.position.set(0, 0.4 + 0.24 * r, 0.02);
    head.rotation.set(0, Math.sin(t * 3.2) * 0.35 * r, Math.sin(t * 5) * 0.08 * r);
    bits.forEach((m, i) => {
      const s = (t * 0.6 + i / bits.length) % 1;
      m.visible = r > 0.5;
      m.position.set(Math.sin(i * 2.3 + t) * 0.12 + (i - 1) * 0.14, 0.95 + s * 0.6, 0.05);
      m.scale.setScalar(0.07 + 0.05 * Math.sin(Math.PI * s));
      m.rotation.z = Math.PI / 4;
      (m.material as THREE.MeshBasicMaterial).opacity = 1;
    });
  }
}

export const chest: Reaction = {
  seconds: 3.6,
  inParts: true,
  ownParts: true,
  build: buildChest,
  step: stepChest,
  still: (e) => stepChest(e, 0.5),
};
