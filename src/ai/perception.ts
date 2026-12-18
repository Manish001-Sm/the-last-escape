import { GameSimulation } from '../sim/engine';
import { Difficulty, NoiseEvent } from '../sim/types';
import { hasLineOfSight } from '../world/pathfinding';
import { LevelData } from '../world/types';
import { PerceptionResult, WardenDifficultyTuning } from './types';

export const WARDEN_DIFFICULTY_TUNING: Record<Difficulty, WardenDifficultyTuning> = {
  recruit: {
    patrolSpeed: 2.35,
    investigateSpeed: 2.9,
    pursuitSpeed: 4.15,
    retreatSpeed: 3.3,
    retreatDuration: 3.4,
    visionRange: 6.5,
    visionHalfAngleRad: (52 * Math.PI) / 180,
    hearingMultiplier: 0.8,
    reactionDelay: 0.42,
    epsilon: 0.28,
    mistakeChance: 0.25,
    learningRate: 0.2
  },
  operative: {
    patrolSpeed: 2.65,
    investigateSpeed: 3.3,
    pursuitSpeed: 4.55,
    retreatSpeed: 3.6,
    retreatDuration: 2.8,
    visionRange: 7.6,
    visionHalfAngleRad: (58 * Math.PI) / 180,
    hearingMultiplier: 1.0,
    reactionDelay: 0.26,
    epsilon: 0.18,
    mistakeChance: 0.14,
    learningRate: 0.25
  },
  nightmare: {
    patrolSpeed: 2.95,
    investigateSpeed: 3.65,
    pursuitSpeed: 4.9,
    retreatSpeed: 3.9,
    retreatDuration: 2.2,
    visionRange: 8.8,
    visionHalfAngleRad: (64 * Math.PI) / 180,
    hearingMultiplier: 1.18,
    reactionDelay: 0.16,
    epsilon: 0.12,
    mistakeChance: 0.08,
    learningRate: 0.3
  }
};

function normalizeAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/**
 * Pure sensory evaluation: Warden NEVER reads player coordinates unless
 * unobstructed inside vision cone (and not hidden in locker) or via active NoiseEvents.
 */
export function evaluateWardenPerception(
  level: LevelData,
  sim: GameSimulation,
  wardenX: number,
  wardenY: number,
  wardenFacing: number,
  difficulty: Difficulty
): PerceptionResult {
  const tuning = WARDEN_DIFFICULTY_TUNING[difficulty];
  const dx = sim.player.x - wardenX;
  const dy = sim.player.y - wardenY;
  const distanceToPlayer = Math.hypot(dx, dy);

  let seesPlayer = false;
  if (!sim.player.hidingLockerId) {
    // Flashlight off slightly tightens detection distance at range
    const effectiveRange = sim.player.flashlightOn
      ? tuning.visionRange
      : tuning.visionRange * 0.78;

    if (distanceToPlayer <= effectiveRange) {
      const angleToPlayer = Math.atan2(dy, dx);
      const angleDiff = normalizeAngleDiff(angleToPlayer, wardenFacing);
      // Very close proximity peripheral awareness (0.9 tiles) or inside FOV cone
      if (angleDiff <= tuning.visionHalfAngleRad || distanceToPlayer <= 0.95) {
        const closedDoors = sim.getClosedDoorSet();
        if (
          hasLineOfSight(
            level.grid,
            wardenX,
            wardenY,
            sim.player.x,
            sim.player.y,
            closedDoors
          )
        ) {
          seesPlayer = true;
        }
      }
    }
  }

  // Evaluate loudest heard active noise event (walls attenuate hearing radius by 35%)
  let heardNoise: NoiseEvent | null = null;
  let bestScore = -1;
  const closedDoors = sim.getClosedDoorSet();

  for (const ev of sim.noiseEvents) {
    const nd = Math.hypot(ev.x - wardenX, ev.y - wardenY);
    const hasLoS = hasLineOfSight(level.grid, wardenX, wardenY, ev.x, ev.y, closedDoors);
    const wallFactor = hasLoS ? 1.0 : 0.65;
    const effectiveRadius = ev.radius * tuning.hearingMultiplier * wallFactor;
    if (nd <= effectiveRadius) {
      // Decoys and loud alarms carry strong acoustic salience
      const priority = (ev.source === 'decoy' ? 1.5 : 1.0) * (effectiveRadius - nd);
      if (priority > bestScore) {
        bestScore = priority;
        heardNoise = ev;
      }
    }
  }

  return { seesPlayer, distanceToPlayer, heardNoise };
}
