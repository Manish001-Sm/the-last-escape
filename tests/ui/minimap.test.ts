import { describe, expect, it } from 'vitest';
import { createDefaultMemory } from '../../src/ai/learner';
import { WardenAgent } from '../../src/ai/warden';
import { GameSimulation } from '../../src/sim/engine';
import { buildMinimapSnapshot, MINIMAP_COLORS } from '../../src/ui/minimapModel';
import { generateLevel } from '../../src/world/generator';

describe('minimap marker model', () => {
  it('displays exact colors and aligned world coordinates for player, keycards, and hiding spots', () => {
    const level = generateLevel('standard', 2026);
    const sim = new GameSimulation(level, 'operative');
    const mem = createDefaultMemory();
    const warden = new WardenAgent(level, 'operative', mem, 2026);

    const snap = buildMinimapSnapshot(sim, warden);

    expect(MINIMAP_COLORS.player).toBe('#3b82f6');
    expect(MINIMAP_COLORS.keycard).toBe('#22c55e');
    expect(MINIMAP_COLORS.hidingSpot).toBe('#d946ef');

    expect(snap.player.x).toBeCloseTo(sim.player.x, 5);
    expect(snap.player.y).toBeCloseTo(sim.player.y, 5);

    // All uncollected keycards (Alpha & Beta) present at exact tile centers
    expect(snap.keycards.length).toBe(2);
    for (const k of snap.keycards) {
      const worldKey = level.items.find((it) => it.id === k.id)!;
      expect(k.x).toBeCloseTo(worldKey.x + 0.5, 5);
      expect(k.y).toBeCloseTo(worldKey.y + 0.5, 5);
    }

    // All hiding spots present at exact tile centers
    expect(snap.hidingSpots.length).toBe(level.lockers.length);
    for (const h of snap.hidingSpots) {
      const locker = level.lockers.find((l) => l.id === h.id)!;
      expect(h.x).toBeCloseTo(locker.x + 0.5, 5);
      expect(h.y).toBeCloseTo(locker.y + 0.5, 5);
    }
  });

  it('updates player position immediately and removes collected keycard markers while keeping hiding spots', () => {
    const level = generateLevel('compact', 404);
    const sim = new GameSimulation(level, 'operative');
    const mem = createDefaultMemory();
    const warden = new WardenAgent(level, 'operative', mem, 404);

    const key1 = level.items.find((i) => i.kind === 'KEYCARD_1')!;
    sim.player.x = key1.x + 0.5;
    sim.player.y = key1.y + 0.5;
    sim.step(1 / 60, {
      moveX: 0,
      moveY: 0,
      sprint: false,
      crouch: false,
      interactPressed: false,
      decoyPressed: false,
      empPressed: false,
      flashlightTogglePressed: false
    });

    const snap = buildMinimapSnapshot(sim, warden);
    expect(snap.player.x).toBeCloseTo(key1.x + 0.5, 5);
    expect(snap.keycards.some((k) => k.id === key1.id)).toBe(false);
    expect(snap.keycards.length).toBe(1);
    expect(snap.hidingSpots.length).toBe(level.lockers.length);
  });
});
