import * as THREE from 'three';
import { DEG_TO_RAD, KT_TO_MPS } from '../physics/atmosphere';
import { computeSolarAndSidereal, type SolarPosition } from './celestialSky';
import { metarToPreset, type ParsedMetar } from './metar';

export interface WeatherPreset {
  level: number;
  name: string;
  baseWindKt: number;
  gustKt: number;
  turbulence: number; // 0..1
  visibilityM: number;
  cloudDensity: number; // 0..1
  cloudBaseM: number;
  cloudDarkness: number; // 0 = bright white, 1 = storm dark grey
  rainIntensity: number; // 0..1
  lightningRate: number; // flashes per minute
}

export const WEATHER_PRESETS: WeatherPreset[] = [
  { level: 0, name: '0 — CAVOK', baseWindKt: 2, gustKt: 0, turbulence: 0.0, visibilityM: 55000, cloudDensity: 0.0, cloudBaseM: 2200, cloudDarkness: 0.0, rainIntensity: 0, lightningRate: 0 },
  { level: 1, name: '1 — Jasno, vánek', baseWindKt: 5, gustKt: 1, turbulence: 0.04, visibilityM: 38000, cloudDensity: 0.14, cloudBaseM: 2000, cloudDarkness: 0.05, rainIntensity: 0, lightningRate: 0 },
  { level: 2, name: '2 — Polojasno', baseWindKt: 8, gustKt: 3, turbulence: 0.10, visibilityM: 28000, cloudDensity: 0.30, cloudBaseM: 1750, cloudDarkness: 0.12, rainIntensity: 0, lightningRate: 0 },
  { level: 3, name: '3 — Oblačno', baseWindKt: 12, gustKt: 4, turbulence: 0.18, visibilityM: 19000, cloudDensity: 0.50, cloudBaseM: 1450, cloudDarkness: 0.24, rainIntensity: 0, lightningRate: 0 },
  { level: 4, name: '4 — Větrno', baseWindKt: 16, gustKt: 6, turbulence: 0.28, visibilityM: 14000, cloudDensity: 0.65, cloudBaseM: 1200, cloudDarkness: 0.36, rainIntensity: 0, lightningRate: 0 },
  { level: 5, name: '5 — Zataženo, silný vítr', baseWindKt: 20, gustKt: 8, turbulence: 0.40, visibilityM: 9500, cloudDensity: 0.80, cloudBaseM: 980, cloudDarkness: 0.52, rainIntensity: 0.1, lightningRate: 0 },
  { level: 6, name: '6 — Přeháňky', baseWindKt: 24, gustKt: 10, turbulence: 0.52, visibilityM: 6000, cloudDensity: 0.88, cloudBaseM: 820, cloudDarkness: 0.65, rainIntensity: 0.4, lightningRate: 0 },
  { level: 7, name: '7 — Hustý déšť', baseWindKt: 29, gustKt: 13, turbulence: 0.66, visibilityM: 3600, cloudDensity: 0.94, cloudBaseM: 680, cloudDarkness: 0.76, rainIntensity: 0.72, lightningRate: 0.5 },
  { level: 8, name: '8 — Bouřka', baseWindKt: 35, gustKt: 16, turbulence: 0.82, visibilityM: 2300, cloudDensity: 1.0, cloudBaseM: 580, cloudDarkness: 0.86, rainIntensity: 0.9, lightningRate: 4.0 },
  { level: 9, name: '9 — Pekelná bouře', baseWindKt: 42, gustKt: 20, turbulence: 1.0, visibilityM: 1450, cloudDensity: 1.0, cloudBaseM: 480, cloudDarkness: 0.95, rainIntensity: 1.0, lightningRate: 11.0 },
];

export interface WeatherState {
  level: number;
  /** Meteorological wind FROM direction (degrees true: 270 = blowing from West to East) */
  windFromDeg: number;
  /** Time of day in hours [0..24) */
  timeHours: number;
  /** Time progression speed: 0 = paused, 1 = realtime, 60 = 1 min/sec */
  timeScale: number;
  /** User-configurable maximum visibility ceiling in km (especially for CAVOK / clear skies, 15..140 km) */
  maxVisibilityKm: number;
  /** Barometric QNH pressure (hPa) */
  qnhHpa: number;
  /** Active live METAR report if synced */
  liveMetar: ParsedMetar | null;
}

