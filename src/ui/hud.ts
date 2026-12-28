import type { CombatAvionicsSnapshot } from '../combat/avionics';
import type { IlsReading } from '../nav/ils';
import type { AircraftTelemetry } from '../physics/fdm';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  text?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface HudObjectiveCue {
  kind: 'primary' | 'secondary' | 'rtb';
  label: string;
  bearingDeg: number;
  distNm: number;
}

export class FlightHud {
  private readonly svg: SVGSVGElement;
  visible = true;
  private lookFade = 1;
  private nightMode = false;

  private pitchGroup!: SVGGElement;
  private bankPointer!: SVGPolygonElement;
  private fpvGroup!: SVGGElement;
  private iasBoxText!: SVGTextElement;
  private altBoxText!: SVGTextElement;
  private aglBoxText!: SVGTextElement;
  private hdgBoxText!: SVGTextElement;

  // F-15E Combat HUD elements
  private machText!: SVGTextElement;
  private gLoadText!: SVGTextElement;
  private aoaText!: SVGTextElement;
  private abBadge!: SVGTextElement;
  private modeText!: SVGTextElement;
  private weaponText!: SVGTextElement;
  private fuelText!: SVGTextElement;
  private tgtReadoutLine1!: SVGTextElement;
  private tgtReadoutLine2!: SVGTextElement;
  private tdBoxGroup!: SVGGElement;
  private tdBoxRect!: SVGRectElement;
  private tdBoxHex!: SVGPolygonElement;
  private tdBoxArrow!: SVGPolygonElement;
  private tdBoxLabel!: SVGTextElement;
  private ordnanceLayer!: SVGGElement;
  private ccipGroup!: SVGGElement;
  private ccipLine!: SVGLineElement;
  private ccipRing!: SVGCircleElement;
  private ccipDot!: SVGCircleElement;
  private ccipLabel!: SVGTextElement;
  private agMissileGroup!: SVGGElement;
  private agMissileSteering!: SVGLineElement;
  private agMissileGate!: SVGGElement;
  private agMissileRing!: SVGCircleElement;
  private agMissileLabel!: SVGTextElement;
  private aaReticle!: SVGGElement;
  private aaReticleRing!: SVGCircleElement;
  private rwrAlertText!: SVGTextElement;
  private combatToastText!: SVGTextElement;
  private cmText!: SVGTextElement;
  private gearHudText!: SVGTextElement;
  private flapsHudText!: SVGTextElement;
  private scoreText!: SVGTextElement;
  private gLocOverlay!: SVGRectElement;

  // ILS overlay elements (shown only in NAV mode)
  private ilsGroup!: SVGGElement;
  private ilsLabel!: SVGTextElement;
  private ilsSub!: SVGTextElement;
  private apFmaLabel!: SVGTextElement;
  private windArrow!: SVGGElement;
  private windText!: SVGTextElement;
  private locDiamond!: SVGPolygonElement;
  private gsDiamond!: SVGPolygonElement;
  private gsScaleGroup!: SVGGElement;

  // Mission objective steering caret below top heading box
  private objCueGroup!: SVGGElement;
  private objCueCaret!: SVGPolygonElement;
  private objCueText!: SVGTextElement;

  /** Pixels per degree in HUD viewBox (1200x700) matching ~62 deg vertical camera FOV */
  private readonly pxPerDeg = 700 / 62;

  constructor(svg: SVGSVGElement) {
    this.svg = svg;
    this.build();
  }

  private applyOpacity(): void {
    this.svg.style.opacity = this.visible ? this.lookFade.toFixed(2) : '0';
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.applyOpacity();
  }

  setNightMode(night: boolean): void {
    if (this.nightMode === night) return;
    this.nightMode = night;
    this.svg.classList.toggle('hud-night', night);
  }

  setLookFade(factor: number): void {
    const clamped = Math.max(0, Math.min(1, factor));
    if (Math.abs(clamped - this.lookFade) < 0.01) return;
    this.lookFade = clamped;
    this.applyOpacity();
  }

