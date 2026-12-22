// Fetches the built-in towns that ship with the game: node scripts/build-towns.ts
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { compact, overpassQuery, type MapData } from '../src/sim/mapdata.ts';

const TOWNS: [string, number, number, string][] = [
  ['evans-city', 40.7685, -80.0625, 'Evans City, Pennsylvania'],
  ['astoria', 46.1885, -123.832, 'Astoria, Oregon'],
  ['whitby', 54.4865, -0.6135, 'Whitby, England'],
  ['marfa', 30.3095, -104.0205, 'Marfa, Texas'],
];
const list: { file: string; name: string }[] = [];
for (const [file, lat, lon, name] of TOWNS) {
  const path = `public/towns/${file}.json`;
  for (let k = 0; k < 4 && !existsSync(path); k++) {
    const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'JustOneMoreBite/0.1' }, body: new URLSearchParams({ data: overpassQuery(lat, lon) }) }).catch((e) => { console.log(String(e.cause ?? e)); return null; });
    if (r?.ok) writeFileSync(path, JSON.stringify(compact(await r.json() as Parameters<typeof compact>[0], lat, lon, name)));
    else { console.log(file, r?.status); await new Promise((s) => setTimeout(s, 8000)); }
  }
  if (existsSync(path)) { const m = JSON.parse(readFileSync(path, 'utf8')) as MapData; list.push({ file, name }); console.log(name, m.buildings.length, 'buildings', m.roads.length, 'roads'); }
}
writeFileSync('public/towns/index.json', JSON.stringify(list));
