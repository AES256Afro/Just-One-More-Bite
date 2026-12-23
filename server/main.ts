import { createServer, type ServerResponse } from 'node:http';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { compact, overpassQuery, snap } from '../src/sim/mapdata.ts';

const env = process.env;
const PORT = Number(env.PORT ?? 8410);
const HOST = env.HOST ?? '127.0.0.1';
const DATA = resolve(env.DATA_DIR ?? 'data');
const DIST = resolve(import.meta.dirname, '../dist');
const OVERPASS = (env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter').split(',').map((s) => s.trim());
const GEOCODER = env.GEOCODER_URL ?? 'https://nominatim.openstreetmap.org/search';
const AGENT = env.CONTACT ? `JustOneMoreBite/0.1 (${env.CONTACT})` : 'JustOneMoreBite/0.1';
const MAX_FILES = 3000;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json',
};

class Problem extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** One upstream call at a time with a gap: both public services ask for no more than one request a second. */
function lane(gapMs: number, maxWaiting: number) {
  let tail: Promise<unknown> = Promise.resolve(), waiting = 0;
  return <T>(job: () => Promise<T>): Promise<T> => {
    if (waiting >= maxWaiting) return Promise.reject(new Problem(503, 'Many people are loading places right now. Try again in a minute.'));
    waiting++;
    const run = tail.then(job).finally(() => { waiting--; });
    tail = run.catch(() => undefined).then(() => new Promise((r) => setTimeout(r, gapMs)));
    return run;
  };
}
const mapLane = lane(1000, 12), findLane = lane(1100, 12);

async function cached(kind: string, key: string, make: () => Promise<unknown>): Promise<string> {
  const dir = join(DATA, kind), file = join(dir, `${key}.json`);
  try { return await readFile(file, 'utf8'); } catch { /* not cached yet */ }
  const text = JSON.stringify(await make());
  await mkdir(dir, { recursive: true });
  const names = await readdir(dir);
  if (names.length >= MAX_FILES) {
    const aged = await Promise.all(names.map(async (n) => ({ n, t: (await stat(join(dir, n))).mtimeMs })));
    aged.sort((a, b) => a.t - b.t);
    await Promise.all(aged.slice(0, 200).map((x) => unlink(join(dir, x.n))));
  }
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file);
  return text;
}

const running = new Map<string, Promise<string>>();
function once(key: string, make: () => Promise<string>): Promise<string> {
  let p = running.get(key);
  if (!p) { p = make().finally(() => running.delete(key)); running.set(key, p); }
  return p;
}

async function town(lat: number, lon: number): Promise<string> {
  const key = `${lat.toFixed(3)}_${lon.toFixed(3)}`;
  return once(`town ${key}`, () => cached('towns', key, () => mapLane(async () => {
    // The public service fails often for a few seconds at a time, so try each address up to four times.
    for (const [i, url] of Array.from({ length: 4 }, () => OVERPASS).flat().entries()) {
      if (i) await new Promise((res) => setTimeout(res, 3000 + i * 1500));
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'User-Agent': AGENT }, body: new URLSearchParams({ data: overpassQuery(lat, lon) }), signal: AbortSignal.timeout(30_000) });
        if (r.ok) {
          const raw = await r.json() as Parameters<typeof compact>[0] & { remark?: string };
          if (!raw.remark && raw.elements.length) return compact(raw, lat, lon, '');
          if (!raw.remark) throw new Problem(404, 'There is nothing on the map there. Pick a place nearer a town.');
        }
      } catch (e) { if (e instanceof Problem) throw e; }
    }
    throw new Problem(502, 'The map service is not answering. Try again in a minute, or play one of the built-in towns.');
  })));
}

async function find(q: string): Promise<string> {
  const key = Buffer.from(q.toLowerCase()).toString('base64url').slice(0, 180);
  return once(`find ${key}`, () => cached('places', key, () => findLane(async () => {
    const u = new URL(GEOCODER);
    u.search = new URLSearchParams({ q, format: 'jsonv2', limit: '6', 'accept-language': 'en' }).toString();
    const r = await fetch(u, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!r?.ok) throw new Problem(502, 'The place search is not answering. Try again in a minute.');
    const list = await r.json() as { lat: string; lon: string; display_name: string }[];
    return list.map((x) => ({ lat: Number(x.lat), lon: Number(x.lon), name: x.display_name }));
  })));
}

function send(res: ServerResponse, status: number, type: string, body: string | Buffer, cache = 'no-store'): void {
  res.writeHead(status, {
    'Content-Type': type, 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
  });
  res.end(body);
}

createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Problem(405, 'Only GET is supported.');
    const u = new URL(req.url ?? '/', 'http://localhost');
    if (u.pathname === '/api/health') return send(res, 200, 'application/json', '{"ok":true}');
    if (u.pathname === '/api/town') {
      const a = u.searchParams.get('lat'), b = u.searchParams.get('lon');
      const lat = Number(a), lon = Number(b);
      if (!a || !b || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 84 || Math.abs(lon) > 180) throw new Problem(400, 'That is not a place on the map.');
      return send(res, 200, 'application/json', await town(snap(lat), snap(lon)));
    }
    if (u.pathname === '/api/find') {
      const q = (u.searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ');
      if (q.length < 2 || q.length > 120) throw new Problem(400, 'Type a town, a street or a postcode.');
      return send(res, 200, 'application/json', await find(q));
    }
    if (u.pathname.startsWith('/api/')) throw new Problem(404, 'Not found.');
    const rel = normalize(decodeURIComponent(u.pathname)).replace(/^\/+/, '') || 'index.html';
    const file = resolve(DIST, rel);
    if (!file.startsWith(DIST + '/')) throw new Problem(404, 'Not found.');
    const body = await readFile(file).catch(() => { throw new Problem(404, 'Not found.'); });
    send(res, 200, TYPES[extname(file)] ?? 'application/octet-stream', body, rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  } catch (e) {
    if (e instanceof Problem) return send(res, e.status, 'application/json', JSON.stringify({ error: e.message }));
    // Requests carry a place, so only the error is logged, never the URL.
    console.error(e instanceof URIError || e instanceof TypeError ? e.message : e);
    send(res, e instanceof URIError ? 400 : 500, 'application/json', '{"error":"Something went wrong on the server."}');
  }
}).listen(PORT, HOST, () => console.log(`Just One More Bite on http://${HOST}:${PORT}`));
// As the first process in a container Node ignores these unless told otherwise, and `docker stop` would wait for its timeout and kill it.
for (const sign of ['SIGTERM', 'SIGINT'] as const) process.once(sign, () => process.exit(0));
