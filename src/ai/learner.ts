import { SeededRng } from '../world/rng';
import {
  ContextKey,
  MatchSummary,
  PersistentAIMemory,
  WardenTactic
} from './types';

export const HEATMAP_SIZE = 16;

export const ALL_TACTICS: readonly WardenTactic[] = [
  'SWEEP_UNSEEN',
  'PATROL_HOTSPOTS',
  'INTERCEPT_PREDICTED',
  'CHECK_LOCKERS',
  'FLANK_LAST_KNOWN'
];

export const ALL_CONTEXTS: readonly ContextKey[] = [
  'calm_early',
  'calm_mid',
  'calm_late',
  'alert_early',
  'alert_mid',
  'alert_late'
];

function createEmptyQTable(): Record<ContextKey, Record<WardenTactic, number>> {
  const table = {} as Record<ContextKey, Record<WardenTactic, number>>;
  for (const ctx of ALL_CONTEXTS) {
    table[ctx] = {
      SWEEP_UNSEEN: 0.35,
      PATROL_HOTSPOTS: 0.25,
      INTERCEPT_PREDICTED: 0.3,
      CHECK_LOCKERS: 0.15,
      FLANK_LAST_KNOWN: 0.25
    };
  }
  return table;
}

export function createDefaultMemory(): PersistentAIMemory {
  return {
    version: 1,
    matchesPlayed: 0,
    wins: 0,
    losses: 0,
    qTable: createEmptyQTable(),
    transitions: {},
    heatmap: new Array(HEATMAP_SIZE * HEATMAP_SIZE).fill(0),
    lockerUsageEma: 0,
    sprintRatioEma: 0,
    crouchRatioEma: 0,
    decoyFallRateEma: 0,
    hesitationRateEma: 0,
    mainExitCount: 0,
    altExitCount: 0,
    matchHistory: []
  };
}

export function updateQValue(
  memory: PersistentAIMemory,
  context: ContextKey,
  tactic: WardenTactic,
  reward: number,
  alpha = 0.25
): void {
  const row = memory.qTable[context];
  const current = row[tactic] ?? 0;
  row[tactic] = current + alpha * (reward - current);
}

export function selectTactic(
  memory: PersistentAIMemory,
  context: ContextKey,
  epsilon: number,
  rng: SeededRng,
  hasLastKnown: boolean
): WardenTactic {
  const available = hasLastKnown
    ? ALL_TACTICS
    : ALL_TACTICS.filter((t) => t !== 'FLANK_LAST_KNOWN');

  if (rng.next() < epsilon) {
    return rng.pick(available);
  }

  const row = memory.qTable[context];
  let best = available[0];
  let bestVal = -Infinity;

  for (const tactic of available) {
    // Slight contextual prior boost when player has strong learned locker habit
    let bonus = 0;
    if (tactic === 'CHECK_LOCKERS' && memory.lockerUsageEma > 0.2) {
      bonus += memory.lockerUsageEma * 0.25;
    }
    if (tactic === 'INTERCEPT_PREDICTED' && memory.matchesPlayed > 0) {
      bonus += 0.05;
    }
    const val = (row[tactic] ?? 0) + bonus;
    if (val > bestVal) {
      bestVal = val;
      best = tactic;
    }
  }
  return best;
}

export interface SectorPrediction {
  predictedSector: string;
  confidence: number;
  basis: 'bigram' | 'unigram';
}

export function predictNextSector(
  memory: PersistentAIMemory,
  prevSector: string | null,
  currentSector: string
): SectorPrediction | null {
  if (prevSector) {
    const key2 = `${prevSector}->${currentSector}`;
    const counts2 = memory.transitions[key2];
    if (counts2) {
      const picked = pickTopTransition(counts2);
      if (picked && picked.total >= 2) {
        return {
          predictedSector: picked.sector,
          confidence: picked.confidence,
          basis: 'bigram'
        };
      }
    }
  }

  const counts1 = memory.transitions[currentSector];
  if (counts1) {
    const picked = pickTopTransition(counts1);
    if (picked) {
      return {
        predictedSector: picked.sector,
        confidence: picked.confidence,
        basis: 'unigram'
      };
    }
  }

  return null;
}

function pickTopTransition(
  counts: Record<string, number>
): { sector: string; confidence: number; total: number } | null {
  let total = 0;
  let bestSector = '';
  let bestCount = 0;
  for (const [sec, count] of Object.entries(counts)) {
    if (count <= 0) continue;
    total += count;
    if (count > bestCount) {
      bestCount = count;
      bestSector = sec;
    }
  }
  if (total <= 0 || !bestSector) return null;
  return {
    sector: bestSector,
    confidence: bestCount / total,
    total
  };
}

