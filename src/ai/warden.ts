import { moveBodyWithCollision } from '../sim/collision';
import { GameSimulation } from '../sim/engine';
import { Difficulty } from '../sim/types';
import { findPath } from '../world/pathfinding';
import { createRng, SeededRng } from '../world/rng';
import { GridPoint, LevelData } from '../world/types';
import {
  HEATMAP_SIZE,
  predictNextSector,
  selectTactic,
  updateQValue
} from './learner';
import { MatchObserver } from './observer';
import {
  evaluateWardenPerception,
  WARDEN_DIFFICULTY_TUNING
} from './perception';
import {
  ContextKey,
  PersistentAIMemory,
  WardenDifficultyTuning,
  WardenState,
  WardenTactic,
  WardenTelemetry
} from './types';

export const WARDEN_RADIUS = 0.3;

export class WardenAgent {
  readonly level: LevelData;
  readonly difficulty: Difficulty;
  readonly tuning: WardenDifficultyTuning;
  readonly memory: PersistentAIMemory;
  private readonly rng: SeededRng;

  x: number;
  y: number;
  facingAngle = 0;
  state: WardenState = 'PATROL';
  activeTactic: WardenTactic = 'SWEEP_UNSEEN';
  activeContext: ContextKey = 'calm_early';

  private path: GridPoint[] = [];
  private pathIndex = 0;
  private repathTimer = 0;
  private stunTimer = 0;
  private reactionTimer = 0;
  private tacticTimer = 0;
  private tacticRewarded = false;
  private pursuitMemoryTimer = 0;
  private searchTarget: GridPoint | null = null;
  private lastKnownPlayer: { x: number; y: number; sectorId: string } | null = null;
  private prevObservedSector: string | null = null;
  private visitedRooms = new Set<number>();
  private investigatedNoiseIds = new Set<number>();
  private currentPredictionLabel = 'Calibrating patrol sweep';
  private currentPredictionConfidence = 0;
  private targetSectorName = 'Facility Perimeter';
  private pendingLockerId: string | null = null;
  private attackCooldown = 0;

  constructor(
    level: LevelData,
    difficulty: Difficulty,
    memory: PersistentAIMemory,
    seed: number
  ) {
    this.level = level;
    this.difficulty = difficulty;
    this.tuning = WARDEN_DIFFICULTY_TUNING[difficulty];
    this.memory = memory;
    this.rng = createRng(seed ^ 0x51f15e);
    this.x = level.wardenSpawn.x + 0.5;
    this.y = level.wardenSpawn.y + 0.5;
  }

  applyEmpStun(durationSeconds = 2.6): void {
    this.stunTimer = Math.max(this.stunTimer, durationSeconds);
    this.state = 'STUNNED';
    this.reactionTimer = 0;
    this.currentPredictionLabel = 'Sensors Scrambled (EMP)';
  }

  getTelemetry(): WardenTelemetry {
    const recentAcc =
      this.memory.matchHistory.length > 0
        ? this.memory.matchHistory[this.memory.matchHistory.length - 1].predictionAccuracy
        : 0;
    const adaptationLevel = Math.min(
      100,
      Math.round(this.memory.matchesPlayed * 14 + recentAcc * 45)
    );
    return {
      state: this.state,
      tactic: this.activeTactic,
      context: this.activeContext,
      targetSectorName: this.targetSectorName,
      predictionLabel: this.currentPredictionLabel,
      predictionConfidence: this.currentPredictionConfidence,
      adaptationLevel,
      stunRemaining: this.stunTimer,
      alertProgress: Math.min(1, this.reactionTimer / this.tuning.reactionDelay)
    };
  }

  step(dt: number, sim: GameSimulation, observer: MatchObserver): void {
    if (sim.status !== 'playing') return;
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);

