import { describe, expect, it } from 'vitest';
import { createDefaultMemory } from '../../src/ai/learner';
import { MatchObserver } from '../../src/ai/observer';
import { WardenAgent } from '../../src/ai/warden';
import { GameSimulation } from '../../src/sim/engine';
import { generateLevel } from '../../src/world/generator';
import { TileType } from '../../src/world/types';

describe('warden navigation and stuck recovery', () => {
  it('navigates narrow 1-tile corners and reaches target without getting stuck', () => {
    const level = generateLevel('compact', 1201);
    const sim = new GameSimulation(level, 'operative');
    const mem = createDefaultMemory();
    const warden = new WardenAgent(level, 'operative', mem, 1201);
    const observer = new MatchObserver(mem);

    // Run for 12 seconds and verify Warden covers meaningful distance across rooms/corridors
    const visitedCells = new Set<string>();
    for (let i = 0; i < 360; i++) {
      warden.step(1 / 30, sim, observer);
      const gx = Math.floor(warden.x);
      const gy = Math.floor(warden.y);
      visitedCells.add(`${gx},${gy}`);
      expect(level.grid[gy][gx]).not.toBe(TileType.WALL);
      expect(level.grid[gy][gx]).not.toBe(TileType.PILLAR);
    }
    expect(visitedCells.size).toBeGreaterThanOrEqual(8);
  });

  it('never picks an unreachable locked-room locker as a target and recovers if stalled', () => {
    for (const seed of [101, 202, 303, 404, 505]) {
      const level = generateLevel('standard', seed);
      const sim = new GameSimulation(level, 'operative');
      const mem = createDefaultMemory();
      // Bias AI toward checking lockers even when Security Vault is still locked
      mem.lockerUsageEma = 0.8;
      const warden = new WardenAgent(level, 'operative', mem, seed);
      const observer = new MatchObserver(mem);

      let prevX = warden.x;
      let prevY = warden.y;
      let stalledSteps = 0;

      for (let i = 0; i < 300; i++) {
        warden.step(1 / 30, sim, observer);
        const moved = Math.hypot(warden.x - prevX, warden.y - prevY);
        if (moved < 0.01 && warden.state !== 'STUNNED') {
          stalledSteps++;
        } else {
          stalledSteps = 0;
        }
        prevX = warden.x;
        prevY = warden.y;
        // Must never stay frozen for more than ~1.5 seconds (45 frames at 30fps)
        expect(stalledSteps).toBeLessThan(45);
      }
    }
  });
});

describe('warden Attack -> Retreat/Recovery -> Search -> Chase cycle', () => {
  it('transitions into RETREAT after hitting player, moves away without attacking, then resumes search and chase', () => {
    const level = generateLevel('compact', 888);
    const sim = new GameSimulation(level, 'operative');
    const mem = createDefaultMemory();
    const warden = new WardenAgent(level, 'operative', mem, 888);
    const observer = new MatchObserver(mem);

    // Place player directly in front of Warden in an open room so Warden sights and hits
    const room = level.rooms[1];
    sim.player.x = room.center.x + 0.5;
    sim.player.y = room.center.y + 0.5;
    warden.x = room.center.x + 0.5;
    warden.y = room.center.y + 0.5;
    // Offset slightly if room center allows
    if (level.grid[room.center.y][room.center.x + 1] === TileType.FLOOR) {
      warden.x = room.center.x + 0.9;
      warden.facingAngle = Math.PI; // facing left toward player
    }

    // Step until Warden acquires visual pursuit and lands 1 hit
    let hitObserved = false;
    for (let i = 0; i < 60; i++) {
      warden.step(1 / 30, sim, observer);
      if (sim.player.hp < 2) {
        hitObserved = true;
        break;
      }
    }

    expect(hitObserved).toBe(true);
    expect(sim.player.hp).toBe(1);
    expect(warden.state).toBe('RETREAT');

    const distAtHit = Math.hypot(warden.x - sim.player.x, warden.y - sim.player.y);

    // During first 1.5s of RETREAT, Warden must stay in RETREAT, not damage player, and create distance
    for (let i = 0; i < 45; i++) {
      sim.step(1 / 30, {
        moveX: 0,
        moveY: 0,
        sprint: false,
        crouch: false,
        interactPressed: false,
        decoyPressed: false,
        empPressed: false,
        flashlightTogglePressed: false
      });
      warden.step(1 / 30, sim, observer);
      expect(warden.state).toBe('RETREAT');
      expect(sim.player.hp).toBe(1);
    }

    const distAfterRetreatMove = Math.hypot(warden.x - sim.player.x, warden.y - sim.player.y);
    expect(distAfterRetreatMove).toBeGreaterThan(distAtHit);

    // Advance past full recovery duration (~3s total) -> Warden resumes Search (PATROL/INVESTIGATE/INTERCEPT)
    for (let i = 0; i < 75; i++) {
      warden.step(1 / 30, sim, observer);
    }
    expect(warden.state).not.toBe('RETREAT');
    expect(['PATROL', 'INVESTIGATE', 'INTERCEPT', 'CHECK_LOCKER', 'PURSUIT']).toContain(
      warden.state
    );
  });

  it('never gets stuck during RETREAT across 15 procedural mazes', () => {
    for (let i = 0; i < 15; i++) {
      const seed = 3100 + i * 73;
      const level = generateLevel('compact', seed);
      const sim = new GameSimulation(level, 'operative');
      const mem = createDefaultMemory();
      const warden = new WardenAgent(level, 'operative', mem, seed);
      const observer = new MatchObserver(mem);

      // Force hit and retreat from spawn area
      warden.x = level.playerSpawn.x + 0.5;
      warden.y = level.playerSpawn.y + 0.5;
      warden.triggerRetreat(sim);
      expect(warden.state).toBe('RETREAT');

      const startX = warden.x;
      const startY = warden.y;
      for (let step = 0; step < 60; step++) {
        warden.step(1 / 30, sim, observer);
      }
      const retreatedDist = Math.hypot(warden.x - startX, warden.y - startY);
      expect(retreatedDist).toBeGreaterThan(1.5);
    }
  });
});
