import { deriveBehavioralPatterns } from '../ai/learner';
import { MatchSummary, PersistentAIMemory } from '../ai/types';
import { GameSettings } from '../persistence/storage';
import { Difficulty } from '../sim/types';
import { MapSize } from '../world/types';

export function renderMainMenu(
  settings: GameSettings,
  memory: PersistentAIMemory,
  hasCheckpoint: boolean,
  callbacks: {
    onNewGame: (difficulty: Difficulty, mapSize: MapSize) => void;
    onContinue: () => void;
    onOpenDashboard: () => void;
    onOpenTutorial: () => void;
    onOpenSettings: () => void;
    onConfigChange: (difficulty: Difficulty, mapSize: MapSize) => void;
  }
): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'screen-backdrop';

  let difficulty = settings.difficulty;
  let mapSize = settings.mapSize;
  const patterns = deriveBehavioralPatterns(memory);

  backdrop.innerHTML = `
    <div class="panel menu-card">
      <div>
        <div class="mono" style="color:var(--accent-cyan);font-size:0.8rem;margin-bottom:6px;">
          ADAPTIVE 2.5D MAZE SURVIVAL · WARDEN MATCHES OBSERVED: ${memory.matchesPlayed}
        </div>
        <h1 class="game-title">THE LAST ESCAPE</h1>
        <p class="game-subtitle">
          Outsmart an autonomous underground hunter that observes your routes, remembers your habits across matches, and predicts where you will run next.
        </p>

        <div class="btn-stack">
          <button type="button" data-new class="btn btn-primary">
            <span>Start New Escape</span>
            <span class="mono" style="font-size:0.8rem;">ENTER</span>
          </button>
          ${
            hasCheckpoint
              ? `<button type="button" data-continue class="btn">
                  <span>Continue From Checkpoint</span>
                  <span class="mono" style="color:var(--accent-emerald);font-size:0.8rem;">SAVED</span>
                </button>`
              : ''
          }
          <button type="button" data-dashboard class="btn">
            <span>AI Learning Dashboard</span>
            <span class="mono" style="color:var(--accent-cyan);font-size:0.8rem;">${memory.matchesPlayed} RUNS</span>
          </button>
          <button type="button" data-tutorial class="btn">
            <span>Field Manual & Controls</span>
            <span class="mono" style="font-size:0.8rem;">?</span>
          </button>
          <button type="button" data-settings class="btn">
            <span>Audio & Accessibility</span>
            <span class="mono" style="font-size:0.8rem;">CFG</span>
          </button>
        </div>
      </div>

      <div class="config-group">
        <div>
          <span class="field-label">Threat Calibration (Difficulty)</span>
          <div class="segmented" data-diff-group>
            <button type="button" class="seg-btn ${difficulty === 'recruit' ? 'active' : ''}" data-diff="recruit">Recruit</button>
            <button type="button" class="seg-btn ${difficulty === 'operative' ? 'active' : ''}" data-diff="operative">Operative</button>
            <button type="button" class="seg-btn ${difficulty === 'nightmare' ? 'active' : ''}" data-diff="nightmare">Nightmare</button>
          </div>
        </div>

        <div>
          <span class="field-label">Facility Sector Scale</span>
          <div class="segmented" data-size-group>
            <button type="button" class="seg-btn ${mapSize === 'compact' ? 'active' : ''}" data-size="compact">Compact</button>
            <button type="button" class="seg-btn ${mapSize === 'standard' ? 'active' : ''}" data-size="standard">Standard</button>
            <button type="button" class="seg-btn ${mapSize === 'complex' ? 'active' : ''}" data-size="complex">Complex</button>
          </div>
        </div>

        <div style="margin-top:4px;padding-top:12px;border-top:1px solid var(--border-steel);">
          <div style="font-size:0.82rem;color:var(--text-muted);margin-bottom:6px;">Current Warden Profile of You</div>
          <div style="font-size:0.86rem;color:#a5f3fc;line-height:1.45;">
            ${patterns.slice(0, 2).join('<br/>')}
          </div>
        </div>
      </div>
    </div>
  `;

  backdrop.querySelectorAll('[data-diff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      difficulty = btn.getAttribute('data-diff') as Difficulty;
      backdrop.querySelectorAll('[data-diff]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      callbacks.onConfigChange(difficulty, mapSize);
    });
  });

  backdrop.querySelectorAll('[data-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mapSize = btn.getAttribute('data-size') as MapSize;
      backdrop.querySelectorAll('[data-size]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      callbacks.onConfigChange(difficulty, mapSize);
    });
  });

  backdrop.querySelector('[data-new]')!.addEventListener('click', () => {
    callbacks.onNewGame(difficulty, mapSize);
  });
  backdrop.querySelector('[data-continue]')?.addEventListener('click', callbacks.onContinue);
  backdrop.querySelector('[data-dashboard]')!.addEventListener('click', callbacks.onOpenDashboard);
  backdrop.querySelector('[data-tutorial]')!.addEventListener('click', callbacks.onOpenTutorial);
  backdrop.querySelector('[data-settings]')!.addEventListener('click', callbacks.onOpenSettings);

  return backdrop;
}

