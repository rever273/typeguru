// Reactions to a click: rare and wonderful things: jewels, the magic lamp, crystals, the instruments of the sky, the stopwatch that turns time back (the pattern: effect.ts).
import * as THREE from "three";
import { blockType } from "@typeguru/core";
import { shapeGeometry } from "../shapes";
import { opacity, sm, type Effect, type PartKit, type Reaction } from "./effect";

const globe: Reaction = {
  seconds: 2.4,
  build(e, kit) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.02, 4, 24), kit.mat(0xffd966, 0.9));
    m.position.set(0, 0.56, 0);
    e.group.add(m);
    e.parts.push(m);
  },
  step(e, k, fade) {
    const p = e.parts;
    p[0]!.rotation.set(Math.PI / 2 + 0.4, 0, k * Math.PI * 6);
    opacity(p[0]!, 0.9 * fade);
  },
};

const stars: Reaction = {
  seconds: 2.5,
  build(e, kit) {
    for (let i = 0; i < 4; i++) kit.part(e, 0xfff3a8, 0.08, 0.08, 0.08, 0.5 + i * 0.45, 1.1 + i * 0.5, 0);
  },
  step(e, k) {
    const p = e.parts;
    p.forEach((m, i) => {
      const tw = Math.max(0, Math.sin(Math.PI * (k * 4 + i * 0.4)));
      m.scale.setScalar(0.04 + 0.1 * tw);
      m.rotation.z = Math.PI / 4;
    });
  },
};

const beam: Reaction = {
  seconds: 5,
  build(e, kit) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.9, 7, 12, 1, true).rotateZ(Math.PI / 2).translate(3.6, 0, 0), kit.mat(0xfff2b0, 0.28));
    (m.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
    m.position.set(0, 0.32, 0);
    e.group.add(m);
    e.parts.push(m);
  },
  step(e, k, fade) {
    const p = e.parts;
    p[0]!.rotation.y = k * Math.PI * 4;
    opacity(p[0]!, 0.28 * fade);
  },
};

const rocket: Reaction = {
  seconds: 2.2,
  build(e, kit) {
    kit.part(e, 0xff8a2a, 0.12, 0.18, 0.12, 0, 0.0, 0, 0.9);
    for (let i = 0; i < 5; i++) kit.part(e, 0xe9e6e0, 0.14, 0.14, 0.14, 0, 0.05, 0, 0.6);
  },
  step(e, k, fade) {
    const p = e.parts;
    p[0]!.scale.y = 0.12 + 0.12 * Math.abs(Math.sin(e.t * 30));
    p[0]!.position.y = 0.02;
    p.slice(1).forEach((m, i) => {
      const s = (k * 2 + i / 5) % 1;
      const a = i * 1.3;
      m.position.set(Math.cos(a) * s * 0.5, 0.05 + s * 0.3, Math.sin(a) * s * 0.5);
      m.scale.setScalar(0.1 + s * 0.25);
      opacity(m, 0.6 * (1 - s) * fade);
    });
  },
};

/** golden sparkles that circle a jewel */
const buildSparkles = (e: Effect, kit: PartKit) => {
  for (let i = 0; i < 10; i++) kit.part(e, i % 3 ? 0xffe27a : 0xffffff, 0.04, 0.04, 0.04, 0, -5, 0);
};
const circleSparkles = (p: THREE.Mesh[], k: number, x: number, y: number) =>
  p.forEach((m, i) => {
    const s = (k * 2 + i / p.length) % 1;
    const a = i * 2.4;
    const r = 0.08 + 0.3 * s;
    m.visible = k > 0.12 && k < 0.92;
    m.position.set(x + Math.cos(a) * r, y + 0.25 * s - 0.1, Math.sin(a) * r);
    m.rotation.set(0, 0, Math.PI / 4);
    m.scale.setScalar(0.05 * Math.sin(Math.PI * s));
  });

const key: Reaction = {
  seconds: 3,
  inParts: true,
  build: buildSparkles,
  step(e, k) {
    const R = e.rep ?? {};
    // the key rises off its cushion and turns four quarter turns, as in a lock, with a sparkle at each click
    const lift = sm(k, 0, 0.18) * (1 - sm(k, 0.8, 0.97));
    let turn = 0;
    for (let i = 0; i < 4; i++) turn += sm(k, 0.2 + i * 0.13, 0.27 + i * 0.13);
    if (R.key) {
      R.key.position.y = 0.29 + 0.25 * lift;
      R.key.rotation.x = (Math.PI / 2) * turn;
    }
    circleSparkles(e.parts, k, 0.24, 0.29 + 0.25 * lift);
  },
};

const crown: Reaction = {
  seconds: 3,
  inParts: true,
  build: buildSparkles,
  step(e, k) {
    const R = e.rep ?? {};
    // the crown rises off its cushion, turns round once and settles back
    const lift = sm(k, 0, 0.2) * (1 - sm(k, 0.75, 0.95));
    if (R.crown) {
      R.crown.position.y = 0.16 + 0.3 * lift;
      R.crown.rotation.y = 2 * Math.PI * sm(k, 0.15, 0.8);
    }
    circleSparkles(e.parts, k, 0, 0.5 + 0.3 * lift);
  },
};

