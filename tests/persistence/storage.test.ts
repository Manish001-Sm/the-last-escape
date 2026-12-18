import { describe, expect, it } from 'vitest';
import { createDefaultMemory } from '../../src/ai/learner';
import {
  MemoryStorageAdapter,
  loadAIMemory,
  saveAIMemory,
  resetAIMemory,
  exportAIMemoryJson,
  importAIMemoryJson
} from '../../src/persistence/storage';

function makeMapAdapter(): MemoryStorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    }
  };
}

describe('persistent AI memory storage', () => {
  it('recovers cleanly from corrupted JSON in storage', () => {
    const adapter = makeMapAdapter();
    adapter.setItem('tle_ai_memory_v1', '{broken-json: [NaN');
    const mem = loadAIMemory(adapter);
    expect(mem.version).toBe(1);
    expect(mem.matchesPlayed).toBe(0);
  });

  it('persists, exports, imports, and resets AI memory', () => {
    const adapter = makeMapAdapter();
    const mem = createDefaultMemory();
    mem.matchesPlayed = 3;
    mem.wins = 2;
    mem.lockerUsageEma = 0.42;
    saveAIMemory(mem, adapter);

    const loaded = loadAIMemory(adapter);
    expect(loaded.matchesPlayed).toBe(3);
    expect(loaded.wins).toBe(2);
    expect(loaded.lockerUsageEma).toBeCloseTo(0.42, 4);

    const exported = exportAIMemoryJson(loaded);
    resetAIMemory(adapter);
    expect(loadAIMemory(adapter).matchesPlayed).toBe(0);

    const imported = importAIMemoryJson(exported, adapter);
    expect(imported.ok).toBe(true);
    expect(loadAIMemory(adapter).matchesPlayed).toBe(3);
  });
});
