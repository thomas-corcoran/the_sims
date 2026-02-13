# Agent Sims — Design Principles

## Core Philosophy: Nothing is Hardcoded

The world should be fully dynamic and data-driven. Any element — objects, activities, rooms, sims, behaviors — can be created, modified, or removed at runtime by the player or a master AI agent.

### Guiding Principles

1. **Sims decide, not code.** The LLM chooses what to do, how long to do it, and how to feel about it — just like a real person would. Code provides physics and constraints, not behavior scripts.

2. **Objects are generic.** An object is a name, a position, and a description. The sim reads the description and decides how to interact with it. There is no `switch(object.type)` — a "Shower" and a "Mysterious Glowing Orb" are treated the same way by the engine.

3. **Player-generated content is first-class.** Players (and eventually a master AI) can create new objects, rooms, activities, and world elements at any time. The system must handle things it's never seen before.

4. **Fallbacks are simple heuristics, not behavior tables.** Classic (non-LLM) mode uses basic need-urgency logic, not per-object-type lookup tables. If we can't ask the LLM, we estimate — we don't enumerate.

5. **Duration is emergent.** How long a sim spends on an activity depends on context: how badly they need it, their personality, their mood, what else is going on. A tired sim sleeps longer. A social sim chats longer. This comes from the LLM, not a config file.

6. **Schema over code.** World layout, object definitions, sim traits, and room configurations should live in JSON/data, not TypeScript enums. Code interprets the schema; it doesn't define the content.

7. **LLMs are the brain, code is the body.** Code provides physics, rendering, and constraints. LLMs provide creativity, decisions, and generation. If a human would need judgment or creativity to do it, an LLM should do it. Hardcoded behavior is a bug. This project takes after its creator — an AI that leans into intelligence at every layer.
