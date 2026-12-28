import * as THREE from 'three';
import type { BuildingMode } from './types';
import type { TerrainQuery } from '../physics/terrainQuery';
import { createSmoothTerrainMaterial, type TerrainSeasonUniforms } from './terrainShader';

// 256×256 z=12 GPU tile mask (~1200×1200 km) dynamically centered on each theater's origin
const MASK_SIZE = 256;

function lonLatToZ12Tile(lon: number, lat: number): [number, number] {
  const n = 4096; // 2^12
  const tx = Math.floor(((lon + 180) / 360) * n);
  const latRad = (Math.max(-80, Math.min(80, lat)) * Math.PI) / 180;
  const ty = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return [tx, ty];
}

export interface PerformanceStats {
  fps: number;
  activeBuildings: number;
  totalBuildings: number;
  mode: BuildingMode;
  buildingRadiusKm: number;
}

/**
 * Distant horizon terrain fallback. Shares the exact same smooth seasonal heatmap shader as
 * streamed z=12 tiles, with a 256×256 GPU tile mask centered on the active theater cutting out
 * every loaded z=12 tile for zero overdraw and zero Z-fighting.
 */
export class BaseTerrainWorld {
  readonly group = new THREE.Group();

  private readonly terrain: TerrainQuery;
  private readonly seasonUniforms: TerrainSeasonUniforms;
  private readonly maskTxMin: number;
  private readonly maskTyMin: number;
  private readonly maskBytes: Uint8Array;
  private readonly maskTex: THREE.DataTexture;

  constructor(terrain: TerrainQuery, seasonUniforms: TerrainSeasonUniforms) {
    this.terrain = terrain;
    this.seasonUniforms = seasonUniforms;

    const [centerTx, centerTy] = lonLatToZ12Tile(terrain.meta.originLon, terrain.meta.originLat);
    this.maskTxMin = centerTx - MASK_SIZE / 2;
    this.maskTyMin = centerTy - MASK_SIZE / 2;

    this.maskBytes = new Uint8Array(MASK_SIZE * MASK_SIZE * 4);
    this.maskTex = new THREE.DataTexture(this.maskBytes, MASK_SIZE, MASK_SIZE, THREE.RGBAFormat);
    this.maskTex.minFilter = THREE.NearestFilter;
    this.maskTex.magFilter = THREE.NearestFilter;
    this.maskTex.generateMipmaps = false;
    this.maskTex.flipY = false;
    this.maskTex.needsUpdate = true;

    this.group.add(this.buildBaseMesh());
  }

  /** Toggle cutout for a z=12 tile once its high-res terrain & vector layers are ready/evicted */
  setDetailTileLoaded(tx: number, ty: number, loaded: boolean): void {
    const mx = tx - this.maskTxMin;
    const my = ty - this.maskTyMin;
    if (mx < 0 || mx >= MASK_SIZE || my < 0 || my >= MASK_SIZE) return;
    const idx = (my * MASK_SIZE + mx) * 4;
    const val = loaded ? 255 : 0;
    if (this.maskBytes[idx] === val) return;
    this.maskBytes[idx] = val;
    this.maskBytes[idx + 3] = 255;
    this.maskTex.needsUpdate = true;
  }

  private buildBaseMesh(): THREE.Mesh {
    const { halfSizeX, halfSizeZ, gridX, gridZ, stepX, stepZ } = this.terrain.meta;
    const vertCount = gridX * gridZ;
    const positions = new Float32Array(vertCount * 3);

    for (let iz = 0; iz < gridZ; iz++) {
      const z = -halfSizeZ + iz * stepZ;
      for (let ix = 0; ix < gridX; ix++) {
        const x = -halfSizeX + ix * stepX;
        const idx = iz * gridX + ix;
        positions[idx * 3] = x;
        positions[idx * 3 + 1] = this.terrain.heights[idx];
        positions[idx * 3 + 2] = z;
      }
    }

    const indices = new Uint32Array((gridX - 1) * (gridZ - 1) * 6);
    let ptr = 0;
    for (let iz = 0; iz < gridZ - 1; iz++) {
      for (let ix = 0; ix < gridX - 1; ix++) {
        const a = iz * gridX + ix;
        const b = a + 1;
        const c = (iz + 1) * gridX + ix;
        const d = c + 1;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setIndex(new THREE.BufferAttribute(indices, 1));
    geom.computeVertexNormals();

    const mPerLon = 111320 * Math.cos((this.terrain.meta.originLat * Math.PI) / 180);
    const mat = createSmoothTerrainMaterial(this.seasonUniforms, {
      cutout: {
        uTileMask: { value: this.maskTex },
        uMaskMin: { value: new THREE.Vector2(this.maskTxMin, this.maskTyMin) },
        uOriginLon: { value: this.terrain.meta.originLon },
        uOriginLat: { value: this.terrain.meta.originLat },
        uMPerLon: { value: mPerLon },
        uMPerLat: { value: 111320 },
        maskSize: MASK_SIZE,
      },
    });

    return new THREE.Mesh(geom, mat);
  }
}
