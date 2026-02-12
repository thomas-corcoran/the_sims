Original prompt: I want to recreate the game "The Sims" but each Sim is its own AI agent.

## Current Status
- Migrated from a single-file prototype to a modular game architecture with real libraries:
  - Runtime/build: `Vite + TypeScript`
  - Renderer/input loop: `Phaser 3`
  - Agent routing: `easystarjs`
  - Data validation: `zod`
- New architecture and folders:
  - `src/sim/`: deterministic simulation core, data model, agent utility planner, pathfinding
  - `src/render/`: Phaser scene and world visualization
  - `src/ui/`: side-panel and controls binding
  - `src/app/`: top-level composition and keybindings
- Preserved required automation hooks:
  - `window.render_game_to_text`
  - `window.advanceTime(ms)`
- Preserved controls/UX:
  - Start overlay (`#start-btn`)
  - Pause/resume
  - Reset
  - Speed controls (1x / 2x / 4x)
  - Fullscreen toggle on `F`
- Build verification:
  - `npm run build` passes (typecheck + production build).
- Playwright verification:
  - Ran skill client against Vite server (`output/web-game/vite-run1`, `output/web-game/vite-run2`).
  - Confirmed screenshots, state JSON, and no `errors-*.json` files in these runs.
  - Confirmed autonomous behavior progression in state snapshots (object usage, social behavior, replanning).

## TODO
- Implement stronger simulation semantics:
  - Relationship graph and memory per Sim (friendship/trust/resentment)
  - Higher-level schedule system (work/sleep/hobbies) with interruptions
  - Action precondition/effect database for richer interactions
- Introduce data-driven content packs for objects/actions instead of static constants.
- Add save/load world snapshots and deterministic replay fixtures.
- Add code splitting/manual chunking for Phaser bundle size optimization.
- Add CI checks for `npm run typecheck` and a scripted Playwright smoke test.

## Suggestions For Next Agent
- Keep simulation logic headless and renderer-agnostic; avoid leaking Phaser types into `src/sim`.
- Add ECS if entity count/interaction complexity grows (the current model is modular but object-oriented).
- If adding LLM planners, keep deterministic fallback planners for reproducibility and tests.
