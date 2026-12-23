import { ITEMS, SLOTS } from './items.ts';
import type { MapData } from './mapdata.ts';
import { KEEPS, MOMENTS } from './moments.ts';
import { buildTown, type Town } from './town.ts';
import { day, PACE, SAVE_VERSION, upgrade, type World } from './world.ts';

/** One saved game. `at` is when it was last stored, and is missing in games from 0.1.0. */
export interface Save { map: MapData; world: World; at?: number }

const GAME = 'just-one-more-bite';
/** The built-in towns make files of 60 to 160 KB, and a game hardly grows with time. */
export const FILE_LIMIT = 8_000_000;

export const packFile = (s: Save): string => JSON.stringify({ game: GAME, ...s });
export function fileName(s: Save): string {
  const town = s.map.name.split(',')[0].normalize('NFD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  return `${GAME}-${town || 'game'}-day-${day(s.world.t)}.json`;
}

// ---- checking a file that could have come from anywhere
type Rule = (v: unknown) => boolean;
const num: Rule = (v) => typeof v === 'number' && Number.isFinite(v);
const yes: Rule = (v) => typeof v === 'boolean';
const str: Rule = (v) => typeof v === 'string' && v.length < 600;
const or = (...r: Rule[]): Rule => (v) => r.some((f) => f(v));
const is = (...a: unknown[]): Rule => (v) => a.includes(v);
const none = is(null);
const list = (r: Rule, most = 60_000): Rule => (v) => Array.isArray(v) && v.length <= most && v.every(r);
const whole = (from: number, below: number): Rule => (v) => Number.isInteger(v) && (v as number) >= from && (v as number) < below;
const open = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const shape = (o: Record<string, Rule>): Rule => (v) => open(v) && Object.entries(o).every(([k, r]) => r(v[k]));
/** Every key has to be a known one, and is allowed to be missing. */
const some = (keys: readonly string[], r: Rule): Rule => (v) => open(v) && Object.entries(v).every(([k, x]) => keys.includes(k) && r(x));

const point: Rule = (v) => Array.isArray(v) && v.length === 2 && v.every(num);
const line = list(point), tags: Rule = (v) => open(v) && Object.values(v).every(str);
const mapRule = shape({
  lat: num, lon: num, name: str, buildings: list(shape({ p: line, t: tags })), roads: list(shape({ p: line, k: str, n: str })),
  water: list(shape({ p: line, closed: yes })), green: list(line), rail: list(line), pois: list(shape({ p: point, t: tags })),
});

function worldRule(town: Town): Rule {
  const site = whole(0, town.buildings.length), node = whole(0, town.graph.x.length), maybeNode = whole(-1, town.graph.x.length), count = whole(0, 1e9), id = whole(-1, 1e12);
  const goods = some(ITEMS, count), stock: Rule = (v) => goods(v) && shape({ food: count, medicine: count, boards: count })(v);
  const slots = Object.keys(SLOTS), tile = whole(0, 1000);
  const room = shape({
    w: whole(1, 40), h: whole(1, 40), tile: list(whole(0, 5)), zone: list(whole(-1, 400)), seen: list(yes), exit: tile, noise: num, turn: num, say: str,
    boxes: list(shape({ at: tile, loot: stock, open: yes })), folk: list(shape({ id, at: tile, ap: num })), dead: list(shape({ id, at: tile, awake: yes })),
  });
  return shape({
    v: is(SAVE_VERSION), rng: num, t: num, home: site, stock, nextId: count, ended: yes, killed: count, startDead: count, stance: is('quiet', 'fight'),
    people: list(shape({ id, name: str, hp: num, bite: or(none, num), bag: stock, trip: or(none, id), gear: some(slots, is(...ITEMS)), fixed: list(is(...slots)) }), 500),
    trips: list(shape({
      id, people: list(id, 500), to: site, job: is('search', 'rooms', 'secure', 'move'), pace: is(...Object.keys(PACE)), phase: is('out', 'work', 'back'),
      path: line, at: count, x: num, y: num, left: num, total: num, fighting: yes, boards: count, began: num, moment: num,
    }), 500),
    dead: list(shape({ id, x: num, y: num, node, next: node, mode: is('drift', 'heard', 'hunt', 'siege'), goal: id, spot: maybeNode, timer: num }), 2000),
    sites: list(shape({ loot: stock, hidden: goods, dead: count, searched: yes, visited: yes, mine: yes, wall: num, wallMax: num, met: yes })),
    notes: list(shape({ t: num, text: str, bad: yes, site: or(none, site) }), 500),
    inside: or(none, shape({ trip: id, room })),
    ask: or(none, shape({ id: is(...MOMENTS.map((m) => m.id)), trip: or(none, id), site, who: id, other: or(none, id), until: num })),
    story: shape({ seen: list(str), keeps: list(is(...Object.keys(KEEPS))), cat: str, askedAt: num, lostAt: num }),
  });
}

/** Rebuilds the town, brings an older game up to date and checks that all of it can be played. Throws a sentence for the player. */
export function restore(s: Save): Save & { town: Town } {
  const broken = 'This game is damaged and cannot be opened.';
  if (!open(s) || !open(s.world) || !mapRule(s.map)) throw new Error(broken);
  if (typeof s.world.v === 'number' && s.world.v > SAVE_VERSION) throw new Error('This game was saved by a newer version. Reload the page to get that version, then open it again.');
  try {
    const town = buildTown(s.map);
    if (!Array.isArray(s.world.sites) || s.world.sites.length !== town.buildings.length) throw new Error(broken);
    const world = upgrade(town, s.world), known = new Set(world.trips.map((t) => t.id));
    const linked = world.people.every((p) => p.trip === null || known.has(p.trip)) && world.trips.every((t) => t.people.length > 0 && t.path.length > 1 && t.people.every((i) => world.people.some((p) => p.id === i && p.trip === t.id)));
    if (!worldRule(town)(world) || !linked || (world.inside && !known.has(world.inside.trip))) throw new Error(broken);
    return { map: s.map, world, town, ...(num(s.at) ? { at: s.at } : {}) };
  } catch { throw new Error(broken); }
}

export function openFile(text: string): Save & { town: Town } {
  let v: unknown;
  try { v = JSON.parse(text); } catch { v = null; }
  if (!open(v) || v.game !== GAME) throw new Error('This is not a saved game from Just One More Bite.');
  return restore(v as unknown as Save);
}
