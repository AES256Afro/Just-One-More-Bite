import { dist, int, pick, rnd, type Pt, type Rng } from './geo.ts';
import { COUNTRY, ITEMS, KINDS, nearestNode, stock, units, Ways, type Item, type Stock, type Town } from './town.ts';
import { makeRoom, type Room } from './interior.ts';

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
export const BITE_MINUTES = 24 * 60;
export const DAWN = 6 * 60, DUSK = 19 * 60;

export interface Person { id: number; name: string; hp: number; bite: number | null; armed: boolean; bag: Stock; trip: number | null }
export interface Site { loot: Stock; dead: number; searched: boolean; visited: boolean; mine: boolean; wall: number; wallMax: number }
export interface Trip {
  id: number; people: number[]; to: number; job: Job; pace: Pace; phase: 'out' | 'work' | 'back';
  path: Pt[]; at: number; x: number; y: number; left: number; total: number; fighting: boolean; boards: number;
}
export interface Dead {
  id: number; x: number; y: number; node: number; next: number;
  /** drift: wandering. heard: walking to a sound. hunt: sees a trip. siege: at a building it saw or heard people in. */
  mode: 'drift' | 'heard' | 'hunt' | 'siege'; goal: number; spot: number; timer: number;
}
export interface Note { t: number; text: string; bad: boolean; site: number | null }
export interface World extends Rng {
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
      rng: seed | 0, t: 7 * 60, home, stock: stock(14, 2, 10, 1), people: [], trips: [], dead: [], sites: [], notes: [],
      stance: 'quiet', nextId: 1, ended: false, killed: 0, inside: null, startDead: 0,
    };
    const g = new Game(town, w);
    for (const b of town.buildings) {
      const k = KINDS[b.kind], size = Math.max(0.6, Math.min(1.6, Math.sqrt(b.area / 200)));
      const loot = stock();
      for (const i of ITEMS) loot[i] = Math.round(int(w, k.loot[0][i], k.loot[1][i]) * (i === 'food' ? size * 0.55 : i === 'boards' ? size : 1));
      if (b.kind === 'house' && rnd(w) < 0.08) loot.weapons = 1;
      w.sites.push({ loot, dead: int(w, k.dead[0], k.dead[1]), searched: false, visited: false, mine: false, wall: 0, wallMax: 0 });
    }
    const h = w.sites[home], hb = town.buildings[home];
    Object.assign(h, { loot: stock(), dead: 0, searched: true, visited: true, mine: true, wall: wallFor(hb.area), wallMax: wallFor(hb.area) });
    for (let i = 0; i < 4; i++) g.addPerson();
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
    this.w.sites.forEach((x, i) => { if (x.mine) for (const [k, v] of Object.entries(KINDS[this.town.buildings[i].kind].gives) as [Item, number][]) s[k] += this.town.buildings.length < COUNTRY && k === 'food' ? v * 2 : v; });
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
    if ((job === 'search' || job === 'rooms') && (s.mine || (s.searched && s.dead === 0 && units(s.loot) === 0))) return 'There is nothing left to find.';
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
    const trip: Trip = { id: w.nextId++, people: ids, to: site, job, pace, phase: 'out', path: this.route(site), at: 0, x: c[0], y: c[1], left: 0, total: 0, fighting: false, boards };
    for (const id of ids) {
      const p = this.person(id)!;
      p.trip = trip.id;
      p.armed = w.stock.weapons > 0;
      if (p.armed) w.stock.weapons--;
    }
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
    const live = w.trips.filter((t) => t.phase !== 'work');
    for (const d of w.dead) {
      if (d.mode !== 'hunt') {
        for (const t of live) if (dist([d.x, d.y], [t.x, t.y]) < PACE[t.pace].seen * (night ? 0.8 : 1)) { d.mode = 'hunt'; d.goal = t.id; d.timer = 14; break; }
      }
      if (d.mode === 'hunt') {
        const t = this.trip(d.goal), gap = t ? dist([d.x, d.y], [t.x, t.y]) : Infinity;
        const range = t ? PACE[t.pace].seen * 1.5 : 0;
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
    p.hp -= amount;
    if (p.bite === null && rnd(this.w) < biteChance) {
      p.bite = BITE_MINUTES;
      this.note(`${p.name} was bitten ${where}. They need medicine within a day.`, true, site);
    }
    if (p.hp <= 0) this.lose(p, `${p.name} died ${where}.`, site);
  }
  private lose(p: Person, text: string, site: number | null): void {
    const w = this.w;
    if (!w.people.includes(p)) return;
    w.people = w.people.filter((x) => x !== p);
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
      if (w.inside?.trip === t.id) return;
      t.left -= dt;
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
      if (rnd(w) < (p.armed ? 0.45 : 0.2) * dt) { const d = near.pop()!; w.dead = w.dead.filter((x) => x !== d); w.killed++; }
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
    if (t.job === 'rooms') {
      if (this.w.inside) { t.job = 'search'; t.total = t.left = this.jobMinutes(t.to, 'search', t.people.length); }
      // The floor plan comes from the building alone, so it is the same on every visit.
      else this.w.inside = { trip: t.id, room: makeRoom({ rng: (t.to + 1) * 7919 }, this.town.buildings[t.to], s, t.people.map((i) => this.person(i)!)) };
    } else if (t.job === 'move') {
      this.w.home = t.to;
      for (const i of t.people) this.unload(this.person(i)!);
      this.w.trips = this.w.trips.filter((x) => x !== t);
      this.followed(t);
      this.note(`Home is now the ${this.label(t.to)}.`, false, t.to);
    }
  }

  label(site: number): string {
    const b = this.town.buildings[site];
    return `${KINDS[b.kind].label.toLowerCase()}${b.street ? ` on ${b.street}` : ''}`;
  }

  private finishJob(t: Trip): void {
    const w = this.w, s = w.sites[t.to], b = this.town.buildings[t.to];
    if (t.job === 'search') {
      let hits = 0;
      while (s.dead > 0 && t.people.length) {
        const p = this.person(pick(w, t.people))!;
        if (rnd(w) < (p.armed ? 0.68 : 0.5) + STEALTH[t.pace]) { s.dead--; w.killed++; }
        else { hits++; this.hurt(p, int(w, 7, 15), 0.1, `in the ${KINDS[b.kind].label.toLowerCase()}`, t.to); }
        if (t.people.length && t.people.every((i) => this.person(i)!.hp < 30)) break;
      }
      if (hits) this.noise(b.c, 45, t.to);
      if (!t.people.length || w.ended) return;
      if (s.dead > 0) this.note(`Too many dead in the ${this.label(t.to)}. Your people are pulling out.`, true, t.to);
      else {
        const got = stock();
        // Searching without you misses about a third of it.
        const find: Item[] = ITEMS.flatMap((i) => Array.from({ length: s.loot[i] }, () => i)).filter(() => s.searched || rnd(w) < 0.67);
        find.sort((a, c) => 'weapons medicine food boards'.indexOf(a) - 'weapons medicine food boards'.indexOf(c));
        for (const i of find) { const p = t.people.map((q) => this.person(q)!).find((q) => units(q.bag) < BAG); if (!p) break; p.bag[i]++; got[i]++; s.loot[i]--; }
        s.searched = true;
        this.note(`Searched the ${this.label(t.to)}: ${describe(got) || 'nothing useful'}.${units(s.loot) ? ' There is more there.' : ''}`, false, t.to);
        this.maybeJoin(t.to);
      }
    } else if (t.job === 'secure') {
      Object.assign(s, { mine: true, wall: wallFor(b.area), wallMax: wallFor(b.area) });
      t.boards = 0;
      this.noise(b.c, 34, t.to);
      this.note(`The ${this.label(t.to)} is yours.`, false, t.to);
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
    s.loot = stock();
    for (const b of boxes) for (const k of ITEMS) s.loot[k] += b.loot[k];
    if (boxes.filter((b) => b.open).length >= boxes.length * 0.6) s.searched = true;
    if (s.dead === 0 && s.searched) this.maybeJoin(t.to);
    this.turnBack(t);
  }

  private maybeJoin(site: number): void {
    const w = this.w, k = this.town.buildings[site].kind;
    const odds = k === 'house' || k === 'flats' || k === 'church' || k === 'school' ? 0.1 : 0.03;
    if (w.people.length < this.beds() && rnd(w) < odds) {
      const p = this.addPerson();
      this.note(`${p.name} was hiding in the ${this.label(site)} and made it to your home.`, false, site);
    }
  }
  addPerson(): Person {
    const used = new Set(this.w.people.map((p) => p.name)), free = NAMES.filter((n) => !used.has(n));
    const id = this.w.nextId++;
    const p: Person = { id, name: free.length ? pick(this.w, free) : `Survivor ${id}`, hp: 100, bite: null, armed: false, bag: stock(), trip: null };
    this.w.people.push(p);
    return p;
  }

  private unload(p: Person): void {
    for (const i of ITEMS) this.w.stock[i] += p.bag[i];
    p.bag = stock();
    if (p.armed) this.w.stock.weapons++;
    p.armed = false; p.trip = null;
  }
  private comeHome(t: Trip): void {
    const got = stock();
    for (const i of t.people) { const p = this.person(i)!; for (const k of ITEMS) got[k] += p.bag[k]; this.unload(p); }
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
        const rate = folk.reduce((n, _, i) => n + (i < w.stock.weapons ? 0.09 : 0.045), 0);
        if (rnd(w) < rate * dt) { const d = l.pop()!; w.dead = w.dead.filter((x) => x !== d); w.killed++; }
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
    for (const i of ITEMS) w.stock[i] += d[i];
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
    this.stepDead(dt);
    for (const t of [...w.trips]) this.stepTrip(t, dt);
    this.stepWalls(dt);
    for (const p of [...w.people]) {
      if (p.trip === null && w.stock.food > 0) p.hp = Math.min(100, p.hp + (2 / 60) * dt);
      if (p.bite !== null) { p.bite -= dt; if (p.bite <= 0) this.lose(p, `${p.name} died of the bite.`, w.home); }
    }
  }
}

const WORDS: Record<Item, [string, string]> = { food: ['food', 'food'], medicine: ['medicine', 'medicine'], boards: ['board', 'boards'], weapons: ['weapon', 'weapons'] };
export const describe = (s: Stock): string => ITEMS.filter((i) => s[i] > 0).map((i) => `${s[i]} ${WORDS[i][s[i] === 1 ? 0 : 1]}`).join(', ');
