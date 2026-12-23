import { int, pick, rnd, type Rng } from './geo.ts';
import { count, describe, GEAR, ITEMS, put, stock, units, type Stock } from './items.ts';
import type { Building } from './town.ts';
import type { Game, Person, Site } from './world.ts';

export const FLOOR = 0, WALL = 1, DOOR = 2, BOX = 3, EXIT = 4;
export const NOISE_MAX = 10, SNEAK = 4, RUN = 9, TURN_MINUTES = 2;

export interface Room {
  w: number; h: number; tile: number[]; zone: number[]; seen: boolean[]; exit: number;
  boxes: { at: number; loot: Stock; open: boolean }[];
  folk: { id: number; at: number; ap: number }[];
  dead: { id: number; at: number; awake: boolean }[];
  noise: number; turn: number; say: string;
}

export const steps = (r: Room, i: number): number[] => {
  const x = i % r.w, o: number[] = [];
  if (x > 0) o.push(i - 1);
  if (x < r.w - 1) o.push(i + 1);
  if (i >= r.w) o.push(i - r.w);
  if (i < r.w * (r.h - 1)) o.push(i + r.w);
  return o;
};
const open = (t: number): boolean => t === FLOOR || t === DOOR || t === EXIT;

export function reach(r: Room, from: number, blocked: Set<number>, limit = Infinity): Map<number, number> {
  const prev = new Map<number, number>([[from, -1]]);
  let edge = [from];
  for (let n = 0; n < limit && edge.length; n++) {
    const next: number[] = [];
    for (const i of edge) for (const j of steps(r, i)) if (open(r.tile[j]) && !prev.has(j) && !blocked.has(j)) { prev.set(j, i); next.push(j); }
    edge = next;
  }
  return prev;
}
export function trail(prev: Map<number, number>, to: number): number[] {
  const o: number[] = [];
  for (let i = to; i !== -1; i = prev.get(i)!) o.unshift(i);
  return o;
}

