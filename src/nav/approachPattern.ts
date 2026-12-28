import type { IlsStation } from '../world/types';

export type ApproachEntryKind = 'LONG_FINAL' | 'BASE' | 'DOWNWIND';

export interface ApproachWaypoint {
  x: number;
  z: number;
  label: string;
  targetSpeedKt: number;
  targetAltFt: number;
}

export interface ApproachPatternPlan {
  entryKind: ApproachEntryKind;
  side: 1 | -1; // +1 = right-hand pattern, -1 = left-hand pattern
  waypoints: ApproachWaypoint[]; // ordered from entry point -> ... -> FAF -> TDZ
  fafX: number;
  fafZ: number;
}

const NM_TO_M = 1852;
const M_TO_FT = 3.28084;

/**
 * Build a fighter-friendly ILS traffic pattern around `ils` based on the aircraft's current position.
 * Dimensions are sized so a jet at 180-210 kt (turn radius ~1.5 km at 30° bank) can fly every turn cleanly:
 * - Downwind abeam threshold: 5 NM lateral offset, 0 NM before threshold (210 kt)
 * - 3rd turn (Base entry):    5 NM lateral offset, 10 NM before threshold (185 kt)
 * - 4th turn (FAF / Final):   0 NM lateral offset, 10 NM before threshold (165 kt, 3° GS)
 * - Touchdown (TDZ):          runway threshold
 */
export function buildApproachPattern(
  acX: number,
  acZ: number,
  ils: Pick<IlsStation, 'runwayIdent' | 'thrX' | 'thrZ' | 'tdzX' | 'tdzZ' | 'elevationM' | 'dirX' | 'dirZ' | 'rightX' | 'rightZ'>,
): ApproachPatternPlan {
  const rx = acX - ils.thrX;
  const rz = acZ - ils.thrZ;
  // Positive distBeforeThr = aircraft is on the approach side ahead of the threshold
  const distBeforeThr = -(rx * ils.dirX + rz * ils.dirZ);
  // Positive latM = aircraft is to the right of centerline (facing landing course)
  const latM = rx * ils.rightX + rz * ils.rightZ;
  const side: 1 | -1 = latM >= 0 ? 1 : -1;

  const patternAltFt = Math.ceil((ils.elevationM * M_TO_FT + 3100) / 100) * 100;
  const finalDistM = 10 * NM_TO_M; // 10 NM long final
  const abeamM = 5 * NM_TO_M; // 5 NM downwind/base offset

  const fafX = ils.thrX - ils.dirX * finalDistM;
  const fafZ = ils.thrZ - ils.dirZ * finalDistM;

  const baseX = fafX + ils.rightX * (side * abeamM);
  const baseZ = fafZ + ils.rightZ * (side * abeamM);

  const dwX = ils.thrX + ils.rightX * (side * abeamM);
  const dwZ = ils.thrZ + ils.rightZ * (side * abeamM);

  const fafWp: ApproachWaypoint = {
    x: fafX,
    z: fafZ,
    label: 'FAF',
    targetSpeedKt: 165,
    targetAltFt: patternAltFt,
  };
  const baseWp: ApproachWaypoint = {
    x: baseX,
    z: baseZ,
    label: 'BASE',
    targetSpeedKt: 185,
    targetAltFt: patternAltFt,
  };
  const dwWp: ApproachWaypoint = {
    x: dwX,
    z: dwZ,
    label: 'DW',
    targetSpeedKt: 210,
    targetAltFt: patternAltFt,
  };
  const tdzWp: ApproachWaypoint = {
    x: ils.tdzX,
    z: ils.tdzZ,
    label: ils.runwayIdent,
    targetSpeedKt: 148,
    targetAltFt: Math.round(ils.elevationM * M_TO_FT),
  };

  let entryKind: ApproachEntryKind;
  let waypoints: ApproachWaypoint[];

  if (distBeforeThr > 6.5 * NM_TO_M && Math.abs(latM) < 3.5 * NM_TO_M) {
    // Straight-in Long Final
    entryKind = 'LONG_FINAL';
    waypoints = [fafWp, tdzWp];
  } else if (distBeforeThr > 4.0 * NM_TO_M) {
    // Join at 3rd turn (Base leg)
    entryKind = 'BASE';
    waypoints = [baseWp, fafWp, tdzWp];
  } else {
    // Behind or close to threshold -> Join Downwind (po větru) -> 3rd turn (Base) -> Long Final
    entryKind = 'DOWNWIND';
    waypoints = [dwWp, baseWp, fafWp, tdzWp];
  }

  return {
    entryKind,
    side,
    waypoints,
    fafX,
    fafZ,
  };
}
