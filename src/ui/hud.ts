import { WardenAgent } from '../ai/warden';
import { GameSimulation } from '../sim/engine';
import { SimEvent } from '../sim/types';
import { TileType } from '../world/types';
import { buildMinimapSnapshot, MINIMAP_COLORS } from './minimapModel';

export class GameHUD {
  readonly element: HTMLDivElement;
  private readonly hpEl: HTMLElement;
  private readonly postureEl: HTMLElement;
  private readonly staminaBar: HTMLElement;
  private readonly staminaPctEl: HTMLElement;
  private readonly batteryBar: HTMLElement;
  private readonly flashlightPillEl: HTMLElement;
  private readonly key1Row: HTMLElement;
  private readonly key1Badge: HTMLElement;
  private readonly key2Row: HTMLElement;
  private readonly key2Badge: HTMLElement;
  private readonly toolsEl: HTMLElement;
  private readonly objectiveEl: HTMLElement;
  private readonly wardenCard: HTMLElement;
  private readonly wardenStateEl: HTMLElement;
  private readonly threatEl: HTMLElement;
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
        <div class="hud-card" style="min-width: 276px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <span style="font-weight:700;font-size:0.9rem;">Operative Vitals</span>
            <div style="display:flex;gap:6px;align-items:center;">
              <span class="mono status-pill" data-posture style="color:#94a3b8;">STAND</span>
              <span class="mono" data-hp style="color:#10b981;font-weight:700;font-size:0.86rem;">HP 2/2</span>
            </div>
          </div>

          <div class="meter-row">
            <span style="width:62px;color:var(--text-muted);">Stamina</span>
            <div class="meter-track"><div data-stamina class="meter-fill" style="width:100%;background:#38bdf8;"></div></div>
            <span class="mono" data-stamina-pct style="font-size:0.74rem;color:var(--text-muted);width:34px;text-align:right;">100%</span>
          </div>

          <div class="meter-row">
            <span style="width:62px;color:var(--text-muted);">Light [L]</span>
            <div class="meter-track"><div data-battery class="meter-fill" style="width:100%;background:#f59e0b;"></div></div>
            <span class="mono status-pill" data-flashlight-pill style="color:#fbbf24;border-color:#f59e0b;">ON</span>
          </div>

          <div style="margin-top:8px;">
            <div class="key-row" data-key1-row>
              <span><strong style="color:#fbbf24;">Alpha</strong> (Tier 1 Vault)</span>
              <span class="mono" data-key1-badge style="color:var(--text-muted);">MISSING</span>
            </div>
            <div class="key-row" data-key2-row>
              <span><strong style="color:#f87171;">Beta</strong> (Tier 2 Airlock)</span>
              <span class="mono" data-key2-badge style="color:var(--text-muted);">MISSING</span>
            </div>
          </div>

          <div data-tools class="mono" style="margin-top:7px;font-size:0.78rem;color:var(--text-muted);"></div>
        </div>

        <div class="hud-card" style="text-align:center;min-width:290px;max-width:350px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-weight:700;font-size:0.86rem;color:var(--accent-cyan);">Escape Objectives</span>
            <span class="mono" data-timer style="font-size:1.05rem;font-weight:700;">00:00</span>
          </div>
          <div data-objective class="obj-list"></div>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;align-items:flex-end;">
          <div style="display:flex;gap:8px;align-items:flex-start;">
            <div data-warden-card class="hud-card warden-chip">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span style="font-weight:700;font-size:0.88rem;">Warden Threat</span>
                <div style="display:flex;gap:6px;align-items:center;">
                  <span data-threat class="mono status-pill">CALM</span>
                  <span data-warden-state class="mono" style="font-size:0.78rem;font-weight:700;">PATROL</span>
                </div>
              </div>
              <div data-warden-reason style="font-size:0.84rem;color:var(--text-primary);"></div>
              <div data-warden-meta class="mono" style="font-size:0.76rem;color:var(--text-muted);"></div>
            </div>
            <button type="button" data-pause class="btn interactive-layer" style="padding:10px 14px;">Pause</button>
          </div>

          <div class="hud-card minimap-wrap">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span style="font-weight:700;font-size:0.8rem;color:var(--text-primary);">Sector Minimap</span>
              <span class="mono" style="font-size:0.7rem;color:var(--text-muted);">LIVE</span>
            </div>
            <canvas id="minimap-canvas" width="180" height="180"></canvas>
            <div class="minimap-legend mono">
              <span class="legend-item"><span class="legend-swatch" style="background:${MINIMAP_COLORS.player};border-radius:50%;"></span>You (Blue)</span>
              <span class="legend-item"><span class="legend-swatch" style="background:${MINIMAP_COLORS.keycard};"></span>Keycards (Green)</span>
              <span class="legend-item"><span class="legend-swatch" style="background:${MINIMAP_COLORS.hidingSpot};"></span>Hiding (Purple)</span>
              <span class="legend-item"><span class="legend-swatch" style="background:${MINIMAP_COLORS.wardenPursuit};border-radius:50%;"></span>Warden (Near)</span>
            </div>
          </div>
        </div>
      </div>