export function makeRoom(s: Rng, b: Building, site: Site, people: Person[]): Room {
  const xs = b.p.map((q) => q[0]), ys = b.p.map((q) => q[1]);
  const wide = Math.max(...xs) - Math.min(...xs), tall = Math.max(...ys) - Math.min(...ys);
  const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(v)));
  const w = clamp(8 + Math.max(wide, tall) / 3.2, 11, 20), h = clamp(7 + Math.min(wide, tall) / 3.5, 9, 14);
  const r: Room = { w, h, tile: new Array(w * h).fill(FLOOR), zone: [], seen: [], exit: 0, boxes: [], folk: [], dead: [], noise: 0, turn: 1, say: 'Tap a floor tile to move. Quiet steps make no noise.' };
  const at = (x: number, y: number): number => y * w + x;
  for (let x = 0; x < w; x++) { r.tile[at(x, 0)] = WALL; r.tile[at(x, h - 1)] = WALL; }
  for (let y = 0; y < h; y++) { r.tile[at(0, y)] = WALL; r.tile[at(w - 1, y)] = WALL; }
  r.exit = at(int(s, 2, w - 3), h - 1);
  r.tile[r.exit] = EXIT;

  // Split into rooms. A wall may not end against a door, or that door would open onto it.
  const gate = (i: number): boolean => r.tile[i] === DOOR || r.tile[i] === EXIT;
  const split = (x0: number, y0: number, x1: number, y1: number): void => {
    const rw = x1 - x0 + 1, rh = y1 - y0 + 1;
    if (rw * rh < 34) return;
    const vert = rw > rh || (rw === rh && rnd(s) < 0.5);
    if ((vert ? rw : rh) < 7) return;
    for (let k = 0; k < 8; k++) {
      if (vert) {
        const x = int(s, x0 + 3, x1 - 3);
        if (gate(at(x, y0 - 1)) || gate(at(x, y1 + 1))) continue;
        for (let y = y0; y <= y1; y++) r.tile[at(x, y)] = WALL;
        r.tile[at(x, int(s, y0, y1))] = DOOR;
        split(x0, y0, x - 1, y1); split(x + 1, y0, x1, y1);
      } else {
        const y = int(s, y0 + 3, y1 - 3);
        if (gate(at(x0 - 1, y)) || gate(at(x1 + 1, y))) continue;
        for (let x = x0; x <= x1; x++) r.tile[at(x, y)] = WALL;
        r.tile[at(int(s, x0, x1), y)] = DOOR;
        split(x0, y0, x1, y - 1); split(x0, y + 1, x1, y1);
      }
      return;
    }
  };
  split(1, 1, w - 2, h - 2);

  r.zone = r.tile.map(() => -1);
  let zones = 0;
  for (let i = 0; i < r.tile.length; i++) if (r.tile[i] === FLOOR && r.zone[i] < 0) {
    const q = [i]; r.zone[i] = zones;
    for (let k = 0; k < q.length; k++) for (const j of steps(r, q[k])) if (r.tile[j] === FLOOR && r.zone[j] < 0) { r.zone[j] = zones; q.push(j); }
    zones++;
  }
  r.seen = new Array(zones).fill(false);
  const entry = r.zone[r.exit - w];
  r.seen[entry] = true;

  const wanted = clamp((units(site.loot) + units(site.hidden)) / 2.2, 4, 11);
  const floor = (): number[] => r.tile.map((t, i) => (t === FLOOR ? i : -1)).filter((i) => i >= 0);
  for (let k = 0; k < 160 && r.boxes.length < wanted; k++) {
    const i = pick(s, floor());
    if (i === r.exit - w || steps(r, i).some(gate)) continue;
    r.tile[i] = BOX;
    const usable = (j: number): boolean => steps(r, j).some((k) => open(r.tile[k]));
    if (!usable(i) || r.boxes.some((b) => !usable(b.at)) || reach(r, r.exit, new Set()).size < r.tile.filter(open).length) { r.tile[i] = FLOOR; continue; }
    r.boxes.push({ at: i, loot: stock(), open: false });
  }
  for (const it of ITEMS) for (let n = count(site.loot, it) + count(site.hidden, it); n > 0; n--) put(pick(s, r.boxes).loot, it);

  const start = [...reach(r, r.exit, new Set()).keys()].filter((i) => r.tile[i] === FLOOR && r.zone[i] === entry);
  people.forEach((p, i) => r.folk.push({ id: p.id, at: start[Math.min(i, start.length - 1)], ap: 2 }));
  const taken = new Set(r.folk.map((f) => f.at));
  const deep = floor().filter((i) => r.zone[i] !== entry), any = floor().filter((i) => !start.slice(0, 14).includes(i));
  for (let i = 0; i < Math.min(site.dead, 12); i++) {
    const free = (deep.length ? deep : any).filter((j) => !taken.has(j));
    if (!free.length) break;
    const j = pick(s, free); taken.add(j);
    r.dead.push({ id: i + 1, at: j, awake: false });
  }
  return r;
}

/** Plays the turn-based search on top of a running game. All orders return a reason when they are refused. */
export class Inside {
  g: Game;
  constructor(g: Game) { this.g = g; }
  get room(): Room { return this.g.w.inside!.room; }
  get site(): number { return this.g.trip(this.g.w.inside!.trip)!.to; }
  private blocked(except = -1): Set<number> {
    return new Set([...this.room.folk.filter((f) => f.id !== except).map((f) => f.at), ...this.room.dead.map((d) => d.at)]);
  }
  who(id: number) { return this.room.folk.find((f) => f.id === id); }
  /** Everywhere this move reaches. People let each other past, so it includes tiles where one of them stands. */
  options(id: number, run: boolean): Map<number, number> {
    const f = this.who(id);
    return f && f.ap > 0 ? reach(this.room, f.at, new Set(this.room.dead.map((d) => d.at)), run ? RUN : SNEAK) : new Map();
  }
  /** The tiles this move can end on. */
  ends(id: number, run: boolean): number[] { return [...this.options(id, run).keys()].filter((i) => !this.room.folk.some((f) => f.at === i)); }
  beside(id: number, i: number): boolean { const f = this.who(id); return !!f && steps(this.room, f.at).includes(i); }

