import { M_TO_NM } from '../physics/atmosphere';
import type { AirportData, MilitaryTargetData } from '../world/types';
import { createDefaultLoadout, type LoadoutState } from '../combat/weapons';

export type DifficultyId = 'rookie' | 'pilot' | 'veteran' | 'ace';

export interface DifficultyConfig {
  id: DifficultyId;
  label: string;
  scoreMult: number;
  description: string;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  rookie: { id: 'rookie', label: 'Rookie (0.75×)', scoreMult: 0.75, description: 'Volnější PVO, ideální pro nácvik' },
  pilot: { id: 'pilot', label: 'Pilot (1.0×)', scoreMult: 1.0, description: 'Vyvážená kampaň F-15 SE2' },
  veteran: { id: 'veteran', label: 'Veteran (1.5×)', scoreMult: 1.5, description: 'Aktivní SAM a stíhači' },
  ace: { id: 'ace', label: 'Ace (2.0×)', scoreMult: 2.0, description: 'Plná bojová intenzita Desert Storm' },
};

export type LoadoutPresetId = 'balanced' | 'sead' | 'precision' | 'stealth' | 'cap';

export interface LoadoutPreset {
  id: LoadoutPresetId;
  label: string;
  summary: string;
  build: () => LoadoutState;
}

export const LOADOUT_PRESETS: LoadoutPreset[] = [
  {
    id: 'balanced',
    label: 'Balanced Strike',
    summary: '6× Mk-82, 4× GBU-12, 4× AGM-65D, 2× HARM, 4× AIM-120, 4× AIM-9M',
    build: () => createDefaultLoadout(),
  },
  {
    id: 'stealth',
    label: 'Stealth Nighthawk (LGB)',
    summary: '8× GBU-12 Paveway II, 2× AGM-88A HARM (internal bay)',
    build: () => {
      const l = createDefaultLoadout();
      l.counts = { aim120: 0, aim9m: 0, agm88: 2, agm65: 0, gbu12: 8, mk82: 0 };
      l.gunRounds = 0;
      l.selectedAgId = 'gbu12';
      return l;
    },
  },
  {
    id: 'sead',
    label: 'SEAD Wild Weasel',
    summary: '6× AGM-88A HARM, 4× AGM-65D, 2× GBU-12, 4× AIM-120, 4× AIM-9M',
    build: () => {
      const l = createDefaultLoadout();
      l.counts = { aim120: 4, aim9m: 4, agm88: 6, agm65: 4, gbu12: 2, mk82: 0 };
      l.selectedAgId = 'agm88';
      return l;
    },
  },
  {
    id: 'precision',
    label: 'Deep Precision Strike',
    summary: '8× GBU-12 LGB, 6× Mk-82, 4× AGM-65D, 2× HARM, 2× AIM-120, 2× AIM-9M',
    build: () => {
      const l = createDefaultLoadout();
      l.counts = { aim120: 2, aim9m: 2, agm88: 2, agm65: 4, gbu12: 8, mk82: 6 };
      l.selectedAgId = 'gbu12';
      return l;
    },
  },
  {
    id: 'cap',
    label: 'Air Superiority CAP',
    summary: '8× AIM-120 AMRAAM, 6× AIM-9M, 2× AGM-88A HARM, 2× AGM-65D',
    build: () => {
      const l = createDefaultLoadout();
      l.counts = { aim120: 8, aim9m: 6, agm88: 2, agm65: 2, gbu12: 0, mk82: 0 };
      l.selectedAaId = 'aim120';
      l.selectedAgId = 'agm88';
      return l;
    },
  },
];

export interface PendingMissionState {
  theaterId: TheaterId;
  codename: string;
  difficulty: DifficultyId;
  aircraftId: string;
  homeBaseIcao: string;
  loadoutId: LoadoutPresetId;
  primaryId: string;
  secondaryId: string;
  pylons?: PylonLoadoutConfig;
}

export interface SavedSortieState {
  mission: PendingMissionState;
  posX: number;
  posY: number;
  posZ: number;
  velX: number;
  velY: number;
  velZ: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  throttle: number;
  gearDown: boolean;
  onGround: boolean;
  fuelKg: number;
  playerHealthPct: number;
  damageThrustScale: number;
  destroyedIds: string[];
  userTargetIds: string[];
  loadout: LoadoutState;
  score: number;
  groundKills: number;
  airKills: number;
  rearmCount: number;
  rearmPenalty: number;
  sortieTimeSec: number;
  savedAt: number;
}

export interface TheaterClockState {
  timeHours: number;
  dayOfYear: number;
}

