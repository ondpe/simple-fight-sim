/**
 * Generalized offline theater data pipeline for simple-fight-sim.
 * Precomputes only what must be realistic and authoritative for a combat theater:
 *   1. Coarse DEM (elevation.bin + metadata.json) from AWS Mapzen Terrarium
 *   2. Real airports with true runway orientations (airports.json) from OurAirports
 *      + optional Aircraft Carrier (CVN/CV) for maritime theaters
 *   3. Real airport aprons & taxiways (taxiways.json) from OpenFreeMap z=14 MVT
 *   4. Curated realistic military target complexes (targets.json) snapped to real DEM
 *   5. Lightweight 2D tactical map overview (overview.json: water, highways, urban)
 *
 * All detailed terrain (z=12 DEM), roads, landcover, and 3D OSM buildings (z=14)
 * are streamed on-the-fly at runtime, just like in simple-flight-sim.
 *
 * Usage: node scripts/build-theater.mjs --theater persian-gulf
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { PNG } from 'pngjs';
import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';

const THEATERS = {
  'persian-gulf': {
    id: 'persian-gulf',
    region: 'Persian Gulf — Desert Storm (490×530 km)',
    biome: 'desert',
    timeZone: 'Asia/Riyadh',
    originLat: 28.55,
    originLon: 48.20,
    halfSizeX: 245000, // ~45.7°E .. 50.7°E
    halfSizeZ: 265000, // ~26.15°N .. 30.95°N
    gridX: 491,        // 1000 m spacing
    gridZ: 531,        // 1000 m spacing
    demZoom: 8,
    overviewZoom: 8,
    defaultAirport: 'OEDR',
    countries: ['SA', 'KW', 'IQ', 'BH', 'IR'],
    coalitionIcaos: ['OEDR', 'OEDF', 'OEJB', 'OEKK', 'OERY', 'OBBI', 'OBBS', 'OEJN', 'OERT', 'CV61'],
    enemyIcaos: ['ORMM', 'ORTL', 'OKBK', 'OKAJ', 'OKAS', 'ORJA', 'ORSH', 'OIAW', 'OIAI', 'OIAM'],
    priorityIcaos: ['OEDR', 'CV61', 'OEDF', 'OEJB', 'OEKK', 'OBBI', 'OKBK', 'OKAJ', 'OKAS', 'ORMM', 'ORTL'],
    ilsOverrides: {
      OEDR: {
        '34R': { ident: 'DHA', freqMhz: 109.50, glideslopeDeg: 3.0, papi: true },
        '16L': { ident: 'DHB', freqMhz: 110.30, glideslopeDeg: 3.0, papi: true },
        '34L': { ident: 'DHC', freqMhz: 111.10, glideslopeDeg: 3.0, papi: true },
      },
      OEDF: {
        '34R': { ident: 'KFIA', freqMhz: 110.50, glideslopeDeg: 3.0, papi: true },
        '16L': { ident: 'KFIB', freqMhz: 109.90, glideslopeDeg: 3.0, papi: true },
        '34L': { ident: 'KFIC', freqMhz: 111.30, glideslopeDeg: 3.0, papi: true },
      },
      OEJB: {
        '35': { ident: 'JUB', freqMhz: 109.70, glideslopeDeg: 3.0, papi: true },
        '17': { ident: 'JUA', freqMhz: 110.10, glideslopeDeg: 3.0, papi: true },
      },
      OEKK: {
        '34': { ident: 'KMC', freqMhz: 109.30, glideslopeDeg: 3.0, papi: true },
        '16': { ident: 'KMA', freqMhz: 110.70, glideslopeDeg: 3.0, papi: true },
      },
      OBBI: {
        '30R': { ident: 'BAH', freqMhz: 109.50, glideslopeDeg: 3.0, papi: true },
        '12L': { ident: 'BHR', freqMhz: 110.90, glideslopeDeg: 3.0, papi: true },
      },
      OKBK: {
        '33R': { ident: 'KWI', freqMhz: 110.10, glideslopeDeg: 3.0, papi: true },
        '15L': { ident: 'KWA', freqMhz: 109.50, glideslopeDeg: 3.0, papi: true },
      },
      ORMM: {
        '32': { ident: 'BSR', freqMhz: 109.90, glideslopeDeg: 3.0, papi: true },
        '14': { ident: 'BSA', freqMhz: 110.50, glideslopeDeg: 3.0, papi: true },
      },
    },
    carriers: [
      {
        icao: 'CV61',
        name: 'USS Ranger (CV-61) — Task Force Zulu',
        lat: 28.42,
        lon: 49.38,
        headingDeg: 330,
        lengthM: 315,
        widthM: 52,
        elevationM: 20,
        faction: 'coalition',
      },
    ],
    targets: [
      // === Kuwait / Southern Iraq Frontline (Occupied Kuwait & Border) ===
      {
        id: 'tgt_mutla_c2',
        name: 'Mutla Ridge Command Bunker',
        category: 'command_bunker',
        faction: 'enemy',
        lat: 29.376,
        lon: 47.652,
        headingDeg: 35,
        radiusM: 380,
        samType: 'SA-8B',
        samRangeKm: 14,
        points: 1200,
        missionKinds: ['destroy', 'recon'],
        description: 'Hardened divisional C2 bunker overlooking Highway 80 at Mutla Ridge.',
      },
      {
        id: 'tgt_kuwait_sam_n',
        name: 'Jahra SA-2 Battery',
        category: 'sam_site',
        faction: 'enemy',
        lat: 29.342,
        lon: 47.715,
        headingDeg: 10,
        radiusM: 320,
        samType: 'SA-2',
        samRangeKm: 32,
        points: 1000,
        missionKinds: ['destroy', 'sead'],
        description: 'Fixed Fan Song radar and 6 SA-2 Guideline launchers guarding Kuwait City.',
      },
      {
        id: 'tgt_ahmadi_refinery',
        name: 'Mina Al-Ahmadi Oil Terminal',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 29.068,
        lon: 48.148,
        headingDeg: 90,
        radiusM: 480,
        samType: 'SA-13',
        samRangeKm: 9,
        points: 1400,
        missionKinds: ['destroy', 'recon'],
        description: 'Strategic coastal oil pumping manifold and storage tank farm.',
      },
      {
        id: 'tgt_bubiyan_ew',
        name: 'Bubiyan Island EW Radar',
        category: 'radar_site',
        faction: 'enemy',
        lat: 29.745,
        lon: 48.365,
        headingDeg: 140,
        radiusM: 280,
        samType: 'SA-8B',
        samRangeKm: 14,
        points: 950,
        missionKinds: ['destroy', 'sead', 'recon'],
        description: 'Long-range coastal early-warning radar scanning the Northern Gulf.',
      },
      {
        id: 'tgt_al_faw_radar',
        name: 'Al-Faw Peninsula Silkworm & Radar',
        category: 'radar_site',
        faction: 'enemy',
        lat: 29.928,
        lon: 48.512,
        headingDeg: 155,
        radiusM: 320,
        samType: 'SA-2',
        samRangeKm: 30,
        points: 1100,
        missionKinds: ['destroy', 'sead'],
        description: 'Coastal anti-ship missile radar complex threatening coalition fleet.',
      },
      {
        id: 'tgt_al_faw_oil',
        name: 'Al-Faw Pumping Station',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 29.974,
        lon: 48.472,
        headingDeg: 25,
        radiusM: 420,
        samType: 'SA-13',
        samRangeKm: 10,
        points: 1250,
        missionKinds: ['destroy'],
        description: 'Key oil export pumping facility at the tip of the Al-Faw peninsula.',
      },
      {
        id: 'tgt_umm_qasr_naval',
        name: 'Umm Qasr Naval Squadron',
        category: 'naval_vessel',
        faction: 'enemy',
        lat: 29.942,
        lon: 48.035,
        headingDeg: 165,
        radiusM: 260,
        samType: 'SA-N-4',
        samRangeKm: 12,
        points: 1300,
        missionKinds: ['destroy', 'recon'],
        description: 'Missile patrol boats and minelayer operating in Khor Abdallah channel.',
      },
      {
        id: 'tgt_safwan_depot',
        name: 'Safwan Armor & Ammo Depot',
        category: 'supply_depot',
        faction: 'enemy',
        lat: 30.108,
        lon: 47.718,
        headingDeg: 0,
        radiusM: 400,
        samType: 'SA-13',
        samRangeKm: 10,
        points: 1050,
        missionKinds: ['destroy', 'recon'],
        description: 'Forward Republican Guard ammunition and armored vehicle staging yard.',
      },
      {
        id: 'tgt_rumaila_oil',
        name: 'Rumaila North Power & Oil Plant',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 30.265,
        lon: 47.375,
        headingDeg: 45,
        radiusM: 450,
        samType: 'SA-8B',
        samRangeKm: 14,
        points: 1350,
        missionKinds: ['destroy'],
        description: 'Major gas-oil separation plant and turbine generator station.',
      },
      {
        id: 'tgt_zubayr_scud',
        name: 'Zubayr Mobile Scud Site',
        category: 'scud_site',
        faction: 'enemy',
        lat: 30.342,
        lon: 47.552,
        headingDeg: 195,
        radiusM: 320,
        samType: 'SA-13',
        samRangeKm: 10,
        points: 1600,
        missionKinds: ['destroy', 'recon'],
        description: 'Dispersed Al-Hussein (Scud-B) TEL launchers targeting Dhahran.',
      },
      {
        id: 'tgt_basra_sam_s',
        name: 'Basra South SA-10 Battery',
        category: 'sam_site',
        faction: 'enemy',
        lat: 30.435,
        lon: 47.785,
        headingDeg: 170,
        radiusM: 360,
        samType: 'SA-10',
        samRangeKm: 42,
        points: 1500,
        missionKinds: ['destroy', 'sead'],
        description: 'High-threat long-range SAM umbrella defending Basra and Shatt al-Arab.',
      },
      {
        id: 'tgt_basra_c2',
        name: 'Basra Southern Sector HQ',
        category: 'command_bunker',
        faction: 'enemy',
        lat: 30.528,
        lon: 47.768,
        headingDeg: 80,
        radiusM: 360,
        samType: 'SA-8B',
        samRangeKm: 14,
        points: 1450,
        missionKinds: ['destroy', 'recon'],
        description: 'Hardened III Corps regional air-defense and command headquarters.',
      },
      {
        id: 'tgt_basra_bridge',
        name: 'Shatt al-Arab Highway Bridge',
        category: 'bridge',
        faction: 'enemy',
        lat: 30.545,
        lon: 47.848,
        headingDeg: 62,
        radiusM: 280,
        samType: 'SA-13',
        samRangeKm: 9,
        points: 1200,
        missionKinds: ['destroy'],
        description: 'Key steel girder supply bridge across the Shatt al-Arab waterway.',
      },
      {
        id: 'tgt_basra_has',
        name: 'Basra Airbase HAS Complex',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 30.556,
        lon: 47.668,
        headingDeg: 320,
        radiusM: 420,
        samType: 'SA-8B',
        samRangeKm: 15,
        points: 1400,
        missionKinds: ['destroy', 'recon'],
        description: 'Hardened aircraft shelters housing MiG-23 and Mirage F-1 interceptors.',
      },
      {
        id: 'tgt_shaibah_has',
        name: 'Shaibah Airbase Dispersal',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 30.418,
        lon: 47.648,
        headingDeg: 310,
        radiusM: 400,
        samType: 'SA-2',
        samRangeKm: 28,
        points: 1300,
        missionKinds: ['destroy'],
        description: 'Military airfield shelters and aviation fuel depot southwest of Basra.',
      },
      {
        id: 'tgt_jalibah_scud',
        name: 'Jalibah Desert Scud Complex',
        category: 'scud_site',
        faction: 'enemy',
        lat: 30.512,
        lon: 46.548,
        headingDeg: 160,
        radiusM: 340,
        samType: 'SA-11',
        samRangeKm: 24,
        points: 1700,
        missionKinds: ['destroy', 'recon'],
        description: 'Fortified ballistic missile launch zone near Jalibah airfield.',
      },
      {
        id: 'tgt_tallil_has',
        name: 'Tallil Airbase (Ali AB) HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 30.928,
        lon: 46.086,
        headingDeg: 302,
        radiusM: 450,
        samType: 'SA-10',
        samRangeKm: 40,
        points: 1650,
        missionKinds: ['destroy', 'recon'],
        description: 'Major Iraqi Air Force interceptor base with MiG-29 and Su-27 shelters.',
      },
      {
        id: 'tgt_nasiriyah_bridge',
        name: 'Nasiriyah Euphrates Bridge',
        category: 'bridge',
        faction: 'enemy',
        lat: 31.032,
        lon: 46.258,
        headingDeg: 20,
        radiusM: 280,
        samType: 'SA-8B',
        samRangeKm: 13,
        points: 1300,
        missionKinds: ['destroy'],
        description: 'Primary Euphrates river crossing feeding southern front logistics.',
      },
      {
        id: 'tgt_al_jaber_has',
        name: 'Ahmad Al-Jaber Occupied HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 28.938,
        lon: 47.785,
        headingDeg: 305,
        radiusM: 400,
        samType: 'Hawk',
        samRangeKm: 26,
        points: 1350,
        missionKinds: ['destroy', 'recon'],
        description: 'Captured Kuwaiti airbase defended by redeployed SAM batteries.',
      },
      {
        id: 'tgt_salman_radar',
        name: 'Al-Salman Desert EW Radar',
        category: 'radar_site',
        faction: 'enemy',
        lat: 30.482,
        lon: 44.542, // clamped/filtered if outside box
        headingDeg: 180,
        radiusM: 280,
        samType: 'SA-8B',
        samRangeKm: 14,
        points: 1000,
        missionKinds: ['destroy', 'sead'],
        description: 'Western desert radar picket station.',
      },
      {
        id: 'tgt_khor_naval_2',
        name: 'Khor Al-Amaya Sea Platform',
        category: 'naval_vessel',
        faction: 'enemy',
        lat: 29.782,
        lon: 48.806,
        headingDeg: 135,
        radiusM: 260,
        samType: 'SA-N-5',
        samRangeKm: 8,
        points: 1150,
        missionKinds: ['destroy', 'recon'],
        description: 'Offshore oil terminal converted into radar observation and patrol post.',
      },
    ],
    coalitionCountries: ['SA', 'BH'],
    enemyCountries: ['IQ', 'KW'],
  },

  'iran-strike': {
    id: 'iran-strike',
    region: 'Strait of Hormuz — US Strike on Iran (500×490 km)',
    biome: 'desert',
    timeZone: 'Asia/Dubai',
    originLat: 26.85,
    originLon: 55.60,
    halfSizeX: 250000,
    halfSizeZ: 245000,
    gridX: 501,
    gridZ: 491,
    demZoom: 8,
    overviewZoom: 8,
    defaultAirport: 'OMAM',
    countries: ['AE', 'OM', 'IR'],
    coalitionCountries: ['AE', 'OM'],
    enemyCountries: ['IR'],
    coalitionIcaos: ['OMAM', 'OMDB', 'OMDW', 'OMSJ', 'OMAL', 'OMRK', 'OMFJ', 'OOKB', 'CVN72'],
    enemyIcaos: ['OIKB', 'OIKQ', 'OIBL', 'OIBK', 'OIZJ', 'OIKJ', 'OISL', 'OIBB'],
    priorityIcaos: ['OMAM', 'CVN72', 'OMDB', 'OMDW', 'OMRK', 'OOKB', 'OIKB', 'OIKQ', 'OIBL', 'OIBK'],
    ilsOverrides: {
      OMAM: {
        '31L': { ident: 'ADH', freqMhz: 109.70, glideslopeDeg: 3.0, papi: true },
        '13R': { ident: 'ADA', freqMhz: 110.30, glideslopeDeg: 3.0, papi: true },
      },
      OMDB: {
        '30R': { ident: 'IDB', freqMhz: 110.10, glideslopeDeg: 3.0, papi: true },
        '12L': { ident: 'IDBE', freqMhz: 110.90, glideslopeDeg: 3.0, papi: true },
      },
      OIKB: {
        '21R': { ident: 'BND', freqMhz: 109.90, glideslopeDeg: 3.0, papi: true },
      },
    },
    carriers: [
      {
        icao: 'CVN72',
        name: 'USS Abraham Lincoln (CVN-72) — CSG 3',
        lat: 25.55,
        lon: 56.95,
        headingDeg: 315,
        lengthM: 332,
        widthM: 56,
        elevationM: 22,
        faction: 'coalition',
      },
    ],
    targets: [
      {
        id: 'ir_bandar_abbas_has',
        name: 'Bandar Abbas IRIAF Airbase HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 27.218,
        lon: 56.378,
        headingDeg: 210,
        radiusM: 450,
        samType: 'SA-10',
        samRangeKm: 42,
        points: 1800,
        missionKinds: ['destroy', 'recon'],
        description: 'Hardened fighter shelters and UAV hangars at Bandar Abbas 9th Tactical Air Base.',
      },
      {
        id: 'ir_bandar_abbas_refinery',
        name: 'Bandar Abbas Oil Refinery',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 27.145,
        lon: 56.088,
        headingDeg: 45,
        radiusM: 500,
        samType: 'SA-8B',
        samRangeKm: 16,
        points: 1650,
        missionKinds: ['destroy'],
        description: 'Major Iranian strategic refinery and fuel storage complex west of Bandar Abbas.',
      },
      {
        id: 'ir_hormuz_s300',
        name: 'Hormuz Strait S-300 / Bavar-373 SAM',
        category: 'sam_site',
        faction: 'enemy',
        lat: 27.095,
        lon: 56.458,
        headingDeg: 180,
        radiusM: 360,
        samType: 'SA-10',
        samRangeKm: 46,
        points: 1750,
        missionKinds: ['destroy', 'sead'],
        description: 'Long-range strategic SAM umbrella denying airspace over the Strait of Hormuz.',
      },
      {
        id: 'ir_qeshm_radar',
        name: 'Qeshm Island Coastal Anti-Ship Radar',
        category: 'radar_site',
        faction: 'enemy',
        lat: 26.752,
        lon: 55.862,
        headingDeg: 160,
        radiusM: 300,
        samType: 'Hawk',
        samRangeKm: 28,
        points: 1300,
        missionKinds: ['destroy', 'sead', 'recon'],
        description: 'Coastal surveillance & anti-ship targeting radar overlooking shipping lanes.',
      },
      {
        id: 'ir_qeshm_missiles',
        name: 'Qeshm Underground Missile Site',
        category: 'scud_site',
        faction: 'enemy',
        lat: 26.868,
        lon: 55.985,
        headingDeg: 195,
        radiusM: 340,
        samType: 'SA-11',
        samRangeKm: 24,
        points: 1700,
        missionKinds: ['destroy', 'recon'],
        description: 'IRGC mobile ballistic & anti-ship cruise missile launch revetments.',
      },
      {
        id: 'ir_abu_musa_radar',
        name: 'Abu Musa Island Radar & Missile Post',
        category: 'radar_site',
        faction: 'enemy',
        lat: 25.875,
        lon: 55.028,
        headingDeg: 210,
        radiusM: 280,
        samType: 'SA-8B',
        samRangeKm: 15,
        points: 1200,
        missionKinds: ['destroy', 'sead'],
        description: 'Forward island radar picket and Silkworm/Noor coastal defense battery.',
      },
      {
        id: 'ir_bandar_lengeh_has',
        name: 'Bandar Lengeh IRGC Drone Base',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 26.536,
        lon: 54.825,
        headingDeg: 260,
        radiusM: 380,
        samType: 'SA-13',
        samRangeKm: 11,
        points: 1400,
        missionKinds: ['destroy', 'recon'],
        description: 'Shahed UAV launch hangars and coastal aviation dispersal pad.',
      },
      {
        id: 'ir_jask_naval',
        name: 'Jask IRGC Naval & Sub Support Base',
        category: 'naval_vessel',
        faction: 'enemy',
        lat: 25.635,
        lon: 57.755,
        headingDeg: 225,
        radiusM: 300,
        samType: 'SA-N-4',
        samRangeKm: 14,
        points: 1550,
        missionKinds: ['destroy', 'recon'],
        description: 'IRGC missile corvettes and fast-attack craft staging in the Gulf of Oman.',
      },
      {
        id: 'ir_hormuz_flotilla',
        name: 'Hormuz Fast-Attack Missile Flotilla',
        category: 'naval_vessel',
        faction: 'enemy',
        lat: 26.585,
        lon: 56.425,
        headingDeg: 240,
        radiusM: 260,
        samType: 'SA-N-5',
        samRangeKm: 9,
        points: 1350,
        missionKinds: ['destroy'],
        description: 'Armed IRGC patrol vessels threatening commercial shipping in the Strait.',
      },
      {
        id: 'ir_minab_c2',
        name: 'Minab IRGC Aerospace C2 Bunker',
        category: 'command_bunker',
        faction: 'enemy',
        lat: 27.142,
        lon: 57.082,
        headingDeg: 110,
        radiusM: 380,
        samType: 'SA-11',
        samRangeKm: 26,
        points: 1750,
        missionKinds: ['destroy', 'recon'],
        description: 'Reinforced regional air-defense command bunker inland east of Bandar Abbas.',
      },
      {
        id: 'ir_kish_sam',
        name: 'Kish Island SAM & Radar Battery',
        category: 'sam_site',
        faction: 'enemy',
        lat: 26.528,
        lon: 53.972,
        headingDeg: 185,
        radiusM: 320,
        samType: 'Hawk',
        samRangeKm: 28,
        points: 1300,
        missionKinds: ['destroy', 'sead'],
        description: 'Western Gulf island SAM battery protecting Iranian coastal shipping.',
      },
      {
        id: 'ir_lar_scud',
        name: 'Lar Valley Ballistic Missile Depot',
        category: 'scud_site',
        faction: 'enemy',
        lat: 27.665,
        lon: 54.382,
        headingDeg: 170,
        radiusM: 360,
        samType: 'SA-10',
        samRangeKm: 40,
        points: 1900,
        missionKinds: ['destroy', 'recon'],
        description: 'Mountain-valley medium-range ballistic missile launch and storage complex.',
      },
      {
        id: 'ir_sirik_depot',
        name: 'Sirik Coastal Ammo & UAV Depot',
        category: 'supply_depot',
        faction: 'enemy',
        lat: 26.518,
        lon: 57.115,
        headingDeg: 95,
        radiusM: 360,
        samType: 'SA-8B',
        samRangeKm: 15,
        points: 1250,
        missionKinds: ['destroy'],
        description: 'Coastal logistics and drone munition staging depot on the Makran coast.',
      },
    ],
  },

  'ukraine-deep-strike': {
    id: 'ukraine-deep-strike',
    region: 'Ukraine Defense — Deep Strike on Russian Refineries (530×490 km)',
    biome: 'temperate',
    timeZone: 'Europe/Kyiv',
    originLat: 50.15,
    originLon: 38.40,
    halfSizeX: 265000,
    halfSizeZ: 245000,
    gridX: 531,
    gridZ: 491,
    demZoom: 8,
    overviewZoom: 8,
    defaultAirport: 'UKHH',
    countries: ['UA', 'RU'],
    coalitionCountries: ['UA'],
    enemyCountries: ['RU'],
    coalitionIcaos: ['UKHH', 'UKHP', 'UKDD', 'UKBM', 'UKCM', 'UKDE'],
    enemyIcaos: ['UUOB', 'UUOO', 'UUOK', 'URRP', 'URRM', 'URRI', 'UUBP'],
    priorityIcaos: ['UKHH', 'UKHP', 'UKDD', 'UKBM', 'UUOB', 'UUOO', 'UUOK', 'URRP'],
    ilsOverrides: {
      UKHH: {
        '25': { ident: 'HRK', freqMhz: 109.50, glideslopeDeg: 3.0, papi: true },
        '07': { ident: 'HRA', freqMhz: 110.30, glideslopeDeg: 3.0, papi: true },
      },
      UKDD: {
        '26': { ident: 'DNK', freqMhz: 109.90, glideslopeDeg: 3.0, papi: true },
        '08': { ident: 'DNA', freqMhz: 110.50, glideslopeDeg: 3.0, papi: true },
      },
      UKHP: {
        '31': { ident: 'PLV', freqMhz: 110.10, glideslopeDeg: 3.0, papi: true },
      },
    },
    carriers: [],
    targets: [
      {
        id: 'ru_novoshakhtinsk_ref',
        name: 'Novoshakhtinsk Oil Refinery',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 47.848,
        lon: 39.852,
        headingDeg: 20,
        radiusM: 520,
        samType: 'SA-10',
        samRangeKm: 42,
        points: 2000,
        missionKinds: ['destroy'],
        description: 'Major Russian rear-area oil refinery supplying Southern Military District fuel.',
      },
      {
        id: 'ru_kamensk_fuel',
        name: 'Kamensk-Shakhtinsky Fuel Terminal',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 48.368,
        lon: 40.285,
        headingDeg: 75,
        radiusM: 460,
        samType: 'SA-11',
        samRangeKm: 28,
        points: 1750,
        missionKinds: ['destroy', 'recon'],
        description: 'Strategic state-reserve petroleum tank farm near the Donets corridor.',
      },
      {
        id: 'ru_liski_refinery',
        name: 'Liski Strategic Oil Depot',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 50.985,
        lon: 39.515,
        headingDeg: 10,
        radiusM: 450,
        samType: 'SA-8B',
        samRangeKm: 16,
        points: 1650,
        missionKinds: ['destroy'],
        description: 'Voronezh Oblast rail-fed fuel depot and pumping station.',
      },
      {
        id: 'ru_prokhorovka_oil',
        name: 'Stary Oskol Petroleum Complex',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 51.312,
        lon: 37.845,
        headingDeg: 135,
        radiusM: 440,
        samType: 'SA-11',
        samRangeKm: 26,
        points: 1700,
        missionKinds: ['destroy', 'recon'],
        description: 'High-capacity fuel and lubricant hub feeding Belgorod front logistics.',
      },
      {
        id: 'ru_belgorod_s400',
        name: 'Belgorod S-400 Air Defense Battery',
        category: 'sam_site',
        faction: 'enemy',
        lat: 50.642,
        lon: 36.685,
        headingDeg: 245,
        radiusM: 360,
        samType: 'SA-10',
        samRangeKm: 45,
        points: 1600,
        missionKinds: ['destroy', 'sead'],
        description: 'Forward S-400 Triumph SAM battery guarding the Belgorod-Kharkiv axis.',
      },
      {
        id: 'ru_millerovo_has',
        name: 'Millerovo Airbase HAS Complex',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 48.952,
        lon: 40.298,
        headingDeg: 270,
        radiusM: 460,
        samType: 'SA-10',
        samRangeKm: 40,
        points: 1850,
        missionKinds: ['destroy', 'recon'],
        description: 'Key Russian Aerospace Forces base hosting Su-30SM and Su-34 strike squadrons.',
      },
      {
        id: 'ru_voronezh_has',
        name: 'Voronezh Baltimor Airbase',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 51.618,
        lon: 39.148,
        headingDeg: 285,
        radiusM: 460,
        samType: 'SA-10',
        samRangeKm: 42,
        points: 1900,
        missionKinds: ['destroy', 'recon'],
        description: 'Major bomber airbase with hardened shelters and glide-bomb munitions.',
      },
      {
        id: 'ru_valuyki_depot',
        name: 'Valuyki Rail & Munitions Depot',
        category: 'supply_depot',
        faction: 'enemy',
        lat: 50.212,
        lon: 38.095,
        headingDeg: 40,
        radiusM: 420,
        samType: 'SA-8B',
        samRangeKm: 15,
        points: 1400,
        missionKinds: ['destroy'],
        description: 'Forward logistics railhead and artillery ammunition storage yard.',
      },
      {
        id: 'ru_rossosh_c2',
        name: 'Rossosh Sector C2 & Radar HQ',
        category: 'command_bunker',
        faction: 'enemy',
        lat: 50.195,
        lon: 39.568,
        headingDeg: 260,
        radiusM: 380,
        samType: 'SA-11',
        samRangeKm: 26,
        points: 1650,
        missionKinds: ['destroy', 'recon'],
        description: 'Hardened air-defense command bunker coordinating eastern rear sector.',
      },
      {
        id: 'ru_kursk_radar',
        name: 'Kursk Khalino EW Radar Station',
        category: 'radar_site',
        faction: 'enemy',
        lat: 51.748,
        lon: 36.288,
        headingDeg: 220,
        radiusM: 320,
        samType: 'SA-8B',
        samRangeKm: 16,
        points: 1350,
        missionKinds: ['destroy', 'sead'],
        description: 'Long-range Nebo-M early-warning radar scanning Ukrainian airspace.',
      },
      {
        id: 'ru_don_bridge',
        name: 'Pavlovsk Don River Rail Bridge',
        category: 'bridge',
        faction: 'enemy',
        lat: 50.462,
        lon: 40.102,
        headingDeg: 85,
        radiusM: 280,
        samType: 'SA-13',
        samRangeKm: 10,
        points: 1450,
        missionKinds: ['destroy'],
        description: 'Critical steel bridge carrying fuel trains across the Don River.',
      },
      {
        id: 'ru_iskander_site',
        name: 'Shebekino Iskander Launch Complex',
        category: 'scud_site',
        faction: 'enemy',
        lat: 50.445,
        lon: 37.162,
        headingDeg: 235,
        radiusM: 340,
        samType: 'SA-11',
        samRangeKm: 24,
        points: 1800,
        missionKinds: ['destroy', 'recon'],
        description: 'Dispersed Iskander-M tactical ballistic missile launch site.',
      },
    ],
  },

  'central-europe': {
    id: 'central-europe',
    region: 'Central Europe — Fulda Gap (440×370 km)',
    biome: 'temperate',
    timeZone: 'Europe/Berlin',
    originLat: 50.45,
    originLon: 10.60,
    halfSizeX: 220000,
    halfSizeZ: 185000,
    gridX: 441,
    gridZ: 371,
    demZoom: 8,
    overviewZoom: 8,
    defaultAirport: 'ETAR',
    countries: ['DE', 'CZ'],
    coalitionCountries: ['DE'],
    enemyCountries: ['CZ'],
    coalitionIcaos: ['ETAR', 'EDDF', 'EDDN', 'EDDS', 'ETAD', 'ETNG'],
    enemyIcaos: ['EDDE', 'EDDP', 'EDDC', 'LKKV', 'LKPR'],
    priorityIcaos: ['ETAR', 'EDDF', 'EDDN', 'EDDE', 'EDDP', 'EDDC'],
    ilsOverrides: {
      ETAR: {
        '26': { ident: 'RMS', freqMhz: 109.70, glideslopeDeg: 3.0, papi: true },
        '08': { ident: 'RMA', freqMhz: 110.30, glideslopeDeg: 3.0, papi: true },
      },
      EDDF: {
        '25C': { ident: 'IFCW', freqMhz: 111.55, glideslopeDeg: 3.0, papi: true },
      },
    },
    carriers: [],
    targets: [
      {
        id: 'ce_erfurt_sam',
        name: 'Erfurt SA-10 SAM Umbrella',
        category: 'sam_site',
        faction: 'enemy',
        lat: 50.982,
        lon: 11.028,
        headingDeg: 270,
        radiusM: 360,
        samType: 'SA-10',
        samRangeKm: 40,
        points: 1500,
        missionKinds: ['destroy', 'sead'],
        description: 'Long-range SAM battery covering the Fulda Gap approach.',
      },
      {
        id: 'ce_leipzig_has',
        name: 'Leipzig Forward Airbase HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 51.425,
        lon: 12.238,
        headingDeg: 265,
        radiusM: 440,
        samType: 'SA-8B',
        samRangeKm: 15,
        points: 1650,
        missionKinds: ['destroy', 'recon'],
        description: 'Hardened shelters housing MiG-29 Fulcrum interceptors.',
      },
      {
        id: 'ce_leuna_refinery',
        name: 'Leuna Chemical & Fuel Works',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 51.318,
        lon: 12.012,
        headingDeg: 15,
        radiusM: 480,
        samType: 'SA-11',
        samRangeKm: 26,
        points: 1700,
        missionKinds: ['destroy'],
        description: 'Primary Warsaw Pact synthetic fuel and refinery complex.',
      },
      {
        id: 'ce_eisenach_depot',
        name: 'Eisenach Tank & Ammo Depot',
        category: 'supply_depot',
        faction: 'enemy',
        lat: 50.975,
        lon: 10.325,
        headingDeg: 255,
        radiusM: 380,
        samType: 'SA-13',
        samRangeKm: 10,
        points: 1350,
        missionKinds: ['destroy', 'recon'],
        description: 'Forward armored division staging yard east of the Fulda Gap.',
      },
      {
        id: 'ce_jena_c2',
        name: 'Jena Underground Sector HQ',
        category: 'command_bunker',
        faction: 'enemy',
        lat: 50.928,
        lon: 11.588,
        headingDeg: 280,
        radiusM: 360,
        samType: 'SA-8B',
        samRangeKm: 14,
        points: 1550,
        missionKinds: ['destroy', 'recon'],
        description: 'Hardened command bunker directing central front air defenses.',
      },
      {
        id: 'ce_saale_bridge',
        name: 'Saale Valley Highway Bridge',
        category: 'bridge',
        faction: 'enemy',
        lat: 50.875,
        lon: 11.605,
        headingDeg: 95,
        radiusM: 280,
        samType: 'SA-13',
        samRangeKm: 9,
        points: 1300,
        missionKinds: ['destroy'],
        description: 'Key Autobahn crossing feeding armored columns toward Fulda.',
      },
      {
        id: 'ce_brocken_radar',
        name: 'Harz Mountain EW Radar',
        category: 'radar_site',
        faction: 'enemy',
        lat: 51.798,
        lon: 10.618,
        headingDeg: 260,
        radiusM: 300,
        samType: 'SA-2',
        samRangeKm: 32,
        points: 1400,
        missionKinds: ['destroy', 'sead'],
        description: 'High-altitude summit radar site overlooking West German airspace.',
      },
    ],
  },

  'nato-east-front': {
    id: 'nato-east-front',
    region: 'NATO East Front — CZ & PL Defense vs RU/SK/HU (510×470 km)',
    biome: 'temperate',
    timeZone: 'Europe/Prague',
    originLat: 49.05,
    originLon: 18.45,
    halfSizeX: 255000,
    halfSizeZ: 235000,
    gridX: 511,
    gridZ: 471,
    demZoom: 8,
    overviewZoom: 8,
    defaultAirport: 'LKMT',
    countries: ['CZ', 'PL', 'SK', 'HU'],
    coalitionCountries: ['CZ', 'PL'],
    enemyCountries: ['SK', 'HU'],
    coalitionIcaos: ['LKMT', 'LKTB', 'LKNA', 'LKPD', 'LKCV', 'EPKK', 'EPKT', 'EPRZ', 'LKKU'],
    enemyIcaos: ['LZIB', 'LZSL', 'LZMC', 'LZPP', 'LZTT', 'LZKZ', 'LHBP', 'LHKE', 'LHPA', 'LHPR'],
    priorityIcaos: ['LKMT', 'LKTB', 'LKNA', 'LKCV', 'EPKK', 'EPKT', 'EPRZ', 'LZSL', 'LZMC', 'LZIB', 'LHKE'],
    ilsOverrides: {
      LKMT: {
        '22': { ident: 'OSV', freqMhz: 110.95, glideslopeDeg: 3.0, papi: true },
      },
      LKTB: {
        '27': { ident: 'BO', freqMhz: 111.50, glideslopeDeg: 3.0, papi: true },
        '28': { ident: 'BO', freqMhz: 111.50, glideslopeDeg: 3.0, papi: true },
      },
      LKNA: {
        '30': { ident: 'NA', freqMhz: 110.50, glideslopeDeg: 3.0, papi: true },
      },
      LKCV: {
        '13': { ident: 'CL', freqMhz: 108.90, glideslopeDeg: 3.0, papi: true },
      },
      EPKK: {
        '25': { ident: 'KRW', freqMhz: 110.30, glideslopeDeg: 3.0, papi: true },
      },
      EPKT: {
        '27': { ident: 'KTW', freqMhz: 109.90, glideslopeDeg: 3.0, papi: true },
      },
    },
    carriers: [],
    targets: [
      {
        id: 'ne_sliac_has',
        name: 'Sliač Airbase Forward Russian HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 48.638,
        lon: 19.134,
        headingDeg: 360,
        radiusM: 440,
        samType: 'SA-10',
        samRangeKm: 42,
        points: 1850,
        missionKinds: ['destroy', 'recon'],
        description: 'Central Slovak airbase hosting forward-deployed Russian Su-34 & Su-35 squadrons.',
      },
      {
        id: 'ne_malacky_has',
        name: 'Malacky-Kuchyňa Airbase HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 48.403,
        lon: 17.118,
        headingDeg: 20,
        radiusM: 420,
        samType: 'SA-11',
        samRangeKm: 28,
        points: 1750,
        missionKinds: ['destroy', 'recon'],
        description: 'Western Slovak tactical airbase just 55 km from Brno and South Moravia.',
      },
      {
        id: 'ne_slovnaft_ref',
        name: 'Bratislava Slovnaft Oil Refinery',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 48.128,
        lon: 17.185,
        headingDeg: 45,
        radiusM: 520,
        samType: 'SA-10',
        samRangeKm: 40,
        points: 1950,
        missionKinds: ['destroy'],
        description: 'Key Danube fuel refinery supplying advancing armored columns along the Morava river.',
      },
      {
        id: 'ne_zilina_iskander',
        name: 'Žilina Iskander-M Launch Complex',
        category: 'scud_site',
        faction: 'enemy',
        lat: 49.218,
        lon: 18.615,
        headingDeg: 325,
        radiusM: 340,
        samType: 'SA-11',
        samRangeKm: 26,
        points: 1900,
        missionKinds: ['destroy', 'recon'],
        description: 'Mobile ballistic missile site in northern Slovakia targeting Ostrava and Kraków.',
      },
      {
        id: 'ne_poprad_s400',
        name: 'Tatry / Poprad S-400 SAM Umbrella',
        category: 'sam_site',
        faction: 'enemy',
        lat: 49.075,
        lon: 20.245,
        headingDeg: 345,
        radiusM: 360,
        samType: 'SA-10',
        samRangeKm: 46,
        points: 1750,
        missionKinds: ['destroy', 'sead'],
        description: 'High-altitude Carpathian S-400 battery denying NATO airspace over southern Poland.',
      },
      {
        id: 'ne_trencin_bridge',
        name: 'Trenčín Váh River Rail & Highway Bridge',
        category: 'bridge',
        faction: 'enemy',
        lat: 48.898,
        lon: 18.032,
        headingDeg: 55,
        radiusM: 280,
        samType: 'SA-8B',
        samRangeKm: 15,
        points: 1450,
        missionKinds: ['destroy'],
        description: 'Main Váh valley crossing feeding logistics toward the Moravian border passes.',
      },
      {
        id: 'ne_trnava_c2',
        name: 'Trnava Joint Forward C2 Bunker',
        category: 'command_bunker',
        faction: 'enemy',
        lat: 48.382,
        lon: 17.595,
        headingDeg: 300,
        radiusM: 380,
        samType: 'SA-8B',
        samRangeKm: 16,
        points: 1650,
        missionKinds: ['destroy', 'recon'],
        description: 'Hardened command bunker directing western Slovak & Moravian front operations.',
      },
      {
        id: 'ne_papa_depot',
        name: 'Pápa Airbase Strategic Ammo & Armor Depot',
        category: 'supply_depot',
        faction: 'enemy',
        lat: 47.362,
        lon: 17.502,
        headingDeg: 340,
        radiusM: 440,
        samType: 'SA-11',
        samRangeKm: 26,
        points: 1600,
        missionKinds: ['destroy'],
        description: 'Hungarian airlift logistics hub repurposed as Russian-aligned munitions staging yard.',
      },
      {
        id: 'ne_gyor_bridge',
        name: 'Győr / Komárno Danube Rail Bridge',
        category: 'bridge',
        faction: 'enemy',
        lat: 47.752,
        lon: 18.128,
        headingDeg: 15,
        radiusM: 300,
        samType: 'SA-13',
        samRangeKm: 11,
        points: 1500,
        missionKinds: ['destroy'],
        description: 'Critical Danube railway bridge linking Hungarian supply lines into Slovakia.',
      },
      {
        id: 'ne_szazhalombatta_ref',
        name: 'Danube Oil Refinery (Százhalombatta)',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 47.335,
        lon: 18.925,
        headingDeg: 90,
        radiusM: 520,
        samType: 'SA-10',
        samRangeKm: 42,
        points: 2000,
        missionKinds: ['destroy'],
        description: 'Largest petroleum refinery south of Budapest fueling the central front.',
      },
      {
        id: 'ne_kosice_radar',
        name: 'Prešov / Košice Long-Range EW Radar',
        category: 'radar_site',
        faction: 'enemy',
        lat: 48.995,
        lon: 21.318,
        headingDeg: 330,
        radiusM: 320,
        samType: 'SA-8B',
        samRangeKm: 16,
        points: 1400,
        missionKinds: ['destroy', 'sead'],
        description: 'Eastern Carpathian early-warning radar monitoring Rzeszów NATO air corridor.',
      },
      {
        id: 'ne_banska_depot',
        name: 'Zvolen Armored Column Staging Yard',
        category: 'supply_depot',
        faction: 'enemy',
        lat: 48.575,
        lon: 19.128,
        headingDeg: 290,
        radiusM: 400,
        samType: 'SA-13',
        samRangeKm: 10,
        points: 1450,
        missionKinds: ['destroy', 'recon'],
        description: 'Railhead and mechanized brigade staging area in central Slovakia.',
      },
    ],
  },

  'taiwan-defense': {
    id: 'taiwan-defense',
    region: 'Taiwan Defense — South & East Coast vs PLA Invasion (420×490 km)',
    biome: 'temperate',
    timeZone: 'Asia/Taipei',
    originLat: 23.65,
    originLon: 120.95,
    halfSizeX: 210000,
    halfSizeZ: 245000,
    gridX: 421,
    gridZ: 491,
    demZoom: 8,
    overviewZoom: 8,
    defaultAirport: 'RCYU',
    countries: ['TW'],
    coalitionCountries: ['TW'],
    enemyCountries: [],
    coalitionIcaos: ['RCYU', 'RCFN', 'RCKH', 'RCNN', 'RCSQ', 'RCMQ', 'RCKU', 'CVN76'],
    enemyIcaos: ['RCTP', 'RCSS', 'RCPO', 'RCGM', 'RCQC'],
    priorityIcaos: ['RCYU', 'CVN76', 'RCFN', 'RCNN', 'RCKH', 'RCSQ', 'RCMQ', 'RCTP', 'RCSS', 'RCPO'],
    ilsOverrides: {
      RCYU: {
        '21': { ident: 'HLN', freqMhz: 109.90, glideslopeDeg: 3.0, papi: true },
        '03': { ident: 'HLA', freqMhz: 110.50, glideslopeDeg: 3.0, papi: true },
      },
      RCNN: {
        '36R': { ident: 'TNN', freqMhz: 110.30, glideslopeDeg: 3.0, papi: true },
      },
      RCKH: {
        '27': { ident: 'KHH', freqMhz: 109.50, glideslopeDeg: 3.0, papi: true },
        '09': { ident: 'KHA', freqMhz: 110.10, glideslopeDeg: 3.0, papi: true },
      },
      RCFN: {
        '22': { ident: 'TTT', freqMhz: 109.70, glideslopeDeg: 3.0, papi: true },
      },
    },
    carriers: [
      {
        icao: 'CVN76',
        name: 'USS Ronald Reagan (CVN-76) — 7th Fleet',
        lat: 23.62,
        lon: 122.42,
        headingDeg: 15,
        lengthM: 333,
        widthM: 58,
        elevationM: 22,
        faction: 'coalition',
      },
    ],
    targets: [
      {
        id: 'tw_taoyuan_beachhead',
        name: 'Taoyuan Occupied Airhead & Supply Depot',
        category: 'supply_depot',
        faction: 'enemy',
        lat: 25.078,
        lon: 121.232,
        headingDeg: 185,
        radiusM: 480,
        samType: 'SA-10',
        samRangeKm: 42,
        points: 1950,
        missionKinds: ['destroy', 'recon'],
        description: 'Captured Taoyuan International Airport serving as primary PLA airlift & armor beachhead.',
      },
      {
        id: 'tw_songshan_has',
        name: 'Taipei Songshan Occupied Airbase HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 25.069,
        lon: 121.552,
        headingDeg: 280,
        radiusM: 440,
        samType: 'SA-11',
        samRangeKm: 28,
        points: 1800,
        missionKinds: ['destroy', 'recon'],
        description: 'Forward helicopter & strike-fighter staging base inside occupied Taipei basin.',
      },
      {
        id: 'tw_hsinchu_has',
        name: 'Hsinchu Occupied Fighter Base HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 24.818,
        lon: 120.938,
        headingDeg: 230,
        radiusM: 450,
        samType: 'SA-10',
        samRangeKm: 40,
        points: 1850,
        missionKinds: ['destroy', 'recon'],
        description: 'Captured ROCAF base now hosting forward PLA J-16 & J-20 interceptors.',
      },
      {
        id: 'tw_yangmingshan_hq9',
        name: 'Yangmingshan HQ-9 Long-Range SAM',
        category: 'sam_site',
        faction: 'enemy',
        lat: 25.175,
        lon: 121.545,
        headingDeg: 190,
        radiusM: 360,
        samType: 'SA-10',
        samRangeKm: 46,
        points: 1750,
        missionKinds: ['destroy', 'sead'],
        description: 'High-elevation HQ-9 (S-300 class) battery dominating Northern Taiwan airspace.',
      },
      {
        id: 'tw_keelung_fleet',
        name: 'Keelung Harbor PLA Amphibious Flotilla',
        category: 'naval_vessel',
        faction: 'enemy',
        lat: 25.195,
        lon: 121.758,
        headingDeg: 210,
        radiusM: 300,
        samType: 'SA-N-6',
        samRangeKm: 36,
        points: 2000,
        missionKinds: ['destroy', 'recon'],
        description: 'Type 075 LHD amphibious assault group and Type 052D destroyer escort off Keelung.',
      },
      {
        id: 'tw_tamsui_fleet',
        name: 'Tamsui Strait Landing Force',
        category: 'naval_vessel',
        faction: 'enemy',
        lat: 25.215,
        lon: 121.355,
        headingDeg: 145,
        radiusM: 280,
        samType: 'SA-N-4',
        samRangeKm: 16,
        points: 1700,
        missionKinds: ['destroy'],
        description: 'PLA amphibious landing ships unloading mechanized reinforcements at Tamsui estuary.',
      },
      {
        id: 'tw_linkou_c2',
        name: 'Linkou Plateau PLA Invasion HQ Bunker',
        category: 'command_bunker',
        faction: 'enemy',
        lat: 25.085,
        lon: 121.378,
        headingDeg: 170,
        radiusM: 380,
        samType: 'SA-11',
        samRangeKm: 26,
        points: 1900,
        missionKinds: ['destroy', 'recon'],
        description: 'Forward Eastern Theater Command bunker coordinating the push south toward Taichung.',
      },
      {
        id: 'tw_taoyuan_refinery',
        name: 'Taoyuan Captured Fuel & Refinery Hub',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 25.035,
        lon: 121.305,
        headingDeg: 60,
        radiusM: 480,
        samType: 'SA-8B',
        samRangeKm: 16,
        points: 1650,
        missionKinds: ['destroy'],
        description: 'Captured petroleum refinery fueling PLA mechanized units advancing down Highway 1.',
      },
      {
        id: 'tw_yilan_missile',
        name: 'Yilan East-Flank DF-16 & SAM Complex',
        category: 'scud_site',
        faction: 'enemy',
        lat: 24.758,
        lon: 121.755,
        headingDeg: 180,
        radiusM: 340,
        samType: 'SA-11',
        samRangeKm: 28,
        points: 1850,
        missionKinds: ['destroy', 'recon'],
        description: 'PLA east-coast lodgment firing anti-ship & ballistic missiles toward Hualien and 7th Fleet.',
      },
      {
        id: 'tw_miaoli_radar',
        name: 'Miaoli Coastal EW Radar & HQ-17',
        category: 'radar_site',
        faction: 'enemy',
        lat: 24.565,
        lon: 120.785,
        headingDeg: 200,
        radiusM: 320,
        samType: 'SA-8B',
        samRangeKm: 16,
        points: 1450,
        missionKinds: ['destroy', 'sead'],
        description: 'Forward mobile surveillance radar tracking ROCAF sorties from Tainan & Taichung.',
      },
      {
        id: 'tw_guandu_bridge',
        name: 'Tamsui / Guandu Strategic Highway Bridge',
        category: 'bridge',
        faction: 'enemy',
        lat: 25.125,
        lon: 121.456,
        headingDeg: 110,
        radiusM: 280,
        samType: 'SA-13',
        samRangeKm: 10,
        points: 1500,
        missionKinds: ['destroy'],
        description: 'Key steel arch bridge linking the Tamsui landing zone to occupied Taipei.',
      },
      {
        id: 'tw_penghu_outpost',
        name: 'Penghu Strait PLA Naval & Radar Post',
        category: 'naval_vessel',
        faction: 'enemy',
        lat: 23.565,
        lon: 119.525,
        headingDeg: 115,
        radiusM: 280,
        samType: 'SA-N-4',
        samRangeKm: 16,
        points: 1650,
        missionKinds: ['destroy', 'recon'],
        description: 'Captured Penghu anchorage hosting PLA missile frigates blocking the Taiwan Strait.',
      },
    ],
  },

  libya: {
    id: 'libya',
    region: 'Libya — Gulf of Sidra / El Dorado Canyon (680×430 km)',
    biome: 'desert',
    timeZone: 'Africa/Tripoli',
    originLat: 32.15,
    originLon: 16.35,
    halfSizeX: 340000,
    halfSizeZ: 215000,
    gridX: 545,
    gridZ: 431,
    demZoom: 8,
    overviewZoom: 8,
    defaultAirport: 'CV60',
    countries: ['LY'],
    coalitionCountries: [],
    enemyCountries: ['LY'],
    coalitionIcaos: ['CV60', 'CV66'],
    enemyIcaos: ['HLLM', 'HLLT', 'HLMS', 'HLGD', 'HLLB'],
    priorityIcaos: ['CV60', 'CV66', 'HLLM', 'HLLT', 'HLMS', 'HLGD', 'HLLB'],
    ilsOverrides: {},
    carriers: [
      {
        icao: 'CV60',
        name: 'USS Saratoga (CV-60) — Gulf of Sidra West',
        lat: 33.35,
        lon: 14.35,
        headingDeg: 285,
        lengthM: 324,
        widthM: 54,
        elevationM: 20,
        faction: 'coalition',
      },
      {
        icao: 'CV66',
        name: 'USS America (CV-66) — Gulf of Sidra East',
        lat: 33.10,
        lon: 18.45,
        headingDeg: 270,
        lengthM: 319,
        widthM: 54,
        elevationM: 20,
        faction: 'coalition',
      },
    ],
    targets: [
      {
        id: 'ly_bab_al_azizia',
        name: 'Bab al-Azizia Command Bunker (Tripoli)',
        category: 'command_bunker',
        faction: 'enemy',
        lat: 32.872,
        lon: 13.175,
        headingDeg: 180,
        radiusM: 420,
        samType: 'SA-8B',
        samRangeKm: 15,
        points: 1800,
        missionKinds: ['destroy', 'recon'],
        description: 'Fortified Tripoli central command compound and air-defense nerve center.',
      },
      {
        id: 'ly_mitiga_has',
        name: 'Mitiga (Okba Ben Nafi) Airbase HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 32.894,
        lon: 13.276,
        headingDeg: 105,
        radiusM: 450,
        samType: 'SA-2',
        samRangeKm: 32,
        points: 1650,
        missionKinds: ['destroy', 'recon'],
        description: 'Coastal Tripoli military airbase housing MiG-23 Flogger & Mirage F-1 interceptors.',
      },
      {
        id: 'ly_sirte_sa5',
        name: 'Sirte SA-5 Gammon "Line of Death" SAM',
        category: 'sam_site',
        faction: 'enemy',
        lat: 31.185,
        lon: 16.592,
        headingDeg: 0,
        radiusM: 380,
        samType: 'SA-5',
        samRangeKm: 46,
        points: 1900,
        missionKinds: ['destroy', 'sead'],
        description: 'Notorious long-range SA-5 SAM battery enforcing the Gulf of Sidra Line of Death.',
      },
      {
        id: 'ly_misrata_radar',
        name: 'Misrata Coastal EW Radar & SA-2',
        category: 'radar_site',
        faction: 'enemy',
        lat: 32.325,
        lon: 15.062,
        headingDeg: 25,
        radiusM: 320,
        samType: 'SA-2',
        samRangeKm: 30,
        points: 1350,
        missionKinds: ['destroy', 'sead'],
        description: 'Coastal early-warning radar tracking US 6th Fleet carrier launches.',
      },
      {
        id: 'ly_ras_lanuf_ref',
        name: 'Ras Lanuf Oil Refinery & Terminal',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 30.505,
        lon: 18.565,
        headingDeg: 40,
        radiusM: 520,
        samType: 'SA-8B',
        samRangeKm: 15,
        points: 1700,
        missionKinds: ['destroy'],
        description: 'Major Gulf of Sidra coastal oil refinery and export tank farm.',
      },
      {
        id: 'ly_brega_oil',
        name: 'Marsa El Brega Petroleum Complex',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 30.408,
        lon: 19.575,
        headingDeg: 15,
        radiusM: 480,
        samType: 'SA-13',
        samRangeKm: 10,
        points: 1550,
        missionKinds: ['destroy'],
        description: 'Eastern Gulf of Sidra liquefied gas and fuel storage facility.',
      },
      {
        id: 'ly_sidi_bilal_naval',
        name: 'Sidi Bilal Naval Commando Base',
        category: 'naval_vessel',
        faction: 'enemy',
        lat: 32.855,
        lon: 13.025,
        headingDeg: 350,
        radiusM: 280,
        samType: 'SA-N-4',
        samRangeKm: 14,
        points: 1500,
        missionKinds: ['destroy', 'recon'],
        description: 'Fast patrol craft and naval sabotage training harbor west of Tripoli.',
      },
      {
        id: 'ly_sidra_corvettes',
        name: 'Gulf of Sidra La Combattante Corvette Group',
        category: 'naval_vessel',
        faction: 'enemy',
        lat: 31.885,
        lon: 16.955,
        headingDeg: 330,
        radiusM: 280,
        samType: 'SA-N-5',
        samRangeKm: 10,
        points: 1600,
        missionKinds: ['destroy'],
        description: 'Libyan Nanuchka & Combattante II missile boats patrolling the Line of Death.',
      },
      {
        id: 'ly_gardabya_has',
        name: 'Gardabya (Sirte) Airbase HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 31.064,
        lon: 16.595,
        headingDeg: 360,
        radiusM: 440,
        samType: 'SA-11',
        samRangeKm: 26,
        points: 1650,
        missionKinds: ['destroy', 'recon'],
        description: 'Desert airbase south of Sirte hosting MiG-25 Foxbat and Su-22 squadrons.',
      },
      {
        id: 'ly_tarhuna_scud',
        name: 'Tarhuna Desert Scud Launch Site',
        category: 'scud_site',
        faction: 'enemy',
        lat: 32.435,
        lon: 13.635,
        headingDeg: 10,
        radiusM: 340,
        samType: 'SA-8B',
        samRangeKm: 14,
        points: 1750,
        missionKinds: ['destroy', 'recon'],
        description: 'Inland ballistic missile launch complex threatening Mediterranean shipping.',
      },
    ],
  },

  vietnam: {
    id: 'vietnam',
    region: 'Vietnam — Hanoi / Haiphong / Gulf of Tonkin (470×450 km)',
    biome: 'tropical',
    timeZone: 'Asia/Ho_Chi_Minh',
    originLat: 20.60,
    originLon: 106.10,
    halfSizeX: 235000,
    halfSizeZ: 225000,
    gridX: 471,
    gridZ: 451,
    demZoom: 8,
    overviewZoom: 8,
    defaultAirport: 'CVA64',
    countries: ['VN'],
    coalitionCountries: [],
    enemyCountries: ['VN'],
    coalitionIcaos: ['CVA64', 'CVA43'],
    enemyIcaos: ['VVNB', 'VVGL', 'VVCI', 'VVVH', 'VVVD'],
    priorityIcaos: ['CVA64', 'CVA43', 'VVNB', 'VVCI', 'VVGL', 'VVVH'],
    ilsOverrides: {},
    carriers: [
      {
        icao: 'CVA64',
        name: 'USS Constellation (CVA-64) — Yankee Station North',
        lat: 19.85,
        lon: 107.65,
        headingDeg: 340,
        lengthM: 326,
        widthM: 54,
        elevationM: 20,
        faction: 'coalition',
      },
      {
        icao: 'CVA43',
        name: 'USS Coral Sea (CVA-43) — Yankee Station South',
        lat: 19.05,
        lon: 107.15,
        headingDeg: 330,
        lengthM: 300,
        widthM: 52,
        elevationM: 20,
        faction: 'coalition',
      },
    ],
    targets: [
      {
        id: 'vn_paul_doumer_bridge',
        name: 'Paul Doumer (Long Bien) Bridge — Hanoi',
        category: 'bridge',
        faction: 'enemy',
        lat: 21.043,
        lon: 105.859,
        headingDeg: 75,
        radiusM: 300,
        samType: 'SA-2',
        samRangeKm: 34,
        points: 2000,
        missionKinds: ['destroy'],
        description: 'Iconic 1.6 km steel rail & road bridge spanning the Red River into downtown Hanoi.',
      },
      {
        id: 'vn_thanh_hoa_bridge',
        name: 'Thanh Hoa "Dragon’s Jaw" Bridge (Ham Rong)',
        category: 'bridge',
        faction: 'enemy',
        lat: 19.839,
        lon: 105.792,
        headingDeg: 25,
        radiusM: 300,
        samType: 'SA-2',
        samRangeKm: 30,
        points: 1950,
        missionKinds: ['destroy'],
        description: 'Heavily defended steel arch bridge over the Ma River — most famous bridge target of Vietnam.',
      },
      {
        id: 'vn_phuc_yen_has',
        name: 'Phuc Yen (Noi Bai) MiG Airbase HAS',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 21.221,
        lon: 105.807,
        headingDeg: 110,
        radiusM: 460,
        samType: 'SA-2',
        samRangeKm: 36,
        points: 1850,
        missionKinds: ['destroy', 'recon'],
        description: 'Primary NVAF interceptor base north of Hanoi launching MiG-21 & MiG-17 scrambles.',
      },
      {
        id: 'vn_kep_has',
        name: 'Kep Airbase Dispersal & Fuel Depot',
        category: 'airbase_has',
        faction: 'enemy',
        lat: 21.388,
        lon: 106.265,
        headingDeg: 60,
        radiusM: 420,
        samType: 'SA-2',
        samRangeKm: 30,
        points: 1650,
        missionKinds: ['destroy', 'recon'],
        description: 'Northeast valley MiG-17/MiG-21 base guarding the rail line from China.',
      },
      {
        id: 'vn_haiphong_pol',
        name: 'Haiphong POL Oil Storage Terminal',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 20.865,
        lon: 106.645,
        headingDeg: 90,
        radiusM: 500,
        samType: 'SA-2',
        samRangeKm: 32,
        points: 1850,
        missionKinds: ['destroy'],
        description: 'Main North Vietnamese petroleum tank farm supplying the entire Red River Delta.',
      },
      {
        id: 'vn_hanoi_sam_ring',
        name: 'Hanoi Central SA-2 Guideline Battery',
        category: 'sam_site',
        faction: 'enemy',
        lat: 21.005,
        lon: 105.745,
        headingDeg: 135,
        radiusM: 340,
        samType: 'SA-2',
        samRangeKm: 36,
        points: 1600,
        missionKinds: ['destroy', 'sead'],
        description: 'Dense Fan Song radar & 6-launcher SA-2 ring defending the Route Pack 6 corridor.',
      },
      {
        id: 'vn_haiphong_radar',
        name: 'Cat Bi / Haiphong Coastal EW Radar',
        category: 'radar_site',
        faction: 'enemy',
        lat: 20.818,
        lon: 106.725,
        headingDeg: 120,
        radiusM: 300,
        samType: 'SA-2',
        samRangeKm: 32,
        points: 1450,
        missionKinds: ['destroy', 'sead'],
        description: 'Coastal early-warning radar tracking Task Force 77 strikes inbound from Yankee Station.',
      },
      {
        id: 'vn_haiphong_boats',
        name: 'Haiphong Harbor Torpedo & Missile Boats',
        category: 'naval_vessel',
        faction: 'enemy',
        lat: 20.765,
        lon: 106.885,
        headingDeg: 140,
        radiusM: 280,
        samType: 'SA-N-5',
        samRangeKm: 9,
        points: 1500,
        missionKinds: ['destroy'],
        description: 'Fast P-4 torpedo boats and patrol craft operating in Haiphong harbor approaches.',
      },
      {
        id: 'vn_bac_mai_c2',
        name: 'Bach Mai Air Defense Command Bunker',
        category: 'command_bunker',
        faction: 'enemy',
        lat: 20.998,
        lon: 105.842,
        headingDeg: 90,
        radiusM: 380,
        samType: 'SA-2',
        samRangeKm: 34,
        points: 1800,
        missionKinds: ['destroy', 'recon'],
        description: 'Central Hanoi integrated air-defense GCI bunker directing MiGs and SAM batteries.',
      },
      {
        id: 'vn_vinh_depot',
        name: 'Vinh Rail Marshalling & Ammo Depot',
        category: 'supply_depot',
        faction: 'enemy',
        lat: 18.682,
        lon: 105.665,
        headingDeg: 165,
        radiusM: 420,
        samType: 'SA-13',
        samRangeKm: 10,
        points: 1400,
        missionKinds: ['destroy'],
        description: 'Southern Route Pack 1 railhead funneling munitions toward the Ho Chi Minh Trail.',
      },
      {
        id: 'vn_thai_nguyen_steel',
        name: 'Thai Nguyen Steel & Power Works',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 21.558,
        lon: 105.848,
        headingDeg: 35,
        radiusM: 480,
        samType: 'SA-2',
        samRangeKm: 30,
        points: 1750,
        missionKinds: ['destroy'],
        description: 'Strategic northern industrial power plant and metallurgy complex.',
      },
    ],
  },
  'balkans-1999': {
    id: 'balkans-1999',
    region: 'Srbsko & Balkán — Operation Allied Force 1999 (600×560 km)',
    biome: 'temperate',
    timeZone: 'Europe/Belgrade',
    originLat: 43.05,
    originLon: 19.10,
    halfSizeX: 300000, // ~15.4°E .. 22.8°E (Italy/Adriatic to Serbia/Niš)
    halfSizeZ: 280000, // ~40.5°N .. 45.6°N (Gioia del Colle/Brindisi to Novi Sad)
    gridX: 601,
    gridZ: 561,
    demZoom: 8,
    overviewZoom: 8,
    defaultAirport: 'LIBV',
    countries: ['IT', 'BA', 'HR', 'AL', 'MK', 'RS', 'ME', 'XK', 'HU', 'RO', 'BG'],
    coalitionIcaos: ['LIBV', 'CVN71', 'LIBA', 'LIBD', 'LIBR', 'LQTZ', 'LQSA', 'LATI', 'LWSK', 'LDDU', 'LDSP'],
    enemyIcaos: ['LYBT', 'LYBE', 'LYNI', 'LYPR', 'LYPG', 'LYTV', 'LYKV', 'LYUZ'],
    priorityIcaos: ['LIBV', 'CVN71', 'LIBA', 'LIBR', 'LQTZ', 'LQSA', 'LATI', 'LWSK', 'LYBT', 'LYBE', 'LYNI', 'LYPR', 'LYPG'],
    ilsOverrides: {
      LIBV: {
        '14L': { ident: 'GIO', freqMhz: 109.70, glideslopeDeg: 3.0, papi: true },
        '32R': { ident: 'GIC', freqMhz: 110.50, glideslopeDeg: 3.0, papi: true },
      },
      LIBA: {
        '11': { ident: 'AMD', freqMhz: 109.90, glideslopeDeg: 3.0, papi: true },
        '29': { ident: 'AMA', freqMhz: 111.10, glideslopeDeg: 3.0, papi: true },
      },
      LQTZ: {
        '09': { ident: 'TZL', freqMhz: 110.30, glideslopeDeg: 3.0, papi: true },
        '27': { ident: 'TZA', freqMhz: 109.50, glideslopeDeg: 3.0, papi: true },
      },
      LYBE: {
        '12': { ident: 'BEG', freqMhz: 110.70, glideslopeDeg: 3.0, papi: true },
        '30': { ident: 'BEO', freqMhz: 109.90, glideslopeDeg: 3.0, papi: true },
      },
    },
    carriers: [
      {
        icao: 'CVN71',
        name: 'USS Theodore Roosevelt (CVN-71) — Adriatic Sea',
        lat: 41.80,
        lon: 17.35,
        headingDeg: 320,
        lengthM: 333,
        widthM: 56,
        elevationM: 22,
        faction: 'coalition',
      },
    ],
    targets: [
      {
        id: 'sr_budjanovci_sa3',
        name: 'Buđanovci 250. brigáda PVO (SA-3 Neva)',
        category: 'sam_site',
        faction: 'enemy',
        lat: 44.892,
        lon: 19.895,
        headingDeg: 25,
        radiusM: 340,
        samType: 'SA-3',
        samRangeKm: 28,
        points: 1850,
        missionKinds: ['destroy', 'sead'],
        description: 'Legendární baterie 250. raketové brigády S-125 Neva u Buđanovců západně od Bělehradu.',
      },
      {
        id: 'sr_batajnica_ab',
        name: 'Letecká základna Batajnica (MiG-29 HAS)',
        category: 'hangar',
        faction: 'enemy',
        lat: 44.935,
        lon: 20.257,
        headingDeg: 120,
        radiusM: 460,
        samType: 'SA-6',
        samRangeKm: 24,
        points: 1900,
        missionKinds: ['destroy', 'recon'],
        description: 'Hlavní stíhací základna jugoslávského letectva s odolnými úkryty pro MiG-29.',
      },
      {
        id: 'sr_pancevo_refinery',
        name: 'Rafinérie Pančevo (NIS)',
        category: 'oil_refinery',
        faction: 'enemy',
        lat: 44.828,
        lon: 20.662,
        headingDeg: 60,
        radiusM: 520,
        samType: 'SA-8B',
        samRangeKm: 15,
        points: 1950,
        missionKinds: ['destroy'],
        description: 'Klíčový petrochemický a rafinérský komplex na břehu Dunaje východně od Bělehradu.',
      },
      {
        id: 'sr_novi_sad_bridge',
        name: 'Dunajský most Novi Sad (Most Slobode)',
        category: 'bridge',
        faction: 'enemy',
        lat: 45.233,
        lon: 19.849,
        headingDeg: 15,
        radiusM: 320,
        samType: 'SA-13',
        samRangeKm: 10,
        points: 1700,
        missionKinds: ['destroy'],
        description: 'Strategický silniční most přes Dunaj spojující Vojvodinu se středním Srbskem.',
      },
      {
        id: 'sr_strazevica_c2',
        name: 'Velitelský bunkr Straževica (Bělehrad)',
        category: 'command_bunker',
        faction: 'enemy',
        lat: 44.718,
        lon: 20.448,
        headingDeg: 0,
        radiusM: 380,
        samType: 'SA-6',
        samRangeKm: 24,
        points: 2100,
        missionKinds: ['destroy', 'recon'],
        description: 'Hluboký podzemní velitelský a komunikační uzel PVO jižně od Bělehradu.',
      },
      {
        id: 'sr_kragujevac_zastava',
        name: 'Zbrojovka Zastava & muniční sklad Kragujevac',
        category: 'ammo_depot',
        faction: 'enemy',
        lat: 44.005,
        lon: 20.905,
        headingDeg: 85,
        radiusM: 480,
        samType: 'SA-8B',
        samRangeKm: 14,
        points: 1650,
        missionKinds: ['destroy'],
        description: 'Průmyslový zbrojní závod a zásobovací sklad jugoslávské armády v Šumadiji.',
      },
      {
        id: 'sr_nis_radar_hub',
        name: 'PVO a radarový uzel Niš',
        category: 'radar_site',
        faction: 'enemy',
        lat: 43.337,
        lon: 21.854,
        headingDeg: 110,
        radiusM: 360,
        samType: 'SA-3',
        samRangeKm: 26,
        points: 1600,
        missionKinds: ['destroy', 'sead'],
        description: 'Jižní přehledový radar a velitelství 3. armády u letiště Niš.',
      },
      {
        id: 'sr_kopaonik_ew',
        name: 'Horský přehledový radar Kopaonik',
        category: 'radar_site',
        faction: 'enemy',
        lat: 43.268,
        lon: 20.822,
        headingDeg: 200,
        radiusM: 300,
        samType: 'SA-13',
        samRangeKm: 11,
        points: 1550,
        missionKinds: ['destroy', 'sead', 'recon'],
        description: 'Vysokohorská radarová stanice na vrcholu Kopaoniku (2 000 m) sledující koridory z Jadranu.',
      },
      {
        id: 'sr_slatina_hangars',
        name: 'Podzemní základna Slatina (Priština)',
        category: 'hangar',
        faction: 'enemy',
        lat: 42.572,
        lon: 21.036,
        headingDeg: 170,
        radiusM: 440,
        samType: 'SA-6',
        samRangeKm: 24,
        points: 1850,
        missionKinds: ['destroy', 'recon'],
        description: 'Odolný podzemní letecký komplex v masivu Goleš u Prištiny.',
      },
      {
        id: 'sr_ponikve_depot',
        name: 'Letecká základna a sklad paliv Ponikve (Užice)',
        category: 'ammo_depot',
        faction: 'enemy',
        lat: 43.898,
        lon: 19.698,
        headingDeg: 110,
        radiusM: 400,
        samType: 'SA-8B',
        samRangeKm: 14,
        points: 1500,
        missionKinds: ['destroy'],
        description: 'Západní předsunutá základna a podzemní zásobníky paliva v horách u Užice.',
      },
      {
        id: 'sr_podgorica_sam',
        name: 'PVO baterie Golubovci (Podgorica)',
        category: 'sam_site',
        faction: 'enemy',
        lat: 42.359,
        lon: 19.252,
        headingDeg: 225,
        radiusM: 350,
        samType: 'SA-6',
        samRangeKm: 24,
        points: 1550,
        missionKinds: ['destroy', 'sead'],
        description: 'Mobilní baterie 2K12 Kub chránící leteckou základnu Golubovci a přístup od Jadranu.',
      },
      {
        id: 'sr_bar_frigate',
        name: 'Fregata třídy Kotor u přístavu Bar',
        category: 'warship',
        faction: 'enemy',
        lat: 42.088,
        lon: 19.045,
        headingDeg: 295,
        radiusM: 280,
        samType: 'SA-N-4',
        samRangeKm: 14,
        points: 1650,
        missionKinds: ['destroy', 'recon'],
        description: 'Jugoslávská raketová fregata operující z námořní základny Bar v Černé Hoře.',
      },
    ],
  },
};

function parseArgs() {
  const idx = process.argv.indexOf('--theater');
  const theaterId = idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : 'persian-gulf';
  const cfg = THEATERS[theaterId];
  if (!cfg) {
    throw new Error(`Unknown theater "${theaterId}". Available: ${Object.keys(THEATERS).join(', ')}`);
  }
  return cfg;
}

async function fetchBuffer(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SimpleFightSim/0.1 (open-data-theater-builder)' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function mapConcurrent(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  const headers = parseCsvLine(lines[0]);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = cols[j] ?? '';
    }
    rows.push(obj);
  }
  return rows;
}

function latLonToTileFloat(lat, lon, z) {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return [x, y];
}

function tilePixelToLatLon(tx, ty, px, py, extent, z) {
  const n = 2 ** z;
  const lon = ((tx + px / extent) / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + py / extent)) / n)));
  const lat = (latRad * 180) / Math.PI;
  return [lat, lon];
}

function polygonArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(area) * 0.5;
}

function simplifyDP(pts, tol) {
  if (pts.length <= 2) return pts;
  const tolSq = tol * tol;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop();
    const ax = pts[a][0], az = pts[a][1];
    const bx = pts[b][0], bz = pts[b][1];
    const dx = bx - ax, dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    let maxDistSq = -1;
    let maxIdx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0], pz = pts[i][1];
      let t = lenSq > 0 ? ((px - ax) * dx + (pz - az) * dz) / lenSq : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = px - (ax + t * dx);
      const ez = pz - (az + t * dz);
      const dSq = ex * ex + ez * ez;
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        maxIdx = i;
      }
    }
    if (maxDistSq > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([a, maxIdx], [maxIdx, b]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

async function main() {
  const cfg = parseArgs();
  const outDir = path.resolve(`public/data/theaters/${cfg.id}`);
  await fs.mkdir(outDir, { recursive: true });

  const mPerLat = 111320;
  const mPerLon = 111320 * Math.cos((cfg.originLat * Math.PI) / 180);

  const latLonToXZ = (lat, lon) => [
    (lon - cfg.originLon) * mPerLon,
    -(lat - cfg.originLat) * mPerLat,
  ];
  const xzToLatLon = (x, z) => [
    cfg.originLat + (-z) / mPerLat,
    cfg.originLon + x / mPerLon,
  ];
  const tileRangeForBox = (minX, maxX, minZ, maxZ, z) => {
    const [minLat, minLon] = xzToLatLon(minX, maxZ);
    const [maxLat, maxLon] = xzToLatLon(maxX, minZ);
    const [txMinF, tyMinF] = latLonToTileFloat(maxLat, minLon, z);
    const [txMaxF, tyMaxF] = latLonToTileFloat(minLat, maxLon, z);
    return {
      txMin: Math.floor(txMinF),
      txMax: Math.floor(txMaxF),
      tyMin: Math.floor(tyMinF),
      tyMax: Math.floor(tyMaxF),
    };
  };

  // 1. Coarse DEM from AWS Mapzen Terrarium
  const demBox = tileRangeForBox(-cfg.halfSizeX, cfg.halfSizeX, -cfg.halfSizeZ, cfg.halfSizeZ, cfg.demZoom);
  const demCoords = [];
  for (let tx = demBox.txMin; tx <= demBox.txMax; tx++) {
    for (let ty = demBox.tyMin; ty <= demBox.tyMax; ty++) demCoords.push([tx, ty]);
  }
  console.log(`[${cfg.id}] Downloading ${demCoords.length} AWS Terrarium DEM tiles (z=${cfg.demZoom})...`);
  const demTiles = new Map();
  await mapConcurrent(demCoords, 10, async ([tx, ty]) => {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${cfg.demZoom}/${tx}/${ty}.png`;
    const buf = await fetchBuffer(url);
    demTiles.set(`${tx}_${ty}`, PNG.sync.read(buf));
  });

  const sampleTerrarium = (lat, lon) => {
    const [fx, fy] = latLonToTileFloat(lat, lon, cfg.demZoom);
    const tx = Math.floor(fx);
    const ty = Math.floor(fy);
    const png = demTiles.get(`${tx}_${ty}`);
    if (!png) return 0;
    const px = Math.min(255, Math.max(0, Math.floor((fx - tx) * 256)));
    const py = Math.min(255, Math.max(0, Math.floor((fy - ty) * 256)));
    const idx = (py * png.width + px) * 4;
    const h = png.data[idx] * 256 + png.data[idx + 1] + png.data[idx + 2] / 256 - 32768;
    return Math.max(0, h); // clamp sea level >= 0
  };

  const heights = new Float32Array(cfg.gridX * cfg.gridZ);
  const stepX = (cfg.halfSizeX * 2) / (cfg.gridX - 1);
  const stepZ = (cfg.halfSizeZ * 2) / (cfg.gridZ - 1);
  for (let iz = 0; iz < cfg.gridZ; iz++) {
    const z = -cfg.halfSizeZ + iz * stepZ;
    for (let ix = 0; ix < cfg.gridX; ix++) {
      const x = -cfg.halfSizeX + ix * stepX;
      const [lat, lon] = xzToLatLon(x, z);
      heights[iz * cfg.gridX + ix] = sampleTerrarium(lat, lon);
    }
  }

  const sampleGrid = (x, z) => {
    const gx = (x + cfg.halfSizeX) / stepX;
    const gz = (z + cfg.halfSizeZ) / stepZ;
    const ix = Math.max(0, Math.min(cfg.gridX - 2, Math.floor(gx)));
    const iz = Math.max(0, Math.min(cfg.gridZ - 2, Math.floor(gz)));
    const fx = Math.max(0, Math.min(1, gx - ix));
    const fz = Math.max(0, Math.min(1, gz - iz));
    const h00 = heights[iz * cfg.gridX + ix];
    const h10 = heights[iz * cfg.gridX + ix + 1];
    const h01 = heights[(iz + 1) * cfg.gridX + ix];
    const h11 = heights[(iz + 1) * cfg.gridX + ix + 1];
    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
  };

  // 2. Real airports with true runway orientations from OurAirports
  console.log(`[${cfg.id}] Downloading OurAirports airports.csv and runways.csv...`);
  const [airportsBuf, runwaysBuf] = await Promise.all([
    fetchBuffer('https://davidmegginson.github.io/ourairports-data/airports.csv'),
    fetchBuffer('https://davidmegginson.github.io/ourairports-data/runways.csv'),
  ]);
  const airportRows = parseCsv(airportsBuf.toString('utf8'));
  const runwayRows = parseCsv(runwaysBuf.toString('utf8'));

  const inRegion = new Map();
  for (const a of airportRows) {
    if (!cfg.countries.includes(a.iso_country)) continue;
    if (a.type === 'heliport' || a.type === 'closed' || a.type === 'balloonport') continue;
    const lat = Number(a.latitude_deg);
    const lon = Number(a.longitude_deg);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const [x, z] = latLonToXZ(lat, lon);
    if (Math.abs(x) <= cfg.halfSizeX - 3000 && Math.abs(z) <= cfg.halfSizeZ - 3000) {
      const faction = cfg.coalitionIcaos.includes(a.ident)
        ? 'coalition'
        : cfg.enemyIcaos.includes(a.ident)
          ? 'enemy'
          : (cfg.coalitionCountries || []).includes(a.iso_country)
            ? 'coalition'
            : (cfg.enemyCountries || []).includes(a.iso_country)
              ? 'enemy'
              : 'neutral';
      inRegion.set(a.ident, {
        icao: a.ident,
        name: a.name,
        type: a.type,
        faction,
        lat,
        lon,
        x: Math.round(x),
        z: Math.round(z),
        elevationM: a.elevation_ft ? Math.max(0, Number(a.elevation_ft) * 0.3048) : sampleGrid(x, z),
        runways: [],
      });
    }
  }

  for (const r of runwayRows) {
    if (r.closed === '1') continue;
    const ap = inRegion.get(r.airport_ident);
    if (!ap) continue;
    const leLat = Number(r.le_latitude_deg);
    const leLon = Number(r.le_longitude_deg);
    const heLat = Number(r.he_latitude_deg);
    const heLon = Number(r.he_longitude_deg);
    if (!Number.isFinite(leLat) || !Number.isFinite(heLat) || (leLat === 0 && heLat === 0)) continue;

    const [leX, leZ] = latLonToXZ(leLat, leLon);
    const [heX, heZ] = latLonToXZ(heLat, heLon);
    const dx = heX - leX;
    const dz = heZ - leZ;
    const lengthM = Math.hypot(dx, dz);
    if (lengthM < 600) continue; // combat jet-capable or meaningful military strips

    const widthM = r.width_ft ? Math.max(22, Number(r.width_ft) * 0.3048) : 36;
    const leElevM = r.le_elevation_ft ? Math.max(0, Number(r.le_elevation_ft) * 0.3048) : ap.elevationM;
    const heElevM = r.he_elevation_ft ? Math.max(0, Number(r.he_elevation_ft) * 0.3048) : ap.elevationM;
    const elevM = Math.round(((leElevM + heElevM) * 0.5) * 10) / 10;

    const leHeadingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    const heHeadingDeg = (leHeadingDeg + 180) % 360;
    const surf = (r.surface || '').toUpperCase();
    const paved = /ASP|CON|BIT|PEM|TAR/.test(surf) || lengthM >= 1500;

    const apIls = cfg.ilsOverrides[ap.icao] || {};
    const leOv = apIls[r.le_ident] || null;
    const heOv = apIls[r.he_ident] || null;

    ap.runways.push({
      id: `${r.le_ident}/${r.he_ident}`,
      surface: paved ? 'paved' : 'grass',
      lengthM: Math.round(lengthM),
      widthM: Math.round(widthM),
      elevationM: elevM,
      ends: [
        {
          ident: r.le_ident,
          x: Math.round(leX * 10) / 10,
          z: Math.round(leZ * 10) / 10,
          headingDeg: Math.round(leHeadingDeg * 10) / 10,
          papi: leOv ? Boolean(leOv.papi) : paved && lengthM >= 1500,
          ils: leOv && leOv.freqMhz
            ? { ident: leOv.ident, freqMhz: leOv.freqMhz, glideslopeDeg: leOv.glideslopeDeg }
            : null,
        },
        {
          ident: r.he_ident,
          x: Math.round(heX * 10) / 10,
          z: Math.round(heZ * 10) / 10,
          headingDeg: Math.round(heHeadingDeg * 10) / 10,
          papi: heOv ? Boolean(heOv.papi) : paved && lengthM >= 1500,
          ils: heOv && heOv.freqMhz
            ? { ident: heOv.ident, freqMhz: heOv.freqMhz, glideslopeDeg: heOv.glideslopeDeg }
            : null,
        },
      ],
    });
  }

  // Add synthetic Aircraft Carrier(s) for maritime starts/recoveries
  for (const cv of cfg.carriers || []) {
    const [cx, cz] = latLonToXZ(cv.lat, cv.lon);
    const rad = (cv.headingDeg * Math.PI) / 180;
    const ux = Math.sin(rad);
    const uz = -Math.cos(rad);
    const halfL = cv.lengthM * 0.5;
    const sternX = cx - ux * halfL;
    const sternZ = cz - uz * halfL;
    const bowX = cx + ux * halfL;
    const bowZ = cz + uz * halfL;
    const rwyNum = String(Math.round(cv.headingDeg / 10) || 36).padStart(2, '0');
    const oppNum = String(Math.round(((cv.headingDeg + 180) % 360) / 10) || 36).padStart(2, '0');
    inRegion.set(cv.icao, {
      icao: cv.icao,
      name: cv.name,
      type: 'carrier',
      faction: cv.faction,
      lat: cv.lat,
      lon: cv.lon,
      x: Math.round(cx),
      z: Math.round(cz),
      elevationM: cv.elevationM,
      runways: [
        {
          id: `${rwyNum}/${oppNum}`,
          surface: 'paved',
          lengthM: cv.lengthM,
          widthM: cv.widthM,
          elevationM: cv.elevationM,
          ends: [
            {
              ident: rwyNum,
              x: Math.round(sternX * 10) / 10,
              z: Math.round(sternZ * 10) / 10,
              headingDeg: cv.headingDeg,
              papi: true,
              ils: { ident: cv.icao, freqMhz: 108.10, glideslopeDeg: 3.5 },
            },
            {
              ident: oppNum,
              x: Math.round(bowX * 10) / 10,
              z: Math.round(bowZ * 10) / 10,
              headingDeg: (cv.headingDeg + 180) % 360,
              papi: false,
              ils: null,
            },
          ],
        },
      ],
    });
  }

  const airports = [...inRegion.values()]
    .filter((a) => a.runways.length > 0)
    .sort((a, b) => {
      const pa = cfg.priorityIcaos.indexOf(a.icao);
      const pb = cfg.priorityIcaos.indexOf(b.icao);
      if (pa !== -1 || pb !== -1) return (pa === -1 ? 99 : pa) - (pb === -1 ? 99 : pb);
      return a.icao.localeCompare(b.icao);
    });

  for (const ap of airports) {
    if (ap.type === 'carrier') continue;
    const avgElev = Math.round((ap.runways.reduce((s, r) => s + r.elevationM, 0) / ap.runways.length) * 10) / 10;
    for (const r of ap.runways) r.elevationM = avgElev;
    ap.elevationM = avgElev;
  }

  console.log(`[${cfg.id}] Extracted ${airports.length} airports (including ${cfg.carriers.length} carrier)`);

  // 3. Flatten coarse DEM under land runways
  for (const ap of airports) {
    if (ap.type === 'carrier') continue;
    for (const rwy of ap.runways) {
      const [e0, e1] = rwy.ends;
      const cx = (e0.x + e1.x) * 0.5;
      const cz = (e0.z + e1.z) * 0.5;
      const dx = e1.x - e0.x;
      const dz = e1.z - e0.z;
      const len = Math.hypot(dx, dz);
      const ux = dx / len;
      const uz = dz / len;
      const rx = -uz;
      const rz = ux;

      const halfLen = len * 0.5 + 520;
      const halfWid = rwy.widthM * 0.5 + 480;
      const blendDist = 900;
      const maxR = Math.hypot(halfLen + blendDist, halfWid + blendDist);

      const ixMin = Math.max(0, Math.floor((cx - maxR + cfg.halfSizeX) / stepX));
      const ixMax = Math.min(cfg.gridX - 1, Math.ceil((cx + maxR + cfg.halfSizeX) / stepX));
      const izMin = Math.max(0, Math.floor((cz - maxR + cfg.halfSizeZ) / stepZ));
      const izMax = Math.min(cfg.gridZ - 1, Math.ceil((cz + maxR + cfg.halfSizeZ) / stepZ));

      for (let iz = izMin; iz <= izMax; iz++) {
        const z = -cfg.halfSizeZ + iz * stepZ;
        for (let ix = ixMin; ix <= ixMax; ix++) {
          const x = -cfg.halfSizeX + ix * stepX;
          const vx = x - cx;
          const vz = z - cz;
          const along = Math.abs(vx * ux + vz * uz);
          const across = Math.abs(vx * rx + vz * rz);
          const dAlong = Math.max(0, along - halfLen);
          const dAcross = Math.max(0, across - halfWid);
          const dist = Math.hypot(dAlong, dAcross);
          if (dist < blendDist) {
            const t = dist / blendDist;
            const w = 0.5 * (1 + Math.cos(Math.PI * t));
            const idx = iz * cfg.gridX + ix;
            heights[idx] = heights[idx] * (1 - w) + rwy.elevationM * w;
          }
        }
      }
    }
  }

  // 4. Precompute realistic military targets snapped to DEM
  const targets = [];
  for (const t of cfg.targets) {
    const [x, z] = latLonToXZ(t.lat, t.lon);
    if (Math.abs(x) > cfg.halfSizeX - 2000 || Math.abs(z) > cfg.halfSizeZ - 2000) continue;
    const elevationM = t.category === 'naval_vessel' ? 0 : Math.round(sampleGrid(x, z) * 10) / 10;
    targets.push({
      ...t,
      x: Math.round(x),
      z: Math.round(z),
      elevationM,
    });
  }
  console.log(`[${cfg.id}] Precomputed ${targets.length} military target complexes`);

  // 5. OpenFreeMap MVT: z=14 taxiways/aprons for major airports + z=8 tactical map overview
  let airportGround = { aprons: [], taxiways: [] };
  let overview = { water: [], waterways: [], roads: [], urban: [] };
  try {
    const tjBuf = await fetchBuffer('https://tiles.openfreemap.org/planet');
    const tj = JSON.parse(tjBuf.toString('utf8'));
    const mvtTemplate = tj.tiles[0];

    const tileCache = new Map();
    const fetchVectorTile = async (z, tx, ty) => {
      const key = `${z}_${tx}_${ty}`;
      if (tileCache.has(key)) return tileCache.get(key);
      const url = mvtTemplate.replace('{z}', String(z)).replace('{x}', String(tx)).replace('{y}', String(ty));
      const raw = await fetchBuffer(url);
      const buf = raw[0] === 0x1f && raw[1] === 0x8b ? zlib.gunzipSync(raw) : raw;
      const tile = new VectorTile(new PbfReader(buf));
      tileCache.set(key, tile);
      return tile;
    };

    // 5a. Taxiways/aprons for priority & large/medium paved airports
    const majorAirports = airports.filter(
      (a) => a.type !== 'carrier' && (cfg.priorityIcaos.includes(a.icao) || a.type === 'large_airport' || a.type === 'medium_airport'),
    );
    const taxiTileSet = new Map();
    for (const ap of majorAirports) {
      const padM = ap.type === 'large_airport' ? 2800 : 1800;
      const box = tileRangeForBox(ap.x - padM, ap.x + padM, ap.z - padM, ap.z + padM, 14);
      for (let tx = box.txMin; tx <= box.txMax; tx++) {
        for (let ty = box.tyMin; ty <= box.tyMax; ty++) taxiTileSet.set(`${tx}_${ty}`, [tx, ty]);
      }
    }
    console.log(`[${cfg.id}] Downloading ${taxiTileSet.size} OpenFreeMap z=14 tiles for airbase aprons & taxiways...`);
    await mapConcurrent([...taxiTileSet.values()], 10, async ([tx, ty]) => {
      try {
        const tile = await fetchVectorTile(14, tx, ty);
        const aero = tile.layers.aeroway;
        if (!aero) return;
        for (let i = 0; i < aero.length; i++) {
          const f = aero.feature(i);
          const cls = f.properties.class;
          if (cls !== 'apron' && cls !== 'taxiway') continue;
          const geom = f.loadGeometry();
          for (const part of geom) {
            const pts = part.map((pt) => {
              const [lat, lon] = tilePixelToLatLon(tx, ty, pt.x, pt.y, aero.extent, 14);
              return latLonToXZ(lat, lon);
            });
            if (pts.length < 2) continue;
            const cx = pts[0][0];
            const cz = pts[0][1];
            let bestAp = null;
            let bestD = 5000;
            for (const ap of majorAirports) {
              const d = Math.hypot(ap.x - cx, ap.z - cz);
              if (d < bestD) {
                bestD = d;
                bestAp = ap;
              }
            }
            if (!bestAp) continue;
            if (cls === 'apron' && pts.length >= 4 && polygonArea(pts) > 400) {
              const simp = simplifyDP(pts, 4);
              if (simp.length >= 3) {
                const flat = [];
                for (const p of simp) flat.push(Math.round(p[0]), Math.round(p[1]));
                airportGround.aprons.push({ icao: bestAp.icao, elev: bestAp.elevationM, pts: flat });
              }
            } else if (cls === 'taxiway' && pts.length >= 2) {
              const simp = simplifyDP(pts, 3);
              if (simp.length >= 2) {
                const flat = [];
                for (const p of simp) flat.push(Math.round(p[0]), Math.round(p[1]));
                airportGround.taxiways.push({ icao: bestAp.icao, elev: bestAp.elevationM, w: 22, pts: flat });
              }
            }
          }
        }
      } catch {
        // ignore missing z=14 tile
      }
    });
    console.log(`[${cfg.id}] Extracted ${airportGround.aprons.length} aprons and ${airportGround.taxiways.length} taxiways`);

    // 5b. Lightweight z=8 tactical map overview (water, highways, urban)
    const ovBox = tileRangeForBox(-cfg.halfSizeX, cfg.halfSizeX, -cfg.halfSizeZ, cfg.halfSizeZ, cfg.overviewZoom);
    const ovCoords = [];
    for (let tx = ovBox.txMin; tx <= ovBox.txMax; tx++) {
      for (let ty = ovBox.tyMin; ty <= ovBox.tyMax; ty++) ovCoords.push([tx, ty]);
    }
    console.log(`[${cfg.id}] Downloading ${ovCoords.length} OpenFreeMap z=${cfg.overviewZoom} tiles for tactical map overview...`);
    await mapConcurrent(ovCoords, 8, async ([tx, ty]) => {
      try {
        const tile = await fetchVectorTile(cfg.overviewZoom, tx, ty);
        const water = tile.layers.water;
        if (water) {
          for (let i = 0; i < water.length; i++) {
            const f = water.feature(i);
            for (const ring of f.loadGeometry()) {
              const pts = ring.map((pt) => latLonToXZ(...tilePixelToLatLon(tx, ty, pt.x, pt.y, water.extent, cfg.overviewZoom)));
              if (pts.length >= 4 && polygonArea(pts) > 500_000) {
                const simp = simplifyDP(pts, 400);
                if (simp.length >= 3) {
                  const flat = [];
                  for (const p of simp) flat.push(Math.round(p[0]), Math.round(p[1]));
                  overview.water.push(flat);
                }
              }
            }
          }
        }
        const trans = tile.layers.transportation;
        if (trans) {
          for (let i = 0; i < trans.length; i++) {
            const f = trans.feature(i);
            const cls = f.properties.class;
            if (cls !== 'motorway' && cls !== 'trunk') continue;
            const c = cls === 'motorway' ? 'm' : 't';
            for (const line of f.loadGeometry()) {
              const pts = line.map((pt) => latLonToXZ(...tilePixelToLatLon(tx, ty, pt.x, pt.y, trans.extent, cfg.overviewZoom)));
              const simp = simplifyDP(pts, 350);
              if (simp.length >= 2) {
                const flat = [];
                for (const p of simp) flat.push(Math.round(p[0]), Math.round(p[1]));
                overview.roads.push({ c, p: flat });
              }
            }
          }
        }
        const landuse = tile.layers.landuse;
        if (landuse) {
          for (let i = 0; i < landuse.length; i++) {
            const f = landuse.feature(i);
            if (f.properties.class !== 'residential' && f.properties.class !== 'industrial') continue;
            for (const ring of f.loadGeometry()) {
              const pts = ring.map((pt) => latLonToXZ(...tilePixelToLatLon(tx, ty, pt.x, pt.y, landuse.extent, cfg.overviewZoom)));
              if (pts.length >= 4 && polygonArea(pts) > 1_000_000) {
                const simp = simplifyDP(pts, 400);
                if (simp.length >= 3) {
                  const flat = [];
                  for (const p of simp) flat.push(Math.round(p[0]), Math.round(p[1]));
                  overview.urban.push(flat);
                }
              }
            }
          }
        }
      } catch {
        // ignore missing tile
      }
    });
  } catch (err) {
    console.warn(`[${cfg.id}] OpenFreeMap optional precompute failed (${err.message}); continuing with empty overview/taxiways.`);
  }

  // 6. Write all precomputed theater files
  const int16 = new Int16Array(heights.length);
  let minElev = Infinity;
  let maxElev = -Infinity;
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i];
    if (h < minElev) minElev = h;
    if (h > maxElev) maxElev = h;
    int16[i] = Math.round(h * 10);
  }

  await fs.writeFile(path.join(outDir, 'elevation.bin'), Buffer.from(int16.buffer));
  await fs.writeFile(
    path.join(outDir, 'metadata.json'),
    JSON.stringify(
      {
        theaterId: cfg.id,
        region: cfg.region,
        biome: cfg.biome,
        timeZone: cfg.timeZone,
        defaultAirport: cfg.defaultAirport,
        originLat: cfg.originLat,
        originLon: cfg.originLon,
        halfSizeX: cfg.halfSizeX,
        halfSizeZ: cfg.halfSizeZ,
        gridX: cfg.gridX,
        gridZ: cfg.gridZ,
        stepX,
        stepZ,
        elevationScale: 0.1,
        minElevM: Math.round(minElev * 10) / 10,
        maxElevM: Math.round(maxElev * 10) / 10,
      },
      null,
      2,
    ),
  );
  await fs.writeFile(path.join(outDir, 'airports.json'), JSON.stringify({ airports }, null, 2));
  await fs.writeFile(path.join(outDir, 'taxiways.json'), JSON.stringify(airportGround));
  await fs.writeFile(path.join(outDir, 'targets.json'), JSON.stringify({ targets }, null, 2));
  await fs.writeFile(path.join(outDir, 'overview.json'), JSON.stringify(overview));

  console.log(`[${cfg.id}] Done! Elevation: ${minElev.toFixed(1)} m .. ${maxElev.toFixed(1)} m -> ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
