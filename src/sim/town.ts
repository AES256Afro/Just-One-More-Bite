import { area, centroid, dist, inside, int, pick, rnd, toLine, type Pt, type Rng } from './geo.ts';
import type { MapData } from './mapdata.ts';

export interface Stock { food: number; medicine: number; boards: number; weapons: number }
export const ITEMS = ['food', 'medicine', 'boards', 'weapons'] as const;
export type Item = (typeof ITEMS)[number];
export const stock = (food = 0, medicine = 0, boards = 0, weapons = 0): Stock => ({ food, medicine, boards, weapons });
export const units = (s: Stock): number => s.food + s.medicine + s.boards + s.weapons;

interface KindInfo { crowd: number; label: string; loot: [Stock, Stock]; dead: [number, number]; gives: Partial<Stock>; beds: number }
/** How many of the dead are out on the street because of each building. Homes add a few, busy places more. */
const CROWD: Record<string, number> = { House: 0.13, Apartments: 1.2, Garage: 0, 'Grocery store': 0.8, Clinic: 1.5, School: 2, Church: 0.6, Warehouse: 0.2, 'Police station': 0.8 };
const K = (label: string, lo: Stock, hi: Stock, dead: [number, number], gives: Partial<Stock> = {}, beds = 1): KindInfo => ({ label, loot: [lo, hi], dead, gives, beds, crowd: CROWD[label] ?? 0.3 });
export const KINDS = {
  house: K('House', stock(1, 0, 1), stock(6, 0, 4), [0, 2], { food: 1 }),
  flats: K('Apartments', stock(5, 0, 2), stock(12, 2, 6), [2, 6], { food: 1 }, 4),
  garage: K('Garage', stock(0, 0, 2), stock(1, 0, 5), [0, 1], { boards: 1 }, 0),
  grocery: K('Grocery store', stock(14, 1, 1), stock(24, 2, 4), [2, 6], { food: 3 }),
  restaurant: K('Restaurant', stock(6, 0, 1), stock(12, 1, 3), [1, 4], { food: 2 }),
  pharmacy: K('Pharmacy', stock(1, 3, 0), stock(4, 5, 2), [1, 4], { medicine: 1 }),
  clinic: K('Clinic', stock(1, 4, 1), stock(3, 8, 3), [3, 7], { medicine: 1 }, 2),
  hardware: K('Hardware store', stock(0, 0, 12), stock(2, 1, 20), [1, 4], { boards: 3 }),
  shop: K('Shop', stock(1, 0, 2), stock(6, 1, 6), [0, 4], { boards: 1 }),
  office: K('Office', stock(1, 0, 3), stock(4, 1, 7), [0, 4], { boards: 1 }, 2),
  church: K('Church', stock(3, 0, 5), stock(8, 1, 10), [3, 10], {}, 5),
  school: K('School', stock(6, 1, 6), stock(14, 3, 12), [4, 10], {}, 6),
  police: K('Police station', stock(1, 1, 2), stock(4, 2, 4), [3, 8], { weapons: 1 }, 2),
  firehouse: K('Fire station', stock(2, 2, 4), stock(6, 3, 8), [1, 4], { boards: 1 }, 3),
  warehouse: K('Warehouse', stock(2, 0, 8), stock(10, 1, 18), [1, 6], { boards: 3 }, 2),
  fuel: K('Gas station', stock(4, 0, 1), stock(8, 1, 4), [1, 4], { food: 1 }),
  unknown: K('Large building', stock(2, 0, 3), stock(9, 2, 9), [1, 6], { boards: 1 }, 2),
} as const satisfies Record<string, KindInfo>;
export type Kind = keyof typeof KINDS;

export interface Building { id: number; p: Pt[]; c: Pt; area: number; kind: Kind; guessed: boolean; street: string; node: number }
export interface Road { p: Pt[]; k: string; n: string; w: number }
export interface Graph { x: number[]; y: number[]; adj: number[][] }
export interface Town {
  name: string; radius: number; buildings: Building[]; roads: Road[]; map: MapData; graph: Graph; trees: [number, number, number][]; edge: number[];
}

export const RADIUS = 320;
const WIDTH: Record<string, number> = { motorway: 14, trunk: 12, primary: 9, secondary: 8, tertiary: 7, unclassified: 6, residential: 6, living_street: 5, pedestrian: 5, service: 3.6, track: 2.6, footway: 1.8, path: 1.6, cycleway: 1.8, steps: 1.8 };
const HOUSED = new Set(['tertiary', 'unclassified', 'residential', 'living_street', 'secondary', 'primary']);

