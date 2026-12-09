export type WeaponDomain = 'AA' | 'AG';

export type WeaponGuidance = 'ir' | 'radar' | 'arm' | 'eo' | 'lgb' | 'ccip';

export interface WeaponSpec {
  id: string;
  shortName: string;
  longName: string;
  domain: WeaponDomain;
  guidance: WeaponGuidance;
  /** Max effective range in meters */
  maxRangeM: number;
  /** Max cruise speed in m/s (0 for unguided/glide bombs) */
  maxSpeedMps: number;
  /** Rocket motor burn time in seconds (0 for bombs) */
  burnTimeSec: number;
  /** Max lateral turn rate in rad/s */
  turnRateRadS: number;
  /** Blast kill radius in meters */
  blastRadiusM: number;
  /** Default loadout count */
  defaultCount: number;
}

/** F-15E Strike Eagle weapon specs derived from F-15 SE2 (f15se2-ex missiles[] / sams[]) */
export const WEAPON_CATALOG: Record<string, WeaponSpec> = {
  aim9m: {
    id: 'aim9m',
    shortName: 'AIM-9M',
    longName: 'Sidewinder',
    domain: 'AA',
    guidance: 'ir',
    maxRangeM: 18500,
    maxSpeedMps: 850,
    burnTimeSec: 5.2,
    turnRateRadS: 2.2,
    blastRadiusM: 22,
    defaultCount: 4,
  },
  aim120: {
    id: 'aim120',
    shortName: 'AIM-120',
    longName: 'AMRAAM',
    domain: 'AA',
    guidance: 'radar',
    maxRangeM: 52000,
    maxSpeedMps: 1200,
    burnTimeSec: 8.5,
    turnRateRadS: 1.6,
    blastRadiusM: 28,
    defaultCount: 4,
  },
  agm88: {
    id: 'agm88',
    shortName: 'AGM-88A',
    longName: 'HARM',
    domain: 'AG',
    guidance: 'arm',
    maxRangeM: 42000,
    maxSpeedMps: 880,
    burnTimeSec: 22.0,
    turnRateRadS: 1.25,
    blastRadiusM: 65,
    defaultCount: 2,
  },
  agm65: {
    id: 'agm65',
    shortName: 'AGM-65D',
    longName: 'Maverick',
    domain: 'AG',
    guidance: 'eo',
    maxRangeM: 24000,
    maxSpeedMps: 620,
    burnTimeSec: 18.0,
    turnRateRadS: 1.15,
    blastRadiusM: 75,
    defaultCount: 4,
  },
  gbu12: {
    id: 'gbu12',
    shortName: 'GBU-12',
    longName: 'Paveway II',
    domain: 'AG',
    guidance: 'lgb',
    maxRangeM: 11500,
    maxSpeedMps: 0,
    burnTimeSec: 0,
    turnRateRadS: 0.72,
    blastRadiusM: 85,
    defaultCount: 4,
  },
  mk82: {
    id: 'mk82',
    shortName: 'Mk-82',
    longName: 'Slick 500lb',
    domain: 'AG',
    guidance: 'ccip',
    maxRangeM: 9000,
    maxSpeedMps: 0,
    burnTimeSec: 0,
    turnRateRadS: 0,
    blastRadiusM: 95,
    defaultCount: 6,
  },
};

export interface LoadoutState {
  counts: Record<string, number>;
  gunRounds: number;
  chaff: number;
  flares: number;
  ecmOn: boolean;
  selectedAaId: string;
  selectedAgId: string;
}

const AA_ORDER = ['aim120', 'aim9m'];
const AG_ORDER = ['mk82', 'gbu12', 'agm65', 'agm88'];

export function createDefaultLoadout(): LoadoutState {
  const counts: Record<string, number> = {};
  for (const spec of Object.values(WEAPON_CATALOG)) {
    counts[spec.id] = spec.defaultCount;
  }
  return {
    counts,
    gunRounds: 940,
    chaff: 30,
    flares: 30,
    ecmOn: false,
    selectedAaId: 'aim120',
    selectedAgId: 'mk82',
  };
}

export function cycleLoadoutWeapon(loadout: LoadoutState, domain: WeaponDomain): WeaponSpec {
  const order = domain === 'AA' ? AA_ORDER : AG_ORDER;
  const currentId = domain === 'AA' ? loadout.selectedAaId : loadout.selectedAgId;
  const idx = Math.max(0, order.indexOf(currentId));
  let nextId = currentId;
  for (let step = 1; step <= order.length; step++) {
    const candidate = order[(idx + step) % order.length];
    if ((loadout.counts[candidate] ?? 0) > 0) {
      nextId = candidate;
      break;
    }
  }
  if (domain === 'AA') loadout.selectedAaId = nextId;
  else loadout.selectedAgId = nextId;
  return WEAPON_CATALOG[nextId];
}

export function getActiveWeaponSpec(loadout: LoadoutState, domain: WeaponDomain): WeaponSpec {
  const id = domain === 'AA' ? loadout.selectedAaId : loadout.selectedAgId;
  return WEAPON_CATALOG[id] ?? WEAPON_CATALOG.mk82;
}
