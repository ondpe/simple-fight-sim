import type { CommandRadioSnapshot, CommandRadioSystem } from '../combat/commandRadio';

export interface CommandRadioPanelCallbacks {
  onRequestPicture: () => void;
  onRequestTarget: () => void;
  onRequestRtb: () => void;
}

/**
 * Compact floating AWACS / Tactical Command Radio panel (bottom-left).
 * Shows Overlord callouts (bandit BRAA, SAM launches, BDA hit confirmations, RTB vectors).
 */
export class CommandRadioPanel {
  private readonly el: HTMLElement;
  private readonly freqEl: HTMLElement;
  private readonly stationEl: HTMLElement;
  private readonly logEl: HTMLElement;
  private readonly btnToggle: HTMLButtonElement;
  private readonly bodyEl: HTMLElement;

  private readonly radio: CommandRadioSystem;
  private readonly cb: CommandRadioPanelCallbacks;
  private collapsed = false;

  constructor(radio: CommandRadioSystem, callbacks: CommandRadioPanelCallbacks) {
    this.radio = radio;
    this.cb = callbacks;

    document.getElementById('atc-panel')?.remove();
    this.el = document.createElement('div');
    this.el.id = 'atc-panel';
    this.el.className = 'atc-panel';
    this.el.innerHTML = `
      <div class="atc-head">
        <span class="atc-tag">AWACS</span>
        <span id="atc-freq" class="atc-freq">255.000</span>
        <span id="atc-station" class="atc-station">OVERLORD</span>
        <button id="cmd-pic-btn" type="button" class="bar-btn atc-mini-btn" title="Request bandit picture">PIC</button>
        <button id="cmd-tgt-btn" type="button" class="bar-btn atc-mini-btn" title="Request target vector">TGT</button>
        <button id="cmd-rtb-btn" type="button" class="bar-btn atc-mini-btn" title="Request RTB vector">RTB</button>
        <button id="atc-collapse-btn" type="button" class="bar-btn atc-mini-btn" title="Toggle radio">▾</button>
      </div>
      <div id="atc-body" class="atc-body">
        <div id="atc-log" class="atc-log"></div>
      </div>
    `;
    document.body.appendChild(this.el);

    this.freqEl = this.el.querySelector('#atc-freq') as HTMLElement;
    this.stationEl = this.el.querySelector('#atc-station') as HTMLElement;
    this.logEl = this.el.querySelector('#atc-log') as HTMLElement;
    this.btnToggle = this.el.querySelector('#atc-collapse-btn') as HTMLButtonElement;
    this.bodyEl = this.el.querySelector('#atc-body') as HTMLElement;

    const picBtn = this.el.querySelector('#cmd-pic-btn') as HTMLButtonElement;
    const tgtBtn = this.el.querySelector('#cmd-tgt-btn') as HTMLButtonElement;
    const rtbBtn = this.el.querySelector('#cmd-rtb-btn') as HTMLButtonElement;

    picBtn.addEventListener('click', () => {
      picBtn.blur();
      this.cb.onRequestPicture();
    });
    tgtBtn.addEventListener('click', () => {
      tgtBtn.blur();
      this.cb.onRequestTarget();
    });
    rtbBtn.addEventListener('click', () => {
      rtbBtn.blur();
      this.cb.onRequestRtb();
    });
    this.btnToggle.addEventListener('click', () => {
      this.btnToggle.blur();
      this.collapsed = !this.collapsed;
      this.bodyEl.classList.toggle('hidden', this.collapsed);
      this.btnToggle.textContent = this.collapsed ? '▸' : '▾';
    });

    this.render(this.radio.getSnapshot());
  }

  sync(): void {
    if (!this.radio.consumeDirty()) return;
    this.render(this.radio.getSnapshot());
  }

  private render(snap: CommandRadioSnapshot): void {
    this.freqEl.textContent = snap.freq;
    this.stationEl.textContent = snap.callsign;

    const recent = snap.messages.slice(-4);
    this.logEl.innerHTML = recent
      .map((m) => {
        const cls =
          m.sender === 'alert'
            ? 'atc-msg-alert'
            : m.sender === 'bda'
              ? 'atc-msg-bda'
              : m.sender === 'pilot'
                ? 'atc-msg-pilot'
                : 'atc-msg-atc';
        const prefix = m.sender === 'pilot' ? '▶ ' : '';
        return `<div class="atc-msg ${cls}">${prefix}${m.text}</div>`;
      })
      .join('');
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }
}