export function renderPauseModal(callbacks: {
  onResume: () => void;
  onSettings: () => void;
  onQuitToMenu: () => void;
}): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'screen-backdrop';
  backdrop.innerHTML = `
    <div class="panel" style="width:min(420px,100%);padding:26px;">
      <h2 style="margin:0 0 8px 0;">Simulation Paused</h2>
      <p style="margin:0 0 18px 0;color:var(--text-muted);font-size:0.9rem;">
        Your position and progress are suspended.
      </p>
      <div class="btn-stack">
        <button type="button" data-resume class="btn btn-primary">Resume Escape</button>
        <button type="button" data-settings class="btn">Audio & Accessibility</button>
        <button type="button" data-quit class="btn btn-danger">Abort to Main Menu</button>
      </div>
    </div>
  `;
  backdrop.querySelector('[data-resume]')!.addEventListener('click', callbacks.onResume);
  backdrop.querySelector('[data-settings]')!.addEventListener('click', callbacks.onSettings);
  backdrop.querySelector('[data-quit]')!.addEventListener('click', callbacks.onQuitToMenu);
  return backdrop;
}

export function renderEndScreen(
  summary: MatchSummary,
  callbacks: {
    onPlayAgain: () => void;
    onOpenDashboard: () => void;
    onMainMenu: () => void;
  }
): HTMLElement {
  const isWin = summary.outcome === 'victory';
  const backdrop = document.createElement('div');
  backdrop.className = 'screen-backdrop';
  backdrop.innerHTML = `
    <div class="panel" style="width:min(640px,100%);padding:30px;">
      <div class="mono" style="color:${isWin ? 'var(--accent-emerald)' : 'var(--accent-crimson)'};font-size:0.85rem;font-weight:700;">
        ${isWin ? 'EXTRACTION CONFIRMED' : 'OPERATIVE INTERCEPTED'}
      </div>
      <h2 style="margin:6px 0 8px 0;font-size:2rem;">
        ${isWin ? 'You Escaped the Facility' : 'Captured by The Warden'}
      </h2>
      <p style="margin:0 0 18px 0;color:var(--text-muted);font-size:0.94rem;">
        ${
          isWin
            ? `Escaped via ${summary.escapeRoute === 'alternate' ? 'the Maintenance Shaft' : 'the Primary Airlock'} in ${Math.round(summary.durationSeconds)}s. The Warden has recorded your tactics for future matches.`
            : `The Warden adapted to your movement and cornered you after ${Math.round(summary.durationSeconds)}s. Review its telemetry to shift your strategy next run.`
        }
      </p>

      <div class="stat-grid" style="margin-bottom:18px;">
        <div class="stat-box">
          <div style="font-size:0.78rem;color:var(--text-muted);">AI Prediction Hits</div>
          <div class="stat-val mono" style="font-size:1.3rem;color:var(--accent-cyan);">
            ${summary.predictionsHit}/${summary.predictionsTotal} (${Math.round(summary.predictionAccuracy * 100)}%)
          </div>
        </div>
        <div class="stat-box">
          <div style="font-size:0.78rem;color:var(--text-muted);">Visual Sightings</div>
          <div class="stat-val mono" style="font-size:1.3rem;">${summary.sightingsCount}</div>
        </div>
        <div class="stat-box">
          <div style="font-size:0.78rem;color:var(--text-muted);">Dominant AI Tactic</div>
          <div class="stat-val" style="font-size:0.98rem;margin-top:8px;color:var(--accent-amber);">
            ${summary.dominantTactic.replace(/_/g, ' ')}
          </div>
        </div>
      </div>

      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button type="button" data-again class="btn btn-primary" style="flex:1;">Play Next Match</button>
        <button type="button" data-dash class="btn" style="flex:1;">Inspect AI Dashboard</button>
        <button type="button" data-menu class="btn">Main Menu</button>
      </div>
    </div>
  `;
  backdrop.querySelector('[data-again]')!.addEventListener('click', callbacks.onPlayAgain);
  backdrop.querySelector('[data-dash]')!.addEventListener('click', callbacks.onOpenDashboard);
  backdrop.querySelector('[data-menu]')!.addEventListener('click', callbacks.onMainMenu);
  return backdrop;
}