const ring: Reaction = {
  seconds: 3,
  inParts: true,
  build: buildSparkles,
  step(e, k) {
    const R = e.rep ?? {};
    // the ring spins twice on its stand and its diamond flashes
    if (R.ring) {
      R.ring.rotation.y = 2 * Math.PI * 2 * sm(k, 0, 0.9);
      R.ring.position.y = 0.49 + 0.06 * Math.sin(Math.PI * k);
    }
    circleSparkles(e.parts, k, 0, 0.97 + 0.06 * Math.sin(Math.PI * k));
  },
};

const genie: Reaction = {
  seconds: 3.4,
  inParts: true,
  build(e, kit) {
    // magic sparkles spiral out of the spout, and a puff of smoke
    for (let i = 0; i < 12; i++) kit.part(e, i % 2 ? 0xd8b8ff : 0x8af4ff, 0.04, 0.04, 0.04, 0, -5, 0);
    {
      const puff = new THREE.Mesh(kit.ball, kit.mat(0xb48aff, 0.35));
      puff.position.set(0.38, 0.95, 0);
      e.group.add(puff);
      e.parts.push(puff);
    }
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the lamp is rubbed (it wobbles), the wisp swells and sways, sparkles spiral up and a puff of smoke rises
    if (R.lamp) R.lamp.rotation.z = 0.12 * Math.sin(e.t * 16) * (1 - sm(k, 0.25, 0.35));
    const grow = sm(k, 0.25, 0.5) * (1 - sm(k, 0.82, 0.98));
    if (R.wisp) {
      R.wisp.scale.setScalar(1 + 1.1 * grow);
      R.wisp.rotation.z = 0.25 * Math.sin(e.t * 3) * grow;
    }
    p.slice(0, 12).forEach((m, i) => {
      const s = (k * 1.4 + i / 12) % 1;
      const a = s * 9 + i;
      m.visible = grow > 0.05;
      m.position.set(0.4 + Math.cos(a) * 0.18 * s, 0.45 + s * 0.9, Math.sin(a) * 0.18 * s);
      m.rotation.z = Math.PI / 4;
      m.scale.setScalar(0.045 * Math.sin(Math.PI * s) * grow);
    });
    const puff = p[12]!;
    puff.scale.setScalar(0.05 + 0.25 * grow);
    puff.position.y = 0.95 + 0.25 * grow;
    opacity(puff, 0.35 * grow);
  },
};

/** the armillary sphere's axis, tilted as in its shape (shapes.ts) */
const ARMILLARY_AXIS = new THREE.Vector3(-Math.sin(0.41), Math.cos(0.41), 0);
const armillary: Reaction = {
  seconds: 3,
  inParts: true,
  build(e, kit) {
    // little stars circle the sphere
    for (let i = 0; i < 6; i++) kit.part(e, 0xfff3a8, 0.04, 0.04, 0.04, 0, -5, 0);
  },
  step(e, k, fade) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the rings turn twice about the tilted axis; little stars circle them
    const angle = 2 * Math.PI * 2 * sm(k, 0, 0.95);
    if (R.sphere) R.sphere.quaternion.setFromAxisAngle(ARMILLARY_AXIS, angle);
    p.forEach((m, i) => {
      const a = e.t * 2 + (i * Math.PI) / 3;
      m.position.set(Math.cos(a) * 0.45, 0.62 + 0.12 * Math.sin(a * 2 + i), Math.sin(a) * 0.45);
      m.rotation.z = Math.PI / 4;
      m.scale.setScalar(0.045 * (0.6 + 0.4 * Math.sin(e.t * 9 + i)) * Math.min(1, fade * 3));
    });
  },
};

