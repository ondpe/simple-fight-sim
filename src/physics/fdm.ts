import * as THREE from 'three';
import type { AeroSurfaceSpec, AircraftSpec, SpeedBrakeMode } from '../aircraft/types';
import {
  DEG_TO_RAD,
  G,
  M_TO_FT,
  MPS_TO_FPM,
  MPS_TO_KT,
  RAD_TO_DEG,
  sampleISA,
  tasToIas,
} from './atmosphere';
import type { TerrainQuery } from './terrainQuery';
import type { WindSample } from '../world/weather';

const ZERO_WIND: WindSample = { x: 0, y: 0, z: 0, speedKt: 0, fromDeg: 0 };

export interface ControlInputs {
  /** Pitch stick [-1..+1]: positive = pull back (nose up) */
  pitch: number;
  /** Roll stick [-1..+1]: positive = bank right */
  roll: number;
  /** Rudder [-1..+1]: positive = right rudder (yaw right) */
  yaw: number;
  /** Elevator trim [-1..+1]: positive = nose up */
  trim: number;
  /** Engine running toggle (0 key) */
  engineOn: boolean;
  /** Throttle [0..1] (keys 1..9 -> 0%..100%) */
  throttle: number;
  /** Flap notch index */
  flapNotch: number;
  /** Desired gear down state (G key if retractable) */
  gearDown: boolean;
  /** Speed brakes / ground spoilers mode (B key if equipped) */
  speedBrakeMode: SpeedBrakeMode;
  /** Left toe brake [0..1] (comma key) */
  brakeLeft: number;
  /** Right toe brake [0..1] (period key) */
  brakeRight: number;
  /** Parking brake engaged (Space key) */
  parkingBrake: boolean;
  /** Auto-rudder yaw coordination helper */
  autoYaw: boolean;
}

export interface AircraftTelemetry {
  iasKt: number;
  tasKt: number;
  gsKt: number;
  altitudeFt: number;
  aglFt: number;
  vsiFpm: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  aoaDeg: number;
  betaDeg: number;
  /** Slip/skid ball [-1..+1]: positive = ball to right (need right rudder) */
  slipBall: number;
  /** Turn rate in deg/sec (3 deg/sec = standard rate turn) */
  turnRateDegS: number;
  rpm: number;
  engineOn: boolean;
  flapDeg: number;
  gearPos: number; // 1 = down, 0 = up
  speedBrakePos: number; // 0 = retracted, 1 = full ground spoiler / extended
  speedBrakeMode: SpeedBrakeMode;
  speedBrakeGroundActive: boolean;
  onGround: boolean;
  stallWarning: boolean;
  gLoad: number;
  /** True Mach number */
  mach: number;
  /** Afterburner lit (fighters with throttle > 85%) */
  afterburner: boolean;
  /** Remaining fuel (kg) */
  fuelKg: number;
  /** Remaining fuel percentage [0..100] */
  fuelPct: number;
  /** G-LOC visual effect: >0 blackout [0..1], <0 redout [-1..0] */
  gEffect: number;
  /** Flight path vector relative to nose in body radians */
  fpvPitchRad: number;
  fpvYawRad: number;
}

export interface CrashReport {
  reason: 'impact' | 'gear_up' | 'attitude' | 'overstress';
  title: string;
  detail: string;
  iasKt: number;
  vsiFpm: number;
  gLoad: number;
  rollDeg: number;
}

const _vTmp1 = new THREE.Vector3();
const _vTmp2 = new THREE.Vector3();
const _vForce = new THREE.Vector3();
const _vTorque = new THREE.Vector3();
const _vWorldForce = new THREE.Vector3();
const _qInv = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

/**
 * 6-DoF Component Build-Up Flight Dynamics Model.
 * World frame (Three.js ENU): +X East, +Y Up, -Z North.
 * Body frame: +X Right wing, +Y Up, -Z Nose forward.
 */
export class FlightDynamicsModel {
  spec: AircraftSpec;

  /** World position of CG (meters) */
  readonly position = new THREE.Vector3();
  /** World linear velocity (m/s) */
  readonly velocity = new THREE.Vector3();
  /** Body-to-World orientation quaternion */
  readonly orientation = new THREE.Quaternion();
  /** Body-frame angular velocity [wx(pitch+), wy(yawL+), wz(rollL+)] (rad/s) */
  readonly angularVelocity = new THREE.Vector3();

  /** Smoothed physical state variables */
  flapNormalized = 0; // 0..1
  gearPosition = 1;   // 0=up, 1=down
  speedBrakePos = 0;  // 0=retracted, 1=full extended / ground spoilers
  groundSpoilersDeployed = false;
  rpm = 650;
  afterburner = false;
  fuelKg = 9900;
  gEffect = 0;
  private smoothSlipBall = 0;
  private smoothGLoad = 1;
  private lastNonGravBodyAcc = new THREE.Vector3(0, G, 0);
  onGround = true;

  /** Crash detection state */
  crashed = false;
  crashReport: CrashReport | null = null;
  damageThrustScale = 1.0;
  damageControlScale = 1.0;
  private crashGraceSec = 0.8;
  private overspeedSec = 0;

  triggerCombatDestruction(title: string, detail: string): void {
    if (this.crashed) return;
    this.crashed = true;
    this.velocity.set(0, 0, 0);
    this.angularVelocity.set(0, 0, 0);
    this.crashReport = {
      reason: 'impact',
      title,
      detail,
      iasKt: 0,
      vsiFpm: 0,
      gLoad: Math.round(this.smoothGLoad * 10) / 10,
      rollDeg: 0,
    };
  }

  constructor(spec: AircraftSpec) {
    this.spec = spec;
    this.rpm = spec.engine.idleRpm;
    this.fuelKg = spec.fighter?.maxFuelKg ?? 1000;
  }

