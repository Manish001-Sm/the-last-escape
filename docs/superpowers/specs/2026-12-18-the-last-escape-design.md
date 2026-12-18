# THE LAST ESCAPE — Design Specification

## 1. Vision & Core Experience
**THE LAST ESCAPE** is a 2.5D subterranean survival-stealth game where the player escapes a procedurally generated underground black-site facility while hunted by an adaptive AI opponent (**The Warden**) that observes habits, remembers across matches, predicts routes, and evolves tactics without ever cheating on player position.

## 2. Chosen Approach
**Three.js 2.5D (Elevated Angled Tactical Perspective) + TypeScript + Vite + Vitest + Web Audio API**
- **Why:** Real 3D extruded walls, trims, grates, lockers, terminals, and directional shadow-casting flashlight/scanner cones give strong 2.5D depth and suspense, while decoupling simulation/AI in pure TypeScript keeps all game logic deterministic and headless-testable.
- **Alternatives rejected:** PixiJS v8 2.5D oblique (requires custom 2D visibility polygons and manual depth projection for overlapping 3D-feel lighting) and Python/Pygame (no preinstalled libs, weaker interactive dashboard tooling).

## 3. Global Constraints
- **100% offline runnable** once built (`npm run build` / `vite preview` or `vite`). Zero paid or external AI APIs.
- **Strict TypeScript** (`npx tsc --noEmit` must pass cleanly).
- **Decoupled Simulation:** `src/world/`, `src/sim/`, `src/ai/`, `src/persistence/` have zero Three.js or DOM dependencies so Vitest tests run fast in Node.
- **Fairness Invariant:** The AI never reads true player `(x, y)` unless within unoccluded vision cone or hearing an actual emitted sound event (`noiseRadius`).
- **Real Telemetry Invariant:** Every chart, heatmap, pattern badge, and prediction stat in the AI Learning Dashboard comes strictly from persisted match logs—never fabricated numbers.

## 4. Gameplay Systems
- **Map Sizes & Difficulty:**
  - Sizes: `Compact` (19x19), `Standard` (25x25), `Deep Complex` (31x31).
  - Difficulties: `Recruit` (slower AI, wider error margin, gentler learning rate), `Operative` (balanced), `Nightmare` (faster reaction, sharper prediction confidence, tighter stamina/battery).
- **Entities & Mechanics:**
  - **Player:** Walk (`WASD`/Arrows), Sprint (`Shift`, drains stamina & emits larger acoustic ring), Crouch (`C`/`Ctrl`, slower & silent), Interact (`E`), Toss Acoustic Decoy (`Q`, limited charges, lures AI), EMP Pulse (`F`, brief 2.5s stun/sensor scramble on close range, limited charges), Flashlight toggle (`L`, improves visibility ahead but narrows stealth at distance).
  - **Objectives & Escape Routes:**
    - Collect **Keycard Alpha (Tier 1)** and **Keycard Beta (Tier 2)** (or hack **Override Terminal** on secondary route) to unlock the **Main Blast Exit** or **Maintenance Vent Escape**.
    - **Checkpoints / Data Nodes:** Optional/mid-run Sector Terminals save mid-run objective checkpoints (or boost score & reveal local sector layout briefly).
    - **Hiding Lockers / Vent Alcoves:** Enter with `E` when unbroken LoS from AI; hides player from vision, though an adaptive AI that saw you vanish nearby or learned you favour lockers will inspect them!
