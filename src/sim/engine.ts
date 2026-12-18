import { LevelData, TileType } from '../world/types';
import { moveBodyWithCollision, resolveCircleGridCollision } from './collision';
import {
  DecoyEntity,
  Difficulty,
  DoorState,
  EscapeRoute,
  InteractionPrompt,
  NoiseEvent,
  NoiseSource,
  PlayerInput,
  PlayerState,
  SimEvent
} from './types';

export interface DifficultyConfig {
  walkSpeed: number;
  sprintSpeed: number;
  crouchSpeed: number;
  staminaDrain: number;
  staminaRegen: number;
  batteryDrain: number;
  batteryRegen: number;
  initialEmp: number;
  initialDecoy: number;
}

export const DIFFICULTY_PLAYER_CONFIG: Record<Difficulty, DifficultyConfig> = {
  recruit: {
    walkSpeed: 4.1,
    sprintSpeed: 6.4,
    crouchSpeed: 2.5,
    staminaDrain: 18,
    staminaRegen: 22,
    batteryDrain: 1.6,
    batteryRegen: 4.5,
    initialEmp: 2,
    initialDecoy: 3
  },
  operative: {
    walkSpeed: 3.9,
    sprintSpeed: 6.1,
    crouchSpeed: 2.4,
    staminaDrain: 24,
    staminaRegen: 17,
    batteryDrain: 2.2,
    batteryRegen: 3.8,
    initialEmp: 1,
    initialDecoy: 2
  },
  nightmare: {
    walkSpeed: 3.8,
    sprintSpeed: 5.9,
    crouchSpeed: 2.3,
    staminaDrain: 30,
    staminaRegen: 13,
    batteryDrain: 3.0,
    batteryRegen: 3.0,
    initialEmp: 1,
    initialDecoy: 1
  }
};

export const PLAYER_RADIUS = 0.28;

export class GameSimulation {
  readonly level: LevelData;
  readonly difficulty: Difficulty;
  readonly cfg: DifficultyConfig;
  readonly player: PlayerState;
  readonly doors = new Map<string, DoorState>();
  readonly unlockedDoorKeys = new Set<string>();
  readonly exploredTiles = new Set<string>();
  readonly noiseEvents: NoiseEvent[] = [];
  readonly decoys: DecoyEntity[] = [];

  status: 'playing' | 'victory' | 'defeat' = 'playing';
  escapeRouteUsed: EscapeRoute = null;
  elapsedTime = 0;
  empBlastTimer = 0;
  empBlastOrigin: { x: number; y: number } | null = null;

  private events: SimEvent[] = [];
  private nextNoiseId = 1;
  private nextDecoyId = 1;
  private preHidePosition: { x: number; y: number } | null = null;
  private preHideFlashlightOn: boolean | null = null;

