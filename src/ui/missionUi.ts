import {
  DIFFICULTIES,
  getRankForScore,
  LOADOUT_PRESETS,
  THEATER_CATALOG,
  type DebriefSummary,
  type DifficultyId,
  type LoadoutPresetId,
  type MissionBriefing,
  type PilotProfile,
  type TheaterId,
} from '../mission/missionManager';
import type { AircraftSpec } from '../aircraft/types';
import type { AirportData } from '../world/types';

export interface MissionUiCallbacks {
  onGenerateNew: (
    homeBaseIcao: string,
    difficulty: DifficultyId,
    loadoutId: LoadoutPresetId,
    aircraftId: string,
  ) => MissionBriefing;
  onStartMission: (mission: MissionBriefing, callsign: string) => void;
  onEndMissionDebrief: () => void;
  onTheaterChange: (theaterId: TheaterId) => void;
}

export class MissionModalController {
  private readonly overlay: HTMLDivElement;
  private readonly pillBtn: HTMLButtonElement;
  private readonly callbacks: MissionUiCallbacks;
  private readonly coalitionBases: AirportData[];
  private readonly aircraftList: AircraftSpec[];
  private currentMission: MissionBriefing;
  private profile: PilotProfile;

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
    this.callbacks = callbacks;
    const coal = airports.filter((a) => a.faction === 'coalition' || a.type === 'carrier');
    this.coalitionBases = coal.length > 0 ? coal : airports.slice(0, 6);

    this.overlay = document.createElement('div');
    this.overlay.className = 'mission-modal-overlay';
    document.body.appendChild(this.overlay);

