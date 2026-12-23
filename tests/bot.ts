import { readFileSync } from 'node:fs';
import { units } from '../src/sim/items.ts';
import { buildTown, KINDS, type Town } from '../src/sim/town.ts';
import type { MapData } from '../src/sim/mapdata.ts';
import { boardsFor, day, Game, isNight, type Pace, type Stance } from '../src/sim/world.ts';

export const load = (file: string): MapData => JSON.parse(readFileSync(new URL(`../public/towns/${file}.json`, import.meta.url), 'utf8')) as MapData;
export const town = (file = 'evans-city'): Town => buildTown(load(file));

/** Six houses along one road. */
export function hamlet(): Town {
  const m: MapData = { lat: 44, lon: -103, name: 'Hamlet', buildings: [], roads: [{ p: [[-300, 0], [0, 4], [300, 0]], k: 'track', n: 'Farm Road' }], water: [], green: [], rail: [], pois: [] };
  for (const x of [-200, -90, -20, 60, 150, 260]) m.buildings.push({ p: [[x, 15], [x + 12, 15], [x + 12, 25], [x, 25]], t: { building: 'house' } });
  return buildTown(m);
}

export function homeFor(t: Town): number {
  const good = t.buildings.filter((b) => b.area > 100 && Math.hypot(...b.c) < 200);
  return (good.length ? good : t.buildings).toSorted((a, b) => Math.hypot(...a.c) - Math.hypot(...b.c))[0].id;
}

export interface Style { pace: Pace; stance: Stance; nights: boolean; secure: boolean }
export const CAREFUL: Style = { pace: 'sneak', stance: 'quiet', nights: false, secure: true };
export const LOUD: Style = { pace: 'run', stance: 'fight', nights: true, secure: true };

/** `each` is called at the end of every day with the trips sent and the people lost so far. */
export function play(t: Town, seed: number, days: number, s: Style, each?: (day: number, g: Game, sent: number, lost: number) => void): { g: Game; sieges: number; bites: number; empty: number; lost: number } {
  const g = Game.start(t, homeFor(t), seed), w = g.w;
  w.stance = s.stance;
  let sieges = 0, bites = 0, empty = 0, lost = 0, sent = 0, today = day(w.t);
  const seen = new Set<number>();
  while (!w.ended && day(w.t) <= days) {
    for (const p of g.atHome()) if (p.bite !== null || p.hp < 45) g.heal(p.id);
    const fit = g.atHome().filter((p) => p.hp > 55 && p.bite === null).toSorted((a, b) => b.hp - a.hp);
    if (fit.length >= 2 && w.trips.length < 2 && (s.nights || (!isNight(w.t) && w.t % 1440 < 16 * 60)) && g.besieging(w.home) === 0) {
      const team = fit.slice(0, 2).map((p) => p.id);
      const near = t.buildings.toSorted((a, b) => Math.hypot(a.c[0] - t.buildings[w.home].c[0], a.c[1] - t.buildings[w.home].c[1]) - Math.hypot(b.c[0] - t.buildings[w.home].c[0], b.c[1] - t.buildings[w.home].c[1]));
      const claim = s.secure && w.sites.filter((x) => x.mine).length < 7 ? near.find((b) => w.stock.boards >= boardsFor(b.area) + 2 && Object.keys(KINDS[b.kind].gives).length && !g.canSend(b.id, 'secure', team)) : undefined;
      const go = claim ?? near.find((b) => w.sites[b.id].dead < 5 && (!w.sites[b.id].searched || units(w.sites[b.id].loot) > 1) && !g.canSend(b.id, 'search', team));
      if (go && !g.send(go.id, claim ? 'secure' : 'search', team, s.pace)) sent++;
    }
    if (w.ask) g.answer(s.stance === 'fight' ? 0 : -1);
    if (s.stance === 'quiet') for (const m of ['paperguards', 'quilt'] as const) if (!g.canMake(m)) g.make(m);
    const were = w.people.map((p) => p.id);
    g.tick(5);
    lost += were.filter((i) => !g.person(i)).length;
    sieges += g.besieging(w.home) > 0 ? 5 : 0;
    if (w.stock.food === 0) empty += 5;
    for (const p of w.people) if (p.bite !== null) { if (!seen.has(p.id)) bites++; seen.add(p.id); } else seen.delete(p.id);
    if (day(w.t) !== today) { each?.(today, g, sent, lost); today = day(w.t); }
  }
  return { g, sieges, bites, empty, lost };
}