export function kindFromTags(t: Record<string, string>): Kind | null {
  const a = t.amenity, s = t.shop, b = t.building;
  if (a === 'pharmacy' || s === 'chemist') return 'pharmacy';
  if (a === 'hospital' || a === 'clinic' || a === 'doctors' || a === 'dentist' || a === 'veterinary' || t.healthcare || b === 'hospital') return 'clinic';
  if (a === 'police' || a === 'prison' || b === 'police') return 'police';
  if (a === 'fire_station' || b === 'fire_station') return 'firehouse';
  if (a === 'place_of_worship' || b === 'church' || b === 'chapel' || b === 'mosque' || b === 'temple' || b === 'synagogue' || b === 'cathedral') return 'church';
  if (a === 'school' || a === 'kindergarten' || a === 'college' || a === 'university' || b === 'school' || b === 'university' || b === 'college' || b === 'kindergarten') return 'school';
  if (a === 'fuel') return 'fuel';
  if (s === 'supermarket' || s === 'convenience' || s === 'greengrocer' || s === 'butcher' || b === 'supermarket') return 'grocery';
  if (s === 'doityourself' || s === 'hardware' || s === 'trade' || s === 'building_materials') return 'hardware';
  if (a === 'restaurant' || a === 'cafe' || a === 'fast_food' || a === 'bar' || a === 'pub' || s === 'bakery' || s === 'confectionery') return 'restaurant';
  if (s || b === 'retail' || b === 'kiosk') return 'shop';
  if (t.office || a === 'bank' || a === 'post_office' || a === 'library' || a === 'townhall' || a === 'courthouse' || b === 'office' || b === 'commercial' || b === 'public' || b === 'civic' || b === 'government') return 'office';
  if (b === 'garage' || b === 'garages' || b === 'shed' || b === 'carport' || b === 'roof' || b === 'hut') return 'garage';
  if (b === 'apartments' || b === 'dormitory' || b === 'hotel' || t.tourism === 'hotel') return 'flats';
  if (b === 'industrial' || b === 'warehouse' || b === 'barn' || b === 'hangar' || b === 'farm_auxiliary') return 'warehouse';
  if (b === 'house' || b === 'detached' || b === 'residential' || b === 'terrace' || b === 'semidetached_house' || b === 'bungalow' || b === 'cabin' || b === 'farm') return 'house';
  return null;
}

/** Coarse grid, so that finding what is near a point does not scan the whole town. */
class Near<T> {
  private cells = new Map<string, T[]>();
  add(p: Pt[], v: T): void {
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
    for (let i = Math.floor(Math.min(...xs) / 40); i <= Math.floor(Math.max(...xs) / 40); i++)
      for (let j = Math.floor(Math.min(...ys) / 40); j <= Math.floor(Math.max(...ys) / 40); j++) {
        const k = `${i},${j}`, c = this.cells.get(k);
        if (c) c.push(v); else this.cells.set(k, [v]);
      }
  }
  at(q: Pt): Set<T> {
    const out = new Set<T>(), a = Math.floor(q[0] / 40), b = Math.floor(q[1] / 40);
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (const v of this.cells.get(`${i},${j}`) ?? []) out.add(v);
    return out;
  }
}

