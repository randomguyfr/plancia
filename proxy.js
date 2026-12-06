// Password protection for the whole app (set APP_PASSWORD in Vercel → Settings → Environment Variables).
import { next } from '@vercel/functions';

export default function proxy(request) {
  const pass = process.env.APP_PASSWORD;
  if (!pass) return next();
  const h = request.headers.get('authorization') || '';
  if (h.startsWith('Basic ')) {
    try {
      const [, ...rest] = atob(h.slice(6)).split(':');
      if (rest.join(':') === pass) return next();
    } catch {}
  }
  return new Response('Password richiesta', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Plancia", charset="UTF-8"' } });
}
