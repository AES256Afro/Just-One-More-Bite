import '@fontsource/overpass/latin-400.css';
import '@fontsource/overpass/latin-700.css';
import '@fontsource/overpass/latin-900.css';
import './style.css';
import { MapView } from './render/map.ts';
import { PlanView } from './render/plan.ts';
import { Inside, NOISE_MAX, steps } from './sim/interior.ts';
import type { MapData } from './sim/mapdata.ts';
import { buildTown, KINDS, units, type Stock, type Town } from './sim/town.ts';
import { BAG, boardsFor, clock, day, describe, DUSK, Game, isNight, PACE, type Job, type Pace, type Person } from './sim/world.ts';
import { $, btn, esc, onAct, setHtml } from './ui/dom.ts';
import { Start } from './ui/start.ts';
import { readSave, writeSave } from './ui/store.ts';

const canvas = $<HTMLCanvasElement>('map'), view = new MapView(canvas), plan = new PlanView($<HTMLCanvasElement>('plan'));
const SPEEDS = [0, 1, 3, 8];
let game: Game | null = null, map: MapData | null = null;
/** A town that is shown before a home has been picked in it. */
let choosing: Town | null = null, preview = false;
let pick: number | null = null, speed = 0, lastSpeed = 3, dirty = true, saveFailed = false;
let team = new Set<number>(), pace: Pace = 'sneak', why = '', list = false, open = true;
let who = -1, run = false;

const narrow = (): boolean => window.innerWidth <= 760;
const redraw = (): void => { dirty = true; };

const start = new Start({
  preview: (t) => { choosing = t; preview = !!t; pick = null; view.show(t); layout(); view.fit(330); redraw(); },
  begin: (m, t) => { map = m; choosing = t; preview = false; game = null; pick = null; $('hud').hidden = false; view.show(t); layout(); view.focus([0, 0], narrow() ? 1.7 : 2.4); draw(); },
  back: null,
});

function save(): void { if (game && map) saveFailed = !writeSave({ map, world: game.w }); }

function resume(): boolean {
  const s = readSave();
  if (!s) return false;
  try { map = s.map; const t = buildTown(s.map); game = new Game(t, s.world); view.show(t); } catch { game = null; return false; }
  choosing = null; preview = false; pick = null; start.close();
  $('hud').hidden = false;
  layout();
  view.focus(game.town.buildings[game.w.home].c, narrow() ? 2.2 : 3);
  setSpeed(0);
  if (game.w.inside) who = game.w.inside.room.folk[0]?.id ?? -1;
  return true;
}

function newGame(): void {
  setSpeed(0); save();
  $('hud').hidden = true;
  view.show(null); choosing = null;
  const had = game; game = null;
  start.open(had ? () => { resume(); draw(); } : null);
  redraw();
}

function settle(id: number): void {
  if (!choosing) return;
  game = Game.start(choosing, id, Math.floor(Math.random() * 2 ** 31));
  choosing = null; pick = null; why = '';
  layout(); view.focus(game.town.buildings[id].c, narrow() ? 2.2 : 3);
  setSpeed(1); save(); draw();
}

function setSpeed(n: number): void { if (n > 0) lastSpeed = n; speed = game?.w.ended ? 0 : n; redraw(); }
function select(id: number | null): void {
  pick = id; why = ''; open = true;
  if (game && id !== null) {
    const fit = game.atHome().filter((p) => p.hp > 40 && p.bite === null).sort((a, b) => b.hp - a.hp);
    team = new Set([...team].filter((i) => fit.some((p) => p.id === i)));
    if (!team.size) team = new Set(fit.slice(0, 2).map((p) => p.id));
  }
  // On a phone the order sheet covers half the map, so bring the building into the part that shows.
  const t = game?.town ?? choosing;
  if (t && id !== null && narrow()) { draw(); view.focus(t.buildings[id].c); }
  draw();
}

// ---- panels
const cap = (s: string): string => s[0].toUpperCase() + s.slice(1);
const bag = (s: Stock): string => describe(s) || 'nothing';