function buildGraph(roads: Road[]): Graph {
  const g: Graph = { x: [], y: [], adj: [] }, ids = new Map<string, number>();
  const node = (x: number, y: number): number => {
    const k = `${Math.round(x * 10)},${Math.round(y * 10)}`;
    let i = ids.get(k);
    if (i === undefined) { i = g.x.length; ids.set(k, i); g.x.push(x); g.y.push(y); g.adj.push([]); }
    return i;
  };
  const LIMIT = RADIUS + 45;
  for (const r of roads) for (let i = 1; i < r.p.length; i++) {
    const a = r.p[i - 1], b = r.p[i], n = Math.max(1, Math.ceil(dist(a, b) / 10));
    for (let s = 0; s < n; s++) {
      const x0 = a[0] + ((b[0] - a[0]) * s) / n, y0 = a[1] + ((b[1] - a[1]) * s) / n;
      const x1 = a[0] + ((b[0] - a[0]) * (s + 1)) / n, y1 = a[1] + ((b[1] - a[1]) * (s + 1)) / n;
      if (Math.hypot(x0, y0) > LIMIT || Math.hypot(x1, y1) > LIMIT) continue;
      const u = node(x0, y0), v = node(x1, y1);
      if (u !== v && !g.adj[u].includes(v)) { g.adj[u].push(v); g.adj[v].push(u); }
    }
  }
  // Keep the largest connected part: anyone placed elsewhere could never walk home.
  const part = new Int32Array(g.x.length).fill(-1);
  let best = -1, bestSize = 0;
  for (let s = 0; s < g.x.length; s++) {
    if (part[s] >= 0) continue;
    const q = [s]; part[s] = s;
    for (let h = 0; h < q.length; h++) for (const v of g.adj[q[h]]) if (part[v] < 0) { part[v] = s; q.push(v); }
    if (q.length > bestSize) { bestSize = q.length; best = s; }
  }
  const map = new Int32Array(g.x.length).fill(-1), out: Graph = { x: [], y: [], adj: [] };
  for (let i = 0; i < g.x.length; i++) if (part[i] === best) { map[i] = out.x.length; out.x.push(g.x[i]); out.y.push(g.y[i]); }
  for (let i = 0; i < g.x.length; i++) if (part[i] === best) out.adj.push(g.adj[i].map((v) => map[v]));
  return out;
}

export function nearestNode(g: Graph, q: Pt): number {
  let b = 0, d = Infinity;
  for (let i = 0; i < g.x.length; i++) {
    const e = (g.x[i] - q[0]) ** 2 + (g.y[i] - q[1]) ** 2;
    if (e < d) { d = e; b = i; }
  }
  return b;
}

const MIN_BUILDINGS = 3;
/** Below this a place counts as countryside: nothing is invented to fill it with shops, and gardens feed more. */
export const COUNTRY = 40;