export interface WindSample {
  x: number;
  y: number;
  z: number;
  speedKt: number;
  fromDeg: number;
}

const CLOUD_LAYER_COUNT = 6;

const VOL_CLOUD_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform vec3 uCamPos;
  varying vec3 vWorldPos;
  varying float vHorizDist;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec2 dHoriz = wp.xz - uCamPos.xz;
    // Gentle Earth curvature drop so distant clouds curve naturally into the horizon
    wp.y -= dot(dHoriz, dHoriz) / 12742000.0;
    vWorldPos = wp.xyz;
    vHorizDist = length(dHoriz);
    gl_Position = projectionMatrix * viewMatrix * wp;
    #include <logdepthbuf_vertex>
  }
`;

const VOL_CLOUD_FRAGMENT = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uTopColor;
  uniform vec3 uBottomColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform vec2 uWindOffset;
  uniform float uCoverage;
  uniform float uSliceFrac;
  uniform float uTwilight;
  uniform float uStormDark;

  varying vec3 vWorldPos;
  varying float vHorizDist;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm4(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.03 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  float fbm2(vec2 p) {
    float v = 0.5 * vnoise(p);
    p = mat2(0.80, -0.60, 0.60, 0.80) * p * 2.12 + vec2(9.3, 13.7);
    v += 0.25 * vnoise(p);
    return v;
  }

  float sampleCloudDensity(vec2 worldXZ, float sliceFrac) {
    vec2 p = (worldXZ + uWindOffset) * 0.000145;
    float baseShape = fbm4(p);
    float detail = fbm2(p * 3.4 + vec2(sliceFrac * 2.3, -sliceFrac * 1.7));

    // Cumulus vertical profile: broad flat base (0.1..0.4), tapering into billowy tops (0.7..1.0)
    float baseRamp = smoothstep(0.0, 0.16, sliceFrac + 0.06);
    float topTaper = 1.0 - smoothstep(0.42, 1.0, sliceFrac) * 0.32;
    float shaped = (baseShape * 0.80 + detail * 0.28 - 0.12) * baseRamp * topTaper;

    // Coverage threshold (0 = CAVOK, 1 = overcast/storm)
    float threshold = mix(0.80, 0.22, clamp(uCoverage, 0.0, 1.0));
    float softness = mix(0.14, 0.24, uCoverage);
    return smoothstep(threshold, threshold + softness, shaped);
  }

  void main() {
    #include <logdepthbuf_fragment>
    if (uCoverage <= 0.008) discard;
    // Radial edge fade at outer horizon of the 420 km cloud sheet
    float radialFade = 1.0 - smoothstep(140000.0, 205000.0, vHorizDist);
    if (radialFade <= 0.004) discard;

    // Smooth proximity fade when flying through a slice (eliminates sharp planar slicing)
    float camSliceFade = smoothstep(14.0, 115.0, abs(vWorldPos.y - uCamPos.y));
    if (camSliceFade <= 0.004) discard;

    float d = sampleCloudDensity(vWorldPos.xz, uSliceFrac);
    if (d <= 0.01) discard;

    // 1-step directional sun self-shadowing sample
    float sunSample = sampleCloudDensity(vWorldPos.xz + uSunDir.xz * 480.0, min(1.0, uSliceFrac + 0.22));
    float lit = clamp(1.0 - sunSample * 0.68, 0.22, 1.0);
    // Darker bases vs bright sunlit tops
    float heightLight = mix(0.62, 1.08, smoothstep(0.0, 0.85, uSliceFrac));
    float shade = clamp(lit * heightLight, 0.18, 1.0);

    vec3 col = mix(uBottomColor, uTopColor, shade);

    // Henyey-Greenstein forward scatter "silver lining" on thin cloud edges against the sun
    vec3 viewDir = normalize(vWorldPos - uCamPos);
    float sunAlign = max(0.0, dot(viewDir, normalize(uSunDir)));
    float silverLining = pow(sunAlign, 7.0) * (1.0 - d * 0.55) * (0.48 + 0.45 * uTwilight) * (1.0 - uStormDark * 0.65);
    col += uSunColor * silverLining;

    // Match scene exponential squared fog cleanly into the horizon
    float dist = length(vWorldPos - uCamPos);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist * 0.78);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.94));

    float layerAlpha = d * radialFade * camSliceFade * mix(0.42, 0.62, uCoverage);
    gl_FragColor = vec4(col, clamp(layerAlpha, 0.0, 0.88));
  }
`;