  setAircraft(spec: AircraftSpec): void {
    this.spec = spec;
    this.gearPosition = 1;
    this.flapNormalized = 0;
    this.speedBrakePos = 0;
    this.groundSpoilersDeployed = false;
    this.rpm = spec.engine.idleRpm;
    this.afterburner = false;
    this.fuelKg = spec.fighter?.maxFuelKg ?? 1000;
    this.gEffect = 0;
    this.damageThrustScale = 1.0;
    this.damageControlScale = 1.0;
  }

  /** Place aircraft at exact position, heading (deg true), airspeed (m/s), optional pitch (deg) */
  reset(
    x: number,
    y: number,
    z: number,
    headingDeg: number,
    speedMps: number,
    pitchDeg = 0,
    onGround = false,
  ): void {
    this.position.set(x, y, z);
    const yawRad = -headingDeg * DEG_TO_RAD;
    const pitchRad = pitchDeg * DEG_TO_RAD;
    const euler = new THREE.Euler(pitchRad, yawRad, 0, 'YXZ');
    this.orientation.setFromEuler(euler);

    _forward.set(0, 0, -1).applyQuaternion(this.orientation);
    this.velocity.copy(_forward).multiplyScalar(speedMps);
    this.angularVelocity.set(0, 0, 0);
    this.onGround = onGround;
    this.gearPosition = 1;
    this.flapNormalized = 0;
    this.speedBrakePos = 0;
    this.groundSpoilersDeployed = false;
    this.rpm = speedMps > 5 ? this.spec.engine.maxRpm * 0.72 : this.spec.engine.idleRpm;
    this.afterburner = false;
    this.fuelKg = this.spec.fighter?.maxFuelKg ?? 1000;
    this.gEffect = 0;
    this.damageThrustScale = 1.0;
    this.damageControlScale = 1.0;
    this.smoothSlipBall = 0;
    this.smoothGLoad = 1;
    this.lastNonGravBodyAcc.set(0, G, 0);
    this.crashed = false;
    this.crashReport = null;
    this.crashGraceSec = 0.8;
    this.overspeedSec = 0;
  }