export function buildTown(map: MapData): Town {
  const s: Rng = { rng: Math.round(map.lat * 1000) * 7919 + Math.round(map.lon * 1000) };
  const roads: Road[] = map.roads.map((r) => ({ ...r, w: WIDTH[r.k] ?? 5 }));
  const graph = buildGraph(roads);
  if (graph.x.length < 8) throw new Error('There is no road here to walk on. Pick a place near a road.');

  const roadNear = new Near<Road>();
  for (const r of roads) for (let i = 1; i < r.p.length; i++) roadNear.add([r.p[i - 1], r.p[i]], r);
  const roadGap = (q: Pt): number => { let d = 40; for (const r of roadNear.at(q)) d = Math.min(d, toLine(q, r.p) - r.w / 2); return d; };
  const bNear = new Near<Pt[]>();
  const wall = (q: Pt): number => { let d = 40; for (const p of bNear.at(q)) d = Math.min(d, inside(q, p) ? 0 : toLine(q, p, true)); return d; };

  type Draft = { p: Pt[]; kind: Kind | null; guessed: boolean };
  const drafts: Draft[] = [];
  for (const b of map.buildings) { bNear.add(b.p, b.p); drafts.push({ p: b.p, kind: kindFromTags(b.t), guessed: false }); }
  for (const poi of map.pois) {
    const k = kindFromTags(poi.t);
    if (!k) continue;
    const d = drafts.find((x) => inside(poi.p, x.p));
    if (d && (!d.kind || d.kind === 'shop' || d.kind === 'office')) d.kind = k;
  }

  const blocked = (q: Pt): boolean =>
    map.green.some((p) => inside(q, p)) || map.water.some((w) => (w.closed && inside(q, w.p)) || toLine(q, w.p) < 12) || map.rail.some((p) => toLine(q, p) < 12);
  // OpenStreetMap is missing houses in many places. Fill empty frontage only where the mapping is thin.
  for (const r of roads) {
    if (!HOUSED.has(r.k)) continue;
    for (let i = 1; i < r.p.length; i++) {
      const a = r.p[i - 1], b = r.p[i], l = dist(a, b);
      if (l < 14) continue;
      const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
      for (let d = 8; d < l - 6; d += 17) for (const side of [1, -1]) {
        const off = r.w / 2 + 12 + rnd(s) * 3, w = 4 + rnd(s), h = 5.5 + rnd(s) * 1.5, skip = rnd(s) > 0.86;
        const q: Pt = [a[0] + ux * d - uy * off * side, a[1] + uy * d + ux * off * side];
        if (skip || Math.hypot(...q) > RADIUS + 30) continue;
        const around = drafts.reduce((n, x) => n + (!x.guessed && Math.abs(x.p[0][0] - q[0]) < 45 && Math.abs(x.p[0][1] - q[1]) < 45 ? 1 : 0), 0);
        if (around > 5 || roadGap(q) < 6.5 || wall(q) < 9 || blocked(q)) continue;
        const p = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Pt[]).map(([e, f]): Pt => [q[0] + ux * e * w - uy * f * h, q[1] + uy * e * w + ux * f * h]);
        bNear.add(p, p);
        drafts.push({ p, kind: 'house', guessed: true });
      }
    }
  }

  const buildings: Building[] = [];
  for (const d of drafts) {
    const c = centroid(d.p), ar = area(d.p);
    if (Math.hypot(...c) > RADIUS || ar < 18) continue;
    let street = '', gap = 60;
    for (const r of roadNear.at(c)) if (r.n) { const e = toLine(c, r.p); if (e < gap) { gap = e; street = r.n; } }
    const kind = d.kind ?? (ar < 45 ? 'garage' : ar < 260 ? 'house' : 'unknown');
    buildings.push({ id: buildings.length, p: d.p, c, area: ar, kind, guessed: d.guessed, street, node: nearestNode(graph, c) });
  }
  if (buildings.length < MIN_BUILDINGS) throw new Error('There are hardly any buildings here. Pick a place with at least a few.');
  // A town without food, medicine or boards cannot be survived, so turn a building into each missing one.
  for (const need of ['grocery', 'pharmacy', 'hardware'] as Kind[]) {
    if (buildings.length < COUNTRY) break;
    if (buildings.some((b) => b.kind === need)) continue;
    const soft = (b: Building): boolean => b.kind === 'unknown' || b.kind === 'shop' || b.kind === 'office';
    const pool = buildings.filter(soft).length ? buildings.filter(soft) : buildings.filter((b) => b.kind === 'house');
    if (pool.length) pick(s, pool).kind = need;
  }

  const trees: Town['trees'] = [];
  const treeNear = new Near<Pt>();
  for (let i = 0; i < 2200 && trees.length < 520; i++) {
    const q: Pt = [int(s, -400, 400) + rnd(s), int(s, -400, 400) + rnd(s)];
    if (roadGap(q) < 3.5 || wall(q) < 4 || map.water.some((w) => (w.closed && inside(q, w.p)) || toLine(q, w.p) < 6) || map.rail.some((p) => toLine(q, p) < 6)) continue;
    if ([...treeNear.at(q)].some((o) => dist(o, q) < 8)) continue;
    treeNear.add([q], q);
    trees.push([q[0], q[1], 2 + rnd(s) * 1.6]);
  }
  let far = 0;
  for (let i = 0; i < graph.x.length; i++) far = Math.max(far, Math.hypot(graph.x[i], graph.y[i]));
  const edge = graph.x.map((_, i) => i).filter((i) => Math.hypot(graph.x[i], graph.y[i]) > far * 0.85);
  return { name: map.name, radius: RADIUS, buildings, roads, map, graph, trees, edge };
}

/** next[i] is the neighbor of i on the shortest way to the target node. */
export class Ways {
  private g: Graph;
  private cache = new Map<number, Int32Array>();
  constructor(g: Graph) { this.g = g; }
  to(target: number): Int32Array {
    const hit = this.cache.get(target);
    if (hit) return hit;
    const { x, y, adj } = this.g, n = x.length;
    const d = new Float64Array(n).fill(Infinity), next = new Int32Array(n).fill(-1);
    const heap: [number, number][] = [[0, target]];
    d[target] = 0; next[target] = target;
    while (heap.length) {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          const l = 2 * i + 1; if (l >= heap.length) break;
          const c = l + 1 < heap.length && heap[l + 1][0] < heap[l][0] ? l + 1 : l;
          if (heap[c][0] >= heap[i][0]) break;
          [heap[c], heap[i]] = [heap[i], heap[c]]; i = c;
        }
      }
      const [du, u] = top;
      if (du > d[u]) continue;
      for (const v of adj[u]) {
        const e = du + Math.hypot(x[u] - x[v], y[u] - y[v]);
        if (e >= d[v]) continue;
        d[v] = e; next[v] = u; heap.push([e, v]);
        for (let i = heap.length - 1; i > 0;) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; }
      }
    }
    if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(target, next);
    return next;
  }
  path(from: number, target: number): number[] {
    const next = this.to(target), out = [from];
    for (let i = from; i !== target && out.length < 5000;) { i = next[i]; if (i < 0) break; out.push(i); }
    return out;
  }
}
