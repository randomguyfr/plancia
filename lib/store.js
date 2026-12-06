// Storage layer: Upstash Redis for projects/thumbs, Vercel Blob for images.
import { Redis } from '@upstash/redis';
import crypto from 'node:crypto';

const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
export const redis = url && token ? new Redis({ url, token, automaticDeserialization: false }) : null;

export const ID_RE = /^[a-z0-9]{8,32}$/;
export const newId = () => crypto.randomBytes(8).toString('hex');

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
export const fail = (status, error) => json({ error }, status);

export function guard() {
  if (!redis) return fail(500, 'Redis non configurato: collega Upstash Redis al progetto Vercel');
  return null;
}

const K = { proj: id => 'plancia:p:' + id, thumb: id => 'plancia:t:' + id, metas: 'plancia:metas' };

export function meta(p) {
  return { id: p.id, name: p.name, created: p.created, updated: p.updated, count: (p.items || []).length, thumb: p.thumb || 0 };
}
export function sanitize(p, id) {
  return {
    id, name: String(p.name || 'Senza titolo').slice(0, 200),
    created: p.created || Date.now(), updated: Date.now(),
    view: p.view && typeof p.view === 'object' ? p.view : null,
    items: Array.isArray(p.items) ? p.items : [], thumb: p.thumb || 0, v: 1,
  };
}

export async function getProject(id) {
  if (!ID_RE.test(id)) return null;
  const s = await redis.get(K.proj(id));
  return s ? JSON.parse(s) : null;
}
export async function putProject(p) {
  await redis.pipeline().set(K.proj(p.id), JSON.stringify(p)).hset(K.metas, { [p.id]: JSON.stringify(meta(p)) }).exec();
  return meta(p);
}
export async function listProjects() {
  const raw = (await redis.hgetall(K.metas)) || {};
  let vals;
  if (Array.isArray(raw)) { vals = []; for (let i = 1; i < raw.length; i += 2) vals.push(raw[i]); }
  else vals = Object.values(raw);
  const out = [];
  for (const v of vals) { try { out.push(typeof v === 'string' ? JSON.parse(v) : v); } catch {} }
  return out.sort((a, b) => b.updated - a.updated);
}
export async function deleteProject(id) {
  await redis.pipeline().del(K.proj(id)).del(K.thumb(id)).hdel(K.metas, id).exec();
}
export async function getThumb(id) { return redis.get(K.thumb(id)); }
export async function setThumb(id, b64) { await redis.set(K.thumb(id), b64); }
