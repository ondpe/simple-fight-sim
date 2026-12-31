import * as THREE from 'three';

export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter';

export interface SeasonPalette {
  id: SeasonId;
  label: string;
  valley: string;
  fieldA: string;
  fieldB: string;
  upland: string;
  mountain: string;
  forestA: string;
  forestB: string;
  urban: string;
  industrial: string;
  slopeRock: string;
  cliffRock: string;
  water: string;
  snow: string;
  snowLineM: number;
  hemiGround: string;
}

export const SEASON_PALETTES: Record<SeasonId, SeasonPalette> = {
  spring: {
    id: 'spring',
    label: 'Jaro',
    valley: '#78a854',
    fieldA: '#94ba62',
    fieldB: '#c8c45e', // bright spring rapeseed & fresh meadows
    upland: '#6f9650',
    mountain: '#5e7a4e',
    forestA: '#3e6e39',
    forestB: '#538243',
    urban: '#b99d88',
    industrial: '#9da2ab',
    slopeRock: '#7e7d6c',
    cliffRock: '#6b685f',
    water: '#2c76b5',
    snow: '#edf2f8',
    snowLineM: 1280,
    hemiGround: '#5f774c',
  },
  summer: {
    id: 'summer',
    label: 'Léto',
    valley: '#6b944f',
    fieldA: '#8ba159',
    fieldB: '#b9a864', // warm golden summer grain & sunlit pastures
    upland: '#698349',
    mountain: '#596e47',
    forestA: '#335933',
    forestB: '#44683b',
    urban: '#b79882',
    industrial: '#9a9fa8',
    slopeRock: '#7c7866',
    cliffRock: '#6a665c',
    water: '#296fa8',
    snow: '#edf2f8',
    snowLineM: 1850,
    hemiGround: '#5a6b48',
  },
  autumn: {
    id: 'autumn',
    label: 'Podzim',
    valley: '#7d8a4b',
    fieldA: '#9e8d52',
    fieldB: '#8e6f49', // harvested ochre & warm brown fields
    upland: '#786e46',
    mountain: '#625d49',
    forestA: '#8f552e', // russet & amber deciduous canopy
    forestB: '#405734', // mixed Czech spruce conifers
    urban: '#ae8f7a',
    industrial: '#94979f',
    slopeRock: '#7a7263',
    cliffRock: '#656058',
    water: '#2b618c',
    snow: '#eaeff5',
    snowLineM: 1320,
    hemiGround: '#6b5e46',
  },
  winter: {
    id: 'winter',
    label: 'Zima',
    valley: '#cfd9e3',
    fieldA: '#dce4ec',
    fieldB: '#cad4df', // subtle snow-covered field patchwork
    upland: '#d7e0ea',
    mountain: '#e6edf5',
    forestA: '#2d443c', // dark winter pine/spruce
    forestB: '#495f58', // snow-dusted conifer ridges
    urban: '#a6aeb8',
    industrial: '#959ca6',
    slopeRock: '#6f737a',
    cliffRock: '#595e66',
    water: '#224c73',
    snow: '#e7eef6',
    snowLineM: 160,
    hemiGround: '#8c99a8',
  },
};

export const DESERT_PALETTE: SeasonPalette = {
  id: 'summer',
  label: 'Poušť',
  valley: '#d4be96', // coastal sabkha & flat sand
  fieldA: '#cfb68a', // warm Arabian desert sand
  fieldB: '#c3a476', // dune & gravel plain variation
  upland: '#b5936a', // arid desert plateau
  mountain: '#8d755c', // Zagros & rocky ridges
  forestA: '#5c7344', // date palm oases & irrigated strips
  forestB: '#6d7f4f',
  urban: '#c9b8a1', // dusty concrete & sand-colored cities
  industrial: '#a8a298', // oil facilities & industrial yards
  slopeRock: '#967c5e',
  cliffRock: '#75614c',
  water: '#1e6e8f', // Persian Gulf turquoise-blue
  snow: '#ece9e2',
  snowLineM: 2800,
  hemiGround: '#a89270',
};

