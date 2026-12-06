// POST /api/upload   raw image body → Vercel Blob → { url }
import { put } from '@vercel/blob';
import crypto from 'node:crypto';
import { json, fail } from '../lib/store.js';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

export async function POST(request) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return fail(500, 'Vercel Blob non collegato al progetto');
  const type = (request.headers.get('content-type') || '').split(';')[0].trim();
  const ext = EXT[type];
  if (!ext) return fail(415, 'unsupported');
  const buf = Buffer.from(await request.arrayBuffer());
  if (!buf.length) return fail(400, 'empty');
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 20);
  const blob = await put(`plancia/${hash}.${ext}`, buf, { access: 'public', contentType: type, addRandomSuffix: true });
  return json({ url: blob.url }, 201);
}
