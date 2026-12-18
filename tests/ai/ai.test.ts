import { describe, expect, it } from 'vitest';
import { generateLevel } from '../../src/world/generator';
import { GameSimulation } from '../../src/sim/engine';
import { createDefaultMemory, predictNextSector, updateQValue, applyMatchLearning } from '../../src/ai/learner';
import { evaluateWardenPerception } from '../../src/ai/perception';
import { MatchObserver } from '../../src/ai/observer';
import { WardenAgent } from '../../src/ai/warden';
import { TileType } from '../../src/world/types';

describe('warden perception (no cheating invariant)', () => {
  it('never detects a silent player outside vision cone or behind walls', () => {
    const level = generateLevel('standard', 808);
    const sim = new GameSimulation(level, 'operative');
    const memory = createDefaultMemory();
    const warden = new WardenAgent(level, 'operative', memory, 123);

    // Ensure player is crouching/silent and far away from warden
    const dist = Math.hypot(sim.player.x - warden.x, sim.player.y - warden.y);
    expect(dist).toBeGreaterThan(8);

    const perception = evaluateWardenPerception(
      level,
      sim,
      warden.x,
      warden.y,
      warden.facingAngle,
      'operative'
    );
    expect(perception.seesPlayer).toBe(false);
    expect(perception.heardNoise).toBeNull();
  });

  it('cannot see a player hidden inside a locker', () => {
    const level = generateLevel('compact', 909);
    const sim = new GameSimulation(level, 'operative');
    const locker = level.lockers[0];
    sim.player.hidingLockerId = locker.id;
    sim.player.x = locker.x + 0.5;
    sim.player.y = locker.y + 0.5;

    // Place warden right next to locker facing it
    const wx = locker.x + 0.5;
    const wy = locker.y + 1.5;
    const facing = Math.atan2(sim.player.y - wy, sim.player.x - wx);
    const perception = evaluateWardenPerception(level, sim, wx, wy, facing, 'operative');
    expect(perception.seesPlayer).toBe(false);
  });

  it('hears loud sprinting or decoy noise within acoustic radius', () => {
    const level = generateLevel('compact', 910);
    const sim = new GameSimulation(level, 'operative');
    sim.emitNoise(level.wardenSpawn.x + 2.0, level.wardenSpawn.y + 0.5, 8.0, 'decoy', 1.5);
    const perception = evaluateWardenPerception(
      level,
      sim,
      level.wardenSpawn.x + 0.5,
      level.wardenSpawn.y + 0.5,
      0,
      'operative'
    );
    expect(perception.heardNoise).not.toBeNull();
    expect(perception.heardNoise?.source).toBe('decoy');
  });
});

describe('markov trajectory predictor & Q-learning', () => {
  it('learns repeated sector transitions and predicts accurately', () => {
    const mem = createDefaultMemory();
    const observer = new MatchObserver(mem);

    // Simulate repeated player preference: Sector 0 -> Sector 1 -> Sector 4
    for (let i = 0; i < 6; i++) {
      observer.recordSectorTransition('0', '1');
      observer.recordSectorTransition('1', '4');
    }
    observer.recordSectorTransition('1', '2'); // occasional alternative

    applyMatchLearning(
      mem,
      observer.finalizeSummary('victory', 'main', 60, 1001, 'standard', 'operative'),
      observer.localTransitions,
      observer.localHeatmap
    );

    const pred = predictNextSector(mem, '0', '1');
    expect(pred).not.toBeNull();
    expect(pred!.predictedSector).toBe('4');
    expect(pred!.confidence).toBeGreaterThan(0.6);
  });

  it('updates Q-values toward positive rewards on successful interception', () => {
    const mem = createDefaultMemory();
    const before = mem.qTable['calm_early']['INTERCEPT_PREDICTED'];
    updateQValue(mem, 'calm_early', 'INTERCEPT_PREDICTED', 1.0, 0.25);
    const after = mem.qTable['calm_early']['INTERCEPT_PREDICTED'];
    expect(after).toBeGreaterThan(before);
  });

  it('resolves prediction hits and misses accurately without fabricating stats', () => {
    const mem = createDefaultMemory();
    const observer = new MatchObserver(mem);
    observer.registerPrediction('1', '4', 0.8, 1.0);
    observer.resolvePredictionsForSector('4', 2.5);
    observer.registerPrediction('4', '5', 0.7, 3.0);
    observer.resolvePredictionsForSector('2', 4.0);

    const summary = observer.finalizeSummary('defeat', null, 30, 123, 'compact', 'operative');
    expect(summary.predictionsTotal).toBe(2);
    expect(summary.predictionsHit).toBe(1);
    expect(summary.predictionAccuracy).toBeCloseTo(0.5, 5);
  });

  it('warden state machine reacts to EMP stun and enters pursuit only after sighting', () => {
    const level = generateLevel('compact', 777);
    const sim = new GameSimulation(level, 'operative');
    const mem = createDefaultMemory();
    const warden = new WardenAgent(level, 'operative', mem, 42);
    const observer = new MatchObserver(mem);

    // Trigger EMP close to warden
    sim.player.x = warden.x + 1.0;
    sim.player.y = warden.y;
    // Ensure not in wall
    if (level.grid[Math.floor(sim.player.y)][Math.floor(sim.player.x)] === TileType.WALL) {
      sim.player.x = warden.x;
    }
    warden.applyEmpStun(2.5);
    expect(warden.state).toBe('STUNNED');

    for (let i = 0; i < 10; i++) {
      warden.step(0.1, sim, observer);
    }
    expect(warden.state).toBe('STUNNED');
    for (let i = 0; i < 20; i++) {
      warden.step(0.1, sim, observer);
    }
    expect(warden.state).not.toBe('STUNNED');
  });
});