export const TROPICAL_PALETTE: SeasonPalette = {
  id: 'summer',
  label: 'Tropy',
  valley: '#528c45', // lush Red River Delta rice paddies
  fieldA: '#649e4a', // bright tropical lowlands
  fieldB: '#7aa84d', // irrigated green patchwork
  upland: '#3d7038', // dense jungle foothills
  mountain: '#2f5830', // karst limestone jungle peaks
  forestA: '#1f4f28', // deep emerald rainforest canopy
  forestB: '#2d6332',
  urban: '#b29b84', // Southeast Asian urban brick/concrete
  industrial: '#8c9096',
  slopeRock: '#646657', // wet karst limestone cliffs
  cliffRock: '#52544a',
  water: '#1b6d82', // Gulf of Tonkin tropical sea & muddy delta rivers
  snow: '#e6ecee',
  snowLineM: 3200,
  hemiGround: '#3d5e35',
};

export interface TerrainSeasonUniforms {
  uValleyCol: { value: THREE.Color };
  uFieldACol: { value: THREE.Color };
  uFieldBCol: { value: THREE.Color };
  uUplandCol: { value: THREE.Color };
  uMountainCol: { value: THREE.Color };
  uForestACol: { value: THREE.Color };
  uForestBCol: { value: THREE.Color };
  uUrbanCol: { value: THREE.Color };
  uIndCol: { value: THREE.Color };
  uSlopeRockCol: { value: THREE.Color };
  uCliffRockCol: { value: THREE.Color };
  uWaterCol: { value: THREE.Color };
  uSnowCol: { value: THREE.Color };
  uSnowLineM: { value: number };
}

export function createTerrainSeasonUniforms(initial: SeasonId = 'summer', biome: string = 'temperate'): TerrainSeasonUniforms {
  const p = biome === 'desert' ? DESERT_PALETTE : biome === 'tropical' ? TROPICAL_PALETTE : SEASON_PALETTE_FOR(initial);
  return {
    uValleyCol: { value: new THREE.Color(p.valley) },
    uFieldACol: { value: new THREE.Color(p.fieldA) },
    uFieldBCol: { value: new THREE.Color(p.fieldB) },
    uUplandCol: { value: new THREE.Color(p.upland) },
    uMountainCol: { value: new THREE.Color(p.mountain) },
    uForestACol: { value: new THREE.Color(p.forestA) },
    uForestBCol: { value: new THREE.Color(p.forestB) },
    uUrbanCol: { value: new THREE.Color(p.urban) },
    uIndCol: { value: new THREE.Color(p.industrial) },
    uSlopeRockCol: { value: new THREE.Color(p.slopeRock) },
    uCliffRockCol: { value: new THREE.Color(p.cliffRock) },
    uWaterCol: { value: new THREE.Color(p.water) },
    uSnowCol: { value: new THREE.Color(p.snow) },
    uSnowLineM: { value: p.snowLineM },
  };
}

function SEASON_PALETTE_FOR(season: SeasonId): SeasonPalette {
  return SEASON_PALETTES[season];
}

export function applyTerrainSeason(
  uniforms: TerrainSeasonUniforms,
  season: SeasonId,
  biome: string = 'temperate',
): SeasonPalette {
  const p = biome === 'desert' ? DESERT_PALETTE : biome === 'tropical' ? TROPICAL_PALETTE : SEASON_PALETTES[season];
  uniforms.uValleyCol.value.set(p.valley);
  uniforms.uFieldACol.value.set(p.fieldA);
  uniforms.uFieldBCol.value.set(p.fieldB);
  uniforms.uUplandCol.value.set(p.upland);
  uniforms.uMountainCol.value.set(p.mountain);
  uniforms.uForestACol.value.set(p.forestA);
  uniforms.uForestBCol.value.set(p.forestB);
  uniforms.uUrbanCol.value.set(p.urban);
  uniforms.uIndCol.value.set(p.industrial);
  uniforms.uSlopeRockCol.value.set(p.slopeRock);
  uniforms.uCliffRockCol.value.set(p.cliffRock);
  uniforms.uWaterCol.value.set(p.water);
  uniforms.uSnowCol.value.set(p.snow);
  uniforms.uSnowLineM.value = p.snowLineM;
  return p;
}

