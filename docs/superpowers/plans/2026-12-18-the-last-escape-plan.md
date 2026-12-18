# THE LAST ESCAPE — Implementation Plan

> **Goal:** Build and verify a complete, indie-quality 2.5D maze survival game with an adaptive, persistent AI opponent, procedural world generation, Web Audio, and a real-telemetry AI Learning Dashboard.

**Tech Stack:** TypeScript, Vite, Three.js, Vitest, Web Audio API, HTML5 Canvas/CSS UI.
**Spec:** [2026-12-18-the-last-escape-design.md](file:///D:/aigame/docs/superpowers/specs/2026-12-18-the-last-escape-design.md)

## Global Constraints
- Offline-ready static bundle (`npm run build`), zero external runtime APIs.
- Clean separation: `src/world`, `src/sim`, `src/ai`, `src/persistence` remain pure TypeScript with zero Three.js/DOM imports.
- Strict TDD for world generation, pathfinding, simulation rules, AI learning, and persistence.
- Zero fabricated AI dashboard metrics; all UI charts read persisted real match telemetry.

## Review Focus (Edge Cases to Pin With Tests)
1. **Unsolvable locked-door dependency** — Keycard Beta placed behind a Tier-2 door or unreachable alcove. Pin with key-aware BFS validator tests across 50 random seeds.
2. **AI position cheating** — AI snapping toward hidden/distant silent player without sensory trigger. Pin with unit test ensuring unseen + silent player yields zero detection update.
3. **NaN / corrupted localStorage memory** — Corrupted or partial JSON in `localStorage` crashing boot. Pin with schema sanitization & fallback tests.
4. **Hiding locker soft-lock or instant unfair capture** — Player trapped inside locker or killed in 1 frame without shield/grace. Pin with locker toggle + damage invulnerability window tests.
5. **Prediction log mismatch** — Predictions marked hit when player moved elsewhere, or never resolved. Pin with Markov prediction resolution tests.

---

## Step Breakdown & Verification Gates

- **Task 1 (Scaffold & Tooling):** Initialize `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, folder structure, `index.html`. Verify `npm test`, `npx tsc --noEmit`, `npm run build`.
- **Task 2 (Procedural World & Pathfinding - TDD):**
  - `src/world/rng.ts`: Seeded Mulberry32 PRNG.
  - `src/world/types.ts`: Tile grid, rooms, doors, items, lockers, terminals, spawn points.
  - `src/world/generator.ts`: Room + loop-corridor generator, keycard/door/exit placement, BFS solvability validator.
  - `src/world/pathfinding.ts`: Grid A* pathfinder + line-of-sight grid raycaster (Bresenham/DDA).
  - Tests in `tests/world/`: 50-seed solvability, pathfinding around locked doors, LoS wall blocking.
- **Task 3 (Core Survival Simulation - TDD):**
  - `src/sim/types.ts`, `src/sim/collision.ts`, `src/sim/engine.ts`: Deterministic fixed-timestep world state, player movement (walk/sprint/crouch), stamina, flashlight battery, pickups (keycards, EMP, decoys, batteries), locker hiding, EMP stun, decoy noise rings, door unlocking, checkpoint saving, shield/HP damage & win/loss states, typed event emitter.
  - Tests in `tests/sim/`: Collision clamping, keycard/door unlock, locker hide/unhide, decoy noise emission, EMP stun duration, shield grace & defeat/victory transitions.
- **Task 4 (Adaptive AI & Persistence - TDD):**
  - `src/ai/types.ts`: Telemetry, Markov transition matrix, Q-table arms, memory profile.
  - `src/ai/perception.ts`: Raycasted vision cone, acoustic attenuation, reaction delay timer.
  - `src/ai/observer.ts`: Tracks player heatmap, junction turns, sprint/crouch ratio, hiding rate, decoy response, and resolves Markov predictions against actual player sector transitions.
  - `src/ai/learner.ts`: Cross-match decay, Markov predictor (`predictNextSector`), Contextual Q-Learning / UCB-Bandit policy selector (`selectTactic`, `updateQ`), difficulty fairness config (error rate, exploration $\epsilon$, speed/vision caps).
  - `src/ai/warden.ts`: Integrates perception + tactical state machine (`PATROL`, `INVESTIGATE`, `INTERCEPT`, `CHECK_LOCKER`, `PURSUIT`, `STUNNED`).
  - `src/persistence/storage.ts`: Safe `localStorage` load/save/reset/export/import for AI memory, match history, settings, and mid-run checkpoint (`Continue`).
  - Tests in `tests/ai/` & `tests/persistence/`: Zero-cheating sensory isolation, Markov prediction convergence & hit-rate tracking, Q-learning reward update, persistence corruption recovery.
- **Task 5 (Three.js 2.5D Renderer & Game Feel):**
  - `src/render/textures.ts`: Procedural offscreen canvas textures (metal floor grates, concrete walls, hazard trims, emissive panels).
  - `src/render/worldMesh.ts`: Extruded 2.5D facility geometry, animated sliding doors, lockers, glowing keycards, terminals, exit airlock.
  - `src/render/characters.ts`: Stylized articulated Operative (player + flashlight) and The Warden (hover/bipedal stalker rig + rotating scanner eye + volumetric-style floor cone).
  - `src/render/particles.ts` & `src/render/scene.ts`: Dust motes, EMP shockwave ring, noise ripples, trauma camera shake, smooth follow, hit-stop support, fog-of-war/lighting.
- **Task 6 (Web Audio, Event-Driven UI & AI Learning Dashboard):**
  - `src/audio/soundEngine.ts`: Web Audio bus graph (`Master`, `Music`, `SFX`, `Ambience`, `UI`), procedural adaptive tension pulse, footsteps, door hydraulics, keycard chime, EMP zap, alert stinger.
  - `src/ui/`: Screen stack manager (`MainMenu`, `GameHUD`, `PauseModal`, `EndScreen`, `SettingsModal`, `TutorialModal`, `AIDashboard`), minimap canvas, and real-data **AI Learning Dashboard** (2D sector heatmap overlay, prediction accuracy line chart, tactical Q-value bars, behavioural habit tags, match history table).
  - `src/main.ts`: Game loop, input bindings, checkpoint auto-save, wiring simulation events → renderer/audio/HUD.
- **Task 7 (Full Verification & Documentation):**
  - Run `npx tsc --noEmit`, `npm test`, `npm run build`.
  - Launch local server and verify live in Chrome via `chrome-devtools` MCP: menu flow, new match, movement/interactions, dashboard rendering with real match data, zero console/runtime errors, screenshots inspected.
  - Write `README.md` & `docs/ARCHITECTURE.md` explaining CS/AI concepts cleanly for faculty demo.
