import * as THREE from 'three';
import { DEG_TO_RAD, RAD_TO_DEG } from '../physics/atmosphere';
import type { TerrainQuery } from '../physics/terrainQuery';
import type { MilitaryTargetData } from '../world/types';

export interface EnemyAircraftSpec {
  type: string;
  natoName: string;
  cruiseSpeedMps: number;
  turnRateRadS: number;
  missileName: string;
  missileGuidance: 'radar' | 'ir';
  missileRangeM: number;
  missileSpeedMps: number;
  points: number;
}

/** Enemy aircraft specs derived from f15se2-ex aircraftTypes[] with realistic speed & turn envelopes */
export const ENEMY_AIRCRAFT_SPECS: EnemyAircraftSpec[] = [
  {
    type: 'MiG-23',
    natoName: 'Flogger',
    cruiseSpeedMps: 245,
    turnRateRadS: 0.36,
    missileName: 'AA-7',
    missileGuidance: 'radar',
    missileRangeM: 16000,
    missileSpeedMps: 680,
    points: 1200,
  },
  {
    type: 'MiG-25',
    natoName: 'Foxbat',
    cruiseSpeedMps: 315,
    turnRateRadS: 0.24,
    missileName: 'AA-6',
    missileGuidance: 'radar',
    missileRangeM: 24000,
    missileSpeedMps: 820,
    points: 1600,
  },
  {
    type: 'MiG-29',
    natoName: 'Fulcrum',
    cruiseSpeedMps: 260,
    turnRateRadS: 0.56,
    missileName: 'AA-10',
    missileGuidance: 'radar',
    missileRangeM: 22000,
    missileSpeedMps: 760,
    points: 1800,
  },
  {
    type: 'Su-27',
    natoName: 'Flanker',
    cruiseSpeedMps: 270,
    turnRateRadS: 0.52,
    missileName: 'AA-10',
    missileGuidance: 'radar',
    missileRangeM: 24000,
    missileSpeedMps: 780,
    points: 2000,
  },
  {
    type: 'Mirage F-1',
    natoName: 'Mirage',
    cruiseSpeedMps: 235,
    turnRateRadS: 0.44,
    missileName: 'AA-8',
    missileGuidance: 'ir',
    missileRangeM: 11000,
    missileSpeedMps: 640,
    points: 1400,
  },
];

export interface EnemyFighter {
  id: string;
  spec: EnemyAircraftSpec;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  headingRad: number;
  pitchRad: number;
  bankRad: number;
  patrolCenter: THREE.Vector3;
  patrolRadiusM: number;
  patrolAltM: number;
  patrolAngle: number;
  fireCooldown: number;
  alive: boolean;
}

export interface IncomingMissile {
  id: string;
  name: string;
  guidance: 'radar' | 'ir' | 'dual';
  launcherName: string;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  maxSpeedMps: number;
  turnRateRadS: number;
  ageSec: number;
  burnSec: number;
  maxLifeSec: number;
  spoofed: boolean;
  smokeAccum: number;
}

export interface FriendlyBaseDefense {
  icao: string;
  name: string;
  x: number;
  y: number;
  z: number;
  isCarrier: boolean;
  rangeM: number;
  cooldownSec: number;
}

export interface FriendlySamMissile {
  id: string;
  name: string;
  baseName: string;
  targetId: string;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  maxSpeedMps: number;
  turnRateRadS: number;
  ageSec: number;
  burnSec: number;
  maxLifeSec: number;
  smokeAccum: number;
}

export interface ThreatEvents {
  onPlayerHit: (damagePct: number, missileName: string, launcherName: string) => void;
  onMissileLaunched: (missileName: string, launcherName: string) => void;
  onMissileEvaded: (missileName: string) => void;
  onEnemyFighterDestroyed: (fighter: EnemyFighter) => void;
  onFriendlySamLaunched?: (baseName: string, samName: string, banditLabel: string) => void;
  onFriendlySamKill?: (fighter: EnemyFighter, baseName: string, samName: string) => void;
}

