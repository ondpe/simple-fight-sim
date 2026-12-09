import type { CombatAvionicsSnapshot, MasterMode } from '../combat/avionics';
import { DEG_TO_RAD, M_TO_NM } from '../physics/atmosphere';
import type { AircraftTelemetry } from '../physics/fdm';
import type { AirportData, MilitaryTargetData } from '../world/types';

export interface MfdPanelCallbacks {
  onModeCycle: () => void;
  onTargetCycle: (dir: 1 | -1) => void;
  onTargetNearest: () => void;
  onRadarRangeCycle: (dir: 1 | -1) => void;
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
    rngMinus.title = 'Decrease radar range ([)';
    rngMinus.onclick = () => callbacks.onRadarRangeCycle(-1);

    this.rangeLabel = document.createElement('span');
    this.rangeLabel.className = 'mfd-title';
    this.rangeLabel.textContent = 'HSD 40NM';

    const rngPlus = document.createElement('button');
    rngPlus.className = 'mfd-btn';
    rngPlus.textContent = '+';
    rngPlus.title = 'Increase radar range (])';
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
    this.hsdCtx = this.hsdCanvas.getContext('2d')!;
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
    prevBtn.title = 'Previous target (Shift+T)';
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
    acZ: number,
    tel: AircraftTelemetry,
    combat: CombatAvionicsSnapshot,
    destroyedIds: Set<string>,
    fighters: { id: string; x: number; z: number; label: string }[] = [],
    incomingMissiles: { x: number; z: number }[] = [],
  ): void {
    this.sweepAngle = (this.sweepAngle + dt * 1.9) % (Math.PI * 2);
    this.rangeLabel.textContent = `HSD ${combat.radarRangeNm}NM`;
    const modeLabel: Record<MasterMode, string> = { NAV: 'NAV', AA: 'A/A', AG: 'A/G' };
    this.modeBtn.textContent = modeLabel[combat.mode];

    this.drawHsd(acX, acZ, tel.headingDeg, combat, destroyedIds, fighters, incomingMissiles);
    this.drawRwr(combat);
    this.drawTgp(combat);
  }

  private drawHsd(
    acX: number,
    acZ: number,
    headingDeg: number,
    combat: CombatAvionicsSnapshot,
    destroyedIds: Set<string>,
    fighters: { id: string; x: number; z: number; label: string }[],
    incomingMissiles: { x: number; z: number }[],
  ): void {
    const ctx = this.hsdCtx;
    const w = this.hsdCanvas.width;
    const h = this.hsdCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.62;
    const maxR = h * 0.54;
    const rangeM = combat.radarRangeNm / M_TO_NM;
    const pxPerM = maxR / rangeM;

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

    // Draw SAM threat rings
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
    ctx.restore();

    // Draw airports & carrier
    ctx.font = '9px monospace';
    for (const ap of this.airports) {
      const [sx, sy] = toScreen(ap.x, ap.z);
      if (sx < -6 || sx > w + 6 || sy < -6 || sy > h + 6) continue;
      const color = ap.type === 'carrier' ? '#38bdf8' : ap.faction === 'enemy' ? '#f59e0b' : '#22d3ee';
      ctx.fillStyle = color;
      ctx.fillRect(sx - 2.5, sy - 2.5, 5, 5);
      if (ap.type === 'carrier' || ap.type === 'large_airport') {
        ctx.fillText(ap.icao, sx + 4, sy + 3);
      }
    }

    // Draw military targets
    const lockedId = combat.lockedTarget?.target.id;
    for (const t of this.targets) {
      if (destroyedIds.has(t.id)) continue;
      const [sx, sy] = toScreen(t.x, t.z);
      if (sx < -6 || sx > w + 6 || sy < -6 || sy > h + 6) continue;
      const isLocked = t.id === lockedId;
      ctx.strokeStyle = isLocked ? '#ffd166' : '#facc15';
      ctx.fillStyle = isLocked ? '#ffd166' : 'rgba(250, 204, 21, 0.7)';
      ctx.beginPath();
      ctx.moveTo(sx, sy - 4);
      ctx.lineTo(sx + 4, sy);
      ctx.lineTo(sx, sy + 4);
      ctx.lineTo(sx - 4, sy);
      ctx.closePath();
      ctx.fill();
      if (isLocked && combat.mode !== 'AA') {
        ctx.strokeRect(sx - 7, sy - 7, 14, 14);
        // Bearing cue line from ownship to locked target
        ctx.strokeStyle = 'rgba(255, 209, 102, 0.45)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
    }

    // Draw live enemy fighters (red chevrons)
    const lockedAirId = combat.lockedAirTarget?.id;
    for (const f of fighters) {
      const [sx, sy] = toScreen(f.x, f.z);
      if (sx < -6 || sx > w + 6 || sy < -6 || sy > h + 6) continue;
      const isLocked = combat.mode === 'AA' && f.id === lockedAirId;
      ctx.fillStyle = '#ff4d4d';
      ctx.strokeStyle = '#ff4d4d';
      ctx.beginPath();
      ctx.moveTo(sx, sy - 5);
      ctx.lineTo(sx + 4.5, sy + 4);
      ctx.lineTo(sx - 4.5, sy + 4);
      ctx.closePath();
      ctx.fill();
      if (isLocked) {
        ctx.strokeRect(sx - 7, sy - 7, 14, 14);
        ctx.strokeStyle = 'rgba(255, 77, 77, 0.5)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
    }

    // Draw incoming enemy missiles (bright flashing red dots)
    for (const m of incomingMissiles) {
      const [sx, sy] = toScreen(m.x, m.z);
      if (sx < -6 || sx > w + 6 || sy < -6 || sy > h + 6) continue;
      ctx.fillStyle = '#ff2222';
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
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

  private drawTgp(combat: CombatAvionicsSnapshot): void {
    const ctx = this.tgpCtx;
    const w = this.tgpCanvas.width;
    const h = this.tgpCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.48;

    ctx.fillStyle = '#04120b';
    ctx.fillRect(0, 0, w, h);

    // FLIR scanline grid
    ctx.strokeStyle = 'rgba(93, 255, 158, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 18);
    ctx.lineTo(cx, h - 42);
    ctx.moveTo(16, cy);
    ctx.lineTo(w - 16, cy);
    ctx.stroke();

    // Targeting reticle brackets
    ctx.strokeStyle = '#5dff9e';
    ctx.lineWidth = 1.4;
    const b = 22;
    ctx.strokeRect(cx - b, cy - b, b * 2, b * 2);

    const lt = combat.lockedTarget;
    if (!lt) {
      ctx.fillStyle = '#5dff9e';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('NO TARGET LOCKED', cx, cy + 4);
      ctx.textAlign = 'left';
      return;
    }

    const t = lt.target;
    // Draw schematic FLIR silhouette of locked target category
    ctx.strokeStyle = lt.destroyed ? '#ff5c5c' : '#7cffb2';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (t.category === 'sam_site' || t.category === 'radar_site') {
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.moveTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
        ctx.lineTo(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20);
      }
    } else if (t.category === 'oil_refinery') {
      ctx.arc(cx - 10, cy + 4, 6, 0, Math.PI * 2);
      ctx.arc(cx + 4, cy + 4, 6, 0, Math.PI * 2);
      ctx.moveTo(cx + 14, cy + 12);
      ctx.lineTo(cx + 14, cy - 14);
    } else if (t.category === 'naval_vessel') {
      ctx.moveTo(cx - 22, cy + 4);
      ctx.lineTo(cx + 16, cy + 4);
      ctx.lineTo(cx + 24, cy - 2);
      ctx.lineTo(cx - 18, cy - 2);
      ctx.closePath();
    } else {
      // Bunker / HAS / Scud / Bridge / Depot
      ctx.rect(cx - 16, cy - 8, 32, 16);
      ctx.moveTo(cx - 16, cy);
      ctx.lineTo(cx + 16, cy);
    }
    ctx.stroke();

    // Target intel telemetry footer
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(t.name.slice(0, 24).toUpperCase(), 8, 14);

    ctx.fillStyle = '#5dff9e';
    ctx.font = '9.5px monospace';
    ctx.fillText(`RNG ${lt.slantRangeNm.toFixed(1)} NM   BRG ${String(Math.round(lt.bearingDeg) % 360).padStart(3, '0')}°`, 8, h - 26);
    ctx.fillText(`DEF ${t.samType} (${t.samRangeKm}km)  ${t.points} PTS`, 8, h - 12);
    if (lt.destroyed) {
      ctx.fillStyle = '#ff4d4d';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('DESTROYED', cx, cy + 4);
      ctx.textAlign = 'left';
    }
  }
}
