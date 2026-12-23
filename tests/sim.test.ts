import test from 'node:test';
import assert from 'node:assert/strict';
import { dist, type Pt } from '../src/sim/geo.ts';
import { compact, overpassQuery, snap } from '../src/sim/mapdata.ts';
import { readFileSync } from 'node:fs';
import { count, GEAR, isGear, ITEMS, RECIPES, stock, units, type GearId } from '../src/sim/items.ts';
import { MOMENTS } from '../src/sim/moments.ts';
import { buildTown, KINDS, kindFromTags, Ways, type Kind } from '../src/sim/town.ts';
import { BAG, clock, Game, upgrade, type World } from '../src/sim/world.ts';
import { Inside, reach, FLOOR, DOOR, EXIT, BOX } from '../src/sim/interior.ts';
import { CAREFUL, hamlet, homeFor, load, LOUD, play, town } from './bot.ts';

const T = town();

test('a town has shops to live on, and every street reaches every building', () => {
  for (const k of ['grocery', 'pharmacy', 'hardware']) assert.ok(T.buildings.some((b) => b.kind === k), k);
  const next = new Ways(T.graph).to(T.buildings[0].node);
  for (const b of T.buildings) assert.ok(next[b.node] >= 0);
  assert.deepEqual(buildTown(load('evans-city')).buildings, T.buildings);
});

test('the shared position is rounded before it is used', () => {
  assert.equal(snap(40.768512), 40.77);
  assert.equal(snap(-80.062549), -80.065);
  assert.match(overpassQuery(40.77, -80.065), /way\["building"\]\(40\.7/);
});

test('map tags become building types, and private roads or bad shapes are skipped', () => {
  assert.equal(kindFromTags({ building: 'yes', shop: 'supermarket' }), 'grocery');
  assert.equal(kindFromTags({ building: 'yes' }), null);
  const m = compact({ elements: [{ type: 'way', tags: { building: 'yes' }, geometry: [{ lat: 1, lon: 1 }, { lat: 1, lon: 1.0001 }] }, { type: 'way', tags: { highway: 'proposed' }, geometry: [{ lat: 1, lon: 1 }, { lat: 1, lon: 2 }] }] }, 1, 1, 'x');
  assert.equal(m.buildings.length + m.roads.length, 0);
});

test('a quiet home is never attacked, however long you stay', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const g = Game.start(T, homeFor(T), seed);
    g.w.stock.food = 9999;
    const wall = g.w.sites[g.w.home].wall;
    for (let i = 0; i < 40 * 24; i++) { g.tick(60); assert.equal(g.besieging(g.w.home), 0); }
    assert.equal(g.w.people.length, 4);
    assert.equal(g.w.sites[g.w.home].wall, wall);
  }
});

test('the dead with no sound or sight do not close in on you', () => {
  let start = 0, end = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const g = Game.start(T, homeFor(T), seed), c = T.buildings[g.w.home].c;
    const gap = (): number => g.w.dead.reduce((n, d) => n + dist([d.x, d.y], c), 0) / g.w.dead.length;
    start += gap(); g.w.stock.food = 9999; g.tick(10 * 1440); end += gap();
  }
  assert.ok(end > start * 0.75, `average distance went from ${start / 10} to ${end / 10}`);
});

test('sound reaches only so far, and walls muffle it', () => {
  const g = Game.start(T, homeFor(T), 3), c = T.buildings[g.w.home].c;
  g.w.dead = [];
  const put = (x: number, y: number) => { const d = g.addDead(0); d.x = x; d.y = y; return d; };
  const near = put(c[0] + 25, c[1]), far = put(c[0] + 45, c[1]);
  g.noise(c, 32, g.w.home);
  assert.equal(near.mode, 'drift');
  g.noise(c, 32, -1);
  assert.equal(near.mode, 'heard');
  assert.equal(far.mode, 'drift');
});