const matBanditBody = new THREE.MeshLambertMaterial({ color: '#6b7280', flatShading: true });
const matBanditWing = new THREE.MeshLambertMaterial({ color: '#4b5563', flatShading: true });
const matBanditCanopy = new THREE.MeshLambertMaterial({ color: '#1e293b', flatShading: true });
const matSamMissile = new THREE.MeshBasicMaterial({ color: '#ff5252' });
const matSamTrail = new THREE.MeshBasicMaterial({ color: '#fca5a5', transparent: true, opacity: 0.55 });
const matFriendlySamMissile = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
const matFriendlySamTrail = new THREE.MeshBasicMaterial({ color: '#bae6fd', transparent: true, opacity: 0.62 });
const geoSamMissile = new THREE.CylinderGeometry(0.28, 0.34, 4.8, 6);
geoSamMissile.rotateX(Math.PI / 2);
const geoSamPuff = new THREE.DodecahedronGeometry(1.3, 0);

function buildFighterMesh(): THREE.Group {
  const g = new THREE.Group();
  // Fuselage (nose along -Z)
  const fuse = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.8, 17), matBanditBody);
  g.add(fuse);
  // Swept delta wings
  const wing = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.45, 5.2), matBanditWing);
  wing.position.set(0, -0.1, 1.5);
  g.add(wing);
  // Tailplane
  const hTail = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.35, 2.4), matBanditWing);
  hTail.position.set(0, 0.1, 7.2);
  g.add(hTail);
  // Vertical stabilizer
  const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.8, 3.2), matBanditBody);
  vTail.position.set(0, 2.1, 6.8);
  g.add(vTail);
  // Canopy
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.0, 3.6), matBanditCanopy);
  canopy.position.set(0, 1.2, -3.5);
  g.add(canopy);
  return g;
}

function samGuidance(samType: string): 'radar' | 'ir' | 'dual' {
  if (samType === 'SA-13' || samType === 'SA-14' || samType === 'SA-N-5') return 'ir';
  if (samType === 'SA-10' || samType === 'SA-11' || samType === 'SA-12' || samType === 'Hawk') return 'dual';
  return 'radar';
}

function samSpeed(samType: string): number {
  if (samType === 'SA-10' || samType === 'SA-12') return 920;
  if (samType === 'SA-2' || samType === 'SA-5') return 780;
  if (samType === 'SA-11' || samType === 'Hawk') return 720;
  return 600;
}

const _toPlayer = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _lookAt = new THREE.Vector3();

export class ThreatManager {
  readonly group = new THREE.Group();
  readonly fighters: EnemyFighter[] = [];
  readonly incomingMissiles: IncomingMissile[] = [];
  readonly friendlySamMissiles: FriendlySamMissile[] = [];

  private readonly targets: MilitaryTargetData[];
  private readonly destroyedIds: Set<string>;
  private readonly events: ThreatEvents;
  private readonly friendlyBases: FriendlyBaseDefense[] = [];
  private readonly samLockTimers = new Map<string, number>();
  private readonly samCooldowns = new Map<string, number>();
  private readonly smokePuffs: { mesh: THREE.Mesh; age: number }[] = [];
  private missileSeq = 1;
  private fighterSeq = 1;
  private scrambleTimer = 75;

  constructor(targets: MilitaryTargetData[], destroyedIds: Set<string>, events: ThreatEvents) {
    this.targets = targets;
    this.destroyedIds = destroyedIds;
    this.events = events;
    this.spawnInitialCap();
  }

  setFriendlyBases(
    bases: { icao: string; name: string; x: number; y: number; z: number; isCarrier: boolean }[],
  ): void {
    this.friendlyBases.length = 0;
    for (const b of bases) {
      this.friendlyBases.push({
        ...b,
        rangeM: b.isCarrier ? 20000 : 22000,
        cooldownSec: 0,
      });
    }
  }

  private getAliveEnemyAirbases(): MilitaryTargetData[] {
    return this.targets.filter((t) => t.category === 'airbase_has' && !this.destroyedIds.has(t.id));
  }

