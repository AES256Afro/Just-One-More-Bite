// How two ways of playing turn out over many games: node scripts/balance.ts [days] [games]
import { existsSync } from 'node:fs';
import { CAREFUL, hamlet, LOUD, play, town } from '../tests/bot.ts';

const days = Number(process.argv[2] ?? 14), games = Number(process.argv[3] ?? 30);
const places = ['evans-city', 'astoria', 'whitby', 'marfa'].filter((f) => existsSync(new URL(`../public/towns/${f}.json`, import.meta.url))).map((f) => [f, town(f)] as const);
for (const [name, t] of [...places, ['hamlet', hamlet()] as const]) for (const [style, s] of [['careful', CAREFUL], ['loud', LOUD]] as const) {
  let alive = 0, people = 0, sieges = 0, bites = 0, empty = 0, killed = 0, mine = 0, food = 0, dead = 0, lost = 0;
  const t0 = performance.now();
  for (let i = 1; i <= games; i++) {
    const r = play(t, i * 101, days, s);
    if (!r.g.w.ended) alive++;
    people += r.g.w.people.length; lost += r.lost; sieges += r.sieges; bites += r.bites; empty += r.empty; killed += r.g.w.killed; food += r.g.w.stock.food; dead += r.g.w.startDead;
    mine += r.g.w.sites.filter((x) => x.mine).length;
  }
  const a = (v: number): string => (v / games).toFixed(1);
  console.log(`${name.padEnd(11)} ${style.padEnd(8)} dead ${a(dead)} | alive ${alive}/${games} people ${a(people)} lost ${a(lost)} buildings ${a(mine)} food ${a(food)} | bites ${a(bites)} killed ${a(killed)} siege min ${a(sieges)} no-food min ${a(empty)} | ${Math.round(performance.now() - t0)} ms`);
}
