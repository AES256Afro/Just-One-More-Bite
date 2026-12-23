/**
 * How the game turns out over many simulated games. `npm run balance` prints all three tables.
 *   node scripts/balance.ts outcome [days] [games]   how careful and careless play end
 *   node scripts/balance.ts days [days] [games]      what a careful player has and does, day by day
 *   node scripts/balance.ts night [trips]            the same trips by day and by night
 */
import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { Town } from '../src/sim/town.ts';
import { Game, type Pace } from '../src/sim/world.ts';
import { CAREFUL, hamlet, homeFor, LOUD, play, town } from '../tests/bot.ts';

type Table = 'outcome' | 'days' | 'night';
interface Job { table: Table; place: string; careful: boolean; days: number; games: number }
type Row = (string | number)[];

const HEAD: Record<Table, string[]> = {
  outcome: ['', 'play', 'going', 'people', 'lost', 'bites', 'killed', 'buildings', 'food', 'siege min', 'no-food min'],
  days: ['', 'day', 'going', 'trips', 'unsearched', 'buildings', 'food', 'medicine', 'boards', 'people', 'lost'],
  night: ['', 'pace', 'start', 'trips', 'spotted', 'health lost', '+/-', 'bites per 100', 'followed home'],
};
/** The days a row is printed for, as far as the games go. */
const MARKS = [1, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90, 120];
const load = (place: string): Town => place === 'hamlet' ? hamlet() : town(place);
const one = (v: number): string => v.toFixed(1);

function outcome({ place, careful, days, games }: Job): Row[] {
  const t = load(place), sum = new Array<number>(8).fill(0);
  let going = 0;
  for (let i = 1; i <= games; i++) {
    const r = play(t, i * 101, days, careful ? CAREFUL : LOUD), w = r.g.w;
    if (!w.ended) going++;
    [w.people.length, r.lost, r.bites, w.killed, w.sites.filter((x) => x.mine).length, w.stock.food, r.sieges, r.empty].forEach((v, k) => { sum[k] += v; });
  }
  return [[place, careful ? 'careful' : 'careless', `${going}/${games}`, ...sum.map((v) => one(v / games))]];
}

function byDay({ place, days, games }: Job): Row[] {
  const t = load(place), marks = MARKS.filter((d) => d < days).concat(days);
  const sums = marks.map(() => ({ going: 0, v: new Array<number>(8).fill(0) }));
  for (let i = 1; i <= games; i++) {
    let before = 0;
    play(t, i * 101, days, CAREFUL, (d, g, sent, lost) => {
      const at = marks.indexOf(d), w = g.w;
      if (at < 0 || w.ended) return;
      sums[at].going++;
      [sent - before, w.sites.filter((x) => !x.searched && !x.mine).length, w.sites.filter((x) => x.mine).length, w.stock.food, w.stock.medicine, w.stock.boards, w.people.length, lost].forEach((v, k) => { sums[at].v[k] += v; });
      before = sent;
    });
  }
  return marks.flatMap((d, k): Row[] => sums[k].going ? [[k ? '' : place, d, `${sums[k].going}/${games}`, ...sums[k].v.map((v) => one(v / sums[k].going))]] : []);
}

/** Two people walk 150 to 260 m to a building with nobody in it and back, so only the streets count. */
function night({ place, games }: Job): Row[] {
  const t = load(place), home = homeFor(t), c = t.buildings[home].c;
  const far = t.buildings.filter((b) => { const d = Math.hypot(b.c[0] - c[0], b.c[1] - c[1]); return d > 150 && d < 260; });
  const rows: Row[] = [];
  for (const pace of ['sneak', 'walk', 'run'] satisfies Pace[]) for (const hour of [10, 22]) {
    const hurt: number[] = [];
    let spotted = 0, bites = 0, followed = 0;
    for (let i = 1; i <= games; i++) {
      const g = Game.start(t, home, i * 13), b = far[i % far.length], ids = g.w.people.slice(0, 2).map((p) => p.id);
      g.w.t = hour * 60; g.w.sites[b.id].dead = 0;
      if (g.send(b.id, 'search', ids, pace)) continue;
      let seen = false;
      for (let m = 0; m < 400 && g.w.trips.length; m++) { g.tick(1); seen ||= g.w.dead.some((d) => d.mode === 'hunt'); }
      const team = ids.map((id) => g.person(id));
      if (seen) spotted++;
      if (g.besieging(home)) followed++;
      bites += team.filter((p) => !p || p.bite !== null).length;
      hurt.push(team.reduce((n, p) => n + 100 - (p?.hp ?? 0), 0));
    }
    const n = hurt.length, mean = hurt.reduce((a, b) => a + b, 0) / n, spread = Math.sqrt(hurt.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) / n);
    rows.push([rows.length ? '' : place, pace, `${hour}:00`, n, `${Math.round(100 * spotted / n)}%`, one(mean), one(spread), one(100 * bites / n), `${Math.round(100 * followed / n)}%`]);
  }
  return rows;
}

const RUN: Record<Table, (j: Job) => Row[]> = { outcome, days: byDay, night };

function print(table: Table, rows: Row[]): void {
  const all = [HEAD[table], ...rows.map((r) => r.map(String))], wide = HEAD[table].map((_, k) => Math.max(...all.map((r) => r[k].length)));
  for (const r of all) console.log(r.map((v, k) => k < 2 ? v.padEnd(wide[k]) : v.padStart(wide[k])).join('  ').trimEnd());
}

if (!isMainThread) parentPort!.postMessage(RUN[(workerData as Job).table](workerData as Job));
else {
  const args = process.argv.slice(2), only = args[0] && args[0] in RUN ? args.shift() as Table : null, [a, b] = args.map(Number);
  if (args.some((x) => !(Number(x) >= 1 && Number.isInteger(Number(x)))) || (!only && args.length)) {
    console.error('Use: node scripts/balance.ts [outcome [days] [games] | days [days] [games] | night [trips]]');
    process.exit(1);
  }
  const towns = ['evans-city', 'astoria', 'marfa'].filter((f) => existsSync(new URL(`../public/towns/${f}.json`, import.meta.url)));
  const jobs: Job[] = [
    ...[...towns, 'hamlet'].flatMap((place) => [true, false].map((careful): Job => ({ table: 'outcome', place, careful, days: a ?? 14, games: b ?? 30 }))),
    ...towns.map((place): Job => ({ table: 'days', place, careful: true, days: a ?? 60, games: b ?? 8 })),
    ...towns.map((place): Job => ({ table: 'night', place, careful: true, days: 0, games: a ?? 400 })),
  ].filter((j) => !only || j.table === only);
  const done = new Map<Job, Row[]>(), left = [...jobs];
  const lane = async (): Promise<void> => {
    for (let j = left.shift(); j; j = left.shift()) {
      const job = j;
      done.set(job, await new Promise<Row[]>((ok, no) => { new Worker(new URL(import.meta.url), { workerData: job }).once('message', ok).once('error', no); }));
    }
  };
  // Two cores stay free for whatever else the computer is doing.
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs.length, availableParallelism() - 2)) }, lane));
  for (const [table, title] of [['outcome', 'How it ends'], ['days', 'Careful play, day by day (trips since the row above, lost since the start, the rest at midnight)'], ['night', 'The same trips by day and by night, streets only']] as const) {
    const mine = jobs.filter((j) => j.table === table);
    if (!mine.length) continue;
    const { days, games } = mine[0];
    console.log(`\n${title}: ${table === 'night' ? `${games} trips` : `${days} days, ${games} games`} per row`);
    print(table, mine.flatMap((j) => done.get(j)!));
  }
}
