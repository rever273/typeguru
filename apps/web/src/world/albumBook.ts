import * as THREE from "three";
import { voxelGlyph } from "./voxelFont";

/**
 * TG_014: the letter album as a voxel book in its own small scene. It flies in closed, opens, and its letters pop up from the pages; a
 * language change turns a page. Every letter of the language has a fixed slot: a collected one stands up in colour with its count, an
 * empty one is a grey imprint sunk into the paper. The scene renders only while something moves (opening, a page turning, sparkles).
 */

export interface AlbumPage {
  alphabet: readonly string[];
  counts: Readonly<Record<string, number>>;
}

const PAGE_W = 10;
const PAGE_D = 13.4;
const BLOCK_T = 0.8;
const COVER_T = 0.35;
const RIM = 0.45;
const TOP = BLOCK_T;
const LETTER_V = 0.3;
/** the turning sheet's thickness: thin, so its markup lies almost exactly where the page's does when it rests */
const SHEET_T = 0.012;
/** page turn timing (s): the letters sink, the sheet turns, the new letters grow */
const FLIP_HIDE = 0.16;
const FLIP_TURN = 0.75;
const FLIP_GROW = 0.5;
/** how far (rad) the sheet must be off the page before the page under it changes (its markup reaches ~0.06 above the paper) */
const FLIP_SNAP = 0.08;
const DIGIT_V = 0.11;
const COLS = 4;

const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const back = (t: number) => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c = 1.9;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
};

