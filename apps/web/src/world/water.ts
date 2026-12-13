import * as THREE from "three";
import { CHUNK_CELLS, COAST_SIZE, CoastMask, FAR_SIZE, FAR_STEP } from "./coast";

/** Add coast colour to the existing Lambert material so Three still handles fog and lighting. */
export function coastalWater(map: THREE.Texture, mask: CoastMask) {
  const texture = new THREE.DataTexture(mask.data, COAST_SIZE, COAST_SIZE, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const origin = { value: new THREE.Vector2(mask.x, mask.z) };
  // D165: the far sea, one texel per chunk, blended between chunk centres
  const farTexture = new THREE.DataTexture(mask.far, FAR_SIZE, FAR_SIZE, THREE.RedFormat);
  farTexture.magFilter = farTexture.minFilter = THREE.LinearFilter;
  farTexture.needsUpdate = true;
  const farOrigin = { value: new THREE.Vector2(mask.farX, mask.farZ) };
  const waveTime = { value: 0 };
  const material = new THREE.MeshLambertMaterial({ color: 0x9fe3ff, map });
  const shallow = { value: new THREE.Color(0x42c8c4) };
  const deep = { value: new THREE.Color(0x1f63a8) };
  const open = { value: new THREE.Color(0x154a8a) };
  const abyss = { value: new THREE.Color(0x061c3e) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      coastMask: { value: texture }, coastOrigin: origin, shallowTint: shallow, deepTint: deep, openTint: open, abyssTint: abyss, waveTime, farMask: { value: farTexture }, farOrigin,
    });
    shader.vertexShader = "varying vec2 waterXZ;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      waterXZ = (modelMatrix * vec4(position, 1.0)).xz;
    `);
    shader.fragmentShader = `
      varying vec2 waterXZ;
      uniform sampler2D coastMask;
      uniform vec2 coastOrigin;
      uniform vec3 shallowTint;
      uniform vec3 deepTint;
      uniform vec3 openTint;
      uniform vec3 abyssTint;
      uniform sampler2D farMask;
      uniform vec2 farOrigin;
      uniform float waveTime;
    ` + shader.fragmentShader.replace("#include <map_fragment>", `
      #include <map_fragment>
      vec2 uvCoast = (waterXZ - coastOrigin + 0.5) / ${COAST_SIZE}.0;
      vec3 mask = texture2D(coastMask, uvCoast).rgb;
      float inCoast = step(0.0, uvCoast.x) * step(uvCoast.x, 1.0) * step(0.0, uvCoast.y) * step(uvCoast.y, 1.0);
      mask *= inCoast;
      vec2 coast = mask.rg;
      // D165: the sea darkens away from the shore. Near it by cells (blue = nearness to land over 32 cells): bluer from about 4 cells
      // out to 24. Far out by chunks: darker from about 30 cells, a deep navy from about 300 (beyond the far window: deep)
      vec2 uvFar = (waterXZ - farOrigin + 0.5) / ${FAR_SIZE * CHUNK_CELLS}.0;
      float inFar = step(0.0, uvFar.x) * step(uvFar.x, 1.0) * step(0.0, uvFar.y) * step(uvFar.y, 1.0);
      float farCells = mix(510.0, texture2D(farMask, uvFar).r * ${255 * FAR_STEP}.0, inFar);
      // beyond the cell window (a far zoom) the chunk distance stands in, so its edge leaves no seam
      float blue = mix(smoothstep(8.0, 30.0, farCells), 1.0 - smoothstep(0.25, 0.9, mask.b), inCoast);
      diffuseColor.rgb = mix(diffuseColor.rgb, deepTint, blue * 0.5);
      diffuseColor.rgb = mix(diffuseColor.rgb, openTint, smoothstep(30.0, 140.0, farCells) * 0.55);
      diffuseColor.rgb = mix(diffuseColor.rgb, abyssTint, smoothstep(110.0, 320.0, farCells) * 0.8);
      diffuseColor.rgb = mix(diffuseColor.rgb, shallowTint, smoothstep(0.0, 0.96, coast.r) * 0.84);
      // A broken, flat line of foam follows the existing shoreline mask.
      float band = smoothstep(0.40, 0.72, coast.g) * (1.0 - smoothstep(0.78, 1.0, coast.g));
      float segments = smoothstep(-0.45, 0.65, sin(waterXZ.x * 0.8 + waterXZ.y * 0.65));
      float pulse = 0.55 + 0.20 * sin(waveTime * 1.4 + waterXZ.x * 0.15 + waterXZ.y * 0.12);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.98, 0.96), band * segments * pulse * 0.28);
    `);
  };
  return {
    material, texture,
    farTexture,
    updateOrigin: () => {
      origin.value.set(mask.x, mask.z);
      farOrigin.value.set(mask.farX, mask.farZ);
      farTexture.needsUpdate = true;
    },
    setTime: (seconds: number) => { waveTime.value = seconds; },
  };
}
