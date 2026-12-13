import type { ControlInputs } from '../physics/fdm';

export interface ControlCallbacks {
  onPauseToggle: () => void;
  onReset: () => void;
  onNavMapToggle: () => void;
  onPointerLockChange: (locked: boolean) => void;
  onApToggle?: () => void;
  onHudToggle?: () => void;
  onAudioToggle?: () => void;
  onAtcConfirm?: () => void;
  onSimRateCycle?: () => void;
  onCombatModeCycle?: () => void;
  onSelectNavMode?: () => void;
  onTargetCycle?: (dir: 1 | -1) => void;
  onSelectMissionObjective?: () => void;
  onRadarRangeCycle?: (dir: 1 | -1) => void;
  onWeaponCycle?: () => void;
  onSelectWeaponSlot?: (slot: 'S' | 'M' | 'G') => void;
  onWeaponFire?: () => void;
  onChaffDeploy?: () => void;
  onFlareDeploy?: () => void;
  onEcmToggle?: () => void;
  onGearToggle?: (gearDown: boolean, blockedOnGround: boolean) => void;
  isOnGround?: () => boolean;
  isAutopilotEngaged?: () => boolean;
}

export class FlightControls {
  readonly state: ControlInputs = {
    pitch: 0,
    roll: 0,
    yaw: 0,
    trim: 0,
    engineOn: true,
    throttle: 0,
    flapNotch: 0,
    gearDown: true,
    speedBrakeMode: 'retracted',
    brakeLeft: 0,
    brakeRight: 0,
    parkingBrake: false,
    autoYaw: true,
  };

  /** Virtual stick state [-1..1] driven by mouse pointer lock, arrows, or mobile gyroscope */
  stickPitch = 0;
  stickRoll = 0;
  pointerLocked = false;
  maxFlapNotch = 4;
  retractableGear = false;
  hasSpeedBrakes = false;
  hasSpeedBrakeArmed = false;

  /** Right-mouse-button cockpit free-look angles in radians (relative to aircraft) */
  lookYawRad = 0;
  lookPitchRad = 0;
  freeLookActive = false;

  /** Mobile PWA / gyroscope inputs (driven by MobileFlightController) */
  mobileActive = false;
  gyroActive = false;
  gyroPitch = 0;
  gyroRoll = 0;
  touchBrake = false;
  touchGun = false;

  private readonly keys = new Set<string>();
  private readonly targetEl: HTMLElement;
  private readonly callbacks: ControlCallbacks;
  private lastLookX = 0;
  private lastLookY = 0;

  constructor(targetEl: HTMLElement, callbacks: ControlCallbacks) {
    this.targetEl = targetEl;
    this.callbacks = callbacks;
    this.bindEvents();
  }

  isGunFiring(): boolean {
    return this.keys.has('KeyK') || this.touchGun;
  }

  isOnGround(): boolean {
    return Boolean(this.callbacks.isOnGround?.());
  }

  toggleGear(): void {
    if (!this.retractableGear) return;
    if (this.state.gearDown && this.callbacks.isOnGround?.()) {
      this.callbacks.onGearToggle?.(true, true);
    } else {
      this.state.gearDown = !this.state.gearDown;
      this.callbacks.onGearToggle?.(this.state.gearDown, false);
    }
  }

  triggerFlare(): void {
    this.callbacks.onFlareDeploy?.();
  }

  triggerChaff(): void {
    this.callbacks.onChaffDeploy?.();
  }

  triggerEcm(): void {
    this.callbacks.onEcmToggle?.();
  }

  triggerCombatMode(): void {
    this.callbacks.onCombatModeCycle?.();
  }

  triggerTargetCycle(dir: 1 | -1 = 1): void {
    this.callbacks.onTargetCycle?.(dir);
  }

  triggerSelectObjective(): void {
    this.callbacks.onSelectMissionObjective?.();
  }

  triggerWeaponCycle(): void {
    this.callbacks.onWeaponCycle?.();
  }

  triggerWeaponFire(): void {
    this.callbacks.onWeaponFire?.();
  }

  private canFreeLook(): boolean {
    return !this.pointerLocked || Boolean(this.callbacks.isAutopilotEngaged?.());
  }

