import {
  ALL_TACTICS,
  deriveBehavioralPatterns,
  HEATMAP_SIZE
} from '../ai/learner';
import { ContextKey, PersistentAIMemory } from '../ai/types';
import {
  exportAIMemoryJson,
  importAIMemoryJson,
  resetAIMemory
} from '../persistence/storage';

export function renderAIDashboard(
  memory: PersistentAIMemory,
  onBack: () => void,
  onMemoryUpdated: (next: PersistentAIMemory) => void
): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'screen-backdrop';

  const escapeRate =
    memory.matchesPlayed > 0
      ? Math.round((memory.wins / memory.matchesPlayed) * 100)
      : 0;

  const recentMatches = memory.matchHistory;
  const totalPreds = recentMatches.reduce((acc, m) => acc + m.predictionsTotal, 0);
  const totalHits = recentMatches.reduce((acc, m) => acc + m.predictionsHit, 0);
  const overallAcc = totalPreds > 0 ? Math.round((totalHits / totalPreds) * 100) : 0;
  const latestAcc =
    recentMatches.length > 0
      ? Math.round(recentMatches[recentMatches.length - 1].predictionAccuracy * 100)
      : 0;

  const patterns = deriveBehavioralPatterns(memory);
  const prefRoute =
    memory.mainExitCount === 0 && memory.altExitCount === 0
      ? 'No Escape Data Yet'
      : memory.mainExitCount >= memory.altExitCount
        ? `Main Airlock (${memory.mainExitCount}x)`
        : `Maintenance Shaft (${memory.altExitCount}x)`;

  backdrop.innerHTML = `
    <div class="panel dashboard-shell">
      <div class="dash-header">
        <div>
          <h2 style="margin:0;font-size:1.5rem;">Warden AI Learning Dashboard</h2>
          <div style="color:var(--text-muted);font-size:0.88rem;margin-top:3px;">
            Real telemetry collected from local player matches — zero fabricated metrics
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" data-export class="btn" style="padding:8px 12px;">Export Memory</button>
          <button type="button" data-import class="btn" style="padding:8px 12px;">Import JSON</button>
          <button type="button" data-reset class="btn btn-danger" style="padding:8px 12px;">Reset Memory</button>
          <button type="button" data-back class="btn btn-primary" style="padding:8px 16px;">Back</button>
        </div>
      </div>

      <div class="stat-grid">
        <div class="stat-box">
          <div style="color:var(--text-muted);font-size:0.8rem;">Matches Observed</div>
          <div class="stat-val mono">${memory.matchesPlayed}</div>
        </div>
        <div class="stat-box">
          <div style="color:var(--text-muted);font-size:0.8rem;">Player Escape Rate</div>
          <div class="stat-val mono" style="color:var(--accent-emerald);">${escapeRate}%</div>
        </div>
        <div class="stat-box">
          <div style="color:var(--text-muted);font-size:0.8rem;">Prediction Accuracy (All / Last)</div>
          <div class="stat-val mono" style="color:var(--accent-cyan);">${overallAcc}% / ${latestAcc}%</div>
        </div>
        <div class="stat-box">
          <div style="color:var(--text-muted);font-size:0.8rem;">Preferred Exit Route</div>
          <div class="stat-val" style="font-size:1.1rem;margin-top:8px;color:var(--accent-amber);">${prefRoute}</div>
        </div>
      </div>

      <div class="chart-card">
        <div style="font-weight:700;margin-bottom:10px;">Identified Behavioural Patterns</div>
        <div>
          ${patterns.map((p) => `<span class="pattern-tag">${escapeHtml(p)}</span>`).join('')}
        </div>
        <div class="mono" style="margin-top:8px;font-size:0.8rem;color:var(--text-muted);">
          Sprint EMA: ${Math.round(memory.sprintRatioEma * 100)}% ·
          Crouch EMA: ${Math.round(memory.crouchRatioEma * 100)}% ·
          Locker Usage EMA: ${Math.round(memory.lockerUsageEma * 100)}% ·
          Decoy Investigation Rate: ${Math.round(memory.decoyFallRateEma * 100)}%
        </div>
      </div>

      <div class="dash-charts">
        <div class="chart-card">
          <div style="font-weight:700;margin-bottom:8px;">Canonical Spatial Heatmap (16×16)</div>
          <canvas data-heatmap width="256" height="256" style="width:100%;border-radius:6px;border:1px solid var(--border-steel);background:#05080d;"></canvas>
          <div style="font-size:0.78rem;color:var(--text-muted);margin-top:6px;">
            Accumulated player dwell zones (exponentially decayed across matches)
          </div>
        </div>

        <div class="chart-card" style="display:flex;flex-direction:column;gap:16px;">
          <div>
            <div style="font-weight:700;margin-bottom:8px;">Prediction Accuracy & Duration Across Matches</div>
            <canvas data-curve width="640" height="150" style="width:100%;height:150px;border-radius:6px;border:1px solid var(--border-steel);background:#05080d;"></canvas>
          </div>
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <span style="font-weight:700;">Q-Learning Strategy Weights</span>
              <select data-ctx style="background:var(--bg-panel-solid);color:var(--text-primary);border:1px solid var(--border-steel);border-radius:4px;padding:4px 8px;">
                <option value="calm_early">Calm · Early</option>
                <option value="calm_mid">Calm · Mid</option>
                <option value="calm_late">Calm · Late</option>
                <option value="alert_early">Alert · Early</option>
                <option value="alert_mid" selected>Alert · Mid</option>
                <option value="alert_late">Alert · Late</option>
              </select>
            </div>
            <div data-qbars></div>
          </div>
        </div>
      </div>

      <div class="chart-card">
        <div style="font-weight:700;margin-bottom:10px;">Recorded Match Telemetry</div>
        ${
          recentMatches.length === 0
            ? `<div style="color:var(--text-muted);font-size:0.9rem;">No completed matches yet. Play a match to populate real AI learning metrics.</div>`
            : `<div style="overflow-x:auto;">
                <table class="telemetry-table mono">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Result</th>
                      <th>Map / Diff</th>
                      <th>Time</th>
                      <th>Pred Hits</th>
                      <th>Sightings</th>
                      <th>Lockers</th>
                      <th>Dominant Tactic</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${[...recentMatches]
                      .reverse()
                      .map(
                        (m) => `
                        <tr>
                          <td>${m.matchId}</td>
                          <td style="color:${m.outcome === 'victory' ? '#10b981' : '#ef4444'};">${m.outcome.toUpperCase()}</td>
                          <td>${m.mapSize} / ${m.difficulty}</td>
                          <td>${Math.round(m.durationSeconds)}s</td>
                          <td>${m.predictionsHit}/${m.predictionsTotal} (${Math.round(m.predictionAccuracy * 100)}%)</td>
                          <td>${m.sightingsCount}</td>
                          <td>${m.lockerUses}</td>
                          <td>${m.dominantTactic.replace(/_/g, ' ')}</td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    </div>
  `;

  drawHeatmapCanvas(backdrop.querySelector('[data-heatmap]')!, memory.heatmap);
  drawLearningCurve(backdrop.querySelector('[data-curve]')!, memory);

  const qBarsEl = backdrop.querySelector('[data-qbars]') as HTMLElement;
  const ctxSelect = backdrop.querySelector('[data-ctx]') as HTMLSelectElement;
  const updateQBars = () => renderQBars(qBarsEl, memory, ctxSelect.value as ContextKey);
  ctxSelect.addEventListener('change', updateQBars);
  updateQBars();

  backdrop.querySelector('[data-back]')!.addEventListener('click', onBack);
  backdrop.querySelector('[data-reset]')!.addEventListener('click', () => {
    const fresh = resetAIMemory();
    onMemoryUpdated(fresh);
  });
  backdrop.querySelector('[data-export]')!.addEventListener('click', () => {
    const blob = new Blob([exportAIMemoryJson(memory)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'the-last-escape-ai-memory.json';
    a.click();
    URL.revokeObjectURL(url);
  });
  backdrop.querySelector('[data-import]')!.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      void file.text().then((txt) => {
        const res = importAIMemoryJson(txt);
        if (res.ok) onMemoryUpdated(res.memory);
      });
    };
    input.click();
  });

  return backdrop;
}

