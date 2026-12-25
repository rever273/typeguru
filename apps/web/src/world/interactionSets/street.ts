// Reactions to a click: what stands in the street, a yard or on the water: the box for letters, lamps, water, the phone booth, smoke and steam (the pattern: effect.ts).
import * as THREE from "three";
import { opacity, sm, type Reaction } from "./effect";

const mailbox: Reaction = {
  seconds: 2,
  build(e, kit) {
    // the front door of the box drops open and a letter peeks out
    kit.part(e, 0x3a4a5c, 0.2, 0.16, 0.02, 0, 0.63, 0.24);
    kit.part(e, 0xfffdf6, 0.15, 0.1, 0.015, 0, 0.66, 0.2);
  },
  step(e, k) {
    const p = e.parts;
    const open = Math.sin(Math.PI * k) * 1.3;
    p[0]!.rotation.x = open;
    p[0]!.position.set(0, 0.55 + 0.08 * Math.cos(open), 0.24 + 0.08 * Math.sin(open));
    p[1]!.position.y = 0.62 + 0.12 * Math.sin(Math.PI * k);
  },
};

const lamp: Reaction = {
  seconds: 1.4,
  build(e, kit) {
    kit.part(e, 0xffe28a, 0.34, 0.34, 0.34, 0, 0.9, 0, 0.6);
  },
  step(e, k) {
    const p = e.parts;
    opacity(p[0]!, [0.7, 0, 0.6, 0.15, 0.7, 0, 0.5, 0.6][Math.floor(k * 8)] ?? 0);
  },
};

const wallLamp: Reaction = {
  seconds: 1.4,
  build(e, kit) {
    kit.part(e, 0xffe28a, 0.26, 0.3, 0.26, 0, 0.575, -0.25, 0.6);
  },
  step: lamp.step,
};

const fountain: Reaction = {
  seconds: 2.2,
  build(e, kit) {
    for (let i = 0; i < 10; i++) kit.part(e, 0x8fd4ff, 0.06, 0.06, 0.06, 0, 0.8, 0, 0.85);
  },
  step(e, k, fade) {
    const p = e.parts;
    p.forEach((m, i) => {
      const a = (i / p.length) * Math.PI * 2;
      const s = (k * 2 + i / p.length) % 1;
      m.position.set(Math.cos(a) * s * 0.35, 0.8 + s * 1.4 - s * s * 1.6, Math.sin(a) * s * 0.35);
      opacity(m, 0.85 * fade);
    });
  },
};

const manhole: Reaction = {
  seconds: 2.4,
  inParts: true,
  build(e, kit) {
    // a dark hole under the cover, and steam coming out
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.004, 20), kit.mat(0x101114));
    hole.position.set(0, 0.032, 0);
    e.group.add(hole);
    e.parts.push(hole);
    for (let i = 0; i < 6; i++) kit.part(e, 0xe4e6ea, 0.2, 0.2, 0.2, 0, 0.1, 0, 0.5);
  },
  step(e, k, fade) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the cover is pushed up on one edge, falls back with a clang and rattles
    const up = sm(k, 0.0, 0.12) * (1 - sm(k, 0.62, 0.7));
    const rattle = k > 0.68 ? Math.exp(-14 * (k - 0.68)) * Math.sin(70 * (k - 0.68)) * 0.07 : 0;
    if (R.cover) R.cover.rotation.z = 1.05 * up + rattle;
    const hole = p[0]!;
    hole.visible = up > 0.05;
    p.slice(1).forEach((m, i) => {
      const s = (k * 1.3 + i / 6) % 1;
      m.visible = k > 0.04 && k < 0.85;
      m.position.set(Math.sin(i * 2.5 + s * 3) * 0.25, 0.1 + s * 1.0, Math.cos(i * 1.7) * 0.2);
      m.scale.setScalar(0.12 + 0.35 * s);
      opacity(m, 0.5 * (1 - s) * Math.min(1, up * 3) * Math.min(1, fade * 4));
    });
  },
};