export interface PilotProfile {
  callsign: string;
  careerScore: number;
  sorties: number;
  groundKills: number;
  airKills: number;
  medals: string[];
  captures: number;
  theaterDestroyed?: Record<string, string[]>;
  theaterCleared?: string[];
  theaterClocks?: Record<string, TheaterClockState>;
  favoritePylons?: Record<string, PylonLoadoutConfig>;
  preferredAircraftId?: string;
  lastTheaterId?: TheaterId;
  pendingMission?: PendingMissionState | null;
  savedSortie?: SavedSortieState | null;
}

export type TheaterId =
  | 'vietnam'
  | 'libya'
  | 'central-europe'
  | 'persian-gulf'
  | 'balkans-1999'
  | 'iran-strike'
  | 'ukraine-deep-strike'
  | 'nato-east-front'
  | 'taiwan-defense';

export interface TheaterOption {
  id: TheaterId;
  label: string;
  era: string;
  year: number;
  startDayOfYear: number;
  durationDays: number;
  startHour: number;
  subtitle: string;
  situation: string;
}

export const THEATER_CATALOG: TheaterOption[] = [
  {
    id: 'vietnam',
    label: '1972 — Vietnam: Rolling Thunder / Linebacker',
    era: '1972',
    year: 1972,
    startDayOfYear: 130, // May 10, 1972 (Operation Linebacker)
    durationDays: 165,
    startHour: 6.5,
    subtitle: 'Yankee Station (CVA-64 / CVA-43) vs. Hanoi, Haiphong, Paul Doumer & Dragon’s Jaw',
    situation:
      'US Navy & Air Force strike packages launch from Yankee Station carriers in the Gulf of Tonkin against North Vietnamese (NVA) logistics, rail bridges, and airfields around Hanoi and Haiphong. Dense SA-2 Guideline SAM belts and MiG-21 interceptors defend the Red River Delta.',
  },
  {
    id: 'libya',
    label: '1986 — Libya: Gulf of Sidra / El Dorado Canyon',
    era: '1986',
    year: 1986,
    startDayOfYear: 82, // Mar 23, 1986 (Gulf of Sidra -> Apr 15 El Dorado Canyon)
    durationDays: 25,
    startHour: 22.0,
    subtitle: 'USS Saratoga CV-60 & USS America CV-66 vs. Tripoli, Sirte SA-5 & Ras Lanuf',
    situation:
      'US Sixth Fleet carrier battle groups confront Gaddafi’s Libyan Arab Air Force across the "Line of Death" in the Gulf of Sidra. Long-range SA-5 Gammon radar sites at Sirte and coastal airbases protect Tripoli command complexes and oil infrastructure.',
  },
  {
    id: 'central-europe',
    label: '1988 — Central Europe: Fulda Gap',
    era: '1988',
    year: 1988,
    startDayOfYear: 278, // Oct 5, 1988 (Autumn offensive into Winter)
    durationDays: 95,
    startHour: 6.0,
    subtitle: 'Ramstein AB & West Germany vs. Warsaw Pact SAMs & Armor',
    situation:
      'Cold War goes hot: Warsaw Pact armored divisions push westward through the Fulda Gap toward Frankfurt. NATO air wings operate from West German bases to smash Soviet tank columns, forward supply depots, and layered Buk/S-300 air defenses.',
  },
  {
    id: 'persian-gulf',
    label: '1991 — Persian Gulf: Operation Desert Storm',
    era: '1991',
    year: 1991,
    startDayOfYear: 17, // Jan 17, 1991 -> Feb 28, 1991 (42 days)
    durationDays: 42,
    startHour: 22.5,
    subtitle: 'Dhahran / USS Ranger CV-61 vs. Iraq & Kuwait',
    situation:
      'Following Iraq’s invasion of Kuwait, Coalition air forces launch a massive air campaign from Saudi Arabia and Persian Gulf carriers. Objectives include Iraqi Scud launchers, Republican Guard airbases, command bunkers, and oil-terminal defenses.',
  },
  {
    id: 'balkans-1999',
    label: '1999 — Serbia & Balkans: Operation Allied Force',
    era: '1999',
    year: 1999,
    startDayOfYear: 83, // Mar 24, 1999 -> Jun 10, 1999 (78 days, Spring -> Summer)
    durationDays: 78,
    startHour: 21.5,
    subtitle: 'Gioia del Colle / USS Theodore Roosevelt CVN-71 / Tuzla vs. Belgrade, Batajnica & SA-3',
    situation:
      'NATO air forces conduct precision strikes against Yugoslav (Serbian) military infrastructure, bridges, airbases, and mobile SA-3 / SA-6 air-defense batteries from Italian bases and Adriatic carriers. Night stealth strikes are vital over Belgrade.',
  },
  {
    id: 'iran-strike',
    label: '2026 — Persian Gulf / Iran: Strait of Hormuz Strike',
    era: 'Modern',
    year: 2026,
    startDayOfYear: 105, // Apr 15
    durationDays: 45,
    startHour: 22.0,
    subtitle: 'USS Abraham Lincoln CVN-72 & UAE vs. Strait of Hormuz / Bandar Abbas',
    situation:
      'Escalation in the Strait of Hormuz: US carrier air wings and allied Gulf bases strike Iranian IRGC naval bases, coastal anti-ship missile batteries, drone hubs, and S-300/Bavar-373 air defenses along Bandar Abbas and Qeshm Island.',
  },
  {
    id: 'ukraine-deep-strike',
    label: '2026 — Ukraine Defense: Deep Rear Refinery Strikes',
    era: 'Modern',
    year: 2026,
    startDayOfYear: 55, // Feb 24 (Late Winter -> Spring -> Summer -> Autumn)
    durationDays: 300,
    startHour: 5.5,
    subtitle: 'Kharkiv / Dnipro / Chuhuiv vs. Russian Rear Refineries & S-400',
    situation:
      'Ukrainian Air Force fighters fly low-level penetration sorties from forward eastern airfields to cripple Russian war-sustaining oil refineries, fuel depots, and logistics hubs deep behind the front, threading through overlapping S-400 SAM umbrellas.',
  },
  {
    id: 'nato-east-front',
    label: '2026 — NATO Defense: CZ & PL vs. RU / SK / HU',
    era: 'Hypothetical',
    year: 2026,
    startDayOfYear: 295, // Oct 22 (Autumn -> Deep Winter -> Early Spring)
    durationDays: 120,
    startHour: 6.0,
    subtitle: 'Ostrava / Brno / Čáslav / Kraków vs. Sliač, Malacky, Slovnaft & S-400',
    situation:
      'Hypothetical Eastern Flank crisis: Russia launches an offensive into Central Europe with collaborating regimes in Slovakia and Hungary. Czechia and Poland hold the line from Čáslav, Ostrava, Brno, and Kraków, striking forward airbases, S-400 batteries, and enemy command centers.',
  },
  {
    id: 'taiwan-defense',
    label: '2026 — Taiwan Defense: South & East vs. PLA Invasion',
    era: 'Hypothetical',
    year: 2026,
    startDayOfYear: 100, // Apr 10 (Spring crossing window -> early Summer)
    durationDays: 60,
    startHour: 6.5,
    subtitle: 'Hualien / Tainan / Kaohsiung / CVN-76 vs. Occupied North & Invasion Fleet',
    situation:
      'PLA amphibious forces have seized northern Taiwan and established beachheads around Taipei. ROC Air Force and US Navy carrier wings operate from hardened eastern and southern bases (Hualien, Tainan, Kaohsiung, CVN-76) to blunt the invasion fleet and reclaim the skies.',
  },
];

