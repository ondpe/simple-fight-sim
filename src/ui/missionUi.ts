import {
  DEFAULT_PYLON_LOADOUT,
  DIFFICULTIES,
  formatTheaterClock,
  getFavoritePylons,
  getRankForScore,
  getTheaterClock,
  savePilotProfile,
  setFavoritePylons,
  THEATER_CATALOG,
  type AaPylonOption,
  type AgPylonOption,
  type DebriefSummary,
  type DifficultyId,
  type LoadoutPresetId,
  type MissionBriefing,
  type PilotProfile,
  type SavedSortieState,
  type TheaterId,
} from '../mission/missionManager';
import type { CloudUser } from '../cloud/firebaseSync';
import type { AircraftSpec } from '../aircraft/types';
import type { AirportData, MilitaryTargetData } from '../world/types';

export interface MissionUiCallbacks {
  onGenerateNew: (
    homeBaseIcao: string,
    difficulty: DifficultyId,
    loadoutId: LoadoutPresetId,
    aircraftId: string,
  ) => MissionBriefing;
  onStartMission: (mission: MissionBriefing, callsign: string) => void;
  onResumeSavedSortie?: (saved: SavedSortieState) => void;
  onRestartMission?: () => void;
  onEndMissionDebrief: () => void;
  onTheaterChange: (theaterId: TheaterId) => void;
  onNewCareer?: () => PilotProfile;
  onSignIn?: () => Promise<void>;
  onSignOut?: () => Promise<void>;
  getTargets?: () => MilitaryTargetData[];
  getDestroyedIds?: () => Set<string>;
  getUserTargetIds?: () => string[];
  onToggleUserTarget?: (targetId: string) => void;
}

export class MissionModalController {
  private readonly overlay: HTMLDivElement;
  private readonly pillBtn: HTMLButtonElement;
  private readonly airports: AirportData[];
  private readonly callbacks: MissionUiCallbacks;
  private readonly coalitionBases: AirportData[];
  private readonly aircraftList: AircraftSpec[];
  private currentMission: MissionBriefing;
  private profile: PilotProfile;
  private cloudUser: CloudUser | null = null;

  constructor(
    profile: PilotProfile,
    initialMission: MissionBriefing,
    airports: AirportData[],
    aircraftList: AircraftSpec[],
    callbacks: MissionUiCallbacks,
  ) {
    this.profile = profile;
    this.currentMission = initialMission;
    this.aircraftList = aircraftList;
    this.airports = airports;
    this.callbacks = callbacks;
    const coal = airports.filter((a) => a.faction === 'coalition' || a.type === 'carrier');
    this.coalitionBases = coal.length > 0 ? coal : airports.slice(0, 6);

    this.overlay = document.createElement('div');
    this.overlay.className = 'mission-modal-overlay';
    document.body.appendChild(this.overlay);

    this.pillBtn = document.createElement('button');
    this.pillBtn.className = 'mission-pill-btn';
    this.pillBtn.textContent = '★ MISSION';
    this.pillBtn.title = 'Mission Briefing / Debrief';
    this.pillBtn.onclick = () => this.callbacks.onEndMissionDebrief();
    document.body.appendChild(this.pillBtn);
  }

  isOpen(): boolean {
    return this.overlay.classList.contains('open');
  }

  hide(): void {
    this.overlay.classList.remove('open');
  }

  setCloudUser(user: CloudUser | null, updatedProfile?: PilotProfile): void {
    this.cloudUser = user;
    if (updatedProfile) {
      this.profile = updatedProfile;
      // Refresh favorite pylons for current aircraft when cloud profile arrives
      const fav = getFavoritePylons(updatedProfile, this.currentMission.aircraftId);
      if (fav) this.currentMission.pylons = fav;
    }
    if (this.isOpen() && this.overlay.querySelector('#m-launch')) {
      this.showBriefing(this.currentMission, this.profile);
    }
  }

