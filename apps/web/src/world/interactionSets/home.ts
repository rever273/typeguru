// Reactions to a click: things of a home: the door, the fire, the screen, the bed, the desk (the pattern: effect.ts).
import * as THREE from "three";
import { opacity, sm, type Reaction } from "./effect";

const door: Reaction = {
  seconds: 1.8,
  build(e, kit) {
    // the dark doorway behind and the door leaf turning about its hinge
    kit.part(e, 0x1c1712, 0.86, 0.9, 0.02, 0, 0.46, 0.09);
    kit.part(e, 0x7a5434, 0.88, 0.9, 0.06, 0, 0.46, 0.1);
  },
  step(e, k) {
    const p = e.parts;
    const a = Math.sin(Math.PI * k) * 1.25;
    p[1]!.rotation.y = -a;
    p[1]!.position.set(-0.45 + 0.44 * Math.cos(a), 0.46, 0.1 + 0.44 * Math.sin(a));
    opacity(p[0]!, 1);
  },
  still(e) {
    e.parts[1]!.visible = false;
  },
};

const inkwell: Reaction = {
  seconds: 3,
  inParts: true,
  build(e, kit) {
    // the quill writes in the air: a trail of ink dots follows its tip
    for (let i = 0; i < 12; i++) kit.part(e, 0x26305a, 0.03, 0.03, 0.03, 0, -5, 0, 0.9);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the quill rises out of the ink, writes a few loops in the air and dips back
    const up = sm(k, 0, 0.15) * (1 - sm(k, 0.82, 0.96));
    const write = sm(k, 0.18, 0.28) * (1 - sm(k, 0.7, 0.8));
    const tip = (t: number) => [0.01 + 0.1 * Math.sin(t * 7) * write, 0.38 + 0.32 * up + 0.05 * Math.sin(t * 14) * write, 0.12 * up] as const;
    if (R.quill) {
      const [x, y, z] = tip(e.t);
      R.quill.position.set(x, y, z);
      R.quill.rotation.z = -0.35 * up + 0.15 * Math.sin(e.t * 7) * write;
    }
    p.forEach((m, i) => {
      const [x, y, z] = tip(e.t - i * 0.05);
      m.visible = write > 0.3;
      m.position.set(x, y - 0.02, z);
      opacity(m, 0.9 * (1 - i / p.length) * write);
    });
  },
};

const torch: Reaction = {
  seconds: 1.8,
  build(e, kit) {
    // a warm flare round the flame and sparks that fly up from it
    kit.part(e, 0xffb347, 0.3, 0.34, 0.3, 0, 0.78, 0, 0.5);
    for (let i = 0; i < 7; i++) kit.part(e, i % 2 ? 0xffd45e : 0xff7a1f, 0.04, 0.04, 0.04, 0, 0.8, 0);
  },
  step(e, k, fade) {
    const p = e.parts;
    const flicker = 0.5 + 0.5 * Math.sin(e.t * 40);
    p[0]!.scale.set(0.3 + 0.12 * flicker, 0.34 + 0.2 * flicker, 0.3 + 0.12 * flicker);
    opacity(p[0]!, 0.55 * fade);
    p.slice(1).forEach((m, i) => {
      const s = (k * 2.2 + i / 6) % 1;
      const a = i * 2.4;
      m.position.set(Math.cos(a) * s * 0.18, 0.8 + s * 0.75, Math.sin(a) * s * 0.18);
      m.scale.setScalar(0.05 * (1 - s) * Math.min(1, fade * 3));
    });
  },
};

const fireplace: Reaction = {
  seconds: 2.6,
  build(e, kit) {
    // the fire flares up, sparks fly up the chimney and a puff of smoke rolls out under the mantel
    kit.part(e, 0xffb347, 0.42, 0.34, 0.26, 0, 0.2, -0.17, 0.45);
    for (let i = 0; i < 8; i++) kit.part(e, i % 2 ? 0xffd45e : 0xff7a1f, 0.03, 0.03, 0.03, 0, -5, 0);
    for (let i = 0; i < 2; i++) kit.part(e, 0x8a8580, 0.12, 0.12, 0.12, 0, -5, 0, 0.5);
  },
  step(e, k, fade) {
    const p = e.parts;
    opacity(p[0]!, (0.3 + 0.2 * Math.sin(e.t * 17) * Math.sin(e.t * 7)) * fade);
    p[0]!.scale.y = 0.34 * (1 + 0.25 * Math.sin(e.t * 13));
    p.slice(1, 9).forEach((m, i) => {
      const s = (k * 2.2 + i / 8) % 1;
      m.position.set(Math.sin(i * 2.7 + s * 4) * 0.12, 0.2 + s * 0.32, -0.2 + Math.cos(i * 1.3) * 0.05);
      m.visible = k < 0.9;
      m.scale.setScalar(0.03 * (1 - s));
    });
    p.slice(9).forEach((m, i) => {
      const s = Math.min(1, Math.max(0, (k - 0.2 - i * 0.15) / 0.6));
      m.visible = s > 0 && s < 1;
      m.position.set((i - 0.5) * 0.15, 0.5 + s * 0.15, 0.05 + s * 0.35);
      m.scale.setScalar(0.1 + 0.2 * s);
      opacity(m, 0.45 * (1 - s));
    });
  },
};