  /** The shut shelf in sight with the shortest walk, or failing that the nearest door to a room nobody has seen, and the way there. */
  next(id: number): { box: boolean; way: number[] } | null {
    const r = this.room, f = this.who(id);
    if (!f) return null;
    const o = reach(r, f.at, new Set()), lit = (i: number): boolean => r.zone[i] >= 0 && r.seen[r.zone[i]], dark = (i: number): boolean => r.zone[i] >= 0 && !r.seen[r.zone[i]];
    const nearest = (to: number[]): number[] | undefined => to.filter((i) => o.has(i) && !r.folk.some((x) => x !== f && x.at === i)).map((i) => trail(o, i)).sort((a, b) => a.length - b.length)[0];
    const box = nearest(r.boxes.filter((b) => !b.open).flatMap((b) => steps(r, b.at).filter(lit)));
    if (box) return { box: true, way: box };
    const door = nearest(r.tile.flatMap((t, i) => (t === DOOR && steps(r, i).some(lit) && steps(r, i).some(dark) ? [i] : [])));
    return door ? { box: false, way: door } : null;
  }

  /** Walks toward the next shelf or door, as far as one move goes. */
  go(id: number, run: boolean): string | null {
    const to = this.next(id), ends = this.ends(id, run);
    if (!to) return 'There is nothing left to open.';
    const at = to.way.findLast((i) => ends.includes(i));
    return at === undefined ? 'There is no way past.' : this.move(id, at, run);
  }

  move(id: number, to: number, run: boolean): string | null {
    const f = this.who(id), r = this.room;
    if (!f || f.ap < 1) return 'No moves left this turn.';
    const o = this.options(id, run);
    if (r.folk.some((x) => x.at === to)) return 'Someone is standing there.';
    if (!o.has(to)) return run ? 'Too far, even running.' : 'Too far for quiet steps. Try running.';
    for (const i of trail(o, to)) this.see(i);
    f.at = to; f.ap--;
    if (run) this.loud(2);
    r.say = run ? 'Running is loud.' : 'Quiet steps.';
    this.wake();
    return null;
  }
  private see(i: number): void {
    const r = this.room;
    for (const j of [i, ...steps(r, i)]) if (r.zone[j] >= 0 && (r.tile[i] === DOOR || j === i)) r.seen[r.zone[j]] = true;
  }

  /** Whether there is a point in this person using a shelf: it is still shut, or holds something they have room for or would put on. */
  useful(id: number, at: number): boolean {
    const b = this.room.boxes.find((x) => x.at === at), p = this.g.person(id);
    return !!b && !!p && (!b.open || (units(b.loot) > 0 && (units(p.bag) < this.g.room(p) || ITEMS.some((i) => count(b.loot, i) > 0 && this.g.wants(p, i)))));
  }

  search(id: number, at: number): string | null {
    const f = this.who(id), r = this.room, b = r.boxes.find((x) => x.at === at), p = this.g.person(id);
    if (!f || !b || !p) return 'Nothing there.';
    if (!this.beside(id, at)) return 'Stand next to it first.';
    if (f.ap < 1) return 'No moves left this turn.';
    if (b.open && units(b.loot) === 0) return 'It is empty.';
    if (!this.useful(id, at)) return `${p.name}'s bag is full.`;
    const here = ITEMS.filter((i) => count(b.loot, i)).sort((x, y) => this.g.wish(x) - this.g.wish(y));
    f.ap--; b.open = true;
    const got = stock();
    for (const i of here) while (count(b.loot, i) && this.g.take(p, i, b.loot)) { put(b.loot, i, -1); put(got, i); }
    r.say = units(got) ? `${p.name} took ${describe(got)}.${units(b.loot) ? ` Left: ${describe(b.loot)}.` : ''}` : units(b.loot) ? `Left, for want of space: ${describe(b.loot)}.` : 'Empty.';
    this.loud(1);
    this.wake();
    return null;
  }

