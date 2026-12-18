import { Difficulty, EscapeRoute } from '../sim/types';
import { LevelData, MapSize } from '../world/types';
import {
  deriveBehavioralPatterns,
  HEATMAP_SIZE
} from './learner';
import {
  MatchSummary,
  PersistentAIMemory,
  PredictionRecord,
  WardenTactic
} from './types';

export class MatchObserver {
  private readonly memory: PersistentAIMemory;
  readonly localTransitions: Record<string, Record<string, number>> = {};
  readonly localHeatmap: number[] = new Array(HEATMAP_SIZE * HEATMAP_SIZE).fill(0);
  readonly predictions: PredictionRecord[] = [];
  readonly tacticCounts: Record<WardenTactic, number> = {
    SWEEP_UNSEEN: 0,
    PATROL_HOTSPOTS: 0,
    INTERCEPT_PREDICTED: 0,
    CHECK_LOCKERS: 0,
    FLANK_LAST_KNOWN: 0
  };

  private nextPredictionId = 1;
  private totalSamples = 0;
  private sprintSamples = 0;
  private crouchSamples = 0;
  private hesitationSamples = 0;
  private sightingsCount = 0;
  private lockerUses = 0;
  private decoyThrows = 0;
  private decoysInvestigated = 0;
  private prevSector: string | null = null;
  private currentSector: string | null = null;

  constructor(memory: PersistentAIMemory) {
    this.memory = memory;
  }

  samplePlayerFrame(
    level: LevelData,
    x: number,
    y: number,
    sprinting: boolean,
    crouching: boolean,
    speed: number,
    elapsedTime: number
  ): void {
    this.totalSamples++;
    if (sprinting) this.sprintSamples++;
    if (crouching) this.crouchSamples++;
    if (speed < 0.25) this.hesitationSamples++;

    const hx = Math.min(
      HEATMAP_SIZE - 1,
      Math.max(0, Math.floor((x / level.width) * HEATMAP_SIZE))
    );
    const hy = Math.min(
      HEATMAP_SIZE - 1,
      Math.max(0, Math.floor((y / level.height) * HEATMAP_SIZE))
    );
    this.localHeatmap[hy * HEATMAP_SIZE + hx] += 1;

    const gx = Math.min(level.width - 1, Math.max(0, Math.floor(x)));
    const gy = Math.min(level.height - 1, Math.max(0, Math.floor(y)));
    const sector = String(level.sectorGrid[gy]?.[gx] ?? -1);
    if (sector !== '-1' && sector !== this.currentSector) {
      if (this.currentSector !== null) {
        this.recordSectorTransition(this.currentSector, sector);
        this.resolvePredictionsForSector(sector, elapsedTime);
      }
      this.prevSector = this.currentSector;
      this.currentSector = sector;
    }
  }

  getLastTransitionPair(): { prev: string | null; cur: string | null } {
    return { prev: this.prevSector, cur: this.currentSector };
  }

  recordSectorTransition(fromSector: string, toSector: string): void {
    if (fromSector === toSector) return;
    if (!this.localTransitions[fromSector]) {
      this.localTransitions[fromSector] = {};
    }
    this.localTransitions[fromSector][toSector] =
      (this.localTransitions[fromSector][toSector] ?? 0) + 1;

    if (this.prevSector && this.prevSector !== fromSector) {
      const key2 = `${this.prevSector}->${fromSector}`;
      if (!this.localTransitions[key2]) {
        this.localTransitions[key2] = {};
      }
      this.localTransitions[key2][toSector] =
        (this.localTransitions[key2][toSector] ?? 0) + 1;
    }
    this.prevSector = fromSector;
  }

  registerPrediction(
    fromSector: string,
    predictedSector: string,
    confidence: number,
    timestamp: number
  ): void {
    // Avoid duplicating an identical unresolved prediction
    const existing = this.predictions.find(
      (p) => !p.resolved && p.predictedSector === predictedSector
    );
    if (existing) return;

    this.predictions.push({
      id: this.nextPredictionId++,
      fromSector,
      predictedSector,
      confidence,
      createdAt: timestamp,
      resolved: false,
      hit: false
    });
  }

  resolvePredictionsForSector(actualSector: string, currentTime: number): void {
    for (const p of this.predictions) {
      if (p.resolved) continue;
      if (currentTime - p.createdAt > 18) {
        p.resolved = true;
        p.hit = false;
        p.actualSector = actualSector;
      } else if (actualSector === p.predictedSector) {
        p.resolved = true;
        p.hit = true;
        p.actualSector = actualSector;
      } else if (actualSector !== p.fromSector) {
        p.resolved = true;
        p.hit = false;
        p.actualSector = actualSector;
      }
    }
  }

  recordSighting(): void {
    this.sightingsCount++;
  }

  recordLockerUse(): void {
    this.lockerUses++;
  }

  recordDecoyThrow(): void {
    this.decoyThrows++;
  }

  recordDecoyInvestigated(): void {
    this.decoysInvestigated++;
  }

  recordTacticChosen(tactic: WardenTactic): void {
    this.tacticCounts[tactic]++;
  }

  getPredictionStats(): { total: number; hits: number; accuracy: number } {
    const resolved = this.predictions.filter((p) => p.resolved);
    const hits = resolved.filter((p) => p.hit).length;
    return {
      total: resolved.length,
      hits,
      accuracy: resolved.length > 0 ? hits / resolved.length : 0
    };
  }

  finalizeSummary(
    outcome: 'victory' | 'defeat',
    escapeRoute: EscapeRoute,
    durationSeconds: number,
    seed: number,
    mapSize: MapSize,
    difficulty: Difficulty
  ): MatchSummary {
    const resolved = this.predictions.filter((p) => p.resolved);
    const hits = resolved.filter((p) => p.hit).length;
    const total = Math.max(1, this.totalSamples);

    let dominantTactic: WardenTactic = 'SWEEP_UNSEEN';
    let bestTacticCount = -1;
    for (const [k, v] of Object.entries(this.tacticCounts) as Array<[WardenTactic, number]>) {
      if (v > bestTacticCount) {
        bestTacticCount = v;
        dominantTactic = k;
      }
    }

    return {
      matchId: this.memory.matchesPlayed + 1,
      timestamp: Date.now(),
      seed,
      mapSize,
      difficulty,
      outcome,
      escapeRoute,
      durationSeconds,
      predictionsTotal: resolved.length,
      predictionsHit: hits,
      predictionAccuracy: resolved.length > 0 ? hits / resolved.length : 0,
      sightingsCount: this.sightingsCount,
      lockerUses: this.lockerUses,
      decoyThrows: this.decoyThrows,
      decoysInvestigated: this.decoysInvestigated,
      sprintRatio: this.sprintSamples / total,
      crouchRatio: this.crouchSamples / total,
      hesitationRatio: this.hesitationSamples / total,
      dominantTactic,
      discoveredPatterns: deriveBehavioralPatterns(this.memory)
    };
  }
}
