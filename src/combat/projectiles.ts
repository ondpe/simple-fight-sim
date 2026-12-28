import * as THREE from 'three';
import { G } from '../physics/atmosphere';
import type { TerrainQuery } from '../physics/terrainQuery';
import type { MilitaryTargetData } from '../world/types';
import type { WeaponSpec } from './weapons';

interface ActiveOrdnance {
  spec: WeaponSpec;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  ageSec: number;
  maxLifeSec: number;
  targetPos: THREE.Vector3 | null;
  targetId: string | null;
  airTargetId: string | null;
  smokeAccum: number;
}

interface ActiveTracer {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  ageSec: number;
}

interface ActiveCountermeasure {
  kind: 'chaff' | 'flare';
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  ageSec: number;
  maxLifeSec: number;
}

interface ActiveExplosion {
  group: THREE.Group;
  fireball: THREE.Mesh;
  smoke: THREE.Mesh;
  ageSec: number;
  maxLifeSec: number;
  scale: number;
}

interface SmokePuff {
  mesh: THREE.Mesh;
  ageSec: number;
  maxLifeSec: number;
}

export interface CombatEvents {
  onTargetDestroyed: (target: MilitaryTargetData) => void;
}

const geoMissile = new THREE.CylinderGeometry(0.18, 0.22, 3.6, 6);
geoMissile.rotateX(Math.PI / 2);
const geoBomb = new THREE.CylinderGeometry(0.24, 0.28, 2.4, 6);
geoBomb.rotateX(Math.PI / 2);
const geoTracer = new THREE.BoxGeometry(0.14, 0.14, 4.5);
const geoFlare = new THREE.SphereGeometry(0.65, 6, 6);
const geoChaff = new THREE.OctahedronGeometry(1.4, 0);
const geoPuff = new THREE.DodecahedronGeometry(1.1, 0);
const geoFireball = new THREE.IcosahedronGeometry(1, 1);

const matMissile = new THREE.MeshLambertMaterial({ color: '#e6e8ec', flatShading: true });
const matBomb = new THREE.MeshLambertMaterial({ color: '#4c5743', flatShading: true });
const matTracer = new THREE.MeshBasicMaterial({ color: '#ffdf5e' });
const matFlare = new THREE.MeshBasicMaterial({ color: '#ffae2b' });
const matChaff = new THREE.MeshBasicMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.72 });
const matTrail = new THREE.MeshBasicMaterial({ color: '#e2e8f0', transparent: true, opacity: 0.55 });
const matFire = new THREE.MeshBasicMaterial({ color: '#ff7722', transparent: true, opacity: 0.92 });
const matSmoke = new THREE.MeshLambertMaterial({ color: '#2b2927', transparent: true, opacity: 0.75, flatShading: true });

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _toTgt = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

export class CombatWorldSystem {
  readonly group = new THREE.Group();
  private readonly ordnance: ActiveOrdnance[] = [];
  private readonly tracers: ActiveTracer[] = [];
  private readonly countermeasures: ActiveCountermeasure[] = [];
  private readonly explosions: ActiveExplosion[] = [];
  private readonly smokePuffs: SmokePuff[] = [];

  private readonly targets: MilitaryTargetData[];
  private readonly destroyedIds: Set<string>;
  private readonly events: CombatEvents;

  score = 0;
  targetsDestroyedCount = 0;
  private statusMsg = '';
  private statusTimer = 0;
  private gunCooldown = 0;
  private pylonSide = 1;

  constructor(targets: MilitaryTargetData[], destroyedIds: Set<string>, events: CombatEvents) {
    this.targets = targets;
    this.destroyedIds = destroyedIds;
    this.events = events;
  }

  postMessage(msg: string, durationSec = 3.2): void {
    this.statusMsg = msg;
    this.statusTimer = durationSec;
  }

  getStatusMessage(): string {
    return this.statusTimer > 0 ? this.statusMsg : '';
  }