function bar(): string {
  if (!game) return `<div><b>Pick a building to live in</b></div>${btn('menu', 'Back')}`;
  const w = game.w, eat = w.people.length, m = w.t % 1440, left = isNight(w.t) ? (m < 360 ? 360 - m : 1800 - m) : DUSK - m;
  const cell = (l: string, v: string | number, low = false): string => `<div${low ? ' class="low"' : ''}>${l}<b>${v}</b></div>`;
  return cell('Day', day(w.t)) + cell(narrow() ? (isNight(w.t) ? 'Night' : 'Day time') : isNight(w.t) ? `Light in ${Math.ceil(left / 60)} h` : `Dark in ${Math.ceil(left / 60)} h`, clock(w.t))
    + cell('Food', w.stock.food, w.stock.food < eat * 2) + cell(narrow() ? 'Meds' : 'Medicine', w.stock.medicine, w.stock.medicine === 0) + cell('Boards', w.stock.boards) + cell(narrow() ? 'Arms' : 'Weapons', w.stock.weapons)
    + btn('menu', 'New', { label: 'New game' });
}

const personRow = (p: Person): string => {
  const t = p.trip !== null ? game!.trip(p.trip) : undefined;
  const state = p.bite !== null ? `<span class="bad">Bitten, ${Math.ceil(p.bite / 60)} h left</span>` : t ? (t.phase === 'back' ? 'Coming home' : t.phase === 'out' ? 'On the way out' : 'Working') : p.hp < 60 ? 'Hurt, resting' : 'Home';
  const need = p.bite !== null || p.hp < 90;
  return `<div class="person"><span><b>${esc(p.name)}</b> <small>${state}</small></span>${need && !t ? btn(`heal:${p.id}`, 'Give medicine', { off: game!.w.stock.medicine < 1, go: p.bite !== null }) : '<span></span>'}<div class="meter${p.hp < 40 ? ' low' : ''}" role="img" aria-label="Health ${Math.round(p.hp)} of 100"><i style="width:${Math.max(0, p.hp)}%"></i></div></div>`;
};

function homePanel(g: Game): string {
  const w = g.w, s = w.sites[w.home], n = g.besieging(w.home), no = g.reinforceCost(w.home), d = g.daily();
  if (w.ended) return `<h1>Everyone is gone</h1><p>You lasted ${day(w.t)} ${day(w.t) === 1 ? 'day' : 'days'} in ${esc(g.town.name)}.</p>${btn('menu', 'New game', { go: true })}`;
  const out = w.trips.map((t) => `<div class="between"><span>${esc(t.people.map((i) => g.person(i)!.name).join(' and '))}: ${t.phase === 'back' ? 'coming home' : `${t.phase === 'out' ? 'going to' : 'at'} the ${esc(g.label(t.to))}`}</span>${btn(`see:${t.to}`, 'Show')}</div>`).join('');
  return `<div class="between"><h2>Home: ${esc(g.label(w.home))}</h2></div>
<div class="between"><span>Walls</span><b class="${s.wall < 40 ? 'bad' : ''}">${Math.round(s.wall)}</b></div>
${n ? `<p class="bad">${n} at the walls. Stay quiet and they lose interest in about an hour, or fight them from the windows, which is loud.</p>` : ''}
<div class="row" role="group" aria-label="When the dead are at the walls">${btn('stance:quiet', 'Stay quiet', { on: w.stance === 'quiet' })}${btn('stance:fight', 'Fight', { on: w.stance === 'fight' })}</div>
${btn('wall', 'Strengthen walls, 2 boards', { off: !!no })}${no ? `<span class="why">${no}</span>` : '<span class="why">Hammering can be heard a short way off.</span>'}
${out}
<div><h3>People, ${w.people.length} of ${g.beds()} beds</h3>${w.people.map(personRow).join('')}</div>
<p class="why">Everyone eats once a day at 18:00. Your buildings give ${bag(d)} each morning.</p>
${btn('list', list ? 'Hide places' : 'Places nearby', { on: list })}${list ? places(g.town, g) : ''}${saveFailed ? '<p class="bad">This browser will not store your game. It will be lost when you close the page.</p>' : ''}`;
}

function places(t: Town, g: Game | null): string {
  const c = g ? t.buildings[g.w.home].c : [0, 0];
  const l = t.buildings.filter((b) => b.id !== g?.w.home && (g ? !(g.w.sites[b.id].searched && units(g.w.sites[b.id].loot) === 0) : b.area > 90))
    .sort((a, b) => Math.hypot(a.c[0] - c[0], a.c[1] - c[1]) - Math.hypot(b.c[0] - c[0], b.c[1] - c[1])).slice(0, 14);
  return `<div class="stack">${l.map((b) => btn(`see:${b.id}`, `${KINDS[b.kind].label}${b.street ? `, ${esc(b.street)}` : ''}`)).join('')}</div>`;
}