const crystal: Reaction = {
  seconds: 3.4,
  copiesBlock: true,
  build(e, kit) {
    // D201: the shards themselves light up (a bright copy over them), a glow and a halo round them, a pool of light on the ground and
    // sparkles that spiral up, all in the crystal's own colour
    const t = e.type ? blockType(e.type) : undefined;
    // the catalog colours are pale, and pale light added to a sunny ground turns white: the glow uses the same hue at full saturation,
    // and only the small bright parts add light; the halo and the pool tint what is behind them instead
    const hsl = { h: 0, s: 0, l: 0 };
    new THREE.Color(t?.faces[0]?.c ?? "#c08aff").getHSL(hsl);
    const colour = new THREE.Color().setHSL(hsl.h, 1, 0.5);
    const bright = new THREE.Color().setHSL(hsl.h, 1, 0.68).getHex();
    const glow = (m: THREE.Mesh, opacity: number, add = true) => {
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.transparent = true;
      mat.depthWrite = false;
      if (add) mat.blending = THREE.AdditiveBlending;
      mat.opacity = opacity;
      return m;
    };
    if (t) {
      const shards = new THREE.Mesh(shapeGeometry(t), [kit.mat(bright, 0.9), kit.mat(0x000000, 0)]);
      for (const m of shards.material as THREE.MeshBasicMaterial[]) {
        m.transparent = true;
        m.depthWrite = false;
      }
      (shards.material as THREE.MeshBasicMaterial[])[1]!.visible = false;
      shards.userData.shared = true;
      e.group.add(shards);
      e.parts.push(shards);
    }
    for (const [r, o, add] of [[0.28, 0.3, true], [0.6, 0.16, false]] as const) {
      const m = glow(new THREE.Mesh(kit.ball, kit.mat(colour.getHex())), o, add);
      m.scale.setScalar(r);
      m.position.set(0, 0.42, 0);
      e.group.add(m);
      e.parts.push(m);
    }
    const pool = glow(new THREE.Mesh(new THREE.CircleGeometry(0.9, 24).rotateX(-Math.PI / 2), kit.mat(colour.getHex())), 0.35, false);
    pool.position.y = 0.02;
    e.group.add(pool);
    e.parts.push(pool);
    for (let i = 0; i < 14; i++) glow(kit.part(e, i % 3 ? bright : 0xffffff, 0.045, 0.045, 0.045, 0, 0.5, 0), 0.95);
  },
  step(e, k) {
    const p = e.parts;
    // a quick flare, a bright shimmer while it lasts, then a slow fade
    const rise = Math.min(1, k / 0.12);
    const glowing = rise * (k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3);
    const shimmer = 0.85 + 0.15 * Math.sin(e.t * 9);
    const [shards, core, halo, pool, ...sparks] = p;
    if (shards && Array.isArray(shards.material)) for (const m of shards.material) m.opacity = 0.9 * glowing * shimmer;
    if (core) {
      core.scale.setScalar(0.28 + 0.05 * Math.sin(e.t * 7));
      opacity(core, 0.32 * glowing * shimmer);
    }
    if (halo) {
      halo.scale.setScalar(0.45 + 0.3 * rise + 0.05 * Math.sin(e.t * 4));
      opacity(halo, 0.3 * glowing);
    }
    if (pool) {
      pool.scale.setScalar(0.6 + 0.4 * rise);
      opacity(pool, 0.4 * glowing);
    }
    sparks.forEach((m, i) => {
      const s = (k * 1.8 + i / sparks.length) % 1;
      const a = i * 2.4 + e.t * 2.2;
      const r = 0.18 + 0.3 * s;
      m.position.set(Math.cos(a) * r, 0.3 + s * 1.1, Math.sin(a) * r);
      m.scale.setScalar(0.05 * (1 - s) * Math.min(1, glowing * 3));
    });
  },
  still(e) {
    e.parts.slice(4).forEach((m) => (m.visible = false));
  },
};

const rewind: Reaction = {
  seconds: 5.5,
  inParts: true,
  build(e, kit) {
    // time runs backwards: ripples close in on the hub instead of spreading, and pale sparks spiral back into it, on both faces
    for (let i = 0; i < 4; i++) kit.ring(e, 0x6fc3ff, 0.25, 0, 0.47, (i % 2 ? -1 : 1) * 0.075, 0);
    for (let i = 0; i < 12; i++) kit.part(e, i % 3 ? 0x8fd0ff : 0xffd36a, 0.035, 0.035, 0.012, 0, 0.47, 0, 0.9);
  },
  step(e, k) {
    const p = e.parts;
    const R = e.rep ?? {};
    // the hands go back exactly 24 hours (anticlockwise: the minute hand 24 turns, the hour hand 2), slowly at first, then fast,
    // and end where they started, so the standing piece takes over with no jump
    const back = 2 * Math.PI * 24 * THREE.MathUtils.smootherstep(k, 0.04, 0.92);
    if (R.minute) R.minute.rotation.z = back;
    if (R.hour) R.hour.rotation.z = back / 12;
    // the stopwatch trembles a little while time flows the wrong way
    if (R.base) R.base.rotation.z = 0.025 * Math.sin(e.t * 40) * Math.sin(Math.PI * k);
    const flow = Math.sin(Math.PI * k);
    p.slice(0, 4).forEach((m, i) => {
      const r = 1 - ((k * 2.5 + i / 4) % 1);
      m.scale.setScalar(0.25 + r * 2.4);
      opacity(m, 0.85 * (1 - r) * flow);
    });
    p.slice(4).forEach((m, i) => {
      const u = (k * 1.6 + i / 12) % 1;
      const a = i * 0.52 + u * 5;
      const r = 0.62 * (1 - u);
      m.position.set(Math.sin(a) * r, 0.47 + Math.cos(a) * r, (i % 2 ? -1 : 1) * 0.085);
      m.rotation.z = -a;
      opacity(m, 0.9 * u * flow);
    });
  },
};

export const treasureReactions = { globe, stars, beam, rocket, key, crown, ring, genie, armillary, crystal, rewind };
