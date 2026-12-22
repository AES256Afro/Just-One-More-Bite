import type { Pt } from './geo.ts';

/** Map data around one point, in metres from that point, x east and y south. */
export interface MapData {
  lat: number; lon: number; name: string;
  buildings: { p: Pt[]; t: Record<string, string> }[];
  roads: { p: Pt[]; k: string; n: string }[];
  water: { p: Pt[]; closed: boolean }[];
  green: Pt[][];
  rail: Pt[][];
  pois: { p: Pt; t: Record<string, string> }[];
}

/** 0.005 degrees is about 550 m north to south. Only this rounded point ever leaves the browser. */
export const GRID = 0.005;
export const snap = (v: number): number => Math.round(Math.round(v / GRID) * GRID * 1000) / 1000;

export const HALF = 370;

export function overpassQuery(lat: number, lon: number): string {
  const dy = HALF / 110574, dx = HALF / (111320 * Math.cos((lat * Math.PI) / 180));
  const b = [lat - dy, lon - dx, lat + dy, lon + dx].map((v) => v.toFixed(5)).join(',');
  const parts = [
    'way["building"]', 'relation["building"]', 'way["highway"]', 'way["railway"="rail"]', 'way["waterway"]',
    'way["natural"="water"]', 'way["leisure"~"^(park|pitch|garden|playground)$"]', 'way["landuse"~"^(cemetery|grass|forest|meadow|recreation_ground)$"]',
    'way["amenity"="parking"]', 'node["amenity"]', 'node["shop"]', 'node["office"]',
  ];
  return `[out:json][timeout:25];(${parts.map((p) => `${p}(${b});`).join('')});out tags geom;`;
}

interface LL { lat: number; lon: number }
interface El { type: string; lat?: number; lon?: number; tags?: Record<string, string>; geometry?: (LL | null)[]; members?: { role: string; geometry?: (LL | null)[] }[] }

const KEEP = ['building', 'amenity', 'shop', 'office', 'healthcare', 'tourism', 'leisure'];
const ROADS = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian|footway|path|track|cycleway|steps)(_link)?$/;

export function compact(raw: { elements: El[] }, lat: number, lon: number, name: string): MapData {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180);
  const pt = (g: LL): Pt => [Math.round((g.lon - lon) * kx * 10) / 10, Math.round((lat - g.lat) * 1105740) / 10];
  const line = (g?: (LL | null)[]): Pt[] => (g ?? []).filter((q): q is LL => q !== null).map(pt);
  const ring = (g?: (LL | null)[]): Pt[] => {
    const p = line(g);
    return p.length > 3 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1] ? p.slice(0, -1) : [];
  };
  const tags = (t: Record<string, string>): Record<string, string> => Object.fromEntries(KEEP.filter((k) => t[k]).map((k) => [k, t[k]]));
  const m: MapData = { lat, lon, name, buildings: [], roads: [], water: [], green: [], rail: [], pois: [] };
  for (const e of raw.elements) {
    const t = e.tags ?? {};
    if (e.type === 'node') {
      if (e.lat !== undefined && e.lon !== undefined) m.pois.push({ p: pt({ lat: e.lat, lon: e.lon }), t: tags(t) });
    } else if (t.building && t.building !== 'no') {
      const rings = e.type === 'relation' ? (e.members ?? []).filter((x) => x.role === 'outer').map((x) => ring(x.geometry)) : [ring(e.geometry)];
      for (const p of rings) if (p.length > 2) m.buildings.push({ p, t: tags(t) });
    } else if (t.highway) {
      const p = line(e.geometry);
      if (ROADS.test(t.highway) && t.area !== 'yes' && p.length > 1) m.roads.push({ p, k: t.highway.replace('_link', ''), n: t.name ?? '' });
    } else if (t.railway) m.rail.push(line(e.geometry));
    else if (t.waterway || t.natural === 'water') {
      const r = ring(e.geometry);
      m.water.push(t.natural === 'water' && r.length ? { p: r, closed: true } : { p: line(e.geometry), closed: false });
    } else {
      const r = ring(e.geometry);
      if (r.length && t.amenity !== 'parking') m.green.push(r);
    }
  }
  return m;
}