function buildingPanel(g: Game, id: number): string {
  const b = g.town.buildings[id], s = g.w.sites[id], k = KINDS[b.kind], trip = g.w.trips.find((t) => t.to === id);
  const gives = describe({ food: 0, medicine: 0, boards: 0, weapons: 0, ...k.gives });
  const head = `<div class="between"><h2>${k.label}</h2>${btn('close', 'Close')}</div><p>${esc(b.street || 'No street name')}${b.guessed ? '. Guessed by the game.' : ''}</p>`;
  if (trip) {
    const names = esc(trip.people.map((i) => g.person(i)!.name).join(' and '));
    return `${head}<p><b>${names}</b> ${trip.phase === 'out' ? 'on the way' : trip.phase === 'back' ? 'coming home' : `working, ${Math.max(0, Math.ceil(trip.left))} min left`}.${trip.fighting ? ' <span class="bad">Fighting.</span>' : ''}</p>
<p>Carrying ${bag(trip.people.reduce((n, i) => { const q = g.person(i)!.bag; return { food: n.food + q.food, medicine: n.medicine + q.medicine, boards: n.boards + q.boards, weapons: n.weapons + q.weapons }; }, { food: 0, medicine: 0, boards: 0, weapons: 0 }))}.</p>
${trip.phase !== 'work' ? paceRow(trip.pace, `tpace-${trip.id}`) : ''}${trip.phase !== 'back' ? btn(`recall:${trip.id}`, 'Call them home') : ''}`;
  }
  if (s.mine) return `${head}<div class="facts"><div><span>Walls</span><b>${Math.round(s.wall)}</b></div><div><span>Gives each morning</span><b>${gives || 'Beds only'}</b></div></div>${id === g.w.home ? '' : btn('go:move', 'Make this home')}${tell(g, id, 'move')}`;
  const min = g.minutesTo(id, pace), kind = k.loot[1], weight = { medicine: 3, weapons: 4, food: 1, boards: 1 };
  const likely = (['medicine', 'weapons', 'food', 'boards'] as const).filter((i) => kind[i] > 0).sort((x, y) => kind[y] * weight[y] - kind[x] * weight[x]).slice(0, 2).join(', ');
  const done = s.searched && s.dead === 0;
  const people = g.atHome();
  return `${head}<div class="facts"><div><span>${s.searched ? 'Left inside' : 'Likely inside'}</span><b>${s.searched ? bag(s.loot) : cap(likely || 'little')}</b></div><div><span>Dead inside</span><b class="${s.visited && s.dead ? 'bad' : ''}">${g.deadGuess(id)}</b></div>
<div><span>Walk each way</span><b>${min} min</b></div><div><span>To secure it</span><b>${boardsFor(b.area)} boards</b></div>
<div><span>Gives each morning</span><b>${gives || 'Nothing'}</b></div><div><span>Beds</span><b>${k.beds}</b></div></div>
<div><h3>Who goes</h3><div class="row">${people.map((p) => btn(`who:${p.id}`, `${esc(p.name)}${p.bite !== null ? ' (bitten)' : p.hp < 60 ? ' (hurt)' : ''}`, { on: team.has(p.id) })).join('') || 'Nobody is home.'}</div></div>
${paceRow(pace, 'pace')}
${done && units(s.loot) === 0 ? '' : btn('go:rooms', 'Search it room by room', { go: !done, off: !!g.canSend(id, 'rooms', [...team]) }) + btn('go:search', `Let them search alone, ${g.jobMinutes(id, 'search', team.size || 1)} min`, { off: !!g.canSend(id, 'search', [...team]) })}
${btn('go:secure', 'Secure it', { go: done, off: !!g.canSend(id, 'secure', [...team]) })}${tell(g, id, 'secure')}`;
}
const tell = (g: Game, id: number, job: Job): string => { const t = why || g.canSend(id, job, job === 'move' ? g.atHome().map((p) => p.id) : [...team]); return t && !(job === 'move' && id === g.w.home) ? `<span class="why">${esc(t)}</span>` : ''; };
const paceRow = (now: Pace, act: string): string => `<div><div class="row" role="group" aria-label="Pace">${(Object.keys(PACE) as Pace[]).map((p) => btn(`${act}:${p}`, PACE[p].label, { on: now === p })).join('')}</div><span class="why">The dead notice them from ${PACE[now].seen} m.</span></div>`;

