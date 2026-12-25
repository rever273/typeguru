// Reactions to a click: who and what is alive (or nearly): the duck, the owl, the robot, the egg, the snowman, plants (the pattern: effect.ts).
import { opacity, type Reaction } from "./effect";

const duck: Reaction = {
  seconds: 2.6,
  inParts: true,
  build(e, kit) {
    // three bars of sound spread from the beak
    for (let i = 0; i < 3; i++) kit.part(e, 0xffffff, 0.025, 0.16, 0.025, 0, 0.56, 0.5, 0.8);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // three quacks: the bill opens and snaps shut, the duck squashes on each one
    const beat = k * 3;
    const q = Math.max(0, Math.sin(Math.PI * Math.min(1, (beat % 1) / 0.7))) * (k < 0.95 ? 1 : 0);
    if (R.bill) R.bill.rotation.x = -0.42 * q;
    if (R.jaw) R.jaw.rotation.x = 0.5 * q;
    if (R.body) {
      R.body.scale.set(1 - 0.03 * q, 1 + 0.06 * q, 1 - 0.03 * q);
      R.body.rotation.x = -0.05 * q;
    }
    p.forEach((m, i) => {
      const phase = Math.min(1, Math.max(0, ((beat % 1) - 0.2) / 0.8));
      const active = k < 0.95 && phase > 0;
      m.visible = active;
      const spread = (i - 1) * 0.5;
      const r = 0.12 + phase * 0.5;
      m.position.set(Math.sin(spread) * r, 0.58 + 0.22 * Math.sin(spread) * r * 0.5, 0.36 + Math.cos(spread) * r);
      m.rotation.y = spread;
      opacity(m, 0.8 * (1 - phase));
    });
  },
};

const owl: Reaction = {
  seconds: 2.8,
  inParts: true,
  build(e, kit) {
    // two "hoo" notes float up
    for (let i = 0; i < 2; i++) kit.part(e, 0xffd36a, 0.07, 0.07, 0.07, 0, 1, 0, 0.9);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // it looks left, then right, blinks twice and tilts its head, then settles; the notes float up after the second blink
    const env = Math.sin(Math.PI * k) ** 0.6;
    const bump = (c: number, w: number) => Math.max(0, 1 - Math.abs(k - c) / w);
    if (R.head) {
      R.head.rotation.y = 0.75 * Math.sin(2 * Math.PI * 1.5 * k) * env;
      R.head.rotation.z = 0.14 * Math.sin(2 * Math.PI * 1.5 * k + 1.2) * env;
    }
    if (R.eyes) R.eyes.scale.y = 1 - 0.94 * Math.max(bump(0.33, 0.05), bump(0.45, 0.05));
    if (R.body) R.body.scale.y = 1 + 0.025 * Math.sin(k * Math.PI * 6) * env;
    p.forEach((m, i) => {
      const s = Math.min(1, Math.max(0, (k - 0.5 - i * 0.16) / 0.4));
      m.visible = s > 0 && s < 1;
      m.position.set((i ? 0.18 : -0.15) + 0.06 * Math.sin(s * 9), 1.05 + s * 0.5, 0.05);
      m.rotation.z = Math.PI / 4;
      opacity(m, 0.9 * Math.sin(Math.PI * s));
    });
  },
};

const robot: Reaction = {
  seconds: 2,
  build(e, kit) {
    // the chest light flashes and rings of signal spread from the aerial
    kit.part(e, 0xbffcff, 0.14, 0.12, 0.03, 0, 0.48, 0.14);
    for (let i = 0; i < 3; i++) kit.part(e, 0x8af4ff, 1, 1, 1, 0, 0.7, 0, 0.6);
  },
  step(e, k, fade) {
    const p = e.parts;
    const on = Math.floor(e.t * 6) % 2 === 0 && k < 0.8;
    p[0]!.visible = on;
    p.slice(1).forEach((m, i) => {
      const r = (k * 2 + i / 3) % 1;
      m.scale.set(0.2 + r * 1.1, 0.03, 0.2 + r * 1.1);
      opacity(m, 0.5 * (1 - r) * fade);
    });
  },
};

