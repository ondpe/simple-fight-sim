import type { CombatAvionicsSnapshot, MasterMode } from '../combat/avionics';
import { DEG_TO_RAD, M_TO_NM } from '../physics/atmosphere';
import type { AircraftTelemetry } from '../physics/fdm';
import type { AirportData, MilitaryTargetData } from '../world/types';

export type HsdClickSelection =
  | { kind: 'fighter'; id: string; label: string }
  | { kind: 'target'; id: string; label: string }
  | { kind: 'friendly_base'; icao: string; label: string };

export interface MfdPanelCallbacks {
  onModeCycle: () => void;
  onTargetCycle: (dir: 1 | -1) => void;
  onTargetNearest: () => void;
  onRadarRangeCycle: (dir: 1 | -1) => void;
  onHsdSelect?: (selection: HsdClickSelection) => void;
}

export class F15MfdConsole {
  readonly root: HTMLDivElement;
  private readonly hsdCanvas: HTMLCanvasElement;
  private readonly hsdCtx: CanvasRenderingContext2D;
  private readonly rwrCanvas: HTMLCanvasElement;
  private readonly rwrCtx: CanvasRenderingContext2D;
  private readonly tgpCanvas: HTMLCanvasElement;
  private readonly tgpCtx: CanvasRenderingContext2D;
  private readonly modeBtn: HTMLButtonElement;
  private readonly rangeLabel: HTMLSpanElement;

  private readonly airports: AirportData[];
  private readonly targets: MilitaryTargetData[];
  private readonly hsdHitTargets: (HsdClickSelection & { sx: number; sy: number; priority: number })[] = [];
  private sweepAngle = 0;