const CIRRUS_FRAGMENT = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uCirrusColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform vec2 uWindOffset;
  uniform float uCoverage;
  uniform float uTwilight;

  varying vec3 vWorldPos;
  varying float vHorizDist;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float stretchedFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = mat2(0.92, -0.39, 0.39, 0.92) * p * vec2(2.35, 1.85) + vec2(11.4, 27.3);
      a *= 0.48;
    }
    return v;
  }

  void main() {
    #include <logdepthbuf_fragment>
    float radialFade = 1.0 - smoothstep(135000.0, 205000.0, vHorizDist);
    float camFade = smoothstep(30.0, 220.0, abs(vWorldPos.y - uCamPos.y));
    if (radialFade * camFade <= 0.004) discard;

    // Wind-stretched fibrous high-altitude cirrus wisps
    vec2 wp = (vWorldPos.xz + uWindOffset * 1.45) * 0.000048;
    vec2 stretched = vec2(wp.x * 2.6 + wp.y * 0.75, wp.y * 0.55 - wp.x * 0.25);
    float n1 = stretchedFbm(stretched);
    float n2 = stretchedFbm(stretched * 2.1 + vec2(4.2, -7.8));
    float wisp = smoothstep(0.54, 0.84, n1 * 0.72 + n2 * 0.36);
    float alpha = wisp * radialFade * camFade * mix(0.20, 0.36, uCoverage);
    if (alpha <= 0.006) discard;

    vec3 viewDir = normalize(vWorldPos - uCamPos);
    float sunGlow = pow(max(0.0, dot(viewDir, normalize(uSunDir))), 5.0);
    vec3 col = mix(uCirrusColor, uSunColor, clamp(uTwilight * 0.55 + sunGlow * 0.45, 0.0, 0.85));

    float dist = length(vWorldPos - uCamPos);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist * 0.55);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.88));
    gl_FragColor = vec4(col, alpha);
  }
