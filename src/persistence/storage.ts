import {
  ALL_CONTEXTS,
  ALL_TACTICS,
  createDefaultMemory,
  HEATMAP_SIZE
} from '../ai/learner';
import { PersistentAIMemory } from '../ai/types';
import { Difficulty } from '../sim/types';
import { MapSize } from '../world/types';

export interface MemoryStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface GameSettings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  ambienceVolume: number;
  uiVolume: number;
  shakeStrength: number;
  reduceFlashing: boolean;
  difficulty: Difficulty;
  mapSize: MapSize;
}

export interface SavedRunCheckpoint {
  seed: number;
  mapSize: MapSize;
  difficulty: Difficulty;
  elapsedTime: number;
  playerX: number;
  playerY: number;
  hp: number;
  battery: number;
  flashlightOn?: boolean;
  hasKey1: boolean;
  hasKey2: boolean;
  overrideProgress: number;
  overrideComplete: boolean;
  empCharges: number;
  decoyCharges: number;
  collectedItemIds: string[];
  unlockedDoorKeys: string[];
}

const AI_MEMORY_KEY = 'tle_ai_memory_v1';
const SETTINGS_KEY = 'tle_settings_v1';
const CHECKPOINT_KEY = 'tle_checkpoint_v1';

function getDefaultAdapter(): MemoryStorageAdapter | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function sanitizeAIMemory(raw: unknown): PersistentAIMemory {
  const base = createDefaultMemory();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<PersistentAIMemory>;
  if (obj.version !== 1) return base;

  base.matchesPlayed = finiteNonNeg(obj.matchesPlayed, 0);
  base.wins = finiteNonNeg(obj.wins, 0);
  base.losses = finiteNonNeg(obj.losses, 0);
  base.lockerUsageEma = finiteRange(obj.lockerUsageEma, 0, 1, 0);
  base.sprintRatioEma = finiteRange(obj.sprintRatioEma, 0, 1, 0);
  base.crouchRatioEma = finiteRange(obj.crouchRatioEma, 0, 1, 0);
  base.decoyFallRateEma = finiteRange(obj.decoyFallRateEma, 0, 1, 0);
  base.hesitationRateEma = finiteRange(obj.hesitationRateEma, 0, 1, 0);
  base.mainExitCount = finiteNonNeg(obj.mainExitCount, 0);
  base.altExitCount = finiteNonNeg(obj.altExitCount, 0);

  if (Array.isArray(obj.heatmap) && obj.heatmap.length === HEATMAP_SIZE * HEATMAP_SIZE) {
    base.heatmap = obj.heatmap.map((v) => finiteNonNeg(v, 0));
  }

  if (obj.qTable && typeof obj.qTable === 'object') {
    for (const ctx of ALL_CONTEXTS) {
      const row = obj.qTable[ctx];
      if (!row || typeof row !== 'object') continue;
      for (const tactic of ALL_TACTICS) {
        if (typeof row[tactic] === 'number' && Number.isFinite(row[tactic])) {
          base.qTable[ctx][tactic] = row[tactic];
        }
      }
    }
  }

  if (obj.transitions && typeof obj.transitions === 'object') {
    for (const [fromKey, dests] of Object.entries(obj.transitions)) {
      if (!dests || typeof dests !== 'object') continue;
      const cleanDests: Record<string, number> = {};
      for (const [toKey, val] of Object.entries(dests)) {
        if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
          cleanDests[toKey] = val;
        }
      }
      if (Object.keys(cleanDests).length > 0) {
        base.transitions[fromKey] = cleanDests;
      }
    }
  }

  if (Array.isArray(obj.matchHistory)) {
    base.matchHistory = obj.matchHistory.slice(-25);
  }

  return base;
}

export function loadAIMemory(adapter = getDefaultAdapter()): PersistentAIMemory {
  if (!adapter) return createDefaultMemory();
  try {
    const raw = adapter.getItem(AI_MEMORY_KEY);
    if (!raw) return createDefaultMemory();
    return sanitizeAIMemory(JSON.parse(raw));
  } catch {
    return createDefaultMemory();
  }
}