test('a siege ends by itself when you stay quiet', () => {
  const g = Game.start(T, homeFor(T), 5), b = T.buildings[g.w.home];
  g.w.dead = [];
  for (let i = 0; i < 5; i++) Object.assign(g.addDead(b.node), { mode: 'siege', goal: g.w.home, spot: b.node, timer: 60 });
  g.tick(30);
  assert.equal(g.besieging(g.w.home), 5);
  g.tick(120);
  assert.equal(g.besieging(g.w.home), 0);
  assert.ok(g.w.sites[g.w.home].wall > 0);
  assert.equal(g.w.people.length, 4);
});

test('how many dead there are follows how many people lived there', () => {
  const small = hamlet(), a = Game.start(small, 2, 1), b = Game.start(T, homeFor(T), 1);
  assert.ok(a.w.dead.length <= 2, `${a.w.dead.length} in a hamlet`);
  assert.ok(b.w.dead.length > 10, `${b.w.dead.length} in a town`);
});

test('goods are neither made nor lost on a trip', () => {
  const g = Game.start(T, homeFor(T), 8), w = g.w;
  w.dead = [];
  const to = T.buildings.find((b) => b.kind === 'grocery')!.id;
  w.sites[to].dead = 0;
  const sum = (): number => units(w.stock) + units(w.sites[to].loot) + units(w.sites[to].hidden) + w.people.reduce((n, p) => n + units(p.bag) + Object.keys(p.gear).length, 0);
  const before = sum();
  assert.equal(g.send(to, 'search', w.people.slice(0, 2).map((p) => p.id), 'walk'), null);
  w.trips[0].moment = 0;
  while (w.trips.length) { g.tick(1); assert.equal(sum(), before); }
  assert.ok(w.stock.food > 14);
  const boards = w.stock.boards = 40;
  assert.equal(g.send(to, 'secure', [w.people[0].id], 'walk'), null);
  g.tick(1); g.recall(w.trips[0].id);
  while (w.trips.length) g.tick(1);
  assert.equal(w.stock.boards, boards);
});

test('a save resumes the same game', () => {
  const a = play(T, 4, 3, LOUD).g, b = new Game(town(), JSON.parse(JSON.stringify(a.w)) as typeof a.w);
  a.tick(600); b.tick(600);
  assert.deepEqual(a.w, b.w);
});

test('every room layout can be walked and searched', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const g = Game.start(T, homeFor(T), seed), site = (seed * 7) % T.buildings.length;
    if (site === g.w.home) continue;
    g.w.dead = [];
    const before = units(g.w.sites[site].loot);
    g.send(site, 'rooms', g.w.people.slice(0, 2).map((p) => p.id), 'walk');
    for (let i = 0; i < 900 && !g.w.inside; i++) g.tick(1);
    const r = g.w.inside!.room, all = reach(r, r.exit, new Set());
    assert.equal(all.size, r.tile.filter((t) => t === FLOOR || t === DOOR || t === EXIT).length, `seed ${seed}`);
    for (const b of r.boxes) { assert.equal(r.tile[b.at], BOX); assert.ok([b.at - 1, b.at + 1, b.at - r.w, b.at + r.w].some((i) => all.has(i))); }
    assert.equal(r.boxes.reduce((n, b) => n + units(b.loot), 0), before);
    assert.equal(new Set([...r.folk.map((f) => f.at), ...r.dead.map((d) => d.at)]).size, r.folk.length + r.dead.length);
  }
});

