// Reactions to a click: what rolls when it is clicked: the scooter, the bicycle and the cars (the pattern: effect.ts).
import { opacity, type Reaction } from "./effect";

const scooter: Reaction = {
  seconds: 2.6,
  inParts: true,
  build(e, kit) {
    // the bell on the handlebar rings, and dust puffs from the wheels as it rolls
    for (let i = 0; i < 2; i++) kit.ring(e, 0xffe28a, 0.06, 0.2, 0.9, 0.25);
    for (let i = 0; i < 4; i++) kit.part(e, 0xd9cfbf, 0.07, 0.07, 0.07, 0, 0.05, 0, 0.6);
  },
  step(e, k, fade) {
    const p = e.parts;
    const R = e.rep ?? {};
    // it rolls forward and back, its wheels turning with it; the bell rings at the start
    const d = 0.2 * Math.sin(2 * Math.PI * k) * (1 - 0.3 * k);
    if (R.base) {
      R.base.position.z = d;
      R.base.rotation.x = -0.03 * Math.cos(2 * Math.PI * k) * Math.sin(Math.PI * k);
    }
    for (const w of [R.wheelBack, R.wheelFront]) if (w) w.rotation.x = d / 0.075;
    const rings = p.slice(0, 2);
    rings.forEach((m, i) => {
      const r = Math.min(1, Math.max(0, (k - i * 0.08) / 0.3));
      m.visible = r > 0 && r < 1;
      m.position.z = 0.25 + d;
      m.scale.setScalar(1 + r * 2.5);
      m.rotation.y = Math.PI / 2;
      opacity(m, 0.7 * (1 - r));
    });
    p.slice(2).forEach((m, i) => {
      const s = (k * 2 + i / 4) % 1;
      m.position.set((i % 2 ? 1 : -1) * (0.05 + s * 0.12), 0.04 + s * 0.12, (i < 2 ? -0.36 : 0.33) + d - Math.sign(Math.cos(2 * Math.PI * k)) * s * 0.1);
      m.scale.setScalar(0.05 + s * 0.08);
      opacity(m, 0.5 * (1 - s) * Math.min(1, fade * 3));
    });
  },
};

const honk: Reaction = {
  seconds: 1.8,
  build(e, kit) {
    // the headlights flash, rings of the horn spread ahead and a puff of exhaust comes out behind
    for (const z of [-0.165, 0.165]) kit.part(e, 0xfff6c8, 0.08, 0.09, 0.12, 0.5, 0.255, z, 0.8);
    for (let i = 0; i < 3; i++) kit.ring(e, 0xffffff, 0.16, 0.55, 0.3, 0, 0.7);
    for (let i = 0; i < 3; i++) kit.part(e, 0xd8d6d2, 0.08, 0.08, 0.08, -0.5, 0.14, 0.15, 0.6);
  },
  step(e, k) {
    const p = e.parts;
    const flash = (Math.sin(2 * Math.PI * 2 * k) > 0 && k < 0.7) ? 1 : 0;
    p.slice(0, 2).forEach((m) => opacity(m, 0.85 * flash));
    p.slice(2, 5).forEach((m, i) => {
      const r = Math.min(1, Math.max(0, (k - i * 0.12) / 0.5));
      m.visible = r > 0 && r < 1;
      m.rotation.y = Math.PI / 2;
      m.position.x = 0.55 + r * 0.3;
      m.scale.setScalar(1 + r * 2);
      opacity(m, 0.7 * (1 - r));
    });
    p.slice(5).forEach((m, i) => {
      const s = Math.min(1, Math.max(0, (k - i * 0.1) / 0.7));
      m.visible = s > 0 && s < 1;
      m.position.set(-0.52 - s * 0.35, 0.14 + s * 0.2, 0.15 + Math.sin(i * 2) * 0.05);
      m.scale.setScalar(0.06 + 0.16 * s);
      opacity(m, 0.55 * (1 - s));
    });
  },
};

const bicycle: Reaction = {
  seconds: 2.4,
  inParts: true,
  build(e, kit) {
    // the bell on the handlebar rings
    for (let i = 0; i < 2; i++) kit.ring(e, 0xffe28a, 0.06, 0.2, 0.6, 0.13);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // it rolls ahead and back, its wheels turning; the bell rings at the start
    const d = 0.18 * Math.sin(2 * Math.PI * k) * (1 - 0.3 * k);
    if (R.base) R.base.position.x = d;
    for (const w of [R.wheelBack, R.wheelFront]) if (w) w.rotation.z = -d / 0.19;
    p.forEach((m, i) => {
      const r = Math.min(1, Math.max(0, (k - i * 0.08) / 0.3));
      m.visible = r > 0 && r < 1;
      m.position.x = 0.2 + d;
      m.scale.setScalar(1 + r * 2.5);
      opacity(m, 0.7 * (1 - r));
    });
  },
};

export const wheelReactions = { scooter, honk, bicycle };
