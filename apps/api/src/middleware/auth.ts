import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthUser } from '../types.js';

const jwksUrl = process.env.SUPABASE_JWKS_URL;
const jwtSecret = process.env.SUPABASE_JWT_SECRET;
const issuer = process.env.SUPABASE_JWT_ISSUER;
const audience = process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated';

const jwks = jwksUrl ? createRemoteJWKSet(new URL(jwksUrl)) : null;

async function verifyToken(token: string): Promise<AuthUser> {
  if (jwtSecret) {
    const secret = new TextEncoder().encode(jwtSecret);
    const { payload } = await jwtVerify(token, secret, { issuer, audience });
    return {
      id: String(payload.sub),
      email: typeof payload.email === 'string' ? payload.email : undefined,
      role: typeof payload.role === 'string' ? payload.role : undefined,
    };
  }

  if (!jwks) {
    throw new Error('No JWT validation strategy configured');
  }

  const { payload } = await jwtVerify(token, jwks, { issuer, audience });
  return {
    id: String(payload.sub),
    email: typeof payload.email === 'string' ? payload.email : undefined,
    role: typeof payload.role === 'string' ? payload.role : undefined,
  };
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const authHeader = request.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    reply.code(401).send({ error: { code: 'unauthorized', message: 'Missing bearer token' } });
    return;
  }

  try {
    request.user = await verifyToken(token);
  } catch {
    reply.code(401).send({ error: { code: 'unauthorized', message: 'Invalid token' } });
  }
}
