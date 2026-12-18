import { Difficulty, EscapeRoute, NoiseEvent } from '../sim/types';
import { MapSize } from '../world/types';

export type WardenState =
  | 'PATROL'
  | 'INVESTIGATE'
  | 'INTERCEPT'
  | 'CHECK_LOCKER'
  | 'PURSUIT'
  | 'RETREAT'
  | 'STUNNED';

export type WardenTactic =
  | 'SWEEP_UNSEEN'
  | 'PATROL_HOTSPOTS'
  | 'INTERCEPT_PREDICTED'
  | 'CHECK_LOCKERS'
  | 'FLANK_LAST_KNOWN';

export type ContextKey =
  | 'calm_early'
  | 'calm_mid'
  | 'calm_late'
  | 'alert_early'
  | 'alert_mid'
  | 'alert_late';

export interface PredictionRecord {
  id: number;
  fromSector: string;
  predictedSector: string;
  confidence: number;
  createdAt: number;
  resolved: boolean;
  hit: boolean;
  actualSector?: string;
}

export interface MatchSummary {
  matchId: number;
  timestamp: number;
  seed: number;
  mapSize: MapSize;
  difficulty: Difficulty;
  outcome: 'victory' | 'defeat';
  escapeRoute: EscapeRoute;
  durationSeconds: number;
  predictionsTotal: number;
  predictionsHit: number;
  predictionAccuracy: number;
  sightingsCount: number;
  lockerUses: number;
  decoyThrows: number;
  decoysInvestigated: number;
  sprintRatio: number;
  crouchRatio: number;
  hesitationRatio: number;
  dominantTactic: WardenTactic;
  discoveredPatterns: string[];
}

export interface PersistentAIMemory {
  version: 1;
  matchesPlayed: number;
  wins: number;
  losses: number;
  qTable: Record<ContextKey, Record<WardenTactic, number>>;
  transitions: Record<string, Record<string, number>>;
  heatmap: number[]; // 16x16 canonical grid (256 floats)
  lockerUsageEma: number;
  sprintRatioEma: number;
  crouchRatioEma: number;
  decoyFallRateEma: number;
  hesitationRateEma: number;
  mainExitCount: number;
  altExitCount: number;
  matchHistory: MatchSummary[];
}

export interface WardenDifficultyTuning {
  patrolSpeed: number;
  investigateSpeed: number;
  pursuitSpeed: number;
  retreatSpeed: number;
  retreatDuration: number;
  visionRange: number;
  visionHalfAngleRad: number;
  hearingMultiplier: number;
  reactionDelay: number;
  epsilon: number;
  mistakeChance: number;
  learningRate: number;
}

export interface PerceptionResult {
  seesPlayer: boolean;
  distanceToPlayer: number;
  heardNoise: NoiseEvent | null;
}

export interface WardenTelemetry {
  state: WardenState;
  tactic: WardenTactic;
  context: ContextKey;
  targetSectorName: string;
  predictionLabel: string;
  predictionConfidence: number;
  adaptationLevel: number; // 0..100 based on matchesPlayed & prediction accuracy
  stunRemaining: number;
  retreatRemaining: number;
  alertProgress: number; // 0..1 reaction buildup
}
