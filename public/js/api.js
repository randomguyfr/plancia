async function j(r) {
  if (r.status === 401) { location.reload(); throw new Error('auth'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
  return r.json();
}
const H = { 'Content-Type': 'application/json' };
const P = id => '/api/project?id=' + encodeURIComponent(id);

// Downscale big images so uploads stay under the serverless body limit (~4.5 MB).
async function prepare(file) {
  const MAX_BYTES = 3.8 * 1024 * 1024, MAX_SIDE = 2560;
  if (file.type === 'image/svg+xml' || file.type === 'image/gif' && file.size < MAX_BYTES) return file;
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return file; }
  const side = Math.max(bmp.width, bmp.height);
  if (file.size <= MAX_BYTES && side <= MAX_SIDE) { bmp.close?.(); return file; }
  const s = Math.min(1, MAX_SIDE / side);
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close?.();
  for (const q of [0.9, 0.8, 0.7, 0.6]) {
    const b = await new Promise(r => cv.toBlob(r, 'image/webp', q));
    if (b && b.size <= MAX_BYTES) return b;
  }
  return new Promise(r => cv.toBlob(r, 'image/jpeg', 0.6));
}

export const api = {
  list: () => fetch('/api/projects').then(j),
  get: id => fetch(P(id)).then(j),
  create: (data = {}) => fetch('/api/projects', { method: 'POST', headers: H, body: JSON.stringify(data) }).then(j),
  save: (id, data, keepalive = false) => fetch(P(id), { method: 'PUT', headers: H, body: JSON.stringify(data), keepalive }).then(j),
  rename: (id, name) => fetch(P(id), { method: 'PATCH', headers: H, body: JSON.stringify({ name }) }).then(j),
  remove: id => fetch(P(id), { method: 'DELETE' }).then(j),
  duplicate: id => fetch(P(id) + '&action=duplicate', { method: 'POST' }).then(j),
  thumbUrl: (id, v) => `/api/thumb?id=${encodeURIComponent(id)}&v=${v}`,
  thumb: (id, blob) => fetch('/api/thumb?id=' + encodeURIComponent(id), { method: 'PUT', headers: { 'Content-Type': blob.type || 'image/jpeg' }, body: blob }).then(j),
  upload: async file => { const b = await prepare(file); return fetch('/api/upload', { method: 'POST', headers: { 'Content-Type': b.type || file.type }, body: b }).then(j); },
  unfurl: url => fetch('/api/unfurl?url=' + encodeURIComponent(url)).then(j),
};
