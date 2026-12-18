import { ItemKind } from '../world/types';

export type Difficulty = 'recruit' | 'operative' | 'nightmare';

export type GameStatus = 'playing' | 'victory' | 'defeat';

export type EscapeRoute = 'main' | 'alternate' | null;

export type NoiseSource =
  | 'walk'
  | 'sprint'
  | 'decoy'
  | 'door'
  | 'emp'
  | 'terminal';

export interface NoiseEvent {
  id: number;
  x: number;
  y: number;
  radius: number;
  ttl: number;
  maxTtl: number;
  source: NoiseSource;
}

export interface DecoyEntity {
  id: number;
  x: number;
  y: number;
  ttl: number;
  nextPingIn: number;
}

export interface DoorState {
  x: number;
  y: number;
  tier: 1 | 2;
  unlocked: boolean;
  openProgress: number;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingAngle: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  battery: number;
  maxBattery: number;
  flashlightOn: boolean;
  crouching: boolean;
  sprinting: boolean;
  hidingLockerId: string | null;
  invulnerableTimer: number;
  hasKey1: boolean;
  hasKey2: boolean;
  empCharges: number;
  decoyCharges: number;
  overrideProgress: number; // 0..1
  overrideComplete: boolean;
  checkpointReached: boolean;
  stepTimer: number;
}

export interface PlayerInput {
  moveX: number;
  moveY: number;
  sprint: boolean;
  crouch: boolean;
  interactPressed: boolean;
  decoyPressed: boolean;
  empPressed: boolean;
  flashlightTogglePressed: boolean;
  aimAngle?: number;
}

export interface InteractionPrompt {
  kind: 'door' | 'locker' | 'terminal' | 'checkpoint' | 'exit';
  label: string;
  locked?: boolean;
  progress?: number;
}

export type SimEvent =
  | { type: 'ITEM_PICKED'; kind: ItemKind; x: number; y: number }
  | { type: 'DOOR_UNLOCKED'; tier: 1 | 2; x: number; y: number }
  | { type: 'DOOR_DENIED'; tier: 1 | 2; x: number; y: number }
  | { type: 'LOCKER_TOGGLED'; hidden: boolean; lockerId: string }
  | { type: 'TERMINAL_PROGRESS'; progress: number; complete: boolean }
  | { type: 'CHECKPOINT_SAVED'; x: number; y: number }
  | { type: 'DECOY_THROWN'; x: number; y: number }
  | { type: 'EMP_TRIGGERED'; x: number; y: number; radius: number }
  | { type: 'NOISE_EMITTED'; event: NoiseEvent }
  | { type: 'PLAYER_HIT'; remainingHp: number; x: number; y: number }
  | { type: 'FLASHLIGHT_TOGGLED'; on: boolean }
  | { type: 'ESCAPE_VICTORY'; route: 'main' | 'alternate' }
  | { type: 'CAPTURED_DEFEAT' };