export function getTheaterYear(theaterId: TheaterId): number {
  return THEATER_CATALOG.find((t) => t.id === theaterId)?.year ?? 2026;
}

export function dayOfYearToSeason(dayOfYear: number): 'spring' | 'summer' | 'autumn' | 'winter' {
  const d = ((Math.round(dayOfYear) - 1) % 365 + 365) % 365 + 1;
  if (d < 75 || d >= 335) return 'winter';
  if (d < 166) return 'spring';
  if (d < 258) return 'summer';
  return 'autumn';
}

export function getTheaterClock(profile: PilotProfile, theaterId: TheaterId): TheaterClockState {
  const saved = profile.theaterClocks?.[theaterId];
  if (saved && Number.isFinite(saved.timeHours) && Number.isFinite(saved.dayOfYear)) {
    return {
      timeHours: ((saved.timeHours % 24) + 24) % 24,
      dayOfYear: ((Math.round(saved.dayOfYear) - 1) % 365 + 365) % 365 + 1,
    };
  }
  const meta = THEATER_CATALOG.find((t) => t.id === theaterId);
  return {
    timeHours: meta?.startHour ?? 7.0,
    dayOfYear: meta?.startDayOfYear ?? 120,
  };
}

export function advanceTheaterClock(
  profile: PilotProfile,
  theaterId: TheaterId,
  totalTargets: number,
): TheaterClockState {
  const meta = THEATER_CATALOG.find((t) => t.id === theaterId);
  const cur = getTheaterClock(profile, theaterId);
  // Advance time of day by 4.5..7.5 hours so sorties cycle smoothly: night -> morning -> noon -> evening -> night
  const deltaHours = 4.5 + Math.random() * 3.0;
  const rawNextHour = cur.timeHours + deltaHours;
  const nextHour = Math.round((rawNextHour % 24) * 10) / 10;

  // Advance campaign date proportionally to real campaign duration & theater target count (~2 targets per sortie)
  const expectedSorties = Math.max(4, Math.ceil(Math.max(8, totalTargets) / 2));
  const durationDays = meta?.durationDays ?? 60;
  const daysStep = Math.max(rawNextHour >= 24 ? 1 : 0, Math.max(1, Math.round(durationDays / expectedSorties)));
  const nextDay = ((cur.dayOfYear - 1 + daysStep) % 365) + 1;

  if (!profile.theaterClocks) profile.theaterClocks = {};
  const nextState: TheaterClockState = { timeHours: nextHour, dayOfYear: nextDay };
  profile.theaterClocks[theaterId] = nextState;
  savePilotProfile(profile);
  return nextState;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function formatTheaterClock(clock: TheaterClockState): string {
  let rem = ((Math.round(clock.dayOfYear) - 1) % 365 + 365) % 365;
  let m = 0;
  while (m < 11 && rem >= MONTH_DAYS[m]) {
    rem -= MONTH_DAYS[m];
    m++;
  }
  const day = rem + 1;
  const hh = Math.floor(clock.timeHours) % 24;
  const mm = Math.round((clock.timeHours - Math.floor(clock.timeHours)) * 60) % 60;
  const season = dayOfYearToSeason(clock.dayOfYear).toUpperCase();
  return `${MONTH_NAMES[m]} ${String(day).padStart(2, '0')} • ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} • ${season}`;
}

export function getDefaultTheaterForProfile(profile: PilotProfile): TheaterId {
  if (profile.savedSortie?.mission?.theaterId && THEATER_CATALOG.some((t) => t.id === profile.savedSortie!.mission.theaterId)) {
    return profile.savedSortie.mission.theaterId;
  }
  if (profile.lastTheaterId && THEATER_CATALOG.some((t) => t.id === profile.lastTheaterId)) {
    return profile.lastTheaterId;
  }
  if (profile.pendingMission?.theaterId && THEATER_CATALOG.some((t) => t.id === profile.pendingMission!.theaterId)) {
    return profile.pendingMission.theaterId;
  }
  const cleared = new Set(profile.theaterCleared ?? []);
  const next = THEATER_CATALOG.find((t) => !cleared.has(t.id));
  return next ? next.id : THEATER_CATALOG[THEATER_CATALOG.length - 1].id;
}

export function filterAircraftForTheater<T extends { introYear?: number }>(
  aircraft: T[],
  theaterId: TheaterId,
): T[] {
  const thYear = getTheaterYear(theaterId);
  const eligible = aircraft.filter((a) => (a.introYear ?? 1970) <= thYear);
  return eligible.length > 0 ? eligible : aircraft.slice(0, 1);
}

export interface MissionBriefing {
  id: string;
  theaterId: TheaterId;
  codename: string;
  difficulty: DifficultyId;
  aircraftId: string;
  homeBaseIcao: string;
  loadoutId: LoadoutPresetId;
  primary: MilitaryTargetData;
  secondary: MilitaryTargetData;
  primaryDistNm: number;
  secondaryDistNm: number;
  rtbBaseIcao: string;
  rtbBaseName: string;
  rtbDistFromSecNm: number;
  briefingSummary: string;
  riskNotes: string;
  pylons?: PylonLoadoutConfig;
}

export type AaPylonOption = 'aim120' | 'aim9m' | 'empty';
export type AgPylonOption = 'gbu12' | 'agm65' | 'agm88' | 'mk82' | 'empty';

export interface PylonLoadoutConfig {
  aaPylons: [AaPylonOption, AaPylonOption];
  agPylons: [AgPylonOption, AgPylonOption, AgPylonOption, AgPylonOption];
}

/** Default F-15 SE2 + HARM pylon loadout: 2x AIM-120, 2x AIM-9M, 2x GBU-12, 2x AGM-65D, 2x AGM-88A HARM */
export const DEFAULT_PYLON_LOADOUT: PylonLoadoutConfig = {
  aaPylons: ['aim120', 'aim9m'],
  agPylons: ['gbu12', 'agm65', 'agm88', 'agm88'],
};

export function buildLoadoutFromPylons(pylons: PylonLoadoutConfig): LoadoutState {
  const base = createDefaultLoadout();
  base.counts = { aim120: 0, aim9m: 0, gbu12: 0, agm65: 0, agm88: 0, mk82: 0 };
  for (const w of pylons.aaPylons) {
    if (w !== 'empty') base.counts[w] = (base.counts[w] ?? 0) + 2;
  }
  for (const w of pylons.agPylons) {
    if (w === 'agm88') base.counts.agm88 = (base.counts.agm88 ?? 0) + 1;
    else if (w !== 'empty') base.counts[w] = (base.counts[w] ?? 0) + 2;
  }
  base.selectedAaId = base.counts.aim120 > 0 ? 'aim120' : 'aim9m';
  base.selectedAgId =
    base.counts.agm88 > 0
      ? 'agm88'
      : base.counts.agm65 > 0
        ? 'agm65'
        : base.counts.gbu12 > 0
          ? 'gbu12'
          : 'mk82';
  return base;
}

export type SortieEventKind =
  | 'takeoff'
  | 'weapon'
  | 'kill_ground'
  | 'kill_air'
  | 'hit'
  | 'rearm'
  | 'rtb'
  | 'eject'
  | 'crash';

export interface SortieEvent {
  tSec: number;
  x: number;
  z: number;
  kind: SortieEventKind;
  label: string;
}

export interface DebriefSummary {
  mission: MissionBriefing;
  primaryDestroyed: boolean;
  secondaryDestroyed: boolean;
  safeRtb: boolean;
  crashed: boolean;
  groundKills: number;
  airKills: number;
  rawCombatScore: number;
  objectiveBonus: number;
  rtbBonus: number;
  rearmCount: number;
  rearmPenalty: number;
  totalSortieScore: number;
  rankBefore: string;
  rankAfter: string;
  newMedals: string[];
  ejected: boolean;
  captured: boolean;
  capturesAfter: number;
  careerEnded: boolean;
  flightTrack: [number, number][];
  events: SortieEvent[];
}

const STORAGE_KEY = 'simple-fight-sim-pilot-v1';

const RANKS: { minScore: number; title: string }[] = [
  { minScore: 0, title: '2nd Lieutenant' },
  { minScore: 4000, title: '1st Lieutenant' },
  { minScore: 10000, title: 'Captain' },
  { minScore: 20000, title: 'Major' },
  { minScore: 35000, title: 'Lt. Colonel' },
  { minScore: 55000, title: 'Colonel' },
  { minScore: 85000, title: 'Brig. General' },
];

const CODENAMES = [
  'DESERT SABRE',
  'IRON FALCON',
  'SAND VIPER',
  'EUPHRATES HAMMER',
  'NIGHT HAWK',
  'RED SCIMITAR',
  'GULF LIGHTNING',
  'STRIKE SPEAR',
];

export function getRankForScore(score: number): string {
  let title = RANKS[0].title;
  for (const r of RANKS) {
    if (score >= r.minScore) title = r.title;
  }
  return title;
}

let profileSyncCallback: ((profile: PilotProfile) => void) | null = null;

export function setProfileSyncCallback(cb: ((profile: PilotProfile) => void) | null): void {
  profileSyncCallback = cb;
}

export function normalizePilotProfile(raw: Partial<PilotProfile> | null | undefined): PilotProfile {
  const parsed = raw ?? {};
  return {
    callsign: parsed.callsign || 'STRIKE 1',
    careerScore: Number(parsed.careerScore) || 0,
    sorties: Number(parsed.sorties) || 0,
    groundKills: Number(parsed.groundKills) || 0,
    airKills: Number(parsed.airKills) || 0,
    medals: Array.isArray(parsed.medals) ? parsed.medals : [],
    captures: Number(parsed.captures) || 0,
    theaterDestroyed:
      parsed.theaterDestroyed && typeof parsed.theaterDestroyed === 'object' ? parsed.theaterDestroyed : {},
    theaterCleared: Array.isArray(parsed.theaterCleared) ? parsed.theaterCleared : [],
    theaterClocks:
      parsed.theaterClocks && typeof parsed.theaterClocks === 'object' ? parsed.theaterClocks : {},
    favoritePylons:
      parsed.favoritePylons && typeof parsed.favoritePylons === 'object' ? parsed.favoritePylons : {},
    preferredAircraftId: typeof parsed.preferredAircraftId === 'string' ? parsed.preferredAircraftId : undefined,
    lastTheaterId:
      typeof parsed.lastTheaterId === 'string' && THEATER_CATALOG.some((t) => t.id === parsed.lastTheaterId)
        ? (parsed.lastTheaterId as TheaterId)
        : undefined,
    pendingMission:
      parsed.pendingMission && typeof parsed.pendingMission === 'object' ? parsed.pendingMission : null,
    savedSortie:
      parsed.savedSortie && typeof parsed.savedSortie === 'object' ? parsed.savedSortie : null,
  };
}

export function toPendingMissionState(mission: MissionBriefing): PendingMissionState {
  return {
    theaterId: mission.theaterId,
    codename: mission.codename,
    difficulty: mission.difficulty,
    aircraftId: mission.aircraftId,
    homeBaseIcao: mission.homeBaseIcao,
    loadoutId: mission.loadoutId,
    primaryId: mission.primary.id,
    secondaryId: mission.secondary.id,
    pylons: mission.pylons
      ? {
          aaPylons: [...mission.pylons.aaPylons] as [AaPylonOption, AaPylonOption],
          agPylons: [...mission.pylons.agPylons] as [AgPylonOption, AgPylonOption, AgPylonOption, AgPylonOption],
        }
      : undefined,
  };
}

export function restoreMissionFromPending(
  pending: PendingMissionState,
  targets: MilitaryTargetData[],
  airports: AirportData[],
  destroyedIds?: Set<string>,
): MissionBriefing | null {
  const primary = targets.find((t) => t.id === pending.primaryId);
  const secondary = targets.find((t) => t.id === pending.secondaryId);
  if (!primary || !secondary) return null;
  if (destroyedIds && (destroyedIds.has(primary.id) || destroyedIds.has(secondary.id))) return null;
  const generated = generateMission(
    targets,
    airports,
    pending.homeBaseIcao,
    pending.difficulty,
    pending.loadoutId,
    pending.theaterId,
    pending.aircraftId,
    destroyedIds,
  );
  const home = airports.find((a) => a.icao === pending.homeBaseIcao) ?? airports[0];
  const distNm = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz) * M_TO_NM;
  return {
    ...generated,
    codename: pending.codename || generated.codename,
    primary,
    secondary,
    primaryDistNm: home ? distNm(home.x, home.z, primary.x, primary.z) : generated.primaryDistNm,
    secondaryDistNm: home ? distNm(home.x, home.z, secondary.x, secondary.z) : generated.secondaryDistNm,
    pylons: pending.pylons ?? generated.pylons,
  };
}

