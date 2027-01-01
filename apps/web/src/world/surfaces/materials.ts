// The material of each surface: its picture, relief and additions to the shader (dissolve, corners, motion, rock fields).
import * as THREE from "three";
import type { Face } from "@typeguru/core";
import { growBlocks } from "../growth";
import { cloudShader, motionShader, type Motion } from "../sky";
import { FIELD_SPAN, rgb } from "./brush";
import { bumpTexture, faceKey, faceTexture } from "./pictures";

const materials = new Map<string, THREE.Material>();
/** "beautiful" graphics: the picture of a surface is also its relief (mortar and grooves sink, so the sun draws them) */
export const surfaceDetail = { on: false };

/** the darkened corners of a solid block under solid cubes (the beautiful look; the `skyCorners` instance attribute, see engine.ts) */
export function skyCornersShader(shader: THREE.WebGLProgramParametersWithUniforms): void {
  // Interpolate the four samples with the existing vertex tint, including rotated cubes.
  shader.vertexShader = "attribute vec4 skyCorners;\n" + shader.vertexShader.replace("#include <color_vertex>", `
    #include <color_vertex>
    vec3 offset = mat3(instanceMatrix) * position;
    vec2 corner = step(vec2(0.0), offset.xz);
    vec2 row = mix(skyCorners.xy, skyCorners.zw, corner.y);
    float sky = mix(row.x, row.y, corner.x);
    vec3 illumination = sky == 0.0 ? vec3(1.95, 1.28, 0.82) : vec3(sky);
    vColor.rgb *= mix(vec3(1.0), illumination, max(normal.y, 0.0));
  `);
}

/**
 * 2026-12-13: the real blocks dissolve while the far view's columns take over (engine.ts, overview.ts): above 0 a share of their pixels
 * is left out in a fine fixed pattern, the columns beneath show through. Shared by every block material.
 */
export const worldFade = { value: 0 };
/** what never dissolves: a landmark that is no block of the map has no columns beneath it (tower.ts) */
const noFade = { value: 0 };
/** materials that had no shader of their own before the dissolve was added (see layeredSurface) */
export const plainShader = new WeakSet<THREE.Material>();
export function fadeShader(shader: THREE.WebGLProgramParametersWithUniforms, site?: "place", fade = worldFade): void {
  // a chunk just loaded builds itself block by block (growth.ts)
  growBlocks(shader, site);
  shader.uniforms.worldFade = fade;
  shader.fragmentShader = "uniform float worldFade;\n" + shader.fragmentShader.replace(
    "#include <clipping_planes_fragment>",
    `#include <clipping_planes_fragment>
    if (worldFade > 0.0) {
      // interleaved gradient noise: an even, fine pattern per screen pixel
      float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (n < worldFade) discard;
    }`,
  );
  // 2026-12-14: the drifting cloud shadows (sky.ts) on every block material too
  cloudShader(shader);
}
function fadeable(m: THREE.Material, fade: typeof worldFade): void {
  const prepare = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + "|fade|clouds";
  m.onBeforeCompile = function (shader, renderer) {
    prepare.call(this, shader, renderer);
    fadeShader(shader, undefined, fade);
  };
}

/** Project the same four-cell field across every instance, even across region boundaries. */
function rockFieldShader(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = "attribute float fieldMask;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
          #include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 axis = mat3(instanceMatrix) * normal;
            int side = abs(axis.x) > 0.5 ? 0 : abs(axis.y) > 0.5 ? 2 : 4;
            if (axis.x + axis.y + axis.z < 0.0) side++;
            if ((int(fieldMask) & (1 << side)) != 0) transformed = vec3(0.0);
          #endif
        `);
  shader.vertexShader = shader.vertexShader.replace("#include <uv_vertex>", `
          #include <uv_vertex>
          #ifdef USE_INSTANCING
            vec3 p = (instanceMatrix * vec4(position, 1.0)).xyz;
            vec3 n = abs(mat3(instanceMatrix) * normal);
          #else
            vec3 p = position;
            vec3 n = abs(normal);
          #endif
          vMapUv = (n.y > 0.5 ? p.xz : n.x > 0.5 ? p.zy : p.xy) / ${FIELD_SPAN}.0;
          #ifdef USE_BUMPMAP
            vBumpMapUv = vMapUv;
          #endif
        `);
}

/**
 * one shared material per surface (never disposed while the page is open: chunks come and go, materials stay); `motion`: the variant of
 * the plants that sway and the boats that rock (sky.ts); `steady`: the variant that does not dissolve into the far view
 */
export function faceMaterial(face: Face, corners = false, motion?: Motion, steady = false): THREE.Material {
  const key = faceKey(face) + (corners ? "|corners" : "") + (motion ? `|${motion}` : "") + (steady ? "|steady" : "");
  let m = materials.get(key);
  if (!m) {
    const map = faceTexture(face);
    // light and molten lava (a bright base) glow: the sun and the shade do not darken them; dark magma rock is lit as usual
    if (face.p === "flame" || face.p === "light" || face.p === "portal" || (face.p === "lava" && rgb(face.c).reduce((x, y) => x + y) > 300)) m = new THREE.MeshBasicMaterial({ map });
    else if (face.p === "glass") m = new THREE.MeshLambertMaterial({ map, transparent: true, opacity: 0.62, depthWrite: false });
    else m = new THREE.MeshLambertMaterial({ map });
    if (face.p === "rockfield") m.onBeforeCompile = rockFieldShader;
    if (corners) {
      const prepare = m.onBeforeCompile;
      const program = m.customProgramCacheKey();
      m.customProgramCacheKey = () => program + "|corners";
      m.onBeforeCompile = function (shader, renderer) {
        prepare.call(this, shader, renderer);
        if (surfaceDetail.on) skyCornersShader(shader);
      };
    }
    if (motion) {
      const prepare = m.onBeforeCompile;
      const program = m.customProgramCacheKey();
      m.customProgramCacheKey = () => `${program}|${motion}`;
      m.onBeforeCompile = function (shader, renderer) {
        prepare.call(this, shader, renderer);
        motionShader(shader, motion);
      };
    }
    // the sun's shadow map keeps the faces turned to the sun (three.js keeps the far faces by default): with the far faces, a shadow
    // thrown on the top of a lower block let a strip of light through along the wall that casts it, and shadows of neighbours had gaps
    m.shadowSide = THREE.FrontSide;
    reliefs.set(m, face);
    if (m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile) plainShader.add(m);
    fadeable(m, steady ? noFade : worldFade);
    applyDetail(m);
    materials.set(key, m);
  }
  return m;
}

const reliefs = new WeakMap<THREE.Material, Face>();
function applyDetail(m: THREE.Material): void {
  if (!(m instanceof THREE.MeshLambertMaterial) || m.transparent) return;
  const face = reliefs.get(m);
  m.bumpMap = surfaceDetail.on && face ? bumpTexture(face) : null;
  m.bumpScale = 2.2;
  m.needsUpdate = true;
}
/** after a change of `surfaceDetail` */
export function refreshMaterials(): void {
  for (const m of materials.values()) {
    applyDetail(m);
    // the shadow switch recompiles every material
    m.needsUpdate = true;
  }
}
export function disposeMaterials(): void {
  for (const m of materials.values()) m.dispose();
  materials.clear();
}
