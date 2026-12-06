// /api/thumb?id=…   GET (image) · PUT (raw jpeg/png body)
import { guard, json, fail, getProject, putProject, getThumb, setThumb } from '../lib/store.js';

export async function GET(request) {
  const g = guard(); if (g) return g;
  const id = new URL(request.url).searchParams.get('id') || '';
  const b64 = await getThumb(id);
  if (!b64) return fail(404, 'not found');
  const [type, data] = b64.startsWith('data:') ? [b64.slice(5, b64.indexOf(';')), b64.slice(b64.indexOf(',') + 1)] : ['image/jpeg', b64];
  return new Response(Buffer.from(data, 'base64'), { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=31536000, immutable' } });
}

export async function PUT(request) {
  const g = guard(); if (g) return g;
  const id = new URL(request.url).searchParams.get('id') || '';
  const p = await getProject(id);
  if (!p) return fail(404, 'not found');
  const buf = Buffer.from(await request.arrayBuffer());
  if (!buf.length || buf.length > 1_000_000) return fail(413, 'too large');
  const type = (request.headers.get('content-type') || 'image/jpeg').split(';')[0];
  await setThumb(id, `data:${type};base64,${buf.toString('base64')}`);
  p.thumb = Date.now();
  await putProject(p);
  return json({ ok: true, thumb: p.thumb });
}
