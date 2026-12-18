import * as THREE from 'three';
import { CHUNK_CELLS, COAST_SIZE, CoastMask, FAR_SIZE, FAR_STEP } from './coast';
import { cloudShader } from './sky';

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
    const farOrigin = { value: new THREE.Vector2(mask.farDataX, mask.farDataZ) };
    const waveTime = { value: 0 };
    // the seabed detail near the shore, shown only in a near view (set from the camera: a phone's dense screen fakes a near view to fwidth)
    const detailFade = { value: 1 };
    const material = new THREE.MeshLambertMaterial({ color: 0x9fe3ff, map });
    const shallow = { value: new THREE.Color(0x46cfbc) };
    const deep = { value: new THREE.Color(0x1f63a8) };
    const open = { value: new THREE.Color(0x154a8a) };
    const abyss = { value: new THREE.Color(0x061c3e) };
    const sky = new THREE.Color(0xa9dcf2);
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, {
            coastMask: { value: texture },
            coastOrigin: origin,
            shallowTint: shallow,
            deepTint: deep,
            openTint: open,
            abyssTint: abyss,
            waveTime,
            detailFade,
            farMask: { value: farTexture },
            farOrigin,
        });
        shader.vertexShader =
            'varying vec2 waterXZ;\n' +
            shader.vertexShader.replace(
                '#include <begin_vertex>',
                `
      #include <begin_vertex>
      waterXZ = (modelMatrix * vec4(position, 1.0)).xz;
    `,
            );
        shader.fragmentShader =
            `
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
      uniform float detailFade;
    ` +
            shader.fragmentShader.replace(
                '#include <map_fragment>',
                `
      #include <map_fragment>
      vec2 uvCoast = (waterXZ - coastOrigin + 0.5) / ${COAST_SIZE}.0;
      vec4 painted = texture2D(coastMask, uvCoast);
      vec3 mask = painted.rgb;
      // a strip not painted yet (the window just moved) counts as outside: the far field stands in, so panning shows no jump
      float inCoast = step(0.0, uvCoast.x) * step(uvCoast.x, 1.0) * step(0.0, uvCoast.y) * step(uvCoast.y, 1.0) * painted.a;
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
      // Reuse the drifting colour sample for glints and breaks in the foam.
      float crest = smoothstep(0.06, 0.45, sampledDiffuseColor.r);
      float tide = sin(waveTime * 1.2 + waterXZ.x * 0.85 + waterXZ.y * 0.58);
      float edge = coast.g + 0.018 * tide + 0.05 * crest;
      float band = smoothstep(0.74, 0.79, edge) * (1.0 - smoothstep(0.80, 0.84, edge));
      // Trace a short refracted ray through submerged block columns near land.
      float footprint = max(fwidth(waterXZ.x), fwidth(waterXZ.y));
      float detail = detailFade * smoothstep(0.84, 0.90, mask.b);
      float shallows = smoothstep(0.0, 0.96, coast.r) * 0.31;
      vec3 bedColor = diffuseColor.rgb;
      if (detail > 0.0) {
        vec2 ray = -vec2(viewMatrix[0].z, viewMatrix[2].z) / max(viewMatrix[1].z, 0.78);
        vec2 start = waterXZ + 0.5;
        vec2 cell = floor(start);
        vec2 strideXZ = 1.0 / max(abs(ray), vec2(0.001));
        vec2 boundary = (0.5 + sign(ray) * (cell + 0.5 - start)) * strideXZ;
        float entry = 0.0;
        float sideLight = 1.0;
        for (int i = 0; i < 4; ++i) {
          float leave = min(boundary.x, boundary.y);
          vec2 cellUV = (cell - coastOrigin + 0.5) / ${COAST_SIZE}.0;
          vec4 tile = texture2D(coastMask, cellUV);
          // Two level terraces, with more water visible over the deeper row.
          bool innerShelf = tile.r > 0.65;
          float depth = tile.b > 0.98 ? 0.0 : (innerShelf ? 0.34 : 0.82);
          if (tile.a > 0.5 && tile.r > 0.27 && depth < leave) {
            float hit = max(entry, depth);
            vec2 local = abs(start + ray * hit - cell - 0.5);
            float rim = smoothstep(0.45 - footprint, 0.5, max(local.x, local.y));
            float light = entry > depth ? sideLight : 1.0 - 0.08 * rim;
            vec3 surface = mix(bedColor, shallowTint, 0.49);
            float opacity = (innerShelf ? 0.35 : 0.25) * (1.0 - smoothstep(depth + 0.12, depth + 0.77, hit));
            bedColor = mix(bedColor, surface * light, opacity);
            break;
          }
          if (leave >= 1.59) break;
          entry = leave;
          vec2 axis = boundary.x < boundary.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
          sideLight = axis.x > 0.5 ? 0.50 : 0.68;
          cell += axis * sign(ray);
          boundary += axis * strideXZ;
        }
      }
      diffuseColor.rgb = mix(mix(diffuseColor.rgb, shallowTint, shallows), bedColor, detail);
      float foam = band * max(0.0, 0.055 + 0.17 * tide + 0.16 * crest);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.99, 0.97), foam + crest * (0.22 + 0.18 * tide));
    `,
            );
        // the drifting cloud shadows reach the sea too (sky.ts)
        cloudShader(shader);
    };
    return {
        material,
        texture,
        farTexture,
        updateOrigin: () => {
            origin.value.set(mask.x, mask.z);
            farOrigin.value.set(mask.farDataX, mask.farDataZ);
            farTexture.needsUpdate = true;
        },
        // All orthographic sight lines share one angle. Tint existing uniforms when the
        // view changes rather than computing a reflection per fragment.
        setViewAngle: (polar: number) => {
            const light = (1 - Math.cos(polar)) ** 2;
            material.color.setHex(0x9fe3ff).lerp(sky, light);
            shallow.value.setHex(0x46cfbc).lerp(sky, light * 0.42);
            deep.value.setHex(0x1f63a8).lerp(sky, light * 0.35);
            open.value.setHex(0x154a8a).lerp(sky, light * 0.23);
            abyss.value.setHex(0x061c3e).lerp(sky, light * 0.1);
        },
        /** the ground one CSS pixel covers, in cells */
        setFootprint: (cells: number) => {
            const k = Math.min(1, Math.max(0, (cells - 0.1) / 0.22));
            detailFade.value = 1 - k * k * (3 - 2 * k);
        },
        setTime: (seconds: number) => {
            waveTime.value = seconds;
        },
    };
}