function drawHeatmapCanvas(canvas: HTMLCanvasElement, heatmap: number[]): void {
  const ctx = canvas.getContext('2d')!;
  const cellW = canvas.width / HEATMAP_SIZE;
  const cellH = canvas.height / HEATMAP_SIZE;
  const maxV = Math.max(0.01, ...heatmap);

  ctx.fillStyle = '#05080d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < HEATMAP_SIZE; y++) {
    for (let x = 0; x < HEATMAP_SIZE; x++) {
      const norm = heatmap[y * HEATMAP_SIZE + x] / maxV;
      if (norm <= 0.02) {
        ctx.fillStyle = '#0b121c';
      } else if (norm < 0.45) {
        ctx.fillStyle = `rgba(34, 211, 238, ${0.15 + norm * 1.1})`;
      } else if (norm < 0.75) {
        ctx.fillStyle = `rgba(245, 158, 11, ${0.35 + norm * 0.6})`;
      } else {
        ctx.fillStyle = `rgba(239, 68, 68, ${0.5 + norm * 0.5})`;
      }
      ctx.fillRect(x * cellW + 1, y * cellH + 1, cellW - 2, cellH - 2);
    }
  }
}

function drawLearningCurve(canvas: HTMLCanvasElement, memory: PersistentAIMemory): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#05080d';
  ctx.fillRect(0, 0, w, h);

  // Grid lines
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    const yy = (h / 4) * i;
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.lineTo(w, yy);
    ctx.stroke();
  }

  const hist = memory.matchHistory;
  if (hist.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '13px sans-serif';
    ctx.fillText('Complete at least 1 match to plot prediction accuracy over time.', 20, h / 2);
    return;
  }

  const pad = 24;
  const plotW = w - pad * 2;
  const plotH = h - pad * 2;

  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  hist.forEach((m, idx) => {
    const x = pad + (hist.length === 1 ? plotW / 2 : (idx / (hist.length - 1)) * plotW);
    const y = pad + (1 - m.predictionAccuracy) * plotH;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  hist.forEach((m, idx) => {
    const x = pad + (hist.length === 1 ? plotW / 2 : (idx / (hist.length - 1)) * plotW);
    const y = pad + (1 - m.predictionAccuracy) * plotH;
    ctx.fillStyle = m.outcome === 'victory' ? '#10b981' : '#ef4444';
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });
}

function renderQBars(
  container: HTMLElement,
  memory: PersistentAIMemory,
  ctxKey: ContextKey
): void {
  const row = memory.qTable[ctxKey];
  const maxQ = Math.max(0.5, ...Object.values(row));
  container.innerHTML = ALL_TACTICS.map((tactic) => {
    const val = row[tactic] ?? 0;
    const pct = Math.max(4, Math.min(100, Math.round((Math.max(0, val) / maxQ) * 100)));
    return `
      <div class="q-bar-row">
        <span style="color:var(--text-muted);">${tactic.replace(/_/g, ' ')}</span>
        <div class="meter-track" style="width:100%;height:10px;">
          <div class="meter-fill" style="width:${pct}%;background:#22d3ee;"></div>
        </div>
        <span class="mono" style="text-align:right;">${val.toFixed(2)}</span>
      </div>
    `;
  }).join('');
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