    if (this.attackCooldown > 0) {
      this.attackCooldown = Math.max(0, this.attackCooldown - clampedDt);
    }

    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - clampedDt);
      this.state = 'STUNNED';
      if (this.stunTimer === 0) {
        this.state = 'PATROL';
        this.path = [];
      }
      return;
    }

    const perception = evaluateWardenPerception(
      this.level,
      sim,
      this.x,
      this.y,
      this.facingAngle,
      this.difficulty
    );

    this.activeContext = this.computeContext(sim);

    if (perception.seesPlayer) {
      this.reactionTimer += clampedDt;
      const observedSector = this.getSectorAt(sim.player.x, sim.player.y);
      if (
        this.lastKnownPlayer &&
        this.lastKnownPlayer.sectorId !== observedSector
      ) {
        this.prevObservedSector = this.lastKnownPlayer.sectorId;
      }
      this.lastKnownPlayer = {
        x: sim.player.x,
        y: sim.player.y,
        sectorId: observedSector
      };

      if (this.reactionTimer >= this.tuning.reactionDelay) {
        if (this.state !== 'PURSUIT') {
          this.state = 'PURSUIT';
          observer.recordSighting();
          this.rewardCurrentTactic(0.85);
          this.pursuitMemoryTimer = 3.2;
          this.currentPredictionLabel = 'Direct Visual Lock';
          this.currentPredictionConfidence = 1;
        }
        this.pursuitMemoryTimer = 3.2;
        this.searchTarget = {
          x: Math.floor(sim.player.x),
          y: Math.floor(sim.player.y)
        };
      }
    } else {
      this.reactionTimer = Math.max(0, this.reactionTimer - clampedDt * 1.4);

      if (this.state === 'PURSUIT') {
        this.pursuitMemoryTimer -= clampedDt;
        if (this.pursuitMemoryTimer <= 0) {
          // Lost visual: check if player vanished right next to a locker!
          const nearbyLocker = this.findLockerNear(
            this.lastKnownPlayer?.x ?? this.x,
            this.lastKnownPlayer?.y ?? this.y,
            2.4
          );
          if (nearbyLocker && (this.memory.lockerUsageEma > 0.15 || this.rng.next() < 0.45)) {
            this.state = 'CHECK_LOCKER';
            this.pendingLockerId = nearbyLocker.id;
            this.searchTarget = { x: nearbyLocker.x, y: nearbyLocker.y };
            this.targetSectorName = this.getRoomNameById(nearbyLocker.sectorId);
            this.currentPredictionLabel = 'Suspect Vanished — Checking Locker';
            this.currentPredictionConfidence = 0.72;
            this.path = [];
          } else {
            this.choosePredictiveOrInvestigate(sim, observer);
          }
        }
      }
    }

    // Handle heard noises when not in active visual pursuit
    if (
      perception.heardNoise &&
      this.state !== 'PURSUIT' &&
      !this.investigatedNoiseIds.has(perception.heardNoise.id)
    ) {
      this.investigatedNoiseIds.add(perception.heardNoise.id);
      if (perception.heardNoise.source === 'decoy') {
        // Experienced AI learns to doubt decoys slightly more often
        const ignoreChance = Math.min(0.45, Math.max(0, (1 - this.memory.decoyFallRateEma) * 0.35));
        if (this.memory.matchesPlayed >= 2 && this.rng.next() < ignoreChance) {
          this.currentPredictionLabel = 'Ignored Suspected Decoy';
        } else {
          observer.recordDecoyInvestigated();
          this.enterInvestigate(perception.heardNoise.x, perception.heardNoise.y, 'Acoustic Decoy Signal');
        }
      } else {
        this.rewardCurrentTactic(0.45);
        this.enterInvestigate(
          perception.heardNoise.x,
          perception.heardNoise.y,
          perception.heardNoise.source === 'door'
            ? 'Security Door Breach'
            : 'Footstep Acoustics'
        );
      }
    }

    // Tactical refresh timer during patrol/intercept
    this.tacticTimer += clampedDt;
    this.repathTimer -= clampedDt;

    if (
      (this.state === 'PATROL' || this.state === 'INTERCEPT') &&
      (this.path.length === 0 || this.pathIndex >= this.path.length || this.tacticTimer > 11)
    ) {
      if (this.tacticTimer > 11 && !this.tacticRewarded) {
        this.rewardCurrentTactic(-0.12);
      }
      this.selectAndStartNextTactic(sim, observer);
    }

    if (this.state === 'INVESTIGATE' && this.searchTarget) {
      const dist = Math.hypot(
        this.searchTarget.x + 0.5 - this.x,
        this.searchTarget.y + 0.5 - this.y
      );
      if (dist < 0.75) {
        this.choosePredictiveOrInvestigate(sim, observer);
      }
    }

    if (this.state === 'CHECK_LOCKER' && this.searchTarget) {
      const dist = Math.hypot(
        this.searchTarget.x + 0.5 - this.x,
        this.searchTarget.y + 0.5 - this.y
      );
      if (dist <= 1.25) {
        // Inspect the locker: if player is actually inside it, flush & hit!
        if (this.pendingLockerId && sim.player.hidingLockerId === this.pendingLockerId) {
          this.rewardCurrentTactic(1.0);
          sim.applyDamageToPlayer(1, this.x, this.y);
          this.attackCooldown = 1.4;
          this.state = 'PURSUIT';
          this.pursuitMemoryTimer = 3.0;
          this.currentPredictionLabel = 'Flushed Target From Locker';
        } else {
          this.rewardCurrentTactic(-0.15);
          this.pendingLockerId = null;
          this.state = 'PATROL';
          this.path = [];
        }
      }
    }

    // Movement along path
    this.followPath(clampedDt, sim.unlockedDoorKeys);

    // Contact capture / damage check (only if not hidden inside unchecked locker)
    if (!sim.player.hidingLockerId && this.attackCooldown <= 0) {
      const distToPlayer = Math.hypot(sim.player.x - this.x, sim.player.y - this.y);
      if (distToPlayer <= 0.68 && (perception.seesPlayer || this.state === 'PURSUIT')) {
        const hit = sim.applyDamageToPlayer(1, this.x, this.y);
        if (hit) {
          this.attackCooldown = 1.5;
          this.rewardCurrentTactic(1.1);
        }
      }
    }
  }

  private computeContext(sim: GameSimulation): ContextKey {
    const alert =
      this.state === 'PURSUIT' ||
      this.state === 'INVESTIGATE' ||
      this.state === 'INTERCEPT' ||
      this.lastKnownPlayer !== null
        ? 'alert'
        : 'calm';

    const unlockedDoors = sim.unlockedDoorKeys.size;
    const phase =
      unlockedDoors >= 2 || sim.elapsedTime > 75
        ? 'late'
        : unlockedDoors >= 1 || sim.elapsedTime > 30
          ? 'mid'
          : 'early';

    return `${alert}_${phase}` as ContextKey;
  }

  private enterInvestigate(tx: number, ty: number, label: string): void {
    const gx = Math.min(this.level.width - 1, Math.max(0, Math.floor(tx)));
    const gy = Math.min(this.level.height - 1, Math.max(0, Math.floor(ty)));
    this.state = 'INVESTIGATE';
    this.searchTarget = { x: gx, y: gy };
    this.currentPredictionLabel = label;
    this.currentPredictionConfidence = 0.65;
    this.targetSectorName = this.getRoomNameAtTile(gx, gy);
    this.path = [];
  }

  private choosePredictiveOrInvestigate(
    sim: GameSimulation,
    observer: MatchObserver
  ): void {
    if (this.lastKnownPlayer) {
      const pred = predictNextSector(
        this.memory,
        this.prevObservedSector,
        this.lastKnownPlayer.sectorId
      );
      if (pred && this.rng.next() >= this.tuning.mistakeChance) {
        const targetPt = this.getCenterForSector(pred.predictedSector);
        if (targetPt) {
          observer.registerPrediction(
            this.lastKnownPlayer.sectorId,
            pred.predictedSector,
            pred.confidence,
            sim.elapsedTime
          );
          this.state = 'INTERCEPT';
          this.activeTactic = 'INTERCEPT_PREDICTED';
          this.searchTarget = targetPt;
          this.path = [];
          this.targetSectorName = this.getRoomNameAtTile(targetPt.x, targetPt.y);
          this.currentPredictionLabel = `Intercepting ${this.targetSectorName}`;
          this.currentPredictionConfidence = pred.confidence;
          return;
        }
      }
    }
    this.selectAndStartNextTactic(sim, observer);
  }

  private selectAndStartNextTactic(
    sim: GameSimulation,
    observer: MatchObserver
  ): void {
    this.tacticTimer = 0;
    this.tacticRewarded = false;

    const tactic = selectTactic(
      this.memory,
      this.activeContext,
      this.tuning.epsilon,
      this.rng,
      this.lastKnownPlayer !== null
    );
    this.activeTactic = tactic;
    observer.recordTacticChosen(tactic);

    // Controlled mistake: occasionally pick a non-optimal random room
    if (this.rng.next() < this.tuning.mistakeChance) {
      const randomRoom = this.rng.pick(this.level.rooms);
      this.state = 'PATROL';
      this.searchTarget = { ...randomRoom.center };
      this.targetSectorName = randomRoom.name;
      this.currentPredictionLabel = `Sweeping ${randomRoom.name}`;
      this.currentPredictionConfidence = 0.25;
      this.path = [];
      return;
    }

    if (tactic === 'CHECK_LOCKERS' && this.level.lockers.length > 0) {
      const locker = this.rng.pick(this.level.lockers);
      this.state = 'CHECK_LOCKER';
      this.pendingLockerId = locker.id;
      this.searchTarget = { x: locker.x, y: locker.y };
      this.targetSectorName = this.getRoomNameById(locker.sectorId);
      this.currentPredictionLabel = `Checking Lockers (${this.targetSectorName})`;
      this.currentPredictionConfidence = Math.max(0.45, this.memory.lockerUsageEma);
      this.path = [];
      return;
    }

    if (tactic === 'INTERCEPT_PREDICTED') {
      // Predict likely objective or exit based on learned history
      const useAlt =
        this.memory.altExitCount > this.memory.mainExitCount &&
        this.memory.matchesPlayed > 0;
      const goalRoom = this.level.rooms.find((r) =>
        useAlt ? r.kind === 'exit_alt' : r.kind === 'exit_main'
      ) ?? this.rng.pick(this.level.rooms);
      const fromSec = this.lastKnownPlayer?.sectorId ?? this.getSectorAt(this.x, this.y);
      observer.registerPrediction(fromSec, String(goalRoom.id), 0.62, sim.elapsedTime);

      this.state = 'INTERCEPT';
      this.searchTarget = { ...goalRoom.center };
      this.targetSectorName = goalRoom.name;
      this.currentPredictionLabel = `Anticipating ${goalRoom.name}`;
      this.currentPredictionConfidence = 0.62;
      this.path = [];
      return;
    }

    if (tactic === 'PATROL_HOTSPOTS' && this.memory.matchesPlayed > 0) {
      const hotspot = this.pickHeatmapHotspot();
      if (hotspot) {
        this.state = 'PATROL';
        this.searchTarget = hotspot;
        this.targetSectorName = this.getRoomNameAtTile(hotspot.x, hotspot.y);
        this.currentPredictionLabel = `Patrolling High-Traffic Zone`;
        this.currentPredictionConfidence = 0.58;
        this.path = [];
        return;
      }
    }

    if (tactic === 'FLANK_LAST_KNOWN' && this.lastKnownPlayer) {
      const flank = this.rng.pick(this.level.junctions.length > 0 ? this.level.junctions : [this.level.rooms[0].center]);
      this.state = 'INTERCEPT';
      this.searchTarget = { ...flank };
      this.targetSectorName = this.getRoomNameAtTile(flank.x, flank.y);
      this.currentPredictionLabel = `Flanking Loop Choke`;
      this.currentPredictionConfidence = 0.55;
      this.path = [];
      return;
    }

    // Default SWEEP_UNSEEN
    const unseen = this.level.rooms.filter((r) => !this.visitedRooms.has(r.id));
    const chosen = unseen.length > 0 ? this.rng.pick(unseen) : this.rng.pick(this.level.rooms);
    this.visitedRooms.add(chosen.id);
    if (this.visitedRooms.size >= this.level.rooms.length) {
      this.visitedRooms.clear();
    }
    this.state = 'PATROL';
    this.searchTarget = { ...chosen.center };
    this.targetSectorName = chosen.name;
    this.currentPredictionLabel = `Sweeping ${chosen.name}`;
    this.currentPredictionConfidence = 0.35;
    this.path = [];
  }

  private followPath(dt: number, unlockedDoorKeys: Set<string>): void {
    if (!this.searchTarget) return;

    const myTile = { x: Math.floor(this.x), y: Math.floor(this.y) };
    if (this.path.length === 0 || this.pathIndex >= this.path.length || this.repathTimer <= 0) {
      this.repathTimer = this.state === 'PURSUIT' ? 0.35 : 1.1;
      const computed = findPath(this.level, myTile, this.searchTarget, {
        unlockedDoors: unlockedDoorKeys
      });
      if (computed.length > 1) {
        this.path = computed;
        this.pathIndex = 1;
      } else {
        this.path = [this.searchTarget];
        this.pathIndex = 0;
      }
    }

    const wp = this.path[this.pathIndex];
    if (!wp) return;

    const wx = wp.x + 0.5;
    const wy = wp.y + 0.5;
    const dx = wx - this.x;
    const dy = wy - this.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 0.22) {
      this.pathIndex++;
      return;
    }

    const speed =
      this.state === 'PURSUIT'
        ? this.tuning.pursuitSpeed
        : this.state === 'INVESTIGATE' || this.state === 'INTERCEPT' || this.state === 'CHECK_LOCKER'
          ? this.tuning.investigateSpeed
          : this.tuning.patrolSpeed;

    const nx = dx / dist;
    const ny = dy / dist;
    const targetAngle = Math.atan2(ny, nx);
    this.facingAngle = lerpAngle(this.facingAngle, targetAngle, Math.min(1, dt * 8));

    const moved = moveBodyWithCollision(
      this.level,
      this.x,
      this.y,
      nx * speed * dt,
      ny * speed * dt,
      WARDEN_RADIUS,
      unlockedDoorKeys
    );
    this.x = moved.x;
    this.y = moved.y;
  }

  private rewardCurrentTactic(reward: number): void {
    if (this.tacticRewarded && reward > 0) return;
    updateQValue(
      this.memory,
      this.activeContext,
      this.activeTactic,
      reward,
      this.tuning.learningRate
    );
    this.tacticRewarded = true;
  }

  private getSectorAt(x: number, y: number): string {
    const gx = Math.min(this.level.width - 1, Math.max(0, Math.floor(x)));
    const gy = Math.min(this.level.height - 1, Math.max(0, Math.floor(y)));
    return String(this.level.sectorGrid[gy]?.[gx] ?? -1);
  }

  private getCenterForSector(sectorId: string): GridPoint | null {
    const numId = Number(sectorId);
    const room = this.level.rooms.find((r) => r.id === numId);
    if (room) return { ...room.center };
    for (let y = 0; y < this.level.height; y++) {
      for (let x = 0; x < this.level.width; x++) {
        if (this.level.sectorGrid[y][x] === numId) {
          return { x, y };
        }
      }
    }
    return null;
  }

  private getRoomNameById(id: number): string {
    return this.level.rooms.find((r) => r.id === id)?.name ?? `Corridor ${id}`;
  }

  private getRoomNameAtTile(gx: number, gy: number): string {
    const sec = this.level.sectorGrid[gy]?.[gx] ?? -1;
    return this.getRoomNameById(sec);
  }

  private findLockerNear(x: number, y: number, radius: number) {
    let best = null;
    let bestDist = radius;
    for (const l of this.level.lockers) {
      const d = Math.hypot(l.x + 0.5 - x, l.y + 0.5 - y);
      if (d <= bestDist) {
        bestDist = d;
        best = l;
      }
    }
    return best;
  }

  private pickHeatmapHotspot(): GridPoint | null {
    let bestIdx = -1;
    let bestVal = 0.05;
    for (let i = 0; i < this.memory.heatmap.length; i++) {
      if (this.memory.heatmap[i] > bestVal) {
        bestVal = this.memory.heatmap[i];
        bestIdx = i;
      }
    }
    if (bestIdx === -1) return null;
    const hx = bestIdx % HEATMAP_SIZE;
    const hy = Math.floor(bestIdx / HEATMAP_SIZE);
    const gx = Math.min(
      this.level.width - 2,
      Math.max(1, Math.floor(((hx + 0.5) / HEATMAP_SIZE) * this.level.width))
    );
    const gy = Math.min(
      this.level.height - 2,
      Math.max(1, Math.floor(((hy + 0.5) / HEATMAP_SIZE) * this.level.height))
    );
    // Snap to nearest room center so target is guaranteed navigable
    let nearest = this.level.rooms[0].center;
    let minD = Infinity;
    for (const r of this.level.rooms) {
      const d = Math.hypot(r.center.x - gx, r.center.y - gy);
      if (d < minD) {
        minD = d;
        nearest = r.center;
      }
    }
    return { ...nearest };
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