  private getMaxActiveFighters(): number {
    const totalAirbases = this.targets.filter((t) => t.category === 'airbase_has').length;
    if (totalAirbases <= 0) return 4;
    const alive = this.getAliveEnemyAirbases().length;
    if (alive <= 0) return 0;
    return Math.min(4, Math.max(1, Math.ceil((alive / totalAirbases) * 4)));
  }

  private spawnInitialCap(): void {
    this.fighterSeq = 1;
    this.scrambleTimer = 75 + Math.random() * 25;
    const maxCap = this.getMaxActiveFighters();
    if (maxCap <= 0) return;

    const aliveAirbases = this.getAliveEnemyAirbases();
    const aliveTargets = this.targets.filter((t) => !this.destroyedIds.has(t.id));
    const anchors =
      aliveAirbases.length > 0
        ? aliveAirbases
        : aliveTargets.length > 0
          ? aliveTargets
          : this.targets;
    if (anchors.length === 0) return;

    for (let i = 0; i < maxCap; i++) {
      const a = anchors[i % anchors.length];
      const spec = ENEMY_AIRCRAFT_SPECS[i % ENEMY_AIRCRAFT_SPECS.length];
      const altM = 2800 + i * 750;
      const patrolRadiusM = 14000 + i * 2500;
      const angle = (i * Math.PI) / 2;
      const mesh = buildFighterMesh();
      const pos = new THREE.Vector3(a.x + Math.cos(angle) * patrolRadiusM, altM, a.z + Math.sin(angle) * patrolRadiusM);
      mesh.position.copy(pos);
      this.group.add(mesh);

      this.fighters.push({
        id: `bandit_${this.fighterSeq++}`,
        spec,
        mesh,
        pos,
        vel: new THREE.Vector3(0, 0, -spec.cruiseSpeedMps),
        headingRad: angle,
        pitchRad: 0,
        bankRad: 0,
        patrolCenter: new THREE.Vector3(a.x, altM, a.z),
        patrolRadiusM,
        patrolAltM: altM,
        patrolAngle: angle,
        fireCooldown: 12 + i * 3,
        alive: true,
      });
    }
  }

  private scrambleFromAirbase(base: MilitaryTargetData): void {
    const idx = this.fighterSeq++;
    const spec = ENEMY_AIRCRAFT_SPECS[idx % ENEMY_AIRCRAFT_SPECS.length];
    const patrolAltM = 2900 + (idx % 3) * 750;
    const patrolRadiusM = 14000 + (idx % 3) * 2500;
    const angle = Math.random() * Math.PI * 2;
    const mesh = buildFighterMesh();
    // Take off directly from the surviving enemy airbase and climb to patrol altitude
    const pos = new THREE.Vector3(base.x, (base.elevationM ?? 20) + 85, base.z);
    mesh.position.copy(pos);
    this.group.add(mesh);

    this.fighters.push({
      id: `bandit_${idx}`,
      spec,
      mesh,
      pos,
      vel: new THREE.Vector3(Math.sin(angle) * spec.cruiseSpeedMps * 0.75, 22, -Math.cos(angle) * spec.cruiseSpeedMps * 0.75),
      headingRad: angle,
      pitchRad: 0.14,
      bankRad: 0,
      patrolCenter: new THREE.Vector3(base.x, patrolAltM, base.z),
      patrolRadiusM,
      patrolAltM,
      patrolAngle: angle,
      fireCooldown: 16,
      alive: true,
    });
  }

  getActiveFighters(): EnemyFighter[] {
    return this.fighters.filter((f) => f.alive);
  }

  getFighterById(id: string): EnemyFighter | null {
    return this.fighters.find((f) => f.id === id && f.alive) ?? null;
  }

  destroyFighter(id: string): EnemyFighter | null {
    const f = this.getFighterById(id);
    if (!f) return null;
    f.alive = false;
    f.mesh.visible = false;
    this.events.onEnemyFighterDestroyed(f);
    return f;
  }

  hasIncomingMissile(): boolean {
    return this.incomingMissiles.some((m) => !m.spoofed);
  }