  /** Advance physics by one fixed step (recommended dt = 1/120 s) */
  step(
    dt: number,
    inputs: ControlInputs,
    terrain: TerrainQuery,
    wind: WindSample = ZERO_WIND,
    onCarrierDeck = false,
  ): void {
    if (this.crashed) {
      this.rpm = Math.max(0, this.rpm - dt * 1400);
      return;
    }
    if (this.crashGraceSec > 0) this.crashGraceSec -= dt;

    // Carrier Steam Catapult (AB takeoff) & Arresting Wire Trap (low-throttle landing)
    if (onCarrierDeck && this.onGround) {
      _forward.set(0, 0, -1).applyQuaternion(this.orientation);
      const fwdSpd = this.velocity.dot(_forward);
      if (!inputs.parkingBrake && inputs.throttle > 0.85 && fwdSpd < 78) {
        // Steam catapult acceleration (+26 m/s^2 -> ~150 kt off bow in ~2.8s)
        this.velocity.addScaledVector(_forward, 26 * dt);
      } else if (inputs.throttle < 0.35 && fwdSpd > 4) {
        // 3-wire arresting cable smooth deceleration (-28 m/s^2)
        const decel = Math.min(fwdSpd, 28 * dt);
        this.velocity.addScaledVector(_forward, -decel);
      }
    }
    const wasOnGround = this.onGround;
    const preStepVy = this.velocity.y;
    const spec = this.spec;
    const atm = sampleISA(this.position.y);

    // Automatic takeoff/landing & low-speed maneuvering flaps for fighters (manual flap notches for civil aircraft)
    const maxFlap = spec.flapDetentsDeg[spec.flapDetentsDeg.length - 1] || 1;
    let targetFlapNorm: number;
    if (spec.fighter) {
      const iasNowKt = tasToIas(this.velocity.length(), atm.density) * MPS_TO_KT;
      // Full auto-flaps below 140 kt / on takeoff & approach, cleanly retracted by 215 kt
      targetFlapNorm = this.onGround
        ? 0.65
        : Math.max(0, Math.min(1, (215 - iasNowKt) / 75));
    } else {
      const targetFlapDeg = spec.flapDetentsDeg[Math.min(inputs.flapNotch, spec.flapDetentsDeg.length - 1)] ?? 0;
      targetFlapNorm = targetFlapDeg / maxFlap;
    }
    this.flapNormalized += Math.max(-dt * 0.65, Math.min(dt * 0.65, targetFlapNorm - this.flapNormalized));

    const targetGear = spec.retractableGear ? (inputs.gearDown ? 1 : 0) : 1;
    this.gearPosition += Math.max(-dt * 0.22, Math.min(dt * 0.22, targetGear - this.gearPosition));

    // Speed brakes / Ground spoilers state machine (RET / ARM / EXT)
    const sb = spec.speedBrakes;
    let targetSpeedBrake = 0;
    if (!sb) {
      this.groundSpoilersDeployed = false;
      this.speedBrakePos = 0;
    } else {
      const groundSpdKt = Math.hypot(this.velocity.x, this.velocity.z) * MPS_TO_KT;
      // Auto-retract spoilers on go-around / takeoff throttle advancement (like real Airbus/Citation logic)
      if (inputs.throttle >= 0.48) {
        if (this.groundSpoilersDeployed) {
          this.groundSpoilersDeployed = false;
          inputs.speedBrakeMode = 'retracted';
        } else if (this.onGround && inputs.speedBrakeMode === 'extended') {
          inputs.speedBrakeMode = 'retracted';
        }
      }

      if (inputs.speedBrakeMode === 'retracted') {
        this.groundSpoilersDeployed = false;
        targetSpeedBrake = 0;
      } else if (inputs.speedBrakeMode === 'armed' && sb.hasArmedMode) {
        if (this.onGround && inputs.throttle < 0.35 && groundSpdKt > 14) {
          this.groundSpoilersDeployed = true;
        } else if (!this.onGround) {
          this.groundSpoilersDeployed = false;
        }
        targetSpeedBrake = this.groundSpoilersDeployed ? 1.0 : 0;
      } else {
        // Extended: capped at flightDeployFraction in the air, full 100% ground spoilers on touchdown
        this.groundSpoilersDeployed = this.onGround && sb.hasArmedMode && inputs.throttle < 0.35;
        targetSpeedBrake = this.onGround ? 1.0 : sb.flightDeployFraction;
      }

      // Ground spoilers pop up rapidly (~0.6s); normal flight speedbrakes travel in ~1.0s
      const rate = this.groundSpoilersDeployed ? 1.85 : 1.05;
      this.speedBrakePos += Math.max(-dt * rate, Math.min(dt * rate, targetSpeedBrake - this.speedBrakePos));
    }

    _qInv.copy(this.orientation).invert();

    // Ground-relative velocity in body frame (for landing gear wheels)
    const vGroundBody = _vTmp2.copy(this.velocity).applyQuaternion(_qInv).clone();
    // Air-relative velocity in body frame: v_air = v_ground - v_wind (for aerodynamics & prop)
    const vAirBody = _vTmp1
      .set(this.velocity.x - wind.x, this.velocity.y - wind.y, this.velocity.z - wind.z)
      .applyQuaternion(_qInv);

    const groundAtCg = terrain.sample(this.position.x, this.position.z);
    const aglM = Math.max(0.5, this.position.y - groundAtCg.heightM);

    // Ground effect factor (reduced when ground spoilers spoil wing circulation)
    const hOverB = aglM / spec.wingspanM;
    const rawGroundEffect = hOverB < 1.0 ? Math.max(0, 1 - hOverB) ** 2 : 0;
    const groundEffect = rawGroundEffect * (1 - this.speedBrakePos * 0.72);

    const speedSqPre = vAirBody.lengthSq();
    const qDynPre = 0.5 * atm.density * speedSqPre;
    const isFighterFbw = Boolean(spec.fighter);
    // Fly-By-Wire dynamic pressure gain scheduling: responsive 7-9G pull while preventing high-speed over-control
    const fbwGain =
      isFighterFbw && !this.onGround
        ? 1 / Math.sqrt(1 + Math.pow(qDynPre / 14500, 1.15))
        : 1.0;

    // Coordinated Roll + Yaw in flight (always active for FBW fighters; mouse steers nosewheel on ground)
    let yawCmd = inputs.yaw * (isFighterFbw && !this.onGround ? 0 : 1.0);
    if ((inputs.autoYaw || isFighterFbw) && !this.onGround) {
      const fwdSpd = Math.max(15, -vAirBody.z);
      const beta = Math.atan2(vAirBody.x, fwdSpd);
      const yawScale = isFighterFbw ? Math.min(0.65, fbwGain * 0.85) : 1.0;
      const autoCoord = (inputs.roll * 0.24 - beta * 1.35 - this.angularVelocity.y * 0.35) * yawScale;
      yawCmd = Math.max(-1, Math.min(1, yawCmd + autoCoord));
    }

    _vForce.set(0, 0, 0);
    _vTorque.set(0, 0, 0);

    // 1. Aerodynamic surfaces (driven by air-relative velocity including wind & gusts)
    const rollCmd = inputs.roll * (isFighterFbw && !this.onGround ? Math.max(0.65, Math.min(1.05, fbwGain * 1.25)) : 1.0);
    // Arcade-forgiving extra lift from automatic low-speed fighter flaps
    const autoFlapBoost = isFighterFbw ? 1.28 : 1.0;
    const wingClDelta = this.flapNormalized * spec.flapClMax * autoFlapBoost + (sb ? this.speedBrakePos * sb.liftDumpCl : 0);
    const wingCdDelta = this.flapNormalized * spec.flapCdMax * (isFighterFbw ? 0.55 : 1.0) + (sb ? this.speedBrakePos * sb.dragCd : 0);
    this.accumulateSurface(
      spec.surfaces.leftWing,
      vAirBody,
      atm.density,
      rollCmd,
      wingClDelta,
      wingCdDelta,
      groundEffect,
    );
    this.accumulateSurface(
      spec.surfaces.rightWing,
      vAirBody,
      atm.density,
      -rollCmd,
      wingClDelta,
      wingCdDelta,
      groundEffect,
    );
    // Flap & speedbrake pitching moments
    const speedSq = speedSqPre;
    const qDyn = qDynPre;
    _vTorque.x += this.flapNormalized * spec.flapPitchMoment * (qDyn / 900);
    if (sb && this.speedBrakePos > 0.001) {
      _vTorque.x += this.speedBrakePos * sb.pitchMoment * (qDyn / 900);
    }

    // Horizontal tail: fighters use neutral elevator here while digital FBW pitch-rate
    // controller drives angularVelocity.x after aerodynamic integration and damping.
    if (isFighterFbw && !this.onGround) {
      this.accumulateSurface(spec.surfaces.hTail, vAirBody, atm.density, 0, 0, 0, 0);
    } else {
      const elevCmd = Math.max(-1.6, Math.min(1.6, inputs.pitch + inputs.trim * 0.45));
      this.accumulateSurface(spec.surfaces.hTail, vAirBody, atm.density, -elevCmd, 0, 0, 0);
    }

    // Vertical tail (rudder — naturally takes over directional authority as airspeed rises!)
    this.accumulateSurface(spec.surfaces.vTail, vAirBody, atm.density, -yawCmd, 0, 0, 0);

    // 2. Fuselage & landing gear parasite drag (air-relative) + transonic/supersonic wave drag
    const speedOfSound = Math.sqrt(1.4 * 287.05 * atm.temperatureK);
    const machNow = vAirBody.length() / Math.max(200, speedOfSound);
    let waveDragMult = 1.0;
    if (machNow > 0.82) {
      // Transonic drag rise peaking around Mach 1.08, easing slightly in clean supersonic flow
      const transonicBump = Math.exp(-(((machNow - 1.08) / 0.19) ** 2)) * 1.15;
      const superBase = machNow > 1.05 ? Math.min(0.85, (machNow - 1.05) * 0.45) : 0;
      waveDragMult = 1.0 + transonicBump + superBase;
    }
    const dragX = -0.5 * atm.density * spec.fuselageDragArea[0] * vAirBody.x * Math.abs(vAirBody.x);
    const dragY = -0.5 * atm.density * spec.fuselageDragArea[1] * vAirBody.y * Math.abs(vAirBody.y);
    const extraGearArea = spec.gearDragArea * this.gearPosition;
    const dragZ =
      -0.5 * atm.density * (spec.fuselageDragArea[2] * waveDragMult + extraGearArea) * vAirBody.z * Math.abs(vAirBody.z);
    _vForce.x += dragX;
    _vForce.y += dragY;
    _vForce.z += dragZ;

    // 3. Engine: fixed-pitch piston propeller OR turbofan / afterburning fighter jet
    const fwdAirSpeed = Math.max(0, -vAirBody.z);
    const isJet = spec.engine.type === 'jet';
    const fighter = spec.fighter;
    const hasFuel = !fighter || this.fuelKg > 0.1;
    const engineActive = inputs.engineOn && hasFuel;
    const abRequested = Boolean(fighter?.hasAfterburner && engineActive && inputs.throttle > 0.85);
    this.afterburner = abRequested && this.rpm > spec.engine.idleRpm + (spec.engine.maxRpm - spec.engine.idleRpm) * 0.72;

    const targetRpm = engineActive
      ? isJet
        ? spec.engine.idleRpm + inputs.throttle * (spec.engine.maxRpm - spec.engine.idleRpm)
        : spec.engine.idleRpm +
          inputs.throttle * (spec.engine.maxRpm - spec.engine.idleRpm) * (0.88 + 0.12 * Math.min(1, fwdAirSpeed / 50))
      : fwdAirSpeed > 18
        ? Math.min(spec.engine.idleRpm * 0.75, isJet ? fwdAirSpeed * 0.12 : fwdAirSpeed * 12)
        : 0;
    // Fighter turbofans spool faster than civil high-bypass turbofans
    const spoolRate = isJet ? (fighter ? 2.6 : 1.45) : 3.8;
    this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * spoolRate);