- **Win / Loss:** Escaping through either unlocked exit triggers **Victory**; getting caught by The Warden (0 HP / capture on contact) triggers **Defeat** (player has 2 hits / emergency shield surge with brief knockback/hit-stop on first hit so a single brush isn't cheap).

## 5. Procedural Generation (`src/world/`)
- **Room + Loop-Corridor Algorithm (Seeded Mulberry32):**
  1. Carve non-overlapping rectangular rooms (Spawn Bay, Security Hubs, Generator Room, Storage Alcoves, Exit Airlock, Maintenance Room).
  2. Connect rooms via randomized Prim's spanning tree + extra loop corridors (25–35% cycle edges) so tactical flanking and alternate escape routes always exist.
  3. Place **Locked Doors** (Tier 1 / Tier 2) with **Keycards** strictly upstream in the reachability graph.
  4. Place **Hiding Lockers**, **EMP/Decoy/Battery Pickups**, **Override Terminal**, and **Sector Map/Checkpoint Node**.
  5. **Solvability Validator:** Run key-aware BFS from Spawn to both Main Exit and Alternate Exit; verify AI spawn is at minimum Manhattan/path distance (`>= 10` tiles) from player spawn and every navigable tile is connected. Regenerate/repair if any check fails.

## 6. Adaptive AI Architecture ("The Warden", `src/ai/`)
1. **Sensory System (Imperfect Information):**
   - Raycasted vision cone (angle + range, blocked by walls/closed doors; obscured when player is inside a locker).
   - Acoustic listener: hears sprint footsteps, door unlocks, EMP blasts, and acoustic decoys within tile radius `R` (attenuated by walls).
   - Reaction delay (`0.18s–0.45s` by difficulty) before locking onto a sighted target.
2. **Behaviour Observer (Per-Match & Cross-Match):**
   - Records grid cell dwell/visit counts, junction directional choices (`N/E/S/W`), hiding locker usage rate, sprint vs crouch ratio, decoy susceptibility, and reaction when spotted (flee toward exit vs double back vs hide).
3. **Persistent Memory (`src/persistence/`):**
   - Stored in `localStorage` under versioned schema (`tle_ai_memory_v1`) with JSON export/import and reset option.
   - Exponential moving decay (`decay = 0.85` per match) so recent player adaptation can gradually re-condition the AI!
4. **Learning & Prediction Models:**
   - **Markov / N-Gram Trajectory Predictor:** At room/corridor junctions, tracks `P(next_sector | prev_sector, current_sector)` and predicts the player's next destination or escape wing with a probability distribution; logs whether each prediction later matched actual player movement (`hits / total`).
   - **Contextual Multi-Armed Bandit / Q-Learning Strategy Selector:**
     - Context state bucket: `(playerAlertState, cardsCollectedBucket, matchPhase)`.
     - Tactical Arms / Actions: `SWEEP_UNSEEN`, `PATROL_HOTSPOTS`, `INTERCEPT_PREDICTED_EXIT`, `CHECK_LOCKERS`, `FLANK_LAST_KNOWN`.
     - Tabular Q-update with learning rate $\alpha$ and $\epsilon$-greedy exploration ($\epsilon \in [0.12, 0.25]$) + intentional noise so the AI occasionally makes believable wrong guesses and stays beatable.
5. **Visible Intelligence:**
   - Diegetic telemetry badge on HUD (e.g., `WARDEN STATE: INTERCEPTING EAST LOOP · CONFIDENCE 74%`) + scanner beam colour coding (Amber: Search, Cyan: Predictive Intercept, Orange: Investigating Noise/Locker, Crimson: Pursuit).

## 7. Visual & Audio Direction
- **Palette:** `#0A0E14` abyssal slate, `#151C26` facility steel, `#22D3EE` terminal cyan, `#F59E0B` security amber, `#EF4444` alert crimson, `#10B981` exit emerald.
- **2.5D Rendering:** Custom procedural canvas textures (riveted floor grates, brushed concrete/metal wall panels, hazard stripes) on Three.js PBR meshes, overhead directional + ambient fill, player spotlight flashlight with soft shadows, AI volumetric-looking ground scanner cone, floating particles, and trauma-based camera shake + hit-stop.
- **Audio:** Procedural Web Audio API synthesizer with `Master`, `Music`, `SFX`, `Ambience`, `UI` gain buses (squared slider-to-gain curve), adaptive heartbeat/tension pulse based on Warden proximity & alert state, varied footsteps, hydraulic door hums, and pickup stingers.

## 8. UI & AI Learning Dashboard
- **Screens:** Main Menu (New Match, Continue if mid-run saved, Difficulty & Map Size, Tutorial/Controls, AI Learning Dashboard, Settings), Gameplay HUD (event-driven: HP/Shield, Stamina, Flashlight/EMP/Decoy, Keycards, Objective tracker, Warden Telemetry chip, Minimap/Radar of explored tiles), Pause Overlay, Victory / Defeat Summary, and **AI Learning Dashboard** (Spatial Heatmap Canvas, Match-over-Match Prediction Accuracy & Survival Chart, Top Learned Habits & Junction Biases, Strategy Q-Value Bars, Raw Match Log Table, Reset/Export AI Memory).
