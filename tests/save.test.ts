import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Inside } from '../src/sim/interior.ts';
import type { MapData } from '../src/sim/mapdata.ts';
import { fileName, openFile, packFile, type Save } from '../src/sim/save.ts';
import { buildTown } from '../src/sim/town.ts';
import { Game, SAVE_VERSION, type World } from '../src/sim/world.ts';
import { CAREFUL, homeFor, load, LOUD, play } from './bot.ts';

const data = new Map<string, string>();
let room = Infinity;
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => data.get(k) ?? null, removeItem: (k: string) => { data.delete(k); },
    setItem: (k: string, v: string) => { if (v.length > room) throw new Error('QuotaExceededError'); data.set(k, v); },
  },
});
const { cards, dropSave, hintOff, lastSlot, nextSlot, rawSave, readSave, turnHintOff, writeSave } = await import('../src/ui/store.ts');

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const map = load('evans-city');
const fresh = (seed = 5): Save => { const t = buildTown(map); return { map, world: Game.start(t, homeFor(t), seed).w }; };
/** Plays a real game and hands over its state every few hours. */
function along(file: string, seed: number, days: number, style: typeof CAREFUL, f: (s: Save) => void): void {
  const m = load(file), tick = Game.prototype.tick;
  let n = 0;
  Game.prototype.tick = function (dt: number) { tick.call(this, dt); if (n++ % 37 === 0) f({ map: m, world: this.w }); };
  try { play(buildTown(m), seed, days, style); } finally { Game.prototype.tick = tick; }
}

test('every state a real game gets into can be saved to a file and opened again unchanged', () => {
  let seen = 0, trips = 0, asks = 0, bitten = 0, over = 0;
  for (const [file, seed, style] of [['evans-city', 1, CAREFUL], ['evans-city', 2, LOUD], ['astoria', 3, LOUD], ['marfa', 4, LOUD], ['marfa', 5, CAREFUL]] as const) {
    along(file, seed, 12, style, (s) => {
      seen++; trips += +(s.world.trips.length > 0); asks += +!!s.world.ask; bitten += +s.world.people.some((p) => p.bite !== null); over += +s.world.ended;
      assert.deepEqual(openFile(packFile(s)).world, copy(s.world));
    });
  }
  assert.ok(seen > 300 && trips > 50 && bitten > 5, `${seen} states, ${trips} with a trip, ${asks} with a question, ${bitten} with a bite, ${over} over`);
});

test('a game goes on the same from a file as without one', () => {
  const s = fresh(9), a = new Game(buildTown(map), copy(s.world)), r = openFile(packFile(s)), b = new Game(r.town, r.world);
  for (const g of [a, b]) { g.send(g.town.buildings.find((x) => !g.canSend(x.id, 'search', [g.w.people[0].id]))!.id, 'search', [g.w.people[0].id], 'sneak'); for (let i = 0; i < 900; i++) g.tick(1); }
  assert.deepEqual(copy(a.w), copy(b.w));
});

test('a game saved in the middle of a room search opens in that room', () => {
  const s = fresh(3), g = new Game(buildTown(map), s.world), two = g.w.people.slice(0, 2).map((p) => p.id);
  assert.equal(g.send(g.town.buildings.find((b) => !g.canSend(b.id, 'rooms', two))!.id, 'rooms', two, 'sneak'), null);
  for (let i = 0; i < 600 && !g.w.inside; i++) g.tick(1);
  assert.ok(g.w.inside);
  for (let i = 0; i < 6 && g.w.inside; i++) {
    const r = openFile(packFile(s));
    assert.deepEqual(r.world, copy(g.w));
    new Inside(g).endTurn();
  }
});

test('a 0.1.0 game inside a file is brought up to date', () => {
  const world = JSON.parse(readFileSync(new URL('./save-0.1.0.json', import.meta.url), 'utf8')) as World;
  const m: MapData = { lat: 44, lon: -103, name: 'Hamlet', buildings: [], roads: [{ p: [[-300, 0], [0, 4], [300, 0]], k: 'track', n: 'Farm Road' }], water: [], green: [], rail: [], pois: [] };
  for (const x of [-200, -90, -20, 60, 150, 260]) m.buildings.push({ p: [[x, 15], [x + 12, 15], [x + 12, 25], [x, 25]], t: { building: 'house' } });
  assert.equal(openFile(packFile({ map: m, world })).world.v, SAVE_VERSION);
});