const SHARED_TERRAIN_GLSL_HELPERS = /* glsl */ `
float tHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float tNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = tHash21(i);
  float b = tHash21(i + vec2(1.0, 0.0));
  float c = tHash21(i + vec2(0.0, 1.0));
  float d = tHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float tFbm(vec2 p) {
  float v = 0.0;
  v += 0.62 * tNoise(p);
  v += 0.28 * tNoise(p * 2.13 + vec2(17.1, 31.4));
  v += 0.10 * tNoise(p * 4.47 + vec2(5.3, 11.7));
  return v;
}

// Abstract Transport-Fever-style smooth agricultural field patchwork (no hard edges, zero textures)
float tFieldPatch(vec2 xz) {
  // Gently rotated coordinate frame so fields look organic rather than axis-aligned
  vec2 rot = vec2(xz.x * 0.88 - xz.y * 0.47, xz.x * 0.47 + xz.y * 0.88);
  vec2 cell = floor(rot / 380.0);
  vec2 f = fract(rot / 380.0);
  // Smooth blend across cell borders so it stays painterly & heatmap-like
  vec2 s = smoothstep(0.06, 0.22, f) * (1.0 - smoothstep(0.78, 0.94, f));
  float h00 = tHash21(cell);
  float h10 = tHash21(cell + vec2(1.0, 0.0));
  float h01 = tHash21(cell + vec2(0.0, 1.0));
  float h11 = tHash21(cell + vec2(1.0, 1.0));
  float soft = mix(mix(h00, h10, smoothstep(0.0, 1.0, f.x)), mix(h01, h11, smoothstep(0.0, 1.0, f.x)), smoothstep(0.0, 1.0, f.y));
  return mix(soft, h00, s.x * s.y * 0.55);
}
`;

export interface TileMaskCutoutConfig {
  uTileMask: { value: THREE.DataTexture };
  uMaskMin: { value: THREE.Vector2 };
  uOriginLon: { value: number };
  uOriginLat: { value: number };
  uMPerLon: { value: number };
  uMPerLat: { value: number };
  maskSize: number;
}

/**
 * Create a smooth, painterly heatmap-style terrain material (MeshPhongMaterial, flatShading: false).
 * - If `splatTex` is provided (streamed z=12 tiles), samples R=forest, G=urban, B=industrial, A=water
 *   directly on the smooth terrain surface with zero floating polygons or z-fighting.
 * - If `cutout` is provided (1 km distant base horizon), discards pixels covered by loaded z=12 tiles.
 * - Shares `seasonUniforms` so switching Jaro/Léto/Podzim/Zima updates the entire Czech Republic instantly!
 */
