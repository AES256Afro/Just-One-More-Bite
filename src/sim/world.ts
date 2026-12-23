import { dist, int, pick, rnd, type Pt, type Rng } from './geo.ts';
import { COUNTRY, KINDS, nearestNode, Ways, type Town } from './town.ts';
import { makeRoom, type Room } from './interior.ts';
import { ARMOR, count, describe, findsIn, GEAR, isGear, ITEMS, pour, put, RECIPES, SLOTS, stock, units, worn, type Gear, type GearId, type Item, type Slot, type Stock } from './items.ts';
import { draw as drawMoment, MOMENTS, type Keep, type Scene } from './moments.ts';

export type Pace = 'sneak' | 'walk' | 'run';
export type Job = 'search' | 'rooms' | 'secure' | 'move';
export type Stance = 'quiet' | 'fight';

/** Metres per game minute, and how far away the dead notice someone at that pace. */
export const PACE: Record<Pace, { label: string; speed: number; seen: number }> = {
  sneak: { label: 'Sneak', speed: 8, seen: 9 },
  walk: { label: 'Walk', speed: 13, seen: 24 },
  run: { label: 'Run', speed: 21, seen: 42 },
};
export const BAG = 6;
/** Share of a sound that gets out through the walls. */
const MUFFLE = 0.65;
/** What people searching alone find of what is there. The rest stays hidden until the player goes in room by room. */
export const ALONE = 0.72;
/** How often a trip has a small moment in it, how often that one asks something, and the least time between two questions. */
const MOMENT = 0.3, ASKS = 0.45, ASK_GAP = 10 * 60;
export const BITE_MINUTES = 24 * 60;
export const DAWN = 6 * 60, DUSK = 19 * 60;

export interface Person {
  id: number; name: string; hp: number; bite: number | null; bag: Stock; trip: number | null; gear: Gear;
  /** Slots the player has set. People leave these as they are and see to the others themselves. */
  fixed: Slot[];
}
export interface Site {
  loot: Stock;
  /** Missed by people who searched alone. */
  hidden: Partial<Stock>;
  dead: number; searched: boolean; visited: boolean; mine: boolean; wall: number; wallMax: number;
  /** Whether anyone hiding here has been looked for. It happens once per building. */
  met: boolean;
}
export interface Trip {
  id: number; people: number[]; to: number; job: Job; pace: Pace; phase: 'out' | 'work' | 'back';
  path: Pt[]; at: number; x: number; y: number; left: number; total: number; fighting: boolean; boards: number;
  began: number;
  /** Minutes before the work is done at which something small happens, as a share of the work. 0 is never. */
  moment: number;
}
export interface Dead {
  id: number; x: number; y: number; node: number; next: number;
  /** drift: wandering. heard: walking to a sound. hunt: sees a trip. siege: at a building it saw or heard people in. */
  mode: 'drift' | 'heard' | 'hunt' | 'siege'; goal: number; spot: number; timer: number;
}
export interface Note { t: number; text: string; bad: boolean; site: number | null }
export interface Ask { id: string; trip: number | null; site: number; who: number; other: number | null; until: number }
/** Small things people remember. None of it changes the odds of anything. */
export interface Story { seen: string[]; keeps: Keep[]; cat: string; askedAt: number; lostAt: number }
export const SAVE_VERSION = 2;
export interface World extends Rng {
  v: number; ask: Ask | null; story: Story;
  t: number; home: number; stock: Stock; people: Person[]; trips: Trip[]; dead: Dead[]; sites: Site[]; notes: Note[];
  stance: Stance; nextId: number; ended: boolean; killed: number; inside: { trip: number; room: Room } | null; startDead: number;
}

const NAMES = ['Dana', 'Marcus', 'Ines', 'Theo', 'Ruth', 'Omar', 'Priya', 'Sam', 'Lena', 'Joel', 'Mei', 'Caleb', 'Nadia', 'Felix', 'Rosa', 'Kofi', 'Greta', 'Idris', 'Wren', 'Tomas', 'Yuki', 'Bea', 'Hugo', 'Zara'];