  constructor(level: LevelData, difficulty: Difficulty) {
    this.level = level;
    this.difficulty = difficulty;
    this.cfg = DIFFICULTY_PLAYER_CONFIG[difficulty];

    this.player = {
      x: level.playerSpawn.x + 0.5,
      y: level.playerSpawn.y + 0.5,
      vx: 0,
      vy: 0,
      facingAngle: 0,
      hp: 2,
      maxHp: 2,
      stamina: 100,
      maxStamina: 100,
      battery: 100,
      maxBattery: 100,
      flashlightOn: true,
      crouching: false,
      sprinting: false,
      hidingLockerId: null,
      invulnerableTimer: 0,
      hasKey1: false,
      hasKey2: false,
      empCharges: this.cfg.initialEmp,
      decoyCharges: this.cfg.initialDecoy,
      overrideProgress: 0,
      overrideComplete: false,
      checkpointReached: false,
      stepTimer: 0
    };

    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        const t = level.grid[y][x];
        if (t === TileType.DOOR_T1 || t === TileType.DOOR_T2) {
          this.doors.set(`${x},${y}`, {
            x,
            y,
            tier: t === TileType.DOOR_T1 ? 1 : 2,
            unlocked: false,
            openProgress: 0
          });
        }
      }
    }

    this.markExploredAroundPlayer(4);
  }

  drainEvents(): SimEvent[] {
    if (this.events.length === 0) return [];
    const copy = this.events;
    this.events = [];
    return copy;
  }

  emitNoise(x: number, y: number, radius: number, source: NoiseSource, ttl = 1.6): void {
    const event: NoiseEvent = {
      id: this.nextNoiseId++,
      x,
      y,
      radius,
      ttl,
      maxTtl: ttl,
      source
    };
    this.noiseEvents.push(event);
    this.events.push({ type: 'NOISE_EMITTED', event });
  }

  isDoorUnlocked(gx: number, gy: number): boolean {
    return this.unlockedDoorKeys.has(`${gx},${gy}`);
  }

  getClosedDoorSet(): Set<string> {
    const closed = new Set<string>();
    for (const [k, door] of this.doors) {
      if (!door.unlocked) closed.add(k);
    }
    return closed;
  }

  step(dt: number, input: PlayerInput): void {
    if (this.status !== 'playing') return;
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsedTime += clampedDt;

    if (this.player.invulnerableTimer > 0) {
      this.player.invulnerableTimer = Math.max(0, this.player.invulnerableTimer - clampedDt);
    }

    if (this.empBlastTimer > 0) {
      this.empBlastTimer = Math.max(0, this.empBlastTimer - clampedDt);
      if (this.empBlastTimer === 0) {
        this.empBlastOrigin = null;
      }
    }

    // Update doors open animation
    for (const door of this.doors.values()) {
      if (door.unlocked && door.openProgress < 1) {
        door.openProgress = Math.min(1, door.openProgress + clampedDt * 4);
      }
    }

    // Update active decoys
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const decoy = this.decoys[i];
      decoy.ttl -= clampedDt;
      decoy.nextPingIn -= clampedDt;
      if (decoy.nextPingIn <= 0) {
        decoy.nextPingIn = 1.05;
        this.emitNoise(decoy.x, decoy.y, 9.5, 'decoy', 1.4);
      }
      if (decoy.ttl <= 0) {
        this.decoys.splice(i, 1);
      }
    }

    // Decay noise events
    for (let i = this.noiseEvents.length - 1; i >= 0; i--) {
      this.noiseEvents[i].ttl -= clampedDt;
      if (this.noiseEvents[i].ttl <= 0) {
        this.noiseEvents.splice(i, 1);
      }
    }

    // Flashlight toggle & interaction BEFORE battery drain so hiding preserves exact state
    if (input.flashlightTogglePressed) {
      if (this.player.battery > 1 || this.player.flashlightOn) {
        this.player.flashlightOn = !this.player.flashlightOn;
        if (this.player.hidingLockerId) {
          this.preHideFlashlightOn = this.player.flashlightOn;
        }
        this.events.push({ type: 'FLASHLIGHT_TOGGLED', on: this.player.flashlightOn });
      }
    }

    // Interaction (locker toggle / door unlock / terminal / checkpoint)
    if (input.interactPressed) {
      this.handleInteract();
    }

    // Battery drain / recharge (never drain or auto-switch off while hidden inside a locker)
    if (this.player.flashlightOn && !this.player.hidingLockerId) {
      this.player.battery = Math.max(0, this.player.battery - this.cfg.batteryDrain * clampedDt);
      if (this.player.battery <= 0) {
        this.player.flashlightOn = false;
        this.events.push({ type: 'FLASHLIGHT_TOGGLED', on: false });
      }
    } else {
      this.player.battery = Math.min(
        this.player.maxBattery,
        this.player.battery + this.cfg.batteryRegen * clampedDt
      );
    }

    // Decoy throw & EMP blast (only when not hidden in a locker)
    if (!this.player.hidingLockerId) {
      if (input.decoyPressed && this.player.decoyCharges > 0) {
        this.throwDecoy();
      }
      if (input.empPressed && this.player.empCharges > 0) {
        this.triggerEmp();
      }
    }

    // Movement
    if (this.player.hidingLockerId) {
      this.player.vx = 0;
      this.player.vy = 0;
      this.player.sprinting = false;
      this.player.crouching = true;
      this.player.stamina = Math.min(
        this.player.maxStamina,
        this.player.stamina + this.cfg.staminaRegen * clampedDt
      );
    } else {
      this.updatePlayerMovement(clampedDt, input);
    }

    this.collectNearbyItems();
    this.markExploredAroundPlayer(this.player.flashlightOn ? 5 : 3);
    this.checkVictory();
  }

  private updatePlayerMovement(dt: number, input: PlayerInput): void {
    const rawLen = Math.hypot(input.moveX, input.moveY);
    const moving = rawLen > 0.05;
    const nx = moving ? input.moveX / rawLen : 0;
    const ny = moving ? input.moveY / rawLen : 0;

    this.player.crouching = input.crouch;
    const wantsSprint = input.sprint && moving && !input.crouch && this.player.stamina > 3;
    this.player.sprinting = wantsSprint;

    if (wantsSprint) {
      this.player.stamina = Math.max(0, this.player.stamina - this.cfg.staminaDrain * dt);
    } else {
      this.player.stamina = Math.min(
        this.player.maxStamina,
        this.player.stamina + this.cfg.staminaRegen * dt
      );
    }

    const speed = this.player.crouching
      ? this.cfg.crouchSpeed
      : wantsSprint
        ? this.cfg.sprintSpeed
        : this.cfg.walkSpeed;

    this.player.vx = nx * speed;
    this.player.vy = ny * speed;

    if (input.aimAngle !== undefined) {
      this.player.facingAngle = input.aimAngle;
    } else if (moving) {
      this.player.facingAngle = Math.atan2(ny, nx);
    }

    if (moving) {
      const resolved = moveBodyWithCollision(
        this.level,
        this.player.x,
        this.player.y,
        this.player.vx * dt,
        this.player.vy * dt,
        PLAYER_RADIUS,
        this.unlockedDoorKeys
      );
      this.player.x = resolved.x;
      this.player.y = resolved.y;

      this.player.stepTimer += dt * (wantsSprint ? 2.8 : this.player.crouching ? 1.1 : 1.9);
      if (this.player.stepTimer >= 1) {
        this.player.stepTimer -= 1;
        if (wantsSprint) {
          this.emitNoise(this.player.x, this.player.y, 7.2, 'sprint', 1.1);
        } else if (!this.player.crouching) {
          this.emitNoise(this.player.x, this.player.y, 3.0, 'walk', 0.8);
        }
      }
    }
  }

  private exitLockerSafely(): void {
    const lockerId = this.player.hidingLockerId;
    if (!lockerId) return;
    this.player.hidingLockerId = null;

    if (this.preHidePosition) {
      const safe = resolveCircleGridCollision(
        this.level,
        this.preHidePosition.x,
        this.preHidePosition.y,
        PLAYER_RADIUS,
        this.unlockedDoorKeys
      );
      this.player.x = safe.x;
      this.player.y = safe.y;
      this.preHidePosition = null;
    }

    if (this.preHideFlashlightOn !== null) {
      this.player.flashlightOn = this.preHideFlashlightOn;
      this.preHideFlashlightOn = null;
    }

    this.events.push({ type: 'LOCKER_TOGGLED', hidden: false, lockerId });
  }

  private handleInteract(): void {
    // If already hiding, always allow exiting locker cleanly while preserving state
    if (this.player.hidingLockerId) {
      this.exitLockerSafely();
      return;
    }

    // 1. Check adjacent locked doors within 1.5 tiles
    for (const [key, door] of this.doors) {
      if (door.unlocked) continue;
      const dist = Math.hypot(this.player.x - (door.x + 0.5), this.player.y - (door.y + 0.5));
      if (dist <= 1.55) {
        const canUnlock =
          (door.tier === 1 && this.player.hasKey1) ||
          (door.tier === 2 && this.player.hasKey2);
        if (canUnlock) {
          door.unlocked = true;
          this.unlockedDoorKeys.add(key);
          this.emitNoise(door.x + 0.5, door.y + 0.5, 6.0, 'door', 1.5);
          this.events.push({
            type: 'DOOR_UNLOCKED',
            tier: door.tier,
            x: door.x,
            y: door.y
          });
        } else {
          this.events.push({
            type: 'DOOR_DENIED',
            tier: door.tier,
            x: door.x,
            y: door.y
          });
        }
        return;
      }
    }

    // 2. Check Override Terminal
    const termDist = Math.hypot(
      this.player.x - (this.level.overrideTerminal.x + 0.5),
      this.player.y - (this.level.overrideTerminal.y + 0.5)
    );
    if (termDist <= 1.5 && !this.player.overrideComplete) {
      this.player.overrideProgress = Math.min(1, this.player.overrideProgress + 0.5);
      this.emitNoise(
        this.level.overrideTerminal.x + 0.5,
        this.level.overrideTerminal.y + 0.5,
        6.5,
        'terminal',
        1.4
      );
      if (this.player.overrideProgress >= 1) {
        this.player.overrideComplete = true;
      }
      this.events.push({
        type: 'TERMINAL_PROGRESS',
        progress: this.player.overrideProgress,
        complete: this.player.overrideComplete
      });
      return;
    }

    // 3. Check Checkpoint Node
    const cpDist = Math.hypot(
      this.player.x - (this.level.checkpointNode.x + 0.5),
      this.player.y - (this.level.checkpointNode.y + 0.5)
    );
    if (cpDist <= 1.5 && !this.player.checkpointReached) {
      this.player.checkpointReached = true;
      this.markExploredAroundPlayer(8);
      this.events.push({
        type: 'CHECKPOINT_SAVED',
        x: this.level.checkpointNode.x,
        y: this.level.checkpointNode.y
      });
      return;
    }

    // 4. Check Hiding Lockers
    for (const locker of this.level.lockers) {
      const dist = Math.hypot(this.player.x - (locker.x + 0.5), this.player.y - (locker.y + 0.5));
      if (dist <= 1.55) {
        this.preHidePosition = { x: this.player.x, y: this.player.y };
        this.preHideFlashlightOn = this.player.flashlightOn;
        this.player.hidingLockerId = locker.id;
        this.player.x = locker.x + 0.5;
        this.player.y = locker.y + 0.5;
        this.events.push({ type: 'LOCKER_TOGGLED', hidden: true, lockerId: locker.id });
        return;
      }
    }
  }

  private throwDecoy(): void {
    this.player.decoyCharges--;
    const throwDist = 2.4;
    const landed = moveBodyWithCollision(
      this.level,
      this.player.x,
      this.player.y,
      Math.cos(this.player.facingAngle) * throwDist,
      Math.sin(this.player.facingAngle) * throwDist,
      0.2,
      this.unlockedDoorKeys
    );
    this.decoys.push({
      id: this.nextDecoyId++,
      x: landed.x,
      y: landed.y,
      ttl: 4.5,
      nextPingIn: 1.05
    });
    this.emitNoise(landed.x, landed.y, 10.0, 'decoy', 1.7);
    this.events.push({ type: 'DECOY_THROWN', x: landed.x, y: landed.y });
  }

  private triggerEmp(): void {
    this.player.empCharges--;
    const radius = 4.2;
    this.empBlastTimer = 0.65;
    this.empBlastOrigin = { x: this.player.x, y: this.player.y };
    this.emitNoise(this.player.x, this.player.y, 9.0, 'emp', 1.5);
    this.events.push({
      type: 'EMP_TRIGGERED',
      x: this.player.x,
      y: this.player.y,
      radius
    });
  }

  private collectNearbyItems(): void {
    for (const item of this.level.items) {
      if (item.collected) continue;
      const dist = Math.hypot(this.player.x - (item.x + 0.5), this.player.y - (item.y + 0.5));
      if (dist <= 0.72) {
        item.collected = true;
        switch (item.kind) {
          case 'KEYCARD_1':
            this.player.hasKey1 = true;
            break;
          case 'KEYCARD_2':
            this.player.hasKey2 = true;
            break;
          case 'EMP':
            this.player.empCharges += 1;
            break;
          case 'DECOY':
            this.player.decoyCharges += 1;
            break;
          case 'BATTERY':
            this.player.battery = Math.min(this.player.maxBattery, this.player.battery + 45);
            break;
          case 'MEDKIT':
            this.player.hp = Math.min(this.player.maxHp, this.player.hp + 1);
            break;
        }
        this.events.push({ type: 'ITEM_PICKED', kind: item.kind, x: item.x, y: item.y });
      }
    }
  }

  private checkVictory(): void {
    const mainDist = Math.hypot(
      this.player.x - (this.level.mainExit.x + 0.5),
      this.player.y - (this.level.mainExit.y + 0.5)
    );
    if (mainDist <= 0.75 && this.player.hasKey2) {
      this.status = 'victory';
      this.escapeRouteUsed = 'main';
      this.events.push({ type: 'ESCAPE_VICTORY', route: 'main' });
      return;
    }

    const altDist = Math.hypot(
      this.player.x - (this.level.altExit.x + 0.5),
      this.player.y - (this.level.altExit.y + 0.5)
    );
    if (altDist <= 0.75 && this.player.overrideComplete) {
      this.status = 'victory';
      this.escapeRouteUsed = 'alternate';
      this.events.push({ type: 'ESCAPE_VICTORY', route: 'alternate' });
    }
  }

  applyDamageToPlayer(amount: number, attackerX: number, attackerY: number): boolean {
    if (this.status !== 'playing') return false;
    if (this.player.invulnerableTimer > 0) return false;

    // Force exit locker if attacked inside one while preserving flashlight setting
    if (this.player.hidingLockerId) {
      this.exitLockerSafely();
    }

    this.player.hp = Math.max(0, this.player.hp - amount);
    this.player.invulnerableTimer = 1.6;

    // Swept collision-safe knockback away from attacker
    const dx = this.player.x - attackerX;
    const dy = this.player.y - attackerY;
    const len = Math.hypot(dx, dy);
    const knockDist = 0.75;
    const dirX = len > 1e-4 ? dx / len : Math.cos(this.player.facingAngle + Math.PI);
    const dirY = len > 1e-4 ? dy / len : Math.sin(this.player.facingAngle + Math.PI);

    const pushed = moveBodyWithCollision(
      this.level,
      this.player.x,
      this.player.y,
      dirX * knockDist,
      dirY * knockDist,
      PLAYER_RADIUS,
      this.unlockedDoorKeys
    );
    this.player.x = pushed.x;
    this.player.y = pushed.y;

    this.events.push({
      type: 'PLAYER_HIT',
      remainingHp: this.player.hp,
      x: this.player.x,
      y: this.player.y
    });

    if (this.player.hp <= 0) {
      this.status = 'defeat';
      this.events.push({ type: 'CAPTURED_DEFEAT' });
    }
    return true;
  }

  getNearestPrompt(): InteractionPrompt | null {
    if (this.player.hidingLockerId) {
      return { kind: 'locker', label: '[E] Exit Locker' };
    }

    for (const door of this.doors.values()) {
      if (door.unlocked) continue;
      const d = Math.hypot(this.player.x - (door.x + 0.5), this.player.y - (door.y + 0.5));
      if (d <= 1.55) {
        const hasKey = door.tier === 1 ? this.player.hasKey1 : this.player.hasKey2;
        return {
          kind: 'door',
          locked: !hasKey,
          label: hasKey
            ? `[E] Unlock ${door.tier === 1 ? 'Vault' : 'Airlock'} Door (Uses Keycard ${door.tier === 1 ? 'Alpha' : 'Beta'})`
            : `Locked — Requires Keycard ${door.tier === 1 ? 'Alpha (Tier 1)' : 'Beta (Tier 2)'}`
        };
      }
    }

    const termD = Math.hypot(
      this.player.x - (this.level.overrideTerminal.x + 0.5),
      this.player.y - (this.level.overrideTerminal.y + 0.5)
    );
    if (termD <= 1.5 && !this.player.overrideComplete) {
      const pct = Math.round(this.player.overrideProgress * 100);
      return {
        kind: 'terminal',
        progress: this.player.overrideProgress,
        label: `[E] Hack Maintenance Override (${pct}%)`
      };
    }

    const cpD = Math.hypot(
      this.player.x - (this.level.checkpointNode.x + 0.5),
      this.player.y - (this.level.checkpointNode.y + 0.5)
    );
    if (cpD <= 1.5 && !this.player.checkpointReached) {
      return { kind: 'checkpoint', label: '[E] Sync Data Checkpoint & Sector Map' };
    }

    for (const locker of this.level.lockers) {
      const d = Math.hypot(this.player.x - (locker.x + 0.5), this.player.y - (locker.y + 0.5));
      if (d <= 1.55) {
        return { kind: 'locker', label: '[E] Hide Inside Locker' };
      }
    }

    const mainD = Math.hypot(
      this.player.x - (this.level.mainExit.x + 0.5),
      this.player.y - (this.level.mainExit.y + 0.5)
    );
    if (mainD <= 1.5 && !this.player.hasKey2) {
      return {
        kind: 'exit',
        locked: true,
        label: 'Primary Airlock Locked — Collect Keycard Beta First'
      };
    }

    const altD = Math.hypot(
      this.player.x - (this.level.altExit.x + 0.5),
      this.player.y - (this.level.altExit.y + 0.5)
    );
    if (altD <= 1.5 && !this.player.overrideComplete) {
      return {
        kind: 'exit',
        locked: true,
        label: 'Maintenance Shaft Sealed — Hack Override Terminal First'
      };
    }

    return null;
  }

  private markExploredAroundPlayer(radiusTiles: number): void {
    const px = Math.floor(this.player.x);
    const py = Math.floor(this.player.y);
    for (let dy = -radiusTiles; dy <= radiusTiles; dy++) {
      for (let dx = -radiusTiles; dx <= radiusTiles; dx++) {
        if (dx * dx + dy * dy > radiusTiles * radiusTiles) continue;
        const gx = px + dx;
        const gy = py + dy;
        if (gx >= 0 && gy >= 0 && gx < this.level.width && gy < this.level.height) {
          this.exploredTiles.add(`${gx},${gy}`);
        }
      }
    }
  }
}