  hit(id: number, dead: number): string | null {
    const f = this.who(id), r = this.room, d = r.dead.find((x) => x.id === dead), p = this.g.person(id);
    if (!f || !d || !p) return 'Nothing there.';
    if (!this.beside(id, d.at)) return 'Stand next to it first.';
    if (f.ap < 1) return 'No moves left this turn.';
    f.ap--;
    // Catching one that has not noticed you is nearly sure, which is what makes sneaking pay.
    const gun = p.gear.hand && GEAR[p.gear.hand].loud;
    if (rnd(this.g.w) < this.odds(id, d.awake)) { r.dead = r.dead.filter((x) => x !== d); this.g.w.killed++; r.say = `${p.name} put it down.`; this.g.struck(p, this.g.town.buildings[this.site].c, this.site); }
    else { d.awake = true; r.say = `${p.name} missed.`; }
    this.loud(gun ? 6 : 1);
    this.wake();
    return null;
  }

  odds(id: number, awake: boolean): number { const p = this.g.person(id); return Math.min(0.99, 0.6 + 0.25 * (p ? this.g.fight(p) : 0) + (awake ? 0 : 0.15)); }

  private loud(n: number): void { this.room.noise = Math.min(NOISE_MAX, this.room.noise + n); }

  private wake(): void {
    const r = this.room;
    for (const d of r.dead) {
      if (d.awake) continue;
      const near = r.folk.some((f) => {
        const gap = Math.abs((f.at % r.w) - (d.at % r.w)) + Math.abs(Math.floor(f.at / r.w) - Math.floor(d.at / r.w));
        return (r.zone[f.at] === r.zone[d.at] && gap <= (r.noise >= 4 ? 7 : 3)) || (r.noise >= 7 && gap <= 9);
      });
      if (near) d.awake = true;
    }
  }

  endTurn(): void {
    const g = this.g, w = g.w, r = this.room, site = this.site;
    this.wake();
    const where = 'inside';
    for (const d of r.dead) {
      if (!d.awake || !w.inside) continue;
      const others = new Set([...r.dead.filter((x) => x !== d).map((x) => x.at), ...r.folk.map((f) => f.at)]);
      const adjacent = (): { id: number; at: number } | undefined => r.folk.find((f) => steps(r, f.at).includes(d.at));
      if (!adjacent()) {
        const o = reach(r, d.at, others);
        let best: number[] | null = null;
        for (const f of r.folk) for (const j of steps(r, f.at)) if (o.has(j)) { const p = trail(o, j); if (!best || p.length < best.length) best = p; }
        if (best) d.at = best[Math.min(3, best.length - 1)];
      }
      const f = adjacent(), p = f && g.person(f.id);
      if (f && p && rnd(w) < 0.45) {
        g.hurt(p, int(w, 8, 16), 0.12, where, site);
        r.say = `${p.name} was hit.`;
        if (!w.inside) return;
        r.folk = r.folk.filter((x) => g.person(x.id));
      }
    }
    if (!r.folk.length) { g.w.inside = null; return; }
    if (r.noise >= NOISE_MAX) {
      // Loud enough for the street: whoever was near on the map comes in, and nobody else.
      const b = g.town.buildings[site], close = w.dead.filter((d) => Math.hypot(d.x - b.c[0], d.y - b.c[1]) < 70).slice(0, 4);
      const free = [...reach(r, r.exit, this.blocked()).keys()];
      let n = 0;
      for (const d of close) { const j = free[n]; if (j === undefined) break; r.dead.push({ id: 1000 + d.id, at: j, awake: true }); w.dead = w.dead.filter((x) => x !== d); n++; }
      r.say = n ? `The noise carried. ${n} came in from the street.` : 'The noise carried, but nobody was close enough to hear.';
      r.noise = 4;
    } else r.noise = Math.max(0, r.noise - 1);
    r.turn++;
    for (const f of r.folk) f.ap = 2;
    g.tick(TURN_MINUTES);
  }

  canLeave(): string | null {
    const r = this.room, o = reach(r, r.exit, new Set(r.dead.map((d) => d.at)), 5);
    const far = r.folk.filter((f) => !o.has(f.at));
    return far.length ? `${far.map((f) => this.g.person(f.id)?.name).join(' and ')} must get closer to the way out.` : null;
  }
  leave(): string | null {
    const no = this.canLeave();
    if (!no) this.g.leaveRooms();
    return no;
  }
}
