import { describe, expect, it } from 'vitest';
import {
  applyMatchLearning,
  createDefaultMemory,
  deriveBehavioralPatterns,
  predictNextSector
} from '../../src/ai/learner';
import { MatchObserver } from '../../src/ai/observer';
import { WardenAgent } from '../../src/ai/warden';
import { GameSimulation } from '../../src/sim/engine';
import { generateLevel } from '../../src/world/generator';

describe('multi-match AI adaptation e2e', () => {
  it('adapts predictions, heatmap, and behavioural profile over 4 simulated matches', () => {
    const memory = createDefaultMemory();
    const level = generateLevel('compact', 4242);

    for (let match = 0; match < 4; match++) {
      const sim = new GameSimulation(level, 'operative');
      const observer = new MatchObserver(memory);
      const warden = new WardenAgent(level, 'operative', memory, 900 + match);

      // Simulate player consistently sprinting along the same corridor path and hiding once
      observer.recordLockerUse();
      for (let t = 0; t < 180; t++) {
        sim.step(1 / 30, {
          moveX: 1,
          moveY: t % 60 < 30 ? 0 : 1,
          sprint: true,
          crouch: false,
          interactPressed: false,
          decoyPressed: false,
          empPressed: false,
          flashlightTogglePressed: false
        });
        observer.samplePlayerFrame(
          level,
          sim.player.x,
          sim.player.y,
          sim.player.sprinting,
          sim.player.crouching,
          Math.hypot(sim.player.vx, sim.player.vy),
          sim.elapsedTime
        );
        warden.step(1 / 30, sim, observer);
      }

      const summary = observer.finalizeSummary(
        'victory',
        'main',
        sim.elapsedTime,
        level.seed,
        'compact',
        'operative'
      );
      applyMatchLearning(memory, summary, observer.localTransitions, observer.localHeatmap);
    }

    expect(memory.matchesPlayed).toBe(4);
    expect(memory.wins).toBe(4);
    expect(memory.sprintRatioEma).toBeGreaterThan(0.5);
    expect(memory.lockerUsageEma).toBeGreaterThan(0.15);

    const patterns = deriveBehavioralPatterns(memory);
    expect(patterns.some((p) => p.includes('Rusher'))).toBe(true);

    const nonZeroHeat = memory.heatmap.filter((v) => v > 0).length;
    expect(nonZeroHeat).toBeGreaterThan(0);

    // At least one learned sector transition exists
    const keys = Object.keys(memory.transitions);
    expect(keys.length).toBeGreaterThan(0);
    const firstKey = keys[0];
    const pred = predictNextSector(memory, null, firstKey);
    expect(pred).not.toBeNull();
  });
});