export function renderTutorialModal(onBack: () => void): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'screen-backdrop';
  backdrop.innerHTML = `
    <div class="panel" style="width:min(680px,100%);padding:28px;">
      <h2 style="margin:0 0 12px 0;">Operative Field Manual</h2>
      <div style="color:var(--text-muted);font-size:0.92rem;line-height:1.58;display:flex;flex-direction:column;gap:10px;">
        <div><strong style="color:var(--text-primary);">Two Escape Routes:</strong><br/>1) <strong>Main Route:</strong> Collect <strong>Keycard Alpha</strong> (amber) → unlock the Tier 1 Security Vault → collect <strong>Keycard Beta</strong> (crimson) → unlock the Tier 2 Primary Airlock (South-East) and step onto the exit ring.<br/>2) <strong>Alternate Route (No Keycards):</strong> Locate the cyan <strong>Maintenance Override Terminal</strong>, hack it twice (<span class="mono">E</span> ×2 to 100%), and escape through the <strong>Maintenance Shaft</strong> (North-East).</div>
        <div><strong style="color:var(--text-primary);">Stealth & Noise:</strong> Sprinting emits wide acoustic ripples that draw The Warden across corridors. Crouch (<span class="mono">C</span>) to move silently, or duck into blue-LED <strong>Lockers</strong> (<span class="mono">E</span>) to break sightlines.</div>
        <div><strong style="color:var(--text-primary);">Tools:</strong> Throw an <strong>Acoustic Decoy</strong> (<span class="mono">Q</span>) to lure the hunter away, or fire an <strong>EMP Pulse</strong> (<span class="mono">F</span>) to scramble its sensors for 2.5 seconds.</div>
        <div><strong style="color:var(--accent-cyan);">Adaptive AI Warning:</strong> The Warden does not cheat—it only tracks what it sees or hears. However, it remembers your habits across runs: if you rely heavily on lockers, sprint routes, or one exit, it switches scanner colour to <strong style="color:var(--accent-cyan);">Cyan</strong> and intercepts ahead of you.</div>
      </div>
      <div style="margin-top:20px;display:flex;justify-content:flex-end;">
        <button type="button" data-close class="btn btn-primary">Got It</button>
      </div>
    </div>
  `;
  backdrop.querySelector('[data-close]')!.addEventListener('click', onBack);
  return backdrop;
}

export function renderSettingsModal(
  settings: GameSettings,
  onChange: (next: GameSettings) => void,
  onBack: () => void
): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'screen-backdrop';
  const cur = { ...settings };

  const sliderRow = (key: keyof GameSettings, label: string, val: number) => `
    <div style="display:grid;grid-template-columns:160px 1fr 48px;align-items:center;gap:12px;margin-bottom:10px;">
      <label style="font-size:0.88rem;color:var(--text-muted);">${label}</label>
      <input type="range" min="0" max="1" step="0.05" value="${val}" data-key="${key}" />
      <span class="mono" data-val="${key}" style="font-size:0.84rem;text-align:right;">${Math.round(val * 100)}%</span>
    </div>
  `;

  backdrop.innerHTML = `
    <div class="panel" style="width:min(520px,100%);padding:28px;">
      <h2 style="margin:0 0 16px 0;">Audio & Accessibility</h2>
      ${sliderRow('masterVolume', 'Master Volume', cur.masterVolume)}
      ${sliderRow('musicVolume', 'Tension Pulse', cur.musicVolume)}
      ${sliderRow('sfxVolume', 'Effects Volume', cur.sfxVolume)}
      ${sliderRow('ambienceVolume', 'Facility Ambience', cur.ambienceVolume)}
      ${sliderRow('shakeStrength', 'Camera Shake', cur.shakeStrength)}
      <label style="display:flex;align-items:center;gap:10px;margin:14px 0;font-size:0.9rem;cursor:pointer;">
        <input type="checkbox" data-flash ${cur.reduceFlashing ? 'checked' : ''} />
        <span>Reduce screen flashing on damage</span>
      </label>
      <div style="margin-top:20px;display:flex;justify-content:flex-end;">
        <button type="button" data-close class="btn btn-primary">Save & Close</button>
      </div>
    </div>
  `;

  backdrop.querySelectorAll('input[type="range"]').forEach((el) => {
    const input = el as HTMLInputElement;
    input.addEventListener('input', () => {
      const k = input.getAttribute('data-key') as keyof GameSettings;
      const v = Number(input.value);
      (cur[k] as number) = v;
      const badge = backdrop.querySelector(`[data-val="${k}"]`);
      if (badge) badge.textContent = `${Math.round(v * 100)}%`;
      onChange({ ...cur });
    });
  });

  const flashCb = backdrop.querySelector('[data-flash]') as HTMLInputElement;
  flashCb.addEventListener('change', () => {
    cur.reduceFlashing = flashCb.checked;
    onChange({ ...cur });
  });

  backdrop.querySelector('[data-close]')!.addEventListener('click', onBack);
  return backdrop;
}
