import { WardenAgent } from '../ai/warden';
import { GameSimulation } from '../sim/engine';
import { SimEvent } from '../sim/types';
import { TileType } from '../world/types';

export class GameHUD {
  readonly element: HTMLDivElement;
  private readonly hpEl: HTMLElement;
  private readonly staminaBar: HTMLElement;
  private readonly batteryBar: HTMLElement;
  private readonly inventoryEl: HTMLElement;
  private readonly objectiveEl: HTMLElement;
  private readonly wardenCard: HTMLElement;
  private readonly wardenStateEl: HTMLElement;
  private readonly wardenReasonEl: HTMLElement;
  private readonly wardenMetaEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly toastFeed: HTMLElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D;
  private readonly hitFlashEl: HTMLElement;

  constructor(onPauseClick: () => void) {
    this.element = document.createElement('div');
    this.element.className = 'hud-layer';
    this.element.innerHTML = `
      <div class="hit-flash"></div>
      <div class="hud-top">
        <div class="hud-card" style="min-width: 245px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <span style="font-weight:700;font-size:0.9rem;">Operative Vitals</span>
            <span class="mono" data-hp style="color:#10b981;font-weight:700;">HP 2/2</span>
          </div>
          <div class="meter-row">
            <span style="width:58px;color:var(--text-muted);">Stamina</span>
            <div class="meter-track"><div data-stamina class="meter-fill" style="width:100%;background:#38bdf8;"></div></div>
          </div>
          <div class="meter-row">
            <span style="width:58px;color:var(--text-muted);">Light</span>
            <div class="meter-track"><div data-battery class="meter-fill" style="width:100%;background:#f59e0b;"></div></div>
          </div>
          <div data-inventory class="mono" style="margin-top:8px;font-size:0.8rem;color:var(--text-muted);"></div>
        </div>

        <div class="hud-card" style="text-align:center;">
          <div class="mono" data-timer style="font-size:1.15rem;font-weight:700;">00:00</div>
          <div data-objective style="font-size:0.84rem;color:#a5f3fc;margin-top:4px;max-width:290px;"></div>
        </div>

        <div style="display:flex;gap:10px;align-items:flex-start;">
          <div data-warden-card class="hud-card warden-chip">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span style="font-weight:700;font-size:0.88rem;">Warden Telemetry</span>
              <span data-warden-state class="mono" style="font-size:0.78rem;font-weight:700;">PATROL</span>
            </div>
            <div data-warden-reason style="font-size:0.84rem;color:var(--text-primary);"></div>
            <div data-warden-meta class="mono" style="font-size:0.76rem;color:var(--text-muted);"></div>
          </div>
          <button type="button" data-pause class="btn interactive-layer" style="padding:10px 14px;">Pause</button>
        </div>
      </div>

      <div class="toast-feed"></div>
      <div class="prompt-banner" style="display:none;"></div>

      <div class="hud-bottom">
        <div class="hud-card" style="font-size:0.8rem;color:var(--text-muted);line-height:1.45;">
          <div><span class="mono" style="color:var(--text-primary);">WASD</span> Move · <span class="mono" style="color:var(--text-primary);">Shift</span> Sprint · <span class="mono" style="color:var(--text-primary);">C</span> Crouch</div>
          <div><span class="mono" style="color:var(--text-primary);">E</span> Interact/Hide · <span class="mono" style="color:var(--text-primary);">Q</span> Decoy · <span class="mono" style="color:var(--text-primary);">F</span> EMP · <span class="mono" style="color:var(--text-primary);">L</span> Light</div>
        </div>
        <div class="hud-card minimap-wrap">
          <canvas id="minimap-canvas" width="164" height="164"></canvas>
          <span class="mono" style="font-size:0.72rem;color:var(--text-muted);">Sector Radar</span>
        </div>
      </div>
    `;

    this.hpEl = this.element.querySelector('[data-hp]')!;
    this.staminaBar = this.element.querySelector('[data-stamina]')!;
    this.batteryBar = this.element.querySelector('[data-battery]')!;
    this.inventoryEl = this.element.querySelector('[data-inventory]')!;
    this.objectiveEl = this.element.querySelector('[data-objective]')!;
    this.wardenCard = this.element.querySelector('[data-warden-card]')!;
    this.wardenStateEl = this.element.querySelector('[data-warden-state]')!;
    this.wardenReasonEl = this.element.querySelector('[data-warden-reason]')!;
    this.wardenMetaEl = this.element.querySelector('[data-warden-meta]')!;
    this.timerEl = this.element.querySelector('[data-timer]')!;
    this.promptEl = this.element.querySelector('.prompt-banner')!;
    this.toastFeed = this.element.querySelector('.toast-feed')!;
    this.hitFlashEl = this.element.querySelector('.hit-flash')!;
    this.minimapCanvas = this.element.querySelector('#minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;

    this.element.querySelector('[data-pause]')!.addEventListener('click', onPauseClick);
  }

  handleEvents(events: readonly SimEvent[], reduceFlashing: boolean): void {
    for (const ev of events) {
      if (ev.type === 'ITEM_PICKED') {
        const names: Record<string, string> = {
          KEYCARD_1: 'Acquired Keycard Alpha (Tier 1)',
          KEYCARD_2: 'Acquired Keycard Beta (Tier 2)',
          EMP: 'Collected EMP Charge',
          DECOY: 'Collected Acoustic Decoy',
          BATTERY: 'Recharged Flashlight Cell',
          MEDKIT: 'Restored Emergency Shield'
        };
        this.pushToast(names[ev.kind] ?? ev.kind, '#22d3ee');
      } else if (ev.type === 'DOOR_UNLOCKED') {
        this.pushToast(`Security Door Tier ${ev.tier} Unlocked`, '#10b981');
      } else if (ev.type === 'DOOR_DENIED') {
        this.pushToast(`Access Denied — Keycard ${ev.tier === 1 ? 'Alpha' : 'Beta'} Required`, '#f59e0b');
      } else if (ev.type === 'TERMINAL_PROGRESS') {
        this.pushToast(
          ev.complete
            ? 'Maintenance Shaft Unsealed (Alternate Exit Ready)'
            : `Override Terminal Hacked (${Math.round(ev.progress * 100)}%)`,
          '#22d3ee'
        );
      } else if (ev.type === 'CHECKPOINT_SAVED') {
        this.pushToast('Data Checkpoint Synced — Local Sector Mapped', '#38bdf8');
      } else if (ev.type === 'EMP_TRIGGERED') {
        this.pushToast('EMP Pulse Discharged', '#38bdf8');
      } else if (ev.type === 'PLAYER_HIT') {
        this.pushToast(`Hit by Warden! Shield remaining: ${ev.remainingHp}`, '#ef4444');
        if (!reduceFlashing) {
          this.hitFlashEl.style.opacity = '1';
          setTimeout(() => {
            this.hitFlashEl.style.opacity = '0';
          }, 160);
        }
      }
    }
  }

  private pushToast(text: string, color: string): void {
    const item = document.createElement('div');
    item.className = 'toast-item';
    item.style.borderColor = color;
    item.textContent = text;
    this.toastFeed.appendChild(item);
    setTimeout(() => item.remove(), 2600);
  }

  update(sim: GameSimulation, warden: WardenAgent): void {
    const p = sim.player;
    this.hpEl.textContent = `HP ${p.hp}/${p.maxHp}`;
    this.hpEl.style.color = p.hp > 1 ? '#10b981' : '#ef4444';
    this.staminaBar.style.width = `${Math.round((p.stamina / p.maxStamina) * 100)}%`;
    this.batteryBar.style.width = `${Math.round((p.battery / p.maxBattery) * 100)}%`;

    const keys = [
      p.hasKey1 ? 'Alpha' : '--',
      p.hasKey2 ? 'Beta' : '--'
    ].join(' / ');
    this.inventoryEl.textContent = `Keys: ${keys} | EMP: ${p.empCharges} | Decoy: ${p.decoyCharges}`;

    if (p.hasKey2) {
      this.objectiveEl.textContent = 'Reach the Primary Airlock (South-East) to escape';
    } else if (p.overrideComplete) {
      this.objectiveEl.textContent = 'Maintenance Shaft Open — Escape or pursue Keycard Beta';
    } else if (p.hasKey1) {
      this.objectiveEl.textContent = 'Unlock Security Vault for Keycard Beta or hack Override Terminal';
    } else {
      this.objectiveEl.textContent = 'Find Keycard Alpha or hack the Maintenance Override Terminal';
    }

    const mins = Math.floor(sim.elapsedTime / 60);
    const secs = Math.floor(sim.elapsedTime % 60);
    this.timerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    const tel = warden.getTelemetry();
    this.wardenCard.className = `hud-card warden-chip state-${tel.state}`;
    this.wardenStateEl.textContent = tel.state;
    this.wardenReasonEl.textContent = tel.predictionLabel;
    this.wardenMetaEl.textContent = `Tactic: ${tel.tactic.replace(/_/g, ' ')} · Adapt ${tel.adaptationLevel}% · Conf ${Math.round(tel.predictionConfidence * 100)}%`;

    const prompt = sim.getNearestPrompt();
    if (prompt) {
      this.promptEl.style.display = 'block';
      this.promptEl.textContent = prompt.label;
    } else {
      this.promptEl.style.display = 'none';
    }

    this.drawMinimap(sim, warden);
  }

  private drawMinimap(sim: GameSimulation, warden: WardenAgent): void {
    const ctx = this.minimapCtx;
    const { width, height, grid } = sim.level;
    const cw = this.minimapCanvas.width;
    const ch = this.minimapCanvas.height;
    const cellW = cw / width;
    const cellH = ch / height;

    ctx.fillStyle = '#060a10';
    ctx.fillRect(0, 0, cw, ch);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!sim.exploredTiles.has(`${x},${y}`)) continue;
        const t = grid[y][x];
        if (t === TileType.WALL || t === TileType.PILLAR) {
          ctx.fillStyle = '#1e293b';
        } else if (t === TileType.EXIT_MAIN) {
          ctx.fillStyle = sim.player.hasKey2 ? '#10b981' : '#ef4444';
        } else if (t === TileType.EXIT_ALT) {
          ctx.fillStyle = sim.player.overrideComplete ? '#10b981' : '#f59e0b';
        } else if (t === TileType.DOOR_T1 || t === TileType.DOOR_T2) {
          ctx.fillStyle = sim.isDoorUnlocked(x, y) ? '#10b981' : '#f59e0b';
        } else if (t === TileType.LOCKER) {
          ctx.fillStyle = '#38bdf8';
        } else {
          ctx.fillStyle = '#0f172a';
        }
        ctx.fillRect(x * cellW, y * cellH, Math.ceil(cellW), Math.ceil(cellH));
      }
    }

    // Uncollected items in explored tiles
    for (const item of sim.level.items) {
      if (item.collected) continue;
      if (!sim.exploredTiles.has(`${item.x},${item.y}`)) continue;
      ctx.fillStyle =
        item.kind === 'KEYCARD_1'
          ? '#f59e0b'
          : item.kind === 'KEYCARD_2'
            ? '#ef4444'
            : '#a855f7';
      ctx.fillRect(
        (item.x + 0.2) * cellW,
        (item.y + 0.2) * cellH,
        Math.max(3, cellW * 0.6),
        Math.max(3, cellH * 0.6)
      );
    }

    // Player marker
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.arc(sim.player.x * cellW, sim.player.y * cellH, Math.max(3, cellW * 0.45), 0, Math.PI * 2);
    ctx.fill();

    // Show Warden radar blip only when close (< 7 tiles) or actively pursuing
    const dist = Math.hypot(warden.x - sim.player.x, warden.y - sim.player.y);
    if (dist < 7 || warden.state === 'PURSUIT') {
      ctx.fillStyle = warden.state === 'PURSUIT' ? '#ef4444' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(warden.x * cellW, warden.y * cellH, Math.max(3, cellW * 0.48), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