test('a room search can be played to the end and brings goods home', () => {
  let brought = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const g = Game.start(T, homeFor(T), seed), to = T.buildings.find((b) => b.kind === 'pharmacy')!.id;
    g.w.dead = [];
    g.send(to, 'rooms', g.w.people.slice(0, 2).map((p) => p.id), 'sneak');
    while (!g.w.inside) g.tick(1);
    const q = new Inside(g);
    for (let turn = 0; turn < 60 && g.w.inside; turn++) {
      for (const f of [...q.room.folk]) for (let k = 0; k < 2 && g.w.inside; k++) {
        const d = q.room.dead.find((x) => q.beside(f.id, x.at)), b = q.room.boxes.find((x) => !x.open && q.beside(f.id, x.at));
        if (d) q.hit(f.id, d.id); else if (b && turn < 40) q.search(f.id, b.at);
        else {
          const goal = turn < 40 ? q.room.boxes.find((x) => !x.open)?.at ?? q.room.exit : q.room.exit, gx = goal % q.room.w, gy = Math.floor(goal / q.room.w);
          const far = (i: number): number => Math.abs((i % q.room.w) - gx) + Math.abs(Math.floor(i / q.room.w) - gy);
          const best = q.ends(f.id, false).toSorted((a, c) => far(a) - far(c))[0];
          if (best !== undefined) q.move(f.id, best, false);
        }
      }
      if (g.w.inside && turn > 40 && !q.leave()) break;
      if (g.w.inside) q.endTurn();
    }
    if (g.w.inside) { g.leaveRooms(); }
    const had = g.w.stock.medicine;
    for (let i = 0; i < 600 && g.w.trips.length; i++) g.tick(1);
    assert.equal(g.w.trips.length, 0);
    brought += g.w.stock.medicine - had;
  }
  assert.ok(brought > 40, `${brought} medicine over 40 runs`);
});

test('going from shelf to shelf by the button opens every shelf in every layout', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const g = Game.start(T, homeFor(T), seed), site = (seed * 11) % T.buildings.length, w = g.w;
    if (site === w.home) continue;
    w.dead = []; w.sites[site].dead = 0;
    g.send(site, 'rooms', [w.people[0].id, w.people[1].id], 'walk');
    while (!w.inside) g.tick(1);
    const q = new Inside(g);
    let turns = 0;
    for (; turns < 90 && q.room.boxes.some((b) => !b.open); turns++) {
      for (const f of q.room.folk) while (f.ap > 0) {
        const b = q.room.boxes.find((x) => !x.open && q.beside(f.id, x.at));
        if (b) q.search(f.id, b.at); else if (q.go(f.id, false)) break;
      }
      q.endTurn();
    }
    assert.ok(q.room.boxes.every((b) => b.open), `seed ${seed}: ${q.room.boxes.filter((b) => !b.open).length} shelves shut after ${turns} turns`);
  }
});

test('a 0.1.0 game opens, keeps what it had and can be played on', () => {
  const t = hamlet(), read = (): World => JSON.parse(readFileSync(new URL('./save-0.1.0.json', import.meta.url), 'utf8')) as World;
  type Old = { stock: { weapons: number }; people: { armed: boolean; bag: { weapons: number } }[]; sites: { loot: { weapons: number } }[] };
  const old = read() as unknown as Old, weapons = old.stock.weapons + old.people.reduce((n, p) => n + p.bag.weapons + (p.armed ? 1 : 0), 0);
  assert.equal(weapons, 3);
  const w = upgrade(t, read()), g = new Game(t, w);
  assert.equal(count(w.stock, 'bat') + w.people.reduce((n, p) => n + count(p.bag, 'bat') + (p.gear.hand === 'bat' ? 1 : 0), 0), weapons);
  assert.ok(!JSON.stringify(w).includes('weapons') && !JSON.stringify(w).includes('armed'));
  assert.ok(w.inside);
  const half = w.trips.find((x) => x.job === 'search')!;
  assert.equal(half.phase, 'work');
  w.sites[half.to].dead = 1; w.people.forEach((p) => { p.hp = 100; });
  g.leaveRooms();
  while (half.phase === 'work') g.tick(1);
  assert.equal(w.sites[half.to].dead, 0);
  while (w.trips.length) g.tick(1);
  g.tick(3 * 1440);
  assert.equal(JSON.stringify(w).match(/null,"y"|NaN/), null);
  const again = JSON.stringify(w);
  assert.equal(JSON.stringify(upgrade(t, w)), again);
});

