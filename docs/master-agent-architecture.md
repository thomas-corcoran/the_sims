# Master Agent Architecture

## Vision
A "Game Director" AI agent (modeled after OpenClaw's Claw) that sits above the simulation and can dynamically modify any aspect of the game world through natural language.

## How It Works

```
User → "Add a pool to the backyard"
         ↓
   Master Agent (LLM)
   - Reads current WorldConfig JSON
   - Reads current WorldState (sim positions, events)
   - Generates a config patch
         ↓
   Config Patch Applied
   - Game hot-reloads with new rooms/objects/rules
   - No restart needed
```

## WorldConfig Schema
Single JSON document that describes everything:
- `meta` — name, description, visual theme
- `world` — dimensions
- `rooms[]` — layout, colors, purpose
- `objects[]` — furniture with emoji/sprites, positions, need effects
- `sims[]` — personalities, traits, backstories, avatars
- `rules` — game parameters (decay rates, social radius, etc.)

See: `src/config/worldConfig.ts`

## Master Agent Capabilities

### Immediate (Config Patches)
- Redesign room layouts
- Add/remove/reposition furniture
- Change sim personalities and traits
- Adjust game rules
- Set visual themes (colors, style)

### Short-term (Asset Generation)
- Generate pixel art sprites via image generation APIs
- Custom sim avatars
- Room decoration sprites
- Tileset generation for different themes

### Medium-term (Dynamic Mechanics)
- Define new object types with custom behaviors
- Create event triggers and scenarios
- Design social dynamics rules
- Procedural world generation

## API Surface

### REST Endpoint (future)
```
POST /api/master-agent
{
  "message": "Add a pool to the backyard",
  "context": { /* current config + state */ }
}

Response:
{
  "patch": { /* partial WorldConfig */ },
  "description": "Added an outdoor pool area..."
}
```

### WebSocket (future)
Real-time config streaming for live world editing.

## Relation to OpenClaw
Like OpenClaw's architecture:
- **OpenClaw** has Claw (AI agent) → Gateway (config) → Channels (IO)
- **Agent Sims** has Master Agent → WorldConfig → Simulation Engine + Renderer

The Master Agent IS Claw, but for a game world instead of a personal assistant.
