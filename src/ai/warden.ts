import { moveBodyWithCollision } from '../sim/collision';
import { GameSimulation } from '../sim/engine';
import { Difficulty } from '../sim/types';
import { findPath, isPassableTile } from '../world/pathfinding';
import { createRng, SeededRng } from '../world/rng';
import { GridPoint, LevelData, LockerSpot } from '../world/types';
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

export const WARDEN_RADIUS = 0.26;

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
  private retreatTimer = 0;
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

  // Stuck detection & automatic recovery state
  private stuckCheckTimer = 0;
  private lastProgressX: number;
  private lastProgressY: number;
  private stuckStrikes = 0;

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
    this.lastProgressX = this.x;
    this.lastProgressY = this.y;
  }

  applyEmpStun(durationSeconds = 2.6): void {
    this.stunTimer = Math.max(this.stunTimer, durationSeconds);
    this.retreatTimer = 0;
    this.state = 'STUNNED';
    this.reactionTimer = 0;
    this.currentPredictionLabel = 'Sensors Scrambled (EMP)';
  }

  /**
   * Transitions Warden into RETREAT recovery after landing a hit so the player
   * gets a fair window to break line-of-sight and escape before Search -> Chase resumes.
   */
  triggerRetreat(sim: GameSimulation): void {
    this.state = 'RETREAT';
    this.retreatTimer = this.tuning.retreatDuration;
    this.reactionTimer = 0;
    this.pursuitMemoryTimer = 0;
    this.pendingLockerId = null;
    this.attackCooldown = this.tuning.retreatDuration + 0.45;
    this.stuckStrikes = 0;
    this.stuckCheckTimer = 0;
    this.path = [];
    this.pathIndex = 0;

    const retreatGoal = this.pickRetreatTarget(sim);
    this.searchTarget = retreatGoal;
    this.targetSectorName = this.getRoomNameAtTile(retreatGoal.x, retreatGoal.y);
    this.currentPredictionLabel = `Disengaging — Recovery (${this.retreatTimer.toFixed(1)}s)`;
    this.currentPredictionConfidence = 0;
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
      retreatRemaining: this.retreatTimer,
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
        this.pathIndex = 0;
      }
      return;
    }

    // RETREAT / RECOVERY PHASE: move away cleanly, do not attack or chase until complete
    if (this.state === 'RETREAT' || this.retreatTimer > 0) {
      this.retreatTimer = Math.max(0, this.retreatTimer - clampedDt);
      this.reactionTimer = 0;
      this.currentPredictionLabel = `Disengaging — Recovery (${this.retreatTimer.toFixed(1)}s)`;

      if (
        !this.searchTarget ||
        (this.path.length > 0 && this.pathIndex >= this.path.length)
      ) {
        this.searchTarget = this.pickRetreatTarget(sim);
        this.path = [];
      }

      this.followPath(clampedDt, sim, observer);

      if (this.retreatTimer <= 0) {
        // Transition: Retreat/Recovery -> Search
        this.state = 'PATROL';
        this.path = [];
        this.pathIndex = 0;
        this.reactionTimer = 0;
        this.choosePredictiveOrInvestigate(sim, observer);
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
          // Lost visual: check if player vanished right next to a reachable locker
          const nearbyLocker = this.findLockerNear(
            this.lastKnownPlayer?.x ?? this.x,
            this.lastKnownPlayer?.y ?? this.y,
            2.4
          );
          const lockerApproach = nearbyLocker
            ? this.findReachableApproachForLocker(nearbyLocker, sim.unlockedDoorKeys)
            : null;
          if (
            nearbyLocker &&
            lockerApproach &&
            (this.memory.lockerUsageEma > 0.15 || this.rng.next() < 0.45)
          ) {
            this.state = 'CHECK_LOCKER';
            this.pendingLockerId = nearbyLocker.id;
            this.searchTarget = lockerApproach;
            this.targetSectorName = this.getRoomNameById(nearbyLocker.sectorId);
            this.currentPredictionLabel = 'Suspect Vanished — Checking Locker';
            this.currentPredictionConfidence = 0.72;
            this.path = [];
            this.pathIndex = 0;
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
        const ignoreChance = Math.min(
          0.45,
          Math.max(0, (1 - this.memory.decoyFallRateEma) * 0.35)
        );
        if (this.memory.matchesPlayed >= 2 && this.rng.next() < ignoreChance) {
          this.currentPredictionLabel = 'Ignored Suspected Decoy';
        } else {
          observer.recordDecoyInvestigated();
          this.enterInvestigate(
            perception.heardNoise.x,
            perception.heardNoise.y,
            'Acoustic Decoy Signal',
            sim.unlockedDoorKeys
          );
        }
      } else {
        this.rewardCurrentTactic(0.45);
        this.enterInvestigate(
          perception.heardNoise.x,
          perception.heardNoise.y,
          perception.heardNoise.source === 'door'
            ? 'Security Door Breach'
            : 'Footstep Acoustics',
          sim.unlockedDoorKeys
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
      const locker = this.level.lockers.find((l) => l.id === this.pendingLockerId);
      const lx = locker ? locker.x + 0.5 : this.searchTarget.x + 0.5;
      const ly = locker ? locker.y + 0.5 : this.searchTarget.y + 0.5;
      const dist = Math.hypot(lx - this.x, ly - this.y);
      if (dist <= 1.35) {
        if (this.pendingLockerId && sim.player.hidingLockerId === this.pendingLockerId) {
          this.rewardCurrentTactic(1.0);
          const hit = sim.applyDamageToPlayer(1, this.x, this.y);
          this.currentPredictionLabel = 'Flushed Target From Locker';
          if (hit && sim.status === 'playing') {
            this.triggerRetreat(sim);
            return;
          }
        } else {
          this.rewardCurrentTactic(-0.15);
          this.pendingLockerId = null;
          this.state = 'PATROL';
          this.path = [];
          this.pathIndex = 0;
        }
      }
    }

    // Movement along path with stuck detection & recovery
    this.followPath(clampedDt, sim, observer);

    // Contact capture / damage check (never while retreating or hidden)
    if (!sim.player.hidingLockerId && this.attackCooldown <= 0) {
      const distToPlayer = Math.hypot(sim.player.x - this.x, sim.player.y - this.y);
      if (distToPlayer <= 0.68 && (perception.seesPlayer || this.state === 'PURSUIT')) {
        const hit = sim.applyDamageToPlayer(1, this.x, this.y);
        if (hit) {
          this.rewardCurrentTactic(1.1);
          if (sim.status === 'playing') {
            this.triggerRetreat(sim);
          }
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

  private enterInvestigate(
    tx: number,
    ty: number,
    label: string,
    unlockedDoors: Set<string>
  ): void {
    const rawGx = Math.min(this.level.width - 1, Math.max(0, Math.floor(tx)));
    const rawGy = Math.min(this.level.height - 1, Math.max(0, Math.floor(ty)));
    const snapped = this.findNearestReachableTile(rawGx, rawGy, unlockedDoors);
    if (!snapped) return;

    this.state = 'INVESTIGATE';
    this.searchTarget = snapped;
    this.currentPredictionLabel = label;
    this.currentPredictionConfidence = 0.65;
    this.targetSectorName = this.getRoomNameAtTile(snapped.x, snapped.y);
    this.path = [];
    this.pathIndex = 0;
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
        if (targetPt && this.isReachable(targetPt, sim.unlockedDoorKeys)) {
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
          this.pathIndex = 0;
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
    const unlockedDoors = sim.unlockedDoorKeys;

    const tactic = selectTactic(
      this.memory,
      this.activeContext,
      this.tuning.epsilon,
      this.rng,
      this.lastKnownPlayer !== null
    );
    this.activeTactic = tactic;
    observer.recordTacticChosen(tactic);

    // Controlled mistake: pick a random reachable room
    if (this.rng.next() < this.tuning.mistakeChance) {
      const chosen = this.pickReachableRoom(unlockedDoors);
      this.state = 'PATROL';
      this.searchTarget = { ...chosen.center };
      this.targetSectorName = chosen.name;
      this.currentPredictionLabel = `Sweeping ${chosen.name}`;
      this.currentPredictionConfidence = 0.25;
      this.path = [];
      this.pathIndex = 0;
      return;
    }

    if (tactic === 'CHECK_LOCKERS' && this.level.lockers.length > 0) {
      const reachableLockers: Array<{ locker: LockerSpot; approach: GridPoint }> = [];
      for (const l of this.level.lockers) {
        const approach = this.findReachableApproachForLocker(l, unlockedDoors);
        if (approach) reachableLockers.push({ locker: l, approach });
      }
      if (reachableLockers.length > 0) {
        const picked = this.rng.pick(reachableLockers);
        this.state = 'CHECK_LOCKER';
        this.pendingLockerId = picked.locker.id;
        this.searchTarget = picked.approach;
        this.targetSectorName = this.getRoomNameById(picked.locker.sectorId);
        this.currentPredictionLabel = `Checking Lockers (${this.targetSectorName})`;
        this.currentPredictionConfidence = Math.max(0.45, this.memory.lockerUsageEma);
        this.path = [];
        this.pathIndex = 0;
        return;
      }
    }

    if (tactic === 'INTERCEPT_PREDICTED') {
      const useAlt =
        this.memory.altExitCount > this.memory.mainExitCount &&
        this.memory.matchesPlayed > 0;
      const goalRoom = this.level.rooms.find((r) =>
        useAlt ? r.kind === 'exit_alt' : r.kind === 'exit_main'
      );
      if (goalRoom && this.isReachable(goalRoom.center, unlockedDoors)) {
        const fromSec = this.lastKnownPlayer?.sectorId ?? this.getSectorAt(this.x, this.y);
        observer.registerPrediction(fromSec, String(goalRoom.id), 0.62, sim.elapsedTime);

        this.state = 'INTERCEPT';
        this.searchTarget = { ...goalRoom.center };
        this.targetSectorName = goalRoom.name;
        this.currentPredictionLabel = `Anticipating ${goalRoom.name}`;
        this.currentPredictionConfidence = 0.62;
        this.path = [];
        this.pathIndex = 0;
        return;
      }
    }

    if (tactic === 'PATROL_HOTSPOTS' && this.memory.matchesPlayed > 0) {
      const hotspot = this.pickHeatmapHotspot(unlockedDoors);
      if (hotspot) {
        this.state = 'PATROL';
        this.searchTarget = hotspot;
        this.targetSectorName = this.getRoomNameAtTile(hotspot.x, hotspot.y);
        this.currentPredictionLabel = `Patrolling High-Traffic Zone`;
        this.currentPredictionConfidence = 0.58;
        this.path = [];
        this.pathIndex = 0;
        return;
      }
    }

    if (tactic === 'FLANK_LAST_KNOWN' && this.lastKnownPlayer && this.level.junctions.length > 0) {
      const reachableJuncs = this.level.junctions.filter((j) =>
        this.isReachable(j, unlockedDoors)
      );
      if (reachableJuncs.length > 0) {
        const flank = this.rng.pick(reachableJuncs);
        this.state = 'INTERCEPT';
        this.searchTarget = { ...flank };
        this.targetSectorName = this.getRoomNameAtTile(flank.x, flank.y);
        this.currentPredictionLabel = `Flanking Loop Choke`;
        this.currentPredictionConfidence = 0.55;
        this.path = [];
        this.pathIndex = 0;
        return;
      }
    }

    // Default SWEEP_UNSEEN over verified reachable rooms
    const reachableRooms = this.getReachableRooms(unlockedDoors);
    const unseen = reachableRooms.filter((r) => !this.visitedRooms.has(r.id));
    const pool = unseen.length > 0 ? unseen : reachableRooms;
    const chosen = this.rng.pick(pool);
    this.visitedRooms.add(chosen.id);
    if (this.visitedRooms.size >= reachableRooms.length) {
      this.visitedRooms.clear();
    }
    this.state = 'PATROL';
    this.searchTarget = { ...chosen.center };
    this.targetSectorName = chosen.name;
    this.currentPredictionLabel = `Sweeping ${chosen.name}`;
    this.currentPredictionConfidence = 0.35;
    this.path = [];
    this.pathIndex = 0;
  }

  private followPath(
    dt: number,
    sim: GameSimulation,
    observer: MatchObserver
  ): void {
    if (!this.searchTarget) return;
    const unlockedDoorKeys = sim.unlockedDoorKeys;
    const myTile = { x: Math.floor(this.x), y: Math.floor(this.y) };

    if (this.path.length === 0 || this.pathIndex >= this.path.length || this.repathTimer <= 0) {
      this.repathTimer =
        this.state === 'PURSUIT' ? 0.35 : this.state === 'RETREAT' ? 0.7 : 1.05;
      const computed = findPath(this.level, myTile, this.searchTarget, {
        unlockedDoors: unlockedDoorKeys
      });
      if (computed.length > 1) {
        this.path = computed;
        this.pathIndex = 1;
      } else if (computed.length === 1) {
        this.path = computed;
        this.pathIndex = 0;
      } else {
        // Target is unreachable (e.g. behind locked door) — immediately recover with reachable target
        this.recoverBlockedPath(sim, observer);
        return;
      }
    }

    // Advance past any waypoints already reached so corners flow smoothly without stalling
    while (this.pathIndex < this.path.length) {
      const wpCheck = this.path[this.pathIndex];
      const dCheck = Math.hypot(wpCheck.x + 0.5 - this.x, wpCheck.y + 0.5 - this.y);
      if (dCheck < 0.28) {
        this.pathIndex++;
      } else {
        break;
      }
    }

    const wp = this.path[this.pathIndex];
    if (!wp) return;

    const wx = wp.x + 0.5;
    const wy = wp.y + 0.5;
    const dx = wx - this.x;
    const dy = wy - this.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 1e-4) return;

    const speed =
      this.state === 'PURSUIT'
        ? this.tuning.pursuitSpeed
        : this.state === 'RETREAT'
          ? this.tuning.retreatSpeed
          : this.state === 'INVESTIGATE' ||
              this.state === 'INTERCEPT' ||
              this.state === 'CHECK_LOCKER'
            ? this.tuning.investigateSpeed
            : this.tuning.patrolSpeed;

    const nx = dx / dist;
    const ny = dy / dist;
    const targetAngle = Math.atan2(ny, nx);
    this.facingAngle = lerpAngle(this.facingAngle, targetAngle, Math.min(1, dt * 9));

    const stepDist = Math.min(dist, speed * dt);
    const moved = moveBodyWithCollision(
      this.level,
      this.x,
      this.y,
      nx * stepDist,
      ny * stepDist,
      WARDEN_RADIUS,
      unlockedDoorKeys
    );
    this.x = moved.x;
    this.y = moved.y;

    // Stuck detection & automatic recovery
    this.stuckCheckTimer += dt;
    if (this.stuckCheckTimer >= 0.4) {
      const progress = Math.hypot(this.x - this.lastProgressX, this.y - this.lastProgressY);
      this.lastProgressX = this.x;
      this.lastProgressY = this.y;
      this.stuckCheckTimer = 0;

      if (progress < 0.08) {
        this.stuckStrikes++;
        if (this.stuckStrikes === 1) {
          // Nudge gently toward current walkable tile center to clear any corner catch
          const tileCx = Math.floor(this.x) + 0.5;
          const tileCy = Math.floor(this.y) + 0.5;
          const nudged = moveBodyWithCollision(
            this.level,
            this.x,
            this.y,
            (tileCx - this.x) * 0.6,
            (tileCy - this.y) * 0.6,
            WARDEN_RADIUS,
            unlockedDoorKeys
          );
          this.x = nudged.x;
          this.y = nudged.y;
          this.path = [];
          this.repathTimer = 0;
        } else {
          this.stuckStrikes = 0;
          this.recoverBlockedPath(sim, observer);
        }
      } else {
        this.stuckStrikes = 0;
      }
    }
  }

  private recoverBlockedPath(sim: GameSimulation, observer: MatchObserver): void {
    this.path = [];
    this.pathIndex = 0;
    this.repathTimer = 0;
    if (this.state === 'RETREAT') {
      this.searchTarget = this.pickRetreatTarget(sim);
      return;
    }
    this.pendingLockerId = null;
    this.state = 'PATROL';
    this.selectAndStartNextTactic(sim, observer);
  }

  private pickRetreatTarget(sim: GameSimulation): GridPoint {
    const unlocked = sim.unlockedDoorKeys;
    const candidates = [
      ...this.getReachableRooms(unlocked).map((r) => r.center),
      ...this.level.junctions.filter((j) => this.isReachable(j, unlocked))
    ];

    let best = { x: Math.floor(this.x), y: Math.floor(this.y) };
    let bestScore = -Infinity;

    for (const pt of candidates) {
      const dPlayer = Math.hypot(pt.x + 0.5 - sim.player.x, pt.y + 0.5 - sim.player.y);
      const dSelf = Math.hypot(pt.x + 0.5 - this.x, pt.y + 0.5 - this.y);
      if (dSelf < 2.0) continue;
      // Prefer targets far from player while remaining reasonable to reach
      const score = dPlayer * 1.4 - dSelf * 0.25;
      if (score > bestScore) {
        bestScore = score;
        best = { ...pt };
      }
    }
    return best;
  }

  private isReachable(target: GridPoint, unlockedDoors: Set<string>): boolean {
    const start = { x: Math.floor(this.x), y: Math.floor(this.y) };
    return findPath(this.level, start, target, { unlockedDoors }).length > 0;
  }

  private getReachableRooms(unlockedDoors: Set<string>) {
    const reachable = this.level.rooms.filter((r) =>
      this.isReachable(r.center, unlockedDoors)
    );
    return reachable.length > 0 ? reachable : [this.level.rooms[0]];
  }

  private pickReachableRoom(unlockedDoors: Set<string>) {
    return this.rng.pick(this.getReachableRooms(unlockedDoors));
  }

  private findReachableApproachForLocker(
    locker: LockerSpot,
    unlockedDoors: Set<string>
  ): GridPoint | null {
    const dirs = [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0]
    ];
    for (const [dx, dy] of dirs) {
      const nx = locker.x + dx;
      const ny = locker.y + dy;
      if (nx < 0 || ny < 0 || nx >= this.level.width || ny >= this.level.height) continue;
      const tile = this.level.grid[ny][nx];
      if (!isPassableTile(tile, { unlockedDoors }, nx, ny)) continue;
      const pt = { x: nx, y: ny };
      if (this.isReachable(pt, unlockedDoors)) return pt;
    }
    return null;
  }

  private findNearestReachableTile(
    gx: number,
    gy: number,
    unlockedDoors: Set<string>
  ): GridPoint | null {
    const direct = { x: gx, y: gy };
    if (
      isPassableTile(this.level.grid[gy]?.[gx], { unlockedDoors }, gx, gy) &&
      this.isReachable(direct, unlockedDoors)
    ) {
      return direct;
    }
    const dirs = [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
      [1, 1],
      [-1, -1],
      [1, -1],
      [-1, 1]
    ];
    for (const [dx, dy] of dirs) {
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= this.level.width || ny >= this.level.height) continue;
      if (
        isPassableTile(this.level.grid[ny][nx], { unlockedDoors }, nx, ny) &&
        this.isReachable({ x: nx, y: ny }, unlockedDoors)
      ) {
        return { x: nx, y: ny };
      }
    }
    return null;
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

  private pickHeatmapHotspot(unlockedDoors: Set<string>): GridPoint | null {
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
    const reachableRooms = this.getReachableRooms(unlockedDoors);
    let nearest = reachableRooms[0].center;
    let minD = Infinity;
    for (const r of reachableRooms) {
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