function choosePanel(t: Town): string {
  const b = pick !== null ? t.buildings[pick] : null;
  if (!b) return `<h2>Choose your home</h2><p>Tap any building. Bigger ones have stronger walls. What it gives, it gives every morning.</p>${places(t, null)}`;
  const k = KINDS[b.kind];
  return `<div class="between"><h2>${k.label}</h2>${btn('close', 'Close')}</div><p>${esc(b.street || 'No street name')}</p>
<div class="facts"><div><span>Gives each morning</span><b>${describe({ food: 0, medicine: 0, boards: 0, weapons: 0, ...k.gives }) || 'Nothing'}</b></div><div><span>Beds</span><b>${k.beds + 4}</b></div></div>${btn('settle', 'Live here', { go: true })}`;
}

function turnsPanel(q: Inside): string {
  const g = q.g, r = q.room, f = q.who(who), p = f && g.person(who), out = q.canLeave();
  const box = f && r.boxes.find((b) => q.beside(who, b.at) && !(b.open && units(b.loot) === 0)), z = f && r.dead.find((d) => q.beside(who, d.at));
  const off = !f || f.ap < 1;
  return `<div class="between"><h2>${KINDS[g.town.buildings[q.site].kind].label}</h2><span>${clock(g.w.t)}, turn ${r.turn}</span></div>
<div class="row" role="group" aria-label="Who acts">${r.folk.map((x) => { const y = g.person(x.id)!; return btn(`fol:${x.id}`, `${esc(y.name)}, ${x.ap}`, { on: x.id === who }); }).join('')}</div>
${p ? `<div class="meter${p.hp < 40 ? ' low' : ''}" role="img" aria-label="Health ${Math.round(p.hp)} of 100"><i style="width:${p.hp}%"></i></div><p>${p.bite !== null ? '<span class="bad">Bitten.</span> ' : ''}Bag ${units(p.bag)} of ${BAG}: ${bag(p.bag)}</p>` : ''}
<p aria-live="polite"><b>${esc(why || r.say)}</b></p>
<div><div class="between"><span>Noise</span><span>${r.noise} of ${NOISE_MAX}</span></div><div class="meter${r.noise >= 7 ? ' loud' : ''}"><i style="width:${r.noise * 10}%"></i></div></div>
<div class="row" role="group" aria-label="How to move">${btn('gait:quiet', 'Quiet steps', { on: !run })}${btn('gait:run', 'Run, noise +2', { on: run })}</div>
${z ? btn(`hit:${z.id}`, `Hit it, ${Math.round(((p!.armed ? 0.85 : 0.6) + (z.awake ? 0 : 0.15)) * 100)}% chance, noise +1`, { go: true, off }) : ''}
${box ? btn(`box:${box.at}`, 'Search this, noise +1', { go: !z, off }) : btn('near', 'Go to the nearest shelf', { off })}
<div class="row">${btn('wait', 'End turn', { go: off })}${btn('leave', 'Leave', { off: !!out })}</div>${out ? `<span class="why">${esc(out)}</span>` : ''}`;
}

function draw(): void {
  dirty = true;
  const g = game, inside = g?.w.inside ? new Inside(g) : null;
  $('room').hidden = !inside;
  if (inside) {
    if (!inside.who(who)) who = inside.room.folk[0]?.id ?? -1;
    setHtml($('turns'), turnsPanel(inside));
    return;
  }
  if ($('hud').hidden) return;
  setHtml($('bar'), bar());
  const body = g ? (pick !== null && !g.w.ended ? buildingPanel(g, pick) : homePanel(g)) : choosing ? choosePanel(choosing) : '';
  const fold = narrow() ? btn('fold', open ? 'Hide' : pick !== null ? 'Show orders' : 'Show home', { cls: 'link' }) : '';
  setHtml($('panel'), open || !narrow() ? fold + body : fold);
  setHtml($('notes'), g ? g.w.notes.slice(narrow() ? -1 : -4).map((n) => `<button data-act="note:${n.site ?? ''}" class="${n.bad ? 'bad' : ''}">${clock(n.t)} ${esc(n.text)}</button>`).join('') : '');
  setHtml($('speed'), g && !g.w.ended ? SPEEDS.map((s) => btn(`speed:${s}`, s ? `${s}x` : 'Pause', { on: speed === s })).join('') : '');
  layout();
}