test('people arm themselves, and those who go out get the best of it', () => {
  const g = Game.start(T, homeFor(T), 2), w = g.w, [a, b, c] = w.people;
  assert.equal(w.people.filter((p) => p.gear.hand).length, 1);
  for (const p of w.people) p.gear = {};
  w.stock = stock(9, 1, 9, { knife: 1, bat: 1, pistol: 1 });
  g.outfit();
  assert.deepEqual([a.gear.hand, b.gear.hand, c.gear.hand, count(w.stock, 'pistol')], ['bat', 'knife', undefined, 1]);
  assert.equal(g.kitFor([c.id])[0].gear.hand, 'bat');
  assert.equal(c.gear.hand, undefined, 'asking changes nothing');
  assert.equal(g.wear(b.id, 'hand', 'pistol'), null);
  assert.equal(c.gear.hand, 'knife', 'the knife goes to whoever has nothing');
  g.send(T.buildings.find((x) => x.id !== w.home)!.id, 'search', [c.id], 'sneak');
  assert.deepEqual([a.gear.hand, b.gear.hand, c.gear.hand], ['knife', 'pistol', 'bat']);
  assert.notEqual(g.wear(c.id, 'hand', 'none'), null, 'nobody changes on the road');
  assert.equal(g.wear(b.id, 'hand', 'auto'), null);
  assert.equal(b.gear.hand, 'pistol', 'nothing better at home, so it stays');
});

test('gear found on the way is put on when it fills a gap', () => {
  const g = Game.start(T, homeFor(T), 2), p = g.w.people[1], rest = stock();
  p.gear = {}; p.bag = stock(BAG);
  assert.ok(g.take(p, 'spade', rest) && g.take(p, 'schoolbag', rest));
  assert.equal(g.room(p), BAG + 2);
  assert.ok(g.take(p, 'crowbar', rest));
  assert.deepEqual([p.gear.hand, count(p.bag, 'spade'), units(p.bag)], ['crowbar', 1, BAG + 1]);
  assert.ok(g.take(p, 'food', rest) && !g.take(p, 'food', rest));
  p.fixed = ['arms'];
  assert.ok(!g.take(p, 'pads', rest));
});

test('newspaper arm guards can be made, stop about half of all bites and do not last', () => {
  const g = Game.start(T, homeFor(T), 2), w = g.w;
  w.stock = stock(9, 1, 9, { paper: 2, tape: 1 });
  assert.equal(g.make('paperguards'), null);
  assert.equal(w.people.filter((p) => p.gear.arms === 'paperguards').length, 1);
  assert.equal(count(w.stock, 'paper') + count(w.stock, 'tape'), 0);
  assert.match(g.canMake('paperguards')!, /2 newspapers/);
  let bitten = 0, ruined = 0;
  for (let i = 0; i < 4000; i++) {
    const p = w.people[0];
    Object.assign(p, { hp: 100, bite: null, gear: { arms: 'paperguards' } });
    g.hurt(p, 1, 1, 'in a test', null);
    if (p.bite !== null) bitten++; else if (!p.gear.arms) ruined++;
  }
  assert.ok(Math.abs(bitten / 4000 - 0.5) < 0.04, `${bitten} bites`);
  assert.ok(Math.abs(ruined / (4000 - bitten) - 0.7) < 0.05, `${ruined} ruined`);
});

