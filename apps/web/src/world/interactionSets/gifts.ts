// Reactions to a click: the gift box and the hot air balloon (the pattern: effect.ts).
import * as THREE from "three";
import { opacity, sm, type Reaction } from "./effect";

const gift: Reaction = {
  seconds: 3.4,
  inParts: true,
  build(e, kit) {
    // tissue paper in the box, three balloons on strings and a burst of confetti
    kit.part(e, 0xffc8dc, 0.54, 0.03, 0.54, 0, 0.395, 0);
    const colours = [0xff5a7a, 0x5ad8ff, 0xffd23a];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      e.group.add(g);
      const m = new THREE.Mesh(kit.ball, kit.mat(colours[i]!));
      m.scale.set(0.1, 0.12, 0.1);
      m.position.y = 0.14;
      g.add(m);
      e.parts.push(m);
      kit.part(e, 0xe9e6e0, 0.008, 0.36, 0.008, 0, -0.06, 0, 1, g);
      kit.part(e, colours[i]!, 0.03, 0.02, 0.03, 0, 0.012, 0, 1, g);
      m.userData.balloon = g;
    }
    for (let i = 0; i < 14; i++) kit.part(e, [0xff5a7a, 0x5ad8ff, 0xffd23a, 0x7bdc6b, 0xc08cff][i % 5]!, 0.045, 0.02, 0.03, 0, -5, 0);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the lid springs open past upright, rocks a little, and closes at the end
    const open = 2.0 * sm(k, 0.02, 0.14) * (1 - sm(k, 0.84, 0.97));
    if (R.lid) R.lid.rotation.x = -open * (1 + 0.06 * Math.sin(k * 40) * (1 - sm(k, 0.14, 0.4)));
    const balloons = p.filter((m) => m.userData.balloon);
    balloons.forEach((m, i) => {
      const g = m.userData.balloon as THREE.Group;
      const rise = sm(k, 0.12 + i * 0.05, 0.62 + i * 0.03);
      const away = sm(k, 0.72, 0.95);
      g.visible = rise > 0 && away < 1;
      g.position.set((i - 1) * 0.2 * rise + 0.03 * Math.sin(e.t * 3 + i), 0.4 + rise * (0.5 + i * 0.12) + away * 1.2, 0.04 * Math.cos(e.t * 2.4 + i));
      g.rotation.z = 0.12 * Math.sin(e.t * 2.6 + i * 2);
      g.scale.setScalar(0.4 + 0.6 * Math.min(1, rise * 3));
    });
    const bits = p.slice(-14);
    bits.forEach((m, i) => {
      const s = Math.min(1, Math.max(0, (k - 0.1) / 0.55));
      const a = i * 2.4;
      const out = 0.12 + 0.55 * (1 - (1 - s) ** 2);
      m.visible = s > 0 && s < 1;
      m.position.set(Math.cos(a) * out, 0.45 + 1.1 * Math.sin(Math.PI * s * 0.75) * (0.5 + (i % 4) * 0.2) - 0.5 * s * s, Math.sin(a) * out);
      m.rotation.set(e.t * 6 + i, e.t * 5, 0);
      // confetti keeps its flat shape as it shrinks (a scalar scale made whole blocks of it)
      const u = 1 - s * 0.6;
      m.scale.set(0.045 * u, 0.02 * u, 0.03 * u);
    });
    const tissue = p[0]!;
    tissue.visible = open > 0.05;
  },
};

const balloon: Reaction = {
  seconds: 3.2,
  inParts: true,
  build(e, kit) {
    // the burner: a flame that roars under the envelope and a glow inside it
    kit.part(e, 0xffa030, 0.07, 0.1, 0.07, 0, 0.33, 0, 0.95);
    kit.part(e, 0xfff2a0, 0.035, 0.07, 0.035, 0, 0.32, 0);
    kit.part(e, 0xffc060, 0.5, 0.5, 0.5, 0, 0.7, 0, 0.18);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the burner roars three times; the envelope swells with each burst and sways on its ropes
    const burst = Math.max(0, Math.sin(2 * Math.PI * 3 * k)) ** 2 * Math.sin(Math.PI * k);
    if (R.envelope) {
      R.envelope.scale.set(1 + 0.025 * burst, 1 + 0.055 * burst, 1 + 0.025 * burst);
      R.envelope.rotation.z = 0.035 * Math.sin(2 * Math.PI * 1.5 * k) * Math.sin(Math.PI * k);
    }
    p[0]!.scale.set(0.07, 0.04 + 0.2 * burst, 0.07);
    p[0]!.position.y = 0.3 + 0.1 * burst;
    opacity(p[0]!, 0.95 * Math.min(1, burst * 4));
    p[1]!.scale.set(0.035, 0.03 + 0.12 * burst, 0.035);
    p[1]!.position.y = 0.29 + 0.07 * burst;
    p[1]!.visible = burst > 0.05;
    p[2]!.scale.setScalar(0.5 + 0.12 * burst);
    opacity(p[2]!, 0.22 * burst);
  },
};

export const giftReactions = { gift, balloon };