const hydrant: Reaction = {
  seconds: 2.4,
  build(e, kit) {
    // water jets out of both side outlets and rises over the cap
    for (let i = 0; i < 16; i++) kit.part(e, i % 3 ? 0x8fd4ff : 0xdff4ff, 0.05, 0.05, 0.05, 0, 0.33, 0, 0.9);
  },
  step(e, k, fade) {
    const p = e.parts;
    p.forEach((m, i) => {
      const side = i % 2 ? 1 : -1;
      const s = ((k * 3 + (i >> 1) / 8) % 1);
      // the side jets arc out and down; the last ones leap straight up over the cap
      if (i >= 12) {
        m.position.set(Math.sin(i * 3.1) * 0.05, 0.66 + s * 0.55 - 0.45 * s * s, Math.cos(i * 2.3) * 0.05);
      } else {
        m.position.set(side * (0.22 + s * 0.5), 0.33 + 0.35 * Math.sin(Math.PI * s * 0.6) - 0.5 * s * s * 0.5, (i % 3 - 1) * 0.04 * s);
      }
      m.scale.setScalar(0.06 * (1 - s * 0.4));
      opacity(m, 0.9 * Math.min(1, fade * 4));
    });
  },
};

const streetClock: Reaction = {
  seconds: 2.8,
  inParts: true,
  build(e, kit) {
    // it chimes when the hands come round
    for (let i = 0; i < 3; i++) kit.ring(e, 0xffd966, 0.2, 0, 0.77, 0);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the hands race round three hours and the clock chimes as they stop
    const spin = sm(k, 0, 0.7);
    if (R.minute) R.minute.rotation.z = -2 * Math.PI * 3 * spin;
    if (R.hour) R.hour.rotation.z = (-2 * Math.PI * 3 * spin) / 12;
    p.forEach((m, i) => {
      const r = Math.min(1, Math.max(0, (k - 0.66 - i * 0.08) / 0.3));
      m.visible = r > 0 && r < 1;
      m.scale.setScalar(1 + r * 2.2);
      opacity(m, 0.7 * (1 - r));
    });
  },
};

const phone: Reaction = {
  seconds: 2.6,
  inParts: true,
  build(e, kit) {
    // the signs flash and rings of sound spread from the roof
    for (const [w, d, x, z] of [[0.54, 0.03, 0, 0.33], [0.54, 0.03, 0, -0.33], [0.03, 0.54, 0.33, 0], [0.03, 0.54, -0.33, 0]] as const)
      kit.part(e, 0xfff3b0, w, 0.09, d, x, 0.84, z, 0.6);
    for (let i = 0; i < 3; i++) kit.ring(e, 0xffffff, 0.3, 0, 1.02, 0);
  },
  step(e, k, fade) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the telephone rings three times: it rattles, the signs flash and rings of sound spread
    const ringing = Math.sin(2 * Math.PI * 3 * k) > 0 && k < 0.92;
    if (R.phone) {
      R.phone.rotation.z = ringing ? 0.2 * Math.sin(e.t * 60) : 0;
      R.phone.position.y = 0.525 + (ringing ? 0.008 * Math.abs(Math.sin(e.t * 60)) : 0);
    }
    p.slice(0, 4).forEach((m) => opacity(m, ringing ? 0.65 : 0.12));
    p.slice(4).forEach((m, i) => {
      const r = (k * 3 + i / 3) % 1;
      m.rotation.x = Math.PI / 2;
      m.scale.setScalar(1 + r * 2);
      opacity(m, 0.6 * (1 - r) * fade);
    });
  },
};

