import * as THREE from 'three';
import { G, M_TO_NM, RAD_TO_DEG } from '../physics/atmosphere';
import type { TerrainQuery } from '../physics/terrainQuery';
import type { MilitaryTargetData } from '../world/types';
import { WEAPON_CATALOG } from './weapons';

export type MasterMode = 'NAV' | 'AA' | 'AG';

export interface HudProjection {
  /** HUD viewBox coordinates (1200 x 700) */
  x: number;
  y: number;
  /** True when point is in front of camera and inside HUD field */
  inView: boolean;
  /** Angle (rad) from HUD center toward off-screen target */
  edgeAngleRad: number;
}

export interface HudOrdnanceBox {
  x: number;
  y: number;
  kind: 'friendly' | 'enemy';
  label: string;
  guidance?: 'ir' | 'radar' | 'dual';
}

export interface LockedTargetInfo {
  target: MilitaryTargetData;
  slantRangeM: number;
  slantRangeNm: number;
  bearingDeg: number;
  relBearingDeg: number;
  ttgSec: number | null;
  hud: HudProjection;
  destroyed: boolean;
  inWeaponRange: boolean;
  inCannonRange: boolean;
  missionRole: 'primary' | 'secondary' | null;
}

export interface RwrContact {
  targetId: string;
  code: string;
  samType: string;
  name: string;
  relBearingDeg: number;
  distKm: number;
  maxRangeKm: number;
  state: 'search' | 'lock' | 'launch';
}

export interface CcipSolution {
  valid: boolean;
  impactX: number;
  impactY: number;
  impactZ: number;
  hudX: number;
  hudY: number;
  tofSec: number;
}

export interface LockedAirTargetInfo {
  id: string;
  label: string;
  pos: THREE.Vector3;
  altFt: number;
  speedKt: number;
  slantRangeM: number;
  slantRangeNm: number;
  bearingDeg: number;
  hud: HudProjection;
  inWeaponRange: boolean;
  inCannonRange: boolean;
}

export interface CombatAvionicsSnapshot {
  mode: MasterMode;
  lockedTarget: LockedTargetInfo | null;
  lockedAirTarget: LockedAirTargetInfo | null;
  activeObjectiveId: string | null;
  activeObjectiveRole: 'primary' | 'secondary' | null;
  userTargetIds: string[];
  rtbHudTarget: {
    icao: string;
    rangeNm: number;
    hud: { x: number; y: number; inView: boolean; edgeAngleRad: number };
  } | null;
  hudOrdnance: HudOrdnanceBox[];
  ccip: CcipSolution | null;
  rwrContacts: RwrContact[];
  highestRwr: 'none' | 'search' | 'lock' | 'launch';
  radarRangeNm: number;
  selectedWeaponLabel: string;
  selectedWeaponGuidance: 'ccip' | 'lgb' | 'eo' | 'arm' | 'radar' | 'ir' | null;
  gunRounds: number;
  chaff: number;
  flares: number;
  ecmOn: boolean;
  score: number;
  healthPct: number;
  statusMessage: string;
}

const HUD_W = 1200;
const HUD_H = 700;
const HUD_CX = 600;
const HUD_CY = 350;

const _projVec = new THREE.Vector3();

function projectWorldToHud(worldX: number, worldY: number, worldZ: number, camera: THREE.PerspectiveCamera): HudProjection {
  _projVec.set(worldX, worldY, worldZ);
  // Check if point is in front of camera in view space
  const viewPos = _projVec.clone().applyMatrix4(camera.matrixWorldInverse);
  const inFront = viewPos.z < -0.5;
  _projVec.project(camera);

  let hx = (_projVec.x * 0.5 + 0.5) * HUD_W;
  let hy = (-_projVec.y * 0.5 + 0.5) * HUD_H;
  if (!inFront) {
    // Flip direction when target is behind camera so edge indicator points properly
    hx = HUD_W - hx;
    hy = HUD_H - hy;
  }

  const dx = hx - HUD_CX;
  const dy = hy - HUD_CY;
  const edgeAngleRad = Math.atan2(dy, dx);
  const inView = inFront && hx >= 140 && hx <= HUD_W - 140 && hy >= 85 && hy <= HUD_H - 95;

  if (!inView) {
    const rX = 430;
    const rY = 245;
    const scale = 1 / Math.max(Math.abs(dx) / rX, Math.abs(dy) / rY, 1e-4);
    hx = HUD_CX + dx * scale;
    hy = HUD_CY + dy * scale;
  }

  return { x: hx, y: hy, inView, edgeAngleRad };
}