`;

// Pre-allocated static sky palette constants (zero per-frame GC allocations)
const C_DAY_ZENITH = new THREE.Color('#2a6eb5');
const C_DAY_HORIZON = new THREE.Color('#cde3f5');
const C_DUSK_ZENITH = new THREE.Color('#2b3563');
const C_DUSK_HORIZON = new THREE.Color('#e68f5c');
const C_NIGHT_ZENITH = new THREE.Color('#070d1a');
const C_NIGHT_HORIZON = new THREE.Color('#131f33');
const C_STORM_SKY = new THREE.Color('#323c47');
const C_STORM_NIGHT = new THREE.Color('#0b1018');
const C_LIGHTNING_H = new THREE.Color('#dceaff');
const C_LIGHTNING_Z = new THREE.Color('#9ec4f5');
const C_SUN_DAY = new THREE.Color('#fff6e3');
const C_SUN_TWILIGHT = new THREE.Color('#ff9d57');
const C_GROUND_NIGHT = new THREE.Color('#141c24');
const C_GROUND_DAY = new THREE.Color('#5a6b48');

export class WeatherSystem {
  readonly state: WeatherState = {
    level: 0,
    windFromDeg: 250,
    timeHours: 14.5,
    timeScale: 1,
    maxVisibilityKm: 55,
    qnhHpa: 1013,
    liveMetar: null,
  };

  private metarOverride: WeatherPreset | null = null;
  private simTime = 0;
  private lightningFlash = 0;
  private nextLightningIn = 3;
  private readonly dayOfYear: number;
  private readonly declRad: number;
  private currentSolar: SolarPosition;
  private lastShadowR = 0;

  // Caching flags so sky vertex colors & clouds don't re-upload 60x/sec unnecessarily
  private skyDirty = true;
  private lastSkyHour = -999;
  private lastSkyDark = -1;
  private lastSkyFlash = -1;
  private currentNightFactor = 0;

  private readonly scene: THREE.Scene;
  private readonly fog: THREE.FogExp2;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly skyGeo: THREE.SphereGeometry;
  private readonly skyRadius: number;

  private readonly cloudLayers: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; sliceFrac: number }[] = [];
  private readonly cirrusMesh: THREE.Mesh;
  private readonly cirrusMat: THREE.ShaderMaterial;
  private readonly sortedCloudMeshes: THREE.Mesh[] = [];
  private readonly cloudUniformCamPos = new THREE.Vector3();
  private readonly cloudUniformSunDir = new THREE.Vector3(0.4, 0.7, 0.5);
  private readonly cloudUniformSunCol = new THREE.Color('#fff5e0');
  private readonly cloudUniformTopCol = new THREE.Color('#ffffff');
  private readonly cloudUniformBotCol = new THREE.Color('#b8c6d6');
  private readonly cloudUniformCirrusCol = new THREE.Color('#eef5fc');
  private readonly cloudUniformFogCol = new THREE.Color('#cde3f5');
  private readonly cloudUniformWind = new THREE.Vector2();

  private readonly rainLines: THREE.LineSegments;
  private readonly rainMat: THREE.LineBasicMaterial;
  private readonly rainPos: Float32Array;
  private readonly rainDrops: { x: number; y: number; z: number; speed: number }[] = [];

  private readonly cHorizon = new THREE.Color();
  private readonly cZenith = new THREE.Color();
  private readonly cSun = new THREE.Color();
  private readonly cGroundHemi = new THREE.Color();
  private readonly cTmp = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    fog: THREE.FogExp2,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    skyGeo: THREE.SphereGeometry,
    skyRadius: number,
  ) {
    this.scene = scene;
    this.fog = fog;
    this.sunLight = sunLight;
    this.hemiLight = hemiLight;
    this.skyGeo = skyGeo;
    this.skyRadius = skyRadius;

    // Compute solar declination once at startup (avoids allocating Date every frame)
    const now = new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 0);
    this.dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / 86400000);
    this.declRad = 23.44 * DEG_TO_RAD * Math.sin(((2 * Math.PI) / 365) * (this.dayOfYear - 81));
    this.currentSolar = computeSolarAndSidereal(this.state.timeHours, this.dayOfYear, this.declRad);

    // 1. 6-layer procedural volumetric FBM Cumulus/Stratocumulus deck (420×420 km horizontal curved planes)
    const cloudPlaneGeo = new THREE.PlaneGeometry(420000, 420000, 24, 24);
    cloudPlaneGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < CLOUD_LAYER_COUNT; i++) {
      const sliceFrac = i / (CLOUD_LAYER_COUNT - 1);
      const mat = new THREE.ShaderMaterial({
        vertexShader: VOL_CLOUD_VERTEX,
        fragmentShader: VOL_CLOUD_FRAGMENT,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uCamPos: { value: this.cloudUniformCamPos },
          uSunDir: { value: this.cloudUniformSunDir },
          uSunColor: { value: this.cloudUniformSunCol },
          uTopColor: { value: this.cloudUniformTopCol },
          uBottomColor: { value: this.cloudUniformBotCol },
          uFogColor: { value: this.cloudUniformFogCol },
          uFogDensity: { value: 0.000024 },
          uWindOffset: { value: this.cloudUniformWind },
          uCoverage: { value: 0.3 },
          uSliceFrac: { value: sliceFrac },
          uTwilight: { value: 0.0 },
          uStormDark: { value: 0.0 },
        },
      });
      const mesh = new THREE.Mesh(cloudPlaneGeo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2 + i;
      this.scene.add(mesh);
      this.cloudLayers.push({ mesh, mat, sliceFrac });
      this.sortedCloudMeshes.push(mesh);
    }

    // 2. High-altitude stretched-FBM Cirrus layer at ~9600 m (FL315)
    this.cirrusMat = new THREE.ShaderMaterial({
      vertexShader: VOL_CLOUD_VERTEX,
      fragmentShader: CIRRUS_FRAGMENT,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uCamPos: { value: this.cloudUniformCamPos },
        uSunDir: { value: this.cloudUniformSunDir },
        uSunColor: { value: this.cloudUniformSunCol },
        uCirrusColor: { value: this.cloudUniformCirrusCol },
        uFogColor: { value: this.cloudUniformFogCol },
        uFogDensity: { value: 0.000024 },
        uWindOffset: { value: this.cloudUniformWind },
        uCoverage: { value: 0.3 },
        uTwilight: { value: 0.0 },
      },
    });
    this.cirrusMesh = new THREE.Mesh(cloudPlaneGeo, this.cirrusMat);
    this.cirrusMesh.frustumCulled = false;
    this.cirrusMesh.renderOrder = 2;
    this.scene.add(this.cirrusMesh);
    this.sortedCloudMeshes.push(this.cirrusMesh);

    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // 2. 3D rain streaks around cockpit camera
    const dropCount = 380;
    this.rainPos = new Float32Array(dropCount * 6);
    for (let i = 0; i < dropCount; i++) {
      this.rainDrops.push({
        x: (rand() - 0.5) * 52,
        y: (rand() - 0.5) * 30,
        z: (rand() - 0.5) * 52,
        speed: 14 + rand() * 10,
      });
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: '#cfe3f5',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    this.applyAtmosphereVisuals(new THREE.Vector3(0, 400, 0), new THREE.Vector3(), 0.016);
  }

  get preset(): WeatherPreset {
    if (this.metarOverride) return this.metarOverride;
    return WEATHER_PRESETS[Math.max(0, Math.min(9, Math.round(this.state.level)))];
  }

  /** Effective meteorological visibility in meters, honoring user's CAVOK / max visibility cap */
  getEffectiveVisibilityM(): number {
    const p = this.preset;
    const capM = this.state.maxVisibilityKm * 1000;
    if (!this.metarOverride && this.state.level === 0) {
      return capM;
    }
    if (this.metarOverride && (this.state.liveMetar?.raw.includes('CAVOK') || (this.state.liveMetar?.visibilityM ?? 0) >= 9999)) {
      return capM;
    }
    return Math.min(p.visibilityM, capM);
  }

  /** Recommended camera.far (m) matched to visibility so GPU frustum culling skips invisible chunks */
  getRecommendedFarM(): number {
    const effVis = this.getEffectiveVisibilityM();
    return Math.min(220000, Math.max(24000, effVis * 2.15));
  }

  /** Smooth 0 (day) .. 1 (full night) factor for street lamps & vehicle headlights */
  getNightFactor(): number {
    return this.currentNightFactor;
  }

  getFogDensity(): number {
    return this.fog.density;
  }

  getSolarPosition(): SolarPosition {
    return this.currentSolar;
  }

  getSimTimeSec(): number {
    return this.simTime;
  }

  setLevel(level: number): void {
    this.metarOverride = null;
    this.state.liveMetar = null;
    this.state.qnhHpa = 1013;
    this.state.level = Math.max(0, Math.min(9, Math.round(level)));
    this.skyDirty = true;
  }

  setMaxVisibilityKm(km: number): void {
    this.state.maxVisibilityKm = Math.max(15, Math.min(140, Math.round(km)));
    this.skyDirty = true;
  }

  applyLiveMetar(metar: ParsedMetar, pragueTimeHours: number): void {
    this.metarOverride = metarToPreset(metar, 364);
    this.state.liveMetar = metar;
    this.state.level = metar.estimatedLevel;
    this.state.windFromDeg = metar.windFromDeg;
    this.state.qnhHpa = metar.qnhHpa;
    this.state.timeHours = ((pragueTimeHours % 24) + 24) % 24;
    this.state.timeScale = 1;
    this.skyDirty = true;
  }

  setWindFromDeg(deg: number): void {
    this.state.windFromDeg = ((deg % 360) + 360) % 360;
  }

  setTimeHours(hours: number): void {
    this.state.timeHours = ((hours % 24) + 24) % 24;
    this.skyDirty = true;
  }

  sampleWind(_x: number, _y: number, _z: number, _aglM: number): WindSample {
    // Arcade F-15 SE2 feel: weather is purely visual (clouds, rain, fog, lighting) with no wind/turbulence disturbing flight controls
    return { x: 0, y: 0, z: 0, speedKt: 0, fromDeg: 0 };
  }

  update(dt: number, cameraPos: THREE.Vector3, aircraftVel: THREE.Vector3): void {
    this.simTime += dt;
    if (this.state.timeScale > 0) {
      this.state.timeHours = (this.state.timeHours + (dt * this.state.timeScale) / 3600) % 24;
    }

    const p = this.preset;
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 5.2);
    if (p.lightningRate > 0) {
      this.nextLightningIn -= dt;
      if (this.nextLightningIn <= 0) {
        this.lightningFlash = 0.75 + Math.random() * 0.45;
        const meanInterval = 60 / p.lightningRate;
        this.nextLightningIn = meanInterval * (0.35 + Math.random() * 1.3);
      }
    } else {
      this.nextLightningIn = 3;
    }

    this.applyAtmosphereVisuals(cameraPos, aircraftVel, dt);
  }

  private applyAtmosphereVisuals(cameraPos: THREE.Vector3, aircraftVel: THREE.Vector3, dt: number): void {
    const p = this.preset;
    const h = this.state.timeHours;
    const stormDark = p.cloudDarkness;

    // Only recompute sky vertex colors & lighting when sun angle, weather, or lightning actually changed
    const needSkyUpdate =
      this.skyDirty ||
      Math.abs(h - this.lastSkyHour) > 0.004 ||
      Math.abs(stormDark - this.lastSkyDark) > 0.001 ||
      Math.abs(this.lightningFlash - this.lastSkyFlash) > 0.005;

    let dayFactor = 1;
    let twilightFactor = 0;

    if (needSkyUpdate) {
      this.skyDirty = false;
      this.lastSkyHour = h;
      this.lastSkyDark = stormDark;
      this.lastSkyFlash = this.lightningFlash;

      this.currentSolar = computeSolarAndSidereal(h, this.dayOfYear, this.declRad);
      const sunElev = this.currentSolar.elevRad;

      dayFactor = Math.max(0, Math.min(1, (sunElev + 0.06) / 0.36));
      twilightFactor = Math.max(0, 1 - Math.abs(sunElev - 0.04) / 0.22);
      // Street lights & car headlights fade in smoothly through dusk (+5° -> -4.5° sun elev)
      this.currentNightFactor = Math.max(0, Math.min(1, (0.09 - sunElev) / 0.17));

      this.cZenith.copy(C_NIGHT_ZENITH).lerp(C_DAY_ZENITH, dayFactor);
      this.cHorizon.copy(C_NIGHT_HORIZON).lerp(C_DAY_HORIZON, dayFactor);
      if (twilightFactor > 0) {
        this.cZenith.lerp(C_DUSK_ZENITH, twilightFactor * 0.55);
        this.cHorizon.lerp(C_DUSK_HORIZON, twilightFactor * 0.72);
      }

      this.cTmp.copy(C_STORM_NIGHT).lerp(C_STORM_SKY, 0.25 + 0.75 * dayFactor);
      this.cZenith.lerp(this.cTmp, stormDark * 0.88);
      this.cHorizon.lerp(this.cTmp, stormDark * 0.85);

      if (this.lightningFlash > 0.01) {
        this.cHorizon.lerp(C_LIGHTNING_H, Math.min(0.85, this.lightningFlash * 0.7));
        this.cZenith.lerp(C_LIGHTNING_Z, Math.min(0.8, this.lightningFlash * 0.55));
      }

      const pos = this.skyGeo.attributes.position;
      const colAttr = this.skyGeo.attributes.color as THREE.BufferAttribute;
      const arr = colAttr.array as Float32Array;
      for (let i = 0; i < pos.count; i++) {
        const t = Math.max(0, Math.min(1, pos.getY(i) / this.skyRadius));
        this.cTmp.copy(this.cHorizon).lerp(this.cZenith, Math.pow(t, 0.55));
        arr[i * 3] = this.cTmp.r;
        arr[i * 3 + 1] = this.cTmp.g;
        arr[i * 3 + 2] = this.cTmp.b;
      }
      colAttr.needsUpdate = true;

      this.scene.background = this.cHorizon;
      this.fog.color.copy(this.cHorizon);
      const effVisM = this.getEffectiveVisibilityM();
      this.fog.density = Math.max(0.000009, 2.35 / effVisM);

      if (this.currentSolar.dirY > -0.05) {
        this.cSun.copy(C_SUN_DAY).lerp(C_SUN_TWILIGHT, twilightFactor * 0.75);
        this.sunLight.color.copy(this.cSun);
        this.sunLight.intensity = (0.25 + 1.25 * dayFactor) * (1 - stormDark * 0.65) + this.lightningFlash * 2.2;
      } else {
        this.sunLight.color.set('#7fa2d6');
        this.sunLight.intensity = 0.22 * (1 - stormDark * 0.5) + this.lightningFlash * 2.6;
      }

      // Modulate ground shadow intensity smoothly by solar elevation (time of day) & cloud cover
      const elevShadow = Math.max(0, Math.min(1, (sunElev - 0.015) / 0.35));
      const weatherShadow = Math.max(0, 1 - stormDark * 0.88);
      const shadowStrength = elevShadow * weatherShadow;
      this.sunLight.castShadow = shadowStrength > 0.06;
      this.sunLight.shadow.intensity = Math.min(0.92, shadowStrength * 0.92);

      this.hemiLight.color.copy(this.cZenith).lerp(this.cHorizon, 0.5);
      this.cGroundHemi.copy(C_GROUND_NIGHT).lerp(C_GROUND_DAY, dayFactor * (1 - stormDark * 0.5));
      this.hemiLight.groundColor.copy(this.cGroundHemi);
      this.hemiLight.intensity = 0.22 + 0.65 * dayFactor * (1 - stormDark * 0.35) + this.lightningFlash * 1.1;

      const cloudBright = 0.96 - stormDark * 0.55;
      const nightDim = 0.20 + 0.80 * dayFactor;
      const cVal = Math.min(1, cloudBright * nightDim + this.lightningFlash * 0.5);
      this.cloudUniformTopCol.setRGB(
        cVal,
        cVal * (1 - twilightFactor * 0.14),
        cVal * (1 - twilightFactor * 0.26),
      );
      const bVal = cVal * (0.68 - stormDark * 0.18);
      this.cloudUniformBotCol.setRGB(
        bVal * (1 - twilightFactor * 0.06),
        bVal * (1 - twilightFactor * 0.10),
        Math.min(1, bVal * 1.06 * (1 - twilightFactor * 0.14)),
      );
      const cirVal = Math.min(1, (0.94 - stormDark * 0.30) * (0.24 + 0.76 * dayFactor) + this.lightningFlash * 0.25);
      this.cloudUniformCirrusCol.setRGB(
        cirVal,
        cirVal * (1 - twilightFactor * 0.12),
        cirVal * (1 - twilightFactor * 0.22),
      );
      if (this.currentSolar.dirY > -0.05) {
        this.cloudUniformSunCol.copy(this.cSun);
      } else {
        this.cloudUniformSunCol.set('#4c6b99');
      }
      this.cloudUniformFogCol.copy(this.cHorizon);

      for (const layer of this.cloudLayers) {
        layer.mat.uniforms.uFogDensity.value = this.fog.density;
        layer.mat.uniforms.uCoverage.value = p.cloudDensity;
        layer.mat.uniforms.uTwilight.value = twilightFactor;
        layer.mat.uniforms.uStormDark.value = stormDark;
      }
      this.cirrusMat.uniforms.uFogDensity.value = this.fog.density;
      this.cirrusMat.uniforms.uCoverage.value = Math.max(0.18, p.cloudDensity * 0.85);
      this.cirrusMat.uniforms.uTwilight.value = twilightFactor;
    }

    // Keep sunLight shadow frustum anchored around the aircraft (snapped to prevent shadow shimmer)
    const sol = this.currentSolar;
    const shadowR = Math.min(3400, Math.max(650, Math.round((cameraPos.y * 1.2 + 600) / 100) * 100));
    if (Math.abs(shadowR - this.lastShadowR) >= 200) {
      this.lastShadowR = shadowR;
      const sc = this.sunLight.shadow.camera;
      sc.left = -shadowR;
      sc.right = shadowR;
      sc.top = shadowR;
      sc.bottom = -shadowR;
      sc.updateProjectionMatrix();
    }
    const snap = Math.max(8, Math.round(shadowR / 96));
    const tx = Math.round(cameraPos.x / snap) * snap;
    const ty = Math.max(0, Math.round((cameraPos.y - 300) / 50) * 50);
    const tz = Math.round(cameraPos.z / snap) * snap;
    this.sunLight.target.position.set(tx, ty, tz);
    if (sol.dirY > -0.05) {
      const sDist = 5500;
      const sy = Math.max(0.11, sol.dirY);
      const hLen = Math.hypot(sol.dirX, sol.dirZ) || 1;
      const hScale = Math.sqrt(Math.max(0, 1 - sy * sy)) / hLen;
      this.sunLight.position.set(tx + sol.dirX * hScale * sDist, ty + sy * sDist, tz + sol.dirZ * hScale * sDist);
    } else {
      this.sunLight.position.set(tx - 2500, ty + 4500, tz - 3000);
    }

    // Update 6-layer procedural volumetric cloud deck + FL315 Cirrus plane
    this.cloudUniformCamPos.copy(cameraPos);
    if (sol.dirY > -0.05) {
      this.cloudUniformSunDir.set(sol.dirX, Math.max(0.05, sol.dirY), sol.dirZ).normalize();
    } else {
      this.cloudUniformSunDir.set(-0.35, 0.72, -0.58).normalize();
    }

    const fromRad = this.state.windFromDeg * DEG_TO_RAD;
    const cloudWindMps = Math.max(8, p.baseWindKt) * KT_TO_MPS;
    this.cloudUniformWind.set(
      Math.sin(fromRad) * cloudWindMps * this.simTime * 0.65,
      -Math.cos(fromRad) * cloudWindMps * this.simTime * 0.65,
    );

    const showClouds = p.cloudDensity > 0.01;
    const thicknessM = 700 + p.cloudDensity * 800; // 700–1500 m deck thickness by density
    for (let i = 0; i < this.cloudLayers.length; i++) {
      const layer = this.cloudLayers[i];
      layer.mesh.visible = showClouds;
      layer.mesh.position.set(cameraPos.x, p.cloudBaseM + layer.sliceFrac * thicknessM, cameraPos.z);
    }

    // High-altitude Cirrus sheet at ~9600 m (FL315)
    this.cirrusMesh.visible = true;
    this.cirrusMesh.position.set(cameraPos.x, 9600, cameraPos.z);

    // Sort transparent cloud slices + cirrus every frame from farthest to nearest by vertical distance to camera
    this.sortedCloudMeshes.sort(
      (a, b) => Math.abs(b.position.y - cameraPos.y) - Math.abs(a.position.y - cameraPos.y),
    );
    for (let i = 0; i < this.sortedCloudMeshes.length; i++) {
      this.sortedCloudMeshes[i].renderOrder = 2 + i;
    }

    // 3D Rain streaks around cockpit
    this.rainLines.visible = p.rainIntensity > 0.05;
    if (this.rainLines.visible) {
      this.rainMat.opacity = Math.min(0.65, p.rainIntensity * 0.55);
      const fromRad = this.state.windFromDeg * DEG_TO_RAD;
      const wMps = p.baseWindKt * KT_TO_MPS;
      const relVx = -Math.sin(fromRad) * wMps - aircraftVel.x * 0.35;
      const relVz = Math.cos(fromRad) * wMps - aircraftVel.z * 0.35;
      const activeCount = Math.floor(this.rainDrops.length * p.rainIntensity);

      for (let i = 0; i < this.rainDrops.length; i++) {
        const d = this.rainDrops[i];
        const o = i * 6;
        if (i >= activeCount) {
          this.rainPos[o] = this.rainPos[o + 3] = 0;
          this.rainPos[o + 1] = this.rainPos[o + 4] = -99999;
          this.rainPos[o + 2] = this.rainPos[o + 5] = 0;
          continue;
        }
        d.x += relVx * dt;
        d.y -= d.speed * dt;
        d.z += relVz * dt;

        if (d.x > 26) d.x -= 52;
        if (d.x < -26) d.x += 52;
        if (d.z > 26) d.z -= 52;
        if (d.z < -26) d.z += 52;
        if (d.y < -15) d.y += 30;
        if (d.y > 15) d.y -= 30;

        const wx = cameraPos.x + d.x;
        const wy = cameraPos.y + d.y;
        const wz = cameraPos.z + d.z;
        const streakT = 0.032;
        this.rainPos[o] = wx;
        this.rainPos[o + 1] = wy;
        this.rainPos[o + 2] = wz;
        this.rainPos[o + 3] = wx - relVx * streakT;
        this.rainPos[o + 4] = wy + d.speed * streakT;
        this.rainPos[o + 5] = wz - relVz * streakT;
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