  private stopFreeLook(): void {
    if (!this.freeLookActive) return;
    this.freeLookActive = false;
    this.targetEl.style.cursor = '';
  }

  setAircraftCapabilities(
    flapDetentsCount: number,
    retractableGear: boolean,
    hasSpeedBrakes = false,
    hasSpeedBrakeArmed = false,
  ): void {
    this.maxFlapNotch = Math.max(0, flapDetentsCount - 1);
    this.retractableGear = retractableGear;
    this.hasSpeedBrakes = hasSpeedBrakes;
    this.hasSpeedBrakeArmed = hasSpeedBrakeArmed;
    this.state.flapNotch = Math.min(this.state.flapNotch, this.maxFlapNotch);
    this.state.gearDown = true;
    this.state.speedBrakeMode = 'retracted';
  }

  cycleSpeedBrakes(reverse = false): void {
    if (!this.hasSpeedBrakes) return;
    if (!this.hasSpeedBrakeArmed) {
      this.state.speedBrakeMode = this.state.speedBrakeMode === 'extended' ? 'retracted' : 'extended';
      return;
    }
    const order = ['retracted', 'armed', 'extended'] as const;
    const idx = order.indexOf(this.state.speedBrakeMode);
    const nextIdx = (idx + (reverse ? -1 : 1) + order.length) % order.length;
    this.state.speedBrakeMode = order[nextIdx];
  }

  resetForFlight(airborne: boolean, initialThrottle = 0, initialTrim = 0): void {
    this.stickPitch = 0;
    this.stickRoll = 0;
    this.stopFreeLook();
    this.lookYawRad = 0;
    this.lookPitchRad = 0;
    this.state.pitch = 0;
    this.state.roll = 0;
    this.state.yaw = 0;
    this.state.trim = initialTrim;
    this.state.engineOn = true;
    this.state.throttle = initialThrottle;
    this.state.flapNotch = 0;
    this.state.gearDown = true;
    this.state.speedBrakeMode = 'retracted';
    this.state.brakeLeft = 0;
    this.state.brakeRight = 0;
    this.state.parkingBrake = !airborne;
  }

  private toggleMouseControl(): void {
    if (this.pointerLocked) {
      document.exitPointerLock?.();
    } else {
      try {
        const res = this.targetEl.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore if browser rejects pointer lock outside gesture
      }
    }
  }

