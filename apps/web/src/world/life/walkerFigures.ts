import * as THREE from "three";
import { BLOCK_TYPES, FLOOR_HEIGHT } from "@typeguru/core";
import { props } from "../reactions";
import { freestandingLetterGeometry } from "../shapes";
import { isTalent, turnAt, VISIT_KNOCK, visitPose, worldX, worldZ, type Person } from "./walker";

/** How the people of the world are drawn: about twenty boxes each in one instanced mesh, posed anew for every step, and the wizard's letter. */

const magicLetter = BLOCK_TYPES.find(t => t.id === "letter_t")!;
/** the boxes of a body and its clothes, and how many more a gesture may add */
export const parts = 12;
const accessories = 8;
const nowhere = new THREE.Matrix4().makeScale(0, 0, 0);

export class WalkerFigures {
  private readonly magic = new THREE.MeshBasicMaterial({ color: 0xffdc71 });
  readonly glyphs: Array<{ mesh: THREE.Mesh; turn: number }> = [];
  mesh?: THREE.InstancedMesh;
  private readonly pose = new THREE.Object3D();
  private readonly root = new THREE.Matrix4();
  private readonly colour = new THREE.Color();
  private readonly size = new THREE.Vector3();
  /** the step being drawn: the next box, the first free one after the bodies, the letters shown, and whether every colour is written */
  private index = 0;
  private tail = 0;
  private baseCount = 0;
  private glyphCount = 0;
  private paint = false;
  /** the stance of the person being drawn (see place and lean) */
  private visit: ReturnType<typeof visitPose> | null = null;
  private edge = 0;
  private reach = 0;
  private sit = 0;
  private swing = 0;
  private stumble = 0;
  private phase = 0;
  private amount = 0;
  private beat = 0;
  private machine = false;
  private trip = 0;
  private bend = 0;
  private cos = 1;
  private sin = 0;

  constructor(private readonly group: THREE.Group) {}