test('every recipe uses up what it says and nothing else, even if someone is wearing it', () => {
  for (const r of RECIPES) {
    const g = Game.start(T, homeFor(T), 2), w = g.w;
    for (const p of w.people) p.gear = {};
    w.stock = stock(5, 5, 5, { tape: 5, cloth: 5, paper: 5, knife: 1 });
    g.outfit();
    const all = (i: GearId | 'food'): number => count(w.stock, i) + (isGear(i) ? w.people.filter((p) => p.gear[GEAR[i].slot] === i).length : 0);
    const before = Object.fromEntries(ITEMS.map((i) => [i, all(i as GearId)]));
    assert.equal(g.make(r.make), null, r.make);
    for (const i of ITEMS) assert.equal(all(i as GearId), before[i] - count(r.needs, i) + (i === r.make ? 1 : 0), `${r.make}: ${i}`);
  }
});

test('the wheel only moves forward and ends full', () => {
  const g = Game.start(T, homeFor(T), 8), w = g.w, to = T.buildings.find((b) => b.kind === 'grocery')!.id;
  w.dead = []; w.sites[to].dead = 0;
  g.send(to, 'search', [w.people[0].id], 'walk');
  w.trips[0].moment = 0;
  const said = g.tripMinutes(to, 'search', 1, 'walk'), from = w.t;
  let last = 0;
  while (w.trips.length) { const { done } = g.progress(w.trips[0]); assert.ok(done >= last - 0.001 && done <= 1); last = done; g.tick(0.5); }
  assert.ok(last > 0.97, `ended at ${last}`);
  assert.ok(Math.abs(w.t - from - said) <= 3, `said ${said}, took ${w.t - from}`);
});

test('people alone miss some of it, and only the player finds the rest', () => {
  let there = 0, missed = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const g = Game.start(T, homeFor(T), seed), w = g.w, to = T.buildings.find((b) => b.kind === 'shop' || b.kind === 'unknown')!.id, s = w.sites[to];
    w.dead = []; s.dead = 0; there += units(s.loot);
    const visit = (job: 'search' | 'rooms'): string | null => {
      const no = g.send(to, job, w.people.slice(0, 2).map((p) => p.id), 'walk');
      if (!no) w.trips[0].moment = 0;
      while (!no && w.trips.length && !w.inside) g.tick(1);
      return no;
    };
    for (let i = 0; i < 12 && !visit('search'); i++);
    assert.equal(units(s.loot), 0);
    missed += units(s.hidden);
    if (!units(s.hidden)) continue;
    assert.equal(visit('rooms'), null);
    assert.equal(w.inside!.room.boxes.reduce((n, b) => n + units(b.loot), 0), units(s.hidden));
  }
  assert.ok(missed / there > 0.18 && missed / there < 0.36, `missed ${missed} of ${there}`);
});

test('a second team waits at the door while the player is inside somewhere else', () => {
  const g = Game.start(T, homeFor(T), 4), w = g.w, [x, y] = T.buildings.filter((b) => b.id !== w.home).toSorted((a, b) => g.minutesTo(a.id, 'walk') - g.minutesTo(b.id, 'walk'));
  w.dead = [];
  g.send(x.id, 'rooms', [w.people[0].id], 'walk'); g.send(y.id, 'rooms', [w.people[1].id], 'walk');
  g.tick(120);
  const first = w.inside!.trip, other = w.trips.find((t) => t.id !== first)!;
  assert.deepEqual([other.job, other.phase], ['rooms', 'work']);
  g.leaveRooms(); g.tick(1);
  assert.equal(w.inside!.trip, other.id);
});

test('a building is looked over for people once, not on every visit', () => {
  const g = Game.start(T, homeFor(T), 6), w = g.w, to = T.buildings.find((b) => b.kind === 'house' && b.id !== w.home)!.id;
  w.dead = []; w.sites.forEach((s, i) => { if (KINDS[T.buildings[i].kind].beds && i !== to) s.mine = true; });
  for (let i = 0; i < 80; i++) { w.sites[to].loot.food = 1; w.sites[to].dead = 0; g.send(to, 'search', [w.people[0].id], 'run'); w.trips[0].moment = 0; while (w.trips.length) g.tick(5); w.stock.food = 99; }
  assert.ok(w.people.length <= 5, `${w.people.length} people`);
});

