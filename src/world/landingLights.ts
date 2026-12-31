import * as THREE from 'three';
import type { TerrainQuery } from '../physics/terrainQuery';

const VOL_CONE_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying float vAxial;

  void main() {
    // Open cone oriented along -Z: uv.y = 1 at apex (near jet), 0 at far tip
    vAxial = clamp(1.0 - uv.y, 0.0, 1.0);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
    #include <logdepthbuf_vertex>
  }
`;

const VOL_CONE_FRAGMENT = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform float uIntensity;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying float vAxial;

  void main() {
    #include <logdepthbuf_fragment>
    if (uIntensity <= 0.004) discard;
    // Smooth Fresnel edge softening eliminates any hard cone silhouette
    float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
    float fresnel = pow(ndotv, 2.2);
    // Soft fade-in right outside the lamp lens + smooth axial dissipation forward
    float nearFade = smoothstep(0.0, 0.08, vAxial);
    float farFade = pow(max(0.0, 1.0 - vAxial), 1.85);
    float alpha = fresnel * nearFade * farFade * uIntensity;
    if (alpha <= 0.002) discard;
    vec3 col = mix(vec3(1.0, 0.96, 0.86), vec3(0.86, 0.93, 1.0), vAxial * 0.45);
    gl_FragColor = vec4(col * alpha, alpha);
  }
`;

const GROUND_POOL_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

const GROUND_POOL_FRAGMENT = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    #include <logdepthbuf_fragment>
    if (uIntensity <= 0.004) discard;
    // Tapered forward beam pool on runway/terrain: narrow near nose (vUv.y = 0), wide ahead (vUv.y = 1)
    float y = vUv.y;
    float halfW = mix(0.10, 0.48, pow(y, 0.82));
    float dx = abs(vUv.x - 0.5) / max(0.01, halfW);
    float lateral = exp(-dx * dx * 2.6) * (1.0 - smoothstep(0.45, 1.0, dx));
    float axial = smoothstep(0.0, 0.14, y) * pow(max(0.0, 1.0 - y), 1.45);
    float alpha = lateral * axial * uIntensity;
    if (alpha <= 0.002) discard;
    vec3 col = mix(vec3(1.0, 0.97, 0.88), vec3(0.95, 0.90, 0.76), y * 0.5);
    gl_FragColor = vec4(col * alpha, alpha);
  }