    let thrustN = 0;
    if (engineActive) {
      if (isJet) {
        const n1Span = Math.max(1, spec.engine.maxRpm - spec.engine.idleRpm);
        const n1Frac = Math.max(0, (this.rpm - spec.engine.idleRpm) / n1Span);
        const jetDensityFactor = Math.pow(Math.max(0.18, atm.densityRatio), 0.72);
        // Supersonic ram-air intake recovery for fighters vs mild speed lapse for civil jets
        const speedFactor = fighter
          ? 1.0 + Math.min(0.45, Math.max(0, (machNow - 0.55) * 0.32))
          : 1 - 0.14 * Math.min(1, fwdAirSpeed / 240);

        let fracThrust: number;
        if (fighter?.hasAfterburner) {
          const milFrac = fighter.milThrustFraction;
          if (n1Frac <= 0.85) {
            const dryNorm = n1Frac / 0.85;
            fracThrust = 0.04 + (milFrac - 0.04) * Math.pow(dryNorm, 2.0);
          } else {
            const abNorm = (n1Frac - 0.85) / 0.15;
            fracThrust = milFrac + (1.0 - milFrac) * abNorm;
          }
          // Fuel consumption (kg/s)
          const burnRate = this.afterburner
            ? fighter.milFuelBurnKgS + (fighter.abFuelBurnKgS - fighter.milFuelBurnKgS) * Math.min(1, (n1Frac - 0.85) / 0.15)
            : fighter.milFuelBurnKgS * (0.12 + 0.88 * Math.min(1, n1Frac / 0.85));
          this.fuelKg = Math.max(0, this.fuelKg - burnRate * jetDensityFactor * dt);
        } else {
          fracThrust = 0.045 + 0.955 * Math.pow(n1Frac, 2.2);
          if (fighter) {
            const burnRate = fighter.milFuelBurnKgS * (0.12 + 0.88 * Math.min(1, n1Frac));
            this.fuelKg = Math.max(0, this.fuelKg - burnRate * jetDensityFactor * dt);
          }
        }
        thrustN = spec.engine.maxStaticThrustN * fracThrust * jetDensityFactor * speedFactor * this.damageThrustScale;
      } else {
        const densityPowerFactor = Math.max(0.15, (atm.densityRatio - 0.12) / 0.88);
        const rpmFrac = Math.max(
          0,
          (this.rpm - spec.engine.idleRpm * 0.7) / (spec.engine.maxRpm - spec.engine.idleRpm * 0.7),
        );
        const shaftPower = spec.engine.maxPowerW * Math.pow(rpmFrac, 1.45) * densityPowerFactor;
        const effectiveV = Math.max(14, fwdAirSpeed);
        thrustN = Math.min(
          spec.engine.maxStaticThrustN * densityPowerFactor,
          (shaftPower * spec.engine.propEfficiency) / effectiveV,
        );
        if (inputs.throttle < 0.02) {
          thrustN = Math.min(thrustN, spec.massKg * 0.25);
        }
      }
      _vForce.z -= thrustN;
      if (spec.engine.torqueFactor !== 0) {
        const torqueRoll = thrustN * spec.engine.torqueFactor;
        _vTorque.z += torqueRoll;
        _vTorque.y += thrustN * spec.engine.torqueFactor * 0.35;
      }
    }

