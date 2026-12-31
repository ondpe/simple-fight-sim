import * as THREE from 'three';
import { DEG_TO_RAD } from '../physics/atmosphere';
import type { TerrainQuery } from '../physics/terrainQuery';
import type { AirportData, MilitaryTargetData } from './types';

export interface TargetComplexHandle {
  group: THREE.Group;
  beaconPositions: [number, number, number][];
  update: (dt: number) => void;
  resnapToTerrain: () => void;
  markTargetDestroyed: (targetId: string) => void;
  resetTargets: () => void;
}

const matConcrete = new THREE.MeshLambertMaterial({ color: '#9c9588', flatShading: true });
const matSandBerm = new THREE.MeshLambertMaterial({ color: '#bfa882', flatShading: true });
const matMilitaryOlive = new THREE.MeshLambertMaterial({ color: '#5b6147', flatShading: true });
const matDesertTan = new THREE.MeshLambertMaterial({ color: '#a89673', flatShading: true });
const matDarkSteel = new THREE.MeshLambertMaterial({ color: '#454a52', flatShading: true });
const matLightSteel = new THREE.MeshLambertMaterial({ color: '#7c848e', flatShading: true });
const matWhiteTank = new THREE.MeshLambertMaterial({ color: '#d8d4c8', flatShading: true });
const matRadarWhite = new THREE.MeshLambertMaterial({ color: '#e2e4e8', flatShading: true });
const matMissileWhite = new THREE.MeshLambertMaterial({ color: '#e8e6de', flatShading: true });
const matFlareOrange = new THREE.MeshBasicMaterial({ color: '#ff7b24' });
const matCarrierHull = new THREE.MeshLambertMaterial({ color: '#58626e', flatShading: true });
const matCarrierDeck = new THREE.MeshLambertMaterial({ color: '#393e46', flatShading: true });

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  ry = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  parent.add(m);
  return m;
}