const egg: Reaction = {
  seconds: 2.4,
  build(e, kit) {
    // the egg glows warm through its cracks and puffs of smoke rise from it
    kit.part(e, 0xff8a3a, 0.62, 0.9, 0.62, 0, 0.4, 0, 0.35);
    for (let i = 0; i < 5; i++) kit.part(e, 0xb9b0b8, 0.1, 0.1, 0.1, 0, 0.8, 0, 0.5);
  },
  step(e, k, fade) {
    const p = e.parts;
    const pulse = 0.5 + 0.5 * Math.sin(e.t * 7);
    p[0]!.scale.set(0.58 + 0.1 * pulse, 0.86 + 0.1 * pulse, 0.58 + 0.1 * pulse);
    opacity(p[0]!, (0.18 + 0.3 * pulse) * fade);
    p.slice(1).forEach((m, i) => {
      const s = (k * 1.7 + i / 5) % 1;
      m.position.set(Math.sin(i * 2.7 + s * 4) * 0.12, 0.8 + s * 0.7, Math.cos(i * 1.9) * 0.1);
      m.scale.setScalar(0.08 + 0.18 * s);
      opacity(m, 0.5 * (1 - s) * Math.min(1, fade * 3));
    });
  },
};

const snowman: Reaction = {
  seconds: 2.4,
  build(e, kit) {
    // snowflakes tumbling down round it
    for (let i = 0; i < 12; i++) kit.part(e, 0xffffff, 0.05, 0.05, 0.05, 0, 1.4, 0, 0.9);
  },
  step(e, k, fade) {
    const p = e.parts;
    p.forEach((m, i) => {
      const s = (k * 1.6 + i / p.length) % 1;
      const a = i * 2.1 + e.t;
      m.position.set(Math.cos(a) * (0.25 + 0.2 * (i % 3) / 2), 1.5 - s * 1.45, Math.sin(a) * (0.25 + 0.2 * (i % 3) / 2));
      m.rotation.set(e.t * 3 + i, e.t * 2, 0);
      opacity(m, 0.9 * Math.min(1, fade * 3));
    });
  },
};

const mushroom: Reaction = {
  seconds: 2.2,
  inParts: true,
  build(e, kit) {
    // spores puff out of the cap
    for (let i = 0; i < 9; i++) kit.part(e, e.type === "mushroom_brown" ? 0xe8d3a0 : 0xfff3d0, 0.04, 0.04, 0.04, 0, 0.7, 0, 0.9);
  },
  step(e, k, fade) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the cap bounces like a spring: squash, stretch, squash, and the spores puff out on each squash
    const wave = Math.sin(2 * Math.PI * 3 * k) * Math.exp(-2.6 * k);
    if (R.stem) R.stem.scale.set(1 + 0.07 * wave, 1 - 0.1 * wave, 1 + 0.07 * wave);
    if (R.cap) {
      R.cap.position.y = 0.6 * (1 - 0.1 * wave);
      R.cap.scale.set(1 + 0.08 * wave, 1 - 0.2 * wave, 1 + 0.08 * wave);
      R.cap.rotation.y = 0.12 * wave;
    }
    p.forEach((m, i) => {
      const s = (k * 1.5 + i / p.length) % 1;
      const a = i * 2.4;
      const out = 0.15 + s * 0.5;
      m.position.set(Math.cos(a) * out, 0.75 + s * 0.8 - 0.2 * s * s, Math.sin(a) * out);
      m.scale.setScalar(0.04 + 0.05 * Math.sin(Math.PI * s));
      m.visible = k < 0.8;
      opacity(m, 0.9 * Math.sin(Math.PI * s) * Math.min(1, fade * 4));
    });
  },
};

const cactus: Reaction = {
  seconds: 2.8,
  inParts: true,
  build(e, kit) {
    // pink petals drift off the flower
    for (let i = 0; i < 7; i++) kit.part(e, 0xf29bb8, 0.035, 0.012, 0.035, 0, 0.9, 0, 0.95);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // it waves with both arms and its flower opens wide and turns
    const env = Math.sin(Math.PI * k) ** 0.6;
    const wave = Math.sin(2 * Math.PI * 3.5 * k);
    if (R.armR) R.armR.rotation.z = (0.2 + 0.55 * wave) * env;
    if (R.armL) R.armL.rotation.z = -(0.2 + 0.55 * Math.sin(2 * Math.PI * 3.5 * k + 1.6)) * env;
    if (R.flower) {
      R.flower.scale.setScalar(1 + 0.6 * Math.sin(Math.PI * k) ** 2);
      R.flower.rotation.y = 2 * Math.PI * k * 2 * env;
    }
    if (R.trunk) R.trunk.rotation.z = 0.025 * wave * env;
    p.forEach((m, i) => {
      const s = Math.min(1, Math.max(0, (k * 1.2 - 0.18 - i * 0.08) / 0.6));
      const a = i * 1.9;
      m.visible = s > 0 && s < 1;
      m.position.set(Math.cos(a) * s * 0.3, 0.92 + s * 0.2 - 0.85 * s * s, Math.sin(a) * s * 0.3);
      m.rotation.set(e.t * 4 + i, e.t * 3, 0);
      opacity(m, 0.95 * (1 - s));
    });
  },
};

export const creatureReactions = { duck, owl, robot, egg, snowman, mushroom, cactus };