    // 4. Landing gear ground contact (ground-relative velocity + speed-attenuated nosewheel steering)
    let wheelsInContact = 0;
    if (this.gearPosition > 0.75) {
      for (const wheel of spec.gear) {
        const contactLocal = _vTmp2.set(wheel.pos[0], wheel.pos[1], wheel.pos[2]);
        const contactWorld = contactLocal.clone().applyQuaternion(this.orientation).add(this.position);
        const ground = terrain.sample(contactWorld.x, contactWorld.z);
        const penetration = ground.heightM - contactWorld.y;

        if (penetration > 0) {
          wheelsInContact++;
          const clampedPen = Math.min(penetration, wheel.travelM * 2.5);
          const rBody = _vTmp2.set(wheel.pos[0], wheel.pos[1], wheel.pos[2]);
          const vWheelBody = new THREE.Vector3().crossVectors(this.angularVelocity, rBody).add(vGroundBody);
          const vWheelWorld = vWheelBody.clone().applyQuaternion(this.orientation);

          const vUp = vWheelWorld.y;
          const normalForce = Math.max(0, wheel.springK * clampedPen - wheel.damperC * vUp);

          // Arcade-friendly speed-sensitive nosewheel steering driven smoothly by mouse X / roll
          let steerRad = 0;
          if (wheel.name === 'nose' && wheel.maxSteerDeg) {
            const groundSpd = Math.hypot(vWheelBody.x, vWheelBody.z);
            const speedFade = Math.max(0.14, 1 / (1 + (groundSpd / 18) ** 2));
            const absY = Math.abs(inputs.yaw);
            const gentleYaw = Math.sign(inputs.yaw) * (0.55 * absY + 0.45 * absY * absY);
            steerRad = gentleYaw * wheel.maxSteerDeg * speedFade * DEG_TO_RAD;
          }
          const cosS = Math.cos(steerRad);
          const sinS = Math.sin(steerRad);

          const vLon = -vWheelBody.z * cosS + vWheelBody.x * sinS;
          const vLat = vWheelBody.x * cosS + vWheelBody.z * sinS;

          const rollMu = ground.surface === 'paved' ? wheel.rollFriction : wheel.rollFriction * 2.6;
          let brakeEffort = 0;
          if (wheel.name === 'left') {
            brakeEffort = inputs.parkingBrake
              ? 1
              : spec.differentialBrakes
                ? inputs.brakeLeft
                : Math.max(inputs.brakeLeft, inputs.brakeRight);
          } else if (wheel.name === 'right') {
            brakeEffort = inputs.parkingBrake
              ? 1
              : spec.differentialBrakes
                ? inputs.brakeRight
                : Math.max(inputs.brakeLeft, inputs.brakeRight);
          } else if (inputs.parkingBrake) {
            brakeEffort = 0.5;
          }

          const lonSign = Math.tanh(vLon * 2.2);
          const maxLonF = normalForce * rollMu + brakeEffort * spec.maxBrakeForceN;
          const fLonWheel = -lonSign * maxLonF;
          const fLatWheel = -Math.tanh(vLat * 1.8) * normalForce * wheel.latFriction;

          const nBody = new THREE.Vector3(ground.normalX, ground.normalY, ground.normalZ)
            .applyQuaternion(_qInv)
            .multiplyScalar(normalForce);
          const fBodyWheel = new THREE.Vector3(
            fLatWheel * cosS + fLonWheel * sinS + nBody.x,
            nBody.y,
            -fLonWheel * cosS + fLatWheel * sinS + nBody.z,
          );

          _vForce.add(fBodyWheel);
          const wheelTorque = new THREE.Vector3().crossVectors(rBody, fBodyWheel);
          _vTorque.add(wheelTorque);
        }
      }
    }
    this.onGround = wheelsInContact > 0;

    // Inertia-scaled rotational damping (works consistently from 450 kg UL to 64 t Airbus A320)
    const [ix, iy, iz] = spec.inertia;
    _vTorque.x -= this.angularVelocity.x * (ix * 0.105);
    _vTorque.y -= this.angularVelocity.y * (iy * 0.08);
    _vTorque.z -= this.angularVelocity.z * (iz * 0.10);

    // FBW lateral sideslip (beta) suppressor — eliminates Dutch roll without stalling low-speed handling
    if (isFighterFbw && !this.onGround && speedSq > 1600) {
      const airFactor = Math.min(1, (Math.sqrt(speedSq) - 40) / 80);
      _vForce.x -= vAirBody.x * spec.massKg * 0.55 * airFactor;
    }

    // Record specific (non-gravitational) body acceleration for slip ball & G-meter
    this.lastNonGravBodyAcc.copy(_vForce).divideScalar(spec.massKg);
    const rawSlip = -this.lastNonGravBodyAcc.x / (0.22 * G);
    this.smoothSlipBall += (Math.max(-1, Math.min(1, rawSlip)) - this.smoothSlipBall) * Math.min(1, dt * 8);
    const rawG = this.lastNonGravBodyAcc.y / G;
    this.smoothGLoad += (rawG - this.smoothGLoad) * Math.min(1, dt * 10);

    // 5. Integrate linear & angular motion (semi-implicit Euler at 120 Hz)
    _vWorldForce.copy(_vForce).applyQuaternion(this.orientation);
    _vWorldForce.y -= spec.massKg * G;

    this.velocity.addScaledVector(_vWorldForce, dt / spec.massKg);
    this.position.addScaledVector(this.velocity, dt);

    // Safety floor so aircraft never falls through terrain + crash detection triggers
    const cgGround = terrain.sample(this.position.x, this.position.z);
    const gearHeightM = Math.abs(spec.gear[1]?.pos[1] ?? 1.2);
    const minCgY = cgGround.heightM + Math.max(0.65, gearHeightM * 0.52);
    let bellyHit = false;
    if (this.position.y < minCgY) {
      bellyHit = true;
      this.position.y = minCgY;
      if (this.velocity.y < 0) this.velocity.y = 0;
      this.velocity.x *= 1 - Math.min(0.5, dt * 2.5);
      this.velocity.z *= 1 - Math.min(0.5, dt * 2.5);
      this.onGround = true;
    }