function samTypeToRwrCode(samType: string): string {
  if (samType === 'SA-2') return '2';
  if (samType === 'SA-5') return '5';
  if (samType === 'SA-8B') return '8';
  if (samType === 'SA-10') return '10';
  if (samType === 'SA-11') return '11';
  if (samType === 'SA-13') return '13';
  if (samType === 'SA-14') return '14';
  if (samType === 'Hawk') return 'H';
  if (samType === 'SA-N-4') return 'N4';
  if (samType === 'SA-N-5') return 'N5';
  return 'S';
}

export class CombatAvionics {
  mode: MasterMode = 'AG';
  radarRangeNm = 40;
  readonly targets: MilitaryTargetData[];
  readonly destroyedIds = new Set<string>();
  private lockedIndex = -1;
  private primaryTargetId: string | null = null;
  private secondaryTargetId: string | null = null;
  private userTargetIds: string[] = [];

  private readonly radarRanges = [20, 40, 80, 160];

  constructor(targets: MilitaryTargetData[]) {
    this.targets = targets;
    if (targets.length > 0) {
      this.lockedIndex = 0;
    }
  }

  setMissionObjectives(primaryId: string | null, secondaryId: string | null): void {
    this.primaryTargetId = primaryId;
    this.secondaryTargetId = secondaryId;
  }

  getActiveObjective(): { id: string; role: 'primary' | 'secondary' } | null {
    if (this.primaryTargetId && !this.destroyedIds.has(this.primaryTargetId)) {
      return { id: this.primaryTargetId, role: 'primary' };
    }
    if (this.secondaryTargetId && !this.destroyedIds.has(this.secondaryTargetId)) {
      return { id: this.secondaryTargetId, role: 'secondary' };
    }
    return null;
  }

  cycleMode(): MasterMode {
    const order: MasterMode[] = ['NAV', 'AA', 'AG'];
    const next = (order.indexOf(this.mode) + 1) % order.length;
    this.mode = order[next];
    return this.mode;
  }

  setMode(mode: MasterMode): void {
    this.mode = mode;
  }

  cycleRadarRange(dir: 1 | -1 = 1): number {
    const idx = this.radarRanges.indexOf(this.radarRangeNm);
    const next = (idx + dir + this.radarRanges.length) % this.radarRanges.length;
    this.radarRangeNm = this.radarRanges[next];
    return this.radarRangeNm;
  }

