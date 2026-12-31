import * as THREE from 'three';
import f15eJson from './aircraft/f15e.json';
import f117aJson from './aircraft/f117a.json';
import gripenCJson from './aircraft/gripenC.json';
import f35aJson from './aircraft/f35a.json';
import type { AircraftSpec } from './aircraft/types';
import { CombatAudio } from './audio/combatAudio';
import { EngineAudio } from './audio/engineSound';
import { CombatAvionics } from './combat/avionics';
import { CombatWorldSystem } from './combat/projectiles';
import { ThreatManager } from './combat/threats';
import { createDefaultLoadout, cycleLoadoutWeapon, getActiveWeaponSpec } from './combat/weapons';
import { FlightControls } from './input/controls';
import { detectTouchDevice, MobileFlightController } from './input/mobileControls';
import {
  advanceTheaterClock,
  buildLoadoutFromPylons,
  dayOfYearToSeason,
  DEFAULT_PYLON_LOADOUT,
  evaluateSortie,
  filterAircraftForTheater,
  generateMission,
  getDefaultTheaterForProfile,
  getTheaterClock,
  getTheaterDestroyedSet,
  loadPilotProfile,
  recordTheaterDestroyed,
  resetPilotProfile,
  restoreMissionFromPending,
  savePilotProfile,
  setProfileSyncCallback,
  THEATER_CATALOG,
  toPendingMissionState,
  type MissionBriefing,
  type SavedSortieState,
  type SortieEvent,
  type SortieEventKind,
  type TheaterId,
} from './mission/missionManager';
import {
  loadCloudProfile,
  saveCloudProfile,
  signInWithGoogle,
  signOutGoogle,
  subscribeCloudAuth,
  type CloudUser,
} from './cloud/firebaseSync';
import { CommandRadioSystem } from './combat/commandRadio';
import { buildApproachPattern, type ApproachPatternPlan } from './nav/approachPattern';
import { AutopilotController } from './nav/autopilot';
import { FlightPlanManager } from './nav/flightPlan';
import { buildIlsStations, computeIlsReading } from './nav/ils';
import { DEG_TO_RAD, KT_TO_MPS, M_TO_NM, RAD_TO_DEG } from './physics/atmosphere';
import { FlightDynamicsModel } from './physics/fdm';
import { TerrainQuery } from './physics/terrainQuery';
import { CommandRadioPanel } from './ui/commandRadioUi';
import { AutopilotPanel } from './ui/autopilotUi';
import { FlightHud } from './ui/hud';
import { InstrumentPanel } from './ui/instruments';
import { buildTopBar, type StartPreset } from './ui/menu';
import { F15MfdConsole } from './ui/mfdPanel';
import { MissionModalController } from './ui/missionUi';
import { NavMapPanel } from './ui/navMap';
import { buildAirportsWorld } from './world/airportMesh';
import { DynamicCzechBuildingsStreamer } from './world/dynamicBuildings';
import { fetchLiveMetar, getPragueTimeHours } from './world/metar';
import { NightWorldSystem } from './world/nightLife';
import { CzechRoadStreamer } from './world/roadStreamer';
import { buildTheaterTargetsAndCarriers } from './world/targetModels';
import { BaseTerrainWorld } from './world/terrainMesh';
import { applyTerrainSeason, createTerrainSeasonUniforms } from './world/terrainShader';
import { CelestialSky } from './world/celestialSky';
import { LandingLightsSystem } from './world/landingLights';
import { WeatherSystem } from './world/weather';
import type {
  AirportData,
  AirportGroundData,
  AirspaceData,
  FlightDestination,
  IlsStation,
  MilitaryTargetData,
  OverviewData,
  RegionMetadata,
  RunwayData,
  RunwayEndData,
} from './world/types';

function resolveActiveTheater(): TheaterId {
  const param = new URLSearchParams(window.location.search).get('theater');
  if (param && THEATER_CATALOG.some((t) => t.id === param)) {
    return param as TheaterId;
  }
  return getDefaultTheaterForProfile(loadPilotProfile());
}

const ACTIVE_THEATER: TheaterId = resolveActiveTheater();
const THEATER_BASE_URL = `./data/theaters/${ACTIVE_THEATER}`;

const ALL_AIRCRAFT: AircraftSpec[] = [
  f15eJson as AircraftSpec,
  f117aJson as AircraftSpec,
  gripenCJson as AircraftSpec,
  f35aJson as AircraftSpec,
];
const AIRCRAFT_LIST: AircraftSpec[] = filterAircraftForTheater(ALL_AIRCRAFT, ACTIVE_THEATER);

/** Phase 1 (~700 KB total): terrain DEM + real airports + taxiways + precomputed military targets */
async function loadCoreData(): Promise<{
  meta: RegionMetadata;
  elevBuffer: ArrayBuffer;
  airports: AirportData[];
  airportGround: AirportGroundData;
  targets: MilitaryTargetData[];
}> {
  const [metaRes, elevRes, airportsRes, taxiRes, targetsRes] = await Promise.all([
    fetch(`${THEATER_BASE_URL}/metadata.json`),
    fetch(`${THEATER_BASE_URL}/elevation.bin`),
    fetch(`${THEATER_BASE_URL}/airports.json`),
    fetch(`${THEATER_BASE_URL}/taxiways.json`),
    fetch(`${THEATER_BASE_URL}/targets.json`),
  ]);
  const [meta, elevBuffer, airportsJson, airportGround, targetsJson] = await Promise.all([
    metaRes.json() as Promise<RegionMetadata>,
    elevRes.arrayBuffer(),
    airportsRes.json() as Promise<{ airports: AirportData[] }>,
    taxiRes.json() as Promise<AirportGroundData>,
    targetsRes.json() as Promise<{ targets: MilitaryTargetData[] }>,
  ]);
  // Keep only paved runways on all non-carrier airports (both friendly and enemy); hide unpaved strips everywhere
  const filteredAirports: AirportData[] = airportsJson.airports
    .map((ap) => {
      if (ap.type === 'carrier') return ap;
      const pavedRunways = ap.runways.filter((r) => r.surface === 'paved');
      return pavedRunways.length > 0 ? { ...ap, runways: pavedRunways } : null;
    })
    .filter((ap): ap is AirportData => ap !== null);

  const enrichAndSeparateTargets = (
    rawTargets: MilitaryTargetData[],
    aps: AirportData[],
  ): MilitaryTargetData[] => {
    const combined: MilitaryTargetData[] = [...rawTargets];
    // 1) Add ALL paved enemy airbases as hardened (hp=2) selectable strike targets (Primary-eligible)
    const enemyBases = aps.filter(
      (a) => a.faction === 'enemy' && a.type !== 'carrier' && a.runways.some((r) => r.surface === 'paved'),
    );
    for (const ap of enemyBases) {
      const id = `ab_${ap.icao.toLowerCase()}`;
      if (combined.some((t) => t.id === id)) continue;
      combined.push({
        id,
        name: `${ap.name} (${ap.icao}) Airbase`,
        category: 'airbase_has',
        faction: 'enemy',
        lat: ap.lat,
        lon: ap.lon,
        x: ap.x,
        z: ap.z,
        elevationM: ap.elevationM,
        headingDeg: ap.runways[0]?.ends[0]?.headingDeg ?? 0,
        radiusM: 420,
        samType: 'SA-8B',
        samRangeKm: 16,
        points: 2600,
        missionKinds: ['destroy'],
        description: `Hardened enemy airbase (${ap.icao}). Requires at least 2 hits (GBU-12 glide bombs recommended).`,
        hp: 2,
      });
    }

    // 2) Ensure every theater has Power Plants and Comms Relay Towers
    const anchor = rawTargets[0];
    if (anchor) {
      if (!combined.some((t) => t.category === 'power_plant')) {
        combined.push({
          id: `${ACTIVE_THEATER}_power_plant`,
          name: 'Regional Thermal Power Plant',
          category: 'power_plant',
          faction: 'enemy',
          lat: anchor.lat,
          lon: anchor.lon,
          x: Math.round(anchor.x + 14000),
          z: Math.round(anchor.z - 9000),
          elevationM: anchor.elevationM,
          headingDeg: 45,
          radiusM: 360,
          samType: 'SA-8B',
          samRangeKm: 14,
          points: 1750,
          missionKinds: ['destroy'],
          description: 'High-voltage thermal power station supplying military grid and radar sites.',
        });
      }
      if (!combined.some((t) => t.category === 'comms_tower')) {
        combined.push({
          id: `${ACTIVE_THEATER}_comms_tower`,
          name: 'Military Comms & Relay Tower',
          category: 'comms_tower',
          faction: 'enemy',
          lat: anchor.lat,
          lon: anchor.lon,
          x: Math.round(anchor.x - 12000),
          z: Math.round(anchor.z + 11000),
          elevationM: anchor.elevationM,
          headingDeg: 180,
          radiusM: 260,
          samType: 'SA-13',
          samRangeKm: 10,
          points: 1450,
          missionKinds: ['destroy'],
          description: 'Encrypted microwave relay & command communications tower.',
        });
      }
    }

    const out: MilitaryTargetData[] = [];
    for (const t of combined) {
      if (
        t.category !== 'radar_site' &&
        t.category !== 'sam_site' &&
        t.category !== 'naval_vessel' &&
        t.samRangeKm > 0
      ) {
        // Pure strike target without embedded SAM (preserve hp=2 on hardened airbases)
        out.push({ ...t, samType: 'NONE', samRangeKm: 0 });
        // Deterministic 4.5–7.5 km offset for the defending SAM/radar battery
        let hash = 0;
        for (let i = 0; i < t.id.length; i++) hash = (hash * 31 + t.id.charCodeAt(i)) | 0;
        const ang = ((Math.abs(hash) % 360) * Math.PI) / 180;
        const distM = 4500 + (Math.abs(hash >> 4) % 3000);
        out.push({
          id: `${t.id}_sam`,
          name: `${t.samType} Radar Battery (${t.name})`,
          category: 'sam_site',
          faction: t.faction,
          lat: t.lat,
          lon: t.lon,
          headingDeg: (t.headingDeg + 90) % 360,
          radiusM: 280,
          samType: t.samType,
          samRangeKm: t.samRangeKm,
          points: 900,
          missionKinds: ['sead', 'destroy'],
          description: `Offset ${t.samType} radar & SAM battery defending ${t.name}.`,
          x: Math.round(t.x + Math.cos(ang) * distM),
          z: Math.round(t.z + Math.sin(ang) * distM),
          elevationM: t.elevationM,
        });
      } else {
        out.push(t);
      }
    }
    return out;
  };

  return {
    meta,
    elevBuffer,
    airports: filteredAirports,
    airportGround,
    targets: enrichAndSeparateTargets(targetsJson.targets, filteredAirports),
  };
}

/** Build ground & carrier-deck takeoff presets only (no mid-air spawns) for any theater. */
function buildPresets(_meta: RegionMetadata, airports: AirportData[], _ilsStations: IlsStation[]): StartPreset[] {
  const presets: StartPreset[] = [];
  const coalition = airports.filter((a) => a.faction === 'coalition' || a.type === 'carrier');
  const pool = coalition.length > 0 ? coalition : airports;

  for (const ap of pool.slice(0, 10)) {
    const r = ap.runways[0];
    if (!r) continue;
    const end = r.ends.find((e) => e.ils) ?? r.ends[0];
    const rad = end.headingDeg * DEG_TO_RAD;
    const offsetM = ap.type === 'carrier' ? 28 : 48;
    const shortName = ap.name.replace(/ International Airport| Airport| Air Base/gi, '').slice(0, 22);
    presets.push({
      id: `${ap.icao}_${end.ident}_thr`,
      label:
        ap.type === 'carrier'
          ? `${ap.icao} ${shortName} • Deck ${end.ident}`
          : `${ap.icao} ${shortName} ${end.ident}`,
      x: end.x + Math.sin(rad) * offsetM,
      y: r.elevationM + 2.1,
      z: end.z - Math.cos(rad) * offsetM,
      headingDeg: end.headingDeg,
      speedKt: 0,
      pitchDeg: 0.5,
      airborne: false,
      defaultIlsId: end.ils ? `${ap.icao}_${end.ident}` : undefined,
    });
  }

  return presets;
}