  constructor(airports: AirportData[], targets: MilitaryTargetData[], callbacks: MfdPanelCallbacks) {
    this.airports = airports;
    this.targets = targets;

    this.root = document.createElement('div');
    this.root.className = 'f15-mfd-console';

    // === LEFT MFD: HSD / Tactical Radar ===
    const leftBezel = document.createElement('div');
    leftBezel.className = 'mfd-bezel';
    const leftHdr = document.createElement('div');
    leftHdr.className = 'mfd-header';
    const rngMinus = document.createElement('button');
    rngMinus.className = 'mfd-btn';
    rngMinus.textContent = '−';
    rngMinus.title = 'Decrease radar range (Z)';
    rngMinus.onclick = () => callbacks.onRadarRangeCycle(-1);

    this.rangeLabel = document.createElement('span');
    this.rangeLabel.className = 'mfd-title';
    this.rangeLabel.textContent = 'HSD 40NM';

    const rngPlus = document.createElement('button');
    rngPlus.className = 'mfd-btn';
    rngPlus.textContent = '+';
    rngPlus.title = 'Increase radar range (X)';
    rngPlus.onclick = () => callbacks.onRadarRangeCycle(1);

    this.modeBtn = document.createElement('button');
    this.modeBtn.className = 'mfd-btn mfd-btn-accent';
    this.modeBtn.textContent = 'A/G';
    this.modeBtn.title = 'Master Mode NAV / A-A / A-G (V)';
    this.modeBtn.onclick = () => callbacks.onModeCycle();

    leftHdr.append(rngMinus, this.rangeLabel, rngPlus, this.modeBtn);

    this.hsdCanvas = document.createElement('canvas');
    this.hsdCanvas.width = 188;
    this.hsdCanvas.height = 172;
    this.hsdCanvas.className = 'mfd-screen';
    this.hsdCanvas.style.cursor = 'crosshair';
    this.hsdCanvas.title = 'Click any target, bandit, or friendly base on HSD to lock';
    this.hsdCtx = this.hsdCanvas.getContext('2d')!;
    this.hsdCanvas.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      if (!callbacks.onHsdSelect || this.hsdHitTargets.length === 0) return;
      const rect = this.hsdCanvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const px = ((ev.clientX - rect.left) / rect.width) * this.hsdCanvas.width;
      const py = ((ev.clientY - rect.top) / rect.height) * this.hsdCanvas.height;
      let best: (HsdClickSelection & { sx: number; sy: number; priority: number }) | null = null;
      let bestScore = Infinity;
      for (const item of this.hsdHitTargets) {
        const d = Math.hypot(item.sx - px, item.sy - py);
        if (d > 16) continue;
        // Slight preference for fighters/targets over bases if nearly overlapping
        const score = d - item.priority * 2.5;
        if (score < bestScore) {
          bestScore = score;
          best = item;
        }
      }
      if (best) {
        callbacks.onHsdSelect(best);
      }
    });
    leftBezel.append(leftHdr, this.hsdCanvas);

    // === CENTER: RWR TEWS Scope ===
    const rwrBezel = document.createElement('div');
    rwrBezel.className = 'mfd-bezel mfd-rwr-bezel';
    const rwrHdr = document.createElement('div');
    rwrHdr.className = 'mfd-header';
    const rwrTitle = document.createElement('span');
    rwrTitle.className = 'mfd-title';
    rwrTitle.textContent = 'TEWS / RWR';
    rwrHdr.appendChild(rwrTitle);

    this.rwrCanvas = document.createElement('canvas');
    this.rwrCanvas.width = 124;
    this.rwrCanvas.height = 124;
    this.rwrCanvas.className = 'mfd-screen mfd-rwr-screen';
    this.rwrCtx = this.rwrCanvas.getContext('2d')!;
    rwrBezel.append(rwrHdr, this.rwrCanvas);

    // === RIGHT MFD: LANTIRN TGP / Target Intel ===
    const rightBezel = document.createElement('div');
    rightBezel.className = 'mfd-bezel';
    const rightHdr = document.createElement('div');
    rightHdr.className = 'mfd-header';
    const prevBtn = document.createElement('button');
    prevBtn.className = 'mfd-btn';
    prevBtn.textContent = '◀';
    prevBtn.title = 'Previous target';
    prevBtn.onclick = () => callbacks.onTargetCycle(-1);

    const tgpTitle = document.createElement('span');
    tgpTitle.className = 'mfd-title';
    tgpTitle.textContent = 'TGP / TGT';

    const nextBtn = document.createElement('button');
    nextBtn.className = 'mfd-btn';
    nextBtn.textContent = '▶';
    nextBtn.title = 'Next target (T)';
    nextBtn.onclick = () => callbacks.onTargetCycle(1);

    const nearBtn = document.createElement('button');
    nearBtn.className = 'mfd-btn mfd-btn-accent';
    nearBtn.textContent = 'NEAR';
    nearBtn.title = 'Lock nearest target';
    nearBtn.onclick = () => callbacks.onTargetNearest();

    rightHdr.append(prevBtn, tgpTitle, nextBtn, nearBtn);

    this.tgpCanvas = document.createElement('canvas');
    this.tgpCanvas.width = 188;
    this.tgpCanvas.height = 172;
    this.tgpCanvas.className = 'mfd-screen';
    this.tgpCtx = this.tgpCanvas.getContext('2d')!;
    rightBezel.append(rightHdr, this.tgpCanvas);

    this.root.append(leftBezel, rwrBezel, rightBezel);
    document.body.appendChild(this.root);
  }

  update(
    dt: number,
    acX: number,
    acY: number,
    acZ: number,
    tel: AircraftTelemetry,
    combat: CombatAvionicsSnapshot,
    destroyedIds: Set<string>,
    fighters: {
      id: string;
      x: number;
      y: number;
      z: number;
      headingRad: number;
      pitchRad: number;
      bankRad: number;
      label: string;
    }[] = [],
    incomingMissiles: { x: number; z: number; guidance?: 'ir' | 'radar' | 'dual'; spoofed?: boolean }[] = [],
    friendlyOrdnance: { x: number; z: number }[] = [],
    activeIls: { thrX: number; thrZ: number; dirX: number; dirZ: number; icao: string; runwayIdent: string } | null = null,
  ): void {
    this.sweepAngle = (this.sweepAngle + dt * 1.9) % (Math.PI * 2);
    this.rangeLabel.textContent = `HSD ${combat.radarRangeNm}NM`;
    const modeLabel: Record<MasterMode, string> = { NAV: 'NAV', AA: 'A/A', AG: 'A/G' };
    this.modeBtn.textContent = modeLabel[combat.mode];

    this.drawHsd(acX, acY, acZ, tel.headingDeg, combat, destroyedIds, fighters, incomingMissiles, friendlyOrdnance, activeIls);
    this.drawRwr(combat);
    this.drawTgp(acX, acY, acZ, combat, fighters);
  }

  private drawHsd(
    acX: number,
    acY: number,
    acZ: number,
    headingDeg: number,
    combat: CombatAvionicsSnapshot,
    destroyedIds: Set<string>,
    fighters: { id: string; x: number; y: number; z: number; headingRad?: number; label: string }[],
    incomingMissiles: { x: number; z: number; guidance?: 'ir' | 'radar' | 'dual'; spoofed?: boolean }[],
    friendlyOrdnance: { x: number; z: number }[],
    activeIls: { thrX: number; thrZ: number; dirX: number; dirZ: number; icao: string; runwayIdent: string } | null,
  ): void {
    const ctx = this.hsdCtx;
    const w = this.hsdCanvas.width;
    const h = this.hsdCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.62;
    const maxR = h * 0.54;
    const rangeM = combat.radarRangeNm / M_TO_NM;
    const pxPerM = maxR / rangeM;
    this.hsdHitTargets.length = 0;

    ctx.fillStyle = '#04120b';
    ctx.fillRect(0, 0, w, h);

    // Subtle range rings & bearing ticks
    ctx.strokeStyle = 'rgba(72, 235, 138, 0.22)';
    ctx.lineWidth = 1;
    for (const frac of [0.5, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx, cy - maxR);
    ctx.lineTo(cx, cy + maxR * 0.45);
    ctx.moveTo(cx - maxR, cy);
    ctx.lineTo(cx + maxR, cy);
    ctx.stroke();

    // Radar sweep line
    const sweepRad = -Math.PI * 0.5 + Math.sin(this.sweepAngle) * 0.95;
    ctx.strokeStyle = 'rgba(93, 255, 158, 0.35)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepRad) * maxR, cy + Math.sin(sweepRad) * maxR);
    ctx.stroke();

    // Helper: world (x, z) -> heading-up radar pixel (px, py)
    const hdgRad = headingDeg * DEG_TO_RAD;
    const cosH = Math.cos(hdgRad);
    const sinH = Math.sin(hdgRad);
    const toScreen = (wx: number, wz: number): [number, number] => {
      const dx = wx - acX; // East
      const dn = -(wz - acZ); // North
      const right = dx * cosH - dn * sinH;
      const fwd = dx * sinH + dn * cosH;
      return [cx + right * pxPerM, cy - fwd * pxPerM];
    };

    // Draw enemy SAM threat rings (red) & friendly base air-defense umbrellas (cyan)
    ctx.save();
    ctx.setLineDash([3, 3]);
    for (const t of this.targets) {
      if (destroyedIds.has(t.id) || t.samRangeKm <= 0) continue;
      const [sx, sy] = toScreen(t.x, t.z);
      const sr = t.samRangeKm * 1000 * pxPerM;
      if (sx + sr < -10 || sx - sr > w + 10 || sy + sr < -10 || sy - sr > h + 10) continue;
      ctx.strokeStyle = 'rgba(255, 82, 82, 0.45)';
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(3, sr), 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const ap of this.airports) {
      if (ap.faction !== 'coalition' && ap.type !== 'carrier') continue;
      const [sx, sy] = toScreen(ap.x, ap.z);
      const sr = (ap.type === 'carrier' ? 20000 : 22000) * pxPerM;
      if (sx + sr < -10 || sx - sr > w + 10 || sy + sr < -10 || sy - sr > h + 10) continue;
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(4, sr), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Draw curved ILS approach path (ownship -> curved intercept to 8 NM FAF -> straight ILS final descent)
    if (activeIls && combat.mode === 'NAV') {
      const fafDistM = 8 * 1852;
      const fixX = activeIls.thrX - activeIls.dirX * fafDistM;
      const fixZ = activeIls.thrZ - activeIls.dirZ * fafDistM;
      const [fx, fy] = toScreen(fixX, fixZ);
      const [tx, ty] = toScreen(activeIls.thrX, activeIls.thrZ);
      // Control point ahead of ownship along current heading (upward in track-up HSD) for smooth curve into FAF
      const distPx = Math.hypot(fx - cx, fy - cy);
      const ctrlY = cy - Math.min(55, distPx * 0.45);
      ctx.save();
      // 1) Curved vectoring leg to ILS intercept fix
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(cx, ctrlY, fx, fy);
      ctx.stroke();
      // 2) Straight ILS final approach descent leg (FAF -> runway threshold)
      ctx.setLineDash([]);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      // 3) ILS intercept fix diamond marker
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.moveTo(fx, fy - 4);
      ctx.lineTo(fx + 4, fy);
      ctx.lineTo(fx, fy + 4);
      ctx.lineTo(fx - 4, fy);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Draw airports & carrier with REAL runway orientation relative to player heading
    ctx.font = '9px monospace';
    const isEnemyAirbaseDestroyed = (apX: number, apZ: number) =>
      this.targets.some(
        (t) =>
          t.category === 'airbase_has' &&
          destroyedIds.has(t.id) &&
          Math.hypot(t.x - apX, t.z - apZ) < 2500,
      );

    for (const ap of this.airports) {
      const [sx, sy] = toScreen(ap.x, ap.z);
      if (sx < -10 || sx > w + 10 || sy < -10 || sy > h + 10) continue;
      const deadEnemy = ap.faction === 'enemy' && isEnemyAirbaseDestroyed(ap.x, ap.z);
      const color =
        ap.type === 'carrier'
          ? '#38bdf8'
          : deadEnemy
            ? '#475569'
            : ap.faction === 'enemy'
              ? '#f87171'
              : '#22d3ee';
      const rwyHdg = ap.runways[0]?.ends[0]?.headingDeg ?? 0;
      const relAngleRad = ((rwyHdg - headingDeg) * Math.PI) / 180;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(relAngleRad);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = deadEnemy ? 1.1 : 1.6;
      if (ap.type === 'carrier') {
        // Aircraft carrier deck aligned with true deck heading
        ctx.beginPath();
        ctx.moveTo(-2.5, -6.5);
        ctx.lineTo(2.5, -6.5);
        ctx.lineTo(3, 6.5);
        ctx.lineTo(-3, 6.5);
        ctx.closePath();
        ctx.fill();
      } else {
        // Real-orientation runway bar (vertical along runway heading) + threshold ticks
        ctx.beginPath();
        ctx.moveTo(0, -6.5);
        ctx.lineTo(0, 6.5);
        ctx.moveTo(-2.5, -6.5);
        ctx.lineTo(2.5, -6.5);
        ctx.moveTo(-2.5, 6.5);
        ctx.lineTo(2.5, 6.5);
        ctx.stroke();
      }
      ctx.restore();
      if (ap.type === 'carrier' || ap.type === 'large_airport') {
        ctx.fillStyle = color;
        ctx.fillText(ap.icao, sx + 7, sy + 3);
      }
      if ((ap.faction === 'coalition' || ap.type === 'carrier') && ap.runways.length > 0) {
        this.hsdHitTargets.push({ kind: 'friendly_base', icao: ap.icao, label: ap.icao, sx, sy, priority: 0 });
      }
    }

    // Draw military targets with distinct F-15 SE2 category icons (radar/SAM vs ships vs ground buildings)
    const lockedId = combat.lockedTarget?.target.id;
    const objId = combat.activeObjectiveId;
    const objColor = combat.activeObjectiveRole === 'secondary' ? '#38bdf8' : '#ffd166';
    const userSet = new Set(combat.userTargetIds);
    for (const t of this.targets) {
      if (destroyedIds.has(t.id)) continue;
      const [sx, sy] = toScreen(t.x, t.z);
      if (sx < -8 || sx > w + 8 || sy < -8 || sy > h + 8) continue;
      this.hsdHitTargets.push({ kind: 'target', id: t.id, label: t.name, sx, sy, priority: 1 });
      const isLocked = t.id === lockedId;
      const isObj = t.id === objId;
      const isUsr = userSet.has(t.id);
      // Unify airbase_has target with its runway icon: skip duplicate square unless highlighted
      if (
        t.category === 'airbase_has' &&
        !isLocked &&
        !isObj &&
        !isUsr &&
        this.airports.some((ap) => ap.faction === 'enemy' && Math.hypot(ap.x - t.x, ap.z - t.z) < 2500)
      ) {
        continue;
      }
      const isRadarOrSam =
        t.category === 'radar_site' ||
        t.category === 'sam_site' ||
        (t.samRangeKm > 0 && t.samType !== 'SA-13' && t.samType !== 'SA-14' && t.samType !== 'SA-N-5');
      const baseColor = isUsr
        ? '#e879f9'
        : isObj
          ? objColor
          : isLocked
            ? '#ffffff'
            : isRadarOrSam
              ? '#fb923c'
              : '#facc15';
      ctx.strokeStyle = baseColor;
      ctx.fillStyle = baseColor;
      ctx.lineWidth = 1.3;

      if (isRadarOrSam) {
        // Distinct Radar / SAM dish + wave arc icon
        ctx.beginPath();
        ctx.arc(sx, sy, 5.2, -Math.PI * 0.85, -Math.PI * 0.15);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(sx, sy - 2.5);
        ctx.lineTo(sx - 3.2, sy + 3.8);
        ctx.lineTo(sx + 3.2, sy + 3.8);
        ctx.closePath();
        ctx.fill();
      } else if (t.category === 'naval_vessel') {
        // Ship hull icon
        ctx.beginPath();
        ctx.moveTo(sx - 5, sy);
        ctx.lineTo(sx - 2, sy - 2.5);
        ctx.lineTo(sx + 4, sy - 2.5);
        ctx.lineTo(sx + 5.5, sy);
        ctx.lineTo(sx + 3, sy + 2.5);
        ctx.lineTo(sx - 4, sy + 2.5);
        ctx.closePath();
        ctx.fill();
      } else {
        // Standard ground target (bunker / refinery / bridge / depot / SCUD): crisp square
        const rSq = isObj || isUsr ? 4.5 : 3.5;
        ctx.fillRect(sx - rSq, sy - rSq, rSq * 2, rSq * 2);
      }

      if (isUsr) {
        ctx.font = 'bold 8.5px monospace';
        ctx.fillStyle = '#e879f9';
        ctx.fillText('USR', sx + 7, sy - 5);
      } else if (isObj) {
        ctx.font = 'bold 8.5px monospace';
        ctx.fillStyle = objColor;
        ctx.fillText(combat.activeObjectiveRole === 'secondary' ? 'SEC' : 'PRI', sx + 7, sy - 5);
      }
      if (isLocked && combat.mode !== 'AA') {
        ctx.strokeStyle = isObj ? objColor : '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(sx - 7, sy - 7, 14, 14);
        // Bearing cue line from ownship to locked target
        ctx.strokeStyle = isObj ? objColor : 'rgba(255, 255, 255, 0.45)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
    }

    // Draw live enemy fighters: elongated heading-oriented triangles with black center spine,
    // color-coded by relative altitude (F-15 SE2: Red = below, Pink = same, Yellow = above)
    const lockedAirId = combat.lockedAirTarget?.id;
    const playerHdgRad = (headingDeg * Math.PI) / 180;
    for (const f of fighters) {
      const [sx, sy] = toScreen(f.x, f.z);
      if (sx < -8 || sx > w + 8 || sy < -8 || sy > h + 8) continue;
      this.hsdHitTargets.push({ kind: 'fighter', id: f.id, label: f.label, sx, sy, priority: 2 });
      const isLocked = combat.mode === 'AA' && f.id === lockedAirId;
      const altDiffM = f.y - acY;
      const fCol = altDiffM < -300 ? '#ff4d4d' : altDiffM > 300 ? '#facc15' : '#f472b6';
      const relHdgRad = (f.headingRad ?? 0) - playerHdgRad;

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(relHdgRad);
      ctx.fillStyle = fCol;
      ctx.beginPath();
      ctx.moveTo(0, -7.8);
      ctx.lineTo(4.2, 5.6);
      ctx.lineTo(-4.2, 5.6);
      ctx.closePath();
      ctx.fill();
      // Crisp black center spine line showing exact nose-to-tail axis
      ctx.strokeStyle = '#050a0f';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -5.8);
      ctx.lineTo(0, 5.2);
      ctx.stroke();
      ctx.restore();

      if (isLocked) {
        ctx.strokeStyle = fCol;
        ctx.lineWidth = 1.3;
        ctx.strokeRect(sx - 8, sy - 8, 16, 16);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
    }

    // Draw own fired missiles / ordnance on HSD (bright green dots)
    for (const o of friendlyOrdnance) {
      const [sx, sy] = toScreen(o.x, o.z);
      if (sx < -6 || sx > w + 6 || sy < -6 || sy > h + 6) continue;
      ctx.fillStyle = '#39ff6a';
      ctx.beginPath();
      ctx.arc(sx, sy, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw incoming enemy missiles: spoofed/evaded = muted gray, active = F-15 SE2 blinking threat colors
    const blinkOn = Math.floor(performance.now() / 160) % 2 === 0;
    for (const m of incomingMissiles) {
      const [sx, sy] = toScreen(m.x, m.z);
      if (sx < -6 || sx > w + 6 || sy < -6 || sy > h + 6) continue;
      if (m.spoofed) {
        ctx.fillStyle = '#64748b';
      } else if (m.guidance === 'dual') {
        ctx.fillStyle = blinkOn ? '#ffe033' : '#ff3333';
      } else if (m.guidance === 'radar') {
        ctx.fillStyle = blinkOn ? '#ff3333' : 'rgba(255, 51, 51, 0.35)';
      } else {
        ctx.fillStyle = blinkOn ? '#ffe033' : 'rgba(255, 224, 51, 0.35)';
      }
      ctx.beginPath();
      ctx.arc(sx, sy, m.spoofed ? 2.6 : 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ownship F-15 symbol
    ctx.strokeStyle = '#5dff9e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx, cy + 6);
    ctx.moveTo(cx - 6, cy + 1);
    ctx.lineTo(cx + 6, cy + 1);
    ctx.moveTo(cx - 3, cy + 5);
    ctx.lineTo(cx + 3, cy + 5);
    ctx.stroke();

    // Top heading label
    ctx.fillStyle = '#5dff9e';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${String(Math.round(headingDeg) % 360).padStart(3, '0')}°`, cx, 12);
    ctx.textAlign = 'left';
  }

  private drawRwr(combat: CombatAvionicsSnapshot): void {
    const ctx = this.rwrCtx;
    const w = this.rwrCanvas.width;
    const h = this.rwrCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = w * 0.44;

    ctx.fillStyle = '#04120b';
    ctx.fillRect(0, 0, w, h);

    // Outer & inner lethal rings
    ctx.strokeStyle = 'rgba(93, 255, 158, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(93, 255, 158, 0.22)';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.52, 0, Math.PI * 2);
    ctx.stroke();

    // Center crosshair
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy);
    ctx.lineTo(cx + 6, cy);
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx, cy + 6);
    ctx.stroke();

    // Plot RWR emitter symbols
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const c of combat.rwrContacts) {
      const ang = (c.relBearingDeg - 90) * DEG_TO_RAD;
      const distFrac = c.state === 'lock' || c.state === 'launch' ? 0.42 : 0.78;
      const px = cx + Math.cos(ang) * r * distFrac;
      const py = cy + Math.sin(ang) * r * distFrac;
      const col = c.state === 'launch' ? '#ff3b3b' : c.state === 'lock' ? '#ff7b3b' : '#5dff9e';
      ctx.fillStyle = col;
      ctx.fillText(c.code, px, py);
      if (c.state === 'lock' || c.state === 'launch') {
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.arc(px, py, 9, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (combat.rwrContacts.length === 0) {
      ctx.fillStyle = 'rgba(93, 255, 158, 0.45)';
      ctx.font = '9px monospace';
      ctx.fillText('CLEAR', cx, h - 10);
    }
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  }

  private drawTgp(
    acX: number,
    acY: number,
    acZ: number,
    combat: CombatAvionicsSnapshot,
    fighters: {
      id: string;
      x: number;
      y: number;
      z: number;
      headingRad: number;
      pitchRad: number;
      bankRad: number;
      label: string;
    }[],
  ): void {
    const ctx = this.tgpCtx;
    const w = this.tgpCanvas.width;
    const h = this.tgpCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.48;

    ctx.fillStyle = '#04120b';
    ctx.fillRect(0, 0, w, h);

    // Subtle FLIR scanlines & crosshair
    ctx.strokeStyle = 'rgba(93, 255, 158, 0.13)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 18);
    ctx.lineTo(cx, h - 34);
    ctx.moveTo(14, cy);
    ctx.lineTo(w - 14, cy);
    ctx.stroke();

    // Helper: 3D telephoto perspective projection from player eye (acX, acY, acZ) looking at target (tx, ty, tz)
    const makeProjector = (tx: number, ty: number, tz: number, focalPx: number) => {
      const dx = tx - acX;
      const dy = ty - acY;
      const dz = tz - acZ;
      const dist = Math.max(10, Math.hypot(dx, dy, dz));
      const fx = dx / dist;
      const fy = dy / dist;
      const fz = dz / dist;
      // Right = normalize(fwd x worldUp(0,1,0)) = (-fz, 0, fx)
      let rx = -fz;
      let rz = fx;
      const rLen = Math.hypot(rx, rz) || 1;
      rx /= rLen;
      rz /= rLen;
      // Up = right x fwd
      const ux = -rz * fy;
      const uy = rz * fx - rx * fz;
      const uz = rx * fy;

      const projectLocal = (lx: number, ly: number, lz: number): [number, number] | null => {
        // World offset from target center = (lx, ly, lz), relative to camera = (dx+lx, dy+ly, dz+lz)
        const vx = dx + lx;
        const vy = dy + ly;
        const vz = dz + lz;
        const depth = vx * fx + vy * fy + vz * fz;
        if (depth < 5) return null;
        const px = vx * rx + vz * rz;
        const py = vx * ux + vy * uy + vz * uz;
        return [cx + (px / depth) * focalPx, cy - (py / depth) * focalPx];
      };

      // Horizon line y offset in camera space (elevation angle = asin(fy))
      const horizonY = cy + (fy / Math.max(0.2, Math.sqrt(Math.max(0.04, 1 - fy * fy)))) * focalPx * 0.16;
      return { projectLocal, dist, horizonY };
    };

    const drawSegs = (
      proj: (x: number, y: number, z: number) => [number, number] | null,
      segs: [[number, number, number], [number, number, number]][],
      color: string,
      width = 1.4,
    ) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const [a, b] of segs) {
        const pa = proj(a[0], a[1], a[2]);
        const pb = proj(b[0], b[1], b[2]);
        if (!pa || !pb) continue;
        ctx.moveTo(pa[0], pa[1]);
        ctx.lineTo(pb[0], pb[1]);
      }
      ctx.stroke();
    };

    // === A/A MODE: Zoomed 3D enemy fighter view from player's viewpoint ===
    if (combat.mode === 'AA') {
      const airTgt = combat.lockedAirTarget;
      if (!airTgt) {
        ctx.strokeStyle = 'rgba(93, 255, 158, 0.45)';
        ctx.strokeRect(cx - 20, cy - 20, 40, 40);
        ctx.fillStyle = '#5dff9e';
        ctx.font = '10.5px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('NO A/A TARGET', cx, cy + 4);
        ctx.textAlign = 'left';
        return;
      }

      const fObj = fighters.find((f) => f.id === airTgt.id);
      const tx = fObj ? fObj.x : airTgt.pos.x;
      const ty = fObj ? fObj.y : airTgt.pos.y;
      const tz = fObj ? fObj.z : airTgt.pos.z;
      const hdg = fObj ? fObj.headingRad : 0;
      const pitch = fObj ? fObj.pitchRad : 0;
      const bank = fObj ? fObj.bankRad : 0;

      const distM = Math.max(80, Math.hypot(tx - acX, ty - acY, tz - acZ));
      // Auto-telephoto zoom so fighter fills ~28-55 px nicely (classic F-15 SE2 look)
      const focalPx = Math.max(900, Math.min(24000, distM * 2.5));
      const zoomX = Math.max(2, Math.min(24, Math.round(focalPx / 600)));
      const { projectLocal, horizonY } = makeProjector(tx, ty, tz, focalPx);

      // Draw horizon line in background
      if (horizonY > 18 && horizonY < h - 32) {
        ctx.strokeStyle = 'rgba(93, 255, 158, 0.25)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(8, horizonY);
        ctx.lineTo(w - 8, horizonY);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Transform local fighter coordinates (nose -Z, right +X, up +Y) by (bank -> pitch -> heading)
      const ch = Math.cos(-hdg);
      const sh = Math.sin(-hdg);
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      const cb = Math.cos(-bank);
      const sb = Math.sin(-bank);
      const xform = (x: number, y: number, z: number): [number, number, number] => {
        // Roll
        const x1 = x * cb - y * sb;
        const y1 = x * sb + y * cb;
        const z1 = z;
        // Pitch
        const x2 = x1;
        const y2 = y1 * cp - z1 * sp;
        const z2 = y1 * sp + z1 * cp;
        // Yaw (heading)
        return [x2 * ch + z2 * sh, y2, -x2 * sh + z2 * ch];
      };
      const projFighter = (x: number, y: number, z: number) => {
        const [wx, wy, wz] = xform(x, y, z);
        return projectLocal(wx, wy, wz);
      };

      // 3D swept-wing twin-tail fighter wireframe (meters, ~17m long, 12m span)
      const fighterSegs: [[number, number, number], [number, number, number]][] = [
        // Fuselage spine & nose
        [[0, 0, -9], [0, 0.7, -3.5]],
        [[0, 0.7, -3.5], [0, 0.5, 7]],
        [[0, 0, -9], [0, -0.5, -2]],
        [[0, -0.5, -2], [0, -0.4, 7]],
        // Canopy
        [[0, 0.5, -5.5], [0, 1.35, -3]],
        [[0, 1.35, -3], [0, 0.7, -0.5]],
        // Main swept wings
        [[-1.2, 0, -2.5], [-6.2, -0.2, 2.5]],
        [[-6.2, -0.2, 2.5], [-6.2, -0.2, 4.2]],
        [[-6.2, -0.2, 4.2], [-1.5, 0, 4.5]],
        [[1.2, 0, -2.5], [6.2, -0.2, 2.5]],
        [[6.2, -0.2, 2.5], [6.2, -0.2, 4.2]],
        [[6.2, -0.2, 4.2], [1.5, 0, 4.5]],
        // Horizontal tailplanes
        [[-1.4, 0, 5.2], [-3.8, 0, 7.2]],
        [[-3.8, 0, 7.2], [-1.4, 0, 7.6]],
        [[1.4, 0, 5.2], [3.8, 0, 7.2]],
        [[3.8, 0, 7.2], [1.4, 0, 7.6]],
        // Twin canted vertical tails
        [[-1.1, 0.3, 4.0], [-1.6, 2.8, 6.8]],
        [[-1.6, 2.8, 6.8], [-1.1, 0.3, 7.4]],
        [[1.1, 0.3, 4.0], [1.6, 2.8, 6.8]],
        [[1.6, 2.8, 6.8], [1.1, 0.3, 7.4]],
      ];
      drawSegs(projFighter, fighterSegs, '#ff6b6b', 1.5);

      // Glowing afterburner exhaust dots
      for (const ex of [-0.7, 0.7]) {
        const pe = projFighter(ex, 0, 7.8);
        if (pe) {
          ctx.fillStyle = '#ffd166';
          ctx.beginPath();
          ctx.arc(pe[0], pe[1], 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Corner tracking brackets
      ctx.strokeStyle = '#ff5c5c';
      ctx.lineWidth = 1.2;
      const b = 28;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(cx + sx * b, cy + sy * (b - 8));
        ctx.lineTo(cx + sx * b, cy + sy * b);
        ctx.lineTo(cx + sx * (b - 8), cy + sy * b);
        ctx.stroke();
      }

      ctx.fillStyle = '#ff6b6b';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(`A/A ${airTgt.label.slice(0, 17).toUpperCase()}`, 8, 14);
      ctx.fillStyle = '#8fffbc';
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${zoomX}×`, w - 8, 14);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#5dff9e';
      ctx.font = '9.5px monospace';
      ctx.fillText(
        `RNG ${airTgt.slantRangeNm.toFixed(1)} NM   BRG ${String(Math.round(airTgt.bearingDeg) % 360).padStart(3, '0')}°`,
        8,
        h - 22,
      );
      ctx.fillText(`FL${String(Math.round(airTgt.altFt / 100)).padStart(3, '0')}   ${Math.round(airTgt.speedKt)} KT`, 8, h - 10);
      return;
    }

    // === NAV / RTB MODE: Zoomed 3D friendly airbase / carrier from player's viewpoint ===
    if (combat.mode === 'NAV' && combat.rtbHudTarget) {
      const rtb = combat.rtbHudTarget;
      const ap = this.airports.find((a) => a.icao === rtb.icao);
      const tx = ap ? ap.x : acX;
      const ty = ap ? ap.elevationM : 0;
      const tz = ap ? ap.z : acZ;
      const distM = Math.max(80, rtb.rangeNm * 1852);
      const zoomX = distM > 20000 ? 18 : distM > 8000 ? 10 : distM > 2500 ? 5 : 2;
      const focalPx = Math.min(26000, Math.max(240, distM * 0.22));
      const { projectLocal, horizonY } = makeProjector(tx, ty + 8, tz, focalPx);

      // Subtle horizon
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.max(18, Math.min(h - 32, horizonY)));
      ctx.lineTo(w, Math.max(18, Math.min(h - 32, horizonY)));
      ctx.stroke();

      // Project runway or carrier deck oriented along real runway heading
      const rwy = ap?.runways[0];
      const hdgRad = ((rwy?.ends[0]?.headingDeg ?? 0) * Math.PI) / 180;
      const fwdX = Math.sin(hdgRad);
      const fwdZ = -Math.cos(hdgRad);
      const rgtX = -fwdZ;
      const rgtZ = fwdX;
      const halfL = ap?.type === 'carrier' ? 160 : Math.min(1400, (rwy?.lengthM ?? 2400) * 0.45);
      const halfW = ap?.type === 'carrier' ? 38 : Math.max(22, (rwy?.widthM ?? 45) * 0.55);
      const toW = (u: number, v: number, y = 0): [number, number, number] => [
        u * fwdX + v * rgtX,
        y,
        u * fwdZ + v * rgtZ,
      ];

      const rwySegs: [[number, number, number], [number, number, number]][] = [
        [toW(-halfL, -halfW), toW(halfL, -halfW)],
        [toW(halfL, -halfW), toW(halfL, halfW)],
        [toW(halfL, halfW), toW(-halfL, halfW)],
        [toW(-halfL, halfW), toW(-halfL, -halfW)],
        // Centerline
        [toW(-halfL * 0.9, 0), toW(halfL * 0.9, 0)],
        // Control tower / island
        [toW(0, halfW * 1.6, 0), toW(0, halfW * 1.6, 36)],
        [toW(-24, halfW * 1.6, 36), toW(24, halfW * 1.6, 36)],
      ];
      drawSegs(projectLocal, rwySegs, '#22d3ee', 1.6);

      // Cyan RTB corner brackets
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.2;
      const b = 28;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(cx + sx * b, cy + sy * (b - 8));
        ctx.lineTo(cx + sx * b, cy + sy * b);
        ctx.lineTo(cx + sx * (b - 8), cy + sy * b);
        ctx.stroke();
      }

      ctx.fillStyle = '#22d3ee';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(`RTB ${rtb.icao} ${(ap?.name ?? '').slice(0, 12).toUpperCase()}`, 8, 14);
      ctx.fillStyle = '#a5f3fc';
      ctx.font = '9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${zoomX}×`, w - 8, 14);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#67e8f9';
      ctx.font = '9.5px monospace';
      const brgDeg = ((Math.atan2(tx - acX, -(tz - acZ)) * 180) / Math.PI + 360) % 360;
      ctx.fillText(
        `RNG ${rtb.rangeNm.toFixed(1)} NM   BRG ${String(Math.round(brgDeg) % 360).padStart(3, '0')}°`,
        8,
        h - 22,
      );
      ctx.fillText(`ELEV ${Math.round(ty * 3.28084)} FT   FRIENDLY BASE`, 8, h - 10);
      return;
    }

    // === A/G MODE: Zoomed 3D ground target complex from player's viewpoint ===
    const lt = combat.lockedTarget;
    if (!lt) {
      ctx.strokeStyle = 'rgba(93, 255, 158, 0.45)';
      ctx.strokeRect(cx - 20, cy - 20, 40, 40);
      ctx.fillStyle = '#5dff9e';
      ctx.font = '10.5px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('NO TARGET LOCKED', cx, cy + 4);
      ctx.textAlign = 'left';
      return;
    }

    const t = lt.target;
    const distM = Math.max(120, Math.hypot(t.x - acX, t.elevationM - acY, t.z - acZ));
    // Telephoto lens auto-zooms so the target complex fills ~50-80 px
    const focalPx = Math.max(400, Math.min(18000, distM * 0.42));
    const zoomX = Math.max(2, Math.min(20, Math.round(focalPx / 500)));
    const { projectLocal, horizonY } = makeProjector(t.x, t.elevationM + 8, t.z, focalPx);

    // Draw perspective ground horizon
    if (horizonY > 18 && horizonY < h - 32) {
      ctx.strokeStyle = 'rgba(93, 255, 158, 0.28)';
      ctx.beginPath();
      ctx.moveTo(6, horizonY);
      ctx.lineTo(w - 6, horizonY);
      ctx.stroke();
    }

    // Rotate target local coordinates by target.headingDeg around Y
    const th = -(t.headingDeg ?? 0) * DEG_TO_RAD;
    const ct = Math.cos(th);
    const st = Math.sin(th);
    const projTgt = (x: number, y: number, z: number) => projectLocal(x * ct + z * st, y, -x * st + z * ct);

    const addBox = (
      segs: [[number, number, number], [number, number, number]][],
      ox: number,
      oy: number,
      oz: number,
      sx: number,
      sy: number,
      sz: number,
    ) => {
      const hx = sx * 0.5;
      const hz = sz * 0.5;
      const p: [number, number, number][] = [
        [ox - hx, oy, oz - hz],
        [ox + hx, oy, oz - hz],
        [ox + hx, oy, oz + hz],
        [ox - hx, oy, oz + hz],
        [ox - hx, oy + sy, oz - hz],
        [ox + hx, oy + sy, oz - hz],
        [ox + hx, oy + sy, oz + hz],
        [ox - hx, oy + sy, oz + hz],
      ];
      for (let i = 0; i < 4; i++) {
        segs.push([p[i], p[(i + 1) % 4]]);
        segs.push([p[i + 4], p[((i + 1) % 4) + 4]]);
        segs.push([p[i], p[i + 4]]);
      }
    };

    // Subtle ground reference pad
    const padSegs: [[number, number, number], [number, number, number]][] = [
      [[-85, 0, -85], [85, 0, -85]],
      [[85, 0, -85], [85, 0, 85]],
      [[85, 0, 85], [-85, 0, 85]],
      [[-85, 0, 85], [-85, 0, -85]],
    ];
    drawSegs(projTgt, padSegs, 'rgba(93, 255, 158, 0.25)', 1);

    const segs: [[number, number, number], [number, number, number]][] = [];
    const cat = t.category as string;
    if (cat === 'sam_site' || cat === 'radar_site') {
      // Central radar tower + dish + 6 perimeter launchers
      addBox(segs, 0, 0, 0, 18, 16, 18);
      segs.push([[0, 16, 0], [0, 30, 0]]);
      segs.push([[-14, 28, 0], [14, 28, 0]]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const lx = Math.cos(a) * 58;
        const lz = Math.sin(a) * 58;
        addBox(segs, lx, 0, lz, 14, 8, 14);
        segs.push([[lx, 8, lz], [lx + Math.cos(a) * 14, 22, lz + Math.sin(a) * 14]]);
      }
    } else if (cat === 'oil_refinery') {
      // Storage tanks + cracking tower + tall smokestack
      addBox(segs, -40, 0, -20, 32, 22, 32);
      addBox(segs, 10, 0, -20, 32, 22, 32);
      addBox(segs, -15, 0, 32, 48, 18, 28);
      addBox(segs, 48, 0, 12, 12, 62, 12);
    } else if (cat === 'naval_vessel' || cat === 'warship') {
      // 3D warship hull + superstructure + mast
      segs.push(
        [[0, 4, -85], [-18, 4, -30]],
        [[-18, 4, -30], [-16, 4, 75]],
        [[-16, 4, 75], [16, 4, 75]],
        [[16, 4, 75], [18, 4, -30]],
        [[18, 4, -30], [0, 4, -85]],
      );
      addBox(segs, 0, 4, -10, 22, 20, 44);
      addBox(segs, 0, 24, -6, 12, 14, 18);
      segs.push([[0, 38, -6], [0, 56, -6]]);
    } else if (cat === 'bridge') {
      // 3D bridge deck & piers
      addBox(segs, 0, 18, 0, 24, 6, 150);
      addBox(segs, 0, 0, -45, 16, 18, 10);
      addBox(segs, 0, 0, 0, 16, 18, 10);
      addBox(segs, 0, 0, 45, 16, 18, 10);
    } else {
      // Hardened bunker / HAS hangars / ammo depot / Scud
      addBox(segs, -34, 0, 0, 42, 20, 56);
      addBox(segs, 34, 0, 0, 42, 20, 56);
      addBox(segs, 0, 0, -46, 36, 14, 24);
    }

    drawSegs(projTgt, segs, lt.destroyed ? '#ff5c5c' : '#7cffb2', 1.45);

    // Corner tracking brackets
    ctx.strokeStyle = lt.destroyed ? '#ff5c5c' : '#5dff9e';
    ctx.lineWidth = 1.2;
    const b = 26;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(cx + sx * b, cy + sy * (b - 8));
      ctx.lineTo(cx + sx * b, cy + sy * b);
      ctx.lineTo(cx + sx * (b - 8), cy + sy * b);
      ctx.stroke();
    }

    // Target intel telemetry header & footer
    const isActiveObj = t.id === combat.activeObjectiveId;
    const objTag =
      isActiveObj && combat.activeObjectiveRole === 'primary'
        ? '★PRI '
        : isActiveObj && combat.activeObjectiveRole === 'secondary'
          ? '★SEC '
          : '';
    ctx.fillStyle = objTag === '★SEC ' ? '#38bdf8' : '#ffd166';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(`${objTag}${t.name}`.slice(0, 21).toUpperCase(), 8, 14);
    ctx.fillStyle = '#8fffbc';
    ctx.font = '9px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${zoomX}×`, w - 8, 14);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#5dff9e';
    ctx.font = '9.5px monospace';
    ctx.fillText(`RNG ${lt.slantRangeNm.toFixed(1)} NM   BRG ${String(Math.round(lt.bearingDeg) % 360).padStart(3, '0')}°`, 8, h - 22);
    ctx.fillText(`DEF ${t.samType} (${t.samRangeKm}km)  ${t.points} PTS`, 8, h - 10);
    if (lt.destroyed) {
      ctx.fillStyle = '#ff4d4d';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('DESTROYED', cx, cy + 4);
      ctx.textAlign = 'left';
    }
  }
}