const tv: Reaction = {
  seconds: 2.6,
  build(e, kit) {
    // the screen flashes white, then shows colour bars that roll, then a bright line closes it
    kit.part(e, 0xffffff, 0.78, 0.42, 0.004, 0, 0.55, -0.441, 0.9);
    const bars = [0xffffff, 0xf2e94a, 0x4ae8f2, 0x4ad86a, 0xe84ad8, 0xe84a4a];
    bars.forEach((c, i) => kit.part(e, c, 0.13, 0.42, 0.004, -0.325 + i * 0.13, 0.55, -0.44, 0.95));
  },
  step(e, k) {
    const p = e.parts;
    const on = sm(k, 0.05, 0.15);
    opacity(p[0]!, 0.9 * (1 - on) * (k < 0.15 ? 1 : 0) + (k > 0.9 ? 0.9 * Math.sin(Math.PI * (k - 0.9) / 0.1) : 0));
    p[0]!.scale.y = k > 0.9 ? 0.42 * (1 - (k - 0.9) / 0.1) + 0.01 : 0.42;
    p.slice(1).forEach((m, i) => {
      m.visible = k > 0.12 && k < 0.9;
      // the bars roll sideways once, slowly
      const x = (((-0.325 + i * 0.13 + 0.39 + k * 0.4) % 0.78) + 0.78) % 0.78 - 0.39;
      m.position.x = x;
      opacity(m, 0.9);
    });
  },
};

const typewriter: Reaction = {
  seconds: 2,
  build(e, kit) {
    // keys jump up one after another, and the bell rings
    for (let i = 0; i < 6; i++) kit.part(e, 0xf8f8f4, 0.06, 0.04, 0.06, -0.25 + i * 0.1, 0.16, 0.1);
    kit.part(e, 0xffd966, 1, 1, 1, 0.3, 0.4, -0.2, 0.5);
  },
  step(e, k) {
    const p = e.parts;
    p.slice(0, 6).forEach((m, i) => {
      const s = Math.min(1, Math.max(0, (k * 2 - i * 0.08) % 1));
      m.position.y = 0.16 + 0.32 * Math.sin(Math.PI * s);
    });
    const ring = p[6]!;
    const r = Math.max(0, (k - 0.55) / 0.45);
    ring.scale.set(0.15 + r * 0.9, 0.15 + r * 0.9, 0.02);
    opacity(ring, 0.5 * (1 - r) * (k > 0.55 ? 1 : 0));
  },
};

const hourglass: Reaction = {
  seconds: 3.2,
  inParts: true,
  build(e, kit) {
    // sand motes spin round it as it turns over
    for (let i = 0; i < 10; i++) kit.part(e, i % 2 ? 0xe8cf8a : 0xfff0b8, 0.035, 0.035, 0.035, 0, -5, 0);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // it hops and turns over once; sand motes spin round it
    const flip = sm(k, 0.05, 0.45);
    if (R.base) {
      R.base.rotation.x = 2 * Math.PI * flip;
      R.base.position.y = 0.5 + 0.18 * Math.sin(Math.PI * flip);
    }
    p.forEach((m, i) => {
      const s = (k * 1.2 + i / p.length) % 1;
      const a = i * 2.4 + e.t * 3;
      m.visible = k > 0.15 && k < 0.95;
      m.position.set(Math.cos(a) * (0.32 + 0.1 * s), 0.1 + s * 0.9, Math.sin(a) * (0.32 + 0.1 * s));
      m.scale.setScalar(0.035 * Math.sin(Math.PI * s));
    });
  },
};

const bed: Reaction = {
  seconds: 3.2,
  build(e, kit) {
    // three Zs float up from the pillow
    for (let i = 0; i < 3; i++) {
      const z = new THREE.Group();
      e.group.add(z);
      kit.part(e, 0x5b6fd6, 1, 0.18, 0.18, 0, 0.5, 0, 1, z);
      kit.part(e, 0x5b6fd6, 1, 0.18, 0.18, 0, -0.5, 0, 1, z);
      kit.part(e, 0x5b6fd6, 1.2, 0.18, 0.18, 0, 0, 0, 1, z).rotation.z = Math.atan2(1, 1);
    }
  },
  step(e, k) {
    const p = e.parts;
    p.forEach((m, i) => {
      if (i % 3) return;
      const z = m.parent!;
      const s = Math.min(1, Math.max(0, (k - (i / 3) * 0.22) / 0.6));
      z.visible = s > 0 && s < 1;
      z.position.set(0.1 + 0.15 * s + 0.04 * Math.sin(s * 9), 0.5 + s * 0.6, -0.3 + 0.1 * s);
      z.scale.setScalar(0.05 + 0.06 * s);
      z.rotation.y = -0.3;
      for (const part of z.children) opacity(part as THREE.Mesh, Math.sin(Math.PI * s));
    });
  },
};

export const homeReactions = { door, inkwell, torch, fireplace, tv, typewriter, hourglass, bed };