  showBriefing(mission: MissionBriefing, profile: PilotProfile): void {
    this.currentMission = mission;
    this.profile = profile;
    const rank = getRankForScore(profile.careerScore);
    const activeTheaterMeta = THEATER_CATALOG.find((t) => t.id === mission.theaterId) ?? THEATER_CATALOG[0];

    const clearedSet = new Set(profile.theaterCleared ?? []);
    const theaterOpts = THEATER_CATALOG.map(
      (th) =>
        `<option value="${th.id}" ${th.id === mission.theaterId ? 'selected' : ''}>${clearedSet.has(th.id) ? '✓ ' : ''}${th.label}</option>`,
    ).join('');

    const aircraftOpts = this.aircraftList
      .map((ac) => {
        const yr = ac.introYear ? ` (${ac.introYear}` : '';
        const stealth =
          ac.fighter?.stealthRcsFactor && ac.fighter.stealthRcsFactor < 0.9
            ? ` • Stealth −${Math.round((1 - ac.fighter.stealthRcsFactor) * 100)}%`
            : '';
        const suffix = yr ? `${yr}${stealth})` : '';
        return `<option value="${ac.id}" ${ac.id === mission.aircraftId ? 'selected' : ''}>${ac.name}${suffix}</option>`;
      })
      .join('');

    const baseOpts = this.coalitionBases
      .slice(0, 12)
      .map(
        (b) =>
          `<option value="${b.icao}" ${b.icao === mission.homeBaseIcao ? 'selected' : ''}>${b.icao} — ${b.name}${b.type === 'carrier' ? ' (CV)' : ''}</option>`,
      )
      .join('');

    const diffOpts = Object.values(DIFFICULTIES)
      .map((d) => `<option value="${d.id}" ${d.id === mission.difficulty ? 'selected' : ''}>${d.label}</option>`)
      .join('');

    const medalsHtml =
      profile.medals.length > 0
        ? profile.medals.map((m) => `<span class="medal-chip">★ ${m}</span>`).join('')
        : '<span class="muted">No decorations yet</span>';

    const authBarHtml = this.cloudUser
      ? `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:6px;background:rgba(14,42,58,0.55);border:1px solid rgba(56,189,248,0.28);margin-bottom:8px;font-size:11.5px;">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            ${this.cloudUser.photoURL ? `<img src="${this.cloudUser.photoURL}" alt="" style="width:20px;height:20px;border-radius:50%;border:1px solid rgba(56,189,248,0.5);" referrerpolicy="no-referrer" />` : ''}
            <span style="color:#e2e8f0;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${this.cloudUser.displayName}</span>
            <span style="color:#4ade80;font:600 10px monospace;white-space:nowrap;">☁ SYNCED</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            <button id="m-reset-career" type="button" style="background:rgba(127,29,29,0.45);border:1px solid rgba(248,113,113,0.4);color:#fca5a5;font:600 10px monospace;padding:3px 7px;border-radius:4px;cursor:pointer;">Reset Career</button>
            <button id="m-google-signout" type="button" style="background:rgba(30,41,59,0.8);border:1px solid rgba(148,163,184,0.35);color:#cbd5e1;font:600 10px monospace;padding:3px 7px;border-radius:4px;cursor:pointer;">Sign out</button>
          </div>
        </div>
      `
      : `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:6px;background:rgba(15,23,42,0.65);border:1px solid rgba(148,163,184,0.22);margin-bottom:8px;font-size:11.5px;">
          <span style="color:#94a3b8;">Local profile • Sign in to sync career, theaters &amp; loadouts</span>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            <button id="m-reset-career" type="button" style="background:rgba(127,29,29,0.35);border:1px solid rgba(248,113,113,0.3);color:#fca5a5;font:600 10px monospace;padding:3px 7px;border-radius:4px;cursor:pointer;">Reset</button>
            <button id="m-google-signin" type="button" style="background:rgba(37,99,235,0.28);border:1px solid rgba(96,165,250,0.55);color:#e0f2fe;font:700 11px sans-serif;padding:4px 10px;border-radius:4px;cursor:pointer;">G Sign in with Google</button>
          </div>
        </div>
      `;

    const savedSortie = profile.savedSortie;
    const savedSortieBannerHtml =
      savedSortie && savedSortie.mission?.theaterId === mission.theaterId
        ? `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:6px;background:rgba(6,78,59,0.52);border:1px solid rgba(52,211,153,0.55);margin-bottom:8px;font-size:11.5px;">
            <span style="color:#a7f3d0;font-weight:600;">⏸ SAVED SORTIE: OPERATION ${savedSortie.mission.codename} • +${savedSortie.score} PTS (${savedSortie.groundKills} A/G, ${savedSortie.airKills} A/A)</span>
            <button id="m-resume-saved" type="button" style="background:rgba(16,185,129,0.32);border:1px solid #34d399;color:#ecfdf5;font:700 11px monospace;padding:4px 10px;border-radius:4px;cursor:pointer;flex-shrink:0;">▶ RESUME SORTIE</button>
          </div>
        `
        : '';

    this.overlay.innerHTML = `
      <div class="mission-card">
        <div class="mission-top">
          <div>
            <div class="mission-kicker">${activeTheaterMeta.label.toUpperCase()} • ${formatTheaterClock(getTheaterClock(profile, mission.theaterId))}</div>
            <h2 class="mission-title">OPERATION ${mission.codename}</h2>
          </div>
          <div class="pilot-badge">
            <div class="pilot-rank">${rank}</div>
            <input id="pilot-callsign" class="pilot-input" value="${profile.callsign}" maxlength="16" />
            <div class="pilot-stats">${profile.careerScore.toLocaleString('en-US')} PTS • ${profile.sorties} sorties • ${profile.airKills} A/A • ${profile.groundKills} A/G</div>
          </div>
        </div>

        ${authBarHtml}
        ${savedSortieBannerHtml}
        <div class="mission-medals">${medalsHtml}</div>

        <div class="mission-targets-grid">
          <div class="tgt-card tgt-primary">
            <div class="tgt-tag">PRIMARY (+2500)</div>
            <div class="tgt-name">${mission.primary.name}</div>
            <div class="tgt-meta">${mission.primaryDistNm.toFixed(0)} NM • ${mission.primary.samRangeKm > 0 ? `SAM: ${mission.primary.samType} (${mission.primary.samRangeKm} km)` : 'Protected by offset SAM radar'}</div>
          </div>
          <div class="tgt-card tgt-secondary">
            <div class="tgt-tag">SECONDARY (+1200)</div>
            <div class="tgt-name">${mission.secondary.name}</div>
            <div class="tgt-meta">${mission.secondaryDistNm.toFixed(0)} NM • ${mission.secondary.samRangeKm > 0 ? `SAM: ${mission.secondary.samType} (${mission.secondary.samRangeKm} km)` : 'Protected by offset SAM radar'}</div>
          </div>
          <div class="tgt-card" style="grid-column:1/-1;border-color:rgba(34,211,238,0.45);background:rgba(14,42,58,0.45);">
            <div class="tgt-tag" style="color:#22d3ee;">RECOMMENDED RTB LANDING (+1000)</div>
            <div class="tgt-name">${mission.rtbBaseName} (${mission.rtbBaseIcao})</div>
            <div class="tgt-meta">${mission.rtbDistFromSecNm.toFixed(0)} NM from Secondary • Route: ${mission.homeBaseIcao} → PRI → SEC → ${mission.rtbBaseIcao}</div>
          </div>
          <div class="tgt-card" style="grid-column:1/-1;border-color:rgba(250,204,21,0.35);background:rgba(15,23,42,0.72);">
            <div class="tgt-tag" style="color:#facc15;">TACTICAL BRIEFING &amp; RISKS</div>
            <div style="font-size:12px;line-height:1.45;color:#e2e8f0;margin-top:3px;">${mission.briefingSummary}</div>
            <div style="font-size:11.5px;line-height:1.4;color:#fca5a5;margin-top:5px;">⚠ ${mission.riskNotes}</div>
          </div>
          <div class="tgt-card" style="grid-column:1/-1;padding:8px;border-color:rgba(56,189,248,0.35);background:rgba(4,12,18,0.88);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font:600 10px monospace;color:#94a3b8;letter-spacing:0.05em;">
              <span>STRATEGIC PLANNING MAP — CLICK TO MARK <span style="color:#e879f9;">USR</span> • DRAG/SCROLL</span>
              <span style="display:flex;gap:4px;">
                <button id="bmap-zout" type="button" style="background:rgba(30,41,59,0.8);border:1px solid rgba(56,189,248,0.35);color:#cbd5e1;font:700 10px monospace;padding:1px 6px;border-radius:3px;cursor:pointer;">−</button>
                <button id="bmap-zin" type="button" style="background:rgba(30,41,59,0.8);border:1px solid rgba(56,189,248,0.35);color:#cbd5e1;font:700 10px monospace;padding:1px 6px;border-radius:3px;cursor:pointer;">+</button>
                <button id="bmap-fit" type="button" style="background:rgba(30,41,59,0.8);border:1px solid rgba(56,189,248,0.35);color:#67e8f9;font:700 10px monospace;padding:1px 6px;border-radius:3px;cursor:pointer;">FIT</button>
              </span>
            </div>
            <canvas id="briefing-map" style="width:100%;height:260px;display:block;border-radius:4px;background:#040d14;cursor:grab;"></canvas>
          </div>
        </div>

        <div class="mission-form">
          <div class="full-span" style="display:flex;flex-direction:column;gap:5px;">
            <label style="display:flex;flex-direction:column;gap:4px;">
              <span>Theater (Chronological Campaign)</span>
              <select id="m-theater">${theaterOpts}</select>
            </label>
            <details style="background:rgba(15,23,42,0.7);border:1px solid rgba(56,189,248,0.28);border-radius:6px;padding:6px 9px;font-size:11.5px;color:#cbd5e1;">
              <summary style="cursor:pointer;color:#38bdf8;font:600 11px monospace;letter-spacing:0.04em;user-select:none;">ℹ THEATER INTEL &amp; SITUATION (${(() => {
                const allT = this.callbacks.getTargets?.() ?? [];
                const dest = this.callbacks.getDestroyedIds?.() ?? new Set<string>();
                if (allT.length === 0) return activeTheaterMeta.era;
                const pct = Math.round((dest.size / allT.length) * 100);
                return dest.size >= allT.length
                  ? '✓ CLEARED 100%'
                  : `${dest.size}/${allT.length} TARGETS NEUTRALIZED (${pct}%)`;
              })()})</summary>
              <div style="margin-top:6px;line-height:1.45;color:#e2e8f0;">${activeTheaterMeta.situation}</div>
              <div style="margin-top:4px;font-size:10.5px;color:#94a3b8;">${activeTheaterMeta.subtitle}</div>
            </details>
          </div>
          <label>
            <span>Aircraft</span>
            <select id="m-aircraft">${aircraftOpts}</select>
          </label>
          <label>
            <span>Difficulty</span>
            <select id="m-diff">${diffOpts}</select>
          </label>
          <label class="full-span">
            <span>Home Base (Ground / Carrier Takeoff)</span>
            <select id="m-base">${baseOpts}</select>
          </label>
          <div class="full-span" style="display:flex;flex-direction:column;gap:6px;margin-top:2px;">
            <span style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.06em;">Ordnance Pylons (2× A/A • 4× A/G)</span>
            <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;">
              <select id="m-aa-0" title="A/A Pylon 1"></select>
              <select id="m-aa-1" title="A/A Pylon 2"></select>
            </div>
            <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;">
              <select id="m-ag-0" title="A/G Pylon 1"></select>
              <select id="m-ag-1" title="A/G Pylon 2"></select>
              <select id="m-ag-2" title="A/G Pylon 3"></select>
              <select id="m-ag-3" title="A/G Pylon 4"></select>
            </div>
          </div>
        </div>

        <div class="mission-actions">
          <button id="m-regen" class="m-btn m-btn-sec">↻ New Targets</button>
          <button id="m-launch" class="m-btn m-btn-go">▶ LAUNCH SORTIE</button>
        </div>
      </div>
    `;

    const theaterSel = this.overlay.querySelector('#m-theater') as HTMLSelectElement;
    const acSel = this.overlay.querySelector('#m-aircraft') as HTMLSelectElement;
    const baseSel = this.overlay.querySelector('#m-base') as HTMLSelectElement;
    const diffSel = this.overlay.querySelector('#m-diff') as HTMLSelectElement;
    const callsignInput = this.overlay.querySelector('#pilot-callsign') as HTMLInputElement;

    const savedFav = getFavoritePylons(profile, mission.aircraftId);
    const pylons = mission.pylons ?? savedFav ?? {
      aaPylons: [...DEFAULT_PYLON_LOADOUT.aaPylons] as [AaPylonOption, AaPylonOption],
      agPylons: [...DEFAULT_PYLON_LOADOUT.agPylons] as [AgPylonOption, AgPylonOption, AgPylonOption, AgPylonOption],
    };
    this.currentMission.pylons = pylons;

    const aaChoices: [AaPylonOption, string][] = [
      ['aim120', '2× AIM-120 AMRAAM'],
      ['aim9m', '2× AIM-9M Sidewinder'],
      ['empty', 'Empty'],
    ];
    const agChoices: [AgPylonOption, string][] = [
      ['gbu12', '2× GBU-12 Glide Bomb'],
      ['agm65', '2× AGM-65D Maverick'],
      ['agm88', '1× AGM-88A HARM'],
      ['mk82', '2× Mk-82 500lb'],
      ['empty', 'Empty'],
    ];
    const aaSels = [0, 1].map((i) => this.overlay.querySelector(`#m-aa-${i}`) as HTMLSelectElement);
    const agSels = [0, 1, 2, 3].map((i) => this.overlay.querySelector(`#m-ag-${i}`) as HTMLSelectElement);

    const renderPylonSelects = () => {
      aaSels.forEach((sel, i) => {
        sel.innerHTML = aaChoices
          .map(([val, lbl]) => `<option value="${val}" ${pylons.aaPylons[i] === val ? 'selected' : ''}>A/A ${i + 1}: ${lbl}</option>`)
          .join('');
        sel.onchange = () => {
          pylons.aaPylons[i] = sel.value as AaPylonOption;
          setFavoritePylons(this.profile, this.currentMission.aircraftId, pylons);
        };
      });
      agSels.forEach((sel, i) => {
        sel.innerHTML = agChoices
          .map(([val, lbl]) => `<option value="${val}" ${pylons.agPylons[i] === val ? 'selected' : ''}>A/G ${i + 1}: ${lbl}</option>`)
          .join('');
        sel.onchange = () => {
          pylons.agPylons[i] = sel.value as AgPylonOption;
          setFavoritePylons(this.profile, this.currentMission.aircraftId, pylons);
        };
      });
    };
    renderPylonSelects();

    const resumeSavedBtn = this.overlay.querySelector('#m-resume-saved') as HTMLButtonElement | null;
    if (resumeSavedBtn && savedSortie && this.callbacks.onResumeSavedSortie) {
      resumeSavedBtn.onclick = () => {
        this.hide();
        this.callbacks.onResumeSavedSortie!(savedSortie);
      };
    }

    const signInBtn = this.overlay.querySelector('#m-google-signin') as HTMLButtonElement | null;
    if (signInBtn && this.callbacks.onSignIn) {
      signInBtn.onclick = async () => {
        signInBtn.disabled = true;
        signInBtn.textContent = 'Signing in…';
        try {
          await this.callbacks.onSignIn?.();
        } catch {
          signInBtn.disabled = false;
          signInBtn.textContent = 'G Sign in with Google';
        }
      };
    }

    const signOutBtn = this.overlay.querySelector('#m-google-signout') as HTMLButtonElement | null;
    if (signOutBtn && this.callbacks.onSignOut) {
      signOutBtn.onclick = async () => {
        signOutBtn.disabled = true;
        await this.callbacks.onSignOut?.();
      };
    }

    const resetCareerBtn = this.overlay.querySelector('#m-reset-career') as HTMLButtonElement | null;
    if (resetCareerBtn && this.callbacks.onNewCareer) {
      resetCareerBtn.onclick = () => {
        if (!window.confirm('Reset career score, medals, and all destroyed theater targets?')) return;
        const fresh = this.callbacks.onNewCareer!();
        this.profile = fresh;
        const next = this.callbacks.onGenerateNew(
          baseSel.value,
          diffSel.value as DifficultyId,
          this.currentMission.loadoutId,
          acSel.value,
        );
        this.showBriefing(next, fresh);
      };
    }

    theaterSel.onchange = () => {
      this.callbacks.onTheaterChange(theaterSel.value as TheaterId);
    };

    const regenerate = () => {
      this.profile.callsign = callsignInput.value.trim() || 'STRIKE 1';
      const next = this.callbacks.onGenerateNew(
        baseSel.value,
        diffSel.value as DifficultyId,
        this.currentMission.loadoutId,
        acSel.value,
      );
      next.pylons = {
        aaPylons: [...pylons.aaPylons] as [AaPylonOption, AaPylonOption],
        agPylons: [...pylons.agPylons] as [AgPylonOption, AgPylonOption, AgPylonOption, AgPylonOption],
      };
      this.showBriefing(next, this.profile);
    };

    baseSel.onchange = () => {
      this.profile.callsign = callsignInput.value.trim() || 'STRIKE 1';
      this.currentMission.homeBaseIcao = baseSel.value;
      const newHome = this.airports.find((a) => a.icao === baseSel.value);
      if (newHome) {
        const mToNm = 1 / 1852;
        this.currentMission.primaryDistNm =
          Math.hypot(this.currentMission.primary.x - newHome.x, this.currentMission.primary.z - newHome.z) * mToNm;
        this.currentMission.secondaryDistNm =
          Math.hypot(this.currentMission.secondary.x - newHome.x, this.currentMission.secondary.z - newHome.z) * mToNm;
      }
      this.currentMission.pylons = {
        aaPylons: [...pylons.aaPylons] as [AaPylonOption, AaPylonOption],
        agPylons: [...pylons.agPylons] as [AgPylonOption, AgPylonOption, AgPylonOption, AgPylonOption],
      };
      this.showBriefing(this.currentMission, this.profile);
    };
    diffSel.onchange = regenerate;
    acSel.onchange = () => {
      this.currentMission.aircraftId = acSel.value;
      this.profile.preferredAircraftId = acSel.value;
      savePilotProfile(this.profile);
      const fav = getFavoritePylons(this.profile, acSel.value);
      const nextPylons = fav ?? DEFAULT_PYLON_LOADOUT;
      pylons.aaPylons = [...nextPylons.aaPylons] as [AaPylonOption, AaPylonOption];
      pylons.agPylons = [...nextPylons.agPylons] as [AgPylonOption, AgPylonOption, AgPylonOption, AgPylonOption];
      renderPylonSelects();
    };
    (this.overlay.querySelector('#m-regen') as HTMLButtonElement).onclick = regenerate;
    (this.overlay.querySelector('#m-launch') as HTMLButtonElement).onclick = () => {
      this.currentMission.homeBaseIcao = baseSel.value;
      this.currentMission.difficulty = diffSel.value as DifficultyId;
      this.currentMission.aircraftId = acSel.value;
      this.currentMission.pylons = {
        aaPylons: [...pylons.aaPylons] as [AaPylonOption, AaPylonOption],
        agPylons: [...pylons.agPylons] as [AgPylonOption, AgPylonOption, AgPylonOption, AgPylonOption],
      };
      this.hide();
      this.callbacks.onStartMission(this.currentMission, callsignInput.value.trim() || 'STRIKE 1');
    };

    this.overlay.classList.add('open');

    // Interactive Pre-Mission Strategic Planning Map (click alive target to mark/unmark USR priority target)
    const bCanvas = this.overlay.querySelector('#briefing-map') as HTMLCanvasElement | null;
    if (bCanvas) {
      const dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1));
      const rect0 = bCanvas.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect0.width || Math.min(1100, window.innerWidth * 0.86)));
      const h = Math.max(180, Math.round(rect0.height || 260));
      bCanvas.width = Math.round(w * dpr);
      bCanvas.height = Math.round(h * dpr);
      const ctx = bCanvas.getContext('2d');
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const allTargets = this.callbacks.getTargets?.() ?? [];
      const destroyedSet = this.callbacks.getDestroyedIds?.() ?? new Set<string>();
      const homeAp = this.airports.find((a) => a.icao === mission.homeBaseIcao);
      const rtbAp = this.airports.find((a) => a.icao === mission.rtbBaseIcao);

      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      const addPt = (x: number, z: number) => {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      };
      addPt(mission.primary.x, mission.primary.z);
      addPt(mission.secondary.x, mission.secondary.z);
      if (homeAp) addPt(homeAp.x, homeAp.z);
      if (rtbAp) addPt(rtbAp.x, rtbAp.z);
      for (const t of allTargets) addPt(t.x, t.z);
      if (!Number.isFinite(minX)) { minX = -80000; maxX = 80000; minZ = -80000; maxZ = 80000; }
      const padX = Math.max(18000, (maxX - minX) * 0.14);
      const padZ = Math.max(18000, (maxZ - minZ) * 0.14);
      minX -= padX; maxX += padX; minZ -= padZ; maxZ += padZ;

      const spanX = Math.max(1, maxX - minX);
      const spanZ = Math.max(1, maxZ - minZ);
      const baseScale = Math.min((w - 24) / spanX, (h - 24) / spanZ);
      let zoom = 1.0;
      let viewCenterX = (minX + maxX) * 0.5;
      let viewCenterZ = (minZ + maxZ) * 0.5;

      const curScale = () => baseScale * zoom;
      const toXY = (x: number, z: number): [number, number] => [
        w * 0.5 + (x - viewCenterX) * curScale(),
        h * 0.5 + (z - viewCenterZ) * curScale(),
      ];

      const drawBriefingMap = () => {
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const usrSet = new Set(this.callbacks.getUserTargetIds?.() ?? []);
        const sc = curScale();
        ctx.fillStyle = '#040d14';
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.lineWidth = 1;
        for (let gx = 40; gx < w; gx += 40) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
        for (let gy = 40; gy < h; gy += 40) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }

        if (homeAp && rtbAp) {
          const [hx, hy] = toXY(homeAp.x, homeAp.z);
          const [px, py] = toXY(mission.primary.x, mission.primary.z);
          const [sx, sy] = toXY(mission.secondary.x, mission.secondary.z);
          const [rx, ry] = toXY(rtbAp.x, rtbAp.z);
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(hx, hy); ctx.lineTo(px, py); ctx.lineTo(sx, sy); ctx.lineTo(rx, ry);
          ctx.stroke();
          ctx.restore();
        }

        ctx.strokeStyle = 'rgba(248, 113, 113, 0.22)';
        ctx.lineWidth = 1;
        for (const t of allTargets) {
          if (destroyedSet.has(t.id) || t.samRangeKm <= 0) continue;
          const [tx, ty] = toXY(t.x, t.z);
          const rPx = t.samRangeKm * 1000 * sc;
          if (rPx < 2) continue;
          ctx.beginPath();
          ctx.arc(tx, ty, rPx, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.font = '8.5px monospace';
        for (const ap of this.airports) {
          const [ax, ay] = toXY(ap.x, ap.z);
          if (ax < -6 || ax > w + 6 || ay < -6 || ay > h + 6) continue;
          const isHomeOrRtb = ap.icao === mission.homeBaseIcao || ap.icao === mission.rtbBaseIcao;
          ctx.fillStyle = ap.faction === 'enemy' ? 'rgba(248,113,113,0.45)' : isHomeOrRtb ? '#22d3ee' : 'rgba(34,211,238,0.55)';
          ctx.fillRect(ax - 2.5, ay - 2.5, 5, 5);
          if (isHomeOrRtb || zoom >= 2.2) ctx.fillText(ap.icao, ax + 5, ay + 3);
        }

        for (const t of allTargets) {
          const [tx, ty] = toXY(t.x, t.z);
          if (tx < -8 || tx > w + 8 || ty < -8 || ty > h + 8) continue;
          if (destroyedSet.has(t.id)) {
            ctx.strokeStyle = 'rgba(148,163,184,0.4)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(tx - 3, ty - 3); ctx.lineTo(tx + 3, ty + 3);
            ctx.moveTo(tx + 3, ty - 3); ctx.lineTo(tx - 3, ty + 3);
            ctx.stroke();
            continue;
          }
          const isUsr = usrSet.has(t.id);
          const isPri = t.id === mission.primary.id;
          const isSec = t.id === mission.secondary.id;
          const isSam = t.category === 'sam_site' || t.category === 'radar_site';
          const col = isUsr ? '#e879f9' : isPri ? '#ffd166' : isSec ? '#38bdf8' : isSam ? '#fb923c' : '#facc15';
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(tx, ty, isPri || isSec || isUsr ? 4 : 2.7, 0, Math.PI * 2);
          ctx.fill();
          if (isUsr || isPri || isSec) {
            ctx.font = 'bold 8.5px monospace';
            ctx.fillText(isUsr ? 'USR' : isPri ? 'PRI' : 'SEC', tx + 6, ty + 3);
          } else if (zoom >= 2.2) {
            ctx.font = '8px monospace';
            ctx.fillText(t.name.slice(0, 18), tx + 5, ty + 3);
          }
        }
      };

      drawBriefingMap();

      // Zoom buttons (+ / - / FIT)
      const applyZoom = (factor: number) => {
        zoom = Math.max(0.8, Math.min(8.0, zoom * factor));
        drawBriefingMap();
      };
      (this.overlay.querySelector('#bmap-zin') as HTMLButtonElement | null)?.addEventListener('click', () => applyZoom(1.4));
      (this.overlay.querySelector('#bmap-zout') as HTMLButtonElement | null)?.addEventListener('click', () => applyZoom(1 / 1.4));
      (this.overlay.querySelector('#bmap-fit') as HTMLButtonElement | null)?.addEventListener('click', () => {
        zoom = 1.0;
        viewCenterX = (minX + maxX) * 0.5;
        viewCenterZ = (minZ + maxZ) * 0.5;
        drawBriefingMap();
      });

      // Mouse wheel zoom around cursor
      bCanvas.addEventListener(
        'wheel',
        (ev) => {
          ev.preventDefault();
          const rect = bCanvas.getBoundingClientRect();
          const mx = ((ev.clientX - rect.left) / rect.width) * w;
          const my = ((ev.clientY - rect.top) / rect.height) * h;
          const beforeX = viewCenterX + (mx - w * 0.5) / curScale();
          const beforeZ = viewCenterZ + (my - h * 0.5) / curScale();
          const factor = ev.deltaY < 0 ? 1.22 : 1 / 1.22;
          zoom = Math.max(0.8, Math.min(8.0, zoom * factor));
          viewCenterX = beforeX - (mx - w * 0.5) / curScale();
          viewCenterZ = beforeZ - (my - h * 0.5) / curScale();
          drawBriefingMap();
        },
        { passive: false },
      );

      // Drag to pan, short click to mark/unmark USR target
      let dragging = false;
      let startClientX = 0;
      let startClientY = 0;
      let lastClientX = 0;
      let lastClientY = 0;
      let movedPx = 0;

      bCanvas.addEventListener('pointerdown', (ev) => {
        dragging = true;
        movedPx = 0;
        startClientX = lastClientX = ev.clientX;
        startClientY = lastClientY = ev.clientY;
        bCanvas.style.cursor = 'grabbing';
        bCanvas.setPointerCapture(ev.pointerId);
      });
      bCanvas.addEventListener('pointermove', (ev) => {
        if (!dragging) return;
        const rect = bCanvas.getBoundingClientRect();
        const dxCanvas = ((ev.clientX - lastClientX) / rect.width) * w;
        const dyCanvas = ((ev.clientY - lastClientY) / rect.height) * h;
        movedPx += Math.hypot(ev.clientX - lastClientX, ev.clientY - lastClientY);
        lastClientX = ev.clientX;
        lastClientY = ev.clientY;
        viewCenterX -= dxCanvas / curScale();
        viewCenterZ -= dyCanvas / curScale();
        drawBriefingMap();
      });
      bCanvas.addEventListener('pointerup', (ev) => {
        if (!dragging) return;
        dragging = false;
        bCanvas.style.cursor = 'grab';
        if (movedPx < 6 && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) < 6) {
          const rect = bCanvas.getBoundingClientRect();
          const cx = ((ev.clientX - rect.left) / rect.width) * w;
          const cy = ((ev.clientY - rect.top) / rect.height) * h;
          let best: MilitaryTargetData | null = null;
          let bestD = 14;
          for (const t of allTargets) {
            if (destroyedSet.has(t.id)) continue;
            const [tx, ty] = toXY(t.x, t.z);
            const d = Math.hypot(tx - cx, ty - cy);
            if (d < bestD) { bestD = d; best = t; }
          }
          if (best) {
            this.callbacks.onToggleUserTarget?.(best.id);
            drawBriefingMap();
          }
        }
      });
    }

    this.overlay.classList.add('open');
  }

  showMissionStatus(
    mission: MissionBriefing,
    profile: PilotProfile,
    stats: {
      primaryDestroyed: boolean;
      secondaryDestroyed: boolean;
      groundKills: number;
      airKills: number;
      score: number;
      rearmCount: number;
      onResume: () => void;
      onEndSortie: () => void;
    },
  ): void {
    this.currentMission = mission;
    this.profile = profile;
    const activeTheaterMeta = THEATER_CATALOG.find((t) => t.id === mission.theaterId) ?? THEATER_CATALOG[0];

    this.overlay.innerHTML = `
      <div class="mission-card">
        <div class="mission-top">
          <div>
            <div class="mission-kicker">${activeTheaterMeta.label.toUpperCase()} • IN-FLIGHT STATUS</div>
            <h2 class="mission-title">OPERATION ${mission.codename}</h2>
          </div>
          <div class="pilot-badge">
            <div class="pilot-rank">${getRankForScore(profile.careerScore)}</div>
            <div class="pilot-stats">${profile.callsign} • +${stats.score.toLocaleString('en-US')} PTS</div>
          </div>
        </div>

        <div class="debrief-rows">
          <div class="d-row"><span>Primary (${mission.primary.name})</span><strong class="${stats.primaryDestroyed ? 'ok' : 'miss'}">${stats.primaryDestroyed ? '✓ DESTROYED' : 'ACTIVE'}</strong></div>
          <div class="d-row"><span>Secondary (${mission.secondary.name})</span><strong class="${stats.secondaryDestroyed ? 'ok' : 'miss'}">${stats.secondaryDestroyed ? '✓ DESTROYED' : 'ACTIVE'}</strong></div>
          <div class="d-row"><span>Recommended RTB Base</span><strong style="color:#22d3ee;">${mission.rtbBaseName} (${mission.rtbBaseIcao})</strong></div>
          <div class="d-row"><span>Current Sortie Kills</span><strong>${stats.groundKills} A/G • ${stats.airKills} A/A</strong></div>
          ${stats.rearmCount > 0 ? `<div class="d-row"><span>Base Rearms</span><strong class="miss">×${stats.rearmCount} (-${stats.rearmCount * 250} PTS)</strong></div>` : ''}
        </div>

        <div class="tgt-card" style="border-color:rgba(250,204,21,0.35);background:rgba(15,23,42,0.72);margin-top:8px;">
          <div class="tgt-tag" style="color:#facc15;">TACTICAL BRIEFING &amp; RISKS</div>
          <div style="font-size:12px;line-height:1.45;color:#e2e8f0;margin-top:3px;">${mission.briefingSummary}</div>
          <div style="font-size:11.5px;line-height:1.4;color:#fca5a5;margin-top:5px;">⚠ ${mission.riskNotes}</div>
        </div>

        <div class="mission-actions" style="margin-top:12px;">
          <button id="ms-end" class="m-btn m-btn-sec">End Sortie &amp; Debrief</button>
          <button id="ms-resume" class="m-btn m-btn-go">▶ RESUME SORTIE</button>
        </div>
      </div>
    `;

    (this.overlay.querySelector('#ms-resume') as HTMLButtonElement).onclick = () => {
      this.hide();
      stats.onResume();
    };
    (this.overlay.querySelector('#ms-end') as HTMLButtonElement).onclick = () => {
      stats.onEndSortie();
    };

    this.overlay.classList.add('open');
  }

  showDebrief(summary: DebriefSummary, profile: PilotProfile): void {
    this.profile = profile;
    const promoted = summary.rankBefore !== summary.rankAfter;
    const headerStatus = summary.careerEnded
      ? 'DESK JOB — CAREER ENDED'
      : summary.ejected
        ? summary.captured
          ? 'EJECTED — CAPTURED & RESCUED (CSAR)'
          : 'EJECTED — FRIENDLY RESCUE'
        : summary.crashed
          ? 'AIRCRAFT LOST'
          : summary.primaryDestroyed && summary.safeRtb
            ? 'MISSION ACCOMPLISHED'
            : summary.safeRtb
              ? 'RETURN TO BASE (RTB)'
              : 'SORTIE ENDED';

    const powHtml = summary.careerEnded
      ? `<div class="debrief-award" style="border-color:rgba(248,113,113,0.65);background:rgba(127,29,29,0.35);color:#fecaca;">
          <div><strong>GROUNDED BY COMMAND (${summary.capturesAfter}/4 CAPTURES)</strong></div>
          <div>After four POW captures, Command has reassigned you to a desk job. Your combat career has ended.</div>
        </div>`
      : summary.ejected
        ? `<div class="debrief-award" style="border-color:rgba(250,204,21,0.55);background:rgba(113,63,18,0.32);color:#fef08a;">
            <div><strong>${summary.captured ? `POW CAPTURE ${summary.capturesAfter}/4 — CSAR RESCUE` : 'SAFE EJECTION OVER FRIENDLY TERRITORY'}</strong></div>
            <div>${summary.captured ? 'Rescued and returned to flight status. 4 captures end your career.' : 'Picked up by friendly SAR helicopter and returned to base.'}</div>
          </div>`
        : '';

    const awardsHtml =
      promoted || summary.newMedals.length > 0
        ? `<div class="debrief-award">
            ${promoted ? `<div>🎖 PROMOTION: <strong>${summary.rankBefore} → ${summary.rankAfter}</strong></div>` : ''}
            ${summary.newMedals.map((m) => `<div>★ NEW DECORATION: <strong>${m}</strong></div>`).join('')}
          </div>`
        : '';

    this.overlay.innerHTML = `
      <div class="mission-card">
        <div class="mission-top">
          <div>
            <div class="mission-kicker">DEBRIEFING • OPERATION ${summary.mission.codename}</div>
            <h2 class="mission-title">${headerStatus}</h2>
          </div>
          <div class="pilot-badge">
            <div class="pilot-rank">${summary.rankAfter}</div>
            <div class="pilot-stats">${profile.callsign} • Total ${profile.careerScore.toLocaleString('en-US')} PTS</div>
          </div>
        </div>

        ${powHtml}
        ${awardsHtml}

        <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:12px;margin:10px 0 12px;">
          <div style="background:rgba(4,12,18,0.85);border:1px solid rgba(56,189,248,0.3);border-radius:8px;padding:6px;position:relative;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font:600 10px monospace;color:#94a3b8;letter-spacing:0.06em;">
              <span>SORTIE REPLAY MAP</span>
              <button id="d-replay-btn" type="button" style="background:rgba(34,211,238,0.16);border:1px solid rgba(34,211,238,0.45);color:#67e8f9;font:700 10px monospace;padding:2px 8px;border-radius:4px;cursor:pointer;">↻ REPLAY</button>
            </div>
            <canvas id="debrief-map" width="380" height="200" style="width:100%;height:auto;display:block;border-radius:4px;background:#040d14;"></canvas>
          </div>
          <div style="background:rgba(4,12,18,0.85);border:1px solid rgba(56,189,248,0.3);border-radius:8px;padding:8px;display:flex;flex-direction:column;">
            <div style="font:600 10px monospace;color:#94a3b8;letter-spacing:0.06em;margin-bottom:6px;">MISSION LOG (${summary.events.length} EVENTS)</div>
            <div id="debrief-events" style="flex:1;max-height:192px;overflow-y:auto;font:11px/1.45 monospace;color:#cbd5e1;display:flex;flex-direction:column;gap:4px;"></div>
          </div>
        </div>

        <div class="debrief-rows">
          <div class="d-row"><span>Primary (${summary.mission.primary.name})</span><strong class="${summary.primaryDestroyed ? 'ok' : 'miss'}">${summary.primaryDestroyed ? 'DESTROYED' : 'FAILED'}</strong></div>
          <div class="d-row"><span>Secondary (${summary.mission.secondary.name})</span><strong class="${summary.secondaryDestroyed ? 'ok' : 'miss'}">${summary.secondaryDestroyed ? 'DESTROYED' : 'MISSED'}</strong></div>
          <div class="d-row"><span>Safe RTB Landing</span><strong class="${summary.safeRtb ? 'ok' : 'miss'}">${summary.safeRtb ? `+${summary.rtbBonus} PTS` : '0 PTS'}</strong></div>
          ${summary.rearmCount > 0 ? `<div class="d-row"><span>Base Rearm (×${summary.rearmCount})</span><strong class="miss">-${summary.rearmPenalty} PTS</strong></div>` : ''}
          <div class="d-row"><span>Kills</span><strong>${summary.groundKills} A/G • ${summary.airKills} A/A</strong></div>
          <div class="d-row"><span>POW Captures</span><strong>${summary.capturesAfter} / 4</strong></div>
          <div class="d-row d-total"><span>SORTIE SCORE</span><strong>+${summary.totalSortieScore.toLocaleString('en-US')} PTS</strong></div>
        </div>

        <div class="mission-actions">
          ${
            summary.careerEnded
              ? '<button id="d-next" class="m-btn m-btn-go">★ NEW PILOT CAREER</button>'
              : summary.crashed || summary.ejected
                ? '<button id="d-restart" class="m-btn m-btn-go">↻ RESTART MISSION</button>'
                : '<button id="d-resume" class="m-btn m-btn-sec">Back to Cockpit</button><button id="d-next" class="m-btn m-btn-go">▶ NEXT SORTIE</button>'
          }
        </div>
      </div>
    `;

    // Animate F-15 SE2 step-by-step Sortie Replay Map & Event Log
    const mapCanvas = this.overlay.querySelector('#debrief-map') as HTMLCanvasElement | null;
    const evListEl = this.overlay.querySelector('#debrief-events') as HTMLDivElement | null;
    const replayBtn = this.overlay.querySelector('#d-replay-btn') as HTMLButtonElement | null;
    let replayRaf = 0;

    const startReplay = () => {
      cancelAnimationFrame(replayRaf);
      if (!mapCanvas || !evListEl) return;
      const ctx = mapCanvas.getContext('2d');
      if (!ctx) return;

      const track = summary.flightTrack;
      const events = summary.events;
      const homeAp = this.airports.find((a) => a.icao === summary.mission.homeBaseIcao);
      const rtbAp = this.airports.find((a) => a.icao === summary.mission.rtbBaseIcao);

      // Compute bounding box covering track + PRI + SEC + Home + RTB
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      const addPt = (x: number, z: number) => {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      };
      for (const [x, z] of track) addPt(x, z);
      for (const ev of events) addPt(ev.x, ev.z);
      addPt(summary.mission.primary.x, summary.mission.primary.z);
      addPt(summary.mission.secondary.x, summary.mission.secondary.z);
      if (homeAp) addPt(homeAp.x, homeAp.z);
      if (rtbAp) addPt(rtbAp.x, rtbAp.z);
      if (!Number.isFinite(minX)) { minX = -50000; maxX = 50000; minZ = -50000; maxZ = 50000; }

      const padX = Math.max(15000, (maxX - minX) * 0.16);
      const padZ = Math.max(15000, (maxZ - minZ) * 0.16);
      minX -= padX; maxX += padX; minZ -= padZ; maxZ += padZ;

      const w = mapCanvas.width;
      const h = mapCanvas.height;
      const spanX = Math.max(1, maxX - minX);
      const spanZ = Math.max(1, maxZ - minZ);
      const scale = Math.min((w - 24) / spanX, (h - 24) / spanZ);
      const offX = (w - spanX * scale) * 0.5;
      const offY = (h - spanZ * scale) * 0.5;
      const toXY = (x: number, z: number): [number, number] => [offX + (x - minX) * scale, offY + (z - minZ) * scale];

      const maxT = Math.max(1, events.length > 0 ? events[events.length - 1].tSec : 1);
      const fmtT = (sec: number) => {
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `T+${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      };
      const evColor = (kind: string) => {
        if (kind === 'kill_ground' || kind === 'kill_air') return '#4ade80';
        if (kind === 'hit' || kind === 'crash') return '#f87171';
        if (kind === 'eject') return '#facc15';
        if (kind === 'rtb' || kind === 'takeoff') return '#38bdf8';
        return '#cbd5e1';
      };

      const startMs = performance.now();
      const durationMs = 4200;
      let lastShownEvCount = -1;

      const tick = (now: number) => {
        const prog = Math.min(1, (now - startMs) / durationMs);
        ctx.fillStyle = '#040d14';
        ctx.fillRect(0, 0, w, h);

        // Subtle tactical grid
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.09)';
        ctx.lineWidth = 1;
        for (let gx = 40; gx < w; gx += 40) {
          ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
        }
        for (let gy = 40; gy < h; gy += 40) {
          ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
        }

        // Draw airports
        ctx.font = '8px monospace';
        for (const ap of this.airports) {
          const [ax, ay] = toXY(ap.x, ap.z);
          if (ax < -6 || ax > w + 6 || ay < -6 || ay > h + 6) continue;
          ctx.fillStyle = ap.faction === 'enemy' ? 'rgba(248,113,113,0.45)' : 'rgba(34,211,238,0.75)';
          ctx.fillRect(ax - 2.5, ay - 2.5, 5, 5);
          if (ap.icao === summary.mission.homeBaseIcao || ap.icao === summary.mission.rtbBaseIcao) {
            ctx.fillText(ap.icao, ax + 5, ay + 3);
          }
        }

        // Draw PRI & SEC targets
        const drawObj = (x: number, z: number, label: string, col: string, dead: boolean) => {
          const [ox, oy] = toXY(x, z);
          ctx.strokeStyle = col;
          ctx.fillStyle = col;
          ctx.lineWidth = 1.4;
          ctx.strokeRect(ox - 4, oy - 4, 8, 8);
          if (dead) {
            ctx.beginPath();
            ctx.moveTo(ox - 5, oy - 5); ctx.lineTo(ox + 5, oy + 5);
            ctx.moveTo(ox + 5, oy - 5); ctx.lineTo(ox - 5, oy + 5);
            ctx.stroke();
          }
          ctx.font = 'bold 9px monospace';
          ctx.fillText(label, ox + 7, oy + 3);
        };
        drawObj(summary.mission.primary.x, summary.mission.primary.z, 'PRI', '#ffd166', summary.primaryDestroyed);
        drawObj(summary.mission.secondary.x, summary.mission.secondary.z, 'SEC', '#38bdf8', summary.secondaryDestroyed);

        // Draw animated flight track
        if (track.length >= 2) {
          const maxIdx = Math.max(1, Math.floor(prog * (track.length - 1)));
          ctx.strokeStyle = '#4ade80';
          ctx.lineWidth = 2;
          ctx.beginPath();
          const [x0, y0] = toXY(track[0][0], track[0][1]);
          ctx.moveTo(x0, y0);
          for (let i = 1; i <= maxIdx; i++) {
            const [xi, yi] = toXY(track[i][0], track[i][1]);
            ctx.lineTo(xi, yi);
          }
          ctx.stroke();
          // Aircraft head dot
          const [hx, hy] = toXY(track[maxIdx][0], track[maxIdx][1]);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // Draw reached events on map & update event log list
        const curT = prog * maxT;
        const shownEvents = events.filter((ev) => ev.tSec <= curT + 0.01 || prog >= 1);
        for (const ev of shownEvents) {
          const [ex, ey] = toXY(ev.x, ev.z);
          ctx.fillStyle = evColor(ev.kind);
          ctx.beginPath();
          ctx.arc(ex, ey, ev.kind === 'weapon' ? 2.2 : 3.8, 0, Math.PI * 2);
          ctx.fill();
        }

        if (shownEvents.length !== lastShownEvCount) {
          lastShownEvCount = shownEvents.length;
          if (shownEvents.length === 0) {
            evListEl.innerHTML = '<div style="color:#64748b;">No combat events logged.</div>';
          } else {
            evListEl.innerHTML = shownEvents
              .map(
                (ev) =>
                  `<div style="display:flex;gap:6px;align-items:baseline;"><span style="color:#64748b;flex-shrink:0;">${fmtT(ev.tSec)}</span><span style="color:${evColor(ev.kind)};">${ev.label}</span></div>`,
              )
              .join('');
            evListEl.scrollTop = evListEl.scrollHeight;
          }
        }

        if (prog < 1) {
          replayRaf = requestAnimationFrame(tick);
        }
      };
      replayRaf = requestAnimationFrame(tick);
    };

    if (replayBtn) replayBtn.onclick = startReplay;
    startReplay();

    const resumeBtn = this.overlay.querySelector('#d-resume') as HTMLButtonElement | null;
    if (resumeBtn) resumeBtn.onclick = () => { cancelAnimationFrame(replayRaf); this.hide(); };
    const restartBtn = this.overlay.querySelector('#d-restart') as HTMLButtonElement | null;
    if (restartBtn) {
      restartBtn.onclick = () => {
        cancelAnimationFrame(replayRaf);
        this.hide();
        this.callbacks.onRestartMission?.();
      };
    }
    const nextBtn = this.overlay.querySelector('#d-next') as HTMLButtonElement | null;
    if (nextBtn) {
      nextBtn.onclick = () => {
        cancelAnimationFrame(replayRaf);
        if (summary.careerEnded && this.callbacks.onNewCareer) {
          this.profile = this.callbacks.onNewCareer();
        }
        const next = this.callbacks.onGenerateNew(
          summary.mission.homeBaseIcao,
          summary.mission.difficulty,
          summary.mission.loadoutId,
          summary.mission.aircraftId,
        );
        this.showBriefing(next, this.profile);
      };
    }

    this.overlay.classList.add('open');
  }
}
