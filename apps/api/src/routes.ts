import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '@agentsims/db';
import { requireAuth } from './middleware/auth.js';
import { tickQueue } from './plugins/queues.js';

const llmCompleteSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(['system', 'user', 'assistant']),
    content: z.string(),
  })),
  temperature: z.number().optional(),
  max_tokens: z.number().optional(),
});

const worldCreateSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
});

const worldPatchSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  status: z.enum(['idle', 'running', 'paused', 'error']).optional(),
});

export async function registerRoutes(app: FastifyInstance) {
  app.get('/health', async () => ({ ok: true }));

  app.get('/v1/auth/session', { preHandler: requireAuth }, async (request) => {
    return {
      user: {
        id: request.user?.id,
        email: request.user?.email ?? null,
        role: request.user?.role ?? 'user',
      },
      plan: { code: 'free_beta' },
      limits: { dailyTurns: 200, dailyTokens: 300000, maxWorlds: 3 },
    };
  });

  app.post('/v1/worlds', { preHandler: requireAuth }, async (request, reply) => {
    const body = worldCreateSchema.parse(request.body);
    const world = await db.world.create({
      data: {
        ownerUserId: request.user!.id,
        name: body.name,
        description: body.description,
        state: {},
      },
    });

    return reply.code(201).send(world);
  });

  app.get('/v1/worlds', { preHandler: requireAuth }, async (request) => {
    const items = await db.world.findMany({
      where: { ownerUserId: request.user!.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { items, nextCursor: null };
  });

  app.get('/v1/worlds/:worldId', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ worldId: z.string().uuid() }).parse(request.params);
    const world = await db.world.findUnique({ where: { id: params.worldId } });
    if (!world || world.deletedAt) return reply.code(404).send({ error: { code: 'not_found', message: 'World not found' } });
    // TODO: Replace with policy-based ownership/org authorization checks.
    if (world.ownerUserId !== request.user!.id) return reply.code(403).send({ error: { code: 'forbidden', message: 'Forbidden' } });
    return world;
  });

  app.patch('/v1/worlds/:worldId', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ worldId: z.string().uuid() }).parse(request.params);
    const patch = worldPatchSchema.parse(request.body);
    const world = await db.world.findUnique({ where: { id: params.worldId } });
    if (!world || world.deletedAt) return reply.code(404).send({ error: { code: 'not_found', message: 'World not found' } });
    // TODO: Replace with policy-based ownership/org authorization checks.
    if (world.ownerUserId !== request.user!.id) return reply.code(403).send({ error: { code: 'forbidden', message: 'Forbidden' } });

    const updated = await db.world.update({ where: { id: params.worldId }, data: patch });
    return updated;
  });

  app.delete('/v1/worlds/:worldId', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ worldId: z.string().uuid() }).parse(request.params);
    const world = await db.world.findUnique({ where: { id: params.worldId } });
    if (!world || world.deletedAt) return reply.code(404).send({ error: { code: 'not_found', message: 'World not found' } });
    if (world.ownerUserId !== request.user!.id) return reply.code(403).send({ error: { code: 'forbidden', message: 'Forbidden' } });

    await db.world.update({ where: { id: params.worldId }, data: { deletedAt: new Date() } });
    return { ok: true };
  });

  app.post('/v1/worlds/:worldId/simulation/tick', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ worldId: z.string().uuid() }).parse(request.params);
    const world = await db.world.findUnique({ where: { id: params.worldId } });
    if (!world || world.deletedAt) return reply.code(404).send({ error: { code: 'not_found', message: 'World not found' } });
    if (world.ownerUserId !== request.user!.id) return reply.code(403).send({ error: { code: 'forbidden', message: 'Forbidden' } });

    await tickQueue.add('tick', { worldId: params.worldId, userId: request.user!.id });
    return reply.code(202).send({ worldId: params.worldId, tickQueued: true });
  });

  app.get('/v1/usage/me', { preHandler: requireAuth }, async (request) => {
    const rows = (await db.usageLedger.findMany({ where: { userId: request.user!.id } })) as Array<{
      metric: string;
      quantity: bigint;
    }>;
    const turnsUsed = rows.filter((r) => r.metric === 'turn').reduce((sum, r) => sum + Number(r.quantity), 0);
    const tokensUsed = rows
      .filter((r) => r.metric === 'llm_tokens_in' || r.metric === 'llm_tokens_out')
      .reduce((sum, r) => sum + Number(r.quantity), 0);

    return {
      turnsUsed,
      turnsLimit: 200,
      tokensUsed,
      tokensLimit: 300000,
      estimatedCostUsd: 0,
    };
  });

  // ─── LLM proxy (no auth — local game) ────────────────────
  const LLM_BASE_URL = process.env.LLM_BASE_URL ?? 'http://host.docker.internal:11434/v1';
  const LLM_MODEL = process.env.LLM_MODEL ?? 'gemma3:4b';

  app.post('/v1/llm/complete', async (request, reply) => {
    const body = llmCompleteSchema.parse(request.body);

    const ollamaBody = {
      model: LLM_MODEL,
      messages: body.messages,
      max_tokens: body.max_tokens ?? 300,
      temperature: body.temperature ?? 0.8,
    };

    let response: Response;
    try {
      response = await fetch(`${LLM_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ollamaBody),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      app.log.warn(`LLM fetch error: ${msg}`);
      return reply.code(502).send({ error: { code: 'llm_error', message: msg } });
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      app.log.warn(`LLM error ${response.status}: ${text.slice(0, 300)}`);
      return reply.code(response.status >= 500 ? 502 : response.status).send({
        error: { code: 'llm_error', message: `LLM ${response.status}`, detail: text.slice(0, 300) },
      });
    }

    const data = await response.json() as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      return reply.code(502).send({ error: { code: 'empty_response', message: 'Empty LLM response' } });
    }

    return {
      content,
      tokenUsage: data.usage
        ? { prompt: data.usage.prompt_tokens ?? 0, completion: data.usage.completion_tokens ?? 0 }
        : undefined,
    };
  });

  // LLM config endpoint (so frontend knows LLM is available)
  app.get('/v1/llm/status', async () => {
    // Check if Ollama is reachable
    try {
      const res = await fetch(`${LLM_BASE_URL}/models`, { signal: AbortSignal.timeout(2000) });
      return { configured: res.ok, model: LLM_MODEL };
    } catch {
      return { configured: false, model: LLM_MODEL };
    }
  });

  // ─── Creator LLM (larger model for world editing) ────────
  const CREATOR_LLM_BASE_URL = process.env.CREATOR_LLM_BASE_URL ?? process.env.LLM_BASE_URL ?? 'http://host.docker.internal:11434/v1';
  const CREATOR_LLM_MODEL = process.env.CREATOR_LLM_MODEL ?? 'qwen2.5:14b';
  const CREATOR_LLM_API_KEY = process.env.CREATOR_LLM_API_KEY ?? '';

  const creatorSchema = z.object({
    prompt: z.string(),
    context: z.object({
      object: z.any().optional(),
      rooms: z.array(z.any()).optional(),
      existingObjects: z.array(z.any()).optional(),
    }).optional(),
  });

  const simCreatorSchema = z.object({
    prompt: z.string().min(1),
    context: z.object({
      existingNames: z.array(z.string()).optional(),
    }).optional(),
  });

  const environmentCreatorSchema = z.object({
    prompt: z.string().min(1),
    context: z.object({
      existingRooms: z.array(z.any()).optional(),
    }).optional(),
  });

  app.post('/v1/creator/edit-object', async (request, reply) => {
    const body = creatorSchema.parse(request.body);

    const systemPrompt = `You are a world builder for a Sims-like game. You create and edit objects in the game world.

Objects are rendered top-down using draw commands — arrays of shapes (rect, circle, ellipse, triangle, line) with positions, sizes, colors, and alpha. You design what the object looks like from above, like a floor plan or blueprint view. Think: if you were looking straight down at this object, what shapes would you see?

Return a JSON object with these fields:
{
  "id": "unique-kebab-case-id",
  "type": "descriptive-type-name",
  "label": "Human-readable name",
  "description": "What this object is and how sims interact with it",
  "color": "hex color (primary color)",
  "radius": number (15-35, size),
  "effects": { "need_name": rate } (e.g. {"fun": 12, "hygiene": 8}),
  "visual": [
    { "shape": "rect", "x": 0, "y": 0, "w": 40, "h": 30, "fill": "#4a148c", "alpha": 1, "stroke": "#6a1b9a", "strokeWidth": 1.5 },
    { "shape": "circle", "x": -4, "y": 10, "r": 3, "fill": "#f44336" },
    { "shape": "ellipse", "x": 0, "y": -5, "rx": 12, "ry": 8, "fill": "#ffffff", "alpha": 0.6 }
  ]
}

Visual coordinates are relative to center (0,0). Use values roughly in range -25 to 25. Layer shapes bottom-to-top (first = back, last = front). Design with muted, realistic colors. Add subtle details: shadows (dark, low alpha), highlights (white, low alpha), material textures.

Shapes: rect (x,y,w,h), circle (x,y,r), ellipse (x,y,rx,ry), triangle (x,y,r), line (x,y,x2,y2)
All support: fill, alpha, stroke, strokeWidth, rotation (degrees)

Need names: hunger, energy, hygiene, fun, social, bladder
Respond with ONLY the JSON object.`;

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: body.prompt + (body.context?.object ? `\n\nCurrent object: ${JSON.stringify(body.context.object)}` : '') + (body.context?.rooms ? `\n\nAvailable rooms: ${JSON.stringify(body.context.rooms)}` : '') },
    ];

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (CREATOR_LLM_API_KEY) headers['Authorization'] = `Bearer ${CREATOR_LLM_API_KEY}`;

    try {
      const response = await fetch(`${CREATOR_LLM_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: CREATOR_LLM_MODEL,
          messages,
          max_tokens: 1200,
          temperature: 0.7,
        }),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        return reply.code(502).send({ error: { code: 'creator_error', message: `Creator LLM ${response.status}`, detail: text.slice(0, 300) } });
      }

      const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const content = data.choices?.[0]?.message?.content;
      if (!content) return reply.code(502).send({ error: { code: 'empty_response' } });

      // Parse the JSON from the response (strip markdown fences, trailing commas)
      let jsonStr = content.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return reply.code(502).send({ error: { code: 'parse_error', message: 'No JSON in response', raw: content.slice(0, 500) } });

      // Clean trailing commas before ] or }
      const cleaned = jsonMatch[0].replace(/,\s*([}\]])/g, '$1');
      let obj: any;
      try {
        obj = JSON.parse(cleaned);
      } catch {
        return reply.code(502).send({ error: { code: 'parse_error', message: 'Invalid JSON from LLM', raw: cleaned.slice(0, 500) } });
      }
      return { object: obj };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return reply.code(502).send({ error: { code: 'creator_error', message: msg } });
    }
  });

  app.post('/v1/creator/create-sim', async (request, reply) => {
    const body = simCreatorSchema.parse(request.body);

    const systemPrompt = `You are a Sims character creator. Return ONLY JSON for a deeply-authored sim.
Schema:
{
  "id": "sim-kebab-id",
  "name": "string",
  "traitId": "foodie|neat|loner|socialite|active|nightowl",
  "color": "#RRGGBB",
  "profile": {
    "background": "short origin story",
    "personality": "core personality summary",
    "likes": ["..."],
    "dislikes": ["..."],
    "habits": ["..."],
    "physicalFeatures": "visual appearance details",
    "voiceStyle": "how they speak",
    "aspiration": "long-term goal"
  }
}
Ground the details in the prompt. Keep likes/dislikes/habits to 3-7 each.`;

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `${body.prompt}\n\nExisting names: ${JSON.stringify(body.context?.existingNames ?? [])}` },
    ];

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (CREATOR_LLM_API_KEY) headers['Authorization'] = `Bearer ${CREATOR_LLM_API_KEY}`;

    try {
      const response = await fetch(`${CREATOR_LLM_BASE_URL}/chat/completions`, {
        method: 'POST', headers,
        body: JSON.stringify({ model: CREATOR_LLM_MODEL, messages, max_tokens: 1000, temperature: 0.8 }),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        return reply.code(502).send({ error: { code: 'creator_error', message: `Creator LLM ${response.status}`, detail: text.slice(0, 300) } });
      }
      const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const content = data.choices?.[0]?.message?.content;
      if (!content) return reply.code(502).send({ error: { code: 'empty_response' } });
      const cleaned = content.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (!match) return reply.code(502).send({ error: { code: 'parse_error', message: 'No JSON in response' } });
      const sim = JSON.parse(match[0].replace(/,\s*([}\]])/g, '$1'));
      return { sim };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return reply.code(502).send({ error: { code: 'creator_error', message: msg } });
    }
  });

  app.post('/v1/creator/edit-environment', async (request, reply) => {
    const body = environmentCreatorSchema.parse(request.body);

    const systemPrompt = `You are a Sims world architect. Return ONLY JSON with rooms and objects.
Schema:
{
  "rooms": [{"name":"...","x":0,"y":0,"w":300,"h":200,"fill":"#aabbcc"}],
  "objects": [{"id":"...","type":"...","label":"...","x":500,"y":300,"radius":24,"color":"#aabbcc","description":"...","effects":{"fun":8}}]
}
Rules:
- Fit inside map 1200x760
- 4-8 rooms, 8-30 objects
- Objects should be meaningful for needs/social/story
- Generic types are allowed; don't hardcode to only base objects.`;

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `${body.prompt}\n\nExisting rooms: ${JSON.stringify(body.context?.existingRooms ?? [])}` },
    ];

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (CREATOR_LLM_API_KEY) headers['Authorization'] = `Bearer ${CREATOR_LLM_API_KEY}`;

    try {
      const response = await fetch(`${CREATOR_LLM_BASE_URL}/chat/completions`, {
        method: 'POST', headers,
        body: JSON.stringify({ model: CREATOR_LLM_MODEL, messages, max_tokens: 1800, temperature: 0.75 }),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        return reply.code(502).send({ error: { code: 'creator_error', message: `Creator LLM ${response.status}`, detail: text.slice(0, 300) } });
      }
      const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const content = data.choices?.[0]?.message?.content;
      if (!content) return reply.code(502).send({ error: { code: 'empty_response' } });
      const cleaned = content.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (!match) return reply.code(502).send({ error: { code: 'parse_error', message: 'No JSON in response' } });
      const environment = JSON.parse(match[0].replace(/,\s*([}\]])/g, '$1'));
      return { environment };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return reply.code(502).send({ error: { code: 'creator_error', message: msg } });
    }
  });
}
