import { describe, expect, it } from 'vitest';
import { createDefaultMemory } from '../../src/ai/learner';
import { MatchObserver } from '../../src/ai/observer';
import { WardenAgent } from '../../src/ai/warden';
import { moveBodyWithCollision, resolveCircleGridCollision } from '../../src/sim/collision';
import { GameSimulation, PLAYER_RADIUS } from '../../src/sim/engine';
import { PlayerInput } from '../../src/sim/types';
import { generateLevel, verifyLevelSolvable } from '../../src/world/generator';
import { MapSize, TileType } from '../../src/world/types';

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

function findStandableAdjacent(level: ReturnType<typeof generateLevel>, tx: number, ty: number) {
  const dirs = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0]
  ];
  for (const [dx, dy] of dirs) {
    const nx = tx + dx;
    const ny = ty + dy;
    const tile = level.grid[ny]?.[nx];
    if (tile === TileType.FLOOR || tile === TileType.CHECKPOINT || tile === TileType.TERMINAL) {
      return { x: nx + 0.5, y: ny + 0.5 };
    }
  }
  return { x: level.playerSpawn.x + 0.5, y: level.playerSpawn.y + 0.5 };
}

describe('flashlight state preservation', () => {
  it('preserves flashlight ON state when entering and exiting a locker', () => {
    const level = generateLevel('compact', 303);
    const sim = new GameSimulation(level, 'operative');
    const locker = level.lockers[0];
    const adj = findStandableAdjacent(level, locker.x, locker.y);
    sim.player.x = adj.x;
    sim.player.y = adj.y;
    sim.player.flashlightOn = true;

    // Enter locker
    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.player.hidingLockerId).toBe(locker.id);
    expect(sim.player.flashlightOn).toBe(true);

    // Wait inside locker for 10 seconds (even if previously low battery)
    sim.player.battery = 1;
    for (let i = 0; i < 600; i++) {
      sim.step(1 / 60, emptyInput());
    }
    expect(sim.player.flashlightOn).toBe(true);

    // Exit locker
    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.player.hidingLockerId).toBeNull();
    expect(sim.player.flashlightOn).toBe(true);
  });

  it('preserves flashlight OFF state when entering and exiting a locker or interacting', () => {
    const level = generateLevel('compact', 303);
    const sim = new GameSimulation(level, 'operative');
    const locker = level.lockers[0];
    const adj = findStandableAdjacent(level, locker.x, locker.y);
    sim.player.x = adj.x;
    sim.player.y = adj.y;

    // Explicitly toggle OFF
    sim.step(1 / 60, { ...emptyInput(), flashlightTogglePressed: true });
    expect(sim.player.flashlightOn).toBe(false);

    // Enter and exit locker
    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.player.hidingLockerId).toBe(locker.id);
    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.player.hidingLockerId).toBeNull();
    expect(sim.player.flashlightOn).toBe(false);

    // Interact with checkpoint
    const cpAdj = findStandableAdjacent(level, level.checkpointNode.x, level.checkpointNode.y);
    sim.player.x = cpAdj.x;
    sim.player.y = cpAdj.y;
    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.player.flashlightOn).toBe(false);
  });

  it('preserves flashlight ON state if flushed out of a locker by Warden damage', () => {
    const level = generateLevel('compact', 303);
    const sim = new GameSimulation(level, 'operative');
    const locker = level.lockers[0];
    const adj = findStandableAdjacent(level, locker.x, locker.y);
    sim.player.x = adj.x;
    sim.player.y = adj.y;
    sim.player.flashlightOn = true;

    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.player.hidingLockerId).toBe(locker.id);

    sim.applyDamageToPlayer(1, adj.x + 1, adj.y);
    expect(sim.player.hidingLockerId).toBeNull();
    expect(sim.player.flashlightOn).toBe(true);
  });
});

