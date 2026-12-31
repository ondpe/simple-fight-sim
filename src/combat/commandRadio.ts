import { M_TO_NM, RAD_TO_DEG } from '../physics/atmosphere';
import type { AircraftTelemetry } from '../physics/fdm';
import type { AirportData, MilitaryTargetData } from '../world/types';
import type { EnemyFighter } from './threats';

export type RadioSender = 'awacs' | 'alert' | 'bda' | 'pilot' | 'sys';

export interface RadioMessage {
  id: number;
  sender: RadioSender;
  text: string;
}

export interface CommandRadioSnapshot {
  freq: string;
  callsign: string;
  messages: RadioMessage[];
}

function bearingDeg(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return ((Math.atan2(toX - fromX, -(toZ - fromZ)) * RAD_TO_DEG) + 360) % 360;
}

function fmtHdg(deg: number): string {
  return `${String(Math.round(deg) % 360).padStart(3, '0')}°`;
}

/**
 * AWACS / Tactical Command Radio ("OVERLORD" on 255.000 MHz).
 * Delivers real-time bandit BRAA callouts, SAM launch warnings, BDA target hit
 * confirmations, air-to-air splashes, bingo fuel alerts, and RTB vectors.
 */
export class CommandRadioSystem {
  private readonly freq = '255.000';
  private readonly awacsName = 'OVERLORD';
  private pilotCallsign = 'STRIKE 1';
  private messages: RadioMessage[] = [];
  private nextMsgId = 1;
  private dirty = true;

  private banditCalloutCooldown = 8;
  private announcedAirborne = false;
  private announcedBingo = false;
  private announcedLowFuel = false;
  private announcedRtb = false;

  setPilotCallsign(callsign: string): void {
    this.pilotCallsign = (callsign.trim() || 'STRIKE 1').toUpperCase();
  }

  private push(sender: RadioSender, text: string): void {
    this.messages.push({ id: this.nextMsgId++, sender, text });
    if (this.messages.length > 18) this.messages.shift();
    this.dirty = true;
  }

  resetForMission(
    callsign: string,
    homeBaseIcao: string,
    primary: MilitaryTargetData,
    fromX: number,
    fromZ: number,
  ): void {
    this.setPilotCallsign(callsign);
    this.messages = [];
    this.banditCalloutCooldown = 10;
    this.announcedAirborne = false;
    this.announcedBingo = false;
    this.announcedLowFuel = false;
    this.announcedRtb = false;

    const brg = bearingDeg(fromX, fromZ, primary.x, primary.z);
    const nm = Math.hypot(primary.x - fromX, primary.z - fromZ) * M_TO_NM;
    this.push(
      'awacs',
      `${this.pilotCallsign}, cleared for takeoff ${homeBaseIcao}. Primary: ${primary.name}, BRAA ${fmtHdg(brg)} / ${nm.toFixed(0)} NM. Weapons free.`,
    );
  }

  notifyTargetDestroyed(
    target: MilitaryTargetData,
    isPrimary: boolean,
    isSecondary: boolean,
    homeBase: AirportData | undefined,
    px: number,
    pz: number,
  ): void {
    if (isPrimary) {
      const rtbNote = homeBase
        ? ` RTB ${homeBase.icao} ${fmtHdg(bearingDeg(px, pz, homeBase.x, homeBase.z))} / ${(Math.hypot(homeBase.x - px, homeBase.z - pz) * M_TO_NM).toFixed(0)} NM.`
        : '';
      this.push('bda', `Shack! PRIMARY destroyed — ${target.name} (+${target.points}).${rtbNote}`);
    } else if (isSecondary) {
      this.push('bda', `Shack! SECONDARY destroyed — ${target.name} (+${target.points}). Good hit!`);
    } else {
      this.push('bda', `Direct hit confirmed — ${target.name} destroyed (+${target.points}).`);
    }
  }

  notifyAirKill(fighterLabel: string): void {
    this.push('bda', `Splash one ${fighterLabel}! Good kill, ${this.pilotCallsign}.`);
  }

  notifyMissileLaunch(missileName: string, launcher: string): void {
    this.push('alert', `${this.pilotCallsign}, ${missileName} launch from ${launcher.toUpperCase()}! Defend!`);
  }

  notifyMissileEvaded(missileName: string): void {
    this.push('awacs', `${missileName} defeated, you are clean.`);
  }

  notifyBattleDamage(missileName: string, healthPct: number): void {
    this.push('alert', `${this.pilotCallsign} hit by ${missileName}! Airframe ${healthPct}%, check thrust.`);
  }

  notifySafeRtb(baseIcao: string): void {
    if (this.announcedRtb) return;
    this.announcedRtb = true;
    this.push('bda', `Welcome home, ${this.pilotCallsign}. Safe on deck at ${baseIcao}.`);
  }

  notifyRearmed(baseIcao: string, penaltyPts: number): void {
    this.push(
      'awacs',
      `${this.pilotCallsign}, ground crew at ${baseIcao} completed rearm, refuel & repair (-${penaltyPts} PTS). Cleared for takeoff.`,
    );
  }

  notifyFriendlySamLaunch(baseName: string, samName: string, banditLabel: string): void {
    this.push(
      'awacs',
      `${baseName} Air Defense launching ${samName} at ${banditLabel} — covering your six!`,
    );
  }

  notifyFriendlySamKill(baseName: string, samName: string, banditLabel: string): void {
    this.push(
      'bda',
      `Splash one ${banditLabel}! ${baseName} ${samName} defense battery neutralized the bandit.`,
    );
  }