/** cream paper with a pixel frame and a shade towards the spine (side: -1 left page, 1 right page) */
function paperTexture(side: -1 | 1): THREE.CanvasTexture {
  const w = 160, h = 214;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#f4e7c9";
  g.fillRect(0, 0, w, h);
  let seed = side > 0 ? 7 : 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.5 ? "rgba(160,120,60,0.07)" : "rgba(255,255,255,0.18)";
    g.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * h), 1, 1);
  }
  // the gutter: darker towards the spine
  const gutter = g.createLinearGradient(side > 0 ? 0 : w, 0, side > 0 ? 28 : w - 28, 0);
  gutter.addColorStop(0, "rgba(120,80,30,0.28)");
  gutter.addColorStop(1, "rgba(120,80,30,0)");
  g.fillStyle = gutter;
  g.fillRect(0, 0, w, h);
  // a double pixel frame with corner diamonds
  g.fillStyle = "#c79f5e";
  const frame = (m: number) => {
    g.fillRect(m, m, w - 2 * m, 1);
    g.fillRect(m, h - m - 1, w - 2 * m, 1);
    g.fillRect(m, m, 1, h - 2 * m);
    g.fillRect(w - m - 1, m, 1, h - 2 * m);
  };
  frame(5);
  g.fillStyle = "rgba(199,159,94,0.55)";
  frame(7);
  g.fillStyle = "#b3843f";
  for (const [x, y] of [[5, 5], [w - 6, 5], [5, h - 6], [w - 6, h - 6]] as const) {
    g.fillRect(x - 2, y, 5, 1);
    g.fillRect(x, y - 2, 1, 5);
    g.fillRect(x - 1, y - 1, 3, 3);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearMipMapLinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** the edges of a stack of pages: thin lines */
function edgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 32;
  const g = canvas.getContext("2d")!;
  for (let y = 0; y < 32; y++) {
    g.fillStyle = y % 3 === 0 ? "#d8c49c" : y % 3 === 1 ? "#f1e4c6" : "#e8d7b2";
    g.fillRect(0, y, 8, 1);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** leather with a pixel grain and a gold tooled border */
function leatherTexture(): THREE.CanvasTexture {
  const w = 96, h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#6f1f2c";
  g.fillRect(0, 0, w, h);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1800; i++) {
    g.fillStyle = rnd() < 0.5 ? "rgba(0,0,0,0.12)" : "rgba(255,180,160,0.07)";
    g.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * h), 1, 1);
  }
  g.fillStyle = "#d9a943";
  for (const m of [4, 7]) {
    g.fillRect(m, m, w - 2 * m, 1);
    g.fillRect(m, h - m - 1, w - 2 * m, 1);
    g.fillRect(m, m, 1, h - 2 * m);
    g.fillRect(w - m - 1, m, 1, h - 2 * m);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** a soft round shadow under the book */
function blobTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  r.addColorStop(0, "rgba(0,0,0,0.55)");
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/** a jewel colour for a letter: the hue walks the alphabet */
function letterColour(index: number, size: number, out: THREE.Color): THREE.Color {
  return out.setHSL((index / size + 0.02) % 1, 0.82, 0.5);
}

interface Spread {
  voxels: Voxel[];
  spots: THREE.Vector3[];
}

interface Voxel {
  slot: number;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  colour: number;
  /** letter voxels pop up (scaled from the page); frames and wells are always there */
  pops: boolean;
}

export class AlbumBook {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  private readonly book = new THREE.Group();
  private readonly hinge = new THREE.Group();
  private readonly sheet = new THREE.Group();
  private readonly disposables: Array<{ dispose(): void }> = [];
  private voxels: Voxel[] = [];
  private mesh?: THREE.InstancedMesh;
  private readonly sparkles: THREE.Points;
  private readonly sparkleLife: Float32Array;
  private sparkleSpots: THREE.Vector3[] = [];
  private frame = 0;
  private last = 0;
  private time = 0;
  /** the running animation: opening the book or turning a page */
  private anim: { kind: "open" | "flip"; t: number; dir: 1 | -1; next?: Spread; stage?: 0 | 1 | 2; uncovered?: boolean } | null = null;
  /** the markup printed on the turning sheet: the page it leaves on its face, the page it lands on on its back */
  private sheetMarks?: THREE.InstancedMesh;
  /** how far the letters of the left and the right page have grown out of the paper (0..1) */
  private popL = 1;
  private popR = 1;
  private set pop(v: number) {
    this.popL = this.popR = v;
  }
  private current: Spread = { voxels: [], spots: [] };
  private pointer = new THREE.Vector2();
  private tilt = new THREE.Vector2();
  private readonly onPointer = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
    this.wake();
  };

  constructor(private readonly canvas: HTMLCanvasElement, private readonly still: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene.add(new THREE.HemisphereLight(0xfff1dc, 0x3a2f4a, 1.15));
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.1);
    sun.position.set(-7, 22, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -15;
    sun.shadow.camera.right = 15;
    sun.shadow.camera.top = 15;
    sun.shadow.camera.bottom = -15;
    sun.shadow.bias = -0.0008;
    sun.shadow.radius = 3;
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0x9db8ff, 0.5);
    rim.position.set(10, 6, -14);
    this.scene.add(rim);

    const paperL = paperTexture(-1), paperR = paperTexture(1), edges = edgeTexture(), leather = leatherTexture(), blob = blobTexture();
    this.disposables.push(paperL, paperR, edges, leather, blob);
    const mat = (o: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
      this.disposables.push(m);
      return m;
    };
    const edge = mat({ map: edges });
    const leatherMat = mat({ map: leather, roughness: 0.7 });
    const gold = mat({ color: 0xf2c04f, roughness: 0.38, metalness: 0.25, emissive: 0x4a2c00 });
    const box = (w: number, h: number, d: number) => {
      const g = new THREE.BoxGeometry(w, h, d);
      this.disposables.push(g);
      return g;
    };
    const solid = (g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    // the right half lies still: its cover and its pages; the left half turns about the spine (the hinge at the top of the pages)
    const coverW = PAGE_W + RIM, coverD = PAGE_D + 2 * RIM;
    const pagesMat = (paper: THREE.Texture) => [edge, edge, mat({ map: paper }), edge, edge, edge];
    this.book.add(solid(box(coverW, COVER_T, coverD), leatherMat, coverW / 2, -COVER_T / 2, 0));
    this.book.add(solid(box(PAGE_W - 0.12, BLOCK_T, PAGE_D), pagesMat(paperR), (PAGE_W - 0.12) / 2 + 0.12, BLOCK_T / 2, 0));
    this.hinge.position.set(0, TOP, 0);
    this.hinge.add(solid(box(coverW, COVER_T, coverD), leatherMat, -coverW / 2, -TOP - COVER_T / 2, 0));
    this.hinge.add(solid(box(PAGE_W - 0.12, BLOCK_T, PAGE_D), pagesMat(paperL), -(PAGE_W - 0.12) / 2 - 0.12, -BLOCK_T / 2, 0));
    this.book.add(this.hinge);
    // the spine and gold corner caps on both covers
    this.book.add(solid(box(0.5, COVER_T + 0.06, coverD + 0.02), leatherMat, 0, -COVER_T / 2, 0));
    const cap = box(0.6, COVER_T + 0.08, 0.6);
    for (const z of [-coverD / 2 + 0.27, coverD / 2 - 0.27]) {
      this.book.add(solid(cap, gold, coverW - 0.27, -COVER_T / 2, z));
      this.hinge.add(solid(cap, gold, -coverW + 0.27, -TOP - COVER_T / 2, z));
    }
    // the gold emblem on the front cover (outside of the left cover, seen while the book is closed): a voxel "Aa" made of A and Я
    const emblem = box(0.34, 0.12, 0.34);
    const stamp = (ch: string, cx: number) => {
      const glyph = voxelGlyph(ch)!;
      for (const [c, r] of glyph.cells) {
        // the closed book shows this face turned over: mirror x so it reads correctly then
        this.hinge.add(solid(emblem, gold, cx - (c - (glyph.width - 1) / 2) * 0.36, -TOP - COVER_T - 0.06, -1.6 + r * 0.36));
      }
    };
    // turned over, local x becomes -x: the A (left when closed) sits at the larger local x and each glyph is drawn mirrored so it reads right then
    stamp("A", -coverW / 2 + 1.3);
    stamp("Я", -coverW / 2 - 1.3);
    // a red ribbon bookmark hanging out at the bottom
    const ribbon = mat({ color: 0x9e2433, roughness: 0.55 });
    this.book.add(solid(box(0.45, 0.04, 2.2), ribbon, 0.6, TOP + 0.02, PAGE_D / 2 + 0.6));

    // the sheet that turns: hinged at the spine like the left half
    const sheetMesh = solid(box(PAGE_W - 0.2, SHEET_T, PAGE_D - 0.2), [edge, edge, mat({ map: paperR }), mat({ map: paperL }), edge, edge], (PAGE_W - 0.2) / 2 + 0.12, 0, 0);
    this.sheet.add(sheetMesh);
    this.sheet.position.set(0, TOP + SHEET_T / 2, 0);
    this.sheet.visible = false;
    this.book.add(this.sheet);

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(36, 26), new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -COVER_T - 0.6;
    this.disposables.push(shadow.geometry, shadow.material as THREE.Material);
    this.book.add(shadow);
    this.scene.add(this.book);

    // golden sparkles rising from the collected letters
    const count = 70;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.sparkleLife = new Float32Array(count).map(() => Math.random());
    const sparkleMat = new THREE.PointsMaterial({ color: 0xffe08a, size: 0.22, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    this.sparkles = new THREE.Points(geo, sparkleMat);
    this.disposables.push(geo, sparkleMat);
    this.scene.add(this.sparkles);

    canvas.addEventListener("pointermove", this.onPointer);
    this.resize();
  }

  /** shows a page: the first time the book flies in and opens */
  open(page: AlbumPage): void {
    this.build(page);
    if (this.still) {
      this.hinge.rotation.z = 0;
      this.pop = 1;
      this.layout();
    } else {
      this.hinge.rotation.z = -Math.PI;
      this.pop = 0;
      this.anim = { kind: "open", t: 0, dir: 1 };
    }
    this.wake();
  }

  /**
   * turns to another language's page (dir 1: forwards, the right page turns over to the left). The letters sink into the paper first; the
   * sheet then turns carrying the markup of both pages, so no page ever shows the wrong slots; the new letters grow once it has landed.
   */
  turn(page: AlbumPage, dir: 1 | -1): void {
    if (this.still) {
      this.build(page);
      this.layout();
      this.wake();
      return;
    }
    // a turn during another one, or during the opening, first finishes that one at once
    const a = this.anim;
    if (a?.kind === "flip" && a.next) this.apply(a.next);
    if (a?.kind === "open") {
      this.book.scale.setScalar(1);
      this.book.position.y = 0;
      this.book.rotation.y = 0;
      this.hinge.rotation.z = 0;
    }
    this.sheet.visible = false;
    this.anim = { kind: "flip", t: 0, dir, next: this.compose(page), stage: 0 };
    this.wake();
  }

  /** prints the sheet's markup in its own frame: right-page voxels on its face, left-page voxels (mirrored) on its back */
  private printSheet(voxels: Voxel[]): void {
    if (!this.sheetMarks || this.sheetMarks.instanceMatrix.count < voxels.length) {
      this.dropSheetMarks();
      const material = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 });
      this.sheetMarks = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, Math.max(64, Math.ceil(voxels.length * 1.3)));
      this.sheetMarks.castShadow = true;
      this.sheetMarks.receiveShadow = true;
      this.sheetMarks.frustumCulled = false;
      this.sheet.add(this.sheetMarks);
    }
    const mesh = this.sheetMarks;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), colour = new THREE.Color();
    mesh.count = voxels.length;
    voxels.forEach((v, i) => {
      const up = SHEET_T / 2 + (v.y - TOP);
      // turned over (π about z) the back's (x, y) becomes (-x, -y): it then lies exactly over the left page
      p.set(v.x >= 0 ? v.x : -v.x, v.x >= 0 ? up : -up, v.z);
      s.set(v.w, v.h, v.d);
      mesh.setMatrixAt(i, m.compose(p, q, s));
      mesh.setColorAt(i, colour.setHex(v.colour));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private dropSheetMarks() {
    if (!this.sheetMarks) return;
    this.sheet.remove(this.sheetMarks);
    this.sheetMarks.geometry.dispose();
    (this.sheetMarks.material as THREE.Material).dispose();
    this.sheetMarks = undefined;
  }

  resize(): void {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // keep the open spread (with a margin) inside the view, from a fixed direction above and in front
    const dir = new THREE.Vector3(0, 0.86, 0.51).normalize();
    const half = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const needW = (2 * (PAGE_W + RIM) + 2) / 2 / (Math.tan(half) * this.camera.aspect);
    const needH = ((PAGE_D + 2 * RIM) * 0.62 + 2.4) / Math.tan(half);
    const dist = Math.max(needW, needH);
    this.camera.position.copy(dir.multiplyScalar(dist)).add(new THREE.Vector3(0, 0, 0.6));
    this.camera.lookAt(0, 0.4, 0.6);
    this.camera.updateProjectionMatrix();
    this.wake();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.canvas.removeEventListener("pointermove", this.onPointer);
    this.dropMesh();
    this.dropSheetMarks();
    for (const d of this.disposables) d.dispose();
    this.renderer.dispose();
  }

  private dropMesh() {
    if (!this.mesh) return;
    this.book.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh = undefined;
  }

  /** the voxels of a page spread: a sunk well per slot, the letter (raised in colour, or a grey imprint) and its count */
  private build(page: AlbumPage): void {
    this.apply(this.compose(page));
  }

  private compose(page: AlbumPage): Spread {
    const voxels: Voxel[] = [];
    const spots: THREE.Vector3[] = [];
    const { alphabet, counts } = page;
    const perPage = Math.ceil(alphabet.length / 2);
    const rowsN = Math.ceil(perPage / COLS);
    const cellW = (PAGE_W - 1.6) / COLS, cellD = (PAGE_D - 1.7) / rowsN;
    const colour = new THREE.Color();
    alphabet.forEach((ch, i) => {
      const side = i < perPage ? -1 : 1;
      const k = i < perPage ? i : i - perPage;
      const onPage = side < 0 ? perPage : alphabet.length - perPage;
      const row = Math.floor(k / COLS);
      const inRow = Math.min(COLS, onPage - row * COLS);
      const col = k % COLS;
      // a short last row is centred
      const x0 = side < 0 ? -PAGE_W + 0.8 : 0.92;
      const cx = x0 + (col + (COLS - inRow) / 2 + 0.5) * cellW;
      const cz = -PAGE_D / 2 + 0.85 + (row + 0.5) * cellD;
      const n = counts[ch] ?? 0;
      const ww = cellW - 0.3, wd = cellD - 0.3;
      // the well: a darker tile with a bevel (light edge far and left, dark edge near and right) so it reads as sunk
      voxels.push({ slot: i, x: cx, y: TOP + 0.004, z: cz, w: ww, h: 0.008, d: wd, colour: n ? 0xe9d6ad : 0xdccaa4, pops: false });
      voxels.push({ slot: i, x: cx, y: TOP + 0.03, z: cz - wd / 2, w: ww, h: 0.06, d: 0.08, colour: 0xb59562, pops: false });
      voxels.push({ slot: i, x: cx - ww / 2, y: TOP + 0.03, z: cz, w: 0.08, h: 0.06, d: wd, colour: 0xb59562, pops: false });
      voxels.push({ slot: i, x: cx, y: TOP + 0.03, z: cz + wd / 2, w: ww, h: 0.06, d: 0.08, colour: 0xfff4dc, pops: false });
      voxels.push({ slot: i, x: cx + ww / 2, y: TOP + 0.03, z: cz, w: 0.08, h: 0.06, d: wd, colour: 0xfff4dc, pops: false });
      const glyph = voxelGlyph(ch);
      if (!glyph) return;
      const top = cz - cellD / 2 + 0.42;
      const v = Math.min(LETTER_V, (cellD - 1.25) / glyph.height);
      const tint = n ? letterColour(i, alphabet.length, colour).getHex() : 0xbfae8c;
      for (const [c, r] of glyph.cells) {
        const x = cx + (c - (glyph.width - 1) / 2) * v;
        const z = top + r * v + v / 2;
        if (n) voxels.push({ slot: i, x, y: TOP + v * 0.5, z, w: v * 0.96, h: v, d: v * 0.96, colour: tint, pops: true });
        else voxels.push({ slot: i, x, y: TOP + 0.006, z, w: v * 0.9, h: 0.012, d: v * 0.9, colour: tint, pops: false });
      }
      if (n) {
        spots.push(new THREE.Vector3(cx, TOP + v, top + (glyph.height * v) / 2));
        const digits = `×${Math.min(n, 999)}`;
        const dz = top + glyph.height * v + 0.2;
        const widths = [...digits].map((d) => voxelGlyph(d)?.width ?? 3);
        const total = widths.reduce((a, b) => a + b + 1, -1) * DIGIT_V;
        let left = cx - total / 2;
        [...digits].forEach((d, j) => {
          const g = voxelGlyph(d);
          if (g) for (const [c, r] of g.cells) voxels.push({ slot: i, x: left + (c + 0.5) * DIGIT_V, y: TOP + 0.04, z: dz + (r + 0.5) * DIGIT_V, w: DIGIT_V * 0.95, h: 0.08, d: DIGIT_V * 0.95, colour: 0x5b3a1e, pops: true });
          left += (widths[j]! + 1) * DIGIT_V;
        });
      }
    });
    return { voxels, spots };
  }

  /** shows a set of voxels (`whole`: it is the full spread of one language, kept for the next turn) */
  private apply(spread: Spread, whole = true): void {
    const { voxels } = spread;
    if (whole) this.current = spread;
    this.sparkleSpots = spread.spots;
    this.voxels = voxels;
    const colour = new THREE.Color();
    if (!this.mesh || this.mesh.instanceMatrix.count < voxels.length) {
      this.dropMesh();
      const material = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 });
      this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, Math.max(64, Math.ceil(voxels.length * 1.3)));
      this.mesh.castShadow = true;
      this.mesh.receiveShadow = true;
      this.mesh.frustumCulled = false;
      this.book.add(this.mesh);
    }
    this.mesh.count = voxels.length;
    voxels.forEach((v, i) => this.mesh!.setColorAt(i, colour.setHex(v.colour)));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.layout();
  }

  /** writes the voxels' matrices: the letters grow out of the page one slot after another while `pop` goes from 0 to 1 */
  private layout(): void {
    const mesh = this.mesh;
    if (!mesh) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    const slots = Math.max(1, this.voxels.reduce((a, v) => Math.max(a, v.slot), 0) + 1);
    this.voxels.forEach((v, i) => {
      let k = 1;
      if (v.pops) k = back(THREE.MathUtils.clamp((v.x < 0 ? this.popL : this.popR) * 1.6 - (v.slot / slots) * 0.6, 0, 1));
      // the left page's voxels belong to the turning half while it is not flat
      p.set(v.x, v.pops ? TOP + (v.y - TOP) * k : v.y, v.z);
      // a sunk letter is gone entirely (a flat square would flicker in the paper)
      if (k < 0.002) s.set(0, 0, 0);
      else s.set(v.w, Math.max(0.0001, v.h * k), v.d);
      if (v.x < 0 && this.hinge.rotation.z !== 0) {
        const a = this.hinge.rotation.z;
        const lx = p.x, ly = p.y - TOP;
        p.set(lx * Math.cos(a) - ly * Math.sin(a), TOP + lx * Math.sin(a) + ly * Math.cos(a), p.z);
        q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
      } else q.identity();
      mesh.setMatrixAt(i, m.compose(p, q, s));
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  private wake(): void {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number) => {
    this.frame = 0;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    let moving = false;
    const a = this.anim;
    if (a?.kind === "open") {
      a.t += dt;
      const fly = ease(a.t / 0.7);
      this.book.scale.setScalar(0.55 + 0.45 * fly);
      this.book.position.y = -6 * (1 - fly);
      this.book.rotation.y = (1 - fly) * -0.5;
      this.hinge.rotation.z = -Math.PI * (1 - ease((a.t - 0.45) / 0.9));
      this.pop = THREE.MathUtils.clamp((a.t - 1.2) / 0.9, 0, 1);
      if (a.t >= 2.1) {
        this.anim = null;
        this.hinge.rotation.z = 0;
        this.pop = 1;
      }
      this.layout();
      moving = true;
    } else if (a?.kind === "flip") {
      a.t += dt;
      const next = a.next!;
      // the side the sheet leaves: the right page going forwards
      const from = (v: { x: number }) => (a.dir > 0 ? v.x >= 0 : v.x < 0);
      if (a.stage === 0) {
        // 1. the letters sink into the paper
        const sink = 1 - a.t / FLIP_HIDE;
        this.popL = Math.min(this.popL, sink);
        this.popR = Math.min(this.popR, sink);
        if (a.t >= FLIP_HIDE) {
          a.stage = 1;
          this.pop = 0;
          this.printSheet([...this.current.voxels.filter((v) => !v.pops && from(v)), ...next.voxels.filter((v) => !v.pops && !from(v))]);
          this.sheet.visible = true;
        }
      }
      if (a.stage !== 0) {
        // 2. the sheet turns with both pages' markup; each page under it changes only while the sheet is clear of it
        const ft = a.t - FLIP_HIDE;
        const f = ease(ft / FLIP_TURN);
        this.sheet.rotation.z = a.dir > 0 ? Math.PI * f : Math.PI * (1 - f);
        this.sheet.position.y = TOP + SHEET_T / 2 + Math.sin(Math.PI * f) * 0.15;
        if (!a.uncovered && Math.PI * f > FLIP_SNAP) {
          a.uncovered = true;
          this.apply({ voxels: [...this.current.voxels.filter((v) => !from(v)), ...next.voxels.filter(from)], spots: [] }, false);
        }
        if (a.stage === 1 && Math.PI * (1 - f) < FLIP_SNAP) {
          a.stage = 2;
          this.apply(next);
        }
        if (ft >= FLIP_TURN) this.sheet.visible = false;
        // 3. the new letters grow
        if (a.stage === 2) this.pop = THREE.MathUtils.clamp((ft - FLIP_TURN) / FLIP_GROW, 0, 1);
        if (ft >= FLIP_TURN + FLIP_GROW) {
          this.anim = null;
          this.sheet.visible = false;
          this.pop = 1;
        }
      }
      this.layout();
      moving = true;
    }
    // the book leans a little towards the pointer and breathes
    this.tilt.lerp(this.pointer, Math.min(1, dt * 4));
    if (!this.still) {
      this.book.rotation.x = this.tilt.y * 0.05 + Math.sin(this.time * 0.8) * 0.006;
      this.book.rotation.z = -this.tilt.x * 0.04;
      if (!a) this.book.position.y = Math.sin(this.time * 1.1) * 0.08;
    }
    this.updateSparkles(dt);
    this.renderer.render(this.scene, this.camera);
    // sparkles and breathing keep the scene alive while letters are collected; an empty album rests after its animation
    if (moving || (!this.still && (this.sparkleSpots.length > 0 || this.tilt.distanceTo(this.pointer) > 0.002))) this.wake();
  };

  private updateSparkles(dt: number): void {
    const pos = this.sparkles.geometry.getAttribute("position") as THREE.BufferAttribute;
    const spots = this.sparkleSpots;
    this.sparkles.visible = spots.length > 0 && Math.min(this.popL, this.popR) > 0.9 && !this.still;
    if (!this.sparkles.visible) return;
    for (let i = 0; i < this.sparkleLife.length; i++) {
      let life = this.sparkleLife[i]! + dt * 0.45;
      if (life >= 1) {
        life = 0;
        const s = spots[Math.floor(Math.random() * spots.length)]!;
        pos.setXYZ(i, s.x + (Math.random() - 0.5) * 1.4, s.y, s.z + (Math.random() - 0.5) * 1.8);
      } else pos.setY(i, pos.getY(i) + dt * 0.9);
      this.sparkleLife[i] = life;
    }
    pos.needsUpdate = true;
    (this.sparkles.material as THREE.PointsMaterial).opacity = 0.85;
  }
}
