# THE LAST ESCAPE

**THE LAST ESCAPE** is a 2.5D maze survival game built with TypeScript, Three.js, Web Audio API, and Vitest, featuring an adaptive AI hunter (**The Warden**) that observes player behavior, predicts routes across matches, and evolves its patrol and interception tactics without cheating on player position.

## Running Locally (100% Offline After Install)

```bash
npm install
npm run dev       # Development server (http://localhost:5173)
npm run build     # Type-check + production bundle in dist/
npm run preview   # Serve production build locally
npm test          # Run Vitest unit and integration test suites
```

## Controls

| Key | Action |
|---|---|
| `WASD` / Arrow Keys | Move |
| `Shift` | Sprint (drains stamina, emits wide acoustic ripples) |
| `C` / `Ctrl` | Crouch (silent movement) |
| `E` | Interact (unlock security doors, hack override terminal, hide in lockers, sync checkpoint) |
| `Q` | Throw Acoustic Decoy |
| `F` | Trigger EMP Pulse (stuns nearby Warden for 2.6s) |
| `L` | Toggle Flashlight |
| `Esc` / `P` | Pause |
| Mouse | Aim flashlight when standing still |

## Key Features

- **Adaptive Opponent ("The Warden"):** Uses imperfect-information perception (raycasted vision cone + wall-attenuated hearing + reaction delay), a 2nd-order/1st-order **Markov Sector Trajectory Predictor**, a **Contextual Q-Learning Policy Selector** across 5 tactics (`SWEEP_UNSEEN`, `PATROL_HOTSPOTS`, `INTERCEPT_PREDICTED`, `CHECK_LOCKERS`, `FLANK_LAST_KNOWN`), and cross-match exponential-decay memory in `localStorage`.
- **Solvable Procedural Worlds:** Seeded room + loop-corridor generator with 3 map scales (`Compact`, `Standard`, `Complex`), multiple escape routes (Primary Airlock via Tier 1/2 Keycards, or Maintenance Shaft via Override Terminal), and a key-aware BFS solvability validator.
- **Real-Telemetry AI Learning Dashboard:** Inspect 16×16 canonical spatial heatmaps, match-over-match prediction accuracy curves, learned Q-table weights, behavioral tags, and JSON memory export/import/reset.