export function loadPilotProfile(): PilotProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return normalizePilotProfile(JSON.parse(raw) as Partial<PilotProfile>);
    }
  } catch {
    // ignore storage errors
  }
  return normalizePilotProfile(null);
}

export function getFavoritePylons(profile: PilotProfile, aircraftId: string): PylonLoadoutConfig | null {
  const saved = profile.favoritePylons?.[aircraftId];
  if (
    saved &&
    Array.isArray(saved.aaPylons) &&
    saved.aaPylons.length === 2 &&
    Array.isArray(saved.agPylons) &&
    saved.agPylons.length === 4
  ) {
    return {
      aaPylons: [saved.aaPylons[0], saved.aaPylons[1]],
      agPylons: [saved.agPylons[0], saved.agPylons[1], saved.agPylons[2], saved.agPylons[3]],
    };
  }
  return null;
}

export function setFavoritePylons(
  profile: PilotProfile,
  aircraftId: string,
  pylons: PylonLoadoutConfig,
): void {
  if (!profile.favoritePylons) profile.favoritePylons = {};
  profile.favoritePylons[aircraftId] = {
    aaPylons: [...pylons.aaPylons] as [AaPylonOption, AaPylonOption],
    agPylons: [...pylons.agPylons] as [AgPylonOption, AgPylonOption, AgPylonOption, AgPylonOption],
  };
  savePilotProfile(profile);
}