    // Compact always-accessible Mission/Debrief button at top-right below top-bar
    this.pillBtn = document.createElement('button');
    this.pillBtn.className = 'mission-pill-btn';
    this.pillBtn.textContent = '★ MISE / DEBRIEF';
    this.pillBtn.title = 'Otevřít briefing mise nebo ukončit let do debriefingu';
    this.pillBtn.onclick = () => this.callbacks.onEndMissionDebrief();
    document.body.appendChild(this.pillBtn);
  }

  isOpen(): boolean {
    return this.overlay.classList.contains('open');
  }

  hide(): void {
    this.overlay.classList.remove('open');
  }

  showBriefing(mission: MissionBriefing, profile: PilotProfile): void {
    this.currentMission = mission;
    this.profile = profile;
    const rank = getRankForScore(profile.careerScore);
    const activeTheaterMeta = THEATER_CATALOG.find((t) => t.id === mission.theaterId) ?? THEATER_CATALOG[0];

    const theaterOpts = THEATER_CATALOG.map(
      (th) => `<option value="${th.id}" ${th.id === mission.theaterId ? 'selected' : ''}>${th.label}</option>`,
    ).join('');

    const aircraftOpts = this.aircraftList
      .map((ac) => {
        const yr = ac.introYear ? ` (${ac.introYear}` : '';
        const stealth =
          ac.fighter?.stealthRcsFactor && ac.fighter.stealthRcsFactor < 0.9
            ? ` • Stealth −${Math.round((1 - ac.fighter.stealthRcsFactor) * 100)} %`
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
      .map(
        (d) => `<option value="${d.id}" ${d.id === mission.difficulty ? 'selected' : ''}>${d.label}</option>`,
      )
      .join('');

    const loadOpts = LOADOUT_PRESETS.map(
      (l) => `<option value="${l.id}" ${l.id === mission.loadoutId ? 'selected' : ''}>${l.label} — ${l.summary}</option>`,
    ).join('');

    const medalsHtml =
      profile.medals.length > 0
        ? profile.medals.map((m) => `<span class="medal-chip">★ ${m}</span>`).join('')
        : '<span class="muted">Zatím bez vyznamenání</span>';

    this.overlay.innerHTML = `
      <div class="mission-card">
        <div class="mission-top">
          <div>
            <div class="mission-kicker">${activeTheaterMeta.label.toUpperCase()}</div>
            <h2 class="mission-title">OPERACE ${mission.codename}</h2>
          </div>
          <div class="pilot-badge">
            <div class="pilot-rank">${rank}</div>
            <input id="pilot-callsign" class="pilot-input" value="${profile.callsign}" maxlength="16" />
            <div class="pilot-stats">${profile.careerScore.toLocaleString('cs-CZ')} PTS • ${profile.sorties} misí • ${profile.airKills} A/A • ${profile.groundKills} A/G</div>
          </div>
        </div>

        <div class="mission-medals">${medalsHtml}</div>

        <div class="mission-targets-grid">
          <div class="tgt-card tgt-primary">
            <div class="tgt-tag">PRIMÁRNÍ CÍL (+2500)</div>
            <div class="tgt-name">${mission.primary.name}</div>
            <div class="tgt-meta">${mission.primaryDistNm.toFixed(0)} NM od základny • PVO: ${mission.primary.samType} (${mission.primary.samRangeKm} km)</div>
            <div class="tgt-desc">${mission.primary.description}</div>
          </div>
          <div class="tgt-card tgt-secondary">
            <div class="tgt-tag">SEKUNDÁRNÍ CÍL (+1200)</div>
            <div class="tgt-name">${mission.secondary.name}</div>
            <div class="tgt-meta">${mission.secondaryDistNm.toFixed(0)} NM od základny • PVO: ${mission.secondary.samType} (${mission.secondary.samRangeKm} km)</div>
            <div class="tgt-desc">${mission.secondary.description}</div>
          </div>
        </div>

        <div class="mission-form">
          <label class="full-span">
            <span>Bojiště / Kampaň</span>
            <select id="m-theater">${theaterOpts}</select>
          </label>
          <label>
            <span>Stíhací letoun</span>
            <select id="m-aircraft">${aircraftOpts}</select>
          </label>
          <label>
            <span>Obtížnost</span>
            <select id="m-diff">${diffOpts}</select>
          </label>
          <label class="full-span">
            <span>Výchozí základna (start ze země / paluby letadlové lodi)</span>
            <select id="m-base">${baseOpts}</select>
          </label>
          <label class="full-span">
            <span>Výzbroj na závěsníky</span>
            <select id="m-loadout">${loadOpts}</select>
          </label>
        </div>

        <div class="mission-actions">
          <button id="m-regen" class="m-btn m-btn-sec">↻ Nové cíle</button>
          <button id="m-launch" class="m-btn m-btn-go">▶ ZAHÁJIT MISI (VZLET ZE ZÁKLADNY)</button>
        </div>
      </div>
    `;

    const theaterSel = this.overlay.querySelector('#m-theater') as HTMLSelectElement;
    const acSel = this.overlay.querySelector('#m-aircraft') as HTMLSelectElement;
    const baseSel = this.overlay.querySelector('#m-base') as HTMLSelectElement;
    const diffSel = this.overlay.querySelector('#m-diff') as HTMLSelectElement;
    const loadSel = this.overlay.querySelector('#m-loadout') as HTMLSelectElement;
    const callsignInput = this.overlay.querySelector('#pilot-callsign') as HTMLInputElement;

    theaterSel.onchange = () => {
      this.callbacks.onTheaterChange(theaterSel.value as TheaterId);
    };

    const regenerate = () => {
      this.profile.callsign = callsignInput.value.trim() || 'STRIKE 1';
      const next = this.callbacks.onGenerateNew(
        baseSel.value,
        diffSel.value as DifficultyId,
        loadSel.value as LoadoutPresetId,
        acSel.value,
      );
      this.showBriefing(next, this.profile);
    };

    baseSel.onchange = regenerate;
    diffSel.onchange = regenerate;
    acSel.onchange = () => {
      this.currentMission.aircraftId = acSel.value;
      if (acSel.value === 'f117a') {
        loadSel.value = 'stealth';
        this.currentMission.loadoutId = 'stealth';
      }
    };
    loadSel.onchange = () => {
      this.currentMission.loadoutId = loadSel.value as LoadoutPresetId;
    };
    (this.overlay.querySelector('#m-regen') as HTMLButtonElement).onclick = regenerate;
    (this.overlay.querySelector('#m-launch') as HTMLButtonElement).onclick = () => {
      this.currentMission.homeBaseIcao = baseSel.value;
      this.currentMission.difficulty = diffSel.value as DifficultyId;
      this.currentMission.loadoutId = loadSel.value as LoadoutPresetId;
      this.currentMission.aircraftId = acSel.value;
      this.hide();
      this.callbacks.onStartMission(this.currentMission, callsignInput.value.trim() || 'STRIKE 1');
    };

    this.overlay.classList.add('open');
  }

  showDebrief(summary: DebriefSummary, profile: PilotProfile): void {
    this.profile = profile;
    const promoted = summary.rankBefore !== summary.rankAfter;
    const headerStatus = summary.crashed
      ? 'LETOUN ZTRACEN'
      : summary.primaryDestroyed && summary.safeRtb
        ? 'MISE ÚSPĚŠNĚ SPLNĚNA'
        : summary.safeRtb
          ? 'NÁVRAT NA ZÁKLADNU (RTB)'
          : 'LET UKONČEN';

    const awardsHtml =
      promoted || summary.newMedals.length > 0
        ? `<div class="debrief-award">
            ${promoted ? `<div>🎖 POVÝŠENÍ: <strong>${summary.rankBefore} → ${summary.rankAfter}</strong></div>` : ''}
            ${summary.newMedals.map((m) => `<div>★ NOVÉ VYZNAMENÁNÍ: <strong>${m}</strong></div>`).join('')}
          </div>`
        : '';

    this.overlay.innerHTML = `
      <div class="mission-card">
        <div class="mission-top">
          <div>
            <div class="mission-kicker">DEBRIEFING • OPERACE ${summary.mission.codename}</div>
            <h2 class="mission-title">${headerStatus}</h2>
          </div>
          <div class="pilot-badge">
            <div class="pilot-rank">${summary.rankAfter}</div>
            <div class="pilot-stats">${profile.callsign} • Celkem ${profile.careerScore.toLocaleString('cs-CZ')} PTS</div>
          </div>
        </div>

        ${awardsHtml}

        <div class="debrief-rows">
          <div class="d-row"><span>Primární cíl (${summary.mission.primary.name})</span><strong class="${summary.primaryDestroyed ? 'ok' : 'miss'}">${summary.primaryDestroyed ? 'ZNIČEN' : 'NESPLNĚN'}</strong></div>
          <div class="d-row"><span>Sekundární cíl (${summary.mission.secondary.name})</span><strong class="${summary.secondaryDestroyed ? 'ok' : 'miss'}">${summary.secondaryDestroyed ? 'ZNIČEN' : 'NESPLNĚN'}</strong></div>
          <div class="d-row"><span>Bezpečné přistání na základně (RTB)</span><strong class="${summary.safeRtb ? 'ok' : 'miss'}">${summary.safeRtb ? `+${summary.rtbBonus} PTS` : '0 PTS'}</strong></div>
          <div class="d-row"><span>Zničené pozemní cíle / sestřely A/A</span><strong>${summary.groundKills} A/G • ${summary.airKills} A/A</strong></div>
          <div class="d-row d-total"><span>CELKOVÉ SKÓRE MISE</span><strong>+${summary.totalSortieScore.toLocaleString('cs-CZ')} PTS</strong></div>
        </div>

        <div class="mission-actions">
          <button id="d-resume" class="m-btn m-btn-sec">Zpět do kokpitu</button>
          <button id="d-next" class="m-btn m-btn-go">▶ DALŠÍ MISE (BRIEFING)</button>
        </div>
      </div>
    `;

    (this.overlay.querySelector('#d-resume') as HTMLButtonElement).onclick = () => this.hide();
    (this.overlay.querySelector('#d-next') as HTMLButtonElement).onclick = () => {
      const next = this.callbacks.onGenerateNew(
        summary.mission.homeBaseIcao,
        summary.mission.difficulty,
        summary.mission.loadoutId,
        summary.mission.aircraftId,
      );
      this.showBriefing(next, this.profile);
    };

    this.overlay.classList.add('open');
  }
}