  private bindEvents(): void {
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.targetEl;
      if (!this.canFreeLook()) this.stopFreeLook();
      this.callbacks.onPointerLockChange(this.pointerLocked);
    });

    // Suppress default right-click menu on 3D viewport so RMB can be held for free-look
    this.targetEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    this.targetEl.addEventListener('mousedown', (e) => {
      if (e.button !== 2) return;
      if (!this.canFreeLook()) return;
      e.preventDefault();
      this.freeLookActive = true;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
      if (!this.pointerLocked) this.targetEl.style.cursor = 'grabbing';
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.stopFreeLook();
    });

    // Mouse movement updates either RMB free-look or virtual joystick (pull down -> pitch UP, right -> roll RIGHT)
    window.addEventListener('mousemove', (e) => {
      if (this.freeLookActive) {
        if (!this.canFreeLook() || (e.buttons & 2) === 0) {
          this.stopFreeLook();
        } else {
          const dx = this.pointerLocked ? e.movementX : e.clientX - this.lastLookX;
          const dy = this.pointerLocked ? e.movementY : e.clientY - this.lastLookY;
          this.lastLookX = e.clientX;
          this.lastLookY = e.clientY;
          const lookSens = 0.0042;
          this.lookYawRad = Math.max(-2.7, Math.min(2.7, this.lookYawRad - dx * lookSens));
          this.lookPitchRad = Math.max(-1.15, Math.min(1.3, this.lookPitchRad - dy * lookSens));
          return;
        }
      }
      if (!this.pointerLocked) return;
      const sensX = 0.0027;
      const sensY = 0.0031;
      this.stickRoll = Math.max(-1, Math.min(1, this.stickRoll + e.movementX * sensX));
      this.stickPitch = Math.max(-1, Math.min(1, this.stickPitch + e.movementY * sensY));
    });

    window.addEventListener('keydown', (e) => {
      // Ignore keyboard shortcuts if user is typing in a select/input
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const code = e.code;
      this.keys.add(code);

      if (
        code === 'Space' ||
        code === 'Tab' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        e.preventDefault();
      }

      // - / =(+): F-15 SE2 style incremental throttle (allow key repeat)
      if (code === 'Minus' || code === 'Equal') {
        if (e.shiftKey) {
          this.state.throttle = code === 'Equal' ? 1 : 0;
        } else {
          const delta = code === 'Equal' ? 0.125 : -0.125;
          this.state.throttle = Math.max(0, Math.min(1, this.state.throttle + delta));
        }
        if (this.state.throttle > 0.15) this.state.parkingBrake = false;
        return;
      }

      if (e.repeat) return;

      // Tab: cycle simulation time rate (1x -> 2x -> 4x -> 1x)
      if (code === 'Tab') {
        this.callbacks.onSimRateCycle?.();
        return;
      }

      // J: toggle mouse joystick control (Pointer Lock ON/OFF)
      if (code === 'KeyJ') {
        this.toggleMouseControl();
        return;
      }

      // Shift+M: Mute / Unmute audio
      if (code === 'KeyM' && e.shiftKey) {
        this.callbacks.onAudioToggle?.();
        return;
      }

      // M: toggle left-side Tactical Map drawer
      if (code === 'KeyM' && !e.shiftKey) {
        this.callbacks.onNavMapToggle();
        return;
      }

      // N: switch directly to clean NAV / RTB mode
      if (code === 'KeyN') {
        this.callbacks.onSelectNavMode?.();
        return;
      }

      // 1-9: Throttle (1..7 linear 0%..85% MIL dry thrust, 8 = 92.5% half AB, 9 = 100% full AB)
      const digitMatch = /^(?:Digit|Numpad)([1-9])$/.exec(code);
      if (digitMatch) {
        const n = Number(digitMatch[1]);
        this.state.throttle = n <= 7 ? ((n - 1) / 6) * 0.85 : n === 8 ? 0.925 : 1.0;
        if (this.state.throttle > 0.12) this.state.parkingBrake = false;
        return;
      }

      // F-15 SE2 combat & systems bindings
      if (code === 'KeyF' && !e.shiftKey) {
        this.callbacks.onFlareDeploy?.();
      } else if (code === 'KeyC') {
        this.callbacks.onChaffDeploy?.();
      } else if (code === 'KeyE') {
        this.callbacks.onEcmToggle?.();
      } else if (code === 'KeyA') {
        this.callbacks.onApToggle?.();
      } else if (code === 'KeyZ' || code === 'BracketLeft') {
        this.callbacks.onRadarRangeCycle?.(-1);
      } else if (code === 'KeyX' || code === 'BracketRight') {
        this.callbacks.onRadarRangeCycle?.(1);
      } else if (code === 'KeyL' && this.retractableGear) {
        this.toggleGear();
      } else if (code === 'KeyB') {
        // Simple airbrake toggle in air / wheel brake toggle on ground
        if (this.callbacks.isOnGround?.()) {
          this.state.parkingBrake = !this.state.parkingBrake;
        } else if (this.hasSpeedBrakes) {
          this.state.speedBrakeMode = this.state.speedBrakeMode === 'extended' ? 'retracted' : 'extended';
        }
      } else if (code === 'KeyR') {
        // Quick center virtual stick
        this.stickPitch = 0;
        this.stickRoll = 0;
      } else if (code === 'KeyH') {
        this.callbacks.onHudToggle?.();
      } else if (code === 'KeyV') {
        this.callbacks.onCombatModeCycle?.();
      } else if (code === 'KeyS') {
        this.callbacks.onSelectWeaponSlot?.('S');
      } else if (code === 'KeyG') {
        this.callbacks.onSelectWeaponSlot?.('G');
      } else if (code === 'KeyT') {
        if (e.shiftKey) {
          this.callbacks.onSelectMissionObjective?.();
        } else {
          this.callbacks.onTargetCycle?.(1);
        }
      } else if (code === 'KeyW' || code === 'KeyU') {
        this.callbacks.onWeaponCycle?.();
      } else if (code === 'Space' || code === 'Enter') {
        this.callbacks.onWeaponFire?.();
      } else if (code === 'KeyP') {
        this.callbacks.onPauseToggle();
      } else if (code === 'Backspace') {
        this.callbacks.onReset();
      }
    });

    this.targetEl.addEventListener('mousedown', (e) => {
      if (e.button === 0 && this.pointerLocked) {
        this.callbacks.onWeaponFire?.();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.stopFreeLook();
    });
  }

  /** Smoothly returns cockpit free-look to straight ahead once RMB is released or mode changes */
  updateLook(dt: number): void {
    if (this.freeLookActive && !this.canFreeLook()) {
      this.stopFreeLook();
    }
    if (!this.freeLookActive && (this.lookYawRad !== 0 || this.lookPitchRad !== 0)) {
      const k = Math.min(1, dt * 11);
      this.lookYawRad += (0 - this.lookYawRad) * k;
      this.lookPitchRad += (0 - this.lookPitchRad) * k;
      if (Math.abs(this.lookYawRad) < 0.001) this.lookYawRad = 0;
      if (Math.abs(this.lookPitchRad) < 0.001) this.lookPitchRad = 0;
    }
  }

  /** Called every render/sim tick to apply continuous keyboard, mouse, or mobile gyroscope inputs */
  update(dt: number, onGround = false): void {
    // Arrow keys act as a spring-centered F-15 SE2 virtual stick (when not in mouse Pointer Lock):
    // Down = pull up (+pitch), Up = push down (-pitch), Left/Right = roll.
    // Releasing the keys smoothly centers the stick so the jet holds its new attitude instead of continuing to pitch.
    const pitchKey = (this.keys.has('ArrowDown') ? 1 : 0) - (this.keys.has('ArrowUp') ? 1 : 0);
    const rollKey = (this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('ArrowLeft') ? 1 : 0);

    if (pitchKey !== 0) {
      this.stickPitch = Math.max(-1, Math.min(1, this.stickPitch + pitchKey * dt * 5.5));
    } else if (this.gyroActive) {
      this.stickPitch = this.gyroPitch;
    } else if (!this.pointerLocked) {
      this.stickPitch *= Math.max(0, 1 - dt * 12);
      if (Math.abs(this.stickPitch) < 0.005) this.stickPitch = 0;
    }

    if (rollKey !== 0) {
      this.stickRoll = Math.max(-1, Math.min(1, this.stickRoll + rollKey * dt * 6.0));
    } else if (this.gyroActive) {
      this.stickRoll = this.gyroRoll;
    } else if (!this.pointerLocked) {
      this.stickRoll *= Math.max(0, 1 - dt * 12);
      if (Math.abs(this.stickRoll) < 0.005) this.stickRoll = 0;
    }

    // Apply subtle center deadzone + responsive curve
    const shapeAxis = (v: number): number => {
      const dead = this.gyroActive ? 0.075 : 0.025;
      const abs = Math.abs(v);
      if (abs <= dead) return 0;
      const norm = (abs - dead) / (1 - dead);
      return Math.sign(v) * (0.72 * norm + 0.28 * norm * norm);
    };

    this.state.pitch = shapeAxis(this.stickPitch);
    this.state.roll = shapeAxis(this.stickRoll);

    // No manual yaw: on the ground, mouse X / roll steers the nosewheel smoothly; in the air, FBW coordinates roll + yaw!
    const targetYaw = onGround ? this.state.roll : 0;
    this.state.yaw += (targetYaw - this.state.yaw) * Math.min(1, dt * 10);

    // Elevator trim is automatic (FBW level-flight hold)
    this.state.trim = 0;

    // Brakes: Comma/Period or holding Space on ground (desktop) OR mobile hold-to-brake pad
    const spaceBrake = onGround && this.keys.has('Space');
    const bl = this.touchBrake || spaceBrake || this.keys.has('Comma') ? 1 : 0;
    const br = this.touchBrake || spaceBrake || this.keys.has('Period') ? 1 : 0;
    this.state.brakeLeft += (bl - this.state.brakeLeft) * Math.min(1, dt * 14);
    this.state.brakeRight += (br - this.state.brakeRight) * Math.min(1, dt * 14);
  }
}