    // Gyroscopic + principal inertia update: I * w_dot = tau - w x (I * w)
    const wx = this.angularVelocity.x;
    const wy = this.angularVelocity.y;
    const wz = this.angularVelocity.z;
    const alphaX = (_vTorque.x - (iz - iy) * wy * wz) / ix;
    const alphaY = (_vTorque.y - (ix - iz) * wz * wx) / iy;
    const alphaZ = (_vTorque.z - (iy - ix) * wx * wy) / iz;

    this.angularVelocity.x = Math.max(-5, Math.min(5, wx + alphaX * dt));
    this.angularVelocity.y = Math.max(-5, Math.min(5, wy + alphaY * dt));
    this.angularVelocity.z = Math.max(-6, Math.min(6, wz + alphaZ * dt));

    // Unconditionally stable implicit FBW SAS / Yaw Damper + Digital Pitch-Rate Controller for fighters:
    // light roll damping while actively maneuvering (snappy 7-9G turns), strong yaw/roll arrest when centered,
    // and digital pitch-rate command applied after aero integration so high-speed hTail torque cannot overpower pitch.
    if (isFighterFbw && !this.onGround) {
      const qNorm = Math.min(2.4, qDyn / 14000);
      const rollActive = Math.min(1, Math.abs(inputs.roll) * 1.8);
      const dampYaw = 4.2 + 2.6 * qNorm;
      const dampRoll = (4.0 + 1.6 * qNorm) * (1 - 0.52 * rollActive);
      this.angularVelocity.y *= Math.exp(-dampYaw * dt);
      this.angularVelocity.z *= Math.exp(-dampRoll * dt);

      const spdNow = Math.max(1, this.velocity.length());
      const iasNowKt = tasToIas(spdNow, atm.density) * MPS_TO_KT;
      const auth = Math.min(1, Math.max(0.15, (iasNowKt - 60) / 140)) * this.damageControlScale;
      let fbwTargetQ = 0;
      if (Math.abs(inputs.pitch) < 0.04) {
        // Hold current pitch attitude (zero pitch rate); only apply gentle level-flight trim
        // when wings are nearly level and already flying close to horizontal (±4°).
        _up.set(0, 1, 0).applyQuaternion(this.orientation);
        if (iasNowKt > 125 && _up.y > 0.9) {
          const gammaRad = Math.asin(Math.max(-1, Math.min(1, this.velocity.y / spdNow)));
          if (Math.abs(gammaRad) < 0.07) {
            fbwTargetQ = -gammaRad * 0.65;
          }
        }
      } else {
        const spdSafe = Math.max(80, this.velocity.length());
        const gLimitPosQ = Math.min(0.95, ((8.8 - 1.0) * G) / spdSafe);
        const gLimitNegQ = Math.min(0.45, ((2.2 + 1.0) * G) / spdSafe);
        const maxQ = inputs.pitch > 0 ? gLimitPosQ : gLimitNegQ;
        fbwTargetQ = inputs.pitch * maxQ * auth;
      }
      const pitchBlend = 1 - Math.exp(-10.0 * dt);
      this.angularVelocity.x = wx + (fbwTargetQ - wx) * pitchBlend;

      // Direct F-15 SE2 roll-rate FBW + zero sideslip
      const fbwTargetR = -inputs.roll * 2.15 * auth;
      const rollBlend = 1 - Math.exp(-11.0 * dt);
      this.angularVelocity.z = wz + (fbwTargetR - wz) * rollBlend;
      this.angularVelocity.y *= Math.exp(-6.0 * dt);

      // Gentle F-15 SE2 nose-pointing velocity alignment (keeps flight crisp & effortless)
      const spdAlign = this.velocity.length();
      if (spdAlign > 65) {
        _forward.set(0, 0, -1).applyQuaternion(this.orientation);
        const alignBlend = 1 - Math.exp(-1.6 * dt);
        this.velocity.x += (_forward.x * spdAlign - this.velocity.x) * alignBlend;
        this.velocity.y += (_forward.y * spdAlign - this.velocity.y) * alignBlend;
        this.velocity.z += (_forward.z * spdAlign - this.velocity.z) * alignBlend;
      }
    }

    // Integrate quaternion: q(t+dt) = q(t) * exp(0.5 * omega * dt)
    const wMag = this.angularVelocity.length();
    if (wMag > 1e-6) {
      const halfAngle = 0.5 * wMag * dt;
      const s = Math.sin(halfAngle) / wMag;
      _qDelta.set(
        this.angularVelocity.x * s,
        this.angularVelocity.y * s,
        this.angularVelocity.z * s,
        Math.cos(halfAngle),
      );
      this.orientation.multiply(_qDelta).normalize();
    }

