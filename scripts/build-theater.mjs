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
          : a.iso_country === 'SA' || a.iso_country === 'BH'
            ? 'coalition'
            : a.iso_country === 'IQ' || a.iso_country === 'KW'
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