  requestPicture(px: number, pz: number, fighters: EnemyFighter[]): void {
    this.push('pilot', `${this.awacsName}, ${this.pilotCallsign}, request picture.`);
    const alive = fighters.filter((f) => f.alive);
    if (alive.length === 0) {
      this.push('awacs', `${this.pilotCallsign}, picture clean — no bandits on scope.`);
      return;
    }
    alive.sort((a, b) => Math.hypot(a.pos.x - px, a.pos.z - pz) - Math.hypot(b.pos.x - px, b.pos.z - pz));
    const nearest = alive[0];
    const brg = bearingDeg(px, pz, nearest.pos.x, nearest.pos.z);
    const nm = Math.hypot(nearest.pos.x - px, nearest.pos.z - pz) * M_TO_NM;
    const angels = Math.max(1, Math.round((nearest.pos.y * 3.28084) / 1000));
    this.push(
      'awacs',
      `Picture: ${alive.length} group${alive.length > 1 ? 's' : ''}. Nearest ${nearest.spec.type} ${nearest.spec.natoName}, BRAA ${fmtHdg(brg)} / ${nm.toFixed(0)} NM, Angels ${angels}.`,
    );
  }

  requestTargetVector(px: number, pz: number, target: MilitaryTargetData | null): void {
    this.push('pilot', `${this.awacsName}, request target vector.`);
    if (!target) {
      this.push('awacs', `${this.pilotCallsign}, all assigned ground targets neutralized. RTB.`);
      return;
    }
    const brg = bearingDeg(px, pz, target.x, target.z);
    const nm = Math.hypot(target.x - px, target.z - pz) * M_TO_NM;
    this.push(
      'awacs',
      `Target ${target.name}: BRAA ${fmtHdg(brg)} / ${nm.toFixed(0)} NM. Threat: ${target.samType} (${target.samRangeKm} km).`,
    );
  }

  requestRtbVector(px: number, pz: number, homeBase: AirportData | undefined): void {
    this.push('pilot', `${this.awacsName}, request vector home.`);
    if (!homeBase) {
      this.push('awacs', `${this.pilotCallsign}, no friendly base in range.`);
      return;
    }
    const brg = bearingDeg(px, pz, homeBase.x, homeBase.z);
    const nm = Math.hypot(homeBase.x - px, homeBase.z - pz) * M_TO_NM;
    this.push('awacs', `Vector ${homeBase.icao} (${homeBase.name}): fly ${fmtHdg(brg)}, ${nm.toFixed(0)} NM.`);
  }

  update(
    dt: number,
    px: number,
    pz: number,
    telemetry: AircraftTelemetry,
    fighters: EnemyFighter[],
    homeBase: AirportData | undefined,
  ): void {
    if (!this.announcedAirborne && !telemetry.onGround && telemetry.aglFt > 180) {
      this.announcedAirborne = true;
      const aliveCount = fighters.filter((f) => f.alive).length;
      this.push(
        'awacs',
        `${this.pilotCallsign} airborne, radar contact. ${aliveCount > 0 ? `${aliveCount} bandits airborne in sector.` : 'Sector clear.'}`,
      );
    }

    // Bingo fuel alerts
    if (this.announcedAirborne && !this.announcedBingo && telemetry.fuelPct <= 22 && telemetry.fuelPct > 0) {
      this.announcedBingo = true;
      const rtb = homeBase
        ? ` RTB ${homeBase.icao} ${fmtHdg(bearingDeg(px, pz, homeBase.x, homeBase.z))} / ${(Math.hypot(homeBase.x - px, homeBase.z - pz) * M_TO_NM).toFixed(0)} NM.`
        : '';
      this.push('alert', `${this.pilotCallsign}, BINGO fuel (${Math.round(telemetry.fuelPct)}%).${rtb}`);
    } else if (this.announcedAirborne && !this.announcedLowFuel && telemetry.fuelPct <= 8 && telemetry.fuelPct > 0) {
      this.announcedLowFuel = true;
      this.push('alert', `${this.pilotCallsign}, EMERGENCY fuel (${Math.round(telemetry.fuelPct)}%)! Land immediately!`);
    }

    // Periodic bandit BRAA callouts while airborne
    this.banditCalloutCooldown = Math.max(0, this.banditCalloutCooldown - dt);
    if (this.announcedAirborne && !telemetry.onGround && this.banditCalloutCooldown <= 0) {
      const alive = fighters.filter((f) => f.alive);
      if (alive.length > 0) {
        alive.sort((a, b) => Math.hypot(a.pos.x - px, a.pos.z - pz) - Math.hypot(b.pos.x - px, b.pos.z - pz));
        const nearest = alive[0];
        const distM = Math.hypot(nearest.pos.x - px, nearest.pos.z - pz);
        const nm = distM * M_TO_NM;
        if (nm <= 52) {
          const brg = bearingDeg(px, pz, nearest.pos.x, nearest.pos.z);
          const angels = Math.max(1, Math.round((nearest.pos.y * 3.28084) / 1000));
          const hot = nm <= 24 ? ', HOT!' : '';
          this.push(
            nm <= 18 ? 'alert' : 'awacs',
            `Bandit ${nearest.spec.type} — BRAA ${fmtHdg(brg)} / ${nm.toFixed(0)} NM, Angels ${angels}${hot}`,
          );
          this.banditCalloutCooldown = nm <= 18 ? 22 : 38;
        } else {
          this.banditCalloutCooldown = 14;
        }
      } else {
        this.banditCalloutCooldown = 20;
      }
    }
  }

  consumeDirty(): boolean {
    if (!this.dirty) return false;
    this.dirty = false;
    return true;
  }

  getSnapshot(): CommandRadioSnapshot {
    return {
      freq: this.freq,
      callsign: this.awacsName,
      messages: this.messages,
    };
  }
}