`;

/**
 * Automatic night / low-visibility fighter landing & taxi light system:
 * 1. Real 3D SpotLight illuminating runways, buildings & objects ahead of the jet.
 * 2. Soft additive ground beam pool draped on the surface ahead (fades smoothly with AGL).
 * 3. Pair of Fresnel-feathered volumetric scatter cones projecting forward (stronger in night & fog).
 */
export class LandingLightsSystem {
  readonly group = new THREE.Group();

  private readonly spotLight: THREE.SpotLight;
  private readonly spotTarget = new THREE.Object3D();
  private readonly groundPool: THREE.Mesh;
  private readonly groundMat: THREE.ShaderMaterial;
  private readonly conePair = new THREE.Group();
  private readonly coneMat: THREE.ShaderMaterial;

  private readonly fwd = new THREE.Vector3();
  private readonly flatFwd = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor() {
    // 1. Real 3D SpotLight
    this.spotLight = new THREE.SpotLight('#fff6de', 0, 520, Math.PI * 0.24, 0.65, 1.4);
    this.spotLight.castShadow = false;
    this.spotLight.target = this.spotTarget;
    this.group.add(this.spotLight, this.spotTarget);

    // 2. Soft additive ground beam pool
    const poolGeom = new THREE.PlaneGeometry(1, 1);
    poolGeom.rotateX(-Math.PI / 2);
    // Shift so plane starts at z=0 and extends forward along -Z
    poolGeom.translate(0, 0, -0.5);
    this.groundMat = new THREE.ShaderMaterial({
      uniforms: { uIntensity: { value: 0 } },
      vertexShader: GROUND_POOL_VERTEX,
      fragmentShader: GROUND_POOL_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -14,
      polygonOffsetUnits: -14,
    });
    this.groundPool = new THREE.Mesh(poolGeom, this.groundMat);
    this.groundPool.renderOrder = 12;
    this.groundPool.frustumCulled = false;
    this.group.add(this.groundPool);

    // 3. Pair of soft Fresnel volumetric light-scatter cones
    const coneLen = 135;
    const coneRadius = 15;
    const coneGeom = new THREE.ConeGeometry(coneRadius, coneLen, 20, 1, true);
    // Orient apex at origin extending forward along -Z
    coneGeom.translate(0, -coneLen * 0.5, 0);
    coneGeom.rotateX(Math.PI / 2);

    this.coneMat = new THREE.ShaderMaterial({
      uniforms: { uIntensity: { value: 0 } },
      vertexShader: VOL_CONE_VERTEX,
      fragmentShader: VOL_CONE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const leftCone = new THREE.Mesh(coneGeom, this.coneMat);
    leftCone.position.set(-1.6, -0.7, -3.2);
    leftCone.rotation.x = -0.05;
    leftCone.rotation.y = 0.03;

    const rightCone = new THREE.Mesh(coneGeom, this.coneMat);
    rightCone.position.set(1.6, -0.7, -3.2);
    rightCone.rotation.x = -0.05;
    rightCone.rotation.y = -0.03;

    this.conePair.add(leftCone, rightCone);
    this.conePair.renderOrder = 13;
    this.group.add(this.conePair);
    this.group.visible = false;
  }

  update(
    acPos: THREE.Vector3,
    acQuat: THREE.Quaternion,
    aglM: number,
    nightFactor: number,
    fogDensity: number,
    gearDown: boolean,
    terrain: TerrainQuery,
  ): void {
    // Automatically active after dusk/night (full strength on ground or with gear down / low approach)
    const activeFactor = nightFactor * (gearDown || aglM < 450 ? 1.0 : 0.45);
    const active = activeFactor > 0.03;
    this.group.visible = active;
    if (!active) return;

    this.fwd.set(0, 0, -1).applyQuaternion(acQuat).normalize();
    this.right.set(1, 0, 0).applyQuaternion(acQuat).normalize();
    this.up.set(0, 1, 0).applyQuaternion(acQuat).normalize();

    // 1. Real 3D SpotLight positioned under the nose
    this.spotLight.position.copy(acPos).addScaledVector(this.fwd, 3.5).addScaledVector(this.up, -0.9);
    this.spotTarget.position
      .copy(this.spotLight.position)
      .addScaledVector(this.fwd, 140)
      .addScaledVector(this.up, -12);
    const spotAglFade = Math.max(0, 1 - aglM / 220);
    this.spotLight.intensity = activeFactor * (4.5 + spotAglFade * 7.5);

    // 2. Volumetric Fresnel cones (stronger in night + fog/haze)
    this.conePair.position.copy(acPos);
    this.conePair.quaternion.copy(acQuat);
    const fogBoost = Math.min(2.2, 1.0 + fogDensity * 5500);
    this.coneMat.uniforms.uIntensity.value = activeFactor * 0.16 * fogBoost;

    // 3. Soft additive ground light pool projected on the surface ahead of the aircraft
    const poolFade = Math.max(0, 1 - aglM / 180);
    if (poolFade > 0.01) {
      this.groundPool.visible = true;
      this.flatFwd.set(this.fwd.x, 0, this.fwd.z);
      if (this.flatFwd.lengthSq() < 1e-4) this.flatFwd.set(0, 0, -1);
      else this.flatFwd.normalize();

      const leadOffset = 6 + aglM * 1.15;
      const gx = acPos.x + this.flatFwd.x * leadOffset;
      const gz = acPos.z + this.flatFwd.z * leadOffset;
      const gy = terrain.sample(gx, gz).heightM + 0.45;
      this.groundPool.position.set(gx, gy, gz);
      this.groundPool.rotation.set(0, Math.atan2(-this.flatFwd.x, -this.flatFwd.z), 0);

      const beamLen = 190 + aglM * 1.8;
      const beamWid = 52 + aglM * 0.85;
      this.groundPool.scale.set(beamWid, 1, beamLen);
      this.groundMat.uniforms.uIntensity.value = activeFactor * poolFade * 0.48;
    } else {
      this.groundPool.visible = false;
    }
  }
}