export function getTheaterDestroyedSet(profile: PilotProfile, theaterId: TheaterId): Set<string> {
  return new Set(profile.theaterDestroyed?.[theaterId] ?? []);
}

export function recordTheaterDestroyed(
  profile: PilotProfile,
  theaterId: TheaterId,
  destroyedIds: Set<string>,
  totalTheaterTargets = 0,
): void {
  if (!profile.theaterDestroyed) profile.theaterDestroyed = {};
  const merged = new Set([...(profile.theaterDestroyed[theaterId] ?? []), ...destroyedIds]);
  profile.theaterDestroyed[theaterId] = [...merged];
  if (totalTheaterTargets > 0 && merged.size >= totalTheaterTargets) {
    if (!profile.theaterCleared) profile.theaterCleared = [];
    if (!profile.theaterCleared.includes(theaterId)) {
      profile.theaterCleared.push(theaterId);
    }
  }
  savePilotProfile(profile);
}

export function clearTheaterCampaign(profile: PilotProfile, theaterId: TheaterId): void {
  if (!profile.theaterDestroyed) profile.theaterDestroyed = {};
  profile.theaterDestroyed[theaterId] = [];
  if (profile.theaterCleared) {
    profile.theaterCleared = profile.theaterCleared.filter((id) => id !== theaterId);
  }
  savePilotProfile(profile);
}