const vending: Reaction = {
  seconds: 2.8,
  inParts: true,
  build(e, kit) {
    // the window lights up, a can drops to the tray and pops out
    kit.part(e, 0xfff6d0, 0.43, 0.59, 0.01, -0.09, 0.61, 0.285, 0.4);
    const can = kit.part(e, 0xd8343a, 0.07, 0.12, 0.07, 0, -5, 0);
    kit.part(e, 0xf4f4f4, 1.04, 0.2, 1.04, 0, 0.45, 0, 1, can);
  },
  step(e, k, fade) {
    const p = e.parts;
    const R = e.rep ?? {};
    // a thump, the window lights up, a can drops to the tray, then pops out onto the ground
    if (R.base) R.base.rotation.z = k < 0.3 ? 0.03 * Math.sin(k * 60) * Math.exp(-10 * k) : 0;
    opacity(p[0]!, (0.25 + 0.25 * Math.sin(e.t * 12)) * fade);
    const can = p[1]!;
    const drop = sm(k, 0.12, 0.34);
    const out = sm(k, 0.42, 0.7);
    can.visible = k > 0.1 && k < 0.95;
    if (out <= 0) can.position.set(-0.1, 0.62 - 0.46 * drop * drop, 0.3);
    else can.position.set(-0.1 + 0.1 * out, 0.16 + 0.35 * Math.sin(Math.PI * out) - 0.1 * out, 0.3 + 0.32 * out);
    can.rotation.set(out * Math.PI * 3, 0, out * 0.6);
  },
};

const buoy: Reaction = {
  seconds: 2.4,
  build(e, kit) {
    // its light flashes and the rings of its bell spread over the water
    kit.part(e, 0xfff1b8, 0.24, 0.2, 0.24, 0, 1.35, 0, 0.6);
    for (let i = 0; i < 3; i++) kit.ring(e, 0xffffff, 0.3, 0, 0.88, 0, 0.6);
  },
  step(e, k, fade) {
    const p = e.parts;
    opacity(p[0]!, (Math.sin(2 * Math.PI * 3 * k) > 0 ? 0.7 : 0.1) * fade);
    p.slice(1).forEach((m, i) => {
      const r = (k * 1.5 + i / 3) % 1;
      m.rotation.x = Math.PI / 2;
      m.scale.setScalar(1 + r * 3);
      opacity(m, 0.55 * (1 - r) * fade);
    });
  },
};

const dish: Reaction = {
  seconds: 2.4,
  build(e, kit) {
    // rings of signal leave the dish along its axis
    const axis = new THREE.Vector3(-Math.sin(0.9), Math.cos(0.9), 0);
    for (let i = 0; i < 4; i++) kit.ring(e, 0x8af4ff, 0.2, 0, 0.58, -0.25, 0.7).quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
  },
  step(e, k) {
    const p = e.parts;
    p.forEach((m, i) => {
      const r = Math.min(1, Math.max(0, (k * 1.4 - i * 0.18)));
      m.visible = r > 0 && r < 1;
      m.position.set(-Math.sin(0.9) * r * 0.9, 0.58 + Math.cos(0.9) * r * 0.9, -0.25);
      m.scale.setScalar(1 + r * 1.5);
      opacity(m, 0.7 * (1 - r));
    });
  },
};

const cart: Reaction = {
  seconds: 2.6,
  build(e, kit) {
    // steam rises from the food under the canopy
    for (let i = 0; i < 5; i++) kit.part(e, 0xf4f4f0, 0.1, 0.1, 0.1, 0, -5, 0, 0.5);
  },
  step(e, k) {
    e.parts.forEach((m, i) => {
      const s = Math.min(1, Math.max(0, (k * 1.3 - i * 0.12)));
      m.visible = s > 0 && s < 1;
      m.position.set((i - 2) * 0.12 + Math.sin(s * 6 + i) * 0.04, 0.68 + s * 0.6, Math.cos(i * 1.7) * 0.08);
      m.scale.setScalar(0.06 + 0.12 * s);
      opacity(m, 0.5 * (1 - s));
    });
  },
};

const chimney: Reaction = {
  seconds: 2.4,
  build(e, kit) {
    // a big burst of smoke
    for (let i = 0; i < 6; i++) kit.part(e, 0xdcdad6, 0.2, 0.2, 0.2, 0, -5, 0, 0.6);
  },
  step(e, k) {
    e.parts.forEach((m, i) => {
      const s = Math.min(1, Math.max(0, (k * 1.3 - i * 0.07)));
      m.visible = s > 0 && s < 1;
      m.position.set(Math.sin(i * 2.4) * 0.15 * s, 1.05 + s * 1.3, Math.cos(i * 2.4) * 0.15 * s);
      m.scale.setScalar(0.15 + 0.3 * s);
      opacity(m, 0.65 * (1 - s));
    });
  },
};

