export const talents = {
  wizard: ["spell", "letter"],
  ranger: ["binoculars", "seedling"],
  punk: ["airGuitar", "headbang"],
  knight: ["banner", "bow"],
  explorer: ["map", "photo"],
  pilot: ["plane", "signal"],
  poet: ["quill", "hatTip"],
  sailor: ["scope", "salute"],
  chef: ["pancake", "taste"],
  bard: ["flute", "lute"],
} as const;

export type Talent = typeof talents[keyof typeof talents][number];
export type Reaction = Talent | "coin" | "post";
type Draw = (x: number, y: number, z: number, w: number, h: number, d: number, colour: number, angle?: number) => void;

/** Props share the crowd batch. Each pose has room for eight boxes. */
export function props(action: string, t: number, box: Draw) {
  const wave = Math.sin(t * 18);
  const gold = 0xffcb46, dark = 0x293345, paper = 0xffedba, wood = 0x99552f;
  switch (action) {
    case "spell":
      for (let i = 0; i < 5; i++) {
        const a = t * 8 + i * Math.PI * 0.4;
        box(0.25 * Math.sin(a), 0.36 + 0.55 * t, 0.25 * Math.cos(a), 0.055, 0.055, 0.055, i % 2 ? gold : 0x8ffaff, a);
      }
      break;
    case "scope":
    case "binoculars":
      for (const x of action === "scope" ? [0.04] : [-0.057, 0.057]) {
        const length = action === "scope" ? 0.29 : 0.14;
        box(x, 0.54, 0.115 + length / 2, 0.089, 0.089, length, action === "scope" ? gold : dark);
        box(x, 0.54, 0.12 + length, 0.067, 0.067, 0.02, 0x76dfee);
      }
      break;
    case "seedling":
      box(0, 0.36, 0.2, 0.13, 0.12, 0.12, 0xc56539);
      box(0, 0.45, 0.2, 0.04, 0.1, 0.04, 0x478146);
      box(0, 0.516, 0.2, 0.17, 0.08, 0.13, 0x91cc42);
      break;
    case "banner":
      box(0.19, 0.59, 0.12, 0.024, 0.7, 0.024, gold, 0.22 * wave);
      box(0.30, 0.84, 0.12 + 0.054 * wave, 0.22, 0.145, 0.03, 0xe04347);
      break;
    case "map":
    case "quill":
      box(0, 0.37, 0.2, 0.31, 0.02, 0.18, paper, -0.48);
      if (action === "map") box(0.04, 0.399, 0.205, 0.095, 0.016, 0.081, 0x6aa45b, -0.48);
      else box(0.061 + wave * 0.046, 0.473, 0.189, 0.03, 0.173, 0.028, dark, -0.36);
      break;
    case "plane": {
      const z = 0.19 + t * 1.75;
      box(0, 0.46 + t * 0.4, z, 0.052, 0.05, 0.27, paper);
      box(0, 0.48 + t * 0.4, z, 0.3, 0.018, 0.1, 0xddfaff);
      break;
    }
    case "signal":
      for (const s of [-1, 1]) box(s * 0.17, 0.56, 0.13, 0.055, 0.21, 0.048, s > 0 ? gold : 0xff5144, s * wave);
      break;
    case "pancake":
      box(0, 0.353, 0.245, 0.24, 0.045, 0.24, dark);
      box(0, 0.398 + 0.38 * Math.abs(Math.sin(t * Math.PI * 2)), 0.245, 0.18, 0.027, 0.18, gold, t * Math.PI * 4);
      break;
    case "taste":
      box(0.05, 0.41 + 0.084 * Math.sin(t * Math.PI), 0.15, 0.08, 0.073, 0.08, 0xe34831);
      break;
    case "flute":
      box(0.08, 0.49, 0.147, 0.4, 0.037, 0.037, gold);
      break;
    case "lute":
      box(0.08, 0.34, 0.158, 0.18, 0.21, 0.07, wood);
      box(-0.1, 0.4, 0.16, 0.23, 0.05, 0.045, gold);
      box(0.08, 0.35, 0.2, 0.07, 0.07, 0.02, dark);
      break;
    case "coin":
      box(0.08, 0.43 + 2.4 * t * (1 - t) - 0.23 * t, 0.16 + 0.74 * t, 0.066, 0.066, 0.021, gold, 16 * t);
      break;
  }
}