  private build(): void {
    this.svg.innerHTML = '';
    const cx = 600;
    const cy = 350;

    // Clipping window for pitch ladder so it stays crisp in the center
    const defs = el('defs', {});
    const clip = el('clipPath', { id: 'hud-pitch-clip' });
    clip.appendChild(el('rect', { x: 370, y: 120, width: 460, height: 420 }));
    defs.appendChild(clip);
    this.svg.appendChild(defs);

    // Pitch ladder + artificial horizon
    const pitchClipWrap = el('g', { 'clip-path': 'url(#hud-pitch-clip)' });
    this.pitchGroup = el('g', {});
    // Horizon line
    this.pitchGroup.appendChild(el('line', { x1: cx - 220, y1: cy, x2: cx - 35, y2: cy, stroke: '#5dff9e', 'stroke-width': 2 }));
    this.pitchGroup.appendChild(el('line', { x1: cx + 35, y1: cy, x2: cx + 220, y2: cy, stroke: '#5dff9e', 'stroke-width': 2 }));

    for (let deg = -30; deg <= 30; deg += 5) {
      if (deg === 0) continue;
      const y = cy - deg * this.pxPerDeg;
      const w = deg % 10 === 0 ? 75 : 45;
      const dash = deg < 0 ? '6,5' : 'none';
      const tickDir = deg > 0 ? 7 : -7;
      for (const side of [-1, 1]) {
        const xInner = cx + side * 28;
        const xOuter = cx + side * (28 + w);
        this.pitchGroup.appendChild(
          el('line', {
            x1: xInner,
            y1: y,
            x2: xOuter,
            y2: y,
            stroke: '#5dff9e',
            'stroke-width': 1.5,
            'stroke-dasharray': dash,
          }),
        );
        this.pitchGroup.appendChild(
          el('line', { x1: xOuter, y1: y, x2: xOuter, y2: y + tickDir, stroke: '#5dff9e', 'stroke-width': 1.5 }),
        );
      }
      if (deg % 10 === 0) {
        this.pitchGroup.appendChild(
          el('text', { x: cx - 118, y: y + 4, fill: '#5dff9e', 'font-size': 12, 'text-anchor': 'end', 'font-family': 'monospace' }, String(deg)),
        );
        this.pitchGroup.appendChild(
          el('text', { x: cx + 118, y: y + 4, fill: '#5dff9e', 'font-size': 12, 'text-anchor': 'start', 'font-family': 'monospace' }, String(deg)),
        );
      }
    }
    pitchClipWrap.appendChild(this.pitchGroup);
    this.svg.appendChild(pitchClipWrap);

    // Fixed boresight (nose watermark)
    this.svg.appendChild(
      el('path', {
        d: `M ${cx - 24} ${cy} L ${cx - 8} ${cy} L ${cx} ${cy + 7} L ${cx + 8} ${cy} L ${cx + 24} ${cy}`,
        fill: 'none',
        stroke: '#5dff9e',
        'stroke-width': 2,
      }),
    );

    // Flight Path Vector (FPV) symbol
    this.fpvGroup = el('g', { transform: `translate(${cx} ${cy})` });
    this.fpvGroup.appendChild(el('circle', { cx: 0, cy: 0, r: 8, fill: 'none', stroke: '#7cffb2', 'stroke-width': 2 }));
    this.fpvGroup.appendChild(el('line', { x1: -22, y1: 0, x2: -8, y2: 0, stroke: '#7cffb2', 'stroke-width': 2 }));
    this.fpvGroup.appendChild(el('line', { x1: 8, y1: 0, x2: 22, y2: 0, stroke: '#7cffb2', 'stroke-width': 2 }));
    this.fpvGroup.appendChild(el('line', { x1: 0, y1: -8, x2: 0, y2: -17, stroke: '#7cffb2', 'stroke-width': 2 }));
    this.svg.appendChild(this.fpvGroup);

    // Bank angle arc at top
    const bankR = 175;
    for (const ang of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) {
      const rad = ((ang - 90) * Math.PI) / 180;
      const len = ang % 30 === 0 ? 10 : 6;
      const x1 = cx + bankR * Math.cos(rad);
      const y1 = cy + bankR * Math.sin(rad);
      const x2 = cx + (bankR + len) * Math.cos(rad);
      const y2 = cy + (bankR + len) * Math.sin(rad);
      this.svg.appendChild(el('line', { x1, y1, x2, y2, stroke: '#5dff9e', 'stroke-width': ang === 0 ? 2.2 : 1.3 }));
    }
    this.bankPointer = el('polygon', {
      points: `${cx},${cy - bankR + 2} ${cx - 6},${cy - bankR + 12} ${cx + 6},${cy - bankR + 12}`,
      fill: '#5dff9e',
    });
    this.svg.appendChild(this.bankPointer);

    // Digital HUD side boxes (IAS, ALT/AGL, HDG)
    this.svg.appendChild(el('rect', { x: 255, y: cy - 18, width: 78, height: 36, rx: 3, fill: 'rgba(6,14,10,0.45)', stroke: '#5dff9e', 'stroke-width': 1.4 }));
    this.iasBoxText = el('text', { x: 325, y: cy + 6, fill: '#5dff9e', 'font-size': 18, 'text-anchor': 'end', 'font-family': 'monospace', 'font-weight': '700' }, '0');
    this.svg.appendChild(this.iasBoxText);
    this.svg.appendChild(el('text', { x: 262, y: cy - 23, fill: '#5dff9e', 'font-size': 11, 'font-family': 'monospace' }, 'IAS KT'));

    this.svg.appendChild(el('rect', { x: 867, y: cy - 18, width: 92, height: 36, rx: 3, fill: 'rgba(6,14,10,0.45)', stroke: '#5dff9e', 'stroke-width': 1.4 }));
    this.altBoxText = el('text', { x: 952, y: cy + 6, fill: '#5dff9e', 'font-size': 18, 'text-anchor': 'end', 'font-family': 'monospace', 'font-weight': '700' }, '0');
    this.svg.appendChild(this.altBoxText);
    this.svg.appendChild(el('text', { x: 870, y: cy - 23, fill: '#5dff9e', 'font-size': 11, 'font-family': 'monospace' }, 'ALT FT'));
    this.aglBoxText = el('text', { x: 952, y: cy + 36, fill: '#8fffbc', 'font-size': 12, 'text-anchor': 'end', 'font-family': 'monospace' }, 'AGL 0');
    this.svg.appendChild(this.aglBoxText);

    this.svg.appendChild(el('rect', { x: cx - 38, y: 82, width: 76, height: 28, rx: 3, fill: 'rgba(6,14,10,0.45)', stroke: '#5dff9e', 'stroke-width': 1.4 }));
    this.hdgBoxText = el('text', { x: cx, y: 102, fill: '#5dff9e', 'font-size': 17, 'text-anchor': 'middle', 'font-family': 'monospace', 'font-weight': '700' }, '000°');
    this.svg.appendChild(this.hdgBoxText);

    // Objective steering bar (±45° around heading) + sliding triangle caret (PRI -> SEC -> Nearest Friendly Base)
    const steerY = 117;
    this.svg.appendChild(el('line', { x1: cx - 180, y1: steerY, x2: cx + 180, y2: steerY, stroke: 'rgba(93,255,158,0.38)', 'stroke-width': 1.2 }));
    for (const deg of [-45, -30, -15, 0, 15, 30, 45]) {
      const tx = cx + deg * 4;
      const h = deg === 0 ? 7 : deg % 30 === 0 ? 5 : 3;
      this.svg.appendChild(el('line', { x1: tx, y1: steerY - h, x2: tx, y2: steerY, stroke: 'rgba(93,255,158,0.55)', 'stroke-width': deg === 0 ? 1.8 : 1.1 }));
    }
    this.objCueGroup = el('g', { transform: `translate(${cx} ${steerY})`, visibility: 'hidden' });
    this.objCueCaret = el('polygon', { points: '0,2 -7,13 7,13', fill: '#ffd166', stroke: '#08120c', 'stroke-width': 1 });
    this.objCueText = el('text', { x: 0, y: 24, fill: '#ffd166', 'font-size': 10.5, 'text-anchor': 'middle', 'font-family': 'monospace', 'font-weight': '700' }, '');
    this.objCueGroup.append(this.objCueCaret, this.objCueText);
    this.svg.appendChild(this.objCueGroup);

    // ILS Localizer + Glideslope HUD guidance (shown only in NAV mode, cleanly above MFD console)
    this.ilsGroup = el('g', { visibility: 'hidden' });

    // Localizer horizontal bar above MFD console
    const locY = 462;
    this.ilsGroup.appendChild(el('line', { x1: cx - 120, y1: locY, x2: cx + 120, y2: locY, stroke: 'rgba(93,255,158,0.55)', 'stroke-width': 1.5 }));
    this.ilsGroup.appendChild(el('line', { x1: cx, y1: locY - 10, x2: cx, y2: locY + 10, stroke: '#5dff9e', 'stroke-width': 2 }));
    for (const d of [-100, -50, 50, 100]) {
      this.ilsGroup.appendChild(el('circle', { cx: cx + d, cy: locY, r: 3.2, fill: 'none', stroke: '#5dff9e', 'stroke-width': 1.5 }));
    }
    this.locDiamond = el('polygon', { points: '0,-9 9,0 0,9 -9,0', fill: '#ff52e5', stroke: '#ffffff', 'stroke-width': 1.2, transform: `translate(${cx} ${locY})` });
    this.ilsGroup.appendChild(this.locDiamond);

    // Glideslope vertical bar to the right of pitch ladder
    const gsX = 835;
    this.gsScaleGroup = el('g', {});
    this.gsScaleGroup.appendChild(el('line', { x1: gsX, y1: cy - 115, x2: gsX, y2: cy + 115, stroke: 'rgba(93,255,158,0.55)', 'stroke-width': 1.5 }));
    this.gsScaleGroup.appendChild(el('line', { x1: gsX - 10, y1: cy, x2: gsX + 10, y2: cy, stroke: '#5dff9e', 'stroke-width': 2 }));
    for (const d of [-96, -48, 48, 96]) {
      this.gsScaleGroup.appendChild(el('circle', { cx: gsX, cy: cy + d, r: 3.2, fill: 'none', stroke: '#5dff9e', 'stroke-width': 1.5 }));
    }
    this.gsDiamond = el('polygon', { points: '0,-9 9,0 0,9 -9,0', fill: '#ff52e5', stroke: '#ffffff', 'stroke-width': 1.2, transform: `translate(${gsX} ${cy})` });
    this.gsScaleGroup.appendChild(this.gsDiamond);
    this.ilsGroup.appendChild(this.gsScaleGroup);

    // ILS Station text box (right-aligned so it never clips off screen)
    this.ilsLabel = el('text', { x: 952, y: 120, fill: '#ff7ae9', 'font-size': 13, 'text-anchor': 'end', 'font-family': 'monospace', 'font-weight': '700' }, '');
    this.ilsSub = el('text', { x: 952, y: 138, fill: '#5dff9e', 'font-size': 11.5, 'text-anchor': 'end', 'font-family': 'monospace' }, '');
    this.ilsGroup.append(this.ilsLabel, this.ilsSub);

    this.svg.appendChild(this.ilsGroup);

    // Autopilot Flight Mode Annunciator (FMA) centered above HDG box
    this.apFmaLabel = el(
      'text',
      { x: cx, y: 74, fill: '#38bdf8', 'font-size': 12.5, 'text-anchor': 'middle', 'font-family': 'monospace', 'font-weight': '700' },
      '',
    );
    this.svg.appendChild(this.apFmaLabel);

    // Wind indicator hidden (arcade flight model ignores wind)
    const windBox = el('g', { transform: 'translate(294 278)', visibility: 'hidden' });
    windBox.appendChild(el('rect', { x: -40, y: -18, width: 102, height: 32, rx: 4, fill: 'rgba(6,14,10,0.42)', stroke: 'rgba(93,255,158,0.5)', 'stroke-width': 1.2 }));
    this.windArrow = el('g', { transform: 'translate(-22 -2) rotate(180)' });
    this.windArrow.appendChild(el('line', { x1: 0, y1: 9, x2: 0, y2: -9, stroke: '#5dff9e', 'stroke-width': 2 }));
    this.windArrow.appendChild(el('polygon', { points: '0,-11 -4,-4 4,-4', fill: '#5dff9e' }));
    windBox.appendChild(this.windArrow);
    this.windText = el('text', { x: -5, y: 2, fill: '#5dff9e', 'font-size': 11, 'font-family': 'monospace', 'font-weight': '700' }, 'CALM');
    windBox.appendChild(this.windText);
    this.svg.appendChild(windBox);

    // === F-15E Combat HUD Symbology ===
    // Left fighter data block (below IAS box): Mach, G-Load, AoA, AB, Master Mode, Weapon
    this.machText = el('text', { x: 256, y: cy + 38, fill: '#5dff9e', 'font-size': 13, 'font-family': 'monospace', 'font-weight': '700' }, 'M 0.00');
    this.gLoadText = el('text', { x: 256, y: cy + 56, fill: '#5dff9e', 'font-size': 13, 'font-family': 'monospace', 'font-weight': '700' }, 'G 1.0');
    this.aoaText = el('text', { x: 256, y: cy + 74, fill: '#8fffbc', 'font-size': 12, 'font-family': 'monospace' }, 'α 0.0°');
    this.abBadge = el('text', { x: 334, y: cy + 38, fill: '#ffae34', 'font-size': 13, 'font-family': 'monospace', 'font-weight': '800', visibility: 'hidden' }, 'AB');
    this.modeText = el('text', { x: 256, y: cy + 102, fill: '#7cffb2', 'font-size': 14, 'font-family': 'monospace', 'font-weight': '800' }, 'A/G');
    this.weaponText = el('text', { x: 256, y: cy + 119, fill: '#5dff9e', 'font-size': 11.5, 'font-family': 'monospace' }, 'MK-82 CCIP');
    this.svg.append(this.machText, this.gLoadText, this.aoaText, this.abBadge, this.modeText, this.weaponText);

    // Right fighter data block (below AGL): Fuel & Locked Target Readout
    this.fuelText = el('text', { x: 952, y: cy + 56, fill: '#5dff9e', 'font-size': 12.5, 'text-anchor': 'end', 'font-family': 'monospace', 'font-weight': '700' }, 'FUEL 100%');
    this.tgtReadoutLine1 = el('text', { x: 952, y: cy + 84, fill: '#ffd166', 'font-size': 12.5, 'text-anchor': 'end', 'font-family': 'monospace', 'font-weight': '700' }, '');
    this.tgtReadoutLine2 = el('text', { x: 952, y: cy + 101, fill: '#8fffbc', 'font-size': 11.5, 'text-anchor': 'end', 'font-family': 'monospace' }, '');
    this.svg.append(this.fuelText, this.tgtReadoutLine1, this.tgtReadoutLine2);

    // Subtle classic F-15 SE2 HUD combiner glass frame
    this.svg.appendChild(
      el('path', {
        d: 'M 238 515 L 238 112 L 385 68 L 815 68 L 962 112 L 962 515',
        fill: 'rgba(12, 30, 20, 0.06)',
        stroke: 'rgba(210, 245, 225, 0.24)',
        'stroke-width': 1.5,
      }),
    );

    // Target Designation Box (F-15 SE2: white square -> white hexagon in weapon range -> red hexagon in cannon range)
    this.tdBoxGroup = el('g', { visibility: 'hidden' });
    this.tdBoxRect = el('rect', { x: -16, y: -14, width: 32, height: 28, fill: 'none', stroke: '#ffffff', 'stroke-width': 2.1 });
    this.tdBoxHex = el('polygon', { points: '0,-19 17,-10 17,10 0,19 -17,10 -17,-10', fill: 'none', stroke: '#ffffff', 'stroke-width': 2.2, visibility: 'hidden' });
    this.tdBoxArrow = el('polygon', { points: '18,0 6,-7 6,7', fill: '#ffffff', visibility: 'hidden' });
    this.tdBoxLabel = el('text', { x: 0, y: -23, fill: '#ffffff', 'font-size': 11, 'text-anchor': 'middle', 'font-family': 'monospace', 'font-weight': '700' }, '');
    this.tdBoxGroup.append(this.tdBoxRect, this.tdBoxHex, this.tdBoxArrow, this.tdBoxLabel);
    this.svg.appendChild(this.tdBoxGroup);

    // In-flight ordnance HUD tracking squares (green = own weapons, yellow = enemy missiles)
    this.ordnanceLayer = el('g', {});
    this.svg.appendChild(this.ordnanceLayer);

    // CCIP / LGB Bomb Fall Line & Ground Impact Piper (Mk-82 / GBU-12)
    this.ccipGroup = el('g', { visibility: 'hidden' });
    this.ccipLine = el('line', { x1: cx, y1: cy, x2: cx, y2: cy + 80, stroke: '#5dff9e', 'stroke-width': 1.5, 'stroke-dasharray': '5,4' });
    this.ccipRing = el('circle', { cx: cx, cy: cy + 80, r: 14, fill: 'none', stroke: '#5dff9e', 'stroke-width': 1.8 });
    this.ccipDot = el('circle', { cx: cx, cy: cy + 80, r: 2.5, fill: '#5dff9e' });
    this.ccipLabel = el('text', { x: cx, y: cy + 106, fill: '#5dff9e', 'font-size': 10, 'text-anchor': 'middle', 'font-family': 'monospace', 'font-weight': '700' }, 'CCIP');
    this.ccipGroup.append(this.ccipLine, this.ccipRing, this.ccipDot, this.ccipLabel);
    this.svg.appendChild(this.ccipGroup);

    // Stand-Off Long-Range A/G Missile HUD (AGM-65D Maverick EO crosshair / AGM-88A HARM seeker)
    this.agMissileGroup = el('g', { visibility: 'hidden' });
    this.agMissileSteering = el('line', {
      x1: cx,
      y1: cy,
      x2: cx,
      y2: cy,
      stroke: 'rgba(93, 255, 158, 0.55)',
      'stroke-width': 1.3,
      'stroke-dasharray': '4,5',
      visibility: 'hidden',
    });
    this.agMissileGate = el('g', { transform: `translate(${cx} ${cy})` });
    // Maverick EO seeker crosshair with open center gate
    this.agMissileGate.append(
      el('line', { x1: -44, y1: 0, x2: -14, y2: 0, stroke: '#5dff9e', 'stroke-width': 1.6 }),
      el('line', { x1: 14, y1: 0, x2: 44, y2: 0, stroke: '#5dff9e', 'stroke-width': 1.6 }),
      el('line', { x1: 0, y1: -34, x2: 0, y2: -12, stroke: '#5dff9e', 'stroke-width': 1.6 }),
      el('line', { x1: 0, y1: 12, x2: 0, y2: 34, stroke: '#5dff9e', 'stroke-width': 1.6 }),
      el('rect', { x: -12, y: -10, width: 24, height: 20, fill: 'none', stroke: '#5dff9e', 'stroke-width': 1.4 }),
    );
    this.agMissileRing = el('circle', {
      cx,
      cy,
      r: 50,
      fill: 'none',
      stroke: '#ffd166',
      'stroke-width': 1.5,
      'stroke-dasharray': '6,5',
      visibility: 'hidden',
    });
    this.agMissileLabel = el(
      'text',
      { x: cx, y: cy + 52, fill: '#5dff9e', 'font-size': 10.5, 'text-anchor': 'middle', 'font-family': 'monospace', 'font-weight': '700' },
      'MAV EO',
    );
    this.agMissileGroup.append(this.agMissileSteering, this.agMissileGate, this.agMissileRing, this.agMissileLabel);
    this.svg.appendChild(this.agMissileGroup);

    // A/A Missile & Gun Reticle (wide BVR ASE circle for AIM-120, tight IR seeker circle for AIM-9M)
    this.aaReticle = el('g', { transform: `translate(${cx} ${cy})`, visibility: 'hidden' });
    this.aaReticleRing = el('circle', { cx: 0, cy: 0, r: 48, fill: 'none', stroke: 'rgba(93,255,158,0.68)', 'stroke-width': 1.6, 'stroke-dasharray': '8,6' });
    this.aaReticle.append(this.aaReticleRing, el('circle', { cx: 0, cy: 0, r: 2.5, fill: '#5dff9e' }));
    this.svg.appendChild(this.aaReticle);

    // RWR Threat Alert Banner + Combat Event Toast
    this.rwrAlertText = el('text', { x: cx, y: 160, fill: '#ff4d4d', 'font-size': 16, 'text-anchor': 'middle', 'font-family': 'monospace', 'font-weight': '800', visibility: 'hidden' }, '');
    this.combatToastText = el('text', { x: cx, y: 184, fill: '#ffd166', 'font-size': 14, 'text-anchor': 'middle', 'font-family': 'monospace', 'font-weight': '800', visibility: 'hidden' }, '');
    this.cmText = el('text', { x: 256, y: cy + 136, fill: '#8fffbc', 'font-size': 11, 'font-family': 'monospace' }, 'M61 940  CHF 30  FLR 30');
    this.gearHudText = el('text', { x: 256, y: cy + 154, fill: '#5dff9e', 'font-size': 11.5, 'font-family': 'monospace', 'font-weight': '700' }, 'GEAR DN');
    this.flapsHudText = el('text', { x: 364, y: cy + 154, fill: '#38bdf8', 'font-size': 11.5, 'font-family': 'monospace', 'font-weight': '700', visibility: 'hidden' }, '');
    this.scoreText = el('text', { x: 952, y: cy + 122, fill: '#7cffb2', 'font-size': 12, 'text-anchor': 'end', 'font-family': 'monospace', 'font-weight': '700' }, 'SCORE 0');
    this.svg.append(this.rwrAlertText, this.combatToastText, this.cmText, this.gearHudText, this.flapsHudText, this.scoreText);

    // G-LOC Blackout / Redout Screen Overlay
    this.gLocOverlay = el('rect', { x: 0, y: 0, width: 1200, height: 700, fill: '#000000', opacity: 0, 'pointer-events': 'none' });
    this.svg.appendChild(this.gLocOverlay);
  }