test('files that are not a playable game are refused with a sentence', () => {
  const s = fresh(), no = (v: unknown, why: RegExp): void => { assert.throws(() => openFile(typeof v === 'string' ? v : JSON.stringify(v)), why); };
  const file = (f: (x: Save & { game: string }) => void): unknown => { const x = JSON.parse(packFile(s)) as Save & { game: string }; f(x); return x; };
  no('', /not a saved game/); no('hello', /not a saved game/); no('[]', /not a saved game/); no('null', /not a saved game/); no({ map, world: s.world }, /not a saved game/);
  no(packFile(s).slice(0, -500), /not a saved game/);
  no(file((x) => { x.world.v = SAVE_VERSION + 1; }), /newer version/);
  no(file((x) => { x.world.sites.pop(); }), /damaged/);
  no(file((x) => { x.world.home = 99999; }), /damaged/);
  no(file((x) => { x.world.people[0].gear = { hand: 'cannon' } as never; }), /damaged/);
  no(file((x) => { x.world.people[0].trip = 12345; }), /damaged/);
  no(file((x) => { (x.world.stock as Record<string, unknown>).food = '<b>9</b>'; }), /damaged/);
  no(file((x) => { x.map.buildings = {} as never; }), /damaged/);
  no(file((x) => { delete (x as Partial<Save>).world; }), /damaged/);
});

test('a file with any one value changed is refused, or can be played without a crash', () => {
  const t = buildTown(map), g = Game.start(t, homeFor(t), 21), two = g.w.people.slice(0, 2).map((p) => p.id);
  g.send(t.buildings.find((b) => !g.canSend(b.id, 'search', two))!.id, 'search', two, 'sneak');
  g.tick(3);
  const text = JSON.stringify(g.w), junk = [null, -1, 1e9, 0.5, 'x', [], {}, true];
  let n = 0, refused = 0, seed = 7;
  const next = (m: number): number => { seed = (seed * 48271) % 2147483647; return seed % m; };
  while (n++ < 500) {
    const world = JSON.parse(text) as World;
    let at: any = world;
    for (;;) {
      const keys = Object.keys(at), k = keys[next(keys.length)];
      if (at[k] === null || typeof at[k] !== 'object' || !Object.keys(at[k]).length || next(6) === 0) { at[k] = junk[next(junk.length)]; break; }
      at = at[k];
    }
    let r: ReturnType<typeof openFile>;
    try { r = openFile(packFile({ map, world })); } catch (e) { refused++; assert.match((e as Error).message, /damaged|newer version/); continue; }
    const q = new Game(r.town, r.world);
    for (let i = 0; i < 120; i++) q.tick(2);
  }
  assert.ok(refused > 100, `${refused} refused`);
});

test('the file name says the town and the day', () => {
  const s = fresh();
  assert.equal(fileName(s), 'just-one-more-bite-evans-city-day-1.json');
  assert.equal(fileName({ ...s, map: { ...map, name: 'Zürich / Äußere: Straße, CH' } }).replace(/[a-z0-9.-]/g, ''), '');
  assert.equal(fileName({ ...s, map: { ...map, name: '東京' } }), 'just-one-more-bite-game-day-1.json');
});

test('three slots: the 0.1.0 game is the first, a full list refuses, and only a finished game is replaced', () => {
  data.clear();
  assert.equal(lastSlot(), null);
  assert.deepEqual(nextSlot(), { slot: 1, over: null });
  data.set('jomb-save-1', JSON.stringify(fresh(1)));
  assert.equal(lastSlot(), 1);
  assert.equal(cards()[0].at, null);
  assert.equal(nextSlot()!.slot, 2);
  assert.ok(writeSave(2, fresh(2)) && writeSave(3, fresh(3)));
  assert.equal(lastSlot(), 3);
  assert.equal(nextSlot(), null);
  const gone = readSave(2)!;
  gone.world.ended = true; writeSave(2, gone);
  assert.equal(nextSlot()!.slot, 2);
  assert.equal(nextSlot()!.over!.town, map.name);
  dropSave(1);
  assert.deepEqual(nextSlot(), { slot: 1, over: null });
  dropSave(2);
  assert.equal(lastSlot(), 3);
});

test('a game that cannot be read stays listed, is never replaced and can still be taken out', () => {
  data.clear();
  data.set('jomb-save-1', '{"map":{"name":"Whit');
  assert.equal(cards()[0].broken, true);
  assert.equal(lastSlot(), null);
  assert.equal(nextSlot()!.slot, 2);
  writeSave(2, fresh(2)); writeSave(3, fresh(3));
  assert.equal(nextSlot(), null);
  assert.equal(rawSave(1), '{"map":{"name":"Whit');
});

test('a full browser is reported and leaves the stored game alone', () => {
  data.clear();
  writeSave(1, fresh(1));
  const was = rawSave(1);
  room = 100;
  assert.equal(writeSave(1, fresh(2)), false);
  room = Infinity;
  assert.equal(rawSave(1), was);
  assert.equal(hintOff(), false); turnHintOff(); assert.equal(hintOff(), true);
});
