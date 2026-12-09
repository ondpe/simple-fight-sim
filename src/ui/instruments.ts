import type { AircraftSpec } from '../aircraft/types';
import type { AircraftTelemetry, ControlInputs } from '../physics/fdm';

/**
 * Compact fighter aircraft systems status strip (engine, throttle, N1, flaps, trim, gear, speedbrake, brakes).
 * Replaces the legacy civil analog 6-pack dials since fighters use the HUD + Dual MFD + TEWS RWR console.
 */
export class InstrumentPanel {
  private readonly container: HTMLElement;
  private spec: AircraftSpec;
  private statusEl!: HTMLElement;
  private lastStatusHtml = '';

  constructor(container: HTMLElement, spec: AircraftSpec) {
    this.container = container;
    this.spec = spec;
    this.render();
  }

  setAircraft(spec: AircraftSpec): void {
    this.spec = spec;
    this.lastStatusHtml = '';
    this.render();
  }

  setQnh(_hpa: number): void {
    // Kept for API compatibility; fighters read baro alt directly on HUD
  }

  private render(): void {
    this.container.innerHTML = '';
    const status = document.createElement('div');
    status.className = 'status-strip';
    this.statusEl = status;
    this.container.appendChild(status);
  }

  update(t: AircraftTelemetry, inputs: ControlInputs): void {
    const thrPct = Math.round(inputs.throttle * 100);
    const flapDeg = Math.round(t.flapDeg);
    const trimPct = Math.round(inputs.trim * 100);
    const gearState = t.gearPos > 0.9 ? 'GEAR DN' : t.gearPos < 0.1 ? 'GEAR UP' : 'GEAR …';
    const gearCls = t.gearPos > 0.9 ? 'ok' : t.gearPos < 0.1 ? 'muted' : 'warn';
    const gearBadge = this.spec.retractableGear
      ? `<span class="badge ${gearCls}" title="Landing Gear [G]">◎ ${gearState}</span>`
      : '';

    let sbBadge = '';
    if (this.spec.speedBrakes) {
      const sbPct = Math.round(t.speedBrakePos * 100);
      if (t.speedBrakeGroundActive && sbPct > 20) {
        sbBadge = `<span class="badge warn" title="Ground Spoilers [B]">⇕ GND</span>`;
      } else if (t.speedBrakeMode === 'extended' || sbPct > 8) {
        sbBadge = `<span class="badge warn" title="Speed Brakes [B]">⇕ SB ${sbPct}%</span>`;
      } else if (t.speedBrakeMode === 'armed') {
        sbBadge = `<span class="badge info" title="Speed Brakes ARMED [B]">⇕ ARM</span>`;
      } else {
        sbBadge = `<span class="badge muted" title="Speed Brakes Retracted [B]">⇕ RET</span>`;
      }
    }

    const brakeActive = inputs.brakeLeft > 0.1 || inputs.brakeRight > 0.1;
    const brakeSides = `${inputs.brakeLeft > 0.1 ? 'L' : ''}${inputs.brakeRight > 0.1 ? 'R' : ''}`;
    const powerLabel = `N1 ${Math.round(t.rpm)}%`;

    const nextHtml = `
      <span class="badge ${inputs.engineOn ? 'ok' : 'danger'}" title="Engine [0]">⚡ ${inputs.engineOn ? 'ON' : 'OFF'}</span>
      <span class="badge ${t.afterburner ? 'warn' : ''}" title="Throttle [1–8 / 9 AB]">▲ ${t.afterburner ? 'AB' : `${thrPct}%`}</span>
      <span class="badge" title="Engine N1 %">${powerLabel}</span>
      <span class="badge ${flapDeg > 1 ? 'info' : ''}" title="Flaps [F/R]">◿ ${flapDeg}°</span>
      <span class="badge" title="Pitch Trim [W/S]">↕ ${trimPct >= 0 ? '+' : ''}${trimPct}%</span>
      ${gearBadge}
      ${sbBadge}
      ${inputs.parkingBrake ? '<span class="badge warn" title="Parking Brake [Space]">🅿 PARK</span>' : ''}
      ${brakeActive ? `<span class="badge warn" title="Wheel Brakes [, / .]">BRK ${brakeSides}</span>` : ''}
      ${t.stallWarning ? '<span class="badge danger blink" title="Stall Warning">⚠ STALL</span>' : ''}
    `;
    if (nextHtml !== this.lastStatusHtml) {
      this.lastStatusHtml = nextHtml;
      this.statusEl.innerHTML = nextHtml;
    }
  }
}
