import * as THREE from "three";
import { blockType, cellKey, FLOOR_HEIGHT, restsOnFloor } from "@typeguru/core";
import { plantPose, variesBySite } from "../ambient";
import { solid, type Block } from "./blockMap";
import { fieldFaces, materialsOf } from "./blockSurfaces";
import { cornerOf, turnsCorners, type Corner } from "../corners";
import { fitOf, fittedType, isFitted } from "../fittedPieces";
import { flatFormOf, isFlatForm } from "../flatForms";
import { growing } from "../growth";
import { portalRects } from "../portals";
import { cornerGeometry, flatFormGeometry, shapeGeometry } from "../shapes";
import { cloudStrength, worldMotion } from "../sky";
import { worldFade } from "../textures";

/** The pictures of the palette and of the plans, drawn off screen by the world's own renderer with its shapes and materials. */
export class Pictures {
  private readonly iconCache = new Map<string, string>();

  /** `redraw`: asks for a frame of the world after a picture took the renderer */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly redraw: () => void,
  ) {}

  /** a picture of a block type from the same shapes and materials (one off-screen render, kept as a data URL) */
  icon(typeId: string): string {
    const cached = this.iconCache.get(typeId);
    if (cached) return cached;
    const t = blockType(typeId);
    if (!t) return "";
    const size = 72;
    const target = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    target.texture.colorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7f9a86, 2.1));
    const sun = new THREE.DirectionalLight(0xfff3dc, 2.2);
    sun.position.set(0.55, 1, 0.35);
    scene.add(sun);
    const mesh = new THREE.Mesh(shapeGeometry(t), materialsOf(t));
    scene.add(mesh);
    const cam = new THREE.OrthographicCamera(-0.95, 0.95, 0.95, -0.95, 0.1, 50);
    cam.position.set(4, 4.1, 5);
    if (t.shape === "letter") {
      cam.position.set(0.8, 1.55, 6);
      cam.zoom = 1.54;
      cam.updateProjectionMatrix();
    }
    cam.lookAt(0, t.shape === "letter" ? 0.53 : 0.45, 0);
    const url = this.snapshot(scene, cam, target, size, size);
    this.iconCache.set(typeId, url);
    return url;
  }

  /** renders a scene off screen into a PNG data URL (transparent background) */
  private snapshot(scene: THREE.Scene, cam: THREE.Camera, target: THREE.WebGLRenderTarget, width: number, height: number): string {
    this.renderer.setRenderTarget(target);
    // an icon or a plan picture is never dissolved, whatever the zoom of the world view
    const fade = worldFade.value;
    worldFade.value = 0;
    const grows = growing.value;
    growing.value = 0;
    // and never swaying or under a cloud
    const motion = worldMotion.value, clouds = cloudStrength.value;
    worldMotion.value = cloudStrength.value = 0;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    // a cutaway is a view of the world, never of an icon (the icons share the world's materials)
    const clipping = this.renderer.localClippingEnabled;
    this.renderer.localClippingEnabled = false;
    this.renderer.render(scene, cam);
    this.renderer.localClippingEnabled = clipping;
    const pixels = new Uint8Array(width * height * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    worldFade.value = fade;
    growing.value = grows;
    worldMotion.value = motion;
    cloudStrength.value = clouds;
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x000000, 1);
    target.dispose();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext("2d")!;
    const image = g.createImageData(width, height);
    for (let row = 0; row < height; row++) image.data.set(pixels.subarray((height - 1 - row) * width * 4, (height - row) * width * 4), row * width * 4);
    g.putImageData(image, 0, 0);
    this.redraw();
    return canvas.toDataURL("image/png");
  }

  /**
   * D155: a picture of a plan of blocks standing on its land (a grass block under every cell of its base), drawn off screen with the world's own
   * shapes and materials, seen from the front right and above
   */
  preview(blocks: ReadonlyArray<Omit<Block, "id">>, width: number, height: number): string {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7f9a86, 2));
    const sun = new THREE.DirectionalLight(0xfff3dc, 2.3);
    sun.position.set(0.6, 1, 0.45);
    scene.add(sun);
    // the land: the whole rectangle of the plan's base
    const land = new Map<string, Omit<Block, "id">>();
    const xs = blocks.map((b) => b.x);
    const zs = blocks.map((b) => b.z);
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) for (let z = Math.min(...zs); z <= Math.max(...zs); z++) land.set(`${x},${z}`, { x, y: 0, z, type: "grass", rot: 0 });
    // by type and (D162) corner form of roof pieces and stairs
    const cells = new Map(blocks.map((b) => [cellKey(b.x, b.y, b.z), b]));
    const near = (x: number, y: number, z: number) => cells.get(cellKey(x, y, z));
    const byType = new Map<string, Array<Omit<Block, "id">>>();
    for (const b of [...blocks, ...land.values()]) {
      const c = turnsCorners(b.type) ? cornerOf(b, near) : null;
      const cap = blockType(b.type)?.faces[1]?.p === "grassSide" && near(b.x, b.y + 1, b.z);
      const flat = blockType(b.type)?.shape === "floor" ? flatFormOf(b, near) : fitOf(b, near);
      const key = cap && solid(cap.type) ? b.type + "|buried" : c ? `${b.type}|${c.kind}:${c.side}` : flat ? `${b.type}|${flat}` : b.type;
      const list = byType.get(key);
      if (list) list.push(b);
      else byType.set(key, [b]);
    }
    const box = new THREE.Box3();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3();
    const p = new THREE.Vector3();
    const meshes: THREE.InstancedMesh[] = [];
    for (const [key, list] of byType) {
      const [type, form] = key.split("|") as [string, string | undefined];
      const t = blockType(type);
      if (!t) continue;
      const [kind, side] = (form ?? "").split(":") as [Corner["kind"], string];
      const own = form && isFitted(form) ? fittedType(t, form) : t;
      const geometry = !form || form === "buried" || own !== t ? shapeGeometry(own) : isFlatForm(form) ? flatFormGeometry(t, form) : cornerGeometry(t, kind, Number(side) as 1 | -1);
      const mesh = new THREE.InstancedMesh(geometry, materialsOf(own, form === "buried"), list.length);
      if (t.faces[0]?.p === "rockfield") fieldFaces(mesh, list, cells);
      const portals = type === "magic_portal" ? portalRects(list) : undefined;
      if (portals) mesh.count = portals.size;
      let instance = 0;
      const plants = variesBySite(t.shape);
      scale.setScalar(1);
      list.forEach((b) => {
        const rect = portals?.get(b);
        if (!portals || rect) {
          const turn = plants ? plantPose(b.x, b.z, scale, t.shape) : 0;
          if (rect) scale.set(rect.width, rect.height, 1);
          // D162: a piece resting on a floor tile sits on its top, as on the map
          const drop = restsOnFloor(b.type, cells.get(cellKey(b.x, b.y - 1, b.z))?.type) ? FLOOR_HEIGHT - 1 : 0;
          mesh.setMatrixAt(instance++, m.compose(p.set(rect?.x ?? b.x, b.y + drop, rect?.z ?? b.z), q.setFromAxisAngle(up, (b.rot * Math.PI) / 2 + turn), scale));
        }
        box.expandByPoint(p.set(b.x - 0.5, b.y, b.z - 0.5));
        box.expandByPoint(p.set(b.x + 0.5, b.y + 1, b.z + 0.5));
      });
      scene.add(mesh);
      meshes.push(mesh);
    }
    const centre = box.getCenter(new THREE.Vector3());
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
    cam.position.copy(centre).addScaledVector(new THREE.Vector3(0.75, 0.78, 1.05).normalize(), 300);
    cam.lookAt(centre);
    cam.updateMatrixWorld();
    // the frame fits the plan's box as seen from there, with a small margin, in the picture's proportions
    let [w, h] = [0, 0];
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(cam.matrixWorldInverse);
      w = Math.max(w, Math.abs(p.x));
      h = Math.max(h, Math.abs(p.y));
    }
    const aspect = width / height;
    if (w / h > aspect) h = w / aspect;
    else w = h * aspect;
    [cam.left, cam.right, cam.top, cam.bottom] = [-w * 1.06, w * 1.06, h * 1.06, -h * 1.06];
    cam.updateProjectionMatrix();
    const target = new THREE.WebGLRenderTarget(width, height, { samples: 4 });
    target.texture.colorSpace = THREE.SRGBColorSpace;
    const url = this.snapshot(scene, cam, target, width, height);
    for (const mesh of meshes) mesh.dispose();
    return url;
  }
}