function layout(): void {
  const started = !$('start').hidden, hud = !$('hud').hidden, p = $('panel').getBoundingClientRect(), H = window.innerHeight;
  if (narrow()) {
    const sheet = started ? Math.round(H * 0.55) : hud ? Math.round(p.height) : 0;
    document.documentElement.style.setProperty('--sheet', `${sheet}px`);
    view.insets = { left: 0, right: 0, top: hud ? 60 : 0, bottom: sheet };
  } else view.insets = started ? { left: 500, top: 0, right: 0, bottom: 0 } : { left: 0, top: 0, right: hud ? 360 : 0, bottom: 0 };
}

// ---- orders from buttons
function act(a: string, b: string): void {
  const g = game;
  why = '';
  if (a === 'menu') return newGame();
  if (a === 'close') return select(null);
  if (a === 'fold') { open = !open; return draw(); }
  if (a === 'list') { list = !list; return draw(); }
  if (a === 'see') { const t = g?.town ?? choosing; if (t) view.focus(t.buildings[Number(b)].c); return select(Number(b)); }
  if (a === 'settle' && pick !== null) return settle(pick);
  if (!g) return;
  if (a === 'note' && b) { view.focus(g.town.buildings[Number(b)].c); return select(Number(b) === g.w.home ? null : Number(b)); }
  if (a === 'speed') setSpeed(Number(b));
  if (a === 'heal') why = g.heal(Number(b)) ?? '';
  if (a === 'wall') why = g.reinforce(g.w.home) ?? '';
  if (a === 'stance') g.w.stance = b === 'fight' ? 'fight' : 'quiet';
  if (a === 'who') { const i = Number(b); if (!team.delete(i)) team.add(i); }
  if (a === 'pace') pace = b as Pace;
  if (a.startsWith('tpace-')) g.setPace(Number(a.slice(6)), b as Pace);
  if (a === 'recall') g.recall(Number(b));
  if (a === 'go' && pick !== null) { why = g.send(pick, b as Job, [...team], pace) ?? ''; if (!why) { team = new Set(); if (speed === 0) setSpeed(lastSpeed); } }
  save(); draw();
}
for (const id of ['bar', 'panel', 'notes', 'speed']) onAct($(id), act);

// ---- orders inside a building
function indoors(f: (q: Inside) => string | null | void): void {
  const g = game;
  if (!g?.w.inside) return;
  const q = new Inside(g);
  why = f(q) ?? '';
  if (g.w.inside && q.room.folk.length) {
    if (q.room.folk.every((x) => x.ap < 1)) q.endTurn();
    else if ((q.who(who)?.ap ?? 0) < 1) who = q.room.folk.find((x) => x.ap > 0)!.id;
  }
  save(); draw();
}
/** Walks as close as this turn allows to a tile next to the target, then uses it if there is a move left. */
function approach(q: Inside, at: number, use: () => string | null): string | null {
  if (q.beside(who, at)) return use();
  const o = q.options(who, run), r = q.room, side = steps(r, at).filter((i) => o.has(i));
  if (!side.length) return 'Too far for this move. Tap a blue tile to get closer.';
  const len = (i: number): number => { let n = 0; for (let j = i; o.get(j)! >= 0; j = o.get(j)!) n++; return n; };
  const no = q.move(who, side.sort((x, y) => len(x) - len(y))[0], run);
  return no ?? ((q.who(who)?.ap ?? 0) > 0 ? use() : null);
}
onAct($('turns'), (a, b) => {
  if (a === 'fol') { who = Number(b); why = ''; return draw(); }
  if (a === 'gait') { run = b === 'run'; why = ''; return draw(); }
  indoors((q) => {
    if (a === 'hit') return q.hit(who, Number(b));
    if (a === 'box') return q.search(who, Number(b));
    if (a === 'wait') { q.endTurn(); return null; }
    if (a === 'leave') return q.leave();
    if (a === 'near') {
      const r = q.room, f = q.who(who)!, o = q.options(who, run);
      const gap = (i: number, j: number): number => Math.abs((i % r.w) - (j % r.w)) + Math.abs(Math.floor(i / r.w) - Math.floor(j / r.w));
      const boxes = r.boxes.filter((x) => !x.open && steps(r, x.at).some((i) => r.zone[i] >= 0 && r.seen[r.zone[i]])).sort((x, y) => gap(x.at, f.at) - gap(y.at, f.at));
      if (!boxes.length) return 'Every shelf you can see is open. Try a door.';
      const best = [...o.keys()].filter((i) => i !== f.at).sort((x, y) => gap(x, boxes[0].at) - gap(y, boxes[0].at))[0];
      return best === undefined ? 'There is no way past.' : q.move(who, best, run);
    }
    return null;
  });
});
$('plan').addEventListener('click', (e) => {
  const at = plan.tileAt(e.offsetX, e.offsetY);
  if (at === null) return;
  indoors((q) => {
    const f = q.room.folk.find((x) => x.at === at);
    if (f) { who = f.id; return null; }
    const z = q.room.dead.find((d) => d.at === at), b = q.room.boxes.find((x) => x.at === at);
    if (z) return approach(q, at, () => q.hit(who, z.id));
    if (b) return approach(q, at, () => q.search(who, at));
    return q.move(who, at, run);
  });
});