  update(
    t: AircraftTelemetry,
    _stickRoll: number,
    _stickPitch: number,
    _pointerLocked: boolean,
    ils: IlsReading | null,
    _destSummary: string | null = null,
    windFromDeg = 0,
    windSpeedKt = 0,
    apFmaText = '',
    combat: CombatAvionicsSnapshot | null = null,
    objectiveCue: HudObjectiveCue | null = null,
  ): void {
    if (!this.visible) return;
    const cx = 600;
    const cy = 350;

    const pitchPx = t.pitchDeg * this.pxPerDeg;
    this.pitchGroup.setAttribute(
      'transform',
      `rotate(${(-t.rollDeg).toFixed(2)} ${cx} ${cy}) translate(0 ${pitchPx.toFixed(1)})`,
    );
    const bankClamped = Math.max(-55, Math.min(55, t.rollDeg));
    this.bankPointer.setAttribute('transform', `rotate(${(-bankClamped).toFixed(1)} ${cx} ${cy})`);

    const fpvX = cx + Math.max(-220, Math.min(220, (t.fpvYawRad * 180 / Math.PI) * this.pxPerDeg));
    const fpvY = cy - Math.max(-180, Math.min(180, (t.fpvPitchRad * 180 / Math.PI) * this.pxPerDeg));
    this.fpvGroup.setAttribute('transform', `translate(${fpvX.toFixed(1)} ${fpvY.toFixed(1)})`);

    this.iasBoxText.textContent = `${Math.round(t.iasKt)}`;
    this.altBoxText.textContent = `${Math.round(t.altitudeFt)}`;
    const inNoe = !t.onGround && t.aglFt < 160 && t.aglFt > 5;
    this.aglBoxText.textContent = inNoe ? `AGL ${Math.round(t.aglFt)} • NOE` : `AGL ${Math.round(t.aglFt)}`;
    this.aglBoxText.setAttribute('fill', inNoe ? '#38bdf8' : '#8fffbc');
    this.hdgBoxText.textContent = `${String(Math.round(t.headingDeg) % 360).padStart(3, '0')}°`;
    this.apFmaLabel.textContent = apFmaText;

    // Mission objective steering triangle (PRI -> SEC -> Nearest Friendly Base)
    if (objectiveCue) {
      let rel = ((objectiveCue.bearingDeg - t.headingDeg + 540) % 360) - 180;
      const color =
        objectiveCue.kind === 'primary'
          ? '#ffd166'
          : objectiveCue.kind === 'secondary'
            ? '#38bdf8'
            : '#4ade80';
      const clamped = Math.max(-45, Math.min(45, rel));
      const cueX = cx + clamped * 4;
      this.objCueGroup.setAttribute('visibility', 'visible');
      this.objCueGroup.setAttribute('transform', `translate(${cueX.toFixed(1)} 117)`);
      if (rel < -45) {
        this.objCueCaret.setAttribute('points', '-10,7 2,1 2,13');
      } else if (rel > 45) {
        this.objCueCaret.setAttribute('points', '10,7 -2,1 -2,13');
      } else {
        this.objCueCaret.setAttribute('points', '0,2 -7,13 7,13');
      }
      this.objCueCaret.setAttribute('fill', color);
      this.objCueText.setAttribute('fill', color);
      this.objCueText.textContent = `${objectiveCue.label} ${objectiveCue.distNm.toFixed(0)}NM`;
    } else {
      this.objCueGroup.setAttribute('visibility', 'hidden');
    }

    // F-15E fighter telemetry readouts
    this.machText.textContent = `M ${t.mach.toFixed(2)}`;
    this.gLoadText.textContent = `G ${t.gLoad.toFixed(1)}`;
    this.gLoadText.setAttribute('fill', t.gLoad > 7.5 || t.gLoad < -2.2 ? '#ff5c5c' : '#5dff9e');
    this.aoaText.textContent = `α ${t.aoaDeg.toFixed(1)}°`;
    this.abBadge.setAttribute('visibility', t.afterburner ? 'visible' : 'hidden');
    this.fuelText.textContent = `FUEL ${Math.round(t.fuelPct)}%`;
    this.fuelText.setAttribute('fill', t.fuelPct < 15 ? '#ff5c5c' : '#5dff9e');

    // Retractable landing gear HUD indicator: show when DOWN / IN TRANSIT / WARNING, hide cleanly when UP
    if (t.gearPos > 0.9) {
      const overspeed = !t.onGround && t.iasKt > 265;
      this.gearHudText.textContent = overspeed ? '⚠ GEAR DN' : 'GEAR DN';
      this.gearHudText.setAttribute('fill', overspeed ? '#ff5c5c' : '#5dff9e');
      this.gearHudText.setAttribute('visibility', 'visible');
    } else if (t.gearPos < 0.1) {
      const lowApproach = !t.onGround && t.aglFt < 650 && t.iasKt < 180;
      if (lowApproach) {
        this.gearHudText.textContent = '⚠ GEAR';
        this.gearHudText.setAttribute('fill', '#ff5c5c');
        this.gearHudText.setAttribute('visibility', 'visible');
      } else {
        this.gearHudText.setAttribute('visibility', 'hidden');
      }
    } else {
      this.gearHudText.textContent = 'GEAR ---';
      this.gearHudText.setAttribute('fill', '#ffd166');
      this.gearHudText.setAttribute('visibility', 'visible');
    }

    // Fighter flaps are automatic at low airspeed — keep HUD uncluttered
    this.flapsHudText.setAttribute('visibility', 'hidden');

    // G-LOC blackout / redout vignette
    if (Math.abs(t.gEffect) > 0.02) {
      this.gLocOverlay.setAttribute('fill', t.gEffect > 0 ? '#000000' : '#8a0000');
      this.gLocOverlay.setAttribute('opacity', Math.min(0.82, Math.abs(t.gEffect) * 0.85).toFixed(2));
    } else {
      this.gLocOverlay.setAttribute('opacity', '0');
    }

    if (combat) {
      this.modeText.textContent = combat.mode === 'AA' ? 'A/A' : combat.mode === 'AG' ? 'A/G' : 'NAV';
      this.weaponText.textContent = combat.selectedWeaponLabel;
      this.cmText.textContent = `M61 ${combat.gunRounds}  CHF ${combat.chaff}  FLR ${combat.flares}${combat.ecmOn ? '  ECM' : ''}`;
      this.scoreText.textContent = `HP ${Math.round(combat.healthPct)}%  •  SCORE ${combat.score}`;
      this.scoreText.setAttribute('fill', combat.healthPct <= 55 ? '#ff5c5c' : '#7cffb2');
      // Keep HUD clean: all combat confirmations & events go through AWACS Command Radio,
      // while RWR radar lock / missile launch warnings remain prominent on HUD.
      this.combatToastText.setAttribute('visibility', 'hidden');
      this.aaReticle.setAttribute('visibility', combat.mode === 'AA' ? 'visible' : 'hidden');

      // Locked target TD Box / Hexagon (F-15 SE2: white square -> white hexagon in weapon range -> red hexagon in cannon range)
      const airTgt = combat.mode === 'AA' ? combat.lockedAirTarget : null;
      const lt = combat.mode !== 'AA' ? combat.lockedTarget : null;
      const applyTargetSymbol = (
        hudPos: { x: number; y: number; inView: boolean; edgeAngleRad: number },
        rangeNm: number,
        inWeaponRange: boolean,
        inCannonRange: boolean,
        objPrefix = '',
      ) => {
        const useHex = inCannonRange || inWeaponRange;
        const color = inCannonRange ? '#ff3b3b' : '#ffffff';
        this.tdBoxGroup.setAttribute('visibility', 'visible');
        this.tdBoxGroup.setAttribute('transform', `translate(${hudPos.x.toFixed(1)} ${hudPos.y.toFixed(1)})`);
        this.tdBoxRect.setAttribute('stroke', color);
        this.tdBoxHex.setAttribute('stroke', color);
        this.tdBoxArrow.setAttribute('fill', color);
        this.tdBoxLabel.setAttribute('fill', objPrefix === '★ PRI' ? '#ffd166' : objPrefix === '★ SEC' ? '#38bdf8' : color);
        if (hudPos.inView) {
          this.tdBoxRect.setAttribute('visibility', useHex ? 'hidden' : 'visible');
          this.tdBoxHex.setAttribute('visibility', useHex ? 'visible' : 'hidden');
          this.tdBoxArrow.setAttribute('visibility', 'hidden');
          const tag = inCannonRange ? 'GUNS' : inWeaponRange ? 'IN RNG' : '';
          const parts = [objPrefix, `${rangeNm.toFixed(1)} NM`, tag].filter(Boolean);
          this.tdBoxLabel.textContent = parts.join(' • ');
        } else {
          this.tdBoxRect.setAttribute('visibility', 'hidden');
          this.tdBoxHex.setAttribute('visibility', 'hidden');
          this.tdBoxArrow.setAttribute('visibility', 'visible');
          this.tdBoxArrow.setAttribute('transform', `rotate(${((hudPos.edgeAngleRad * 180) / Math.PI).toFixed(1)})`);
          this.tdBoxLabel.textContent = objPrefix ? `${objPrefix} ${rangeNm.toFixed(0)}NM` : `${rangeNm.toFixed(0)}NM`;
        }
      };

      if (combat.mode === 'NAV' && combat.rtbHudTarget) {
        const rtb = combat.rtbHudTarget;
        this.tgtReadoutLine1.setAttribute('fill', '#22d3ee');
        this.tgtReadoutLine1.textContent = `RTB ${rtb.icao}`;
        this.tgtReadoutLine2.textContent = `${rtb.rangeNm.toFixed(1)} NM • FRIENDLY BASE`;
        this.tdBoxGroup.setAttribute('visibility', 'visible');
        this.tdBoxGroup.setAttribute('transform', `translate(${rtb.hud.x.toFixed(1)} ${rtb.hud.y.toFixed(1)})`);
        this.tdBoxRect.setAttribute('stroke', '#22d3ee');
        this.tdBoxArrow.setAttribute('fill', '#22d3ee');
        this.tdBoxLabel.setAttribute('fill', '#22d3ee');
        this.tdBoxHex.setAttribute('visibility', 'hidden');
        if (rtb.hud.inView) {
          this.tdBoxRect.setAttribute('visibility', 'visible');
          this.tdBoxArrow.setAttribute('visibility', 'hidden');
          this.tdBoxLabel.textContent = `RTB ${rtb.icao} • ${rtb.rangeNm.toFixed(1)} NM`;
        } else {
          this.tdBoxRect.setAttribute('visibility', 'hidden');
          this.tdBoxArrow.setAttribute('visibility', 'visible');
          this.tdBoxArrow.setAttribute('transform', `rotate(${((rtb.hud.edgeAngleRad * 180) / Math.PI).toFixed(1)})`);
          this.tdBoxLabel.textContent = `RTB ${rtb.icao} ${rtb.rangeNm.toFixed(0)}NM`;
        }
      } else if (airTgt) {
        this.tgtReadoutLine1.setAttribute('fill', '#ff6b6b');
        this.tgtReadoutLine1.textContent = `BANDIT ${airTgt.label.toUpperCase()}`;
        this.tgtReadoutLine2.textContent = `${airTgt.slantRangeNm.toFixed(1)} NM • FL${String(Math.round(airTgt.altFt / 100)).padStart(3, '0')} • ${Math.round(airTgt.speedKt)}KT`;
        applyTargetSymbol(airTgt.hud, airTgt.slantRangeNm, airTgt.inWeaponRange, airTgt.inCannonRange);
      } else if (lt) {
        const isActiveObj = lt.target.id === combat.activeObjectiveId;
        const objPrefix =
          isActiveObj && combat.activeObjectiveRole === 'primary'
            ? '★ PRI'
            : isActiveObj && combat.activeObjectiveRole === 'secondary'
              ? '★ SEC'
              : '';
        this.tgtReadoutLine1.setAttribute(
          'fill',
          objPrefix === '★ PRI' ? '#ffd166' : objPrefix === '★ SEC' ? '#38bdf8' : '#8fffbc',
        );
        const tag = objPrefix || 'TGT';
        this.tgtReadoutLine1.textContent = `${tag} ${lt.target.name.slice(0, 17).toUpperCase()}`;
        const ttgStr = lt.ttgSec !== null && lt.ttgSec < 999 ? ` • ${Math.round(lt.ttgSec)}s` : '';
        this.tgtReadoutLine2.textContent = `${lt.slantRangeNm.toFixed(1)} NM • ${String(Math.round(lt.bearingDeg) % 360).padStart(3, '0')}°${ttgStr}`;
        applyTargetSymbol(lt.hud, lt.slantRangeNm, lt.inWeaponRange, lt.inCannonRange, objPrefix);
      } else {
        this.tgtReadoutLine1.textContent = '';
        this.tgtReadoutLine2.textContent = '';
        this.tdBoxGroup.setAttribute('visibility', 'hidden');
      }

      // Render green squares around own fired weapons and F-15 SE2 blinking threat squares around incoming enemy missiles:
      // Yellow blinking = IR (Flares), Red blinking = Radar (Chaff), Yellow/Red alternating = Dual/Advanced (ECM + Maneuver)
      while (this.ordnanceLayer.firstChild) {
        this.ordnanceLayer.removeChild(this.ordnanceLayer.firstChild);
      }
      const blinkOn = Math.floor(performance.now() / 160) % 2 === 0;
      for (const box of combat.hudOrdnance) {
        const isFriendly = box.kind === 'friendly';
        const sz = isFriendly ? 16 : 20;
        const half = sz * 0.5;
        let col = '#39ff6a';
        if (!isFriendly) {
          if (box.guidance === 'dual') {
            col = blinkOn ? '#ffe033' : '#ff3333';
          } else if (box.guidance === 'radar') {
            col = blinkOn ? '#ff3333' : 'rgba(255, 51, 51, 0.35)';
          } else {
            col = blinkOn ? '#ffe033' : 'rgba(255, 224, 51, 0.35)';
          }
        }
        this.ordnanceLayer.appendChild(
          el('rect', {
            x: (box.x - half).toFixed(1),
            y: (box.y - half).toFixed(1),
            width: sz,
            height: sz,
            fill: 'none',
            stroke: col,
            'stroke-width': isFriendly ? 1.8 : 2.2,
          }),
        );
      }

      // Weapon-specific HUD symbology:
      // - Bombs (Mk-82 CCIP / GBU-12 LGB): Ground impact line & piper
      // - Stand-off A/G missiles (AGM-65D Maverick EO / AGM-88A HARM): Long-range seeker reticle + target steering line
      // - A/A missiles (AIM-120 radar BVR wide circle vs AIM-9M IR tight seeker circle)
      const wg = combat.selectedWeaponGuidance;
      if (combat.mode === 'AA') {
        this.aaReticle.setAttribute('visibility', 'visible');
        if (wg === 'ir') {
          this.aaReticleRing.setAttribute('r', '26');
          this.aaReticleRing.setAttribute('stroke-dasharray', 'none');
        } else {
          this.aaReticleRing.setAttribute('r', '56');
          this.aaReticleRing.setAttribute('stroke-dasharray', '8,6');
        }
      } else {
        this.aaReticle.setAttribute('visibility', 'hidden');
      }

      const ccipInHud =
        combat.ccip &&
        combat.ccip.valid &&
        combat.ccip.hudX >= 140 &&
        combat.ccip.hudX <= 660 &&
        combat.ccip.hudY >= 100 &&
        combat.ccip.hudY <= 520;
      if (combat.mode === 'AG' && (wg === 'ccip' || wg === 'lgb') && ccipInHud && combat.ccip) {
        this.ccipGroup.setAttribute('visibility', 'visible');
        this.ccipLine.setAttribute('x1', fpvX.toFixed(1));
        this.ccipLine.setAttribute('y1', fpvY.toFixed(1));
        this.ccipLine.setAttribute('x2', combat.ccip.hudX.toFixed(1));
        this.ccipLine.setAttribute('y2', combat.ccip.hudY.toFixed(1));
        this.ccipRing.setAttribute('cx', combat.ccip.hudX.toFixed(1));
        this.ccipRing.setAttribute('cy', combat.ccip.hudY.toFixed(1));
        this.ccipDot.setAttribute('cx', combat.ccip.hudX.toFixed(1));
        this.ccipDot.setAttribute('cy', combat.ccip.hudY.toFixed(1));
        this.ccipLabel.setAttribute('x', combat.ccip.hudX.toFixed(1));
        this.ccipLabel.setAttribute('y', (combat.ccip.hudY + 26).toFixed(1));
        this.ccipLabel.textContent = wg === 'lgb' ? 'LGB' : 'CCIP';
      } else {
        this.ccipGroup.setAttribute('visibility', 'hidden');
      }

      if (combat.mode === 'AG' && (wg === 'eo' || wg === 'arm')) {
        this.agMissileGroup.setAttribute('visibility', 'visible');
        const isHarm = wg === 'arm';
        this.agMissileGate.setAttribute('visibility', isHarm ? 'hidden' : 'visible');
        this.agMissileRing.setAttribute('visibility', isHarm ? 'visible' : 'hidden');
        this.agMissileLabel.setAttribute('fill', isHarm ? '#ffd166' : '#5dff9e');
        const lockedInRng = Boolean(lt && lt.inWeaponRange);
        this.agMissileLabel.textContent = isHarm
          ? lockedInRng
            ? 'HARM LOCK'
            : 'HARM SEAD'
          : lockedInRng
            ? 'MAV EO LOCK'
            : 'MAV EO';
        if (lt && lt.hud.inView) {
          this.agMissileSteering.setAttribute('visibility', 'visible');
          this.agMissileSteering.setAttribute('x1', String(cx));
          this.agMissileSteering.setAttribute('y1', String(cy));
          this.agMissileSteering.setAttribute('x2', lt.hud.x.toFixed(1));
          this.agMissileSteering.setAttribute('y2', lt.hud.y.toFixed(1));
          this.agMissileSteering.setAttribute('stroke', lockedInRng ? '#5dff9e' : 'rgba(93,255,158,0.42)');
        } else {
          this.agMissileSteering.setAttribute('visibility', 'hidden');
        }
      } else {
        this.agMissileGroup.setAttribute('visibility', 'hidden');
      }

      // RWR Alert Banner
      if (combat.highestRwr === 'launch') {
        this.rwrAlertText.textContent = '⚠ MISSILE LAUNCH ⚠';
        this.rwrAlertText.setAttribute('fill', '#ff3b3b');
        this.rwrAlertText.setAttribute('visibility', 'visible');
      } else if (combat.highestRwr === 'lock') {
        this.rwrAlertText.textContent = '⚠ SAM RADAR LOCK';
        this.rwrAlertText.setAttribute('fill', '#ff6b35');
        this.rwrAlertText.setAttribute('visibility', 'visible');
      } else if (combat.highestRwr === 'search') {
        this.rwrAlertText.textContent = 'RWR TRACKING';
        this.rwrAlertText.setAttribute('fill', '#ffd166');
        this.rwrAlertText.setAttribute('visibility', 'visible');
      } else {
        this.rwrAlertText.setAttribute('visibility', 'hidden');
      }
    }

    if (windSpeedKt < 1.5) {
      this.windText.textContent = 'CALM';
      this.windArrow.setAttribute('opacity', '0.3');
    } else {
      const relDownwindDeg = ((windFromDeg + 180 - t.headingDeg) % 360 + 360) % 360;
      this.windArrow.setAttribute('opacity', '1');
      this.windArrow.setAttribute('transform', `translate(-22 -2) rotate(${relDownwindDeg.toFixed(1)})`);
      this.windText.textContent = `${String(Math.round(windFromDeg) % 360).padStart(3, '0')}°/${Math.round(windSpeedKt)}kt`;
    }

    const showIls = Boolean(ils && (!combat || combat.mode === 'NAV'));
    if (!showIls || !ils) {
      this.ilsGroup.setAttribute('visibility', 'hidden');
    } else {
      this.ilsGroup.setAttribute('visibility', 'visible');
      const st = ils.station;
      const recAltFt = Math.min(3000, Math.max(200, Math.round((ils.dmeNm * 320) / 100) * 100));
      const recSpdKt = ils.dmeNm > 10 ? 220 : ils.dmeNm > 5 ? 180 : 150;
      const crsStr = String(Math.round(st.courseDeg)).padStart(3, '0');
      this.ilsLabel.textContent = `RTB ILS ${st.icao} RWY ${st.runwayIdent} • CRS ${crsStr}°`;
      if (ils.locValid) {
        this.ilsSub.textContent = `LOC • ${ils.dmeNm.toFixed(1)} NM • ALT ${recAltFt} FT • SPD ${recSpdKt} KT`;
        this.locDiamond.setAttribute('visibility', 'visible');
        this.locDiamond.setAttribute('transform', `translate(${(cx + ils.locNorm * 100).toFixed(1)} 462)`);
      } else {
        this.ilsSub.textContent = `INTERCEPT ${crsStr}° • ${ils.dmeNm.toFixed(1)} NM • ALT ${recAltFt} FT • SPD ${recSpdKt} KT`;
        this.locDiamond.setAttribute('visibility', 'hidden');
      }

      if (ils.gsValid) {
        this.gsScaleGroup.setAttribute('opacity', '1');
        this.gsDiamond.setAttribute('visibility', 'visible');
        // Positive gsNorm = glideslope ABOVE aircraft -> diamond moves UP (-Y in SVG)
        this.gsDiamond.setAttribute('transform', `translate(835 ${(cy - ils.gsNorm * 96).toFixed(1)})`);
      } else {
        this.gsScaleGroup.setAttribute('opacity', '0.35');
        this.gsDiamond.setAttribute('visibility', 'hidden');
      }
    }
  }
}
