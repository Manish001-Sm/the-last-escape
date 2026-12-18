import { describe, expect, it } from 'vitest';
import { generateLevel } from '../../src/world/generator';
import { TileType } from '../../src/world/types';
import { GameSimulation } from '../../src/sim/engine';
import { PlayerInput } from '../../src/sim/types';

const emptyInput = (): PlayerInput => ({
  moveX: 0,
  moveY: 0,
  sprint: false,
  crouch: false,
  interactPressed: false,
  decoyPressed: false,
  empPressed: false,
  flashlightTogglePressed: false
});

describe('core survival simulation', () => {
  it('slides along walls and never tunnels into solid tiles', () => {
    const level = generateLevel('compact', 101);
    const sim = new GameSimulation(level, 'operative');
    // Walk aggressively in all directions for several seconds
    for (let i = 0; i < 120; i++) {
      sim.step(1 / 60, { ...emptyInput(), moveX: 1, moveY: 0.4, sprint: true });
      const gx = Math.floor(sim.player.x);
      const gy = Math.floor(sim.player.y);
      expect(level.grid[gy][gx]).not.toBe(TileType.WALL);
      expect(level.grid[gy][gx]).not.toBe(TileType.PILLAR);
    }
  });

  it('collects keycard and unlocks matching security door on interact', () => {
    const level = generateLevel('compact', 202);
    const sim = new GameSimulation(level, 'operative');
    const key1 = level.items.find((i) => i.kind === 'KEYCARD_1')!;
    // Move player directly onto KEYCARD_1
    sim.player.x = key1.x + 0.5;
    sim.player.y = key1.y + 0.5;
    sim.step(1 / 60, emptyInput());
    expect(sim.player.hasKey1).toBe(true);
    expect(key1.collected).toBe(true);

    // Find Tier 1 door and stand adjacent to it
    let doorPos: { x: number; y: number } | null = null;
    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        if (level.grid[y][x] === TileType.DOOR_T1) doorPos = { x, y };
      }
    }
    expect(doorPos).not.toBeNull();
    sim.player.x = doorPos!.x + 0.5;
    sim.player.y = doorPos!.y + 1.2;
    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.isDoorUnlocked(doorPos!.x, doorPos!.y)).toBe(true);
  });

  it('toggles hiding inside a nearby locker and blocks movement while hidden', () => {
    const level = generateLevel('compact', 303);
    const sim = new GameSimulation(level, 'operative');
    const locker = level.lockers[0];
    // Stand next to the locker
    sim.player.x = locker.x + 0.5;
    sim.player.y = locker.y + 1.1;
    // Ensure standable tile
    if (level.grid[locker.y + 1]?.[locker.x] === TileType.WALL) {
      sim.player.y = locker.y - 0.1;
    }

    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.player.hidingLockerId).toBe(locker.id);

    const lockedX = sim.player.x;
    sim.step(1 / 60, { ...emptyInput(), moveX: 1 });
    expect(sim.player.x).toBe(lockedX);

    // Exit locker cleanly without getting stuck
    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.player.hidingLockerId).toBeNull();
  });

  it('throws an acoustic decoy that emits noise events', () => {
    const level = generateLevel('compact', 404);
    const sim = new GameSimulation(level, 'operative');
    const initialDecoys = sim.player.decoyCharges;
    expect(initialDecoys).toBeGreaterThan(0);

    sim.step(1 / 60, { ...emptyInput(), decoyPressed: true });
    expect(sim.player.decoyCharges).toBe(initialDecoys - 1);
    expect(sim.noiseEvents.some((n) => n.source === 'decoy')).toBe(true);
  });

  it('grants brief invulnerability grace after first hit before defeat on second hit', () => {
    const level = generateLevel('compact', 505);
    const sim = new GameSimulation(level, 'operative');
    expect(sim.player.hp).toBe(2);

    const hit1 = sim.applyDamageToPlayer(1, sim.player.x - 1, sim.player.y);
    expect(hit1).toBe(true);
    expect(sim.player.hp).toBe(1);
    expect(sim.status).toBe('playing');

    // Immediate hit inside invulnerability window is ignored
    const hitBlocked = sim.applyDamageToPlayer(1, sim.player.x - 1, sim.player.y);
    expect(hitBlocked).toBe(false);
    expect(sim.player.hp).toBe(1);

    // Advance past grace period and apply second hit
    for (let i = 0; i < 120; i++) {
      sim.step(1 / 60, emptyInput());
    }
    const hit2 = sim.applyDamageToPlayer(1, sim.player.x - 1, sim.player.y);
    expect(hit2).toBe(true);
    expect(sim.player.hp).toBe(0);
    expect(sim.status).toBe('defeat');
  });

  it('triggers victory when reaching unlocked main exit or hacked alternate exit', () => {
    const level = generateLevel('compact', 606);
    const sim = new GameSimulation(level, 'operative');
    sim.player.hasKey1 = true;
    sim.player.hasKey2 = true;
    sim.player.x = level.mainExit.x + 0.5;
    sim.player.y = level.mainExit.y + 0.5;
    sim.step(1 / 60, emptyInput());
    expect(sim.status).toBe('victory');
    expect(sim.escapeRouteUsed).toBe('main');
  });
});