function addCyl(
  parent: THREE.Object3D,
  rTop: number,
  rBot: number,
  h: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  segs = 10,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function buildTargetComplex(t: MilitaryTargetData, spinners: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  g.rotation.y = -t.headingDeg * DEG_TO_RAD;

  switch (t.category) {
    case 'sam_site': {
      // Central radar pad + control van + spinning dish
      addCyl(g, 28, 32, 2.2, 0, 1.1, 0, matSandBerm, 12);
      addBox(g, 10, 4.5, 16, 0, 4.4, 0, matMilitaryOlive);
      const dishPivot = new THREE.Group();
      dishPivot.position.set(0, 9.2, 0);
      addBox(dishPivot, 11, 4.2, 1.4, 0, 0, 0, matRadarWhite);
      addCyl(dishPivot, 0.8, 1.0, 3.5, 0, -2.0, 0, matDarkSteel, 6);
      g.add(dishPivot);
      spinners.push(dishPivot);

      // 6 SAM launchers arranged in classic Soviet star formation
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const r = 78;
        const lx = Math.cos(ang) * r;
        const lz = Math.sin(ang) * r;
        addCyl(g, 13, 16, 2.4, lx, 1.2, lz, matSandBerm, 8);
        const launcher = new THREE.Group();
        launcher.position.set(lx, 2.6, lz);
        launcher.rotation.y = -ang;
        addBox(launcher, 5, 3, 9, 0, 1.5, 0, matMilitaryOlive);
        const missile = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 10.5, 6), matMissileWhite);
        missile.position.set(0, 5.2, 0);
        missile.rotation.x = 0.68;
        launcher.add(missile);
        g.add(launcher);
      }
      break;
    }

    case 'radar_site': {
      addBox(g, 70, 2, 70, 0, 1, 0, matConcrete);
      // Geodesic radome
      const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(13, 1), matRadarWhite);
      dome.position.set(-16, 11, -12);
      g.add(dome);
      addCyl(g, 12, 13, 6, -16, 4, -12, matConcrete, 10);
      // Tall EW lattice tower + spinning long-range dish
      addBox(g, 6, 28, 6, 18, 15, 10, matDarkSteel);
      const dish = new THREE.Group();
      dish.position.set(18, 31, 10);
      addBox(dish, 22, 6, 2, 0, 0, 0, matLightSteel);
      g.add(dish);
      spinners.push(dish);
      // Ops building
      addBox(g, 24, 7, 16, 0, 4.5, 22, matDesertTan);
      break;
    }

    case 'scud_site': {
      // 3 sand revetments with mobile Scud-B TELs
      for (const [ox, oz, rot] of [
        [-45, -25, 0.2],
        [40, -15, -0.35],
        [5, 42, 0.1],
      ] as const) {
        addBox(g, 24, 4, 34, ox, 2, oz, matSandBerm, rot);
        const tel = new THREE.Group();
        tel.position.set(ox, 2.2, oz);
        tel.rotation.y = rot;
        addBox(tel, 4.2, 3.6, 14, 0, 1.8, 0, matMilitaryOlive);
        const scud = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 13.5, 8), matMissileWhite);
        scud.position.set(0, 8.8, -3.5);
        scud.rotation.x = 0.22;
        tel.add(scud);
        g.add(tel);
      }
      addBox(g, 16, 5, 12, -10, 2.5, 0, matDesertTan);
      break;
    }

    case 'command_bunker': {
      // Hardened octagonal concrete C2 bunker + blast ramp + comms mast
      addCyl(g, 38, 46, 11, 0, 5.5, 0, matConcrete, 8);
      addBox(g, 22, 7, 18, 0, 13, 0, matConcrete);
      addBox(g, 14, 6, 24, 0, 3, 44, matDarkSteel);
      addCyl(g, 0.8, 2.2, 42, 24, 21, -22, matLightSteel, 6);
      const dish = new THREE.Group();
      dish.position.set(24, 42, -22);
      addBox(dish, 8, 2.5, 1.2, 0, 0, 0, matRadarWhite);
      g.add(dish);
      spinners.push(dish);
      // Perimeter guard posts
      for (const [sx, sz] of [[-58, -58], [58, -58], [-58, 58], [58, 58]]) {
        addBox(g, 8, 7, 8, sx, 3.5, sz, matDesertTan);
      }
      break;
    }

    case 'oil_refinery': {
      // 6 large white storage tanks
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 3; c++) {
          addCyl(g, 18, 18, 14, -75 + c * 46, 7, -55 + r * 52, matWhiteTank, 14);
        }
      }
      // Catalytic cracking towers & pipes
      addCyl(g, 4.5, 5.5, 48, 65, 24, -20, matLightSteel, 10);
      addCyl(g, 3.8, 4.5, 38, 82, 19, 10, matDarkSteel, 10);
      addBox(g, 36, 12, 26, 70, 6, 35, matConcrete);
      // Flare stack with visible orange flame
      addCyl(g, 1.2, 2.2, 56, 105, 28, -45, matDarkSteel, 8);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(4.2, 14, 7), matFlareOrange);
      flame.position.set(105, 62, -45);
      g.add(flame);
      break;
    }

    case 'power_plant': {
      // Twin hyperbolic-style cooling towers + turbine hall + smokestack
      addBox(g, 160, 0.8, 120, 0, 0.4, 0, matConcrete);
      addCyl(g, 16, 22, 46, -42, 23, -18, matConcrete, 14);
      addCyl(g, 16, 22, 46, 12, 23, -18, matConcrete, 14);
      addBox(g, 68, 18, 34, -15, 9, 32, matLightSteel);
      addCyl(g, 2.2, 3.6, 72, 56, 36, 18, matDarkSteel, 10);
      break;
    }

    case 'comms_tower': {
      // Tall communications mast + operations bunker + red aviation beacon
      addBox(g, 48, 0.8, 48, 0, 0.4, 0, matConcrete);
      addBox(g, 22, 8, 18, -12, 4, 8, matConcrete);
      addCyl(g, 1.4, 4.2, 85, 8, 42.5, -4, matLightSteel, 8);
      addCyl(g, 8, 8, 2.5, 8, 62, -4, matWhiteTank, 10);
      addCyl(g, 5.5, 5.5, 2.0, 8, 74, -4, matWhiteTank, 10);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(2.6, 8, 6), matFlareOrange);
      beacon.position.set(8, 86.5, -4);
      g.add(beacon);
      break;
    }

    case 'airbase_has': {
      // 4 arched Hardened Aircraft Shelters + tarmac
      addBox(g, 190, 0.8, 120, 0, 0.4, 0, matConcrete);
      for (let i = 0; i < 4; i++) {
        const ox = -68 + i * 45;
        const arch = new THREE.Mesh(
          new THREE.CylinderGeometry(13, 14, 34, 8, 1, false, 0, Math.PI),
          matDesertTan,
        );
        arch.rotation.z = Math.PI / 2;
        arch.rotation.y = Math.PI / 2;
        arch.position.set(ox, 0.8, -18);
        g.add(arch);
        addBox(g, 20, 9, 2, ox, 5.2, -1, matDarkSteel);
      }
      // Fuel depot tanks
      addCyl(g, 10, 10, 9, -60, 5, 36, matWhiteTank, 12);
      addCyl(g, 10, 10, 9, -34, 5, 36, matWhiteTank, 12);
      addBox(g, 28, 11, 18, 45, 6, 36, matConcrete);
      break;
    }

    case 'bridge': {
      // Multi-span strategic highway girder bridge
      addBox(g, 22, 4, 240, 0, 14, 0, matConcrete);
      addBox(g, 25, 6, 240, 0, 18, 0, matDarkSteel);
      for (let z = -90; z <= 90; z += 45) {
        addBox(g, 18, 18, 7, 0, 6, z, matConcrete);
      }
      break;
    }

    case 'naval_vessel': {
      // Missile corvette + patrol boat escort at sea level
      const ship = new THREE.Group();
      addBox(ship, 16, 7, 92, 0, 3.5, 0, matCarrierHull);
      addBox(ship, 12, 9, 28, 0, 10, -6, matLightSteel);
      addCyl(ship, 0.8, 1.5, 18, 0, 21, -8, matDarkSteel, 6);
      const dish = new THREE.Group();
      dish.position.set(0, 29, -8);
      addBox(dish, 7, 2.2, 1, 0, 0, 0, matRadarWhite);
      ship.add(dish);
      spinners.push(dish);
      g.add(ship);

      // Escort patrol boat
      const boat = new THREE.Group();
      boat.position.set(75, 0, 45);
      addBox(boat, 9, 4.5, 42, 0, 2.2, 0, matCarrierHull);
      addBox(boat, 6, 5, 12, 0, 6.5, -2, matLightSteel);
      g.add(boat);
      break;
    }

    case 'supply_depot': {
      // Ammo warehouses & armored vehicle rows
      for (let i = 0; i < 4; i++) {
        addBox(g, 42, 8, 18, -50, 4, -55 + i * 36, matDesertTan);
      }
      for (let i = 0; i < 3; i++) {
        addBox(g, 36, 7, 16, 48, 3.5, -40 + i * 40, matConcrete);
      }
      // Armored vehicles parked in yard
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 4; c++) {
          addBox(g, 4.5, 3, 8, -5 + c * 10, 1.5, -28 + r * 18, matMilitaryOlive);
        }
      }
      break;
    }
  }

  return g;
}

