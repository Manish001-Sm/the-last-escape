export type MapSize = 'compact' | 'standard' | 'complex';

export enum TileType {
  WALL = 0,
  FLOOR = 1,
  DOOR_T1 = 2,
  DOOR_T2 = 3,
  EXIT_MAIN = 4,
  EXIT_ALT = 5,
  LOCKER = 6,
  TERMINAL = 7,
  CHECKPOINT = 8,
  PILLAR = 9
}

export interface GridPoint {
  x: number;
  y: number;
}

export type RoomKind =
  | 'spawn'
  | 'security'
  | 'exit_main'
  | 'exit_alt'
  | 'power'
  | 'storage'
  | 'medbay'
  | 'corridor_hub';

export interface Room {
  id: number;
  name: string;
  kind: RoomKind;
  x: number;
  y: number;
  w: number;
  h: number;
  center: GridPoint;
}

export type ItemKind =
  | 'KEYCARD_1'
  | 'KEYCARD_2'
  | 'EMP'
  | 'DECOY'
  | 'BATTERY'
  | 'MEDKIT';

export interface WorldItem {
  id: string;
  kind: ItemKind;
  x: number;
  y: number;
  collected: boolean;
}

export interface LockerSpot {
  id: string;
  x: number;
  y: number;
  sectorId: number;
}

export interface LevelData {
  seed: number;
  size: MapSize;
  width: number;
  height: number;
  grid: TileType[][];
  /** Maps every walkable tile to a room id (>=0) or corridor region id */
  sectorGrid: number[][];
  rooms: Room[];
  items: WorldItem[];
  lockers: LockerSpot[];
  junctions: GridPoint[];
  playerSpawn: GridPoint;
  wardenSpawn: GridPoint;
  mainExit: GridPoint;
  altExit: GridPoint;
  overrideTerminal: GridPoint;
  checkpointNode: GridPoint;
}

export interface PathOptions {
  tier1Unlocked?: boolean;
  tier2Unlocked?: boolean;
  /** Specific door coordinates ("x,y") currently unlocked in the active simulation */
  unlockedDoors?: Set<string>;
  /** AI can pass through closed doors if unlocked or open, or treat locked doors as impassable */
  allowLockedDoors?: boolean;
  avoidTiles?: Set<string>;
}