export function createSmoothTerrainMaterial(
  seasonUniforms: TerrainSeasonUniforms,
  options: {
    splatTex?: THREE.DataTexture;
    cutout?: TileMaskCutoutConfig;
    originLat?: number;
  } = {},
): THREE.MeshPhongMaterial {
  const hasSplat = Boolean(options.splatTex);
  const hasCutout = Boolean(options.cutout);

  const mat = new THREE.MeshPhongMaterial({
    color: '#ffffff',
    specular: new THREE.Color('#8ec2e6'),
    shininess: 38,
    flatShading: false,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uValleyCol = seasonUniforms.uValleyCol;
    shader.uniforms.uFieldACol = seasonUniforms.uFieldACol;
    shader.uniforms.uFieldBCol = seasonUniforms.uFieldBCol;
    shader.uniforms.uUplandCol = seasonUniforms.uUplandCol;
    shader.uniforms.uMountainCol = seasonUniforms.uMountainCol;
    shader.uniforms.uForestACol = seasonUniforms.uForestACol;
    shader.uniforms.uForestBCol = seasonUniforms.uForestBCol;
    shader.uniforms.uUrbanCol = seasonUniforms.uUrbanCol;
    shader.uniforms.uIndCol = seasonUniforms.uIndCol;
    shader.uniforms.uSlopeRockCol = seasonUniforms.uSlopeRockCol;
    shader.uniforms.uCliffRockCol = seasonUniforms.uCliffRockCol;
    shader.uniforms.uWaterCol = seasonUniforms.uWaterCol;
    shader.uniforms.uSnowCol = seasonUniforms.uSnowCol;
    shader.uniforms.uSnowLineM = seasonUniforms.uSnowLineM;
    shader.uniforms.uOriginLat = { value: options.cutout?.uOriginLat.value ?? options.originLat ?? 49.0 };
    shader.uniforms.uMPerLat = { value: options.cutout?.uMPerLat.value ?? 111320.0 };

    if (options.splatTex) {
      shader.uniforms.uSplatMap = { value: options.splatTex };
    }
    if (options.cutout) {
      shader.uniforms.uTileMask = options.cutout.uTileMask;
      shader.uniforms.uMaskMin = options.cutout.uMaskMin;
      shader.uniforms.uOriginLon = options.cutout.uOriginLon;
      shader.uniforms.uMPerLon = options.cutout.uMPerLon;
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;
${hasSplat ? 'varying vec2 vTerrainUv;' : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vec4 tWorldPos = modelMatrix * vec4(transformed, 1.0);
vTerrainWorldPos = tWorldPos.xyz;
vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
${hasSplat ? 'vTerrainUv = uv;' : ''}`,
      );

    const cutoutUniformDecl = hasCutout
      ? `
uniform sampler2D uTileMask;
uniform vec2 uMaskMin;
uniform float uOriginLon;
uniform float uMPerLon;
`
      : '';

    const cutoutMainCode = hasCutout
      ? `
  float cLon = uOriginLon + vTerrainWorldPos.x / uMPerLon;
  float cLat = clamp(uOriginLat - vTerrainWorldPos.z / uMPerLat, -80.0, 80.0);
  float cTx = floor(((cLon + 180.0) / 360.0) * 4096.0);
  float cLatRad = cLat * 0.017453292519943295;
  float cTy = floor((1.0 - log(tan(cLatRad) + 1.0 / cos(cLatRad)) / 3.141592653589793) * 2048.0);
  vec2 cUv = (vec2(cTx, cTy) - uMaskMin + vec2(0.5)) / ${options.cutout!.maskSize.toFixed(1)};
  if (cUv.x >= 0.0 && cUv.x <= 1.0 && cUv.y >= 0.0 && cUv.y <= 1.0) {
    if (texture2D(uTileMask, cUv).r > 0.5) discard;
  }
`
      : '';

    const splatSampleCode = hasSplat
      ? `
  vec4 tSplat = texture2D(uSplatMap, vTerrainUv);
  float tForestW = smoothstep(0.08, 0.72, tSplat.r);
  float tUrbanW = smoothstep(0.10, 0.70, tSplat.g);
  float tIndW = smoothstep(0.10, 0.70, tSplat.b);
  float tWaterW = smoothstep(0.18, 0.62, tSplat.a);
`
      : `
  float tForestW = 0.0;
  float tUrbanW = 0.0;
  float tIndW = 0.0;
  float tWaterW = 0.0;
`;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uValleyCol;
uniform vec3 uFieldACol;
uniform vec3 uFieldBCol;
uniform vec3 uUplandCol;
uniform vec3 uMountainCol;
uniform vec3 uForestACol;
uniform vec3 uForestBCol;
uniform vec3 uUrbanCol;
uniform vec3 uIndCol;
uniform vec3 uSlopeRockCol;
uniform vec3 uCliffRockCol;
uniform vec3 uWaterCol;
uniform vec3 uSnowCol;
uniform float uSnowLineM;
uniform float uOriginLat;
uniform float uMPerLat;
${hasSplat ? 'uniform sampler2D uSplatMap;\nvarying vec2 vTerrainUv;' : ''}
varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;
${cutoutUniformDecl}
${SHARED_TERRAIN_GLSL_HELPERS}`,
      )
      .replace(
        'void main() {',
        `void main() {
${cutoutMainCode}
${splatSampleCode}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float tElev = vTerrainWorldPos.y;
  float tElevT = clamp((tElev - 160.0) / 1080.0, 0.0, 1.0);
  float tSlope = 1.0 - clamp(normalize(vTerrainWorldNormal).y, 0.0, 1.0);
  float tMacroNoise = tFbm(vTerrainWorldPos.xz * 0.00055);
  float tDetailNoise = tNoise(vTerrainWorldPos.xz * 0.0024);
  float tPatch = tFieldPatch(vTerrainWorldPos.xz);
  float tLatDeg = clamp(uOriginLat - vTerrainWorldPos.z / uMPerLat, -80.0, 80.0);
  // Climate belt gradient: cooler lush greens in higher latitudes, warmer golden-ochre tones further south
  float tLatWarm = clamp((48.0 - abs(tLatDeg)) / 22.0, -0.35, 1.0);

  // 1. Base countryside heatmap: smooth elevation + latitude climate + abstract agricultural field patchwork
  vec3 tFieldCol = mix(uFieldACol, uFieldBCol, smoothstep(0.28, 0.76, tPatch));
  vec3 tBaseCol = mix(uValleyCol, tFieldCol, smoothstep(0.02, 0.24, tElevT));
  tBaseCol = mix(tBaseCol, uUplandCol, smoothstep(0.26, 0.62, tElevT));
  tBaseCol = mix(tBaseCol, uMountainCol, smoothstep(0.62, 0.96, tElevT));
  vec3 tWarmTint = vec3(1.06, 1.00, 0.88);
  vec3 tCoolTint = vec3(0.93, 1.04, 0.95);
  tBaseCol *= mix(tCoolTint, tWarmTint, clamp(tLatWarm * 0.55 + 0.35, 0.0, 1.0));
  tBaseCol *= 0.94 + tMacroNoise * 0.12;

  // 2. Draped semantic landcover (forests, residential, industrial)
  vec3 tForestCol = mix(uForestACol, uForestBCol, smoothstep(0.25, 0.75, tMacroNoise * 0.75 + tDetailNoise * 0.25));
  vec3 tLandCol = mix(tBaseCol, tForestCol, tForestW * 0.94);

  vec3 tTownCol = uUrbanCol * (0.94 + tDetailNoise * 0.11);
  vec3 tIndustrialCol = uIndCol * (0.95 + tDetailNoise * 0.09);
  tLandCol = mix(tLandCol, tTownCol, tUrbanW * 0.90);
  tLandCol = mix(tLandCol, tIndustrialCol, tIndW * 0.92);

  // 3. Steep slopes & rocky cliffs
  float tRockW = smoothstep(0.035, 0.13, tSlope);
  float tCliffW = smoothstep(0.12, 0.26, tSlope);
  tLandCol = mix(tLandCol, uSlopeRockCol, tRockW * 0.72 * (1.0 - tUrbanW * 0.6));
  tLandCol = mix(tLandCol, uCliffRockCol, tCliffW * 0.75);

  // 4. Seasonal snowline (alpine peaks in spring/autumn, full snow blanket in winter except steep cliffs)
  float tSnowNoise = (tMacroNoise - 0.5) * 90.0;
  float tSnowW = smoothstep(uSnowLineM - 70.0, uSnowLineM + 140.0, tElev + tSnowNoise);
  tSnowW *= (1.0 - smoothstep(0.11, 0.24, tSlope) * 0.82);
  // Forests stay dark conifer-green with subtle snow dusting on crowns in winter
  float tSnowStrength = mix(0.88, 0.28, tForestW) * mix(1.0, 0.45, max(tUrbanW, tIndW));
  tLandCol = mix(tLandCol, uSnowCol, tSnowW * tSnowStrength);

  // 5. Water bodies, rivers & open sea:
  //    - On streamed z=12 tiles (hasSplat), trust authoritative MVT vector water polygons (plus deep bathymetry < -0.4 m)
  //      so flat 0 m coastal desert never turns into water while ocean/rivers follow exact OSM coastlines.
  //    - On distant base terrain (outside streamed z=12 radius), color sea-level horizon (<= 0.5 m) as ocean.
  float tSeaW = ${hasSplat ? '1.0 - smoothstep(-1.0, -0.4, tElev)' : '1.0 - smoothstep(0.05, 0.55, tElev)'};
  float tFinalWaterW = max(tWaterW, tSeaW * (1.0 - tUrbanW * 0.85));
  vec3 tWaterFinal = uWaterCol * (0.95 + tDetailNoise * 0.08);
  diffuseColor.rgb = mix(tLandCol, tWaterFinal, tFinalWaterW);`,
      )
      .replace(
        '#include <specularmap_fragment>',
        `#include <specularmap_fragment>
  // Only water surfaces catch specular sun sheen; land stays velvet-matte
  specularStrength = smoothstep(0.28, 0.75, tFinalWaterW) * 0.85;`,
      );
  };

  mat.customProgramCacheKey = () =>
    `cz-smooth-terrain-v2-${hasSplat ? 'splat' : 'base'}-${hasCutout ? 'cutout' : 'full'}`;

  return mat;
}