const matCarrierWaterline = new THREE.MeshLambertMaterial({ color: '#7f2424', flatShading: true });
const matCarrierGlass = new THREE.MeshLambertMaterial({ color: '#102430', flatShading: true });
const matCarrierYellow = new THREE.MeshLambertMaterial({ color: '#facc15', flatShading: true });
const matCarrierWhite = new THREE.MeshLambertMaterial({ color: '#e2e8f0', flatShading: true });
const matCarrierWake = new THREE.MeshBasicMaterial({ color: '#bae6fd', transparent: true, opacity: 0.38 });
const matDeckJet = new THREE.MeshLambertMaterial({ color: '#64748b', flatShading: true });

function buildCarrierHull(ap: AirportData, spinners: THREE.Object3D[]): THREE.Group {
  const rwy = ap.runways[0];
  const e0 = rwy.ends[0];
  const e1 = rwy.ends[1];
  const cx = (e0.x + e1.x) * 0.5;
  const cz = (e0.z + e1.z) * 0.5;
  const g = new THREE.Group();
  g.position.set(cx, 0, cz);
  // Runway heading points from e0 -> e1; Three.js local -Z aligns with headingDeg when rotation.y = -headingDeg
  g.rotation.y = -e0.headingDeg * DEG_TO_RAD;

  const deckY = rwy.elevationM;
  const len = rwy.lengthM;
  const wid = rwy.widthM;
  const hullH = Math.max(8, deckY - 1.5);

  // 1. Red anti-fouling waterline boot + main steel hull + tapered bow & stern
  addBox(g, wid * 0.72, 2.2, len * 0.9, 0, 1.1, 0, matCarrierWaterline);
  addBox(g, wid * 0.76, hullH - 1.2, len * 0.86, 0, hullH * 0.5 + 0.6, 0, matCarrierHull);
  // Tapered bow (-Z) and transom stern (+Z)
  addBox(g, wid * 0.5, hullH * 0.92, len * 0.14, 0, hullH * 0.48, -len * 0.46, matCarrierHull);
  addBox(g, wid * 0.24, hullH * 0.86, len * 0.08, 0, hullH * 0.46, -len * 0.53, matCarrierHull);
  addBox(g, wid * 0.64, hullH * 0.9, len * 0.1, 0, hullH * 0.48, len * 0.46, matCarrierHull);

  // 2. Wide flight deck + port angled-deck sponson overhang + deck-edge aircraft elevators
  addBox(g, wid + 14, 2.2, len + 12, 0, deckY - 1.2, 0, matCarrierDeck);
  // Port angled-deck sponson (-X)
  addBox(g, 16, 2.2, len * 0.58, -(wid * 0.5 + 11), deckY - 1.2, len * 0.06, matCarrierDeck);
  // Starboard & port aircraft elevators
  addBox(g, 12, 1.6, 22, wid * 0.5 + 10, deckY - 1.5, -len * 0.2, matDarkSteel);
  addBox(g, 12, 1.6, 22, wid * 0.5 + 10, deckY - 1.5, len * 0.26, matDarkSteel);
  addBox(g, 12, 1.6, 22, -(wid * 0.5 + 12), deckY - 1.5, len * 0.34, matDarkSteel);
  // Hangar bay recesses along starboard side
  addBox(g, 2, 7.5, 20, wid * 0.38, hullH * 0.55, -len * 0.2, matDarkSteel);
  addBox(g, 2, 7.5, 20, wid * 0.38, hullH * 0.55, len * 0.26, matDarkSteel);

  // 3. Flight deck markings (catapult tracks, yellow foul lines, arresting wires, jet blast deflectors)
  addBox(g, 0.7, 0.08, len * 0.84, wid * 0.5 + 4, deckY + 0.05, 0, matCarrierYellow);
  addBox(g, 0.7, 0.08, len * 0.84, -(wid * 0.5 + 4), deckY + 0.05, 0, matCarrierYellow);
  // Bow catapult tracks
  addBox(g, 0.6, 0.08, len * 0.34, -5, deckY + 0.06, -len * 0.27, matCarrierWhite);
  addBox(g, 0.6, 0.08, len * 0.34, 7, deckY + 0.06, -len * 0.27, matCarrierWhite);
  // 4 Arresting wires near stern (+Z)
  for (let w = 0; w < 4; w++) {
    addBox(g, wid * 0.85, 0.1, 0.45, 0, deckY + 0.06, len * 0.24 + w * 11, matDarkSteel);
  }
  // Jet blast deflectors behind bow catapults
  addBox(g, 8, 1.8, 1.2, -5, deckY + 0.7, -len * 0.09, matLightSteel);
  addBox(g, 8, 1.8, 1.2, 7, deckY + 0.7, -len * 0.09, matLightSteel);

  // 4. Multi-tier starboard island superstructure + bridge windows + Pri-Fly + masts + SATCOM + radar
  const ix = wid * 0.5 + 2.5;
  const iz = 16;
  addBox(g, 13, 18, 52, ix, deckY + 9, iz, matCarrierHull);
  addBox(g, 11, 8, 34, ix, deckY + 22, iz - 2, matCarrierHull);
  // Navigation bridge & Pri-Fly (air boss) glazed windows
  addBox(g, 14.5, 4.2, 18, ix - 0.5, deckY + 21, iz - 10, matLightSteel);
  addBox(g, 15.0, 2.2, 15, ix - 0.8, deckY + 21.4, iz - 10.5, matCarrierGlass);
  addBox(g, 12.5, 4.0, 12, ix - 0.4, deckY + 28, iz - 4, matLightSteel);
  addBox(g, 13.0, 2.0, 9.5, ix - 0.6, deckY + 28.3, iz - 4, matCarrierGlass);
  // Main radar mast + spinning air-search radar dish
  addCyl(g, 0.9, 2.0, 20, ix, deckY + 38, iz - 2, matDarkSteel, 6);
  const dish = new THREE.Group();
  dish.position.set(ix, deckY + 48, iz - 2);
  addBox(dish, 13, 3.2, 1.2, 0, 0, 0, matRadarWhite);
  g.add(dish);
  spinners.push(dish);
  // Aft communications mast + white SATCOM radomes
  addCyl(g, 0.6, 1.2, 15, ix, deckY + 33, iz + 14, matDarkSteel, 6);
  const domeGeo = new THREE.SphereGeometry(2.3, 8, 6);
  for (const dz of [-14, 18]) {
    const dome = new THREE.Mesh(domeGeo, matRadarWhite);
    dome.position.set(ix, deckY + 28, iz + dz);
    g.add(dome);
  }

  // 5. Phalanx CIWS self-defense pods on bow & stern sponsons
  for (const [cxp, czp] of [
    [-(wid * 0.5 + 6), -len * 0.44],
    [wid * 0.5 + 6, len * 0.44],
  ]) {
    addBox(g, 4.5, 2.5, 4.5, cxp, deckY - 1.0, czp, matCarrierHull);
    addCyl(g, 1.0, 1.2, 3.4, cxp, deckY + 1.8, czp, matRadarWhite, 8);
  }

  // 6. Parked carrier jets on starboard apron (well clear of runway centerline)
  for (let j = 0; j < 3; j++) {
    const jx = wid * 0.5 + 2.5;
    const jz = -len * 0.34 + j * 22;
    addBox(g, 2.4, 1.8, 14, jx, deckY + 1.1, jz, matDeckJet);
    addBox(g, 11, 0.45, 4.5, jx, deckY + 1.0, jz + 1.5, matDeckJet);
    addBox(g, 0.4, 2.6, 2.8, jx - 1.1, deckY + 2.2, jz + 5.5, matDeckJet);
    addBox(g, 0.4, 2.6, 2.8, jx + 1.1, deckY + 2.2, jz + 5.5, matDeckJet);
  }

  // 7. Subtle white foam wake trailing astern (+Z)
  addBox(g, wid * 0.55, 0.15, len * 0.45, 0, 0.15, len * 0.72, matCarrierWake);
  addBox(g, wid * 0.38, 0.12, len * 0.38, 0, 0.12, len * 1.1, matCarrierWake);

  return g;
}

