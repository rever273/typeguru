// Reactions to a click: what sounds: the bell, the clock and the instruments with their notes (the pattern: effect.ts).
import type * as THREE from "three";
import { opacity, sm, type Effect, type PartKit, type Reaction } from "./effect";

/** three rings spread from the bell (lying) or from the clock's face (upright) */
const chimes = (e: Effect, kit: PartKit, z: number) => {
  for (let i = 0; i < 3; i++) kit.part(e, 0xffd966, 1, 1, 1, 0, 0.55, z, 0.5);
};
const spreadChime = (m: THREE.Mesh, r: number, fade: number) => opacity(m, 0.5 * (1 - r / 1.7) * fade);

const bell: Reaction = {
  seconds: 2.4,
  inParts: true,
  build: (e, kit) => chimes(e, kit, 0),
  step(e, k, fade) {
    if (e.rep?.bell) {
      // the bell swings on its beam, the clapper a little behind it, and the swing dies away
      const swing = (1 - k) ** 1.4 * 0.55;
      e.rep.bell.rotation.x = swing * Math.sin(2 * Math.PI * 3 * k);
      if (e.rep.clapper) e.rep.clapper.rotation.x = 0.7 * swing * Math.sin(2 * Math.PI * 3 * k - 0.9);
    }
    e.parts.forEach((m, i) => {
      const r = ((k * 3 + i / 3) % 1) * 1.6;
      m.scale.set(0.3 + r, 0.04, 0.3 + r);
      spreadChime(m, r, fade);
    });
  },
};

const clock: Reaction = {
  seconds: 2,
  build: (e, kit) => chimes(e, kit, -0.44),
  step(e, k, fade) {
    e.parts.forEach((m, i) => {
      const r = ((k * 3 + i / 3) % 1) * 1.1;
      m.scale.set(0.3 + r, 0.3 + r, 0.02);
      spreadChime(m, r, fade);
    });
  },
};

/** the notes that float up from the horn, the lid, the canopy or the strings */
const buildNotes = (e: Effect, kit: PartKit) => {
  for (let i = 0; i < 6; i++) {
    // a note head and its stem (the stem is sized in the head's units)
    const note = kit.part(e, i % 4 ? 0x1e1e22 : 0xd9a520, 0.06, 0.05, 0.02, 0, -5, 0, 0.95);
    kit.part(e, i % 4 ? 0x1e1e22 : 0xd9a520, 0.15, 1.8, 0.6, 0.42, 0.95, 0, 0.95, note);
  }
};
/** they rise from (x, y, z), `spread` wide, turned by `turn` */
const floatNotes = (p: THREE.Mesh[], k: number, x: number, y: number, z: number, spread = 0.15, turn = 0) =>
  p.forEach((m, i) => {
    if (i % 2) return;
    const n = i / 2;
    const s = Math.min(1, Math.max(0, (k * 1.3 - n * 0.12)));
    const a = n * 2.1 + turn;
    m.visible = s > 0 && s < 1;
    m.position.set(x + Math.cos(a) * spread * (0.5 + s) + 0.05 * Math.sin(s * 10), y + s * 0.7, z + Math.sin(a) * spread * (0.5 + s));
    m.rotation.z = 0.3 * Math.sin(s * 8);
    opacity(m, Math.sin(Math.PI * s));
    opacity(p[i + 1]!, Math.sin(Math.PI * s));
  });

const gramophone: Reaction = {
  seconds: 3.2,
  inParts: true,
  build: buildNotes,
  step(e, k) {
    const R = e.rep ?? {};
    const env = Math.sin(Math.PI * k) ** 0.5;
    // the record turns and the box bobs to the beat
    if (R.record) R.record.rotation.y = -e.t * 9 * Math.min(1, k * 6);
    if (R.base) R.base.scale.y = 1 + 0.02 * Math.abs(Math.sin(e.t * 8)) * env;
    floatNotes(e.parts, k, 0.07, 0.72, 0.16);
  },
};

const piano: Reaction = {
  seconds: 3,
  inParts: true,
  build: buildNotes,
  step(e, k) {
    const R = e.rep ?? {};
    // the lid bounces to the music
    if (R.lid) R.lid.rotation.z = 0.1 * Math.abs(Math.sin(e.t * 7)) * Math.sin(Math.PI * k) ** 0.5;
    floatNotes(e.parts, k, 0, 0.8, 0);
  },
};

const carousel: Reaction = {
  seconds: 3.6,
  inParts: true,
  build: buildNotes,
  step(e, k) {
    const R = e.rep ?? {};
    const env = Math.sin(Math.PI * k) ** 0.5;
    // the ride turns one and a half times, the horses going up and down their poles
    if (R.base) R.base.rotation.y = 2 * Math.PI * 1.5 * sm(k, 0, 1);
    for (let i = 0; i < 4; i++) {
      const h = R[`horse${i}`];
      if (h) h.position.y = 0.3 + (i % 2) * 0.08 + 0.06 * Math.sin(e.t * 7 + (i * Math.PI) / 2) * env;
    }
    floatNotes(e.parts, k, 0, 0.95, 0, 0.5, e.t);
  },
};

const guitar: Reaction = {
  seconds: 2.6,
  build: buildNotes,
  step: (e, k) => floatNotes(e.parts, k, 0, 0.4, -0.36),
};

export const musicReactions = { bell, clock, gramophone, piano, carousel, guitar };