      <div class="toast-feed"></div>
      <div class="prompt-banner" style="display:none;"></div>

      <div class="hud-bottom">
        <div class="hud-card" style="font-size:0.8rem;color:var(--text-muted);line-height:1.45;">
          <div><span class="mono" style="color:var(--text-primary);">WASD</span> Move · <span class="mono" style="color:var(--text-primary);">Shift</span> Sprint · <span class="mono" style="color:var(--text-primary);">C</span> Crouch</div>
          <div><span class="mono" style="color:var(--text-primary);">E</span> Interact/Hide · <span class="mono" style="color:var(--text-primary);">Q</span> Decoy · <span class="mono" style="color:var(--text-primary);">F</span> EMP · <span class="mono" style="color:var(--text-primary);">L</span> Light</div>
        </div>
      </div>
    `;

    this.hpEl = this.element.querySelector('[data-hp]')!;
    this.postureEl = this.element.querySelector('[data-posture]')!;
    this.staminaBar = this.element.querySelector('[data-stamina]')!;
    this.staminaPctEl = this.element.querySelector('[data-stamina-pct]')!;
    this.batteryBar = this.element.querySelector('[data-battery]')!;
    this.flashlightPillEl = this.element.querySelector('[data-flashlight-pill]')!;
    this.key1Row = this.element.querySelector('[data-key1-row]')!;
    this.key1Badge = this.element.querySelector('[data-key1-badge]')!;
    this.key2Row = this.element.querySelector('[data-key2-row]')!;
    this.key2Badge = this.element.querySelector('[data-key2-badge]')!;
    this.toolsEl = this.element.querySelector('[data-tools]')!;
    this.objectiveEl = this.element.querySelector('[data-objective]')!;
    this.wardenCard = this.element.querySelector('[data-warden-card]')!;
    this.wardenStateEl = this.element.querySelector('[data-warden-state]')!;
    this.threatEl = this.element.querySelector('[data-threat]')!;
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
          KEYCARD_1: 'Acquired Keycard Alpha — Unlocks Tier 1 Security Vault',
          KEYCARD_2: 'Acquired Keycard Beta — Unlocks Tier 2 Primary Airlock',
          EMP: 'Collected EMP Charge [F]',
          DECOY: 'Collected Acoustic Decoy [Q]',
          BATTERY: 'Recharged Flashlight Cell',
          MEDKIT: 'Restored Emergency Shield'
        };
        this.pushToast(names[ev.kind] ?? ev.kind, '#22d3ee');
      } else if (ev.type === 'DOOR_UNLOCKED') {
        this.pushToast(
          ev.tier === 1
            ? 'Security Vault Unlocked — Grab Keycard Beta inside!'
            : 'Primary Airlock Unlocked — Step into the Extraction Ring!',
          '#10b981'
        );
      } else if (ev.type === 'DOOR_DENIED') {
        this.pushToast(
          `Access Denied — Collect Keycard ${ev.tier === 1 ? 'Alpha (Tier 1)' : 'Beta (Tier 2)'}`,
          '#f59e0b'
        );
      } else if (ev.type === 'TERMINAL_PROGRESS') {
        this.pushToast(
          ev.complete
            ? 'Maintenance Shaft Unsealed — Escape via North-East Shaft!'
            : `Override Terminal Hacked (${Math.round(ev.progress * 100)}%) — Hack once more to open Shaft`,
          '#22d3ee'
        );
      } else if (ev.type === 'CHECKPOINT_SAVED') {
        this.pushToast('Data Checkpoint Synced — Local Sector Mapped', '#38bdf8');
      } else if (ev.type === 'EMP_TRIGGERED') {
        this.pushToast('EMP Pulse Discharged', '#38bdf8');
      } else if (ev.type === 'PLAYER_HIT') {
        this.pushToast(
          `Hit by Warden! Shield: ${ev.remainingHp}/2 — Warden disengaging briefly, RUN!`,
          '#ef4444'
        );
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
    setTimeout(() => item.remove(), 2900);
  }

  update(sim: GameSimulation, warden: WardenAgent): void {
    const p = sim.player;
    const pips = Array.from({ length: p.maxHp }, (_, i) => (i < p.hp ? '■' : '□')).join('');
    this.hpEl.textContent = `HP ${p.hp}/${p.maxHp} ${pips}`;
    this.hpEl.style.color = p.hp > 1 ? '#10b981' : '#ef4444';

    if (p.hidingLockerId) {
      this.postureEl.textContent = 'HIDDEN';
      this.postureEl.style.color = '#22d3ee';
      this.postureEl.style.borderColor = '#22d3ee';
    } else if (p.sprinting) {
      this.postureEl.textContent = 'SPRINT';
      this.postureEl.style.color = '#f59e0b';
      this.postureEl.style.borderColor = '#f59e0b';
    } else if (p.crouching) {
      this.postureEl.textContent = 'CROUCH';
      this.postureEl.style.color = '#38bdf8';
      this.postureEl.style.borderColor = '#38bdf8';
    } else {
      this.postureEl.textContent = 'STAND';
      this.postureEl.style.color = '#94a3b8';
      this.postureEl.style.borderColor = 'var(--border-steel)';
    }

    const stamPct = Math.round((p.stamina / p.maxStamina) * 100);
    this.staminaBar.style.width = `${stamPct}%`;
    this.staminaPctEl.textContent = `${stamPct}%`;
    this.batteryBar.style.width = `${Math.round((p.battery / p.maxBattery) * 100)}%`;

    if (p.hidingLockerId) {
      this.flashlightPillEl.textContent = p.flashlightOn ? 'STOWED (ON)' : 'OFF';
      this.flashlightPillEl.style.color = '#38bdf8';
      this.flashlightPillEl.style.borderColor = '#38bdf8';
    } else if (p.flashlightOn) {
      this.flashlightPillEl.textContent = 'ON';
      this.flashlightPillEl.style.color = '#fbbf24';
      this.flashlightPillEl.style.borderColor = '#f59e0b';
    } else {
      this.flashlightPillEl.textContent = 'OFF';
      this.flashlightPillEl.style.color = '#94a3b8';
      this.flashlightPillEl.style.borderColor = 'var(--border-steel)';
    }

    this.key1Row.className = `key-row${p.hasKey1 ? ' collected' : ''}`;
    this.key1Badge.textContent = p.hasKey1 ? 'COLLECTED' : 'MISSING';
    this.key1Badge.style.color = p.hasKey1 ? '#10b981' : '#fbbf24';

    this.key2Row.className = `key-row${p.hasKey2 ? ' collected' : ''}`;
    this.key2Badge.textContent = p.hasKey2 ? 'COLLECTED' : 'MISSING';
    this.key2Badge.style.color = p.hasKey2 ? '#10b981' : '#f87171';

    this.toolsEl.textContent = `EMP [F]: ${p.empCharges} · Decoy [Q]: ${p.decoyCharges} · Hack: ${Math.round(p.overrideProgress * 100)}%`;

    const step1Cls = p.hasKey1 ? 'done' : 'active';
    const step2Cls = p.hasKey2 ? 'done' : p.hasKey1 ? 'active' : '';
    const step3Cls = p.hasKey2 ? 'active' : '';
    const altCls = p.overrideComplete ? 'active' : '';
    const hackCount = Math.round(p.overrideProgress * 2);

    this.objectiveEl.innerHTML = `
      <div class="obj-step ${step1Cls}">${p.hasKey1 ? '✓' : '1.'} Collect <strong>Keycard Alpha</strong> (opens Tier 1 Vault)</div>
      <div class="obj-step ${step2Cls}">${p.hasKey2 ? '✓' : '2.'} Unlock Vault &amp; collect <strong>Keycard Beta</strong></div>
      <div class="obj-step ${step3Cls}">3. Unlock Airlock &amp; reach <strong>Primary Exit</strong></div>
      <div class="obj-step ${altCls}" style="border-top:1px solid var(--border-steel);padding-top:3px;margin-top:2px;">
        ${p.overrideComplete ? '★' : 'ALT:'} Hack <strong>Override Terminal</strong> (${hackCount}/2) → <strong>Maintenance Exit</strong> (no keys needed)
      </div>
    `;

    const mins = Math.floor(sim.elapsedTime / 60);
    const secs = Math.floor(sim.elapsedTime % 60);
    this.timerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    const tel = warden.getTelemetry();
    const wardenDist = Math.hypot(warden.x - p.x, warden.y - p.y);
    this.wardenCard.className = `hud-card warden-chip state-${tel.state}`;
    this.wardenStateEl.textContent = tel.state;

    if (tel.state === 'STUNNED') {
      this.threatEl.textContent = `STUN ${tel.stunRemaining.toFixed(1)}s`;
      this.threatEl.style.color = '#60a5fa';
      this.threatEl.style.borderColor = '#60a5fa';
    } else if (tel.state === 'RETREAT') {
      this.threatEl.textContent = `RECOVER ${tel.retreatRemaining.toFixed(1)}s`;
      this.threatEl.style.color = '#38bdf8';
      this.threatEl.style.borderColor = '#38bdf8';
    } else if (tel.state === 'PURSUIT') {
      this.threatEl.textContent = 'HUNTING!';
      this.threatEl.style.color = '#ef4444';
      this.threatEl.style.borderColor = '#ef4444';
    } else if (wardenDist <= 6.5) {
      this.threatEl.textContent = 'CLOSE';
      this.threatEl.style.color = '#fb923c';
      this.threatEl.style.borderColor = '#fb923c';
    } else if (tel.state === 'INTERCEPT' || tel.state === 'INVESTIGATE' || tel.state === 'CHECK_LOCKER') {
      this.threatEl.textContent = 'ALERT';
      this.threatEl.style.color = '#22d3ee';
      this.threatEl.style.borderColor = '#22d3ee';
    } else {
      this.threatEl.textContent = 'PATROL';
      this.threatEl.style.color = '#fbbf24';
      this.threatEl.style.borderColor = '#f59e0b';
    }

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
    const snap = buildMinimapSnapshot(sim, warden);

    ctx.fillStyle = '#060a10';
    ctx.fillRect(0, 0, cw, ch);

    // Draw maze layout (faint blueprint for unexplored tiles, crisp contrast for explored tiles)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const explored = sim.exploredTiles.has(`${x},${y}`);
        const t = grid[y][x];
        if (t === TileType.WALL || t === TileType.PILLAR) {
          ctx.fillStyle = explored ? '#2f4159' : '#0d1521';
        } else if (t === TileType.EXIT_MAIN) {
          ctx.fillStyle = sim.player.hasKey2 ? '#10b981' : '#f8fafc';
        } else if (t === TileType.EXIT_ALT) {
          ctx.fillStyle = sim.player.overrideComplete ? '#10b981' : '#fbbf24';
        } else if (t === TileType.DOOR_T1 || t === TileType.DOOR_T2) {
          ctx.fillStyle = sim.isDoorUnlocked(x, y)
            ? MINIMAP_COLORS.doorUnlocked
            : MINIMAP_COLORS.doorLocked;
        } else if (t === TileType.TERMINAL) {
          ctx.fillStyle = sim.player.overrideComplete ? '#10b981' : MINIMAP_COLORS.terminal;
        } else {
          ctx.fillStyle = explored ? '#172334' : '#090f18';
        }
        ctx.fillRect(x * cellW, y * cellH, Math.ceil(cellW), Math.ceil(cellH));
      }
    }

    // Hiding Spots: Vibrant Purple (#d946ef), always visible and aligned to tile centers
    for (const h of snap.hidingSpots) {
      const px = h.x * cellW;
      const py = h.y * cellH;
      const size = Math.max(5, Math.min(cellW, cellH) * 0.72);
      ctx.fillStyle = MINIMAP_COLORS.hidingSpot;
      ctx.fillRect(px - size / 2, py - size / 2, size, size);
      ctx.strokeStyle = '#f5d0fe';
      ctx.lineWidth = 1;
      ctx.strokeRect(px - size / 2, py - size / 2, size, size);
    }

    // Uncollected Keycards: Bright Green (#22c55e), removed immediately once collected
    for (const k of snap.keycards) {
      const px = k.x * cellW;
      const py = k.y * cellH;
      const r = Math.max(3.6, Math.min(cellW, cellH) * 0.44);
      ctx.fillStyle = MINIMAP_COLORS.keycard;
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px, py + r);
      ctx.lineTo(px - r, py);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#bbf7d0';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Player Character: Bright Blue (#3b82f6) with directional heading indicator
    const plx = snap.player.x * cellW;
    const ply = snap.player.y * cellH;
    const pr = Math.max(3.8, Math.min(cellW, cellH) * 0.46);
    ctx.fillStyle = MINIMAP_COLORS.player;
    ctx.beginPath();
    ctx.arc(plx, ply, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#bfdbfe';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(plx, ply);
    ctx.lineTo(
      plx + Math.cos(snap.player.facingAngle) * (pr + 3),
      ply + Math.sin(snap.player.facingAngle) * (pr + 3)
    );
    ctx.stroke();

    // Warden blip when nearby or actively pursuing
    if (snap.warden) {
      const wx = snap.warden.x * cellW;
      const wy = snap.warden.y * cellH;
      const wr = Math.max(3.6, Math.min(cellW, cellH) * 0.45);
      ctx.fillStyle = snap.warden.color;
      ctx.beginPath();
      ctx.arc(wx, wy, wr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fecaca';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}