const matScorch = new THREE.MeshLambertMaterial({ color: '#1b1a18', flatShading: true });
const matBurnSmoke = new THREE.MeshLambertMaterial({ color: '#262422', transparent: true, opacity: 0.72, flatShading: true });
const matBurnFire = new THREE.MeshBasicMaterial({ color: '#ff6a1a' });

export function buildTheaterTargetsAndCarriers(
  targets: MilitaryTargetData[],
  airports: AirportData[],
  terrain: TerrainQuery,
): TargetComplexHandle {
  const group = new THREE.Group();
  const spinners: THREE.Object3D[] = [];
  const placed: {
    id: string;
    mesh: THREE.Group;
    ruins: THREE.Group | null;
    smokePuffs: THREE.Mesh[];
    t: MilitaryTargetData;
    destroyed: boolean;
  }[] = [];
  const byId = new Map<string, (typeof placed)[number]>();
  const beaconPositions: [number, number, number][] = [];

  for (const t of targets) {
    const complex = buildTargetComplex(t, spinners);
    const y = t.category === 'naval_vessel' ? 0 : terrain.sample(t.x, t.z).heightM;
    complex.position.set(t.x, y, t.z);
    complex.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    group.add(complex);
    const rec = { id: t.id, mesh: complex, ruins: null, smokePuffs: [], t, destroyed: false };
    placed.push(rec);
    byId.set(t.id, rec);

    // Tall military structures get red aviation obstruction beacons
    if (t.category === 'comms_tower') {
      beaconPositions.push([t.x, y + 98, t.z]);
    } else if (t.category === 'power_plant') {
      beaconPositions.push([t.x - 24, y + 52, t.z - 18], [t.x + 24, y + 52, t.z - 18]);
    } else if (t.category === 'oil_refinery') {
      beaconPositions.push([t.x, y + 48, t.z]);
    } else if (t.category === 'radar_site' || t.category === 'sam_site') {
      beaconPositions.push([t.x, y + 26, t.z]);
    }
  }

  for (const ap of airports) {
    if (ap.type === 'carrier' && ap.runways.length > 0) {
      const hull = buildCarrierHull(ap, spinners);
      hull.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      group.add(hull);
      const rwy = ap.runways[0];
      const [e0, e1] = rwy.ends;
      const cx = (e0.x + e1.x) * 0.5;
      const cz = (e0.z + e1.z) * 0.5;
      beaconPositions.push([cx, rwy.elevationM + 50, cz]);
    }
  }

  let smokePhase = 0;

  return {
    group,
    beaconPositions,
    update(dt: number) {
      smokePhase += dt;
      for (let i = 0; i < spinners.length; i++) {
        spinners[i].rotation.y += dt * (1.4 + (i % 3) * 0.35);
      }
      for (const item of placed) {
        if (!item.destroyed || item.smokePuffs.length === 0) continue;
        for (let k = 0; k < item.smokePuffs.length; k++) {
          const puff = item.smokePuffs[k];
          const age = (smokePhase * 0.42 + k / item.smokePuffs.length) % 1;
          puff.position.set(
            Math.sin(smokePhase * 0.8 + k * 1.7) * (6 + age * 28),
            6 + age * 145,
            Math.cos(smokePhase * 0.6 + k * 1.3) * (6 + age * 22),
          );
          const s = 0.7 + age * 2.4;
          puff.scale.setScalar(s);
        }
      }
    },
    resnapToTerrain() {
      for (const item of placed) {
        if (item.t.category === 'naval_vessel') continue;
        const y = terrain.sample(item.t.x, item.t.z).heightM;
        item.mesh.position.y = y;
        if (item.ruins) item.ruins.position.y = y;
      }
    },
    markTargetDestroyed(targetId: string) {
      const item = byId.get(targetId);
      if (!item || item.destroyed) return;
      item.destroyed = true;
      item.mesh.visible = false;

      const ruins = new THREE.Group();
      ruins.position.copy(item.mesh.position);
      // Black blast crater + glowing fire core
      const crater = new THREE.Mesh(new THREE.CylinderGeometry(36, 44, 2.2, 12), matScorch);
      crater.position.y = 1.1;
      ruins.add(crater);
      const fire = new THREE.Mesh(new THREE.ConeGeometry(12, 22, 7), matBurnFire);
      fire.position.y = 11;
      ruins.add(fire);

      // Rising dark Desert Storm oil/wreckage smoke column
      const puffs: THREE.Mesh[] = [];
      const puffGeo = new THREE.DodecahedronGeometry(11, 0);
      for (let k = 0; k < 7; k++) {
        const puff = new THREE.Mesh(puffGeo, matBurnSmoke);
        ruins.add(puff);
        puffs.push(puff);
      }
      group.add(ruins);
      item.ruins = ruins;
      item.smokePuffs = puffs;
    },
    resetTargets() {
      for (const item of placed) {
        item.destroyed = false;
        item.mesh.visible = true;
        if (item.ruins) {
          group.remove(item.ruins);
          item.ruins = null;
          item.smokePuffs = [];
        }
      }
    },
  };
}