    // 6. Crash detection (after initial post-reset settling grace period)
    if (this.crashGraceSec <= 0) {
      _forward.set(0, 0, -1).applyQuaternion(this.orientation);
      _right.set(1, 0, 0).applyQuaternion(this.orientation);
      _up.set(0, 1, 0).applyQuaternion(this.orientation);

      const pitchDeg = Math.asin(Math.max(-1, Math.min(1, _forward.y))) * RAD_TO_DEG;
      const rollDeg = Math.atan2(-_right.y, _up.y) * RAD_TO_DEG;
      const iasKt = tasToIas(vAirBody.length(), atm.density) * MPS_TO_KT;
      const vsiFpm = preStepVy * MPS_TO_FPM;
      const groundSpdKt = Math.hypot(this.velocity.x, this.velocity.z) * MPS_TO_KT;
      const aglNow = this.position.y - cgGround.heightM;

      const triggerCrash = (reason: CrashReport['reason'], title: string, detail: string) => {
        this.crashed = true;
        this.velocity.set(0, 0, 0);
        this.angularVelocity.set(0, 0, 0);
        this.crashReport = {
          reason,
          title,
          detail,
          iasKt: Math.round(iasKt),
          vsiFpm: Math.round(vsiFpm),
          gLoad: Math.round(this.smoothGLoad * 10) / 10,
          rollDeg: Math.round(rollDeg),
        };
      };

      // G-LOC visual blackout (>6.5G) / redout (<-2.2G)
      if (!this.onGround) {
        if (this.smoothGLoad > 6.5) {
          this.gEffect = Math.min(1, this.gEffect + (this.smoothGLoad - 6.5) * 0.22 * dt);
        } else if (this.smoothGLoad < -2.2) {
          this.gEffect = Math.max(-1, this.gEffect + (this.smoothGLoad + 2.2) * 0.35 * dt);
        } else if (this.gEffect > 0) {
          this.gEffect = Math.max(0, this.gEffect - 0.55 * dt);
        } else if (this.gEffect < 0) {
          this.gEffect = Math.min(0, this.gEffect + 0.65 * dt);
        }
      } else {
        this.gEffect *= Math.max(0, 1 - dt * 4);
      }

      const maxTouchdownMps = spec.fighter?.maxTouchdownMps ?? 4.8;

      // A) Belly / gear-up landing
      if (bellyHit && spec.retractableGear && this.gearPosition < 0.65 && groundSpdKt > 18) {
        triggerCrash('gear_up', 'Přistání bez podvozku', 'Podvozek nebyl před dotykem se zemí vysunut.');
      }
      // B) Hard vertical impact on touchdown or terrain collision
      else if (((!wasOnGround && this.onGround) || bellyHit) && preStepVy < -maxTouchdownMps) {
        triggerCrash(
          'impact',
          'Tvrdý náraz do terénu',
          `Vertikální rychlost při dotyku ${Math.round(vsiFpm)} fpm překročila limit podvozku.`,
        );
      }
      // C) Wingstrike, nose-in impact, or rollover near/on ground
      else if (
        (this.onGround || aglNow < Math.max(1.8, gearHeightM * 1.35)) &&
        (Math.abs(rollDeg) > 42 || pitchDeg < -24 || _up.y < 0.35)
      ) {
        triggerCrash(
          'attitude',
          'Náraz křídlem / převrácení',
          `Extrémní poloha u země (náklon ${Math.round(rollDeg)}°, sklon ${Math.round(pitchDeg)}°).`,
        );
      }
      // D) Severe structural overspeed (> 1.25 * Vne sustained) or extreme G-load
      else {
        if (iasKt > spec.speedsKt.vne * 1.25) {
          this.overspeedSec += dt;
        } else {
          this.overspeedSec = Math.max(0, this.overspeedSec - dt * 2);
        }
        if (!isFighterFbw && this.overspeedSec > 1.0) {
          triggerCrash(
            'overstress',
            'Překročení max. rychlosti (Vne)',
            `Rychlost ${Math.round(iasKt)} kt výrazně překročila konstrukční limit ${spec.speedsKt.vne} kt.`,
          );
        }
      }
    }
  }

  private accumulateSurface(
    surf: AeroSurfaceSpec,
    vBody: THREE.Vector3,
    rho: number,
    controlInput: number,
    extraCl: number,
    extraCd: number,
    groundEffect: number,
  ): void {
    const r = _vTmp2.set(surf.pos[0], surf.pos[1], surf.pos[2]);
    // Local velocity of surface in body frame: vBody + omega x r
    const vx = vBody.x + (this.angularVelocity.y * r.z - this.angularVelocity.z * r.y);
    const vy = vBody.y + (this.angularVelocity.z * r.x - this.angularVelocity.x * r.z);
    const vz = vBody.z + (this.angularVelocity.x * r.y - this.angularVelocity.y * r.x);

    const speedSq = vx * vx + vy * vy + vz * vz;
    if (speedSq < 0.25) return;
    const speed = Math.sqrt(speedSq);

    const nx = surf.normal[0];
    const ny = surf.normal[1];
    const nz = surf.normal[2];

    const vNormal = vx * nx + vy * ny + vz * nz;
    const vFwd = -vz; // Nose is -Z
    const alphaRad = Math.atan2(-vNormal, Math.max(0.5, Math.abs(vFwd))) + surf.incidenceDeg * DEG_TO_RAD;
    const stallRad = surf.stallDeg * DEG_TO_RAD;

    // Smooth pre-stall linear + post-stall drop curve
    const clControl = (surf.controlCl ?? 0) * controlInput;
    let cl: number;
    const absA = Math.abs(alphaRad);
    if (absA <= stallRad) {
      cl = surf.cl0 + surf.clAlpha * alphaRad + extraCl + clControl;
      const limit = surf.clMax + extraCl;
      if (cl > limit) cl = limit;
      if (cl < -limit) cl = -limit;
    } else {
      // Smooth post-stall blend into flat-plate sin(2*alpha) lift
      const blend = Math.min(1, (absA - stallRad) / (10 * DEG_TO_RAD));
      const peakCl = Math.sign(alphaRad) * (surf.clMax + extraCl) + clControl * 0.5;
      const flatPlateCl = 1.05 * Math.sin(2 * alphaRad);
      cl = peakCl * (1 - blend) + flatPlateCl * blend;
    }

    // Ground effect increases effective lift & reduces induced drag
    cl *= 1 + 0.14 * groundEffect;
    const kInd = (1 - 0.38 * groundEffect) / (Math.PI * surf.oswald * surf.aspectRatio);
    const stallDrag = absA > stallRad ? 1.15 * Math.sin(absA - stallRad) ** 2 : 0;
    const cd = surf.cd0 + extraCd + cl * cl * kInd + stallDrag;

    const q = 0.5 * rho * speedSq * surf.area;
    const liftMag = q * cl;
    const dragMag = q * cd;

    // Drag opposes local velocity
    const invSpd = 1 / speed;
    const dx = -vx * invSpd;
    const dy = -vy * invSpd;
    const dz = -vz * invSpd;

    // Lift is perpendicular to velocity, in the plane of (velocity, surface normal)
    // lDir = normalize(n - (n·vHat)*vHat)
    const nDotV = (nx * vx + ny * vy + nz * vz) * invSpd;
    let lx = nx - nDotV * vx * invSpd;
    let ly = ny - nDotV * vy * invSpd;
    let lz = nz - nDotV * vz * invSpd;
    const lMag = Math.hypot(lx, ly, lz);
    if (lMag > 1e-4) {
      lx /= lMag;
      ly /= lMag;
      lz /= lMag;
    } else {
      lx = nx;
      ly = ny;
      lz = nz;
    }

    const fx = lx * liftMag + dx * dragMag;
    const fy = ly * liftMag + dy * dragMag;
    const fz = lz * liftMag + dz * dragMag;

    _vForce.x += fx;
    _vForce.y += fy;
    _vForce.z += fz;

    // Torque = r x F
    _vTorque.x += r.y * fz - r.z * fy;
    _vTorque.y += r.z * fx - r.x * fz;
    _vTorque.z += r.x * fy - r.y * fx;
  }

  getEyeWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const [ex, ey, ez] = this.spec.eyeOffset;
    return out.set(ex, ey, ez).applyQuaternion(this.orientation).add(this.position);
  }

  getTelemetry(terrain: TerrainQuery, inputs: ControlInputs, wind: WindSample = ZERO_WIND): AircraftTelemetry {
    const atm = sampleISA(this.position.y);
    _qInv.copy(this.orientation).invert();
    const vAirBody = _vTmp1
      .set(this.velocity.x - wind.x, this.velocity.y - wind.y, this.velocity.z - wind.z)
      .applyQuaternion(_qInv);
    const vGroundBody = _vTmp2.copy(this.velocity).applyQuaternion(_qInv);

    const tasMps = vAirBody.length();
    const iasMps = tasToIas(tasMps, atm.density);
    const gsMps = Math.hypot(this.velocity.x, this.velocity.z);

    _forward.set(0, 0, -1).applyQuaternion(this.orientation);
    _right.set(1, 0, 0).applyQuaternion(this.orientation);
    _up.set(0, 1, 0).applyQuaternion(this.orientation);

    const headingDeg = ((Math.atan2(_forward.x, -_forward.z) * RAD_TO_DEG) + 360) % 360;
    const pitchDeg = Math.asin(Math.max(-1, Math.min(1, _forward.y))) * RAD_TO_DEG;
    const rollDeg = Math.atan2(-_right.y, _up.y) * RAD_TO_DEG;

    const fwdAirSpd = Math.max(0.5, -vAirBody.z);
    const aoaRad = Math.atan2(-vAirBody.y, fwdAirSpd);
    const betaRad = Math.atan2(vAirBody.x, fwdAirSpd);

    const groundH = terrain.sample(this.position.x, this.position.z).heightM;
    const aglM = Math.max(0, this.position.y - groundH);

    const omegaWorld = this.angularVelocity.clone().applyQuaternion(this.orientation);
    const turnRateDegS = -omegaWorld.y * RAD_TO_DEG;

    const maxFlap = this.spec.flapDetentsDeg[this.spec.flapDetentsDeg.length - 1] || 0;
    const iasKt = iasMps * MPS_TO_KT;
    const stallWarning =
      !this.onGround &&
      (aoaRad * RAD_TO_DEG > this.spec.surfaces.leftWing.stallDeg - 2.5 ||
        iasKt < this.spec.speedsKt.vs0 + (1 - this.flapNormalized) * (this.spec.speedsKt.vs1 - this.spec.speedsKt.vs0) + 2);

    // Flight path vector relative to ground trajectory (shows true crab angle in crosswind!)
    const groundSpd3 = this.velocity.length();
    const fpvPitchRad = groundSpd3 > 5 ? Math.atan2(vGroundBody.y, Math.max(1, -vGroundBody.z)) : 0;
    const fpvYawRad = groundSpd3 > 5 ? Math.atan2(vGroundBody.x, Math.max(1, -vGroundBody.z)) : 0;

    const speedOfSound = Math.sqrt(1.4 * 287.05 * atm.temperatureK);
    const mach = tasMps / Math.max(200, speedOfSound);
    const maxFuel = this.spec.fighter?.maxFuelKg ?? 1000;
    const fuelPct = Math.max(0, Math.min(100, (this.fuelKg / Math.max(1, maxFuel)) * 100));

    return {
      iasKt,
      tasKt: tasMps * MPS_TO_KT,
      gsKt: gsMps * MPS_TO_KT,
      altitudeFt: this.position.y * M_TO_FT,
      aglFt: aglM * M_TO_FT,
      vsiFpm: this.velocity.y * MPS_TO_FPM,
      headingDeg,
      pitchDeg,
      rollDeg,
      aoaDeg: aoaRad * RAD_TO_DEG,
      betaDeg: betaRad * RAD_TO_DEG,
      slipBall: this.smoothSlipBall,
      turnRateDegS,
      rpm: this.rpm,
      engineOn: inputs.engineOn,
      flapDeg: this.flapNormalized * maxFlap,
      gearPos: this.gearPosition,
      speedBrakePos: this.speedBrakePos,
      speedBrakeMode: this.spec.speedBrakes ? inputs.speedBrakeMode : 'retracted',
      speedBrakeGroundActive: this.groundSpoilersDeployed,
      onGround: this.onGround,
      stallWarning,
      gLoad: this.smoothGLoad,
      mach,
      afterburner: this.afterburner,
      fuelKg: this.fuelKg,
      fuelPct,
      gEffect: this.gEffect,
      fpvPitchRad,
      fpvYawRad,
    };
  }
}