  /** room for so many people */
  reserve(total: number): void {
    const capacity = total * (parts + accessories);
    if (!this.mesh || this.mesh.instanceMatrix.count < capacity) {
      this.disposeCrowd();
      this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), capacity);
      this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.mesh.frustumCulled = false;
      this.group.add(this.mesh);
    }
    this.mesh.count = total * parts;
  }

  /** begins a step of `people` figures; `paint`: the colours of all of them are written too */
  begin(people: number, paint: boolean): void {
    this.paint = paint;
    this.index = 0;
    this.glyphCount = 0;
    this.baseCount = people * parts;
    this.tail = this.baseCount;
  }

  /** a person out of the view: the picture of about twenty boxes is put away once and not made again until it is needed */
  hide(p: Person): void {
    if (!p.unseen) for (let i = 0; i < parts; i++) this.mesh!.setMatrixAt(this.index + i, nowhere);
    p.unseen = true;
    this.index += parts;
  }

  draw(p: Person, dt: number): void {
    p.unseen = false;
    this.place(p, dt);
    this.phase = p.gesture ? p.elapsed / p.duration : 0;
    if (p.gesture === "letter") this.spinLetter();
    this.lean(p);
    this.body(p);
    this.limbs(p);
    this.clothes(p);
    if (!p.gesture) return;
    // what a gesture adds goes after all the bodies
    const nextBody = this.index;
    this.index = this.tail;
    this.held(p);
    this.tail = this.index;
    this.index = nextBody;
  }

  /** the step is drawn: only what is in use goes to the graphics card */
  end(): void {
    const mesh = this.mesh!;
    const { tail, baseCount, paint } = this;
    for (let i = this.glyphCount; i < this.glyphs.length; i++) this.glyphs[i]!.mesh.visible = false;
    mesh.count = tail;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, tail * 16);
    mesh.instanceMatrix.needsUpdate = true;
    if ((paint || tail > baseCount) && mesh.instanceColor) {
      const first = paint ? 0 : baseCount;
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(first * 3, (tail - first) * 3);
      mesh.instanceColor.needsUpdate = true;
    }
  }

  /** one box of the figure, in its own space (feet at 0, facing +z) */
  private readonly box = (x: number, y: number, z: number, w: number, h: number, d: number, colour: number, angle = 0): void => {
    const { pose, index } = this;
    const mesh = this.mesh!;
    pose.position.set(x, y, z);
    pose.rotation.set(angle, 0, 0);
    pose.scale.set(w, h, d);
    pose.updateMatrix();
    mesh.setMatrixAt(index, pose.matrix.premultiply(this.root));
    if (this.paint || index >= this.baseCount) mesh.setColorAt(index, this.colour.setHex(colour));
    this.index = index + 1;
  };

  /** where the person stands and how it is turned: on the way, at a fixture or on a visit */
  private place(p: Person, dt: number): void {
    const dx = p.to.x - p.from.x, dz = p.to.z - p.from.z;
    const remaining = p.duration - p.elapsed;
    const edge = Math.min(p.elapsed, remaining);
    const visit = p.gesture === "visit" && p.visit ? visitPose(p.visit, p.elapsed) : null;
    const reach = p.fixture ? THREE.MathUtils.smoothstep(edge, 0, 0.85) : 0;
    const sit = p.gesture === "sit" ? THREE.MathUtils.smoothstep(edge, 0.65, 1) : 0;
    const walking = visit ? visit.moving : !p.gesture || (p.fixture && reach < 1);
    const swing = walking ? Math.sin((visit ? p.elapsed * p.speed : p.fixture ? reach : p.progress) * Math.PI * 4) * 0.48 : 0;
    const returning = p.fixture && remaining < 0.85;
    const stumble = p.gesture === "stumble" ? p.elapsed / p.duration : 0;
    const glance = stumble > 0.4 ? Math.sin((stumble - 0.4) * Math.PI / 0.6) * 2.35 : 0;
    // on the road the heading eases round the shortest way, so a turn at a corner or a dead end is a smooth turn, not a snap
    let wanted = Math.atan2(dx, dz);
    if (p.turn) {
      const o = turnAt(p);
      wanted = Math.atan2(-p.turn.s * o.z, p.turn.s * o.x);
    }
    if (!Number.isFinite(p.heading) || visit || p.gesture || p.turn) p.heading = wanted;
    else {
      const diff = Math.atan2(Math.sin(wanted - p.heading), Math.cos(wanted - p.heading));
      p.heading += diff * Math.min(1, dt * 9);
    }
    const angle = visit ? p.facing + (visit.out ? Math.PI : 0) : p.gesture ? p.facing + Math.PI * (returning ? 1 : sit) + glance : p.heading;
    this.root.makeRotationY(angle);
    this.root.scale(this.size.set(p.width, p.height, p.width));
    const lift = sit * (p.seatHeight - 0.17 * p.height);
    this.root.setPosition(visit ? visit.x : THREE.MathUtils.lerp(worldX(p), p.targetX, reach),
      p.from.y + FLOOR_HEIGHT + lift + p.height * (0.0525 * Math.abs(Math.sin(swing)) - 0.22 * (1 - Math.cos(swing))),
      visit ? visit.z : THREE.MathUtils.lerp(worldZ(p), p.targetZ, reach));
    // inside the home: nothing of the walker is seen until it steps out again
    if (visit?.hidden) this.root.scale(this.size.setScalar(0.001));
    else if (p.age !== undefined) this.root.scale(this.size.setScalar(Math.max(0.01, Math.min(1, p.age * 2))));
    this.visit = visit;
    this.edge = edge;
    this.reach = reach;
    this.sit = sit;
    this.swing = swing;
    this.stumble = stumble;
  }

  /** the wizard turns into a letter for a moment: it spins where the figure was */
  private spinLetter(): void {
    const { phase, glyphCount } = this;
    let glyph = this.glyphs[glyphCount];
    if (!glyph) {
      const mesh = new THREE.Mesh(freestandingLetterGeometry(magicLetter), this.magic);
      mesh.scale.setScalar(.75);
      glyph = { mesh, turn: 0 };
      this.glyphs.push(glyph);
      this.group.add(mesh);
    }
    this.glyphCount++;
    glyph.mesh.visible = true;
    glyph.mesh.position.setFromMatrixPosition(this.root);
    // Hold a slight three-quarter angle between the two halves of the spin.
    glyph.turn = .32 + Math.PI * (THREE.MathUtils.smoothstep(phase, 0, .27) + THREE.MathUtils.smoothstep(phase, .73, 1) - 1);
    this.root.scale(this.size.setScalar(0.001));
  }

  /** how far the gesture bends the upper body */
  private lean(p: Person): void {
    const { phase, stumble, sit } = this;
    const amount = Math.sin(Math.PI * phase) ** 2;
    const beat = Math.sin(p.elapsed * 4 + (p.reply ? Math.PI : 0));
    const machine = sit === 1 && p.machine;
    const trip = stumble && stumble < 0.4 ? Math.sin(stumble * Math.PI / 0.4) : 0;
    const bend = p.gesture === "bow" ? amount * 1.04 : p.gesture === "headbang" ? amount * (0.36 + 0.37 * Math.sin(phase * 26)) :
      trip ? trip * 0.87 : p.gesture === "talk" ? 0.085 * beat : p.gesture === "sit" ? 0.04 * sit :
      amount * (p.gesture === "bend" ? 0.95 : p.gesture === "stretch" ? -0.16 : 0.22);
    const cos = Math.cos(bend), sin = Math.sin(bend);
    this.amount = amount;
    this.beat = beat;
    this.machine = machine;
    this.trip = trip;
    this.bend = bend;
    this.cos = cos;
    this.sin = sin;
  }

  private body(p: Person): void {
    const { box, bend, cos, sin } = this;
    // Rotate the upper body about the hips, keeping both feet planted.
    box(0, 0.22 + 0.11 * cos, 0.11 * sin, 0.2, 0.23, 0.14, p.shirt, bend);
    box(0, 0.22 + 0.32 * cos - 0.01 * sin, 0.32 * sin + 0.01 * cos, 0.21, 0.2, 0.2, p.skin, bend);
    box(0, 0.22 + 0.407 * cos + 0.01 * sin, 0.407 * sin - 0.01 * cos, 0.23, 0.085, 0.23, p.hair, bend);
  }

  private limbs(p: Person): void {
    const { box, swing, sit, cos, sin } = this;
    for (const side of [-1, 1]) {
      const leg = -side * swing - sit * Math.PI / 2;
      box(side * 0.052, 0.22 - 0.11 * Math.cos(leg), -Math.sin(leg) * 0.11, 0.088, 0.22, 0.105, p.outfit.legs, leg);
      const arm = this.arm(p, side);
      const x = this.elbow;
      box(x, 0.22 + 0.205 * cos - 0.095 * Math.cos(arm), 0.205 * sin - 0.095 * Math.sin(arm),
        0.067, 0.19, 0.09, p.shirt, arm);
    }
  }

  /** where the arm of `side` is across the body, set by arm() */
  private elbow = 0;
  /** the turn of an arm: it swings with the walk unless the gesture has something for it to do */
  private arm(p: Person, side: number): number {
    const { visit, edge, phase, swing, amount, beat, bend, machine, trip } = this;
    let arm = side * swing;
    let x = side * 0.135;
    const active = THREE.MathUtils.smoothstep(edge, 0, 0.35);
    if (p.gesture && isTalent(p)) {
      arm = -active * (1.25 + 0.2 * side * beat);
      if (p.gesture === "airGuitar" || p.gesture === "lute") {
        arm = side > 0 ? -1.12 + 0.48 * Math.sin(22 * p.elapsed) : -1.62;
        x *= 0.63;
      } else if (p.gesture === "salute" || p.gesture === "hatTip") {
        arm = side > 0 ? -2.63 * active : 0;
      } else if (p.gesture === "scope" || p.gesture === "binoculars" || p.gesture === "flute") {
        arm = -2.02 * active;
        x *= 0.6;
      } else if (p.gesture === "spell") arm = -2.4 + side * beat * 0.55;
      else if (p.gesture === "bow") arm = bend;
    }
    if ((p.gesture === "coin" || p.gesture === "post") && side > 0) arm = -2.15 * amount;
    if (p.gesture === "type" || machine) {
      arm = active * (-1.24 + side * 0.08 * Math.sin(22 * p.elapsed));
      x *= 1 - 0.45 * active;
    }
    if (p.gesture === "read" || p.gesture === "photo") {
      arm = active * (p.gesture === "photo" ? -2.14 : -1.4);
      x *= 1 - 0.38 * active;
    }
    if (p.gesture === "clap") {
      arm = -1.49 * active;
      x -= side * active * (0.06 + 0.04 * Math.cos(p.elapsed * 17));
    }
    if (trip) arm = -trip * (1.5 + side * 0.55);
    if (p.gesture === "wave" && side === 1) arm = active * (-2.65 + 0.34 * Math.sin(13 * p.elapsed));
    if (p.gesture === "talk" && side === 1) arm = -active * (0.3 + 0.95 * Math.max(0, beat));
    if (p.gesture === "knock" && side === 1) arm = THREE.MathUtils.smoothstep(edge, 0.7, 1) * (-1.55 + 0.65 * Math.cos(12 * p.elapsed));
    if (visit && visit.knock >= 0 && side === 1)
      arm = THREE.MathUtils.smoothstep(Math.min(visit.knock, VISIT_KNOCK - visit.knock), 0, 0.3) * (-1.55 + 0.65 * Math.cos(12 * p.elapsed));
    if (p.gesture === "stretch") arm = -Math.PI * amount;
    if (p.gesture === "scratch" && side === 1) {
      arm = amount * (0.78 + 0.22 * Math.sin(phase * Math.PI * 12));
      x -= 0.035 * amount;
    }
    this.elbow = x;
    return arm;
  }

  private clothes(p: Person): void {
    const { box, bend, cos, sin, amount } = this;
    // Local clothing coordinates follow the same hip pivot as the head and torso.
    const detail = (y: number, z: number, w: number, h: number, d: number, colour: number, x = 0) =>
      box(x, 0.22 + (y - 0.22) * cos - z * sin, (y - 0.22) * sin + z * cos, w, h, d, colour, bend);
    const { style, trim } = p.outfit;
    for (const x of [-0.05, 0.05]) detail(0.544, 0.112, 0.025, 0.034, 0.01, 0x292031, x);
    switch (style) {
      case "wizard":
        detail(0.64, 0, 0.35, 0.04, 0.33, trim);
        detail(0.71, 0, 0.2, 0.11, 0.2, p.shirt);
        detail(0.8, -0.025, 0.105, 0.09, 0.11, p.shirt);
        break;
      case "ranger":
        detail(0.624, -0.04, 0.26, 0.13, 0.26, p.shirt);
        detail(0.4, -0.113, 0.24, 0.39, 0.065, p.shirt);
        detail(0.443, 0, 0.235, 0.055, 0.195, trim);
        break;
      case "punk":
        detail(0.705, -0.015, 0.056, 0.115, 0.235, trim);
        detail(0.65, -0.142, 0.056, 0.13, 0.04, trim);
        detail(0.281, 0, 0.21, 0.035, 0.16, 0xc4cbce);
        break;
      case "knight":
        detail(0.621, 0, 0.25, 0.16, 0.26, p.shirt);
        detail(0.544, 0.12, 0.212, 0.049, 0.033, 0x303543);
        detail(0.738, -0.06, 0.057, 0.09, 0.19, trim);
        break;
      case "explorer":
        detail(0.633, 0, 0.35, 0.04, 0.31, trim);
        detail(0.688, 0, 0.21, 0.083, 0.2, trim);
        detail(0.338, -0.113, 0.17, 0.217, 0.1, 0x80432c);
        break;
      case "pilot":
        detail(0.596, -0.025, 0.272, 0.22, 0.245, p.shirt);
        detail(0.552, 0.108, 0.246, 0.107, 0.07, 0x25435f);
        detail(0.58, 0.144, 0.127, 0.018, 0.01, trim, -0.032);
        break;
      case "poet":
        if (p.gesture === "hatTip") {
          box(0.12 * amount, 0.646 + 0.14 * amount, 0.12 * amount, 0.308, 0.03, 0.292, 0x292334);
          box(0.12 * amount, 0.729 + 0.14 * amount, 0.12 * amount, 0.215, 0.15, 0.21, 0x292334);
          box(0.12 * amount, 0.682 + 0.14 * amount, 0.12 * amount, 0.225, 0.033, 0.22, trim);
          break;
        }
        detail(0.646, 0, 0.308, 0.03, 0.292, 0x292334);
        detail(0.729, 0, 0.215, 0.15, 0.21, 0x292334);
        detail(0.682, 0, 0.225, 0.033, 0.22, trim);
        break;
      case "chef":
        detail(0.67, 0, 0.22, 0.115, 0.22, 0xfff6df);
        detail(0.757, 0, 0.3, 0.09, 0.27, 0xfff6df);
        detail(0.432, 0, 0.222, 0.045, 0.18, trim);
        break;
      case "bard":
        detail(0.63, 0, 0.32, 0.045, 0.3, p.shirt);
        detail(0.692, 0, 0.214, 0.085, 0.215, p.shirt);
        detail(0.749, -0.04, 0.035, 0.17, 0.074, trim, 0.11);
        break;
      case "sailor":
        detail(0.656, 0, 0.265, 0.075, 0.247, trim);
        detail(0.717, 0, 0.071, 0.055, 0.071, 0xe24949);
        detail(0.424, 0, 0.22, 0.048, 0.19, trim);
        break;
    }
  }

  /** what a gesture puts in the hands or before the person */
  private held(p: Person): void {
    const { box, sit, machine, phase, edge, reach } = this;
    if (sit > 0) {
      for (const side of [-1, 1]) {
        box(side * 0.052, 0.22 - 0.09 * sit, 0.205, 0.088, 0.18 * sit, 0.09, p.outfit.legs);
        box(side * 0.052, 0.22 - 0.18 * sit, 0.228, 0.095, 0.05 * sit, 0.14, 0x302c32);
      }
    }
    if (machine) {
      box(0, 0.31, 0.19, 0.31, 0.061, 0.18, 0x285959);
      box(0, 0.35, 0.158, 0.247, 0.025, 0.083, 0xffdb98);
      box(0, 0.38, 0.242, 0.33, 0.06, 0.055, 0x293139);
      box(0, 0.44, 0.24, 0.202, 0.13, 0.014, 0xfff6dc);
    } else if (p.gesture === "read") {
      box(0, 0.396, 0.205, 0.29, 0.029, 0.16, 0xa54237, -0.48);
      for (const side of [-1, 1]) box(side * 0.069, 0.415, 0.196, 0.128, 0.02, 0.147, 0xffeace, -0.48);
    } else if (p.gesture === "photo") {
      box(0, 0.526, 0.165, 0.2, 0.111, 0.07, 0x252331);
      box(0, 0.526, 0.217, 0.075, 0.075, 0.052, 0x71a6ac);
      if (phase > 0.51 && phase < 0.61) box(0.066, 0.59, 0.215, 0.095, 0.095, 0.07, 0xffffff);
    } else if (p.gesture === "type") {
      const typing = Math.max(0.01, THREE.MathUtils.smoothstep(edge, 0, 0.35));
      const y = 0.33, z = 0.185 * typing;
      box(0, y, z, 0.29 * typing, 0.025, 0.15, 0x24334e);
      for (let row = -1; row <= 1; row++)
        box(0, y + 0.016, z + row * 0.042, (row === 1 ? 0.14 : 0.255) * typing, 0.012, 0.029, 0xb7e9ff);
    } else if (p.gesture === "post" && p.fixture && reach === 1) {
      const open = THREE.MathUtils.smoothstep(edge, 0.85, 1.34);
      const slide = THREE.MathUtils.smoothstep(p.elapsed, 1.28, 2.1);
      const slot = 0.696 - (p.fixture.y === p.from.y ? FLOOR_HEIGHT : 0);
      this.root.makeRotationY(p.facing);
      this.root.setPosition(p.targetX, p.from.y + FLOOR_HEIGHT, p.targetZ);
      box(0, slot, 0.312, 0.2, 0.045, 0.01, 0x30252c);
      box(0, slot + 0.024 - 0.024 * Math.cos(open * 1.5), 0.303 - 0.024 * Math.sin(open * 1.5),
        0.208, 0.048, 0.012, 0xcc3933, open * 1.5);
      if (slide < 1) box(0, slot - 0.1 * (1 - slide), 0.166 + slide * 0.225, 0.169, 0.012, 0.136, 0xffedba);
    } else props(p.gesture!, phase, box);
  }

  dispose() {
    this.disposeCrowd();
    this.magic.dispose();
  }

  /** the crowd and its letters go (a bigger crowd takes their place); the letters' material is kept for the next ones */
  private disposeCrowd(): void {
    for (const { mesh } of this.glyphs) this.group.remove(mesh);
    this.glyphs.length = 0;
    if (!this.mesh) return;
    this.group.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
    this.mesh = undefined;
  }
}
