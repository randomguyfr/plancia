// /api/project?id=…   GET · PUT (save) · PATCH (rename) · DELETE
// /api/project?id=…&action=duplicate   POST
import { guard, json, fail, newId, sanitize, getProject, putProject, deleteProject, getThumb, setThumb, ID_RE } from '../lib/store.js';

const idOf = req => new URL(req.url).searchParams.get('id') || '';

export async function GET(request) {
  const g = guard(); if (g) return g;
  const p = await getProject(idOf(request));
  return p ? json(p) : fail(404, 'not found');
}

export async function PUT(request) {
  const g = guard(); if (g) return g;
  const id = idOf(request);
  const cur = await getProject(id);
  if (!cur) return fail(404, 'not found');
  const body = await request.json().catch(() => null);
  if (!body) return fail(400, 'bad json');
  const next = sanitize({ ...cur, ...body, created: cur.created, thumb: cur.thumb }, id);
  return json(await putProject(next));
}

export async function PATCH(request) {
  const g = guard(); if (g) return g;
  const id = idOf(request);
  const cur = await getProject(id);
  if (!cur) return fail(404, 'not found');
  const body = await request.json().catch(() => ({}));
  if (typeof body.name === 'string') cur.name = body.name.slice(0, 200) || 'Senza titolo';
  cur.updated = Date.now();
  return json(await putProject(cur));
}

export async function DELETE(request) {
  const g = guard(); if (g) return g;
  const id = idOf(request);
  if (!ID_RE.test(id)) return fail(400, 'bad id');
  await deleteProject(id);
  return json({ ok: true });
}

export async function POST(request) {
  const g = guard(); if (g) return g;
  const u = new URL(request.url);
  if (u.searchParams.get('action') !== 'duplicate') return fail(400, 'bad action');
  const cur = await getProject(idOf(request));
  if (!cur) return fail(404, 'not found');
  const nid = newId();
  const copy = sanitize({ ...cur, name: cur.name + ' (copia)', created: Date.now() }, nid);
  const t = await getThumb(cur.id);
  if (t) await setThumb(nid, t); else copy.thumb = 0;
  return json(await putProject(copy), 201);
}