export function saveAIMemory(
  memory: PersistentAIMemory,
  adapter = getDefaultAdapter()
): void {
  if (!adapter) return;
  try {
    adapter.setItem(AI_MEMORY_KEY, JSON.stringify(memory));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function resetAIMemory(adapter = getDefaultAdapter()): PersistentAIMemory {
  const fresh = createDefaultMemory();
  if (adapter) {
    adapter.removeItem(AI_MEMORY_KEY);
  }
  return fresh;
}

export function exportAIMemoryJson(memory: PersistentAIMemory): string {
  return JSON.stringify(memory, null, 2);
}

export function importAIMemoryJson(
  jsonText: string,
  adapter = getDefaultAdapter()
): { ok: boolean; memory: PersistentAIMemory; error?: string } {
  try {
    const parsed = JSON.parse(jsonText);
    const sanitized = sanitizeAIMemory(parsed);
    saveAIMemory(sanitized, adapter);
    return { ok: true, memory: sanitized };
  } catch (err) {
    return {
      ok: false,
      memory: loadAIMemory(adapter),
      error: err instanceof Error ? err.message : 'Invalid JSON'
    };
  }
}

export function defaultSettings(): GameSettings {
  return {
    masterVolume: 0.8,
    musicVolume: 0.65,
    sfxVolume: 0.85,
    ambienceVolume: 0.7,
    uiVolume: 0.75,
    shakeStrength: 1.0,
    reduceFlashing: false,
    difficulty: 'operative',
    mapSize: 'standard'
  };
}

export function loadSettings(adapter = getDefaultAdapter()): GameSettings {
  const def = defaultSettings();
  if (!adapter) return def;
  try {
    const raw = adapter.getItem(SETTINGS_KEY);
    if (!raw) return def;
    const obj = JSON.parse(raw) as Partial<GameSettings>;
    return {
      masterVolume: finiteRange(obj.masterVolume, 0, 1, def.masterVolume),
      musicVolume: finiteRange(obj.musicVolume, 0, 1, def.musicVolume),
      sfxVolume: finiteRange(obj.sfxVolume, 0, 1, def.sfxVolume),
      ambienceVolume: finiteRange(obj.ambienceVolume, 0, 1, def.ambienceVolume),
      uiVolume: finiteRange(obj.uiVolume, 0, 1, def.uiVolume),
      shakeStrength: finiteRange(obj.shakeStrength, 0, 1, def.shakeStrength),
      reduceFlashing: Boolean(obj.reduceFlashing),
      difficulty:
        obj.difficulty === 'recruit' ||
        obj.difficulty === 'operative' ||
        obj.difficulty === 'nightmare'
          ? obj.difficulty
          : def.difficulty,
      mapSize:
        obj.mapSize === 'compact' ||
        obj.mapSize === 'standard' ||
        obj.mapSize === 'complex'
          ? obj.mapSize
          : def.mapSize
    };
  } catch {
    return def;
  }
}

export function saveSettings(
  settings: GameSettings,
  adapter = getDefaultAdapter()
): void {
  if (!adapter) return;
  try {
    adapter.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function saveCheckpoint(
  cp: SavedRunCheckpoint,
  adapter = getDefaultAdapter()
): void {
  if (!adapter) return;
  try {
    adapter.setItem(CHECKPOINT_KEY, JSON.stringify(cp));
  } catch {
    // ignore
  }
}

export function loadCheckpoint(
  adapter = getDefaultAdapter()
): SavedRunCheckpoint | null {
  if (!adapter) return null;
  try {
    const raw = adapter.getItem(CHECKPOINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedRunCheckpoint;
    if (typeof parsed.seed !== 'number' || typeof parsed.playerX !== 'number') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearCheckpoint(adapter = getDefaultAdapter()): void {
  if (adapter) adapter.removeItem(CHECKPOINT_KEY);
}

function finiteNonNeg(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : fallback;
}

function finiteRange(
  val: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  return typeof val === 'number' && Number.isFinite(val)
    ? Math.min(max, Math.max(min, val))
    : fallback;
}