export function resetPilotProfile(
  callsign = 'STRIKE 1',
  keepFavorites?: Record<string, PylonLoadoutConfig>,
): PilotProfile {
  const fresh: PilotProfile = {
    callsign,
    careerScore: 0,
    sorties: 0,
    groundKills: 0,
    airKills: 0,
    medals: [],
    captures: 0,
    theaterDestroyed: {},
    theaterCleared: [],
    favoritePylons: keepFavorites ? { ...keepFavorites } : {},
  };
  savePilotProfile(fresh);
  return fresh;
}

export function savePilotProfile(profile: PilotProfile, skipCloudSync = false): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore quota errors
  }
  if (!skipCloudSync && profileSyncCallback) {
    profileSyncCallback(profile);
  }
}

export function generateMission(
  targets: MilitaryTargetData[],
  airports: AirportData[],
  homeBaseIcao: string,
  difficulty: DifficultyId,
  loadoutId: LoadoutPresetId,
  theaterId: TheaterId = 'persian-gulf',
  aircraftId = 'f15e',
  alreadyDestroyed?: Set<string>,
): MissionBriefing {
  const coal = airports.filter((a) => a.faction === 'coalition' || a.type === 'carrier');
  const base = airports.find((a) => a.icao === homeBaseIcao) ?? coal[0] ?? airports[0];
  const aliveTargets = alreadyDestroyed ? targets.filter((t) => !alreadyDestroyed.has(t.id)) : targets;
  const activePool = aliveTargets.length > 0 ? aliveTargets : targets;
  const primaryPool = activePool.filter(
    (t) =>
      t.category === 'oil_refinery' ||
      t.category === 'command_bunker' ||
      t.category === 'scud_site' ||
      t.category === 'airbase_has' ||
      t.category === 'power_plant' ||
      t.category === 'comms_tower' ||
      t.category === 'supply_depot' ||
      t.category === 'bridge' ||
      t.category === 'sam_site',
  );
  const pool = primaryPool.length >= 2 ? primaryPool : activePool;

  // Strategist planner: score targets for low-risk flyable corridor (avoid overlapping heavy SAMs along ingress)
  const countCorridorSams = (ax: number, az: number, bx: number, bz: number): MilitaryTargetData[] => {
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = Math.max(1, abx * abx + abz * abz);
    return activePool.filter((s) => {
      if (s.samRangeKm <= 0) return false;
      const t = Math.max(0, Math.min(1, ((s.x - ax) * abx + (s.z - az) * abz) / lenSq));
      const cx = ax + abx * t;
      const cz = az + abz * t;
      return Math.hypot(s.x - cx, s.z - cz) < s.samRangeKm * 1000 * 0.9;
    });
  };

  const scoredPrimaries = pool
    .map((t) => {
      const distKm = Math.hypot(t.x - base.x, t.z - base.z) / 1000;
      const sams = countCorridorSams(base.x, base.z, t.x, t.z);
      const samPenalty = sams.reduce((acc, s) => acc + (s.samType === 'SA-10' || s.samType === 'SA-11' ? 2.2 : 1.0), 0);
      // Prefer realistic strike distance (35–160 km) with minimal SAM exposure
      const distPenalty = distKm < 25 ? 2 : distKm > 180 ? (distKm - 180) * 0.03 : 0;
      return { t, score: samPenalty + distPenalty + Math.random() * 1.4 };
    })
    .sort((a, b) => a.score - b.score);

  const topSlice = scoredPrimaries.slice(0, Math.min(5, scoredPrimaries.length));
  const primary = topSlice[Math.floor(Math.random() * topSlice.length)]?.t ?? pool[0];

  // Pick a distinct secondary target near primary & along a logical return corridor (enemy airbases are Primary-only)
  const candidates = activePool
    .filter((t) => t.id !== primary.id && t.category !== 'airbase_has')
    .sort((a, b) => {
      const da = Math.hypot(a.x - primary.x, a.z - primary.z) + Math.hypot(a.x - base.x, a.z - base.z) * 0.25;
      const db = Math.hypot(b.x - primary.x, b.z - primary.z) + Math.hypot(b.x - base.x, b.z - base.z) * 0.25;
      return da - db;
    });
  const nearSlice = candidates.slice(0, Math.min(4, candidates.length));
  const secondary = nearSlice[Math.floor(Math.random() * nearSlice.length)] ?? candidates[0] ?? primary;

  const primaryDistNm = Math.hypot(primary.x - base.x, primary.z - base.z) * M_TO_NM;
  const secondaryDistNm = Math.hypot(secondary.x - base.x, secondary.z - base.z) * M_TO_NM;

  // Logical RTB landing base: nearest friendly coalition base/carrier to the secondary target
  const rtbCandidates = coal.length > 0 ? coal : [base];
  let rtbBase = base;
  let bestRtbDistM = Infinity;
  for (const ap of rtbCandidates) {
    const d = Math.hypot(ap.x - secondary.x, ap.z - secondary.z);
    if (d < bestRtbDistM) {
      bestRtbDistM = d;
      rtbBase = ap;
    }
  }
  const rtbDistFromSecNm = bestRtbDistM * M_TO_NM;
  const codename = CODENAMES[Math.floor(Math.random() * CODENAMES.length)];

  // Generate concise strategist pre-mission briefing & risk assessment
  const routeSams = countCorridorSams(base.x, base.z, primary.x, primary.z);
  const heavySams = routeSams.filter((s) => s.samType === 'SA-10' || s.samType === 'SA-11' || s.samType === 'Hawk');
  const briefingSummary =
    `Depart ${base.icao} (${base.name}) and strike ${primary.name} (${primaryDistNm.toFixed(0)} NM), ` +
    `then hit secondary target ${secondary.name} before recovering at ${rtbBase.icao}. ` +
    `Engage hostile CAP fighters and SAM radars of opportunity along the corridor.`;

  const riskParts: string[] = [];
  if (primary.category === 'airbase_has') {
    riskParts.push('Hardened Enemy Airbase requires at least 2 hits — load GBU-12 glide bombs on A/G pylons.');
  }
  if (heavySams.length > 0) {
    riskParts.push(
      `Heavy dual-mode SAMs (${[...new Set(heavySams.map((s) => s.samType))].join(', ')}) near corridor — use HARM, ECM [E], or stealth dry thrust.`,
    );
  } else if (routeSams.length > 0) {
    riskParts.push(
      `Light/medium SAMs (${[...new Set(routeSams.map((s) => s.samType))].join(', ')}) along route — stay above 15,000 ft or mask below 160 ft AGL.`,
    );
  } else {
    riskParts.push('Low SAM density along ingress corridor — clean stand-off strike profile.');
  }
  riskParts.push('Watch for enemy CAP interceptors on HSD (Red=below, Pink=level, Yellow=above).');
  const riskNotes = riskParts.join(' ');

  return {
    id: `m_${Date.now()}`,
    theaterId,
    codename,
    difficulty,
    aircraftId,
    homeBaseIcao: base.icao,
    loadoutId,
    primary,
    secondary,
    primaryDistNm,
    secondaryDistNm,
    rtbBaseIcao: rtbBase.icao,
    rtbBaseName: rtbBase.name,
    rtbDistFromSecNm,
    briefingSummary,
    riskNotes,
    pylons: {
      aaPylons: [...DEFAULT_PYLON_LOADOUT.aaPylons] as [AaPylonOption, AaPylonOption],
      agPylons: [...DEFAULT_PYLON_LOADOUT.agPylons] as [AgPylonOption, AgPylonOption, AgPylonOption, AgPylonOption],
    },
  };
}