describe('collision and knockback safety invariants', () => {
  it('never pushes player through a 1-tile perimeter or interior wall under large knockback', () => {
    // 5x5 grid with 1-tile border wall and 1-tile interior wall at x=2
    const grid: TileType[][] = [
      [TileType.WALL, TileType.WALL, TileType.WALL, TileType.WALL, TileType.WALL],
      [TileType.WALL, TileType.FLOOR, TileType.WALL, TileType.FLOOR, TileType.WALL],
      [TileType.WALL, TileType.FLOOR, TileType.WALL, TileType.FLOOR, TileType.WALL],
      [TileType.WALL, TileType.FLOOR, TileType.FLOOR, TileType.FLOOR, TileType.WALL],
      [TileType.WALL, TileType.WALL, TileType.WALL, TileType.WALL, TileType.WALL]
    ];
    const level = generateLevel('compact', 111);
    const customLevel = {
      ...level,
      width: 5,
      height: 5,
      grid
    };

    // Attempt large displacement straight across the 1-tile wall at x=2 from (1.7, 1.5) -> +1.5 tiles
    const moved = moveBodyWithCollision(
      customLevel,
      1.7,
      1.5,
      1.5,
      0,
      PLAYER_RADIUS,
      new Set()
    );
    expect(moved.x).toBeLessThan(2.0);
    expect(moved.x).toBeGreaterThanOrEqual(1.0 + PLAYER_RADIUS - 1e-5);

    // Attempt large displacement straight through left outer boundary wall (x=0)
    const boundary = moveBodyWithCollision(
      customLevel,
      1.3,
      1.5,
      -2.2,
      -1.8,
      PLAYER_RADIUS,
      new Set()
    );
    expect(boundary.x).toBeGreaterThanOrEqual(1.0 + PLAYER_RADIUS - 1e-5);
    expect(boundary.y).toBeGreaterThanOrEqual(1.0 + PLAYER_RADIUS - 1e-5);
  });

  it('keeps player inside walkable maze tiles when Warden attacks near walls from all 8 directions', () => {
    const level = generateLevel('compact', 505);
    const sim = new GameSimulation(level, 'operative');

    // Find a floor tile adjacent to a wall
    let wallAdj: { x: number; y: number } | null = null;
    for (let y = 1; y < level.height - 1 && !wallAdj; y++) {
      for (let x = 1; x < level.width - 1 && !wallAdj; x++) {
        if (
          level.grid[y][x] === TileType.FLOOR &&
          (level.grid[y][x - 1] === TileType.WALL || level.grid[y - 1][x] === TileType.WALL)
        ) {
          wallAdj = { x: x + 0.35, y: y + 0.35 };
        }
      }
    }
    expect(wallAdj).not.toBeNull();

    for (let angleIdx = 0; angleIdx < 8; angleIdx++) {
      const ang = (angleIdx * Math.PI) / 4;
      sim.player.x = wallAdj!.x;
      sim.player.y = wallAdj!.y;
      sim.player.hp = 2;
      sim.player.invulnerableTimer = 0;
      sim.status = 'playing';

      sim.applyDamageToPlayer(1, sim.player.x + Math.cos(ang) * 0.4, sim.player.y + Math.sin(ang) * 0.4);

      const gx = Math.floor(sim.player.x);
      const gy = Math.floor(sim.player.y);
      expect(gx).toBeGreaterThanOrEqual(1);
      expect(gy).toBeGreaterThanOrEqual(1);
      expect(gx).toBeLessThan(level.width - 1);
      expect(gy).toBeLessThan(level.height - 1);
      expect(level.grid[gy][gx]).not.toBe(TileType.WALL);
      expect(level.grid[gy][gx]).not.toBe(TileType.PILLAR);
      expect(level.grid[gy][gx]).not.toBe(TileType.LOCKER);

      // Verify circle center didn't clip into adjacent solid tiles
      const check = resolveCircleGridCollision(
        level,
        sim.player.x,
        sim.player.y,
        PLAYER_RADIUS,
        sim.unlockedDoorKeys
      );
      expect(Math.hypot(check.x - sim.player.x, check.y - sim.player.y)).toBeLessThan(0.01);
    }
  });

  it('keeps Warden inside maze bounds and out of solid walls over prolonged navigation', () => {
    const level = generateLevel('compact', 707);
    const sim = new GameSimulation(level, 'operative');
    const mem = createDefaultMemory();
    const warden = new WardenAgent(level, 'operative', mem, 707);
    const observer = new MatchObserver(mem);

    for (let i = 0; i < 600; i++) {
      warden.step(1 / 30, sim, observer);
      const gx = Math.floor(warden.x);
      const gy = Math.floor(warden.y);
      expect(gx).toBeGreaterThanOrEqual(1);
      expect(gy).toBeGreaterThanOrEqual(1);
      expect(gx).toBeLessThan(level.width - 1);
      expect(gy).toBeLessThan(level.height - 1);
      expect(level.grid[gy][gx]).not.toBe(TileType.WALL);
      expect(level.grid[gy][gx]).not.toBe(TileType.PILLAR);
    }
  });
});

describe('keycards, alternate terminal route & maze solvability', () => {
  it('completes alternate escape via Override Terminal without collecting any keycards', () => {
    const level = generateLevel('compact', 606);
    const sim = new GameSimulation(level, 'operative');
    const termAdj = findStandableAdjacent(level, level.overrideTerminal.x, level.overrideTerminal.y);
    sim.player.x = termAdj.x;
    sim.player.y = termAdj.y;

    // Hack twice (50% -> 100%)
    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.player.overrideProgress).toBeCloseTo(0.5);
    expect(sim.player.overrideComplete).toBe(false);

    sim.step(1 / 60, { ...emptyInput(), interactPressed: true });
    expect(sim.player.overrideComplete).toBe(true);
    expect(sim.player.hasKey1).toBe(false);
    expect(sim.player.hasKey2).toBe(false);

    // Step onto alternate exit
    sim.player.x = level.altExit.x + 0.5;
    sim.player.y = level.altExit.y + 0.5;
    sim.step(1 / 60, emptyInput());
    expect(sim.status).toBe('victory');
    expect(sim.escapeRouteUsed).toBe('alternate');
  });

  it('guarantees both routes are properly gated and solvable across 45 seeds', () => {
    const sizes: MapSize[] = ['compact', 'standard', 'complex'];
    for (const size of sizes) {
      for (let i = 0; i < 15; i++) {
        const seed = 5000 + i * 313 + size.length * 41;
        const level = generateLevel(size, seed);
        const res = verifyLevelSolvable(level);
        expect(res.ok, `seed=${seed} size=${size}: ${res.reason}`).toBe(true);

        // Also test full keycard door-unlock + main exit escape in simulation
        const sim = new GameSimulation(level, 'operative');
        const k1 = level.items.find((it) => it.kind === 'KEYCARD_1')!;
        const k2 = level.items.find((it) => it.kind === 'KEYCARD_2')!;

        sim.player.x = k1.x + 0.5;
        sim.player.y = k1.y + 0.5;
        sim.step(1 / 60, emptyInput());
        expect(sim.player.hasKey1).toBe(true);

        sim.player.x = k2.x + 0.5;
        sim.player.y = k2.y + 0.5;
        sim.step(1 / 60, emptyInput());
        expect(sim.player.hasKey2).toBe(true);

        sim.player.x = level.mainExit.x + 0.5;
        sim.player.y = level.mainExit.y + 0.5;
        sim.step(1 / 60, emptyInput());
        expect(sim.status).toBe('victory');
        expect(sim.escapeRouteUsed).toBe('main');
      }
    }
  });
});