export interface MatchLearningInput {
  summary: MatchSummary;
  localTransitions?: Record<string, Record<string, number>>;
  localHeatmap?: number[];
}

/**
 * Applies exponentially decayed cross-match updates so old habits gradually fade
 * if the player adapts their playstyle.
 */
export function applyMatchLearning(
  memory: PersistentAIMemory,
  summary: MatchSummary,
  localTransitions?: Record<string, Record<string, number>>,
  localHeatmap?: number[]
): void {
  const decay = 0.85;
  memory.matchesPlayed += 1;
  if (summary.outcome === 'victory') memory.wins += 1;
  else memory.losses += 1;

  if (summary.escapeRoute === 'main') memory.mainExitCount += 1;
  else if (summary.escapeRoute === 'alternate') memory.altExitCount += 1;

  const emaAlpha = 0.35;
  const lockerNorm = Math.min(1, summary.lockerUses / 4);
  const decoyFall =
    summary.decoyThrows > 0 ? summary.decoysInvestigated / summary.decoyThrows : memory.decoyFallRateEma;

  memory.lockerUsageEma = memory.lockerUsageEma * (1 - emaAlpha) + lockerNorm * emaAlpha;
  memory.sprintRatioEma = memory.sprintRatioEma * (1 - emaAlpha) + summary.sprintRatio * emaAlpha;
  memory.crouchRatioEma = memory.crouchRatioEma * (1 - emaAlpha) + summary.crouchRatio * emaAlpha;
  memory.hesitationRateEma =
    memory.hesitationRateEma * (1 - emaAlpha) + summary.hesitationRatio * emaAlpha;
  memory.decoyFallRateEma = memory.decoyFallRateEma * (1 - emaAlpha) + decoyFall * emaAlpha;

  // Decay existing transition weights & merge this match's observed transitions
  for (const fromKey of Object.keys(memory.transitions)) {
    const dests = memory.transitions[fromKey];
    for (const toKey of Object.keys(dests)) {
      dests[toKey] *= decay;
      if (dests[toKey] < 0.05) delete dests[toKey];
    }
    if (Object.keys(dests).length === 0) delete memory.transitions[fromKey];
  }

  if (localTransitions) {
    for (const [fromKey, dests] of Object.entries(localTransitions)) {
      if (!memory.transitions[fromKey]) memory.transitions[fromKey] = {};
      for (const [toKey, count] of Object.entries(dests)) {
        memory.transitions[fromKey][toKey] =
          (memory.transitions[fromKey][toKey] ?? 0) + count;
      }
    }
  }

  // Decay & blend normalized 16x16 spatial heatmap
  if (localHeatmap && localHeatmap.length === HEATMAP_SIZE * HEATMAP_SIZE) {
    const maxVal = Math.max(0.0001, ...localHeatmap);
    for (let i = 0; i < memory.heatmap.length; i++) {
      const normalized = localHeatmap[i] / maxVal;
      memory.heatmap[i] = memory.heatmap[i] * decay + normalized * 0.4;
    }
  }

  // Keep bounded match history (latest 25 matches)
  memory.matchHistory.push(summary);
  if (memory.matchHistory.length > 25) {
    memory.matchHistory.shift();
  }
}

export function deriveBehavioralPatterns(memory: PersistentAIMemory): string[] {
  const patterns: string[] = [];
  if (memory.matchesPlayed === 0) {
    return ['Initial Calibration — Gathering Baseline Telemetry'];
  }
  if (memory.sprintRatioEma > 0.35) {
    patterns.push('High-Noise Rusher (Frequent Sprinting)');
  } else if (memory.crouchRatioEma > 0.35) {
    patterns.push('Stealth Crawler (Heavy Crouch Usage)');
  }
  if (memory.lockerUsageEma > 0.22) {
    patterns.push('Locker Reliance (Sweeping Alcoves Prioritized)');
  }
  if (memory.hesitationRateEma > 0.28) {
    patterns.push('Cautious Navigator (Junction Hesitation Detected)');
  }
  if (memory.mainExitCount > memory.altExitCount + 1) {
    patterns.push('Main Airlock Preference (Keycard-Beta Intercept)');
  } else if (memory.altExitCount > memory.mainExitCount + 1) {
    patterns.push('Maintenance Vent Specialist (Terminal Surveillance)');
  }
  if (memory.decoyFallRateEma < 0.35 && memory.matchesPlayed >= 2) {
    patterns.push('Decoy Skepticism (Reduced Acoustic Bait Priority)');
  }
  if (patterns.length === 0) {
    patterns.push('Balanced Adaptive Evasion');
  }
  return patterns;
}