/** Convert enemy SAM threat envelopes into tactical map airspace rings */
function buildSamThreatRings(targets: MilitaryTargetData[]): AirspaceData[] {
  const rings: AirspaceData[] = [];
  for (const t of targets) {
    if (!t.samRangeKm || t.samRangeKm <= 0) continue;
    const rM = t.samRangeKm * 1000;
    const pts: number[] = [];
    const steps = 28;
    for (let k = 0; k < steps; k++) {
      const ang = (k / steps) * Math.PI * 2;
      pts.push(Math.round(t.x + Math.cos(ang) * rM), Math.round(t.z + Math.sin(ang) * rM));
    }
    rings.push({
      cls: 'P',
      name: `${t.samType} • ${t.name}`,
      lower: 'GND',
      upper: `${Math.round(t.samRangeKm)} km`,
      cx: t.x,
      cz: t.z,
      pts,
    });
  }
  return rings;
}

async function bootstrap(): Promise<void> {
  const viewport = document.getElementById('viewport')!;
  const hudSvg = document.getElementById('hud') as unknown as SVGSVGElement;
  const topBarEl = document.getElementById('top-bar')!;
  const instrumentsEl = document.getElementById('instruments')!;

  // Register PWA Service Worker for offline play & standalone installation
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  const isTouch = detectTouchDevice();

  // Small unobtrusive streaming status pill (fades out once lazy layers finish)
  const loadPill = document.createElement('div');
  loadPill.className = 'load-pill';
  loadPill.textContent = 'Loading terrain…';
  document.body.appendChild(loadPill);

  // PHASE 1: Instant terrain + real Persian Gulf airports + carrier + military target complexes
  const { meta, elevBuffer, airports, airportGround, targets } = await loadCoreData();
  const theaterBiome = meta.biome ?? 'desert';
  const terrain = new TerrainQuery(meta, elevBuffer, airports, airportGround);
  const ilsStations = buildIlsStations(airports);
  const presets = buildPresets(meta, airports, ilsStations);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isTouch,
    powerPreference: 'high-performance',
    logarithmicDepthBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  viewport.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const skyColor = new THREE.Color('#8ec5f0');
  const horizonColor = new THREE.Color('#cfe4f5');
  scene.background = horizonColor;
  const fog = new THREE.FogExp2(horizonColor.getHex(), 0.000024);
  scene.fog = fog;

  const hemiLight = new THREE.HemisphereLight(skyColor, theaterBiome === 'desert' ? '#a89270' : '#5a6b48', 0.85);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#fff6e3', 1.35);
  sunLight.position.set(28000, 36000, 22000);
  sunLight.castShadow = true;
  const shadowRes = isTouch ? 1024 : 2048;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 1400;
  const shadowSpan = 360;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.05;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Unit-scaled sky dome adjusted dynamically to stay inside camera.far
  const baseSkyRadius = 100000;
  const skyGeo = new THREE.SphereGeometry(baseSkyRadius, 24, 14);
  const skyPos = skyGeo.attributes.position;
  const skyColors = new Float32Array(skyPos.count * 3);
  skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
  const skyDome = new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }),
  );
  scene.add(skyDome);

  const celestialSky = new CelestialSky(renderer.getPixelRatio());
  scene.add(celestialSky.group);

  const weather = new WeatherSystem(scene, fog, sunLight, hemiLight, skyGeo, baseSkyRadius);
  if (isTouch) weather.setMaxVisibilityKm(40);

  const seasonUniforms = createTerrainSeasonUniforms('summer', theaterBiome);

  const baseTerrain = new BaseTerrainWorld(terrain, seasonUniforms);
  scene.add(baseTerrain.group);

  const targetComplexes = buildTheaterTargetsAndCarriers(targets, airports, terrain);
  scene.add(targetComplexes.group);

  const airportsWorld = buildAirportsWorld(airports, airportGround);
  scene.add(airportsWorld.group);

  const nightWorld = new NightWorldSystem(terrain, renderer.getPixelRatio(), isTouch);
  nightWorld.registerObstructionBeacons('targets', targetComplexes.beaconPositions);
  scene.add(nightWorld.group);

  const dynamicBuildings = new DynamicCzechBuildingsStreamer(terrain, isTouch, {
    onTileNightData: (tileKey, localStreets, tallBeacons) => {
      nightWorld.registerLocalStreetLamps(tileKey, localStreets);
      nightWorld.registerObstructionBeacons(`bldg_${tileKey}`, tallBeacons);
    },
    onTileEvicted: (tileKey) => {
      nightWorld.unregisterLocalStreetLamps(tileKey);
      nightWorld.unregisterObstructionBeacons(`bldg_${tileKey}`);
    },
  });
  scene.add(dynamicBuildings.group);

  const landingLights = new LandingLightsSystem();
  scene.add(landingLights.group);

  let navMap!: NavMapPanel;
  const roadStreamer = new CzechRoadStreamer(terrain, seasonUniforms, isTouch, {
    onTemplateReady: (template) => {
      dynamicBuildings.setTileTemplate(template);
    },
    onTileLoaded: (payload) => {
      baseTerrain.setDetailTileLoaded(payload.tx, payload.ty, true);
      targetComplexes.resnapToTerrain();
      dynamicBuildings.refreshTilesForDem(payload.tx, payload.ty);
      nightWorld.registerDynamicTile(payload);
      navMap?.addDynamicTileData(payload);
    },
    onTileEvicted: (tileKey, tx, ty) => {
      baseTerrain.setDetailTileLoaded(tx, ty, false);
      targetComplexes.resnapToTerrain();
      nightWorld.unregisterDynamicTile(tileKey);
      navMap?.removeDynamicTileData(tileKey);
    },
  });
  scene.add(roadStreamer.group);

  let currentCameraFar = weather.getRecommendedFarM();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 1.2, currentCameraFar);
  const syncCameraFar = () => {
    const targetFar = weather.getRecommendedFarM();
    if (Math.abs(targetFar - currentCameraFar) > 800) {
      currentCameraFar = targetFar;
      camera.far = currentCameraFar;
      camera.updateProjectionMatrix();
    }
    const desiredSkyR = currentCameraFar * 0.9;
    skyDome.scale.setScalar(desiredSkyR / baseSkyRadius);
  };
  syncCameraFar();

  let currentSpec = AIRCRAFT_LIST[0];
  let currentPreset = presets[0];
  let activeIls: IlsStation | null = ilsStations.find((s) => s.id === 'OEDR_34R') ?? ilsStations[0] ?? null;
  let activeDestination: FlightDestination | null = null;
  let paused = false;

  const fdm = new FlightDynamicsModel(currentSpec);
  const autopilot = new AutopilotController(currentSpec);
  const flightPlan = new FlightPlanManager();
  const commandRadio = new CommandRadioSystem();
  const audio = new EngineAudio();
  // G-LOC (Blackout / Redout) full-screen tunnel-vision overlay
  const gLocOverlay = document.createElement('div');
  gLocOverlay.style.cssText =
    'position:fixed;inset:0;pointer-events:none;z-index:60;opacity:0;transition:opacity 60ms linear;';
  document.body.appendChild(gLocOverlay);
  let gLocLevel = 0; // +0..+1 positive-G blackout, -1..0 negative-G redout
  const instruments = new InstrumentPanel(instrumentsEl, currentSpec);
  const hud = new FlightHud(hudSvg);

  let topBarHandle!: ReturnType<typeof buildTopBar>;
  let mobileCtrl!: MobileFlightController;
  let apPanel!: AutopilotPanel;
  let commandRadioPanel!: CommandRadioPanel;

  const syncApUi = () => {
    topBarHandle?.setApStatus(autopilot.state.available, autopilot.state.engaged);
    apPanel?.sync();
  };

  const syncFlightPlanUi = () => {
    navMap?.setFlightPlan(flightPlan.getSnapshot());
    syncApUi();
  };

  const togglePause = () => {
    paused = !paused;
    if (paused && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    audio.setPaused(paused);
    topBarHandle?.setPauseBanner(paused);
    mobileCtrl?.setPaused(paused);
  };

  const setDestinationFromThreshold = (airport: AirportData, runway: RunwayData, end: RunwayEndData, switchToNav = false) => {
    const ilsId = `${airport.icao}_${end.ident}`;
    const existing = ilsStations.find((s) => s.id === ilsId) ?? null;
    let station: IlsStation;
    if (existing) {
      station = existing;
    } else {
      // Synthesize virtual tactical ILS/TACAN approach on any friendly runway so HUD ILS needles always guide RTB
      const rad = end.headingDeg * DEG_TO_RAD;
      const dirX = Math.sin(rad);
      const dirZ = -Math.cos(rad);
      station = {
        id: ilsId,
        label: `${airport.icao} RWY ${end.ident}`,
        icao: airport.icao,
        runwayIdent: end.ident,
        ident: end.ils?.ident ?? `I${airport.icao.slice(-3)}`,
        freqMhz: end.ils?.freqMhz ?? 109.9,
        glideslopeDeg: 3.0,
        thrX: end.x,
        thrZ: end.z,
        tdzX: end.x + dirX * 300,
        tdzZ: end.z + dirZ * 300,
        elevationM: runway.elevationM,
        lengthM: runway.lengthM,
        courseDeg: end.headingDeg,
        dirX,
        dirZ,
        rightX: -dirZ,
        rightZ: dirX,
      };
    }

    activeDestination = {
      icao: airport.icao,
      airportName: airport.name,
      runwayIdent: end.ident,
      x: end.x,
      z: end.z,
      elevationM: runway.elevationM,
      headingDeg: end.headingDeg,
      ilsId: station.id,
      ilsFreqMhz: station.freqMhz,
    };

    activeIls = station;
    if (switchToNav) {
      avionics.setMode('NAV');
    }

    activeIls = station;
    topBarHandle?.setIlsValue(station?.id ?? null);
    navMap?.setDestination(activeDestination);
    flightPlan.setDestination(activeDestination);
    syncFlightPlanUi();
  };

  const groundSpawnOffset = () => Math.abs(currentSpec.gear[1]?.pos[1] ?? 1.22) + 0.14;

  const placeOnRunwayThreshold = (airport: AirportData, _runway: RunwayData, end: RunwayEndData) => {
    const rad = end.headingDeg * DEG_TO_RAD;
    const startX = end.x + Math.sin(rad) * 35;
    const startZ = end.z - Math.cos(rad) * 35;
    const startY = terrain.sample(startX, startZ).heightM + groundSpawnOffset();

    currentPreset = {
      id: `custom_${airport.icao}_${end.ident}`,
      label: `${airport.icao} RWY ${end.ident} — Práh`,
      x: startX,
      y: startY,
      z: startZ,
      headingDeg: end.headingDeg,
      speedKt: 0,
      pitchDeg: 0.5,
      airborne: false,
    };
    fdm.reset(startX, startY, startZ, end.headingDeg, 0, 0.5, true);
    controls.resetForFlight(false, 0, 0);
    autopilot.disengage();
    flightPlan.setOrigin(`${airport.icao} ${end.ident}`, startX, startZ);
    flightPlan.resetProgress();
    topBarHandle?.setStartLabel(`${airport.icao} ${end.ident}`);
    syncFlightPlanUi();
    navMap?.clearTrail();
  };

  const applyPreset = (preset: StartPreset) => {
    currentPreset = preset;
    const speedKt = preset.airborne
      ? Math.max(currentSpec.speedsKt.approach * 1.1, Math.min(currentSpec.speedsKt.cruise, preset.speedKt))
      : 0;
    const startY = preset.airborne ? preset.y : terrain.sample(preset.x, preset.z).heightM + groundSpawnOffset();
    fdm.reset(
      preset.x,
      startY,
      preset.z,
      preset.headingDeg,
      speedKt * KT_TO_MPS,
      preset.pitchDeg,
      !preset.airborne,
    );
    const initialThrottle = preset.airborne ? 0.55 : 0;
    const initialTrim = preset.airborne ? 0.05 : 0;
    controls.resetForFlight(preset.airborne, initialThrottle, initialTrim);
    autopilot.disengage();
    navMap?.clearTrail();

    if (preset.defaultIlsId) {
      activeIls = ilsStations.find((s) => s.id === preset.defaultIlsId) ?? activeIls;
      topBarHandle?.setIlsValue(activeIls?.id ?? null);
    }

    const originLabel = preset.label.split('•')[0].split('—')[0].trim();
    flightPlan.setOrigin(originLabel, preset.x, preset.z);
    flightPlan.resetProgress();
    topBarHandle?.setStartLabel(preset.label);
    syncFlightPlanUi();
  };

  const toggleNavMap = () => {
    const isOpen = navMap.toggle();
    topBarHandle.setNavMapActive(isOpen);
  };

  const SIM_RATES = [1, 2, 4, 8] as const;
  let simRate: (typeof SIM_RATES)[number] = 1;

  const setSimRate = (rate: (typeof SIM_RATES)[number]) => {
    simRate = rate;
    topBarHandle?.setSimRate(simRate);
    const badge = document.getElementById('simrate-badge');
    if (badge) {
      badge.style.display = simRate > 1 ? 'block' : 'none';
      badge.textContent = `${simRate}×`;
    }
  };

  const cycleSimRate = () => {
    const nextIdx = (SIM_RATES.indexOf(simRate) + 1) % SIM_RATES.length;
    setSimRate(SIM_RATES[nextIdx]);
  };

  let resetActiveSortie = () => applyPreset(currentPreset);

  const controls = new FlightControls(renderer.domElement, {
    onPauseToggle: togglePause,
    onReset: () => resetActiveSortie(),
    onNavMapToggle: toggleNavMap,
    onApToggle: () => {
      if (!autopilot.state.available) return;
      autopilot.toggle(fdm.getTelemetry(terrain, controls.state));
      syncApUi();
    },
    onHudToggle: () => {
      hud.setVisible(!hud.visible);
      topBarHandle?.setHudActive(hud.visible);
    },
    onAudioToggle: () => {
      const on = audio.toggle();
      topBarHandle?.setAudioActive(on);
    },
    onAtcConfirm: () => {},
    onSimRateCycle: cycleSimRate,
    onCombatModeCycle: () => avionics.cycleMode(),
    onSelectNavMode: () => avionics.setMode('NAV'),
    onTargetCycle: (dir) => {
      if (avionics.mode === 'NAV') {
        // In NAV mode, T cycles friendly coalition bases/carriers by distance and tunes their runway ILS
        const friendlyBases = airports
          .filter((a) => (a.faction === 'coalition' || a.type === 'carrier') && a.runways.length > 0)
          .sort(
            (a, b) =>
              Math.hypot(a.x - fdm.position.x, a.z - fdm.position.z) -
              Math.hypot(b.x - fdm.position.x, b.z - fdm.position.z),
          );
        if (friendlyBases.length > 0) {
          const curIdx = friendlyBases.findIndex((a) => a.icao === activeDestination?.icao);
          const nextAp = friendlyBases[(curIdx + (dir > 0 ? 1 : -1) + friendlyBases.length) % friendlyBases.length];
          const rwy = nextAp.runways[0];
          const end = rwy.ends.find((e) => e.ils) ?? rwy.ends[0];
          if (end) setDestinationFromThreshold(nextAp, rwy, end, true);
        }
        return;
      }
      const curHdg = fdm.getTelemetry(terrain, controls.state).headingDeg;
      if (avionics.mode === 'AA') {
        avionics.cycleAirTarget(threats.getActiveFighters(), dir, fdm.position, curHdg);
      } else {
        const harmSelected = avionics.mode === 'AG' && loadout.selectedAgId === 'agm88';
        avionics.cycleTargetByDistance(fdm.position.x, fdm.position.z, dir, harmSelected, curHdg);
      }
    },
    onSelectMissionObjective: () => {
      avionics.selectMissionObjective();
    },
    onRadarRangeCycle: (dir) => avionics.cycleRadarRange(dir),
    onWeaponCycle: () => {
      if (avionics.mode === 'NAV') return;
      const spec = cycleLoadoutWeapon(loadout, avionics.mode);
      if (avionics.mode === 'AG' && spec.id === 'agm88') {
        const cur = avionics.getLockedTarget();
        if (!cur || !avionics.isRadarTarget(cur)) {
          avionics.cycleTargetByDistance(fdm.position.x, fdm.position.z, 1, true);
        }
      }
      combatWorld.postMessage(`WEAPON: ${spec.shortName} ${spec.longName.toUpperCase()}`, 1.8);
    },
    onSelectWeaponSlot: (slot) => {
      if (slot === 'S') {
        // S: switch to A/A mode, or cycle between AIM-120 AMRAAM and AIM-9M Sidewinder if already in A/A
        const wasAa = avionics.mode === 'AA';
        if (!wasAa) {
          avionics.setMode('AA');
          if ((loadout.counts[loadout.selectedAaId] ?? 0) <= 0) {
            cycleLoadoutWeapon(loadout, 'AA');
          }
        } else {
          cycleLoadoutWeapon(loadout, 'AA');
        }
        const spec = getActiveWeaponSpec(loadout, 'AA');
        const rem = loadout.counts[spec.id] ?? 0;
        combatWorld.postMessage(
          `A/A: ${spec.shortName} ${spec.longName.toUpperCase()} (${rem})`,
          1.8,
        );
        return;
      }
      // G: switch to A/G or cycle between ground weapons if already in A/G
      const wasAg = avionics.mode === 'AG';
      if (!wasAg) {
        avionics.setMode('AG');
      }
      let spec = getActiveWeaponSpec(loadout, 'AG');
      if (wasAg || (loadout.counts[spec.id] ?? 0) <= 0) {
        spec = cycleLoadoutWeapon(loadout, 'AG');
      }
      if (spec.id === 'agm88') {
        const cur = avionics.getLockedTarget();
        if (!cur || !avionics.isRadarTarget(cur)) {
          avionics.cycleTargetByDistance(fdm.position.x, fdm.position.z, 1, true);
        }
      }
      const rem = loadout.counts[spec.id] ?? 0;
      combatWorld.postMessage(`A/G: ${spec.shortName} ${spec.longName.toUpperCase()} (${rem})`, 1.8);
    },
    onWeaponFire: () => {
      if (paused || fdm.crashed || fdm.onGround) return;
      if (avionics.mode === 'NAV') {
        combatWorld.postMessage('MASTER ARM SAFE (PRESS [S]/[M]/[G] OR [V])', 2.0);
        return;
      }
      const spec = getActiveWeaponSpec(loadout, avionics.mode);
      const rem = loadout.counts[spec.id] ?? 0;
      if (rem <= 0) {
        combatWorld.postMessage(`${spec.shortName} DEPLETED — PRESS [U] TO SWITCH`, 2.0);
        return;
      }
      loadout.counts[spec.id] = rem - 1;
      const lockedAirId = avionics.getLockedAirTargetId();
      const lockedAir = lockedAirId ? threats.getFighterById(lockedAirId) : null;
      if (spec.burnTimeSec === 0) combatAudio.playBombRelease();
      else combatAudio.playMissileLaunch();
      combatWorld.fireWeapon(
        spec,
        fdm.position,
        fdm.velocity,
        fdm.orientation,
        avionics.getLockedTarget(),
        terrain,
        lockedAir ? { id: lockedAir.id, pos: lockedAir.pos } : null,
      );
    },
    onChaffDeploy: () => {
      if (paused || fdm.crashed || loadout.chaff <= 0) return;
      loadout.chaff--;
      combatAudio.playCountermeasure();
      combatWorld.deployCountermeasure('chaff', fdm.position, fdm.velocity, fdm.orientation);
    },
    onFlareDeploy: () => {
      if (paused || fdm.crashed || loadout.flares <= 0) return;
      loadout.flares--;
      combatAudio.playCountermeasure();
      combatWorld.deployCountermeasure('flare', fdm.position, fdm.velocity, fdm.orientation);
    },
    onEcmToggle: () => {
      loadout.ecmOn = !loadout.ecmOn;
      combatWorld.postMessage(loadout.ecmOn ? 'ECM JAMMER ACTIVE' : 'ECM STANDBY', 1.8);
    },
    onGearToggle: (gearDown, blockedOnGround) => {
      if (blockedOnGround) {
        combatWorld.postMessage('WOW INTERLOCK — AIRBORNE TO RETRACT GEAR', 1.8);
      } else {
        combatWorld.postMessage(gearDown ? 'LANDING GEAR DOWN' : 'LANDING GEAR UP', 1.8);
      }
    },
    isOnGround: () => fdm.onGround,
    onPointerLockChange: () => {},
    isAutopilotEngaged: () => autopilot.state.engaged,
  });
  const combatAudio = new CombatAudio();
  let loadout = createDefaultLoadout();
  let playerHealthPct = 100;
  let autoSwitchTargetTimer = 0;
  let sortieTimeSec = 0;
  let takeoffLogged = false;
  const sortieEvents: SortieEvent[] = [];
  const logSortieEvent = (kind: SortieEventKind, label: string, x = fdm.position.x, z = fdm.position.z) => {
    sortieEvents.push({ tSec: sortieTimeSec, x, z, kind, label });
  };
  const avionics = new CombatAvionics(targets);
  const combatWorld = new CombatWorldSystem(targets, avionics.destroyedIds, {
    onTargetDestroyed: (t) => {
      combatAudio.playExplosion(true);
      combatAudio.playKillChime();
      targetComplexes.markTargetDestroyed(t.id);
      if (avionics.getLockedTarget()?.id === t.id) {
        autoSwitchTargetTimer = 5.0;
      }
      navMap.setAirspaces(buildSamThreatRings(targets.filter((x) => !avionics.destroyedIds.has(x.id))));
      const tag =
        activeMission?.primary.id === t.id ? '[PRI] ' : activeMission?.secondary.id === t.id ? '[SEC] ' : '';
      logSortieEvent('kill_ground', `${tag}Destroyed ${t.name}`, t.x, t.z);
      const homeAp = airports.find((a) => a.icao === activeMission?.homeBaseIcao);
      if (activeMission?.secondary.id === t.id) {
        const rtbAp =
          airports.find((a) => a.icao === activeMission.rtbBaseIcao && a.runways.length > 0) ??
          homeAp ??
          airports.find((a) => (a.faction === 'coalition' || a.type === 'carrier') && a.runways.length > 0);
        if (rtbAp && rtbAp.runways.length > 0) {
          const rwy = rtbAp.runways[0];
          const end = rwy.ends.find((e) => e.ils) ?? rwy.ends[0];
          if (end) {
            setDestinationFromThreshold(rtbAp, rwy, end, false);
          }
        }
      }
      commandRadio.notifyTargetDestroyed(
        t,
        activeMission?.primary.id === t.id,
        activeMission?.secondary.id === t.id,
        homeAp,
        fdm.position.x,
        fdm.position.z,
      );
      commandRadioPanel?.sync();
    },
  });
  scene.add(combatWorld.group);
  const threats = new ThreatManager(targets, avionics.destroyedIds, {
    onMissileLaunched: (name, launcher) => {
      combatWorld.postMessage(`⚠ ${name} LAUNCH — ${launcher.toUpperCase()}! CHAFF / FLARES!`, 4.0);
      commandRadio.notifyMissileLaunch(name, launcher);
      commandRadioPanel?.sync();
    },
    onMissileEvaded: (name) => {
      combatWorld.postMessage(`${name} DEFEATED`, 2.2);
      commandRadio.notifyMissileEvaded(name);
      commandRadioPanel?.sync();
    },
    onEnemyFighterDestroyed: (fighter) => {
      combatAudio.playExplosion(true);
      combatAudio.playKillChime();
      logSortieEvent('kill_air', `Shot down ${fighter.spec.type} ${fighter.spec.natoName}`, fighter.pos.x, fighter.pos.z);
      commandRadio.notifyAirKill(`${fighter.spec.type} ${fighter.spec.natoName}`);
      commandRadioPanel?.sync();
    },
    onFriendlySamLaunched: (baseName, samName, banditLabel) => {
      combatWorld.postMessage(`🛡 ${baseName} LAUNCHING ${samName.toUpperCase()} AT ${banditLabel.toUpperCase()}`, 3.2);
      commandRadio.notifyFriendlySamLaunch(baseName, samName, banditLabel);
      commandRadioPanel?.sync();
    },
    onFriendlySamKill: (fighter, baseName, samName) => {
      combatWorld.spawnExplosion(fighter.pos.clone(), 1.6);
      combatAudio.playExplosion(true);
      logSortieEvent(
        'kill_air',
        `${baseName} ${samName} shot down ${fighter.spec.type} ${fighter.spec.natoName}`,
        fighter.pos.x,
        fighter.pos.z,
      );
      commandRadio.notifyFriendlySamKill(baseName, samName, `${fighter.spec.type} ${fighter.spec.natoName}`);
      commandRadioPanel?.sync();
    },
    onPlayerHit: (dmg, missileName, _launcher) => {
      combatAudio.playExplosion(true);
      playerHealthPct = Math.max(0, playerHealthPct - dmg);
      combatWorld.spawnExplosion(fdm.position.clone(), 1.4);
      // Authentic F-15 SE2 damage: missile hits degrade engine thrust all the way to 0% and reduce maneuverability,
      // without instantly killing the aircraft — pilot can glide to a base or eject with [Esc]!
      fdm.damageThrustScale = playerHealthPct / 100;
      fdm.damageControlScale = Math.max(0.35, 0.35 + 0.65 * (playerHealthPct / 100));
      logSortieEvent('hit', `Hit by ${missileName} (${playerHealthPct}%)`);
      commandRadio.notifyBattleDamage(missileName, playerHealthPct);
      commandRadioPanel?.sync();
    },
  });
  threats.setFriendlyBases(
    airports
      .filter((a) => (a.faction === 'coalition' || a.type === 'carrier') && a.runways.length > 0)
      .map((a) => ({
        icao: a.icao,
        name: a.name,
        x: a.x,
        y: a.elevationM ?? terrain.sampleRawHeight(a.x, a.z),
        z: a.z,
        isCarrier: a.type === 'carrier',
      })),
  );
  scene.add(threats.group);
  const mfdConsole = new F15MfdConsole(airports, targets, {
    onModeCycle: () => avionics.cycleMode(),
    onTargetCycle: (dir) => {
      const curHdg = fdm.getTelemetry(terrain, controls.state).headingDeg;
      if (avionics.mode === 'AA') {
        avionics.cycleAirTarget(threats.getActiveFighters(), dir, fdm.position, curHdg);
      } else {
        const harmSelected = avionics.mode === 'AG' && loadout.selectedAgId === 'agm88';
        avionics.cycleTargetByDistance(fdm.position.x, fdm.position.z, dir, harmSelected, curHdg);
      }
    },
    onTargetNearest: () => avionics.selectNearestTarget(fdm.position.x, fdm.position.z),
    onRadarRangeCycle: (dir) => avionics.cycleRadarRange(dir),
    onHsdSelect: (sel) => {
      if (sel.kind === 'fighter') {
        avionics.setMode('AA');
        avionics.selectAirTargetById(sel.id);
        combatWorld.postMessage(`A/A LOCK: ${sel.label.toUpperCase()}`, 1.8);
      } else if (sel.kind === 'target') {
        avionics.setMode('AG');
        avionics.selectTargetById(sel.id);
        combatWorld.postMessage(`TGT LOCK: ${sel.label.toUpperCase()}`, 1.8);
      } else if (sel.kind === 'friendly_base') {
        const ap = airports.find((a) => a.icao === sel.icao);
        if (ap && ap.runways.length > 0) {
          const rwy = ap.runways[0];
          const end = rwy.ends.find((e) => e.ils) ?? rwy.ends[0];
          if (end) {
            setDestinationFromThreshold(ap, rwy, end, true);
            avionics.setMode('NAV');
            combatWorld.postMessage(`RTB BASE: ${ap.icao} RWY ${end.ident}`, 2.0);
          }
        }
      }
    },
  });
  controls.setAircraftCapabilities(
    currentSpec.flapDetentsDeg.length,
    currentSpec.retractableGear,
    Boolean(currentSpec.speedBrakes),
    Boolean(currentSpec.speedBrakes?.hasArmedMode),
  );

  navMap = new NavMapPanel(meta, terrain, airports, airportGround, {
    onTeleportAir: (x, z) => {
      const groundH = terrain.sampleRawHeight(x, z);
      const targetY = Math.max(fdm.position.y, groundH + 650);
      let hdg = fdm.getTelemetry(terrain, controls.state).headingDeg;
      const nextWp = flightPlan.getActiveWaypoint();
      if (nextWp) {
        hdg = ((Math.atan2(nextWp.x - x, -(nextWp.z - z)) * RAD_TO_DEG) + 360) % 360;
      } else if (activeDestination) {
        hdg = ((Math.atan2(activeDestination.x - x, -(activeDestination.z - z)) * RAD_TO_DEG) + 360) % 360;
      }
      const cruiseKt = currentSpec.speedsKt.cruise * 0.92;
      fdm.reset(x, targetY, z, hdg, cruiseKt * KT_TO_MPS, 0, false);
      controls.resetForFlight(true, 0.72, 0);
      autopilot.disengage();
      if (flightPlan.waypoints.length === 0) {
        flightPlan.setOrigin('Airborne', x, z);
      }
      syncFlightPlanUi();
      navMap.clearTrail();
    },
    onSetStartThreshold: (airport, runway, end) => {
      placeOnRunwayThreshold(airport, runway, end);
    },
    onSetDestinationThreshold: (airport, runway, end) => {
      setDestinationFromThreshold(airport, runway, end, true);
    },
    onToggleUserTarget: (targetId) => {
      avionics.toggleUserTarget(targetId);
      navMap.setCombatTargets(
        targets,
        avionics.destroyedIds,
        activeMission.primary.id,
        activeMission.secondary.id,
        avionics.getUserTargetIds(),
      );
    },
    onTeleportFinal: (airport, runway, end) => {
      setDestinationFromThreshold(airport, runway, end);
      const rad = end.headingDeg * DEG_TO_RAD;
      const dirX = Math.sin(rad);
      const dirZ = -Math.cos(rad);
      const distM = 4.8 * 1852;
      const tdzOff = Math.min(300, runway.lengthM * 0.15);
      const tdzX = end.x + dirX * tdzOff;
      const tdzZ = end.z + dirZ * tdzOff;
      const gsDeg = end.ils?.glideslopeDeg ?? 3.0;
      const altM = runway.elevationM + 15 + distM * Math.tan(gsDeg * DEG_TO_RAD);
      const fx = tdzX - dirX * distM;
      const fz = tdzZ - dirZ * distM;
      const appKt = Math.max(currentSpec.speedsKt.approach * 1.12, 65);
      fdm.reset(fx, altM, fz, end.headingDeg, appKt * KT_TO_MPS, -2.0, false);
      controls.resetForFlight(true, 0.45, 0.08);
      autopilot.disengage();
      flightPlan.setOrigin(`${airport.icao} Final`, fx, fz);
      syncFlightPlanUi();
      navMap.clearTrail();
    },
    onAddWaypoint: (x, z, suggestedName, kind) => {
      flightPlan.addWaypoint(x, z, suggestedName, kind ?? 'waypoint');
      syncFlightPlanUi();
    },
    onSkipWaypoint: () => {
      if (flightPlan.skipActive()) {
        syncFlightPlanUi();
      }
    },
    onRemoveWaypoint: (id) => {
      if (flightPlan.removeWaypoint(id)) {
        const nextDest = flightPlan.getDestination();
        if (nextDest !== activeDestination) {
          activeDestination = nextDest;
          navMap.setDestination(activeDestination);
        }
        syncFlightPlanUi();
      }
    },
    onClearFlightPlan: () => {
      flightPlan.clear();
      activeDestination = null;
      navMap.setDestination(null);
      syncFlightPlanUi();
    },
  });

  topBarHandle = buildTopBar(topBarEl, AIRCRAFT_LIST, presets, airports, ilsStations, weather.state, {
    onAircraftChange: (id) => {
      const next = AIRCRAFT_LIST.find((a) => a.id === id);
      if (!next) return;
      currentSpec = next;
      fdm.setAircraft(next);
      autopilot.setAircraft(next);
      controls.setAircraftCapabilities(
        next.flapDetentsDeg.length,
        next.retractableGear,
        Boolean(next.speedBrakes),
        Boolean(next.speedBrakes?.hasArmedMode),
      );
      instruments.setAircraft(next);
      applyPreset(currentPreset);
    },
    onPresetChange: (presetId) => {
      const p = presets.find((x) => x.id === presetId);
      if (p) applyPreset(p);
    },
    onSelectRunwayThreshold: (airport, runway, end) => {
      placeOnRunwayThreshold(airport, runway, end);
    },
    onIlsChange: (ilsId) => {
      activeIls = ilsId ? ilsStations.find((s) => s.id === ilsId) ?? null : null;
      apPanel?.sync();
    },
    onHudToggle: (visible) => hud.setVisible(visible),
    onAutoYawToggle: (enabled) => {
      controls.state.autoYaw = enabled;
    },
    onNavMapToggle: toggleNavMap,
    onAudioToggle: () => audio.toggle(),
    onReset: () => resetActiveSortie(),
    onWeatherChange: (patch) => {
      if (patch.level !== undefined) weather.setLevel(patch.level);
      if (patch.maxVisibilityKm !== undefined) weather.setMaxVisibilityKm(patch.maxVisibilityKm);
      if (patch.windFromDeg !== undefined) weather.setWindFromDeg(patch.windFromDeg);
      if (patch.timeHours !== undefined) weather.setTimeHours(patch.timeHours);
      if (patch.timeScale !== undefined) weather.state.timeScale = patch.timeScale;
      syncCameraFar();
      instruments.setQnh(weather.state.qnhHpa);
      topBarHandle.updateWeatherLabel(weather.state, dynamicBuildings.getStats());
    },
    onSeasonChange: (season) => {
      const pal = applyTerrainSeason(seasonUniforms, season, theaterBiome);
      hemiLight.groundColor.set(pal.hemiGround);
    },
    onLoadLiveMetar: async () => {
      const metar = await fetchLiveMetar(meta.defaultAirport ?? 'OEDR');
      const localNow = getPragueTimeHours();
      weather.applyLiveMetar(metar, localNow);
      syncCameraFar();
      instruments.setQnh(metar.qnhHpa);
      topBarHandle.updateWeatherLabel(weather.state, dynamicBuildings.getStats());
      return metar;
    },
    onBuildingModeChange: (mode) => {
      dynamicBuildings.setMode(mode);
      topBarHandle.updateWeatherLabel(weather.state, dynamicBuildings.getStats());
    },
    onMobileToggle: () => mobileCtrl.toggle(),
    onApPanelToggle: () => {
      if (!autopilot.state.available) return;
      autopilot.toggle(fdm.getTelemetry(terrain, controls.state));
      syncApUi();
    },
    onSimRateCycle: cycleSimRate,
    onPauseToggle: togglePause,
  });

  apPanel = new AutopilotPanel(autopilot, {
    getTelemetry: () => fdm.getTelemetry(terrain, controls.state),
    getActiveIls: () => activeIls,
    getActiveNavLeg: () => flightPlan.getActiveLeg(fdm.position.x, fdm.position.z),
    onSkipWaypoint: () => {},
    onStateChanged: syncApUi,
  });
  document.getElementById('ap-panel')?.remove();

  commandRadioPanel = new CommandRadioPanel(commandRadio, {
    onRequestPicture: () => {
      commandRadio.requestPicture(fdm.position.x, fdm.position.z, threats.getActiveFighters());
      commandRadioPanel.sync();
    },
    onRequestTarget: () => {
      const locked = avionics.getLockedTarget();
      const tgt =
        locked && !avionics.destroyedIds.has(locked.id)
          ? locked
          : !avionics.destroyedIds.has(activeMission.primary.id)
            ? activeMission.primary
            : !avionics.destroyedIds.has(activeMission.secondary.id)
              ? activeMission.secondary
              : null;
      commandRadio.requestTargetVector(fdm.position.x, fdm.position.z, tgt);
      commandRadioPanel.sync();
    },
    onRequestRtb: () => {
      const homeAp =
        airports.find((a) => a.icao === activeMission?.homeBaseIcao) ??
        airports.find((a) => a.faction === 'coalition' || a.type === 'carrier');
      commandRadio.requestRtbVector(fdm.position.x, fdm.position.z, homeAp);
      commandRadioPanel.sync();
    },
  });

  mobileCtrl = new MobileFlightController(controls, {
    onEnableAudio: () => {
      if (!audio.enabled) {
        const on = audio.toggle();
        topBarHandle.setAudioActive(on);
      }
    },
    onModeChange: (on) => {
      topBarHandle.setMobileActive(on);
    },
    onPauseToggle: togglePause,
  });
  topBarEl.style.display = 'none';
  // Minimal floating sim-rate badge (only shown when time acceleration > 1x)
  const simRateBadge = document.createElement('div');
  simRateBadge.id = 'simrate-badge';
  simRateBadge.style.cssText =
    'position:fixed;top:12px;right:112px;z-index:45;padding:5px 10px;border-radius:6px;background:rgba(15,23,42,0.86);border:1px solid rgba(250,204,21,0.55);color:#facc15;font:700 11px monospace;letter-spacing:0.06em;pointer-events:none;display:none;';
  document.body.appendChild(simRateBadge);
  syncApUi();

  // Crash report modal mounted directly on document.body
  document.getElementById('crash-modal')?.remove();
  const crashModal = document.createElement('div');
  crashModal.id = 'crash-modal';
  crashModal.className = 'help-modal hidden';
  crashModal.innerHTML = `
    <div class="help-card crash-card">
      <div class="crash-badge">AIRCRAFT LOST</div>
      <div id="crash-title" class="crash-title"></div>
      <div id="crash-detail" class="crash-detail"></div>
      <div id="crash-stats" class="crash-stats"></div>
      <div class="crash-actions">
        <button id="btn-crash-reset" class="bar-btn mob-go-btn">↻ Restart Mission</button>
        <button id="btn-crash-map" class="bar-btn">Tactical Map</button>
      </div>
    </div>
  `;
  document.body.appendChild(crashModal);

  let crashShown = false;
  let crashShakeSec = 0;

  const hideCrashModal = () => {
    crashShown = false;
    crashShakeSec = 0;
    crashModal.classList.add('hidden');
  };

  (crashModal.querySelector('#btn-crash-reset') as HTMLButtonElement).addEventListener('click', () => {
    hideCrashModal();
    resetActiveSortie();
  });
  (crashModal.querySelector('#btn-crash-map') as HTMLButtonElement).addEventListener('click', () => {
    hideCrashModal();
    resetActiveSortie();
    if (!navMap.open) toggleNavMap();
  });
  window.addEventListener('keydown', (e) => {
    if (crashShown && (e.code === 'Enter' || e.code === 'Space' || e.code === 'Backspace')) {
      e.preventDefault();
      hideCrashModal();
      resetActiveSortie();
    }
  });

  // === F-15 SE2 Mission Generator, Pilot Career & Briefing/Debriefing ===
  let pilotProfile = loadPilotProfile();
  const defaultBaseIcao =
    airports.find((a) => a.icao === meta.defaultAirport)?.icao ??
    airports.find((a) => a.faction === 'coalition' || a.type === 'carrier')?.icao ??
    airports[0]?.icao ??
    'OEDR';
  const defaultAircraftId =
    ACTIVE_THEATER === 'nato-east-front' || ACTIVE_THEATER === 'taiwan-defense' ? 'f35a' : currentSpec.id;
  const initialDestroyed = getTheaterDestroyedSet(pilotProfile, ACTIVE_THEATER);
  const restoredInitial =
    pilotProfile.pendingMission && pilotProfile.pendingMission.theaterId === ACTIVE_THEATER
      ? restoreMissionFromPending(pilotProfile.pendingMission, targets, airports, initialDestroyed)
      : null;
  let activeMission: MissionBriefing =
    restoredInitial ??
    generateMission(
      targets,
      airports,
      defaultBaseIcao,
      'pilot',
      'balanced',
      ACTIVE_THEATER,
      defaultAircraftId,
      initialDestroyed,
    );
  if (!restoredInitial) {
    pilotProfile.pendingMission = toPendingMissionState(activeMission);
    savePilotProfile(pilotProfile, true);
  }
  let missionWasAirborne = false;
  let missionDebriefed = false;
  let sortieAirKills = 0;
  let sortieRearmCount = 0;
  let sortieRearmPenalty = 0;

  let sortieWeatherLevel = 0;
  let sortieTimeHours = 11.0;
  let sortieSeason: 'spring' | 'summer' | 'autumn' | 'winter' = 'summer';

  const startMission = (mission: MissionBriefing, callsign: string, preserveEnv = false) => {
    activeMission = mission;
    pilotProfile.callsign = callsign;
    pilotProfile.lastTheaterId = mission.theaterId;
    pilotProfile.savedSortie = null;
    pilotProfile.pendingMission = toPendingMissionState(mission);
    savePilotProfile(pilotProfile);

    // Progressive campaign clock: time of day & season follow the theater's real timeline (preserved on restart)
    const clock = getTheaterClock(pilotProfile, mission.theaterId);
    sortieTimeHours = clock.timeHours;
    sortieSeason = dayOfYearToSeason(clock.dayOfYear);
    if (!preserveEnv) {
      const wxChoices = [0, 0, 1, 1, 2, 2, 3, 4, 5, 6];
      sortieWeatherLevel = wxChoices[Math.floor(Math.random() * wxChoices.length)];
    }
    applyTerrainSeason(seasonUniforms, sortieSeason, theaterBiome);
    weather.setLevel(sortieWeatherLevel);
    weather.setTimeHours(sortieTimeHours);
    sortieTimeSec = 0;
    takeoffLogged = false;
    sortieEvents.length = 0;
    navMap.setCombatTargets(
      targets,
      avionics.destroyedIds,
      mission.primary.id,
      mission.secondary.id,
      avionics.getUserTargetIds(),
    );

    // Switch fighter aircraft if changed in Briefing (F-15E Strike Eagle vs JAS-39C Gripen)
    const chosenAc = AIRCRAFT_LIST.find((a) => a.id === mission.aircraftId);
    if (chosenAc && chosenAc.id !== currentSpec.id) {
      currentSpec = chosenAc;
      fdm.setAircraft(currentSpec);
      autopilot.setAircraft(currentSpec);
      instruments.setAircraft(currentSpec);
      controls.setAircraftCapabilities(
        currentSpec.flapDetentsDeg.length,
        currentSpec.retractableGear,
        Boolean(currentSpec.speedBrakes),
        Boolean(currentSpec.speedBrakes?.hasArmedMode),
      );
    }

    // Reset combat world, targets, threats, health & selected loadout
    avionics.destroyedIds.clear();
    targetComplexes.resetTargets();
    const persisted = getTheaterDestroyedSet(pilotProfile, ACTIVE_THEATER);
    for (const id of persisted) {
      avionics.destroyedIds.add(id);
      targetComplexes.markTargetDestroyed(id);
    }
    navMap.setAirspaces(buildSamThreatRings(targets.filter((x) => !avionics.destroyedIds.has(x.id))));
    combatWorld.reset();
    threats.reset();
    playerHealthPct = 100;
    fdm.damageThrustScale = 1.0;
    sortieAirKills = 0;
    sortieRearmCount = 0;
    sortieRearmPenalty = 0;
    missionWasAirborne = false;
    missionDebriefed = false;
    loadout = buildLoadoutFromPylons(mission.pylons ?? DEFAULT_PYLON_LOADOUT);

    // Place aircraft on the chosen coalition airbase runway or carrier deck (NEVER mid-air!)
    const basePreset = presets.find((p) => p.id.startsWith(`${mission.homeBaseIcao}_`));
    if (basePreset) {
      applyPreset(basePreset);
    } else {
      const baseAp = airports.find((a) => a.icao === mission.homeBaseIcao) ?? airports[0];
      const baseRwy = baseAp.runways[0];
      const baseEnd = baseRwy.ends[0];
      placeOnRunwayThreshold(baseAp, baseRwy, baseEnd);
    }

    // Build mission flight plan: Primary Target -> Secondary Target -> Home Base RTB
    flightPlan.clear();
    flightPlan.setOrigin(mission.homeBaseIcao, fdm.position.x, fdm.position.z);
    flightPlan.addWaypoint(mission.primary.x, mission.primary.z, `PRI: ${mission.primary.name.slice(0, 14)}`);
    flightPlan.addWaypoint(mission.secondary.x, mission.secondary.z, `SEC: ${mission.secondary.name.slice(0, 14)}`);
    const homeAp = airports.find((a) => a.icao === mission.homeBaseIcao);
    if (homeAp && homeAp.runways[0]) {
      const rwy = homeAp.runways[0];
      const end = rwy.ends.find((e) => e.ils) ?? rwy.ends[0];
      setDestinationFromThreshold(homeAp, rwy, end);
    }
    syncFlightPlanUi();

    // Lock Primary Target on HUD & TGP and switch to A/G mode
    avionics.setMissionObjectives(mission.primary.id, mission.secondary.id);
    avionics.setMode('AG');
    avionics.selectTargetById(mission.primary.id);
    navMap.setCombatTargets(
      targets,
      avionics.destroyedIds,
      mission.primary.id,
      mission.secondary.id,
      avionics.getUserTargetIds(),
    );
    navMap.setAirspaces(buildSamThreatRings(targets.filter((x) => !avionics.destroyedIds.has(x.id))));
    commandRadio.resetForMission(
      callsign,
      mission.homeBaseIcao,
      mission.primary,
      fdm.position.x,
      fdm.position.z,
    );
    commandRadioPanel?.sync();
    combatWorld.postMessage(`OPERATION ${mission.codename} • ${currentSpec.name.toUpperCase()} • ${mission.homeBaseIcao}`, 4.0);
    paused = false;
  };

  resetActiveSortie = () => {
    hideCrashModal();
    missionUi.hide();
    startMission(activeMission, pilotProfile.callsign, true);
  };

  const finishSortieDebrief = (safeRtb: boolean) => {
    if (missionDebriefed) {
      missionUi.showBriefing(activeMission, pilotProfile);
      return;
    }
    missionDebriefed = true;
    paused = true;
    audio.setPaused(true);
    if (document.pointerLockElement) document.exitPointerLock?.();
    if (safeRtb) logSortieEvent('rtb', 'Safe RTB Landing');
    pilotProfile.savedSortie = null;
    if (!fdm.crashed) {
      pilotProfile.pendingMission = null;
      advanceTheaterClock(pilotProfile, ACTIVE_THEATER, targets.length);
      recordTheaterDestroyed(pilotProfile, ACTIVE_THEATER, avionics.destroyedIds, targets.length);
    } else {
      savePilotProfile(pilotProfile);
    }
    const summary = evaluateSortie(
      pilotProfile,
      activeMission,
      avionics.destroyedIds,
      combatWorld.score,
      combatWorld.targetsDestroyedCount,
      sortieAirKills,
      safeRtb,
      fdm.crashed,
      false,
      false,
      navMap.getTrail(),
      [...sortieEvents],
      sortieRearmCount,
      sortieRearmPenalty,
    );
    missionUi.showDebrief(summary, pilotProfile);
  };

  const triggerEjection = () => {
    if (missionDebriefed || fdm.crashed || fdm.onGround) return;
    missionDebriefed = true;
    paused = true;
    audio.setPaused(true);
    if (document.pointerLockElement) document.exitPointerLock?.();
    const nearFriendly = airports.some(
      (a) =>
        (a.faction === 'coalition' || a.type === 'carrier') &&
        Math.hypot(a.x - fdm.position.x, a.z - fdm.position.z) < 18000,
    );
    const captured = !nearFriendly;
    logSortieEvent('eject', captured ? 'Ejected (POW -> CSAR Rescue)' : 'Ejected (Friendly SAR)');
    pilotProfile.savedSortie = null;
    savePilotProfile(pilotProfile);
    const summary = evaluateSortie(
      pilotProfile,
      activeMission,
      avionics.destroyedIds,
      combatWorld.score,
      combatWorld.targetsDestroyedCount,
      sortieAirKills,
      false,
      false,
      true,
      captured,
      navMap.getTrail(),
      [...sortieEvents],
      sortieRearmCount,
      sortieRearmPenalty,
    );
    missionUi.showDebrief(summary, pilotProfile);
  };

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || e.repeat) return;
    // Only eject if flying and no modal/drawer is currently open
    const helpOpen = !document.getElementById('help-modal')?.classList.contains('hidden');
    const missionOpen = document.querySelector('.mission-overlay.open') !== null;
    if (helpOpen || missionOpen || paused || fdm.crashed || fdm.onGround || missionDebriefed) return;
    triggerEjection();
  });

  const saveCurrentSortieCheckpoint = () => {
    const t = fdm.getTelemetry(terrain, controls.state);
    pilotProfile.savedSortie = {
      mission: toPendingMissionState(activeMission),
      posX: fdm.position.x,
      posY: fdm.position.y,
      posZ: fdm.position.z,
      velX: fdm.velocity.x,
      velY: fdm.velocity.y,
      velZ: fdm.velocity.z,
      headingDeg: t.headingDeg,
      pitchDeg: t.pitchDeg,
      rollDeg: t.rollDeg,
      throttle: controls.state.throttle,
      gearDown: controls.state.gearDown,
      onGround: fdm.onGround,
      fuelKg: fdm.fuelKg,
      playerHealthPct,
      damageThrustScale: fdm.damageThrustScale,
      destroyedIds: [...avionics.destroyedIds],
      userTargetIds: avionics.getUserTargetIds(),
      loadout: JSON.parse(JSON.stringify(loadout)),
      score: combatWorld.score,
      groundKills: combatWorld.targetsDestroyedCount,
      airKills: sortieAirKills,
      rearmCount: sortieRearmCount,
      rearmPenalty: sortieRearmPenalty,
      sortieTimeSec,
      savedAt: Date.now(),
    };
    savePilotProfile(pilotProfile);
  };

  const resumeSavedSortie = (saved: SavedSortieState) => {
    const restored = restoreMissionFromPending(saved.mission, targets, airports);
    const missionToUse = restored ?? activeMission;
    if (!audio.enabled) {
      const on = audio.toggle();
      topBarHandle?.setAudioActive(on);
    }
    startMission(missionToUse, pilotProfile.callsign);

    // Restore exact aircraft & combat state
    const spd = Math.hypot(saved.velX, saved.velY, saved.velZ);
    fdm.reset(
      saved.posX,
      saved.posY,
      saved.posZ,
      saved.headingDeg,
      spd,
      saved.pitchDeg,
      saved.onGround,
    );
    fdm.velocity.set(saved.velX, saved.velY, saved.velZ);
    fdm.fuelKg = saved.fuelKg;
    fdm.damageThrustScale = saved.damageThrustScale;
    controls.state.throttle = saved.throttle;
    controls.state.gearDown = saved.gearDown;
    playerHealthPct = saved.playerHealthPct;
    loadout = JSON.parse(JSON.stringify(saved.loadout));
    combatWorld.score = saved.score;
    combatWorld.targetsDestroyedCount = saved.groundKills;
    sortieAirKills = saved.airKills;
    sortieRearmCount = saved.rearmCount;
    sortieRearmPenalty = saved.rearmPenalty;
    sortieTimeSec = saved.sortieTimeSec;
    missionWasAirborne = !saved.onGround || saved.score > 0 || saved.sortieTimeSec > 5;

    for (const id of saved.destroyedIds) {
      avionics.destroyedIds.add(id);
      targetComplexes.markTargetDestroyed(id);
    }
    for (const uid of saved.userTargetIds ?? []) {
      if (!avionics.getUserTargetIds().includes(uid)) {
        avionics.toggleUserTarget(uid);
      }
    }
    navMap.setCombatTargets(
      targets,
      avionics.destroyedIds,
      activeMission.primary.id,
      activeMission.secondary.id,
      avionics.getUserTargetIds(),
    );
    navMap.setAirspaces(buildSamThreatRings(targets.filter((x) => !avionics.destroyedIds.has(x.id))));
    combatWorld.postMessage(`RESUMED OPERATION ${activeMission.codename}`, 3.5);
    paused = false;
    audio.setPaused(false);
  };

  const missionUi = new MissionModalController(pilotProfile, activeMission, airports, AIRCRAFT_LIST, {
    onGenerateNew: (homeBaseIcao, difficulty, loadoutId, aircraftId) => {
      const next = generateMission(
        targets,
        airports,
        homeBaseIcao,
        difficulty,
        loadoutId,
        ACTIVE_THEATER,
        aircraftId,
        getTheaterDestroyedSet(pilotProfile, ACTIVE_THEATER),
      );
      pilotProfile.pendingMission = toPendingMissionState(next);
      savePilotProfile(pilotProfile);
      return next;
    },
    onStartMission: (mission, callsign) => {
      if (!audio.enabled) {
        const on = audio.toggle();
        topBarHandle?.setAudioActive(on);
      }
      startMission(mission, callsign);
    },
    onResumeSavedSortie: (saved) => {
      resumeSavedSortie(saved);
    },
    onRestartMission: () => {
      resetActiveSortie();
    },
    onNewCareer: () => {
      pilotProfile = resetPilotProfile(pilotProfile.callsign, pilotProfile.favoritePylons);
      return pilotProfile;
    },
    onSignIn: async () => {
      await signInWithGoogle();
    },
    onSignOut: async () => {
      await signOutGoogle();
    },
    getTargets: () => targets,
    getDestroyedIds: () => getTheaterDestroyedSet(pilotProfile, ACTIVE_THEATER),
    getUserTargetIds: () => avionics.getUserTargetIds(),
    onToggleUserTarget: (targetId) => {
      avionics.toggleUserTarget(targetId);
    },
    onTheaterChange: (theaterId) => {
      const url = new URL(window.location.href);
      url.searchParams.set('theater', theaterId);
      window.location.href = url.toString();
    },
    onEndMissionDebrief: () => {
      if (!missionWasAirborne && combatWorld.score === 0) {
        paused = true;
        missionUi.showBriefing(activeMission, pilotProfile);
        return;
      }
      if (missionDebriefed) {
        missionUi.showBriefing(activeMission, pilotProfile);
        return;
      }
      paused = true;
      audio.setPaused(true);
      if (document.pointerLockElement) document.exitPointerLock?.();
      // Save current in-flight sortie checkpoint to profile (local + Firestore)
      saveCurrentSortieCheckpoint();
      missionUi.showMissionStatus(activeMission, pilotProfile, {
        primaryDestroyed: avionics.destroyedIds.has(activeMission.primary.id),
        secondaryDestroyed: avionics.destroyedIds.has(activeMission.secondary.id),
        groundKills: combatWorld.targetsDestroyedCount,
        airKills: sortieAirKills,
        score: combatWorld.score,
        rearmCount: sortieRearmCount,
        onResume: () => {
          paused = false;
          audio.setPaused(false);
        },
        onEndSortie: () => {
          const nearFriendly =
            fdm.onGround &&
            airports.some(
              (a) =>
                (a.faction === 'coalition' || a.type === 'carrier') &&
                Math.hypot(a.x - fdm.position.x, a.z - fdm.position.z) < 4200,
            );
          finishSortieDebrief(nearFriendly);
        },
      });
    },
  });

  // Cloud profile sync (Firebase Auth + Firestore)
  let currentCloudUser: CloudUser | null = null;
  setProfileSyncCallback((profile) => {
    if (currentCloudUser) {
      void saveCloudProfile(currentCloudUser.uid, profile);
    }
  });
  subscribeCloudAuth((user) => {
    currentCloudUser = user;
    if (!user) {
      missionUi.setCloudUser(null);
      return;
    }
    void (async () => {
      const cloudProfile = await loadCloudProfile(user.uid);
      if (cloudProfile) {
        pilotProfile = cloudProfile;
        savePilotProfile(pilotProfile, true);
        // If still in Briefing and no explicit ?theater= was forced, switch to the cloud profile's active theater if needed
        const hasUrlTheater = new URLSearchParams(window.location.search).has('theater');
        const desiredTheater = getDefaultTheaterForProfile(pilotProfile);
        if (!missionWasAirborne && !hasUrlTheater && desiredTheater !== ACTIVE_THEATER) {
          const url = new URL(window.location.href);
          url.searchParams.set('theater', desiredTheater);
          window.location.href = url.toString();
          return;
        }
        if (!missionWasAirborne && pilotProfile.pendingMission?.theaterId === ACTIVE_THEATER) {
          const restored = restoreMissionFromPending(
            pilotProfile.pendingMission,
            targets,
            airports,
            getTheaterDestroyedSet(pilotProfile, ACTIVE_THEATER),
          );
          if (restored) {
            activeMission = restored;
          }
        }
      } else {
        // First-time sign-in: upload existing local profile to Firestore
        await saveCloudProfile(user.uid, pilotProfile);
      }
      missionUi.setCloudUser(user, pilotProfile);
      if (!missionWasAirborne && missionUi.isOpen()) {
        missionUi.showBriefing(activeMission, pilotProfile);
      }
    })();
  });

  applyPreset(currentPreset);
  paused = true;
  missionUi.showBriefing(activeMission, pilotProfile);

  // PHASE 2: Lightweight theater overview for 2D tactical chart + enemy SAM threat rings
  // (3D terrain z=12, roads, landcover & 3D OSM buildings z=14 are 100% live-streamed on the fly)
  const bootDestroyed = getTheaterDestroyedSet(pilotProfile, ACTIVE_THEATER);
  navMap.setCombatTargets(
    targets,
    bootDestroyed,
    activeMission.primary.id,
    activeMission.secondary.id,
    avionics.getUserTargetIds(),
  );
  navMap.setAirspaces(buildSamThreatRings(targets.filter((x) => !bootDestroyed.has(x.id))));
  void (async () => {
    try {
      loadPill.textContent = 'Loading tactical map…';
      const overviewRes = await fetch(`${THEATER_BASE_URL}/overview.json`);
      const overview = (await overviewRes.json()) as OverviewData;
      navMap.setOverviewData(overview);
    } catch (err) {
      console.warn('Overview streaming warning:', err);
    } finally {
      loadPill.classList.add('done');
      setTimeout(() => loadPill.remove(), 400);
    }
  })();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const FIXED_DT = 1 / 120;
  let accumulator = 0;
  let lastTime = performance.now();
  let uiClockAccum = 0;
  const eyePos = new THREE.Vector3();
  const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const lookQuat = new THREE.Quaternion();

  const carrierAirports = airports.filter((a) => a.type === 'carrier');
  let apPatternPlan: ApproachPatternPlan | null = null;
  let apPatternIlsKey = '';
  let apPatternWpIdx = 0;

  function frame(now: number): void {
    requestAnimationFrame(frame);
    const rawDt = Math.max(0.001, (now - lastTime) / 1000);
    const frameDt = Math.min(0.05, rawDt);
    lastTime = now;

    controls.updateLook(frameDt);

    const groundAtAc = terrain.sampleRawHeight(fdm.position.x, fdm.position.z);
    const aglM = Math.max(0, fdm.position.y - groundAtAc);
    const wind = weather.sampleWind(fdm.position.x, fdm.position.y, fdm.position.z, aglM);
    const onCarrierDeck =
      carrierAirports.length > 0 &&
      carrierAirports.some((c) => Math.hypot(c.x - fdm.position.x, c.z - fdm.position.z) < 220);

    const simDt = paused ? 0 : frameDt * simRate;

    if (!paused) {
      sortieTimeSec += simDt;
      if (!takeoffLogged && !fdm.onGround && aglM > 15) {
        takeoffLogged = true;
        logSortieEvent('takeoff', `Takeoff (${activeMission.homeBaseIcao})`);
      }
      controls.update(frameDt, fdm.onGround);
      accumulator += simDt;
      let subSteps = 0;
      while (accumulator >= FIXED_DT && subSteps < 40) {
        if (flightPlan.updatePosition(fdm.position.x, fdm.position.z)) {
          syncFlightPlanUi();
        }
        if (autopilot.state.engaged) {
          const stepTel = fdm.getTelemetry(terrain, controls.state, wind);
          const activeObj = avionics.getActiveObjective();
          const objTarget = activeObj ? targets.find((t) => t.id === activeObj.id) ?? null : null;

          if (objTarget && avionics.mode !== 'NAV') {
            // Enroute to Primary (or Secondary after Primary destroyed): hold current alt & speed, steer heading only
            const brgDeg = ((Math.atan2(objTarget.x - fdm.position.x, -(objTarget.z - fdm.position.z)) * RAD_TO_DEG) + 360) % 360;
            autopilot.state.lateralMode = 'HDG';
            autopilot.state.hdgBugDeg = Math.round(brgDeg);
            autopilot.state.atEngaged = true;
          } else {
            // Both objectives destroyed (or manual NAV mode): vector to RTB friendly base & fly ILS approach/landing
            if (!activeIls) {
              const rtbAp =
                airports.find((a) => a.icao === activeMission.rtbBaseIcao && a.runways.length > 0) ??
                airports.find((a) => (a.faction === 'coalition' || a.type === 'carrier') && a.runways.length > 0);
              if (rtbAp) {
                const rwy = rtbAp.runways[0];
                const end = rwy.ends.find((e) => e.ils) ?? rwy.ends[0];
                if (end) setDestinationFromThreshold(rtbAp, rwy, end, true);
              }
            }
            if (activeIls) {
              const ilsKey = `${activeIls.icao}_${activeIls.runwayIdent}`;
              if (!apPatternPlan || apPatternIlsKey !== ilsKey) {
                apPatternPlan = buildApproachPattern(fdm.position.x, fdm.position.z, activeIls);
                apPatternIlsKey = ilsKey;
                apPatternWpIdx = 0;
              }
              const dmeNm = Math.hypot(activeIls.thrX - fdm.position.x, activeIls.thrZ - fdm.position.z) / 1852;
              const onFinalLeg = apPatternWpIdx >= apPatternPlan.waypoints.length - 1;

              if (!onFinalLeg) {
                const wp = apPatternPlan.waypoints[apPatternWpIdx];
                const distToWpM = Math.hypot(wp.x - fdm.position.x, wp.z - fdm.position.z);
                const isFaf = apPatternWpIdx === apPatternPlan.waypoints.length - 2;
                // Lead turn distance: 1.8 NM for pattern turns, 2.3 NM for FAF -> straight-in ILS capture
                const leadM = isFaf ? 2.3 * 1852 : 1.8 * 1852;
                if (distToWpM < leadM) {
                  apPatternWpIdx += 1;
                } else {
                  const brgDeg = ((Math.atan2(wp.x - fdm.position.x, -(wp.z - fdm.position.z)) * RAD_TO_DEG) + 360) % 360;
                  autopilot.state.lateralMode = 'HDG';
                  autopilot.state.hdgBugDeg = Math.round(brgDeg);
                  autopilot.state.atEngaged = true;
                  // Descend & slow down smoothly to pattern altitude & speed once within 24 NM of airport
                  if (dmeNm < 24) {
                    autopilot.state.altBugFt = wp.targetAltFt;
                    autopilot.state.spdBugKt = wp.targetSpeedKt;
                  }
                }
              }

              if (apPatternWpIdx >= apPatternPlan.waypoints.length - 1) {
                // On Long Final (10 NM FAF -> TDZ): engage ILS LOC + 3° GS + Flare + Rollout
                if (autopilot.state.lateralMode !== 'ILS') {
                  autopilot.setLateralMode('ILS', stepTel, activeIls, flightPlan.getActiveLeg(fdm.position.x, fdm.position.z));
                }
                autopilot.state.atEngaged = true;
                autopilot.state.spdBugKt = dmeNm > 7 ? 165 : 148;
                if (dmeNm < 6 && stepTel.iasKt < 225) {
                  controls.state.gearDown = true;
                }
              }
            }
          }

          const activeNavLeg = flightPlan.getActiveLeg(fdm.position.x, fdm.position.z);
          autopilot.update(FIXED_DT, fdm, stepTel, controls.state, activeIls, activeNavLeg);
          controls.stickRoll = controls.state.roll;
          controls.stickPitch = controls.state.pitch;
        } else {
          // Reset pattern plan whenever AP is disengaged so next engage recomputes fresh entry
          apPatternPlan = null;
          apPatternWpIdx = 0;
        }
        fdm.step(FIXED_DT, controls.state, terrain, wind, onCarrierDeck);
        accumulator -= FIXED_DT;
        subSteps++;
      }
      if (subSteps >= 40) accumulator = 0;
    }

    // Trigger F-15 SE2 Debrief Replay Map, audio thud & brief camera shake once on impact
    if (fdm.crashed && !crashShown && fdm.crashReport) {
      crashShown = true;
      crashShakeSec = 0.4;
      if (simRate !== 1) setSimRate(1);
      if (controls.pointerLocked) document.exitPointerLock?.();
      audio.playCrash();
      logSortieEvent('crash', `Aircraft Lost (${fdm.crashReport.title})`);
      finishSortieDebrief(false);
    } else if (!fdm.crashed && crashShown) {
      hideCrashModal();
    }

    fdm.getEyeWorldPosition(eyePos);
    if (crashShakeSec > 0) {
      crashShakeSec = Math.max(0, crashShakeSec - frameDt);
      const amp = (crashShakeSec / 0.4) * 0.65;
      eyePos.x += (Math.random() - 0.5) * amp;
      eyePos.y += (Math.random() - 0.5) * amp;
      eyePos.z += (Math.random() - 0.5) * amp;
    }
    camera.position.copy(eyePos);
    camera.quaternion.copy(fdm.orientation);
    if (controls.lookYawRad !== 0 || controls.lookPitchRad !== 0) {
      lookEuler.set(controls.lookPitchRad, controls.lookYawRad, 0, 'YXZ');
      lookQuat.setFromEuler(lookEuler);
      camera.quaternion.multiply(lookQuat);
    }
    const lookOffRad = Math.hypot(controls.lookYawRad, controls.lookPitchRad);
    hud.setLookFade(1 - Math.max(0, Math.min(1, (lookOffRad - 0.1) / 0.28)));
    skyDome.position.copy(eyePos);

    weather.update(simDt, eyePos, fdm.velocity);
    const solar = weather.getSolarPosition();
    celestialSky.update(
      eyePos,
      currentCameraFar * 0.9,
      solar,
      weather.preset.cloudDarkness,
      weather.getSimTimeSec(),
    );
    // Keep directional sun shadow frustum tightly framed around the aircraft & nearby ground
    sunLight.castShadow = solar.elevRad > 0.03;
    if (sunLight.castShadow) {
      const snapX = Math.round(fdm.position.x / 4) * 4;
      const snapZ = Math.round(fdm.position.z / 4) * 4;
      const snapY = terrain.sample(snapX, snapZ).heightM;
      sunLight.target.position.set(snapX, snapY, snapZ);
      sunLight.position.set(snapX + solar.dirX * 520, snapY + Math.max(40, solar.dirY * 520), snapZ + solar.dirZ * 520);
      sunLight.target.updateMatrixWorld();
    }
    const nightFactor = weather.getNightFactor();
    const fogDensity = weather.getFogDensity();
    hud.setNightMode(nightFactor >= 0.35);
    airportsWorld.updatePapi(fdm.position);
    airportsWorld.updateWindsocks(fdm.position, wind.fromDeg, wind.speedKt, now * 0.001);
    targetComplexes.update(simDt);
    const effVisM = weather.getEffectiveVisibilityM();
    dynamicBuildings.setNightFactor(nightFactor);
    dynamicBuildings.update(rawDt, eyePos, aglM, effVisM, fdm.velocity.x, fdm.velocity.z);
    nightWorld.update(simDt, eyePos, nightFactor, fogDensity);
    landingLights.update(
      fdm.position,
      fdm.orientation,
      aglM,
      nightFactor,
      fogDensity,
      controls.state.gearDown,
      terrain,
    );
    roadStreamer.update(fdm.position.x, fdm.position.z, fdm.velocity.x, fdm.velocity.z);

    const telemetry = fdm.getTelemetry(terrain, controls.state, wind);
    if (!paused) {
      const homeAp = airports.find((a) => a.icao === activeMission?.homeBaseIcao);
      commandRadio.update(
        simDt,
        fdm.position.x,
        fdm.position.z,
        telemetry,
        threats.getActiveFighters(),
        homeAp,
      );
    }
    commandRadioPanel.sync();
    const ilsReading = activeIls
      ? computeIlsReading(activeIls, fdm.position.x, fdm.position.y, fdm.position.z)
      : null;

    let destSummary: string | null = flightPlan.getHudSummary(fdm.position.x, fdm.position.z);
    if (!destSummary && activeDestination) {
      const dx = activeDestination.x - fdm.position.x;
      const dz = activeDestination.z - fdm.position.z;
      const distNm = Math.hypot(dx, dz) * M_TO_NM;
      const brg = ((Math.atan2(dx, -dz) * RAD_TO_DEG) + 360) % 360;
      destSummary = `▸ ${activeDestination.icao} ${activeDestination.runwayIdent} • ${distNm.toFixed(1)} NM • ${String(Math.round(brg)).padStart(3, '0')}°`;
    }

    uiClockAccum += frameDt;
    if (uiClockAccum >= 0.5) {
      uiClockAccum = 0;
      syncCameraFar();
      topBarHandle.updateWeatherLabel(weather.state, dynamicBuildings.getStats());
    }

    syncApUi();
    instruments.update(telemetry, controls.state);
    const mobileWpnSpec = avionics.mode === 'NAV' ? null : getActiveWeaponSpec(loadout, avionics.mode);
    mobileCtrl.syncUi({
      gearPos: telemetry.gearPos,
      speedBrakePos: telemetry.speedBrakePos,
      onGround: telemetry.onGround,
      combatMode: avionics.mode,
      weaponLabel: mobileWpnSpec ? mobileWpnSpec.shortName : 'WPN',
      weaponCount: mobileWpnSpec ? (loadout.counts[mobileWpnSpec.id] ?? 0) : 0,
      gunRounds: loadout.gunRounds,
      flares: loadout.flares,
      chaff: loadout.chaff,
      ecmOn: loadout.ecmOn,
    });
    const activeFighters = threats.getActiveFighters();
    const airTargetRecords = activeFighters.map((f) => ({
      id: f.id,
      pos: f.pos,
      vel: f.vel,
      label: `${f.spec.type} ${f.spec.natoName}`,
      speedMps: f.spec.cruiseSpeedMps,
      points: f.spec.points,
    }));

    if (!paused && !fdm.crashed) {
      if (controls.isGunFiring() && loadout.gunRounds > 0 && !fdm.onGround) {
        if (combatWorld.tryFireGun(simDt, fdm.position, fdm.velocity, fdm.orientation)) {
          loadout.gunRounds = Math.max(0, loadout.gunRounds - 4);
          combatAudio.playGunBurst();
        }
      }
      combatWorld.update(simDt, terrain, airTargetRecords, (id) => {
        if (threats.destroyFighter(id)) {
          sortieAirKills++;
        }
      });
      threats.update(
        simDt,
        fdm.position,
        fdm.velocity,
        fdm.onGround,
        loadout.ecmOn,
        combatWorld.getActiveCountermeasures('chaff'),
        combatWorld.getActiveCountermeasures('flare'),
        terrain,
        currentSpec.fighter?.stealthRcsFactor ?? 1.0,
        telemetry.gLoad,
        telemetry.afterburner,
      );

      if (!fdm.onGround && telemetry.aglFt > 120) {
        missionWasAirborne = true;
      }
      if (
        missionWasAirborne &&
        !missionDebriefed &&
        fdm.onGround &&
        telemetry.gsKt < 16
      ) {
        const friendlyBase = airports.find(
          (a) =>
            (a.faction === 'coalition' || a.type === 'carrier') &&
            Math.hypot(a.x - fdm.position.x, a.z - fdm.position.z) < 4200,
        );
        if (friendlyBase) {
          const priDone = avionics.destroyedIds.has(activeMission.primary.id);
          const secDone = avionics.destroyedIds.has(activeMission.secondary.id);

          if (priDone && secDone) {
            commandRadio.notifySafeRtb(friendlyBase.icao);
            commandRadioPanel.sync();
            finishSortieDebrief(true);
          } else {
            // Incomplete objectives -> rearm, refuel & repair at friendly base with a slight score penalty, then wait for next takeoff
            const REARM_PENALTY = 250;
            loadout = buildLoadoutFromPylons(activeMission.pylons ?? DEFAULT_PYLON_LOADOUT);
            playerHealthPct = 100;
            fdm.damageThrustScale = 1.0;
            fdm.fuelKg = currentSpec.fighter?.maxFuelKg ?? fdm.fuelKg;
            sortieRearmCount += 1;
            sortieRearmPenalty += REARM_PENALTY;
            missionWasAirborne = false;
            logSortieEvent('rearm', `Rearmed & refueled at ${friendlyBase.icao} (-${REARM_PENALTY} PTS)`);
            commandRadio.notifyRearmed(friendlyBase.icao, REARM_PENALTY);
            commandRadioPanel.sync();
            combatWorld.postMessage(
              `REARMED, REFUELED & REPAIRED AT ${friendlyBase.icao} (-${REARM_PENALTY} PTS) • CLEARED FOR TAKEOFF`,
              4.5,
            );
          }
        }
      }
    }

    camera.updateMatrixWorld();
    const incomingRwr = threats.getIncomingRwrAlerts(fdm.position, telemetry.headingDeg);
    const combatSnapshot = avionics.update(
      fdm.position,
      fdm.velocity,
      telemetry.headingDeg,
      terrain,
      camera,
      loadout,
      combatWorld.score,
      combatWorld.getStatusMessage(),
      airTargetRecords,
      incomingRwr,
      playerHealthPct,
      combatWorld.getActiveOrdnancePositions(),
      threats.incomingMissiles.filter((m) => !m.spoofed).map((m) => ({ pos: m.pos, name: m.name, guidance: m.guidance })),
      activeDestination
        ? { icao: activeDestination.icao, x: activeDestination.x, y: activeDestination.elevationM + 8, z: activeDestination.z }
        : null,
    );
    if (!paused && !fdm.crashed) {
      combatAudio.updateRwrTone(rawDt, combatSnapshot.highestRwr);
    }
    // Compute active mission steering cue: Primary -> Secondary -> Nearest Friendly Airbase / Carrier
    let objectiveCue: import('./ui/hud').HudObjectiveCue | null = null;
    if (activeMission) {
      if (!avionics.destroyedIds.has(activeMission.primary.id)) {
        const dx = activeMission.primary.x - fdm.position.x;
        const dz = activeMission.primary.z - fdm.position.z;
        objectiveCue = {
          kind: 'primary',
          label: 'PRI',
          bearingDeg: ((Math.atan2(dx, -dz) * RAD_TO_DEG) + 360) % 360,
          distNm: Math.hypot(dx, dz) * M_TO_NM,
        };
      } else if (!avionics.destroyedIds.has(activeMission.secondary.id)) {
        const dx = activeMission.secondary.x - fdm.position.x;
        const dz = activeMission.secondary.z - fdm.position.z;
        objectiveCue = {
          kind: 'secondary',
          label: 'SEC',
          bearingDeg: ((Math.atan2(dx, -dz) * RAD_TO_DEG) + 360) % 360,
          distNm: Math.hypot(dx, dz) * M_TO_NM,
        };
      } else {
        const friendly = airports.filter((a) => a.faction === 'coalition' || a.type === 'carrier');
        const pool = friendly.length > 0 ? friendly : airports;
        let nearest = pool[0];
        let bestD = Infinity;
        for (const ap of pool) {
          const d = Math.hypot(ap.x - fdm.position.x, ap.z - fdm.position.z);
          if (d < bestD) {
            bestD = d;
            nearest = ap;
          }
        }
        if (nearest) {
          const dx = nearest.x - fdm.position.x;
          const dz = nearest.z - fdm.position.z;
          objectiveCue = {
            kind: 'rtb',
            label: `RTB ${nearest.icao}`,
            bearingDeg: ((Math.atan2(dx, -dz) * RAD_TO_DEG) + 360) % 360,
            distNm: bestD * M_TO_NM,
          };
        }
      }
    }

    hud.update(
      telemetry,
      controls.stickRoll,
      controls.stickPitch,
      controls.pointerLocked || controls.gyroActive,
      ilsReading,
      destSummary,
      wind.fromDeg,
      wind.speedKt,
      autopilot.state.fmaText,
      combatSnapshot,
      objectiveCue,
    );
    mfdConsole.update(
      rawDt,
      fdm.position.x,
      fdm.position.y,
      fdm.position.z,
      telemetry,
      combatSnapshot,
      avionics.destroyedIds,
      activeFighters.map((f) => ({
        id: f.id,
        x: f.pos.x,
        y: f.pos.y,
        z: f.pos.z,
        headingRad: f.headingRad,
        pitchRad: f.pitchRad,
        bankRad: f.bankRad,
        label: f.spec.type,
      })),
      threats.incomingMissiles.map((m) => ({
        x: m.pos.x,
        z: m.pos.z,
        guidance: m.guidance,
        spoofed: m.spoofed,
      })),
      [
        ...combatWorld.getActiveOrdnancePositions().map((o) => ({ x: o.pos.x, z: o.pos.z })),
        ...threats.friendlySamMissiles.map((fm) => ({ x: fm.pos.x, z: fm.pos.z })),
      ],
      activeIls,
    );
    if (!paused && autoSwitchTargetTimer > 0) {
      autoSwitchTargetTimer -= simDt;
      if (autoSwitchTargetTimer <= 0) {
        autoSwitchTargetTimer = 0;
        if (avionics.mode === 'AA') {
          avionics.cycleAirTarget(threats.getActiveFighters(), 1, fdm.position, telemetry.headingDeg);
        } else if (avionics.mode === 'AG') {
          const harmSelected = loadout.selectedAgId === 'agm88';
          avionics.cycleTargetByDistance(fdm.position.x, fdm.position.z, 1, harmSelected, telemetry.headingDeg);
        }
      }
    }
    navMap.setCombatTargets(
      targets,
      avionics.destroyedIds,
      activeMission.primary.id,
      activeMission.secondary.id,
      combatSnapshot.userTargetIds,
    );
    navMap.updateAircraft(fdm.position.x, fdm.position.z, telemetry.headingDeg);
    if (!paused) {
      audio.update(
        telemetry.rpm,
        controls.state.engineOn && !fdm.crashed,
        telemetry.iasKt,
        telemetry.stallWarning,
        currentSpec.engine.maxRpm,
        currentSpec.engine.type === 'jet',
      );
    }

    // Gradual G-LOC (Blackout / Redout) pushed to extreme G-loads with slow buildup
    if (fdm.crashed || fdm.onGround) {
      gLocLevel = 0;
    } else if (!paused) {
      const g = telemetry.gLoad;
      if (g > 7.5) {
        gLocLevel = Math.min(1, gLocLevel + (g - 7.5) * 0.11 * rawDt);
      } else if (g < -3.0) {
        gLocLevel = Math.max(-1, gLocLevel + (g + 3.0) * 0.15 * rawDt);
      } else {
        // Recover consciousness smoothly once G is unloaded
        if (gLocLevel > 0) gLocLevel = Math.max(0, gLocLevel - 0.65 * rawDt);
        else if (gLocLevel < 0) gLocLevel = Math.min(0, gLocLevel + 0.65 * rawDt);
      }
      // If pilot loses consciousness (G-LOC > 0.85), gently relax stick pitch so G unloads naturally
      if (Math.abs(gLocLevel) > 0.85) {
        controls.stickPitch *= Math.max(0, 1 - rawDt * 2.5);
      }
    }
    const absG = Math.abs(gLocLevel);
    if (absG < 0.02) {
      gLocOverlay.style.opacity = '0';
    } else {
      gLocOverlay.style.opacity = '1';
      const rgb = gLocLevel >= 0 ? '0,0,0' : '165,12,12';
      // Tunnel vision closes in from edges, reaching 100% solid blackout at absG >= 0.92
      const innerAlpha = Math.max(0, Math.min(1, (absG - 0.45) / 0.47));
      const outerAlpha = Math.min(1, absG * 1.25);
      const innerStop = Math.max(0, Math.round((1 - absG) * 55));
      gLocOverlay.style.background = `radial-gradient(circle, rgba(${rgb},${innerAlpha.toFixed(2)}) ${innerStop}%, rgba(${rgb},${outerAlpha.toFixed(2)}) 100%)`;
    }

    renderer.render(scene, camera);
  }

  requestAnimationFrame(frame);
}

bootstrap().catch((err) => {
  console.error('Failed to start simulator:', err);
  document.body.innerHTML = `<pre style="color:#f87171;padding:20px;">Chyba načítání simulátoru:\n${String(err)}</pre>`;
});
