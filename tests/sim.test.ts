import test from 'node:test';
import assert from 'node:assert/strict';
import { dist, type Pt } from '../src/sim/geo.ts';
import { compact, overpassQuery, snap } from '../src/sim/mapdata.ts';
import { buildTown, kindFromTags, units, Ways } from '../src/sim/town.ts';
import { clock, Game } from '../src/sim/world.ts';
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
  const sum = (): number => units(w.stock) + units(w.sites[to].loot) + w.people.reduce((n, p) => n + units(p.bag) + (p.armed ? 1 : 0), 0);
  const before = sum();
  assert.equal(g.send(to, 'search', w.people.slice(0, 2).map((p) => p.id), 'walk'), null);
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
          const best = [...q.options(f.id, false).keys()].toSorted((a, c) => far(a) - far(c))[0];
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
