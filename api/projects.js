// GET  /api/projects        → list
// POST /api/projects        → create
import { guard, json, newId, sanitize, putProject, listProjects } from '../lib/store.js';

export async function GET() {
  return guard() || json(await listProjects());
}

export async function POST(request) {
  const g = guard(); if (g) return g;
  const body = await request.json().catch(() => ({}));
  const p = sanitize(body, newId());
  await putProject(p);
  return json(p, 201);
}