// ---- map gestures
const fingers = new Map<number, [number, number]>();
let moved = 0;
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); if (!fingers.size) moved = 0; fingers.set(e.pointerId, [e.offsetX, e.offsetY]); });
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const other = [...fingers].find(([i]) => i !== e.pointerId)?.[1];
  if (other) {
    const a = Math.hypot(f[0] - other[0], f[1] - other[1]), b = Math.hypot(e.offsetX - other[0], e.offsetY - other[1]);
    if (a > 5) view.zoom(b / a, (e.offsetX + other[0]) / 2, (e.offsetY + other[1]) / 2);
    view.pan((e.offsetX - f[0]) / 2, (e.offsetY - f[1]) / 2);
    moved = 99;
  } else {
    moved += Math.hypot(e.offsetX - f[0], e.offsetY - f[1]);
    if (moved > 7) view.pan(e.offsetX - f[0], e.offsetY - f[1]);
  }
  fingers.set(e.pointerId, [e.offsetX, e.offsetY]);
  redraw();
});
const lift = (e: PointerEvent): void => {
  const was = fingers.delete(e.pointerId);
  if (!was || e.type === 'pointercancel' || moved > 7 || fingers.size || preview || (!game && !choosing)) return;
  const id = view.hit(e.offsetX, e.offsetY);
  select(game && id === game.w.home ? null : id);
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.offsetX, e.offsetY); redraw(); }, { passive: false });
document.addEventListener('keydown', (e) => {
  if (!game || game.w.inside || (e.target as Element).closest('input, button, a') || e.metaKey || e.ctrlKey) return;
  if (e.key === ' ') { e.preventDefault(); setSpeed(speed ? 0 : lastSpeed); draw(); }
  if (e.key === 'Escape') select(null);
  const step: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] };
  if (step[e.key]) { view.pan(...step[e.key]); redraw(); }
  if (e.key === '+' || e.key === '=') { view.zoom(1.25, innerWidth / 2, innerHeight / 2); redraw(); }
  if (e.key === '-') { view.zoom(0.8, innerWidth / 2, innerHeight / 2); redraw(); }
});
window.addEventListener('resize', () => { draw(); redraw(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { setSpeed(0); save(); draw(); } });
window.addEventListener('pagehide', save);

// ---- clock
let then = performance.now(), panelAt = 0, savedAt = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - then) / 1000);
  then = now;
  const g = game;
  if (g && speed && !g.w.inside && !g.w.ended) {
    const last = g.w.notes.at(-1);
    g.tick(dt * speed);
    const from = last ? g.w.notes.lastIndexOf(last) + 1 : 0;
    // Stop for bad news, so nobody is lost while you look away.
    if (g.w.notes.slice(from).some((n) => n.bad)) { setSpeed(0); save(); draw(); }
    if (g.w.inside) { who = -1; run = false; why = ''; save(); draw(); }
    dirty = true;
    if (now - panelAt > 250) { panelAt = now; draw(); }
    if (now - savedAt > 10000) { savedAt = now; save(); }
  }
  if (dirty) {
    dirty = false;
    view.resize();
    if (g?.w.inside) {
      const q = new Inside(g);
      plan.draw(q.room, q.room.folk.map((f) => g.person(f.id)!), who, new Set([...q.options(who, run).keys()].filter((i) => i !== q.who(who)?.at)), `Noise ${q.room.noise} of ${NOISE_MAX}`);
    } else view.draw(g, pick, preview);
  }
  requestAnimationFrame(frame);
}
if (!resume()) start.open(null);
void document.fonts.ready.then(redraw);
draw();
requestAnimationFrame(frame);
if (import.meta.env.DEV) Object.assign(window, { jomb: { get game() { return game; }, view, draw } });