const swing: Reaction = {
  seconds: 3.2,
  inParts: true,
  step(e, k) {
    const R = e.rep ?? {};
    // the seat swings out high and the swing dies away
    if (R.seat) R.seat.rotation.x = 0.75 * Math.sin(2 * Math.PI * 1.6 * k) * (1 - k) ** 1.2 * Math.min(1, k * 8);
  },
};

const well: Reaction = {
  seconds: 3.2,
  inParts: true,
  build(e, kit) {
    // drops fall from the bucket as it comes up
    for (let i = 0; i < 8; i++) kit.part(e, i % 2 ? 0x8fd4ff : 0xdff4ff, 0.03, 0.03, 0.03, 0, -5, 0, 0.9);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the winch turns, the bucket comes up full and goes back down, dripping
    const up = 0.16 * Math.sin(Math.PI * sm(k, 0.05, 0.95));
    if (R.winch) R.winch.rotation.x = up / 0.03;
    if (R.bucket) R.bucket.position.y = 0.5 + up;
    if (R.rope) R.rope.scale.y = Math.max(0.05, (0.19 - up) / 0.19);
    p.forEach((m, i) => {
      const s = (k * 3 + i / p.length) % 1;
      m.visible = up > 0.05;
      m.position.set(Math.sin(i * 2.3) * 0.04, 0.46 + up - s * (0.08 + up), Math.cos(i * 1.9) * 0.04);
      opacity(m, 0.9 * (1 - s));
    });
  },
};

const birdhouse: Reaction = {
  seconds: 3.2,
  build(e, kit) {
    // a little bird hops out of the round door, flies a loop in front of the house and slips back in
    const bird = new THREE.Group();
    e.group.add(bird);
    kit.part(e, 0x5a8fd6, 0.07, 0.06, 0.1, 0, 0, 0, 1, bird);
    kit.part(e, 0x5a8fd6, 0.055, 0.055, 0.055, 0, 0.04, 0.05, 1, bird);
    kit.part(e, 0xff9a2a, 0.02, 0.02, 0.035, 0, 0.035, 0.09, 1, bird);
    kit.part(e, 0xf2e8d8, 0.05, 0.03, 0.06, 0, -0.012, 0.01, 1, bird);
    for (const s of [-1, 1]) kit.part(e, 0x3f6fb6, 0.09, 0.01, 0.06, s * 0.07, 0.01, 0, 1, bird).userData.wing = s;
    for (let i = 0; i < 2; i++) kit.part(e, 0xffd36a, 0.05, 0.05, 0.05, 0, -5, 0, 0.9);
  },
  step(e, k) {
    const p = e.parts;
    // out of the door, a loop ahead of the house, back in
    const out = sm(k, 0.05, 0.25) * (1 - sm(k, 0.8, 0.97));
    const a = 2 * Math.PI * sm(k, 0.25, 0.8);
    const bird = p[0]!.parent!;
    bird.visible = k > 0.04 && k < 0.97;
    bird.position.set(0.22 * Math.sin(a) * out, 0.58 + 0.12 * (1 - Math.cos(a)) * out * 0.5 + 0.05 * out, -0.1 + 0.32 * out);
    bird.rotation.y = a > 0 && a < 2 * Math.PI ? Math.cos(a) * 0.9 : 0;
    const flap = Math.sin(e.t * 40) * 0.8 * out;
    p.slice(4, 6).forEach((m) => (m.rotation.z = (m.userData.wing as number) * flap));
    p.slice(6).forEach((m, i) => {
      const s = Math.min(1, Math.max(0, (k - 0.3 - i * 0.2) / 0.4));
      m.visible = s > 0 && s < 1;
      m.position.set(0.1 + 0.1 * i, 0.8 + s * 0.3, 0.1);
      m.scale.setScalar(0.05 * Math.sin(Math.PI * s));
    });
  },
};

export const streetReactions = { mailbox, lamp, wallLamp, fountain, manhole, hydrant, streetClock, phone, vending, buoy, dish, cart, chimney, swing, well, birdhouse };