test('every answer to every small moment works, and none of them brings the dead', () => {
  for (const m of MOMENTS) {
    assert.ok(m.at === 'any' || m.at === 'home' || m.at.every((k) => k in KINDS));
    for (let i = 0; i < Math.max(1, m.pick?.length ?? 0); i++) for (let seed = 1; seed <= 6; seed++) {
      const g = Game.start(T, homeFor(T), seed), w = g.w, kind: Kind | null = m.at === 'home' ? null : m.at === 'any' ? 'house' : m.at[seed % m.at.length];
      const site = kind === null ? w.home : T.buildings.find((b) => b.kind === kind && b.id !== w.home)?.id ?? T.buildings.find((b) => b.kind === 'house' && b.id !== w.home)!.id;
      const ids = w.people.slice(0, 2).map((p) => p.id);
      w.dead = [];
      if (kind) { w.sites[site].dead = 0; w.sites[site].loot.food = 3; g.send(site, 'search', ids, 'walk'); w.trips[0].moment = 0; while (w.trips[0].phase === 'out') g.tick(1); }
      for (let k = 0; k < 8; k++) g.addDead(T.edge[k % T.edge.length]);
      const at = { trip: kind ? w.trips[0].id : null, site, who: ids[0], other: ids[1] }, s = g.scene(at)!, dead = w.dead.length, folk = w.people.length;
      assert.ok(m.text(s).length > 5 && !m.text(s).includes('undefined'), m.id);
      if (!m.pick) continue;
      w.ask = { id: m.id, ...at, until: w.t + 60 };
      g.answer(i);
      assert.equal(w.ask, null);
      assert.equal(w.dead.length, dead, m.id);
      assert.ok(w.people.length >= folk && w.people.every((p) => p.bite === null && p.hp >= 90), m.id);
      assert.ok(!w.notes.some((n) => n.bad || /undefined|NaN/.test(n.text)), m.id);
      for (const v of Object.values(w.stock)) assert.ok(Number.isInteger(v) && v >= 0, m.id);
    }
  }
  assert.equal(new Set(MOMENTS.map((m) => m.id)).size, MOMENTS.length);
});

test('most trips ask nothing, and a question left alone answers itself', () => {
  let trips = 0, asks = 0, day = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const g = Game.start(T, homeFor(T), seed), w = g.w;
    w.dead = []; for (const s of w.sites) s.dead = 0;
    let last = -Infinity;
    for (const b of T.buildings.filter((x) => x.id !== w.home).slice(0, 60)) {
      w.stock.food = 99;
      if (g.send(b.id, 'search', w.people.slice(0, 2).map((p) => p.id), 'walk')) continue;
      trips++;
      for (let i = 0; i < 1000 && w.trips.length; i++) {
        const was = w.ask;
        g.tick(1);
        if (w.ask && w.ask !== was) { asks++; assert.ok(w.t - last > 9 * 60, 'two questions close together'); last = w.t; }
      }
      assert.equal(w.trips.length, 0);
    }
    day += w.t / 1440;
  }
  assert.ok(asks / trips > 0.02 && asks / trips < 0.15, `${asks} questions on ${trips} trips in ${day.toFixed(0)} days`);
});

test('state stays sane over long play in both styles', () => {
  for (const s of [CAREFUL, LOUD]) for (let seed = 20; seed < 26; seed++) {
    const { g } = play(T, seed, 12, s);
    const bad = JSON.stringify(g.w).match(/null,"y"|NaN/);
    assert.equal(bad, null);
    for (const v of Object.values(g.w.stock)) assert.ok(Number.isInteger(v) && v >= 0);
    for (const d of g.w.dead) { const p: Pt = [d.x, d.y]; assert.ok(p.every(Number.isFinite)); }
  }
  assert.equal(clock(7 * 60), '07:00');
});
