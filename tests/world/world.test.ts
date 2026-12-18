import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/world/rng';
import { generateLevel, verifyLevelSolvable } from '../../src/world/generator';
import { findPath, hasLineOfSight } from '../../src/world/pathfinding';
import { MapSize, TileType } from '../../src/world/types';

describe('seeded RNG', () => {
  it('produces identical sequences for the same seed', () => {
    const a = createRng(424242);
    const b = createRng(424242);
    const seqA = Array.from({ length: 12 }, () => a.next());
    const seqB = Array.from({ length: 12 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });
});

describe('procedural level generator', () => {
  const sizes: MapSize[] = ['compact', 'standard', 'complex'];

  it('generates solvable, connected levels with valid keycard order across 30 seeds', () => {
    for (const size of sizes) {
      for (let i = 0; i < 10; i++) {
        const seed = 1000 + i * 137 + size.length * 19;
        const level = generateLevel(size, seed);
        const check = verifyLevelSolvable(level);
        expect(check.ok, `seed=${seed} size=${size} failed: ${check.reason}`).toBe(true);
        expect(level.rooms.length).toBeGreaterThanOrEqual(5);
        expect(level.lockers.length).toBeGreaterThanOrEqual(3);
        expect(level.items.some((it) => it.kind === 'KEYCARD_1')).toBe(true);
        expect(level.items.some((it) => it.kind === 'KEYCARD_2')).toBe(true);

        const dist =
          Math.abs(level.playerSpawn.x - level.wardenSpawn.x) +
          Math.abs(level.playerSpawn.y - level.wardenSpawn.y);
        expect(dist).toBeGreaterThanOrEqual(10);
      }
    }
  });

  it('is deterministic for a given size and seed', () => {
    const a = generateLevel('standard', 777);
    const b = generateLevel('standard', 777);
    expect(a.grid).toEqual(b.grid);
    expect(a.items).toEqual(b.items);
    expect(a.playerSpawn).toEqual(b.playerSpawn);
    expect(a.wardenSpawn).toEqual(b.wardenSpawn);
  });

  it('creates loop paths (more walkable neighbors / cycles than a pure tree)', () => {
    const level = generateLevel('standard', 2026);
    const visited = new Set<string>();
    const stack: Array<{ x: number; y: number; px: number; py: number }> = [
      { x: level.playerSpawn.x, y: level.playerSpawn.y, px: -1, py: -1 }
    ];
    let backEdges = 0;
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1]
    ];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      const k = `${cur.x},${cur.y}`;
      if (visited.has(k)) continue;
      visited.add(k);
      for (const [dx, dy] of dirs) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (nx < 0 || ny < 0 || nx >= level.width || ny >= level.height) continue;
        if (level.grid[ny][nx] === TileType.WALL) continue;
        if (nx === cur.px && ny === cur.py) continue;
        if (visited.has(`${nx},${ny}`)) {
          backEdges++;
        } else {
          stack.push({ x: nx, y: ny, px: cur.x, py: cur.y });
        }
      }
    }
    expect(backEdges).toBeGreaterThanOrEqual(2);
  });
});

describe('pathfinding and line of sight', () => {
  it('finds valid shortest path between player and exit when doors are unlocked', () => {
    const level = generateLevel('compact', 555);
    const path = findPath(level, level.playerSpawn, level.mainExit, {
      tier1Unlocked: true,
      tier2Unlocked: true
    });
    expect(path.length).toBeGreaterThan(2);
    expect(path[0]).toEqual(level.playerSpawn);
    expect(path[path.length - 1]).toEqual(level.mainExit);
  });

  it('blocks line of sight across solid walls', () => {
    const grid = [
      [TileType.WALL, TileType.WALL, TileType.WALL, TileType.WALL, TileType.WALL],
      [TileType.WALL, TileType.FLOOR, TileType.WALL, TileType.FLOOR, TileType.WALL],
      [TileType.WALL, TileType.FLOOR, TileType.FLOOR, TileType.FLOOR, TileType.WALL],
      [TileType.WALL, TileType.WALL, TileType.WALL, TileType.WALL, TileType.WALL]
    ];
    expect(hasLineOfSight(grid, 1.5, 1.5, 3.5, 1.5)).toBe(false);
    expect(hasLineOfSight(grid, 1.5, 2.5, 3.5, 2.5)).toBe(true);
  });
});