  selectNearestTarget(x: number, z: number): void {
    if (this.targets.length === 0) return;
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i];
      if (this.destroyedIds.has(t.id)) continue;
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    this.lockedIndex = bestIdx;
  }

  isRadarTarget(t: MilitaryTargetData): boolean {
    if (t.category === 'radar_site') return true;
    if (t.samRangeKm > 0 && t.samType !== 'SA-13' && t.samType !== 'SA-14' && t.samType !== 'SA-N-5') {
      return true;
    }
    return false;
  }

  cycleTargetByDistance(
    acX: number,
    acZ: number,
    dir: 1 | -1 = 1,
    radarOnly = false,
    headingDeg?: number,
  ): void {
    // Match rectangular HSD visible envelope (~1.18x nominal radius in upper corners)
    const maxHsdRangeM = (this.radarRangeNm / M_TO_NM) * 1.18;
    const alive: { idx: number; dist: number; inFront: boolean }[] = [];
    const hdgRad = headingDeg !== undefined ? (headingDeg * Math.PI) / 180 : null;
    const fwdX = hdgRad !== null ? Math.sin(hdgRad) : 0;
    const fwdZ = hdgRad !== null ? -Math.cos(hdgRad) : -1;

    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i];
      if (this.destroyedIds.has(t.id)) continue;
      if (radarOnly && !this.isRadarTarget(t)) continue;
      const dx = t.x - acX;
      const dz = t.z - acZ;
      const dist = Math.hypot(dx, dz);
      if (dist > maxHsdRangeM) continue;
      let inFront = true;
      if (hdgRad !== null && dist > 1) {
        const dot = (dx * fwdX + dz * fwdZ) / dist;
        inFront = dot > 0.707; // ±45° forward sector
      }
      alive.push({ idx: i, dist, inFront });
    }
    if (alive.length === 0) return;

    // Unified pool: ±45° forward targets first (nearest -> farthest), followed by remaining HSD-visible targets
    // Quantize distance to 250 m bands + stable index tie-break so fast flight never jitters cycling order
    alive.sort((a, b) => {
      if (a.inFront !== b.inFront) return a.inFront ? -1 : 1;
      const da = Math.round(a.dist / 250);
      const db = Math.round(b.dist / 250);
      if (da !== db) return da - db;
      return a.idx - b.idx;
    });

    const curPos = alive.findIndex((a) => a.idx === this.lockedIndex);
    const nextPos = curPos === -1 ? 0 : (curPos + dir + alive.length) % alive.length;
    this.lockedIndex = alive[nextPos].idx;
  }

  toggleUserTarget(targetId: string): boolean {
    const idx = this.userTargetIds.indexOf(targetId);
    if (idx >= 0) {
      this.userTargetIds.splice(idx, 1);
      return false;
    }
    this.userTargetIds.push(targetId);
    return true;
  }

  clearUserTargets(): void {
    this.userTargetIds = [];
  }

  getUserTargetIds(): string[] {
    return this.userTargetIds.filter((id) => !this.destroyedIds.has(id));
  }

  selectMissionObjective(): boolean {
    // Priority order for Shift+T: User-marked targets first, then Primary, then Secondary (cycling through all alive)
    const priorityIds: string[] = [];
    for (const id of this.userTargetIds) {
      if (!this.destroyedIds.has(id) && !priorityIds.includes(id)) {
        priorityIds.push(id);
      }
    }
    if (this.primaryTargetId && !this.destroyedIds.has(this.primaryTargetId) && !priorityIds.includes(this.primaryTargetId)) {
      priorityIds.push(this.primaryTargetId);
    }
    if (this.secondaryTargetId && !this.destroyedIds.has(this.secondaryTargetId) && !priorityIds.includes(this.secondaryTargetId)) {
      priorityIds.push(this.secondaryTargetId);
    }
    if (priorityIds.length === 0) return false;

    const curId = this.getLockedTarget()?.id ?? null;
    const curPos = curId ? priorityIds.indexOf(curId) : -1;
    const nextId = curPos >= 0 ? priorityIds[(curPos + 1) % priorityIds.length] : priorityIds[0];
    const objIdx = this.targets.findIndex((t) => t.id === nextId);
    if (objIdx < 0) return false;
    this.mode = 'AG';
    this.lockedIndex = objIdx;
    return true;
  }

  cycleTarget(dir: 1 | -1 = 1): void {
    if (this.targets.length === 0) return;
    const n = this.targets.length;
    for (let step = 1; step <= n; step++) {
      const idx = (this.lockedIndex + dir * step + n) % n;
      if (!this.destroyedIds.has(this.targets[idx].id)) {
        this.lockedIndex = idx;
        return;
      }
    }
    this.lockedIndex = (this.lockedIndex + dir + n) % n;
  }

  selectTargetById(targetId: string): void {
    const idx = this.targets.findIndex((t) => t.id === targetId);
    if (idx >= 0) this.lockedIndex = idx;
  }

  getLockedTarget(): MilitaryTargetData | null {
    return this.lockedIndex >= 0 ? this.targets[this.lockedIndex] ?? null : null;
  }

  /** Line-of-sight check between ground SAM emitter and player aircraft (terrain masking!) */
  private hasLineOfSight(
    samX: number,
    samY: number,
    samZ: number,
    acPos: THREE.Vector3,
    terrain: TerrainQuery,
  ): boolean {
    const steps = 8;
    const startY = samY + 14; // radar mast clearance
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = samX + (acPos.x - samX) * t;
      const pz = samZ + (acPos.z - samZ) * t;
      const rayY = startY + (acPos.y - startY) * t;
      const groundY = terrain.sample(px, pz).heightM;
      if (groundY > rayY + 4) return false;
    }
    return true;
  }

  private computeCcip(
    acPos: THREE.Vector3,
    acVel: THREE.Vector3,
    terrain: TerrainQuery,
    camera: THREE.PerspectiveCamera,
  ): CcipSolution | null {
    if (this.mode !== 'AG') return null;
    const groundHere = terrain.sample(acPos.x, acPos.z).heightM;
    if (acPos.y - groundHere < 18) return null;

    let x = acPos.x;
    let y = acPos.y;
    let z = acPos.z;
    const vx = acVel.x;
    let vy = acVel.y;
    const vz = acVel.z;
    const dt = 0.12;
    let tof = 0;

    for (let step = 0; step < 150; step++) {
      const nextX = x + vx * dt;
      const nextZ = z + vz * dt;
      const nextVy = vy - G * dt;
      const nextY = y + (vy + nextVy) * 0.5 * dt;
      tof += dt;

      const gh = terrain.sample(nextX, nextZ).heightM;
      if (nextY <= gh) {
        const frac = Math.max(0, Math.min(1, (y - gh) / Math.max(0.01, y - nextY)));
        const ix = x + (nextX - x) * frac;
        const iz = z + (nextZ - z) * frac;
        const iy = gh + 1.5;
        const proj = projectWorldToHud(ix, iy, iz, camera);
        return {
          valid: proj.inView,
          impactX: ix,
          impactY: iy,
          impactZ: iz,
          hudX: proj.x,
          hudY: proj.y,
          tofSec: tof,
        };
      }
      x = nextX;
      y = nextY;
      z = nextZ;
      vy = nextVy;
    }
    return null;
  }

  private lockedAirId: string | null = null;

  cycleAirTarget(
    airTargets: { id: string; pos?: THREE.Vector3 }[],
    dir: 1 | -1 = 1,
    acPos?: THREE.Vector3,
    headingDeg?: number,
  ): void {
    if (airTargets.length === 0) {
      this.lockedAirId = null;
      return;
    }
    const maxHsdRangeM = (this.radarRangeNm / M_TO_NM) * 1.18;
    const hdgRad = headingDeg !== undefined ? (headingDeg * Math.PI) / 180 : null;
    const fwdX = hdgRad !== null ? Math.sin(hdgRad) : 0;
    const fwdZ = hdgRad !== null ? -Math.cos(hdgRad) : -1;

    const pool: { id: string; dist: number; inFront: boolean }[] = [];
    for (const a of airTargets) {
      const dist = acPos && a.pos ? Math.hypot(a.pos.x - acPos.x, a.pos.z - acPos.z) : 0;
      if (acPos && a.pos && dist > maxHsdRangeM) continue;
      let inFront = true;
      if (acPos && a.pos && hdgRad !== null && dist > 1) {
        const dot = ((a.pos.x - acPos.x) * fwdX + (a.pos.z - acPos.z) * fwdZ) / dist;
        inFront = dot > 0.707;
      }
      pool.push({ id: a.id, dist, inFront });
    }
    if (pool.length === 0) return;

    pool.sort((a, b) => {
      if (a.inFront !== b.inFront) return a.inFront ? -1 : 1;
      const da = Math.round(a.dist / 250);
      const db = Math.round(b.dist / 250);
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id);
    });
    const idx = pool.findIndex((a) => a.id === this.lockedAirId);
    const next = idx === -1 ? 0 : (idx + dir + pool.length) % pool.length;
    this.lockedAirId = pool[next].id;
  }

  selectAirTargetById(id: string): void {
    this.lockedAirId = id;
  }

  getLockedAirTargetId(): string | null {
    return this.lockedAirId;
  }

  update(
    acPos: THREE.Vector3,
    acVel: THREE.Vector3,
    headingDeg: number,
    terrain: TerrainQuery,
    camera: THREE.PerspectiveCamera,
    loadout?: {
      counts: Record<string, number>;
      gunRounds: number;
      chaff: number;
      flares: number;
      ecmOn: boolean;
      selectedAaId: string;
      selectedAgId: string;
    },
    score = 0,
    statusMessage = '',
    airTargets: { id: string; label: string; pos: THREE.Vector3; speedMps: number }[] = [],
    incomingRwrAlerts: { code: string; relBearingDeg: number; name: string }[] = [],
    healthPct = 100,
    friendlyOrdnance: { pos: THREE.Vector3; label: string }[] = [],
    enemyMissiles: { pos: THREE.Vector3; name: string; guidance: 'ir' | 'radar' | 'dual' }[] = [],
    rtbBase: { icao: string; x: number; y: number; z: number } | null = null,
  ): CombatAvionicsSnapshot {
    const CANNON_RANGE_M = 2500;
    const activeAgSpec = loadout ? WEAPON_CATALOG[loadout.selectedAgId] : undefined;
    const activeAgAmmo = loadout ? (loadout.counts[loadout.selectedAgId] ?? 0) : 0;
    const activeAaSpec = loadout ? WEAPON_CATALOG[loadout.selectedAaId] : undefined;
    const activeAaAmmo = loadout ? (loadout.counts[loadout.selectedAaId] ?? 0) : 0;

    const activeObj = this.getActiveObjective();
    let lockedInfo: LockedTargetInfo | null = null;
    const t = this.getLockedTarget();
    if (t) {
      const ty = t.category === 'naval_vessel' ? 4 : terrain.sample(t.x, t.z).heightM + 8;
      const dx = t.x - acPos.x;
      const dy = ty - acPos.y;
      const dz = t.z - acPos.z;
      const slantRangeM = Math.hypot(dx, dy, dz);
      const bearingDeg = ((Math.atan2(dx, -dz) * RAD_TO_DEG) + 360) % 360;
      let relBearingDeg = bearingDeg - headingDeg;
      while (relBearingDeg > 180) relBearingDeg -= 360;
      while (relBearingDeg < -180) relBearingDeg += 360;

      const gs = Math.hypot(acVel.x, acVel.z);
      const horizDist = Math.hypot(dx, dz);
      const closing = gs > 5 ? (acVel.x * dx + acVel.z * dz) / Math.max(1, horizDist) : 0;
      const ttgSec = closing > 10 ? horizDist / closing : null;
      const agMaxRange = activeAgSpec ? activeAgSpec.maxRangeM : 12000;
      const inWeaponRange = !this.destroyedIds.has(t.id) && activeAgAmmo > 0 && slantRangeM <= agMaxRange;
      const inCannonRange = !this.destroyedIds.has(t.id) && slantRangeM <= CANNON_RANGE_M;
      const missionRole: 'primary' | 'secondary' | null =
        t.id === this.primaryTargetId ? 'primary' : t.id === this.secondaryTargetId ? 'secondary' : null;

      lockedInfo = {
        target: t,
        slantRangeM,
        slantRangeNm: slantRangeM * M_TO_NM,
        bearingDeg,
        relBearingDeg,
        ttgSec,
        hud: projectWorldToHud(t.x, ty, t.z, camera),
        destroyed: this.destroyedIds.has(t.id),
        inWeaponRange,
        inCannonRange,
        missionRole,
      };
    }

    // Air-to-Air locked bandit info
    let lockedAirTarget: LockedAirTargetInfo | null = null;
    if (airTargets.length > 0) {
      let air = airTargets.find((a) => a.id === this.lockedAirId);
      if (!air) {
        // Auto-lock nearest enemy fighter
        air = airTargets.reduce((best, cur) =>
          cur.pos.distanceTo(acPos) < best.pos.distanceTo(acPos) ? cur : best,
        );
        this.lockedAirId = air.id;
      }
      const dx = air.pos.x - acPos.x;
      const dy = air.pos.y - acPos.y;
      const dz = air.pos.z - acPos.z;
      const slantRangeM = Math.hypot(dx, dy, dz);
      const bearingDeg = ((Math.atan2(dx, -dz) * RAD_TO_DEG) + 360) % 360;
      const aaMaxRange = activeAaSpec ? activeAaSpec.maxRangeM : 20000;
      const inWeaponRange = activeAaAmmo > 0 && slantRangeM <= aaMaxRange;
      const inCannonRange = slantRangeM <= CANNON_RANGE_M;
      lockedAirTarget = {
        id: air.id,
        label: air.label,
        pos: air.pos,
        altFt: air.pos.y * 3.28084,
        speedKt: air.speedMps * 1.94384,
        slantRangeM,
        slantRangeNm: slantRangeM * M_TO_NM,
        bearingDeg,
        hud: projectWorldToHud(air.pos.x, air.pos.y, air.pos.z, camera),
        inWeaponRange,
        inCannonRange,
      };
    } else {
      this.lockedAirId = null;
    }

    // Project in-flight friendly ordnance (green squares) and enemy missiles (yellow squares) onto HUD
    const hudOrdnance: HudOrdnanceBox[] = [];
    for (const o of friendlyOrdnance) {
      const p = projectWorldToHud(o.pos.x, o.pos.y, o.pos.z, camera);
      if (p.inView) {
        hudOrdnance.push({ x: p.x, y: p.y, kind: 'friendly', label: o.label });
      }
    }
    for (const m of enemyMissiles) {
      const p = projectWorldToHud(m.pos.x, m.pos.y, m.pos.z, camera);
      if (p.inView) {
        hudOrdnance.push({ x: p.x, y: p.y, kind: 'enemy', label: m.name, guidance: m.guidance });
      }
    }

    // RWR Threat evaluation with terrain-masking LOS & 160 ft (49 m) AGL radar clutter floor
    const playerAglM = Math.max(0, acPos.y - terrain.sample(acPos.x, acPos.z).heightM);
    const belowRadarFloor = playerAglM < 49;
    const rwrContacts: RwrContact[] = [];
    let highestRwr: CombatAvionicsSnapshot['highestRwr'] = 'none';
    for (const s of this.targets) {
      if (this.destroyedIds.has(s.id) || s.samRangeKm <= 0) continue;
      const isIrSam = s.samType === 'SA-13' || s.samType === 'SA-N-5';
      if (!isIrSam && belowRadarFloor) continue;
      const dx = s.x - acPos.x;
      const dz = s.z - acPos.z;
      const distKm = Math.hypot(dx, dz) * 0.001;
      if (distKm > s.samRangeKm * 1.4) continue;

      const sy = s.category === 'naval_vessel' ? 4 : terrain.sample(s.x, s.z).heightM;
      if (!this.hasLineOfSight(s.x, sy, s.z, acPos, terrain)) continue;

      const bearingDeg = ((Math.atan2(dx, -dz) * RAD_TO_DEG) + 360) % 360;
      let relBearingDeg = bearingDeg - headingDeg;
      while (relBearingDeg > 180) relBearingDeg -= 360;
      while (relBearingDeg < -180) relBearingDeg += 360;

      const state: RwrContact['state'] = distKm <= s.samRangeKm ? 'lock' : 'search';
      if (state === 'lock') highestRwr = 'lock';
      else if (highestRwr === 'none') highestRwr = 'search';

      rwrContacts.push({
        targetId: s.id,
        code: samTypeToRwrCode(s.samType),
        samType: s.samType,
        name: s.name,
        relBearingDeg,
        distKm,
        maxRangeKm: s.samRangeKm,
        state,
      });
    }

    // Merge active incoming enemy missiles into RWR with highest priority ('launch')
    for (const al of incomingRwrAlerts) {
      highestRwr = 'launch';
      rwrContacts.push({
        targetId: `msl_${al.name}`,
        code: al.code,
        samType: al.name,
        name: al.name,
        relBearingDeg: al.relBearingDeg,
        distKm: 5,
        maxRangeKm: 20,
        state: 'launch',
      });
    }

    let selectedWeaponLabel = 'NAV ONLY';
    let selectedWeaponGuidance: CombatAvionicsSnapshot['selectedWeaponGuidance'] = null;
    if (loadout && this.mode !== 'NAV') {
      const id = this.mode === 'AA' ? loadout.selectedAaId : loadout.selectedAgId;
      const count = loadout.counts[id] ?? 0;
      const spec = WEAPON_CATALOG[id];
      selectedWeaponGuidance = spec?.guidance ?? null;
      const nameMap: Record<string, string> = {
        aim9m: 'AIM-9M',
        aim120: 'AIM-120',
        agm88: 'AGM-88A',
        agm65: 'AGM-65D',
        gbu12: 'GBU-12',
        mk82: 'MK-82',
      };
      selectedWeaponLabel = `${nameMap[id] ?? id.toUpperCase()} ×${count}`;
    }
    const isBombSelected = selectedWeaponGuidance === 'ccip' || selectedWeaponGuidance === 'lgb';
    const ccip = isBombSelected ? this.computeCcip(acPos, acVel, terrain, camera) : null;

    const rtbHudTarget =
      this.mode === 'NAV' && rtbBase
        ? {
            icao: rtbBase.icao,
            rangeNm: Math.hypot(rtbBase.x - acPos.x, rtbBase.z - acPos.z) * M_TO_NM,
            hud: projectWorldToHud(rtbBase.x, rtbBase.y, rtbBase.z, camera),
          }
        : null;

    return {
      mode: this.mode,
      lockedTarget: lockedInfo,
      lockedAirTarget,
      activeObjectiveId: activeObj?.id ?? null,
      activeObjectiveRole: activeObj?.role ?? null,
      userTargetIds: this.getUserTargetIds(),
      rtbHudTarget,
      hudOrdnance,
      ccip,
      rwrContacts,
      highestRwr,
      radarRangeNm: this.radarRangeNm,
      selectedWeaponLabel,
      selectedWeaponGuidance,
      gunRounds: loadout?.gunRounds ?? 940,
      chaff: loadout?.chaff ?? 30,
      flares: loadout?.flares ?? 30,
      ecmOn: loadout?.ecmOn ?? false,
      score,
      healthPct,
      statusMessage,
    };
  }
}