export const clock = (t: number): string => `${String(Math.floor((t / 60) % 24)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const day = (t: number): number => Math.floor(t / 1440) + 1;
export const isNight = (t: number): boolean => { const m = t % 1440; return m < DAWN || m >= DUSK; };
export const boardsFor = (area: number): number => Math.max(3, Math.min(14, Math.round(3 + area / 90)));
/** People who arrive quietly catch the dead inside unaware. */
const STEALTH: Record<Pace, number> = { sneak: 0.22, walk: 0, run: -0.2 };
const wallFor = (area: number): number => Math.round(70 + Math.min(80, area / 12));

export class Game {
  town: Town;
  ways: Ways;
  w: World;

  constructor(town: Town, w: World) { this.town = town; this.w = w; this.ways = new Ways(town.graph); }

  static start(town: Town, home: number, seed: number): Game {
    const w: World = {
      v: SAVE_VERSION, ask: null, story: newStory(),
      rng: seed | 0, t: 7 * 60, home, stock: stock(14, 2, 10, { bat: 1, tape: 2, paper: 4 }), people: [], trips: [], dead: [], sites: [], notes: [],
      stance: 'quiet', nextId: 1, ended: false, killed: 0, inside: null, startDead: 0,
    };
    const g = new Game(town, w);
    for (const b of town.buildings) {
      const k = KINDS[b.kind], size = Math.max(0.6, Math.min(1.6, Math.sqrt(b.area / 200)));
      const loot = stock();
      for (const i of ['food', 'medicine', 'boards'] as const) loot[i] = Math.round(int(w, k.loot[0][i], k.loot[1][i]) * (i === 'food' ? size * 0.62 : i === 'boards' ? size : 1));
      findsIn(w, b.kind, loot);
      w.sites.push({ loot, hidden: {}, dead: int(w, k.dead[0], k.dead[1]), searched: false, visited: false, mine: false, wall: 0, wallMax: 0, met: false });
    }
    const h = w.sites[home], hb = town.buildings[home];
    Object.assign(h, { loot: stock(), dead: 0, searched: true, visited: true, mine: true, met: true, wall: wallFor(hb.area), wallMax: wallFor(hb.area) });
    for (let i = 0; i < 4; i++) g.addPerson();
    g.outfit();
    // The dead are whoever used to be here, so a hamlet has a few and a downtown has many, near the places people used.
    const crowd = town.buildings.reduce((x, b) => x + KINDS[b.kind].crowd, 0);
    w.startDead = Math.max(1, Math.min(90, Math.round(crowd)));
    for (let i = 0; i < w.startDead; i++) {
      let roll = rnd(w) * crowd, from = town.buildings[0];
      for (const b of town.buildings) { roll -= KINDS[b.kind].crowd; if (roll <= 0) { from = b; break; } }
      if (dist(from.c, hb.c) > 50) g.addDead(from.node); else g.addDead(pick(w, town.edge));
    }
    g.note(`You are in the ${KINDS[hb.kind].label.toLowerCase()}. Nobody out there knows yet.`, false, home);
    return g;
  }

  // ---- lookups
  person(id: number): Person | undefined { return this.w.people.find((p) => p.id === id); }
  atHome(): Person[] { return this.w.people.filter((p) => p.trip === null); }
  trip(id: number): Trip | undefined { return this.w.trips.find((t) => t.id === id); }
  tripTo(site: number): Trip | undefined { return this.w.trips.find((t) => t.to === site && t.phase !== 'back'); }
  beds(): number { return this.w.sites.reduce((n, s, i) => n + (s.mine ? KINDS[this.town.buildings[i].kind].beds + (i === this.w.home ? 4 : 0) : 0), 0); }
  besieging(site: number): number { return this.w.dead.filter((d) => d.mode === 'siege' && d.goal === site).length; }
  daily(): Stock {
    const s = stock();
    this.w.sites.forEach((x, i) => { if (x.mine) for (const [k, v] of Object.entries(KINDS[this.town.buildings[i].kind].gives) as [Item, number][]) put(s, k, this.town.buildings.length < COUNTRY && k === 'food' ? v * 2 : v); });
    return s;
  }
  route(site: number, from = this.w.home): Pt[] {
    const a = this.town.buildings[from], b = this.town.buildings[site], g = this.town.graph;
    return [a.c, ...this.ways.path(a.node, b.node).map((i): Pt => [g.x[i], g.y[i]]), b.c];
  }
  minutesTo(site: number, pace: Pace): number {
    const p = this.route(site);
    let d = 0;
    for (let i = 1; i < p.length; i++) d += dist(p[i - 1], p[i]);
    return Math.round(d / PACE[pace].speed);
  }
  jobMinutes(site: number, job: Job, people: number): number {
    const a = this.town.buildings[site].area;
    if (job === 'search') return Math.round((20 + Math.min(70, a / 14)) / Math.max(1, Math.sqrt(people)));
    if (job === 'secure') return Math.round((40 + boardsFor(a) * 9) / Math.max(1, people));
    return 0;
  }
  /** How far along a trip is from door to door, and the minutes left if nothing gets in the way. */
  progress(t: Trip): { done: number; left: number } {
    const speed = PACE[t.pace].speed;
    let d = 0, at: Pt = [t.x, t.y];
    if (t.phase !== 'work') for (const q of t.path.slice(t.at + 1)) { d += dist(at, q); at = q; }
    let left = d / speed;
    if (t.phase === 'out') left += this.jobMinutes(t.to, t.job, t.people.length);
    if (t.phase === 'work') left += Math.max(0, t.left);
    if (t.phase !== 'back' && t.job !== 'move') left += this.minutesTo(t.to, t.pace);
    const gone = this.w.t - t.began;
    return { done: gone / Math.max(1, gone + left), left };
  }
  /** Door to door, for the button that sends them. */
  tripMinutes(site: number, job: Job, people: number, pace: Pace): number { return this.minutesTo(site, pace) * 2 + this.jobMinutes(site, job, people); }

  // ---- gear
  room(p: Person): number { return BAG + (p.gear.back ? GEAR[p.gear.back].bag ?? 0 : 0); }
  /** 0 with bare hands, about 1 with a good club. */
  fight(p: Person): number { return p.gear.hand ? GEAR[p.gear.hand].hit ?? 0 : 0; }
  /** One pair of loud shoes gives the whole team away. */
  hush(ids: number[]): number { return Math.max(...ids.map((i) => { const x = this.person(i)?.gear.extra; return x ? GEAR[x].hush ?? 1 : 1; }), 0) || 1; }
  sight(t: Trip): number { return Math.max(85, ...t.people.map((i) => { const x = this.person(i)?.gear.extra; return x ? GEAR[x].sight ?? 0 : 0; })); }
  /** People at home see to themselves: empty slots first, then anything better that is lying around. */
  outfit(): void { equip(this.w.stock, this.atHome(), []); }
  /** What these people would leave with, without changing anything. */
  kitFor(ids: number[]): Person[] {
    const people = this.atHome().map((p) => ({ ...p, gear: { ...p.gear } }));
    equip({ ...this.w.stock }, people, ids);
    return people.filter((p) => ids.includes(p.id));
  }
  /** Everything at home that fits a slot, with who has it on. */
  choices(id: number, slot: Slot): { item: GearId; free: number; on: string[] }[] {
    const others = this.atHome().filter((p) => p.id !== id);
    return ITEMS.filter(isGear).filter((i) => GEAR[i].slot === slot)
      .map((item) => ({ item, free: count(this.w.stock, item), on: others.filter((p) => p.gear[slot] === item).map((p) => p.name) }))
      .filter((c) => c.free || c.on.length);
  }
  /** The player's word on one slot: a piece of gear, nothing, or "auto" to let them see to it again. */
  wear(id: number, slot: Slot, what: GearId | 'none' | 'auto'): string | null {
    const p = this.person(id), w = this.w;
    if (!p || p.trip !== null) return 'They have to be home.';
    p.fixed = p.fixed.filter((s) => s !== slot);
    if (what !== 'auto') {
      const old = p.gear[slot];
      if (what !== 'none' && old !== what) {
        const from = count(w.stock, what) ? null : this.atHome().find((q) => q !== p && q.gear[slot] === what);
        if (from === undefined) return 'There is none at home.';
        if (from) { delete from.gear[slot]; from.fixed = from.fixed.filter((s) => s !== slot); } else put(w.stock, what, -1);
      }
      if (old && old !== what) put(w.stock, old);
      if (what === 'none') delete p.gear[slot]; else p.gear[slot] = what;
      p.fixed.push(slot);
    }
    this.outfit();
    return null;
  }
  /** Counts what is on someone too, because everyone puts on the best knife long before a spear is made from it. */
  have(i: Item): number { return count(this.w.stock, i) + (isGear(i) ? this.wearers(i).length : 0); }
  private wearers(i: GearId): Person[] { const s = GEAR[i].slot; return this.atHome().filter((p) => p.gear[s] === i && !p.fixed.includes(s)); }
  canMake(make: GearId): string | null {
    const r = RECIPES.find((x) => x.make === make);
    if (!r) return 'Nobody knows how.';
    if (!this.atHome().length) return 'Nobody is home to do it.';
    const short = ITEMS.filter((i) => this.have(i) < count(r.needs, i));
    return short.length ? `You need ${describe(Object.fromEntries(short.map((i) => [i, count(r.needs, i) - this.have(i)])))} more.` : null;
  }
  make(make: GearId): string | null {
    const no = this.canMake(make), w = this.w;
    if (no) return no;
    const needs = RECIPES.find((x) => x.make === make)!.needs;
    for (const i of ITEMS) for (let n = count(needs, i); n > 0; n--) {
      if (count(w.stock, i)) put(w.stock, i, -1);
      else if (isGear(i)) delete this.wearers(i)[0].gear[GEAR[i].slot];
    }
    put(w.stock, make);
    this.outfit();
    return null;
  }
  /** What to pick up first. Things there is plenty of at home are left for last. */
  wish(i: Item): number {
    const w = this.w, n = w.people.length;
    if (i === 'medicine') return 0;
    if (isGear(i)) { const s = GEAR[i].slot, all = ITEMS.filter(isGear).filter((x) => GEAR[x].slot === s).reduce((c, x) => c + count(w.stock, x), 0) + w.people.filter((p) => p.gear[s]).length; return all < n ? 1 : 6; }
    if (i === 'food') return 2;
    if (i === 'boards') return 4;
    return count(w.stock, i) < 6 ? 3 : 5;
  }
  /** Puts something on if it beats what they have there, or in the bag. `rest` is where the old piece goes when the bag is full. */
  take(p: Person, i: Item, rest: Stock): boolean {
    if (this.wants(p, i)) {
      const s = GEAR[i as GearId].slot, old = p.gear[s];
      p.gear[s] = i as GearId;
      if (old) put(units(p.bag) < this.room(p) ? p.bag : rest, old);
      return true;
    }
    if (units(p.bag) >= this.room(p)) return false;
    put(p.bag, i);
    return true;
  }
  wants(p: Person, i: Item): boolean {
    if (!isGear(i)) return false;
    const s = GEAR[i].slot, old = p.gear[s];
    return !p.fixed.includes(s) && GEAR[i].rank > (old ? GEAR[old].rank : 0);
  }
  /** After putting one of the dead down: the noise it made, and whether the weapon held. */
  struck(p: Person, at: Pt, site: number): void {
    const i = p.gear.hand;
    if (!i) return;
    const g = GEAR[i];
    if (g.loud) this.noise(at, g.loud, site);
    if (rnd(this.w) >= (g.wear ?? 0)) return;
    this.drop(p, 'hand');
    this.note(g.loud ? `${p.name}'s ${worn(i)} is empty.` : `${p.name}'s ${worn(i)} broke.`, false, site < 0 ? null : site);
    const spare = ITEMS.find((x) => count(p.bag, x) && this.wants(p, x) && GEAR[x as GearId].slot === 'hand') as GearId | undefined;
    if (spare) { put(p.bag, spare, -1); p.gear.hand = spare; }
  }
  private drop(p: Person, s: Slot): void { delete p.gear[s]; p.fixed = p.fixed.filter((x) => x !== s); }

  /** What someone outside could tell. Exact once your people have been in. */
  deadGuess(site: number): string {
    const s = this.w.sites[site];
    if (s.visited) return s.dead === 0 ? 'None' : `${s.dead}`;
    const lo = Math.max(0, s.dead - 1 - (site % 2)), hi = s.dead + 1 + ((site >> 1) % 2);
    return `${lo} to ${hi}`;
  }

  // ---- orders
  canSend(site: number, job: Job, ids: number[]): string | null {
    const s = this.w.sites[site], w = this.w;
    if (w.ended) return 'The game is over.';
    if (!ids.length) return 'Pick at least one person.';
    if (this.tripTo(site)) return 'Someone is already on this.';
    if (ids.some((i) => { const p = this.person(i); return !p || p.trip !== null; })) return 'They are out already.';
    if ((job === 'search' || job === 'rooms') && (s.mine || (s.searched && s.dead === 0 && units(s.loot) === 0 && (job === 'search' || units(s.hidden) === 0)))) return 'There is nothing left to find.';
    if (job === 'secure') {
      if (s.mine) return 'This is already yours.';
      if (!s.searched || s.dead > 0) return 'Search it and clear it first.';
      const need = boardsFor(this.town.buildings[site].area);
      if (w.stock.boards < need) return `You need ${need} boards and have ${w.stock.boards}.`;
    }
    if (job === 'move') {
      if (!s.mine || site === w.home) return 'Secure it first.';
      if (w.trips.length) return 'Wait until everyone is home.';
    }
    return null;
  }

  send(site: number, job: Job, ids: number[], pace: Pace): string | null {
    const w = this.w;
    if (job === 'move') ids = this.atHome().map((p) => p.id);
    const no = this.canSend(site, job, ids);
    if (no) return no;
    const boards = job === 'secure' ? boardsFor(this.town.buildings[site].area) : 0;
    w.stock.boards -= boards;
    const c = this.town.buildings[w.home].c;
    const trip: Trip = { id: w.nextId++, people: ids, to: site, job, pace, phase: 'out', path: this.route(site), at: 0, x: c[0], y: c[1], left: 0, total: 0, fighting: false, boards, began: w.t,
      moment: (job === 'search' || job === 'secure') && rnd(w) < MOMENT ? 0.2 + rnd(w) * 0.6 : 0 };
    equip(w.stock, this.atHome(), ids);
    for (const id of ids) this.person(id)!.trip = trip.id;
    w.trips.push(trip);
    return null;
  }

  recall(id: number): void {
    const t = this.trip(id);
    if (!t || t.phase === 'back' || this.w.inside?.trip === id) return;
    this.turnBack(t);
  }

  setPace(id: number, pace: Pace): void { const t = this.trip(id); if (t) t.pace = pace; }

  heal(id: number): string | null {
    const p = this.person(id), w = this.w;
    if (!p || p.trip !== null) return 'They have to be home.';
    if (w.stock.medicine < 1) return 'No medicine left.';
    if (p.bite === null && p.hp > 95) return 'They are fine.';
    w.stock.medicine--;
    if (p.bite !== null) this.note(`${p.name} got medicine in time. The bite is clean.`, false, w.home);
    p.bite = null; p.hp = Math.min(100, p.hp + 35);
    return null;
  }

  reinforceCost(site: number): string | null {
    const s = this.w.sites[site];
    if (!s.mine) return 'This is not yours.';
    if (s.wall >= 300) return 'It cannot get any stronger.';
    if (this.w.stock.boards < 2) return 'You need 2 boards.';
    if (site === this.w.home && !this.atHome().length) return 'Nobody is home to do it.';
    if (site !== this.w.home) return 'Make this home to strengthen it.';
    return null;
  }
  reinforce(site: number): string | null {
    const no = this.reinforceCost(site);
    if (no) return no;
    const s = this.w.sites[site];
    this.w.stock.boards -= 2;
    s.wall = Math.min(300, s.wall + 25); s.wallMax = Math.max(s.wallMax, s.wall);
    this.noise(this.town.buildings[site].c, 30, site);
    return null;
  }

  // ---- the dead
  addDead(node: number): Dead {
    const g = this.town.graph;
    const d: Dead = { id: this.w.nextId++, x: g.x[node], y: g.y[node], node, next: node, mode: 'drift', goal: -1, spot: -1, timer: int(this.w, 0, 60) };
    this.w.dead.push(d);
    return d;
  }

  /**
   * The only thing besides sight that moves the dead. They walk to where the sound was, not to where people are,
   * and give up if they hear nothing more. Only those almost at the wall can tell which building it came from.
   */
  noise(at: Pt, loud: number, site: number): void {
    const r = site >= 0 ? loud * MUFFLE : loud, spot = nearestNode(this.town.graph, at);
    const occupied = site >= 0 && (this.w.sites[site].mine || this.w.trips.some((t) => t.to === site && t.phase === 'work'));
    for (const d of this.w.dead) {
      if (d.mode === 'hunt') continue;
      const e = dist([d.x, d.y], at);
      if (e > r) continue;
      if (occupied && e < 20) { d.mode = 'siege'; d.goal = site; d.spot = this.town.buildings[site].node; d.timer = Math.max(d.timer, 60); }
      else if (d.mode !== 'siege') { d.mode = 'heard'; d.spot = spot; d.timer = 40; }
    }
  }

  private stepDead(dt: number): void {
    const w = this.w, g = this.town.graph, night = isNight(w.t);
    const live = w.trips.filter((t) => t.phase !== 'work'), seen = new Map(w.trips.map((t) => [t.id, PACE[t.pace].seen * this.hush(t.people)]));
    for (const d of w.dead) {
      if (d.mode !== 'hunt') {
        for (const t of live) if (dist([d.x, d.y], [t.x, t.y]) < seen.get(t.id)! * (night ? 0.8 : 1)) { d.mode = 'hunt'; d.goal = t.id; d.timer = 14; break; }
      }
      if (d.mode === 'hunt') {
        const t = this.trip(d.goal), gap = t ? dist([d.x, d.y], [t.x, t.y]) : Infinity;
        const range = t ? seen.get(t.id)! * 1.5 : 0;
        d.timer = gap < range ? 14 : d.timer - dt;
        if (!t) { d.mode = 'drift'; d.timer = 20; }
        else if (t.phase === 'work') {
          // They watched people go in.
          if (dist([d.x, d.y], this.town.buildings[t.to].c) < 45) { d.mode = 'siege'; d.goal = t.to; d.spot = this.town.buildings[t.to].node; d.timer = 60; } else { d.mode = 'drift'; }
        } else if (d.timer <= 0) d.mode = 'drift';
        else if (gap < 14) {
          const s = Math.min(1, (9 * dt) / Math.max(gap, 0.1));
          if (gap > 1.4) { d.x += (t.x - d.x) * s; d.y += (t.y - d.y) * s; }
          d.next = d.node = this.closest(d);
          continue;
        }
      }
      let speed = 3;
      if (d.mode === 'heard' || d.mode === 'siege') {
        d.timer -= dt;
        if (d.timer <= 0) { d.mode = 'drift'; d.timer = 10; }
        else speed = 7;
      } else if (d.mode === 'hunt') speed = 9;
      else if (d.timer > 0) { d.timer -= dt; continue; }

      let move = speed * dt;
      while (move > 0) {
        const nx = g.x[d.next], ny = g.y[d.next], l = Math.hypot(nx - d.x, ny - d.y);
        if (l > move) { d.x += ((nx - d.x) * move) / l; d.y += ((ny - d.y) * move) / l; break; }
        move -= l; d.x = nx; d.y = ny;
        const from = d.node; d.node = d.next;
        const target = d.mode === 'hunt' ? this.nodeOfTrip(d.goal) : d.mode === 'drift' ? -1 : d.spot;
        if (target < 0) {
          const o = g.adj[d.node], f = o.filter((v) => v !== from);
          d.next = pick(w, f.length ? f : o);
          if (rnd(w) < 0.12) { d.timer = int(w, 10, 50); break; }
        } else {
          if (d.node === target) break;
          d.next = this.ways.to(target)[d.node];
        }
      }
    }
  }
  private closest(d: Dead): number {
    const g = this.town.graph;
    let b = d.node, e = Infinity;
    for (const i of new Set([d.node, ...g.adj[d.node], ...g.adj[d.node].flatMap((j) => g.adj[j])])) {
      const l = Math.hypot(g.x[i] - d.x, g.y[i] - d.y);
      if (l < e) { e = l; b = i; }
    }
    return b;
  }
  private nodeOfTrip(id: number): number {
    const t = this.trip(id);
    if (!t) return -1;
    if (t.phase === 'work') return this.town.buildings[t.to].node;
    const g = this.town.graph, q = t.path[Math.min(t.path.length - 2, Math.max(1, t.at + 1))];
    const a = this.town.buildings[t.to].node, list = this.ways.path(a, this.town.buildings[this.w.home].node);
    return list.find((i) => g.x[i] === q[0] && g.y[i] === q[1]) ?? a;
  }

  // ---- people getting hurt
  hurt(p: Person, amount: number, biteChance: number, where: string, site: number | null): void {
    for (const s of ['hand', ...ARMOR] as Slot[]) { const i = p.gear[s]; if (i) amount *= 1 - (GEAR[i].soft ?? 0); }
    p.hp -= amount;
    if (p.bite === null && rnd(this.w) < biteChance) {
      const s = ARMOR.find((x) => { const i = p.gear[x]; return i && rnd(this.w) < (GEAR[i].stops ?? 0); }), i = s && p.gear[s];
      if (s && i) {
        const gone = rnd(this.w) < (GEAR[i].wear ?? 0);
        if (gone) this.drop(p, s);
        this.note(`${p.name} was nearly bitten ${where}. The ${worn(i)} took it${gone ? ` and ${worn(i).endsWith('s') ? 'are' : 'is'} ruined` : ''}.`, false, site);
      } else {
        p.bite = BITE_MINUTES;
        this.note(`${p.name} was bitten ${where}. They need medicine within a day.`, true, site);
      }
    }
    if (p.hp > 0 && p.hp < 40) {
      const kit = [p, ...this.w.people.filter((q) => q.trip === p.trip && q !== p)].find((q) => q.gear.extra === 'firstaid');
      if (kit) { this.drop(kit, 'extra'); p.hp += 30; this.note(`${kit.name} used a first aid kit${kit === p ? '' : ` on ${p.name}`}.`, false, site); }
    }
    if (p.hp <= 0) this.lose(p, `${p.name} died ${where}.`, site);
  }
  private lose(p: Person, text: string, site: number | null): void {
    const w = this.w;
    if (!w.people.includes(p)) return;
    w.people = w.people.filter((x) => x !== p);
    w.story.lostAt = w.t;
    if (w.ask && (w.ask.who === p.id || w.ask.other === p.id)) w.ask = null;
    const t = p.trip !== null ? this.trip(p.trip) : undefined;
    if (t) {
      t.people = t.people.filter((i) => i !== p.id);
      if (!t.people.length) w.trips = w.trips.filter((x) => x !== t);
    }
    this.note(text, true, site);
    if (!w.people.length) { w.ended = true; w.inside = null; this.note(`Everyone is gone. You lasted ${day(w.t)} ${day(w.t) === 1 ? 'day' : 'days'}.`, true, null); }
  }

  // ---- trips
  private turnBack(t: Trip): void {
    if (this.w.ask?.trip === t.id) this.w.ask = null;
    if (t.phase === 'out') {
      const done = t.path.slice(0, t.at + 1).reverse();
      t.path = [[t.x, t.y], ...done];
      this.w.stock.boards += t.boards;
    } else t.path = this.route(t.to).reverse();
    t.boards = 0; t.at = 0; t.phase = 'back';
  }

  private stepTrip(t: Trip, dt: number): void {
    const w = this.w;
    if (t.phase === 'work') {
      if (t.job === 'rooms') { if (!w.inside) this.openRoom(t); return; }
      // Work stops while they wait for an answer. After an hour they stop waiting.
      if (w.ask?.trip === t.id) return;
      t.left -= dt;
      if (t.moment && t.left <= t.total * t.moment) { t.moment = 0; this.moment(t); }
      if (t.left <= 0) this.finishJob(t);
      return;
    }
    const near = w.dead.filter((d) => dist([d.x, d.y], [t.x, t.y]) < 2.6);
    t.fighting = near.length > 0;
    if (near.length) this.fightOutside(t, near, dt);
    if (!t.people.length) return;
    let move = PACE[t.pace].speed * dt * (near.length ? (t.pace === 'run' ? 0.75 : 0.35) : 1);
    while (move > 0 && t.at < t.path.length - 1) {
      const b = t.path[t.at + 1], l = dist([t.x, t.y], b);
      if (l > move) { t.x += ((b[0] - t.x) * move) / l; t.y += ((b[1] - t.y) * move) / l; return; }
      move -= l; t.at++; t.x = b[0]; t.y = b[1];
    }
    if (t.at >= t.path.length - 1) { if (t.phase === 'out') this.arrive(t); else this.comeHome(t); }
  }

  private fightOutside(t: Trip, near: Dead[], dt: number): void {
    const w = this.w;
    for (const id of [...t.people]) {
      const p = this.person(id);
      if (!p || !near.length) continue;
      if (rnd(w) < (0.2 + 0.25 * this.fight(p)) * dt) { const d = near.pop()!; w.dead = w.dead.filter((x) => x !== d); w.killed++; this.struck(p, [t.x, t.y], -1); }
    }
    for (const _ of near) {
      const p = this.person(pick(w, t.people.length ? t.people : [-1]));
      if (p && rnd(w) < 0.24 * dt) this.hurt(p, int(w, 9, 18), 0.12, 'in the street', null);
    }
    if (rnd(w) < 0.25 * dt) this.noise([t.x, t.y], 32, -1);
  }

  private arrive(t: Trip): void {
    const s = this.w.sites[t.to];
    t.phase = 'work'; t.fighting = false; s.visited = true;
    t.total = t.left = this.jobMinutes(t.to, t.job, t.people.length);
    // While the player is inside one building, a second team waits at the door of the next.
    if (t.job === 'rooms') this.openRoom(t);
    else if (t.job === 'search') this.clear(t);
    else if (t.job === 'move') {
      this.w.home = t.to;
      for (const i of t.people) this.unload(this.person(i)!);
      this.outfit();
      this.w.trips = this.w.trips.filter((x) => x !== t);
      this.followed(t);
      this.note(`Home is now the ${this.label(t.to)}.`, false, t.to);
    }
  }

  private openRoom(t: Trip): void {
    if (this.w.inside) return;
    const s = this.w.sites[t.to];
    // The floor plan comes from the building alone, so it is the same on every visit.
    this.w.inside = { trip: t.id, room: makeRoom({ rng: (t.to + 1) * 7919 }, this.town.buildings[t.to], s, t.people.map((i) => this.person(i)!)) };
  }

  label(site: number): string {
    const b = this.town.buildings[site];
    return `${KINDS[b.kind].label.toLowerCase()}${b.street ? ` on ${b.street}` : ''}`;
  }

  /** First thing on arrival: whoever is still walking around in there. */
  private clear(t: Trip): void {
    const w = this.w, s = w.sites[t.to], b = this.town.buildings[t.to];
    let hits = 0;
    while (s.dead > 0 && t.people.length) {
      const p = this.person(pick(w, t.people))!;
      if (rnd(w) < 0.5 + 0.18 * this.fight(p) + STEALTH[t.pace]) { s.dead--; w.killed++; this.struck(p, b.c, t.to); }
      else { hits++; this.hurt(p, int(w, 7, 15), 0.1, `in the ${KINDS[b.kind].label.toLowerCase()}`, t.to); }
      if (t.people.length && t.people.every((i) => this.person(i)!.hp < 30)) break;
    }
    if (hits) this.noise(b.c, 45, t.to);
    if (!t.people.length || w.ended || s.dead === 0) return;
    this.note(`Too many dead in the ${this.label(t.to)}. Your people are pulling out.`, true, t.to);
    this.turnBack(t);
  }

  private finishJob(t: Trip): void {
    const w = this.w, s = w.sites[t.to], b = this.town.buildings[t.to];
    if (t.job === 'search') {
      // Only for a game saved by 0.1.0 in the middle of a search, where the dead were left for last.
      if (s.dead > 0) { this.clear(t); if (s.dead > 0 || w.ended) return; }
      const got = stock(), team = t.people.map((i) => this.person(i)!);
      if (!s.searched) {
        const sharp = ALONE + Math.max(...team.map((p) => [p.gear.hand, p.gear.extra].reduce((n, i) => n + (i ? GEAR[i].find ?? 0 : 0), 0)));
        for (const i of ITEMS) for (let n = count(s.loot, i); n > 0; n--) if (rnd(w) >= sharp) { put(s.loot, i, -1); s.hidden[i] = count(s.hidden, i) + 1; }
      }
      const find: Item[] = ITEMS.flatMap((i) => Array.from({ length: count(s.loot, i) }, () => i)).sort((a, c) => this.wish(a) - this.wish(c));
      for (const i of find) {
        const p = team.find((q) => this.wants(q, i)) ?? team.find((q) => units(q.bag) < this.room(q));
        if (p && this.take(p, i, s.loot)) { put(got, i); put(s.loot, i, -1); }
      }
      s.searched = true;
      this.note(`Searched the ${this.label(t.to)}: ${describe(got) || 'nothing useful'}.${units(s.loot) ? ' There is more there.' : ''}`, false, t.to);
      this.maybeJoin(t.to);
    } else if (t.job === 'secure') {
      Object.assign(s, { mine: true, wall: wallFor(b.area), wallMax: wallFor(b.area) });
      t.boards = 0;
      this.noise(b.c, 34, t.to);
      const kept = stock();
      pour(s.loot, kept); pour(s.hidden, kept); pour(kept, w.stock);
      s.loot = stock(); s.hidden = {};
      this.note(`The ${this.label(t.to)} is yours${units(kept) ? `, with what was still in it: ${describe(kept)}` : ''}.`, false, t.to);
    }
    this.turnBack(t);
  }

  /** Called by the room view when the people walk out. */
  leaveRooms(): void {
    const w = this.w, i = w.inside;
    if (!i) return;
    const t = this.trip(i.trip);
    w.inside = null;
    if (!t) return;
    const s = w.sites[t.to], boxes = i.room.boxes;
    s.dead = i.room.dead.length;
    if (boxes.filter((b) => b.open).length >= boxes.length * 0.6) s.searched = true;
    s.loot = stock(); s.hidden = {};
    const shut = stock();
    for (const b of boxes) pour(b.loot, b.open || !s.searched ? s.loot : shut);
    if (units(shut)) s.hidden = shut;
    if (s.dead === 0 && s.searched) this.maybeJoin(t.to);
    this.turnBack(t);
  }

  private maybeJoin(site: number): void {
    const w = this.w, k = this.town.buildings[site].kind;
    if (w.sites[site].met || w.people.length >= this.beds()) return;
    w.sites[site].met = true;
    const odds = k === 'house' || k === 'flats' || k === 'church' || k === 'school' ? 0.1 : 0.03;
    if (rnd(w) < odds) {
      const p = this.addPerson();
      this.note(`${p.name} was hiding in the ${this.label(site)} and made it to your home.`, false, site);
    }
  }
  addPerson(): Person {
    const used = new Set(this.w.people.map((p) => p.name)), free = NAMES.filter((n) => !used.has(n));
    const id = this.w.nextId++;
    const p: Person = { id, name: free.length ? pick(this.w, free) : `Survivor ${id}`, hp: 100, bite: null, bag: stock(), trip: null, gear: {}, fixed: [] };
    this.w.people.push(p);
    return p;
  }

  private unload(p: Person): void {
    pour(p.bag, this.w.stock);
    p.bag = stock(); p.trip = null;
  }
  private comeHome(t: Trip): void {
    const got = stock();
    for (const i of t.people) { const p = this.person(i)!; pour(p.bag, got); this.unload(p); }
    this.outfit();
    this.w.trips = this.w.trips.filter((x) => x !== t);
    if (units(got)) this.note(`Brought home ${describe(got)}.`, false, this.w.home);
    this.followed(t);
  }
  /** Anyone still chasing when the door closes knows where you live. */
  private followed(t: Trip): void {
    const w = this.w, c = this.town.buildings[w.home].c;
    let n = 0;
    for (const d of w.dead) if (d.mode === 'hunt' && d.goal === t.id) {
      if (dist([d.x, d.y], c) < 60) { d.mode = 'siege'; d.goal = w.home; d.spot = this.town.buildings[w.home].node; d.timer = 75; n++; } else d.mode = 'drift';
    }
    if (n) this.note(`${n} followed your people home.`, true, w.home);
  }

  // ---- walls
  private stepWalls(dt: number): void {
    const w = this.w;
    const hits = new Map<number, Dead[]>();
    for (const d of w.dead) if (d.mode === 'siege' && d.node === this.town.buildings[d.goal]?.node) { const l = hits.get(d.goal); if (l) l.push(d); else hits.set(d.goal, [d]); }
    for (const [site, l] of hits) {
      const s = w.sites[site], home = site === w.home, folk = home ? this.atHome() : [];
      if (!s.mine) continue;
      if (home && w.stance === 'fight' && folk.length) {
        const rate = folk.reduce((n, p) => n + 0.045 * (1 + this.fight(p)), 0);
        if (rnd(w) < rate * dt) { const d = l.pop()!; w.dead = w.dead.filter((x) => x !== d); w.killed++; this.struck(pick(w, folk), this.town.buildings[site].c, site); }
        const p = pick(w, folk);
        if (rnd(w) < 0.008 * l.length * dt) this.hurt(p, int(w, 8, 18), 0.12, 'at the windows', site);
        // Killing them is loud, and that is the price of not waiting them out.
        if (rnd(w) < 0.05 * dt) this.noise(this.town.buildings[site].c, 48, site);
      }
      s.wall -= l.length * 0.1 * dt;
      if (s.wall > 0) continue;
      s.wall = 0;
      if (!home) {
        s.mine = false; s.dead = l.length; w.dead = w.dead.filter((d) => !l.includes(d));
        this.note(`The dead broke into the ${this.label(site)}. You lost it.`, true, site);
      } else {
        for (const d of [...l]) {
          const p = folk.length ? pick(w, folk) : undefined;
          if (p && w.people.includes(p) && rnd(w) < 0.05 * dt) this.hurt(p, int(w, 8, 16), 0.12, 'at home', site);
          if (rnd(w) < 0.03 * dt * folk.length / l.length) { w.dead = w.dead.filter((x) => x !== d); w.killed++; }
        }
      }
    }
    for (const [i, s] of w.sites.entries()) if (s.mine && s.wall < 20 && !hits.has(i) && (i !== w.home || this.atHome().length)) s.wall = Math.min(20, s.wall + 0.1 * dt);
  }

  private newDay(): void {
    const w = this.w, d = this.daily();
    pour(d, w.stock);
    this.outfit();
    if (units(d)) this.note(`Your buildings gave ${describe(d)}.`, false, w.home);
    // A few drift in from outside the map to a town that has been emptied. They know nothing about you.
    const room = Math.round(w.startDead * 0.5) - w.dead.length;
    for (let i = 0; i < Math.min(2, room); i++) this.addDead(pick(w, this.town.edge));
  }

  private meal(): void {
    const w = this.w, need = w.people.length, eat = Math.min(need, w.stock.food);
    w.stock.food -= eat;
    if (eat === need) return;
    this.note(eat ? 'Not enough food for everyone tonight.' : 'There is no food. People are getting weak.', true, w.home);
    for (const p of [...w.people].slice(eat)) { p.hp -= 14; if (p.hp <= 0) this.lose(p, `${p.name} starved.`, w.home); }
  }

  // ---- small moments
  scene(a: Pick<Ask, 'trip' | 'site' | 'who' | 'other'>): Scene | null {
    const p = this.person(a.who), trip = a.trip === null ? null : this.trip(a.trip) ?? null;
    return p && (a.trip === null || trip) ? { g: this, p, q: a.other === null ? null : this.person(a.other) ?? null, trip, site: a.site } : null;
  }
  /** Something small happens, on a trip or at home in the evening. Most of these are a line in the log and ask nothing. */
  private moment(t: Trip | null): void {
    const w = this.w, folk = t ? t.people : this.atHome().map((p) => p.id);
    if (w.ask || w.inside || !folk.length) return;
    const who = pick(w, folk), rest = folk.filter((i) => i !== who), other = rest.length ? pick(w, rest) : null;
    const at = { trip: t?.id ?? null, site: t ? t.to : w.home, who, other }, s = this.scene(at)!;
    const m = drawMoment(s, w.t - w.story.askedAt > ASK_GAP && rnd(w) < ASKS);
    if (!m) return;
    if (m.pick) { w.ask = { id: m.id, ...at, until: w.t + 60 }; w.story.askedAt = w.t; } else this.note(m.text(s), false, at.site);
  }
  /** The last answer is always the one that leaves things as they are. */
  answer(i: number): void {
    const a = this.w.ask, s = a && this.scene(a), o = a && MOMENTS.find((m) => m.id === a.id)?.pick;
    this.w.ask = null;
    if (!a || !s || !o) return;
    const said = (o[i] ?? o[o.length - 1]).go(s);
    if (said) this.note(said, false, a.site);
  }

  note(text: string, bad: boolean, site: number | null): void {
    this.w.notes.push({ t: this.w.t, text, bad, site });
    if (this.w.notes.length > 60) this.w.notes.shift();
  }

  tick(minutes: number): void {
    for (let left = minutes; left > 0 && !this.w.ended; left -= 0.5) this.step(Math.min(0.5, left));
  }
  private step(dt: number): void {
    const w = this.w, before = w.t;
    w.t += dt;
    const crossed = (m: number): boolean => Math.floor((before - m) / 1440) !== Math.floor((w.t - m) / 1440);
    if (crossed(DAWN)) this.newDay();
    if (crossed(18 * 60)) this.meal();
    if (crossed(20 * 60) && !this.besieging(w.home) && rnd(w) < 0.4) this.moment(null);
    if (w.ask && w.t >= w.ask.until) this.answer(-1);
    this.stepDead(dt);
    for (const t of [...w.trips]) this.stepTrip(t, dt);
    this.stepWalls(dt);
    for (const p of [...w.people]) {
      if (p.trip === null && w.stock.food > 0) p.hp = Math.min(100, p.hp + (2 / 60) * dt);
      if (p.bite !== null) { p.bite -= dt; if (p.bite <= 0) this.lose(p, `${p.name} died of the bite.`, w.home); }
    }
  }
}

const newStory = (): Story => ({ seen: [], keeps: [], cat: '', askedAt: 0, lostAt: -1e6 });

/**
 * Hands out gear, best first, to those who are leaving and then to those who stay. Works on whatever it is given,
 * so the panel can ask what a team would take without anything being moved.
 */
function equip(store: Stock, home: Person[], going: number[]): void {
  const rank = (i?: GearId): number => (i ? GEAR[i].rank : 0);
  for (const s of Object.keys(SLOTS) as Slot[]) {
    const free = home.filter((p) => !p.fixed.includes(s)), out = free.filter((p) => going.includes(p.id)), stay = free.filter((p) => !going.includes(p.id));
    const pile = ITEMS.filter(isGear).filter((i) => GEAR[i].slot === s).sort((a, b) => rank(b) - rank(a));
    for (const p of [...out, ...stay]) {
      const best = pile.find((i) => count(store, i) > 0);
      if (!best || rank(best) <= rank(p.gear[s])) continue;
      const old = p.gear[s];
      put(store, best, -1); p.gear[s] = best;
      if (old) put(store, old);
    }
    for (const p of out) {
      const q = stay.toSorted((a, b) => rank(b.gear[s]) - rank(a.gear[s]))[0];
      if (!q || rank(q.gear[s]) <= rank(p.gear[s])) continue;
      const mine = p.gear[s];
      p.gear[s] = q.gear[s];
      if (mine) q.gear[s] = mine; else delete q.gear[s];
    }
  }
}

/** Brings a saved game from an older version up to this one. */
export function upgrade(town: Town, old: World): World {
  const w = old as World & { v?: number };
  if ((w.v ?? 1) >= SAVE_VERSION) return w;
  type Counted = Stock & { weapons?: number };
  // 0.1.0 only counted weapons, so each of them becomes a bat.
  const named = (s: Counted): void => { const n = s.weapons ?? 0; delete s.weapons; if (n) put(s, 'bat', n); };
  named(w.stock);
  put(w.stock, 'tape', 2); put(w.stock, 'paper', 4);
  for (const p of w.people as (Person & { armed?: boolean })[]) { named(p.bag); p.gear = p.armed ? { hand: 'bat' } : {}; p.fixed = []; delete p.armed; }
  for (const b of w.inside?.room.boxes ?? []) named(b.loot);
  const s: Rng = { rng: w.startDead * 7919 + w.home };
  w.sites.forEach((x, i) => { named(x.loot); x.hidden = {}; x.met = x.searched; if (!x.searched && w.trips.every((t) => t.to !== i || t.phase === 'out')) findsIn(s, town.buildings[i].kind, x.loot); });
  for (const t of w.trips) { t.began = w.t; t.moment = 0; }
  w.ask = null; w.story = newStory(); w.v = SAVE_VERSION;
  new Game(town, w).outfit();
  return w;
}
