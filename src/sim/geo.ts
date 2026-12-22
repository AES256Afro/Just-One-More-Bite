export type Pt = [number, number];

export const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function centroid(p: Pt[]): Pt {
  let a = 0, x = 0, y = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i], r = p[(i + 1) % p.length];
    const c = q[0] * r[1] - r[0] * q[1];
    a += c; x += (q[0] + r[0]) * c; y += (q[1] + r[1]) * c;
  }
  if (Math.abs(a) < 1e-6) return p[0];
  return [x / (3 * a), y / (3 * a)];
}

export function area(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i], r = p[(i + 1) % p.length];
    a += q[0] * r[1] - r[0] * q[1];
  }
  return Math.abs(a) / 2;
}

export function inside(q: Pt, p: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

export function toSegment(q: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1;
  const u = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l));
  return Math.hypot(q[0] - a[0] - u * dx, q[1] - a[1] - u * dy);
}

export function toLine(q: Pt, p: Pt[], closed = false): number {
  let d = Infinity;
  for (let i = 1; i < p.length; i++) d = Math.min(d, toSegment(q, p[i - 1], p[i]));
  if (closed && p.length > 2) d = Math.min(d, toSegment(q, p[p.length - 1], p[0]));
  return d;
}

export interface Rng { rng: number }

/** mulberry32. The state lives on the object that owns it, so a save resumes the same sequence. */
export function rnd(s: Rng): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const int = (s: Rng, lo: number, hi: number): number => lo + Math.floor(rnd(s) * (hi - lo + 1));
export const pick = <T>(s: Rng, a: readonly T[]): T => a[Math.floor(rnd(s) * a.length)];