  private hasLineOfSight(
    fromX: number,
    fromY: number,
    fromZ: number,
    acPos: THREE.Vector3,
    terrain: TerrainQuery,
  ): boolean {
    const steps = 8;
    const startY = fromY + 14;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = fromX + (acPos.x - fromX) * t;
      const pz = fromZ + (acPos.z - fromZ) * t;
      const rayY = startY + (acPos.y - startY) * t;
      if (terrain.sample(px, pz).heightM > rayY + 4) return false;
    }
    return true;
  }

  private launchEnemyMissile(
    name: string,
    guidance: 'radar' | 'ir' | 'dual',
    launcherName: string,
    origin: THREE.Vector3,
    initialDir: THREE.Vector3,
    maxSpeedMps: number,
    turnRateRadS: number,
  ): void {
    // Cap concurrent enemy missiles to keep combat fun and readable (like F-15 SE2!)
    if (this.incomingMissiles.length >= 4) return;
    const mesh = new THREE.Mesh(geoSamMissile, matSamMissile);
    mesh.position.copy(origin);
    this.group.add(mesh);

    const vel = initialDir.clone().normalize().multiplyScalar(Math.min(220, maxSpeedMps * 0.35));
    this.incomingMissiles.push({
      id: `em_${this.missileSeq++}`,
      name,
      guidance,
      launcherName,
      mesh,
      pos: origin.clone(),
      vel,
      maxSpeedMps,
      turnRateRadS,
      ageSec: 0,
      burnSec: 7.5,
      maxLifeSec: 26,
      spoofed: false,
      smokeAccum: 0,
    });
    this.events.onMissileLaunched(name, launcherName);
  }

  update(
    dt: number,
    acPos: THREE.Vector3,
    acVel: THREE.Vector3,
    acOnGround: boolean,
    ecmOn: boolean,
    activeChaff: THREE.Vector3[],
    activeFlares: THREE.Vector3[],
    terrain: TerrainQuery,
    stealthRcsFactor = 1.0,
    playerGLoad = 1.0,
    afterburnerOn = false,
  ): void {
    // 1. Update Ground SAM batteries (search -> lock -> launch)
    // Nap-of-the-Earth (NOE) radar clutter floor: below 49 m (~160 ft) AGL, radar SAMs lose return in ground clutter
    const RADAR_FLOOR_AGL_M = 49;
    const playerGroundH = terrain.sample(acPos.x, acPos.z).heightM;
    const playerAglM = Math.max(0, acPos.y - playerGroundH);
    const belowRadarFloor = playerAglM < RADAR_FLOOR_AGL_M;

    // Afterburner raises IR signature (+35%) and partially degrades stealth RCS; dry thrust on stealth jets lowers IR (-20%)
    const effRcsFactor = afterburnerOn ? Math.min(1.0, stealthRcsFactor + 0.18) : stealthRcsFactor;
    const effIrFactor = afterburnerOn ? 1.35 : stealthRcsFactor < 0.8 ? 0.80 : 1.0;

    if (!acOnGround) {
      for (const s of this.targets) {
        if (this.destroyedIds.has(s.id) || s.samRangeKm <= 0) continue;
        const cd = (this.samCooldowns.get(s.id) ?? 0) - dt;
        if (cd > 0) {
          this.samCooldowns.set(s.id, cd);
          continue;
        }
        const guidance = samGuidance(s.samType);
        if (guidance === 'radar' && belowRadarFloor) {
          this.samLockTimers.set(s.id, 0);
          continue;
        }
        const effRangeM = s.samRangeKm * 1000 * (guidance === 'radar' ? effRcsFactor : effIrFactor);
        const distM = Math.hypot(s.x - acPos.x, s.z - acPos.z);
        if (distM > effRangeM) {
          this.samLockTimers.set(s.id, 0);
          continue;
        }
        const sy = s.category === 'naval_vessel' ? 4 : terrain.sample(s.x, s.z).heightM;
        if (!this.hasLineOfSight(s.x, sy, s.z, acPos, terrain)) {
          this.samLockTimers.set(s.id, 0);
          continue;
        }
        // Build lock (ECM & Stealth slow radar lock acquisition significantly)
        const lockRate = guidance === 'radar' && ecmOn ? 0.52 : 1.0;
        const lockT = (this.samLockTimers.get(s.id) ?? 0) + dt * lockRate;
        if (lockT >= 4.8) {
          this.samLockTimers.set(s.id, 0);
          this.samCooldowns.set(s.id, 18);
          const origin = new THREE.Vector3(s.x, sy + 12, s.z);
          const aim = acPos.clone().sub(origin).normalize();
          aim.y = Math.max(0.35, aim.y);
          this.launchEnemyMissile(s.samType, guidance, s.name, origin, aim, samSpeed(s.samType), 1.35);
        } else {
          this.samLockTimers.set(s.id, lockT);
        }
      }
    }

    // 2. Periodically scramble replacement interceptors from surviving enemy airbases
    this.scrambleTimer -= dt;
    if (this.scrambleTimer <= 0) {
      this.scrambleTimer = 75 + Math.random() * 30;
      const aliveAirbases = this.getAliveEnemyAirbases();
      const maxCap = this.getMaxActiveFighters();
      if (aliveAirbases.length > 0 && this.getActiveFighters().length < maxCap) {
        const base = aliveAirbases[Math.floor(Math.random() * aliveAirbases.length)];
        this.scrambleFromAirbase(base);
      }
    }

    // 3. Update Enemy CAP / Interceptor Fighters
    const interceptRangeM = 48000 * Math.max(0.45, effRcsFactor);
    for (const f of this.fighters) {
      if (!f.alive) continue;
      f.fireCooldown = Math.max(0, f.fireCooldown - dt);

      const distToPlayer = f.pos.distanceTo(acPos);
      let desiredX: number;
      let desiredY: number;
      let desiredZ: number;

      if (!acOnGround && distToPlayer < interceptRangeM) {
        // Intercept player!
        desiredX = acPos.x;
        desiredY = Math.max(terrain.sample(f.pos.x, f.pos.z).heightM + 450, Math.min(9500, acPos.y + 150));
        desiredZ = acPos.z;
      } else {
        // Orbit CAP station
        f.patrolAngle += (f.spec.cruiseSpeedMps / Math.max(4000, f.patrolRadiusM)) * dt;
        desiredX = f.patrolCenter.x + Math.cos(f.patrolAngle) * f.patrolRadiusM;
        desiredY = f.patrolAltM;
        desiredZ = f.patrolCenter.z + Math.sin(f.patrolAngle) * f.patrolRadiusM;
      }

      const dx = desiredX - f.pos.x;
      const dz = desiredZ - f.pos.z;
      const desiredHdg = Math.atan2(dx, -dz);
      let diff = desiredHdg - f.headingRad;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const maxTurn = f.spec.turnRateRadS * dt;
      const turnStep = Math.max(-maxTurn, Math.min(maxTurn, diff));
      f.headingRad += turnStep;
      f.bankRad += (Math.max(-1.05, Math.min(1.05, -diff * 1.4)) - f.bankRad) * Math.min(1, dt * 3);

      const altErr = desiredY - f.pos.y;
      const targetPitch = Math.max(-0.28, Math.min(0.28, altErr * 0.00045));
      f.pitchRad += (targetPitch - f.pitchRad) * Math.min(1, dt * 2.5);

      const cosP = Math.cos(f.pitchRad);
      f.vel.set(
        Math.sin(f.headingRad) * cosP * f.spec.cruiseSpeedMps,
        Math.sin(f.pitchRad) * f.spec.cruiseSpeedMps,
        -Math.cos(f.headingRad) * cosP * f.spec.cruiseSpeedMps,
      );
      f.pos.addScaledVector(f.vel, dt);
      const groundHere = terrain.sample(f.pos.x, f.pos.z).heightM;
      if (f.pos.y < groundHere + 250) f.pos.y = groundHere + 250;

      f.mesh.position.copy(f.pos);
      f.mesh.rotation.set(f.pitchRad, -f.headingRad, f.bankRad, 'YXZ');

      // Fire A/A missile if player is in front cone and within range
      if (!acOnGround && f.fireCooldown <= 0 && distToPlayer < f.spec.missileRangeM && distToPlayer > 1800) {
        if (Math.abs(diff) < 28 * DEG_TO_RAD) {
          f.fireCooldown = 16;
          const aim = acPos.clone().sub(f.pos).normalize();
          this.launchEnemyMissile(
            f.spec.missileName,
            f.spec.missileGuidance,
            `${f.spec.type} ${f.spec.natoName}`,
            f.pos.clone().addScaledVector(aim, 12),
            aim,
            f.spec.missileSpeedMps,
            1.45,
          );
        }
      }
    }

    // 3. Update Incoming Enemy Missiles + Countermeasure Spoofing
    for (let i = this.incomingMissiles.length - 1; i >= 0; i--) {
      const m = this.incomingMissiles[i];
      m.ageSec += dt;

      const distToPlayerNow = m.pos.distanceTo(acPos);
      const spd = m.vel.length();
      _dir.copy(m.vel).normalize();

      if (!m.spoofed) {
        // 1) Check Chaff / Flares proximity spoofing (immediately silences launch warning & RWR tone)
        // IR (yellow) -> Flares; Radar (red) -> Chaff; Dual (yellow/red) -> resistant to decoys unless ECM is ON + maneuver
        const decoys =
          m.guidance === 'ir'
            ? activeFlares
            : m.guidance === 'radar'
              ? activeChaff
              : [...activeChaff, ...activeFlares];
        for (const dPos of decoys) {
          if (m.pos.distanceTo(dPos) < 2200) {
            const spoofChance =
              m.guidance === 'dual'
                ? ecmOn
                  ? 0.62
                  : 0.14
                : m.guidance === 'radar'
                  ? ecmOn
                    ? 0.94
                    : 0.80
                  : afterburnerOn
                    ? 0.55
                    : 0.82;
            if (Math.random() < spoofChance) {
              m.spoofed = true;
              // Veer missile off-course toward decoy so player visually sees it miss
              _dir.x += (Math.random() - 0.5) * 0.45;
              _dir.y += (Math.random() - 0.5) * 0.25;
              _dir.normalize();
              this.events.onMissileEvaded(m.name);
              break;
            }
          }
        }
        // 2) Check terrain masking & low-altitude ground clutter (< 160 ft AGL) for radar missiles
        if (!m.spoofed && m.guidance === 'radar' && m.ageSec > 1.2) {
          if (belowRadarFloor || !this.hasLineOfSight(m.pos.x, m.pos.y, m.pos.z, acPos, terrain)) {
            m.spoofed = true;
            this.events.onMissileEvaded(m.name);
          }
        }
        // 3) Simplified F-15 SE2 break-turn evasion & overshoot (reliable, arcade-friendly escape maneuver)
        if (!m.spoofed && m.ageSec > 0.8 && distToPlayerNow < 2600) {
          _toPlayer.copy(acPos).sub(m.pos).normalize();
          const acSpd = acVel.length();
          // Overshoot check: missile passed the aircraft and cannot turn 180 deg back
          if (distToPlayerNow < 750 && _dir.dot(_toPlayer) < 0.25) {
            m.spoofed = true;
            this.events.onMissileEvaded(m.name);
          } else if (acSpd > 95 && Math.abs(playerGLoad) >= 2.8 && distToPlayerNow < 2400) {
            // Turning ~45°..135° across missile flight path with moderate-to-hard G breaks lock
            const aspectCos = Math.abs(
              (_toPlayer.x * acVel.x + _toPlayer.y * acVel.y + _toPlayer.z * acVel.z) / acSpd,
            );
            if (aspectCos < 0.72) {
              const breakChance = Math.min(0.98, dt * (3.8 + (Math.abs(playerGLoad) - 2.6) * 0.85));
              if (Math.random() < breakChance) {
                m.spoofed = true;
                this.events.onMissileEvaded(m.name);
              }
            }
          }
        }
      }

      if (!m.spoofed) {
        // Lead-pursuit proportional navigation toward player
        const leadT = Math.min(2.5, distToPlayerNow / Math.max(250, spd));
        _toPlayer.copy(acPos).addScaledVector(acVel, leadT * 0.65).sub(m.pos).normalize();
        const agility = m.ageSec < m.burnSec ? m.turnRateRadS : m.turnRateRadS * 0.55;
        _dir.lerp(_toPlayer, Math.min(1, agility * dt)).normalize();
      }

      let nextSpd = spd;
      if (m.ageSec < m.burnSec) {
        nextSpd = Math.min(m.maxSpeedMps, spd + 280 * dt);
        m.smokeAccum += dt;
        if (m.smokeAccum >= 0.055 && this.smokePuffs.length < 180) {
          m.smokeAccum = 0;
          const puff = new THREE.Mesh(geoSamPuff, matSamTrail);
          puff.position.copy(m.pos);
          this.group.add(puff);
          this.smokePuffs.push({ mesh: puff, age: 0 });
        }
      } else {
        nextSpd = Math.max(140, spd - 32 * dt);
      }

      m.vel.copy(_dir).multiplyScalar(nextSpd);
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      _lookAt.copy(m.pos).add(m.vel);
      m.mesh.lookAt(_lookAt);

      const distToAc = m.pos.distanceTo(acPos);
      const groundH = terrain.sample(m.pos.x, m.pos.z).heightM;
      if (!m.spoofed && distToAc < 32) {
        // Proximity fuze hit on player F-15E!
        const dmg = 45 + Math.round(Math.random() * 20);
        this.events.onPlayerHit(dmg, m.name, m.launcherName);
        this.group.remove(m.mesh);
        this.incomingMissiles.splice(i, 1);
      } else if (m.pos.y <= groundH + 1 || m.ageSec >= m.maxLifeSec) {
        if (!m.spoofed) this.events.onMissileEvaded(m.name);
        this.group.remove(m.mesh);
        this.incomingMissiles.splice(i, 1);
      }
    }

    // 4. Friendly Base Air Defense (MIM-104 Patriot / Carrier RIM-7 Sea Sparrow) protecting coalition bases
    for (const base of this.friendlyBases) {
      if (base.cooldownSec > 0) {
        base.cooldownSec = Math.max(0, base.cooldownSec - dt);
        continue;
      }
      // Find closest alive hostile fighter inside friendly SAM umbrella that isn't already engaged
      let bestBandit: EnemyFighter | null = null;
      let bestDist = base.rangeM;
      for (const f of this.fighters) {
        if (!f.alive) continue;
        const d = Math.hypot(f.pos.x - base.x, f.pos.z - base.z);
        if (d > bestDist) continue;
        if (this.friendlySamMissiles.some((fm) => fm.targetId === f.id)) continue;
        bestDist = d;
        bestBandit = f;
      }
      if (bestBandit) {
        base.cooldownSec = 14;
        const samName = base.isCarrier ? 'RIM-7 Sea Sparrow' : 'MIM-104 Patriot';
        const origin = new THREE.Vector3(base.x, base.y + 16, base.z);
        const aim = bestBandit.pos.clone().sub(origin).normalize();
        const mesh = new THREE.Mesh(geoSamMissile, matFriendlySamMissile);
        mesh.position.copy(origin);
        this.group.add(mesh);
        this.friendlySamMissiles.push({
          id: `fsam_${this.missileSeq++}`,
          name: samName,
          baseName: base.icao || base.name,
          targetId: bestBandit.id,
          mesh,
          pos: origin,
          vel: aim.multiplyScalar(320),
          maxSpeedMps: 980,
          turnRateRadS: 4.8,
          ageSec: 0,
          burnSec: 20,
          maxLifeSec: 36,
          smokeAccum: 0,
        });
        this.events.onFriendlySamLaunched?.(
          base.icao || base.name,
          samName,
          `${bestBandit.spec.type} ${bestBandit.spec.natoName}`,
        );
      }
    }

    // 4b. Update Friendly Base SAM Interceptors
    for (let i = this.friendlySamMissiles.length - 1; i >= 0; i--) {
      const fm = this.friendlySamMissiles[i];
      fm.ageSec += dt;
      const target = this.fighters.find((f) => f.id === fm.targetId && f.alive);
      const spd = fm.vel.length();
      _dir.copy(fm.vel).normalize();

      if (target) {
        const distToTarget = fm.pos.distanceTo(target.pos);
        const leadT = Math.min(2.2, distToTarget / Math.max(300, spd));
        _toPlayer.copy(target.pos).addScaledVector(target.vel, leadT * 0.78).sub(fm.pos).normalize();
        _dir.lerp(_toPlayer, Math.min(1, fm.turnRateRadS * dt)).normalize();
      }

      const nextSpd =
        fm.ageSec < fm.burnSec
          ? Math.min(fm.maxSpeedMps, spd + 380 * dt)
          : Math.max(220, spd - 30 * dt);
      fm.vel.copy(_dir).multiplyScalar(nextSpd);
      fm.pos.addScaledVector(fm.vel, dt);
      fm.mesh.position.copy(fm.pos);
      _lookAt.copy(fm.pos).add(fm.vel);
      fm.mesh.lookAt(_lookAt);

      if (fm.ageSec < fm.burnSec) {
        fm.smokeAccum += dt;
        if (fm.smokeAccum >= 0.055 && this.smokePuffs.length < 180) {
          fm.smokeAccum = 0;
          const puff = new THREE.Mesh(geoSamPuff, matFriendlySamTrail);
          puff.position.copy(fm.pos);
          this.group.add(puff);
          this.smokePuffs.push({ mesh: puff, age: 0 });
        }
      }

      const groundH = terrain.sample(fm.pos.x, fm.pos.z).heightM;
      if (target && fm.pos.distanceTo(target.pos) < 65) {
        // Direct intercept kill!
        target.alive = false;
        target.mesh.visible = false;
        this.events.onFriendlySamKill?.(target, fm.baseName, fm.name);
        this.group.remove(fm.mesh);
        this.friendlySamMissiles.splice(i, 1);
      } else if (!target || fm.pos.y <= groundH + 1 || fm.ageSec >= fm.maxLifeSec) {
        this.group.remove(fm.mesh);
        this.friendlySamMissiles.splice(i, 1);
      }
    }

    // 5. Update missile smoke puffs
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const p = this.smokePuffs[i];
      p.age += dt;
      p.mesh.scale.setScalar(1 + p.age * 3.5);
      if (p.age > 1.5) {
        this.group.remove(p.mesh);
        this.smokePuffs.splice(i, 1);
      }
    }
  }

  /** Relative bearings of incoming missiles for TEWS RWR launch alerts */
  getIncomingRwrAlerts(acPos: THREE.Vector3, headingDeg: number): { code: string; relBearingDeg: number; name: string }[] {
    const out: { code: string; relBearingDeg: number; name: string }[] = [];
    for (const m of this.incomingMissiles) {
      if (m.spoofed) continue;
      const dx = m.pos.x - acPos.x;
      const dz = m.pos.z - acPos.z;
      const brg = ((Math.atan2(dx, -dz) * RAD_TO_DEG) + 360) % 360;
      let rel = brg - headingDeg;
      while (rel > 180) rel -= 360;
      while (rel < -180) rel += 360;
      out.push({ code: 'M', relBearingDeg: rel, name: m.name });
    }
    return out;
  }

  reset(): void {
    for (const m of this.incomingMissiles) this.group.remove(m.mesh);
    for (const fm of this.friendlySamMissiles) this.group.remove(fm.mesh);
    for (const p of this.smokePuffs) this.group.remove(p.mesh);
    this.incomingMissiles.length = 0;
    this.friendlySamMissiles.length = 0;
    this.smokePuffs.length = 0;
    this.samLockTimers.clear();
    this.samCooldowns.clear();
    for (const b of this.friendlyBases) b.cooldownSec = 0;
    for (const f of this.fighters) {
      f.alive = true;
      f.mesh.visible = true;
      f.fireCooldown = 12;
      f.pos.set(
        f.patrolCenter.x + Math.cos(f.patrolAngle) * f.patrolRadiusM,
        f.patrolAltM,
        f.patrolCenter.z + Math.sin(f.patrolAngle) * f.patrolRadiusM,
      );
    }
  }
}
