# THE LAST ESCAPE — Technical Architecture

## 1. Module Separation

The codebase enforces strict separation between pure deterministic simulation/AI modules and presentation/browser layers:

- `src/world/` — Seeded Mulberry32 PRNG (`rng.ts`), tile/room/item types (`types.ts`), A* pathfinding + continuous grid DDA raycaster (`pathfinding.ts`), and room + loop-corridor generator with key-aware BFS solvability validation (`generator.ts`).
- `src/sim/` — Circle-vs-grid smooth wall-sliding collision (`collision.ts`), fixed-timestep survival simulation (`engine.ts`), and discrete domain events (`types.ts`). Zero Three.js or DOM dependencies.
- `src/ai/` —
  - `perception.ts`: Imperfect-information sensory model. The Warden never reads true player `(x, y)` unless unobstructed inside its FOV cone (blocked by walls, closed locked doors, and hiding lockers) or triggered by an active `NoiseEvent`.
  - `observer.ts`: Tracks player spatial dwell heatmap, sector transitions, sprint/crouch/hesitation ratios, locker uses, and resolves Markov predictions against actual player movement.
  - `learner.ts`: Maintains persistent `qTable`, decayed Markov transition matrices (`prevSector->curSector`), canonical 16×16 heatmap, and behavioral EMA metrics.
  - `warden.ts`: Integrates perception, reaction delay, Q-learning tactic selection, Markov interception, locker inspection, and A* navigation (`PATROL`, `INVESTIGATE`, `INTERCEPT`, `CHECK_LOCKER`, `PURSUIT`, `STUNNED`).
- `src/persistence/` — Schema-validated `localStorage` persistence (`storage.ts`) for AI memory, player settings, and mid-run checkpoints, including JSON export/import and corruption recovery.
- `src/render/` — Three.js 2.5D elevated tactical renderer (`scene.ts`), procedural canvas textures (`textures.ts`), instanced walls/doors/items/lockers (`worldMesh.ts`), articulated rigs + state-colored scanner cone (`characters.ts`), and floor acoustic ripples/dust (`particles.ts`).
- `src/audio/` — Web Audio procedural synthesizer (`soundEngine.ts`) with squared slider-to-gain buses (`Master`, `Music`, `SFX`, `Ambience`, `UI`), compressor limiter, and proximity/state-reactive heartbeat tension.
- `src/ui/` — Event-driven HUD + explored-tile minimap (`hud.ts`), real-data AI Learning Dashboard (`dashboard.ts`), and menu/modal screens (`screens.ts`).

## 2. Fairness & Anti-Cheating Guarantees

1. **No Omniscience:** `evaluateWardenPerception` filters player visibility through `hasLineOfSight` and hiding-locker state, and applies a difficulty-scaled `reactionDelay` before pursuit engages.
2. **Controlled Imperfection:** Exploration rate ($\epsilon \in [0.12, 0.28]$) and `mistakeChance` ($\in [0.08, 0.25]$) ensure The Warden occasionally commits to wrong predictions, allowing observant players to condition and outsmart it.
3. **Exponential Decay:** Historical transitions and heatmaps decay by `0.85` per match so changing strategies over multiple runs genuinely re-trains the AI.