  /** Returns active flares/chaff positions (used by Phase 4 enemy missile decoying) */
  getActiveCountermeasures(kind: 'chaff' | 'flare'): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const c of this.countermeasures) {
      if (c.kind === kind) out.push(c.pos);
    }
    return out;
  }

  /** Returns active friendly missiles/bombs in flight for HUD green tracking squares */
  getActiveOrdnancePositions(): { pos: THREE.Vector3; label: string }[] {
    return this.ordnance.map((o) => ({ pos: o.pos, label: o.spec.shortName }));
  }

  fireWeapon(
    spec: WeaponSpec,
    acPos: THREE.Vector3,
    acVel: THREE.Vector3,
    acQuat: THREE.Quaternion,
    lockedTarget: MilitaryTargetData | null,
    terrain: TerrainQuery,
    lockedAirTarget: { id: string; pos: THREE.Vector3 } | null = null,
  ): boolean {
    _fwd.set(0, 0, -1).applyQuaternion(acQuat);
    _right.set(1, 0, 0).applyQuaternion(acQuat);
    _up.set(0, 1, 0).applyQuaternion(acQuat);

    // Spawn slightly below wing pylon (alternating left/right)
    this.pylonSide = -this.pylonSide;
    const spawnPos = acPos
      .clone()
      .addScaledVector(_right, this.pylonSide * 2.4)
      .addScaledVector(_up, -1.3)
      .addScaledVector(_fwd, 2.5);

    const isBomb = spec.burnTimeSec === 0;
    const mesh = new THREE.Mesh(isBomb ? geoBomb : geoMissile, isBomb ? matBomb : matMissile);
    mesh.position.copy(spawnPos);
    mesh.quaternion.copy(acQuat);
    this.group.add(mesh);

    const vel = acVel.clone();
    if (!isBomb) {
      // Initial rail boost — always faster than launching aircraft
      vel.addScaledVector(_fwd, 120);
    } else {
      // Gentle ejector rack downward kick
      vel.addScaledVector(_up, -1.5);
    }

    let targetPos: THREE.Vector3 | null = null;
    let targetId: string | null = null;
    let airTargetId: string | null = null;
    if (spec.domain === 'AA' && lockedAirTarget) {
      targetPos = lockedAirTarget.pos.clone();
      airTargetId = lockedAirTarget.id;
    } else if (lockedTarget && !this.destroyedIds.has(lockedTarget.id) && spec.guidance !== 'ccip') {
      const ty = lockedTarget.category === 'naval_vessel' ? 4 : terrain.sample(lockedTarget.x, lockedTarget.z).heightM + 5;
      targetPos = new THREE.Vector3(lockedTarget.x, ty, lockedTarget.z);
      targetId = lockedTarget.id;
    }

    this.ordnance.push({
      spec,
      mesh,
      pos: spawnPos,
      vel,
      ageSec: 0,
      maxLifeSec: isBomb ? 35 : 75,
      targetPos,
      targetId,
      airTargetId,
      smokeAccum: 0,
    });
    return true;
  }

  tryFireGun(
    dt: number,
    acPos: THREE.Vector3,
    acVel: THREE.Vector3,
    acQuat: THREE.Quaternion,
  ): boolean {
    this.gunCooldown -= dt;
    if (this.gunCooldown > 0) return false;
    this.gunCooldown = 0.055; // ~18 visible tracer bursts/sec representing 6000 rpm M61 Vulcan

    _fwd.set(0, 0, -1).applyQuaternion(acQuat);
    _right.set(1, 0, 0).applyQuaternion(acQuat);
    _up.set(0, 1, 0).applyQuaternion(acQuat);

    const spawnPos = acPos
      .clone()
      .addScaledVector(_right, 1.35)
      .addScaledVector(_up, -0.35)
      .addScaledVector(_fwd, 6.0);

    // Slight realistic dispersion
    const spread = 0.0045;
    const dir = _fwd
      .clone()
      .addScaledVector(_right, (Math.random() - 0.5) * spread)
      .addScaledVector(_up, (Math.random() - 0.5) * spread)
      .normalize();

    const vel = acVel.clone().addScaledVector(dir, 1030);
    const mesh = new THREE.Mesh(geoTracer, matTracer);
    mesh.position.copy(spawnPos);
    _lookTarget.copy(spawnPos).add(vel);
    mesh.lookAt(_lookTarget);
    this.group.add(mesh);

    this.tracers.push({ mesh, pos: spawnPos, vel, ageSec: 0 });
    return true;
  }

  deployCountermeasure(
    kind: 'chaff' | 'flare',
    acPos: THREE.Vector3,
    acVel: THREE.Vector3,
    acQuat: THREE.Quaternion,
  ): void {
    _right.set(1, 0, 0).applyQuaternion(acQuat);
    _up.set(0, 1, 0).applyQuaternion(acQuat);
    _fwd.set(0, 0, -1).applyQuaternion(acQuat);

    for (const side of [-1, 1]) {
      const pos = acPos
        .clone()
        .addScaledVector(_right, side * 1.4)
        .addScaledVector(_up, -1.2)
        .addScaledVector(_fwd, -4.5);
      const vel = acVel
        .clone()
        .addScaledVector(_right, side * (8 + Math.random() * 5))
        .addScaledVector(_up, -14 - Math.random() * 6)
        .addScaledVector(_fwd, -15);
      const mesh = new THREE.Mesh(kind === 'flare' ? geoFlare : geoChaff, kind === 'flare' ? matFlare : matChaff);
      mesh.position.copy(pos);
      this.group.add(mesh);
      this.countermeasures.push({
        kind,
        mesh,
        pos,
        vel,
        ageSec: 0,
        maxLifeSec: kind === 'flare' ? 3.6 : 4.2,
      });
    }
    this.postMessage(kind === 'flare' ? 'FLARES DEPLOYED' : 'CHAFF DEPLOYED', 1.8);
  }

  spawnExplosion(pos: THREE.Vector3, scale = 1.0): void {
    const g = new THREE.Group();
    g.position.copy(pos);
    const fireball = new THREE.Mesh(geoFireball, matFire.clone());
    const smoke = new THREE.Mesh(geoPuff, matSmoke.clone());
    g.add(fireball, smoke);
    this.group.add(g);
    this.explosions.push({
      group: g,
      fireball,
      smoke,
      ageSec: 0,
      maxLifeSec: 2.2 * Math.sqrt(scale),
      scale,
    });
  }

  private spawnTrailPuff(pos: THREE.Vector3): void {
    if (this.smokePuffs.length > 260) return;
    const mesh = new THREE.Mesh(geoPuff, matTrail);
    mesh.position.copy(pos);
    mesh.scale.setScalar(0.8);
    this.group.add(mesh);
    this.smokePuffs.push({ mesh, ageSec: 0, maxLifeSec: 1.6 });
  }

  private readonly targetHp = new Map<string, number>();

  private detonateAt(pos: THREE.Vector3, blastRadiusM: number, terrain: TerrainQuery, explosionScale = 1.0): void {
    this.spawnExplosion(pos, explosionScale);
    for (const t of this.targets) {
      if (this.destroyedIds.has(t.id)) continue;
      const ty = t.category === 'naval_vessel' ? 4 : terrain.sample(t.x, t.z).heightM;
      const dist = Math.hypot(t.x - pos.x, t.z - pos.z);
      const vertDist = Math.abs(ty - pos.y);
      // Generous F-15 SE2 sim-lite hit radius: weapon blast + target compound footprint
      const killDist = Math.max(blastRadiusM, Math.min(180, t.radiusM * 0.45));
      if (dist <= killDist && vertDist <= 90) {
        const currentHp = this.targetHp.get(t.id) ?? (t.hp ?? 1);
        const remHp = currentHp - 1;
        if (remHp > 0) {
          this.targetHp.set(t.id, remHp);
          this.spawnExplosion(new THREE.Vector3(t.x, ty + 8, t.z), 1.5);
          this.postMessage(`TARGET DAMAGED! ${t.name.toUpperCase()} (${remHp} MORE HIT REQUIRED)`, 3.5);
        } else {
          this.targetHp.delete(t.id);
          this.destroyedIds.add(t.id);
          this.score += t.points;
          this.targetsDestroyedCount++;
          this.events.onTargetDestroyed(t);
          this.spawnExplosion(new THREE.Vector3(t.x, ty + 8, t.z), 2.2);
          this.postMessage(`DIRECT HIT! ${t.name.toUpperCase()} DESTROYED (+${t.points} PTS)`, 4.5);
        }
      }
    }
  }

  update(
    dt: number,
    terrain: TerrainQuery,
    airTargets: { id: string; pos: THREE.Vector3; vel?: THREE.Vector3; label: string; points: number }[] = [],
    onAirTargetHit?: (id: string) => void,
  ): void {
    if (this.statusTimer > 0) this.statusTimer = Math.max(0, this.statusTimer - dt);

    // 1. Update missiles & bombs
    for (let i = this.ordnance.length - 1; i >= 0; i--) {
      const o = this.ordnance[i];
      o.ageSec += dt;
      const isBomb = o.spec.burnTimeSec === 0;

      // Refresh live position & velocity of moving air target
      let liveAirVel: THREE.Vector3 | null = null;
      if (o.airTargetId) {
        const liveAir = airTargets.find((a) => a.id === o.airTargetId);
        if (liveAir) {
          o.targetPos = liveAir.pos;
          liveAirVel = liveAir.vel ?? null;
        } else {
          o.targetPos = null;
          o.airTargetId = null;
        }
      }

      if (isBomb) {
        o.vel.y -= G * dt;
        // Laser-guided bomb (GBU-12) steers toward locked target
        if (o.spec.guidance === 'lgb' && o.targetPos) {
          _toTgt.subVectors(o.targetPos, o.pos);
          const dist = _toTgt.length();
          if (dist > 15) {
            const spd = o.vel.length();
            _dir.copy(o.vel).normalize();
            _toTgt.normalize();
            const steer = Math.min(1, o.spec.turnRateRadS * dt);
            _dir.lerp(_toTgt, steer).normalize();
            o.vel.copy(_dir).multiplyScalar(spd);
          }
        }
      } else {
        // Powered rocket missile (boost -> coast)
        const spd = Math.max(120, o.vel.length());
        _dir.copy(o.vel).normalize();
        if (o.targetPos) {
          let aimX = o.targetPos.x;
          let aimY = o.targetPos.y;
          let aimZ = o.targetPos.z;
          const rawDist = o.pos.distanceTo(o.targetPos);

          // Lead-pursuit intercept for moving air targets (prevents tail-chase miss & endless orbiting)
          if (o.spec.domain === 'AA' && liveAirVel && rawDist > 80) {
            const tGo = Math.min(4.5, rawDist / Math.max(300, spd));
            aimX += liveAirVel.x * tGo * 0.92;
            aimY += liveAirVel.y * tGo * 0.92;
            aimZ += liveAirVel.z * tGo * 0.92;
          }

          const horizDist = Math.hypot(aimX - o.pos.x, aimZ - o.pos.z);

          // Lofted terrain-clearance cruise for HARM (arm) & Maverick (eo) so hilly terrain (e.g. Fulda Gap) never blocks the shot
          if ((o.spec.guidance === 'arm' || o.spec.guidance === 'eo') && horizDist > 2800) {
            const lookAhead = Math.min(2200, horizDist * 0.45);
            const invH = 1 / Math.max(1, horizDist);
            const sampleX = o.pos.x + (aimX - o.pos.x) * invH * lookAhead;
            const sampleZ = o.pos.z + (aimZ - o.pos.z) * invH * lookAhead;
            const groundAhead = Math.max(
              terrain.sample(o.pos.x, o.pos.z).heightM,
              terrain.sample(sampleX, sampleZ).heightM,
            );
            const loftM = o.spec.guidance === 'arm' ? Math.min(1800, horizDist * 0.12) : Math.min(650, horizDist * 0.06);
            aimY = Math.max(aimY + loftM, groundAhead + 280);
          }

          _toTgt.set(aimX - o.pos.x, aimY - o.pos.y, aimZ - o.pos.z);
          const dist = _toTgt.length();
          if (dist > 5) {
            _toTgt.normalize();
            const dot = Math.max(-1, Math.min(1, _dir.dot(_toTgt)));
            const angle = Math.acos(dot);
            const turnBoost = o.spec.domain === 'AA' && rawDist < 2200 ? 1.7 : 1.0;
            const maxStep = o.spec.turnRateRadS * turnBoost * dt;
            if (angle <= maxStep || angle < 0.001) {
              _dir.copy(_toTgt);
            } else {
              const frac = Math.min(1, maxStep / angle);
              _dir.lerp(_toTgt, frac).normalize();
            }
          }
        }
        let nextSpd = spd;
        if (o.ageSec < o.spec.burnTimeSec) {
          nextSpd = Math.min(o.spec.maxSpeedMps, spd + 320 * dt);
          o.smokeAccum += dt;
          if (o.smokeAccum >= 0.045) {
            o.smokeAccum = 0;
            this.spawnTrailPuff(o.pos);
          }
        } else {
          // Gentle coasting drag so long-range missiles (Maverick/HARM/AMRAAM) reliably reach full range
          const minCoast = Math.max(340, o.spec.maxSpeedMps * 0.58);
          nextSpd = Math.max(minCoast, spd - 6 * dt);
        }
        o.vel.copy(_dir).multiplyScalar(nextSpd);
      }

      o.pos.addScaledVector(o.vel, dt);
      o.mesh.position.copy(o.pos);
      _lookTarget.copy(o.pos).add(o.vel);
      o.mesh.lookAt(_lookTarget);

      // Check A/A proximity fuze against live enemy fighters
      let airKill = false;
      if (o.spec.domain === 'AA') {
        const aaFuze = Math.max(58, o.spec.blastRadiusM * 2.1, o.vel.length() * dt * 0.95);
        for (const a of airTargets) {
          if (o.pos.distanceTo(a.pos) < aaFuze) {
            this.spawnExplosion(a.pos, 1.8);
            this.score += a.points;
            onAirTargetHit?.(a.id);
            this.postMessage(`SPLASH ONE! ${a.label.toUpperCase()} SHOT DOWN (+${a.points} PTS)`, 4.5);
            airKill = true;
            break;
          }
        }
      }

      const groundH = terrain.sample(o.pos.x, o.pos.z).heightM;
      const proxRadius = Math.max(38, o.spec.blastRadiusM * 0.65, o.vel.length() * dt * 0.9);
      const hitTargetProximity =
        !o.airTargetId &&
        o.targetPos !== null &&
        o.pos.distanceTo(o.targetPos) < proxRadius;
      if (airKill || o.pos.y <= groundH + 1.2 || hitTargetProximity || o.ageSec >= o.maxLifeSec) {
        if (!airKill && (o.pos.y <= groundH + 1.2 || hitTargetProximity)) {
          const detPos =
            hitTargetProximity && o.targetPos
              ? new THREE.Vector3(o.targetPos.x, Math.max(groundH + 2, o.targetPos.y), o.targetPos.z)
              : new THREE.Vector3(o.pos.x, Math.max(groundH + 2, o.pos.y), o.pos.z);
          this.detonateAt(
            detPos,
            o.spec.blastRadiusM,
            terrain,
            isBomb ? 1.5 : 1.25,
          );
        }
        this.group.remove(o.mesh);
        this.ordnance.splice(i, 1);
      }
    }

    // 2. Update 20mm Vulcan tracers (hits both air and ground targets!)
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.ageSec += dt;
      tr.vel.y -= G * dt;
      tr.pos.addScaledVector(tr.vel, dt);
      tr.mesh.position.copy(tr.pos);

      let airHit = false;
      for (const a of airTargets) {
        if (tr.pos.distanceTo(a.pos) < 34) {
          this.spawnExplosion(a.pos, 1.6);
          this.score += a.points;
          onAirTargetHit?.(a.id);
          this.postMessage(`GUNS KILL! ${a.label.toUpperCase()} SHOT DOWN (+${a.points} PTS)`, 4.5);
          airHit = true;
          break;
        }
      }

      const groundH = terrain.sample(tr.pos.x, tr.pos.z).heightM;
      if (airHit || tr.pos.y <= groundH + 0.5 || tr.ageSec > 2.6) {
        if (!airHit && tr.pos.y <= groundH + 0.5) {
          this.detonateAt(new THREE.Vector3(tr.pos.x, groundH + 1, tr.pos.z), 24, terrain, 0.25);
        }
        this.group.remove(tr.mesh);
        this.tracers.splice(i, 1);
      }
    }

    // 3. Update Chaff & Flares
    for (let i = this.countermeasures.length - 1; i >= 0; i--) {
      const c = this.countermeasures[i];
      c.ageSec += dt;
      c.vel.multiplyScalar(Math.max(0, 1 - (c.kind === 'chaff' ? 1.8 : 0.65) * dt));
      c.vel.y -= (c.kind === 'chaff' ? 1.8 : G * 0.85) * dt;
      c.pos.addScaledVector(c.vel, dt);
      c.mesh.position.copy(c.pos);
      if (c.kind === 'chaff') {
        c.mesh.scale.setScalar(1 + c.ageSec * 2.2);
      }
      if (c.ageSec >= c.maxLifeSec) {
        this.group.remove(c.mesh);
        this.countermeasures.splice(i, 1);
      }
    }

    // 4. Update Explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.ageSec += dt;
      const t = ex.ageSec / ex.maxLifeSec;
      const fbScale = (6 + t * 44) * ex.scale;
      ex.fireball.scale.setScalar(fbScale);
      (ex.fireball.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t * 1.35) * 0.92);
      const smScale = (8 + t * 55) * ex.scale;
      ex.smoke.scale.setScalar(smScale);
      ex.smoke.position.y = t * 42 * ex.scale;
      (ex.smoke.material as THREE.MeshLambertMaterial).opacity = Math.max(0, (1 - t) * 0.72);
      if (ex.ageSec >= ex.maxLifeSec) {
        this.group.remove(ex.group);
        this.explosions.splice(i, 1);
      }
    }

    // 5. Update Missile Smoke Trails
    for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
      const p = this.smokePuffs[i];
      p.ageSec += dt;
      const t = p.ageSec / p.maxLifeSec;
      p.mesh.scale.setScalar(0.8 + t * 4.5);
      if (p.ageSec >= p.maxLifeSec) {
        this.group.remove(p.mesh);
        this.smokePuffs.splice(i, 1);
      }
    }
  }

  reset(): void {
    for (const o of this.ordnance) this.group.remove(o.mesh);
    for (const tr of this.tracers) this.group.remove(tr.mesh);
    for (const c of this.countermeasures) this.group.remove(c.mesh);
    for (const ex of this.explosions) this.group.remove(ex.group);
    for (const p of this.smokePuffs) this.group.remove(p.mesh);
    this.ordnance.length = 0;
    this.tracers.length = 0;
    this.countermeasures.length = 0;
    this.explosions.length = 0;
    this.smokePuffs.length = 0;
    this.score = 0;
    this.targetsDestroyedCount = 0;
    this.statusMsg = '';
    this.statusTimer = 0;
  }
}