export function evaluateSortie(
  profile: PilotProfile,
  mission: MissionBriefing,
  destroyedIds: Set<string>,
  rawCombatScore: number,
  groundKills: number,
  airKills: number,
  safeRtb: boolean,
  crashed: boolean,
  ejected = false,
  captured = false,
  flightTrack: [number, number][] = [],
  events: SortieEvent[] = [],
  rearmCount = 0,
  rearmPenalty = 0,
): DebriefSummary {
  const mult = DIFFICULTIES[mission.difficulty].scoreMult;
  const primaryDestroyed = destroyedIds.has(mission.primary.id);
  const secondaryDestroyed = destroyedIds.has(mission.secondary.id);

  let objectiveBonus = 0;
  if (primaryDestroyed) objectiveBonus += Math.round(2500 * mult);
  if (secondaryDestroyed) objectiveBonus += Math.round(1200 * mult);
  const rtbBonus = safeRtb && !crashed && !ejected ? Math.round(1000 * mult) : 0;
  const totalSortieScore = Math.max(0, Math.round(rawCombatScore * mult) + objectiveBonus + rtbBonus - rearmPenalty);

  const rankBefore = getRankForScore(profile.careerScore);
  profile.careerScore += totalSortieScore;
  profile.sorties += 1;
  profile.groundKills += groundKills;
  profile.airKills += airKills;
  if (ejected && captured) {
    profile.captures = (profile.captures || 0) + 1;
  }
  const capturesAfter = profile.captures || 0;
  const careerEnded = capturesAfter >= 4;
  const rankAfter = getRankForScore(profile.careerScore);

  const newMedals: string[] = [];
  const grant = (name: string) => {
    if (!profile.medals.includes(name)) {
      profile.medals.push(name);
      newMedals.push(name);
    }
  };
  if (primaryDestroyed && safeRtb) grant('Air Medal');
  if (primaryDestroyed && secondaryDestroyed && safeRtb) grant('Distinguished Flying Cross');
  if (airKills >= 2 && safeRtb) grant('Silver Star');
  if (totalSortieScore >= 7500 && safeRtb) grant('Air Force Cross');
  if (totalSortieScore >= 12000 && mission.difficulty === 'ace' && safeRtb) grant('Medal of Honor');

  savePilotProfile(profile);

  return {
    mission,
    primaryDestroyed,
    secondaryDestroyed,
    safeRtb,
    crashed,
    groundKills,
    airKills,
    rawCombatScore,
    objectiveBonus,
    rtbBonus,
    rearmCount,
    rearmPenalty,
    totalSortieScore,
    rankBefore,
    rankAfter,
    newMedals,
    ejected,
    captured,
    capturesAfter,
    careerEnded,
    flightTrack,
    events,
  };
}
