import '@fontsource/overpass/latin-400.css';
import '@fontsource/overpass/latin-700.css';
import '@fontsource/overpass/latin-900.css';
import './style.css';
import { MapView } from './render/map.ts';
import { PlanView } from './render/plan.ts';
import { Inside, NOISE_MAX, steps } from './sim/interior.ts';
import type { MapData } from './sim/mapdata.ts';
import { count, describe, effect, FINDS, GEAR, isGear, ITEMS, MATERIALS, nameOf, pour, RECIPES, SLOTS, stock, units, worn, type GearId, type Slot, type Stock } from './sim/items.ts';
import { keepName, MOMENTS } from './sim/moments.ts';
import { KINDS, type Kind, type Town } from './sim/town.ts';
import { restore } from './sim/save.ts';
import { boardsFor, clock, day, DUSK, Game, isNight, PACE, type Job, type Pace, type Person, type Trip } from './sim/world.ts';
import { $, btn, esc, onAct, setHtml } from './ui/dom.ts';
import { homeScreen } from './ui/device.ts';
import { Start } from './ui/start.ts';
import { hintOff, key, lastSlot, nextSlot, readSave, writeSave, type SaveSlot } from './ui/store.ts';

const canvas = $<HTMLCanvasElement>('map'), view = new MapView(canvas), plan = new PlanView($<HTMLCanvasElement>('plan'));
const SPEEDS = [0, 1, 3, 8];
let game: Game | null = null, map: MapData | null = null;
/** Where the running game is stored. */
let place: SaveSlot | null = null;
/** A town that is shown before a home has been picked in it. */
let choosing: Town | null = null, preview = false;
let pick: number | null = null, speed = 0, lastSpeed = 3, dirty = true, saveFailed = false;
let team = new Set<number>(), pace: Pace = 'sneak', why = '', list = false, open = true;
let who = -1, run = false;
/** What the side panel shows when no building is picked. */
let tab: 'home' | 'gear' | 'person' = 'home', man = -1, slot: Slot | null = null;
/** The question the game has already stopped for, and the speed to go back to after the answer. */
let asked = '', resumeAt = 0;

const narrow = (): boolean => window.innerWidth <= 760;
const redraw = (): void => { dirty = true; };

const start = new Start({
  preview: (t) => { choosing = t; preview = !!t; pick = null; view.show(t); layout(); view.fit(330); redraw(); },
  begin: (m, t) => { map = m; choosing = t; preview = false; game = null; pick = null; $('hud').hidden = false; view.show(t); layout(); view.focus([0, 0], narrow() ? 1.7 : 2.4); draw(); },
  play: (n) => { const no = resume(n); draw(); return no; },
});

function save(): void { if (game && map && place) saveFailed = !writeSave(place, { map, world: game.w }); }

/** Opens a stored game, or says why it cannot. The stored copy stays as it is until the first change. */
function resume(n: SaveSlot): string | null {
  const s = readSave(n);
  try {
    if (!s) throw new Error('This game is damaged and cannot be opened.');
    const r = restore(s);
    map = r.map; game = new Game(r.town, r.world); place = n; saveFailed = false; view.show(r.town);
  } catch (e) { return (e as Error).message; }
  choosing = null; preview = false; pick = null; tab = 'home'; asked = ''; resumeAt = 0; start.close();
  $('hud').hidden = false;
  layout();
  view.focus(game.town.buildings[game.w.home].c, narrow() ? 2.2 : 3);
  setSpeed(0);
  if (game.w.inside) who = game.w.inside.room.folk[0]?.id ?? -1;
  return null;
}

/** Back to the list of games. */
function leave(error = '', store = true): void {
  setSpeed(0);
  if (store) save();
  $('hud').hidden = true; $('room').hidden = true;
  view.show(null); choosing = null; game = null; place = null;
  start.open(error);
  redraw();
}

function settle(id: number): void {
  const to = nextSlot();
  if (!choosing) return;
  if (!to) return leave('All three places for games are taken. Delete one first.');
  place = to.slot;
  game = Game.start(choosing, id, Math.floor(Math.random() * 2 ** 31));
  choosing = null; pick = null; why = ''; tab = 'home'; asked = ''; resumeAt = 0;
  layout(); view.focus(game.town.buildings[id].c, narrow() ? 2.2 : 3);
  setSpeed(1); save(); draw();
}

function setSpeed(n: number): void { if (n > 0) lastSpeed = n; speed = game?.w.ended ? 0 : n; redraw(); }
function select(id: number | null): void {
  pick = id; why = ''; open = true; tab = 'home'; slot = null;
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
const bag = (s: Partial<Stock>): string => describe(s) || 'nothing';
const wheel = (done: number, big = false): string => `<i class="wheel${big ? ' big' : ''}" style="--p:${Math.round(done * 100)}%" role="img" aria-label="${Math.round(done * 100)}% done"></i>`;
const names = (ids: number[]): string => esc(ids.map((i) => game!.person(i)!.name).join(' and '));
const doing = (g: Game, t: Trip): string => t.fighting ? 'fighting' : t.phase === 'back' ? 'coming home' : t.phase === 'out' ? 'on the way there' : t.job === 'rooms' ? 'waiting for you at the door' : g.w.ask?.trip === t.id ? 'waiting for an answer' : t.job === 'secure' ? 'securing it' : 'searching';
const kit = (p: Person): string => (Object.keys(SLOTS) as Slot[]).flatMap((s) => p.gear[s] ? [worn(p.gear[s])] : []).join(', ');

function bar(): string {
  if (!game) return `<div><b>Pick a building to live in</b></div>${btn('menu', 'Back')}`;
  const w = game.w, eat = w.people.length, m = w.t % 1440, left = isNight(w.t) ? (m < 360 ? 360 - m : 1800 - m) : DUSK - m;
  const cell = (l: string, v: string | number, low = false): string => `<div${low ? ' class="low"' : ''}>${l}<b>${v}</b></div>`;
  return cell('Day', day(w.t)) + cell(narrow() ? (isNight(w.t) ? 'Night' : 'Day time') : isNight(w.t) ? `Light in ${Math.ceil(left / 60)} h` : `Dark in ${Math.ceil(left / 60)} h`, clock(w.t))
    + cell('Food', w.stock.food, w.stock.food < eat * 2) + cell(narrow() ? 'Meds' : 'Medicine', w.stock.medicine, w.stock.medicine === 0) + cell('Boards', w.stock.boards)
    + btn('gear', 'Gear', { on: tab !== 'home' && pick === null }) + btn('menu', 'Games', { label: 'Your games, and start a new one' });
}

const personRow = (p: Person): string => {
  const t = p.trip !== null ? game!.trip(p.trip) : undefined;
  const state = p.bite !== null ? `<span class="bad">Bitten, ${Math.ceil(p.bite / 60)} h left</span>` : t ? (t.phase === 'back' ? 'Coming home' : t.phase === 'out' ? 'On the way out' : 'Working') : p.hp < 60 ? 'Hurt, resting' : 'Home';
  const need = p.bite !== null || p.hp < 90;
  return `<div class="person"><span>${btn(`man:${p.id}`, esc(p.name), { cls: 'link' })} <small>${state}</small></span>${need && !t ? btn(`heal:${p.id}`, 'Give medicine', { off: game!.w.stock.medicine < 1, go: p.bite !== null }) : '<span></span>'}<div class="meter${p.hp < 40 ? ' low' : ''}" role="img" aria-label="Health ${Math.round(p.hp)} of 100"><i style="width:${Math.max(0, p.hp)}%"></i></div><small>${esc(cap(kit(p) || 'nothing but their hands'))}</small></div>`;
};

function homePanel(g: Game): string {
  const w = g.w, s = w.sites[w.home], n = g.besieging(w.home), no = g.reinforceCost(w.home), d = g.daily();
  if (w.ended) return `<h1>Everyone is gone</h1><p>You lasted ${day(w.t)} ${day(w.t) === 1 ? 'day' : 'days'} in ${esc(g.town.name)}.</p>${btn('menu', 'New game', { go: true })}`;
  const out = w.trips.map((t) => { const { done, left } = g.progress(t); return `<div class="trip">${wheel(done)}<span><b>${names(t.people)}</b><br>${cap(esc(g.label(t.to)))}: ${doing(g, t)}, ${Math.ceil(left)} min left</span>${btn(`see:${t.to}`, 'Show')}</div>`; }).join('');
  const keeps = w.story.keeps.map((k) => keepName(k, w.story.cat));
  return `<div class="between"><h2>Home: ${esc(g.label(w.home))}</h2></div>
<div class="between"><span>Walls</span><b class="${s.wall < 40 ? 'bad' : ''}">${Math.round(s.wall)}</b></div>
${n ? `<p class="bad">${n} at the walls. Stay quiet and they lose interest in about an hour, or fight them from the windows, which is loud.</p>` : ''}
<div class="row" role="group" aria-label="When the dead are at the walls">${btn('stance:quiet', 'Stay quiet', { on: w.stance === 'quiet' })}${btn('stance:fight', 'Fight', { on: w.stance === 'fight' })}</div>
${btn('wall', 'Strengthen walls, 2 boards', { off: !!no })}${no ? `<span class="why">${no}</span>` : '<span class="why">Hammering can be heard a short way off.</span>'}
${out}
<div><h3>People, ${w.people.length} of ${g.beds()} beds</h3>${w.people.map(personRow).join('')}</div>
${keeps.length ? `<p>Around the place: ${esc(keeps.join(', '))}.</p>` : ''}
<p class="why">Everyone eats once a day at 18:00. Your buildings give ${bag(d)} each morning.</p>
${btn('list', list ? 'Hide places' : 'Places nearby', { on: list })}${list ? places(g.town, g) : ''}${homeScreen() === 'missing' && !hintOff() ? `<p class="why">This browser can delete your game after a week away. ${btn('menu', 'How to keep it', { cls: 'link' })}</p>` : ''}${saveFailed ? '<p class="bad">This browser will not store your game. It will be lost when you close the page.</p>' : ''}`;
}

function askPanel(g: Game): string {
  const a = g.w.ask!, s = g.scene(a), m = MOMENTS.find((x) => x.id === a.id);
  if (!s || !m?.pick) return '';
  return `<h2>${esc(cap(a.trip === null ? 'At home' : g.label(a.site)))}</h2><p>${esc(m.text(s))}</p>
<div class="stack">${m.pick.map((o, i) => btn(`say:${i}`, `${esc(o.label)}${o.hint ? `<small>${esc(o.hint)}</small>` : ''}`, { cls: 'say' })).join('')}</div>
<p class="why">If you let time run, they sort it out themselves.</p>`;
}

function gearPanel(g: Game): string {
  const s = g.w.stock, spare = ITEMS.filter(isGear).filter((i) => count(s, i));
  return `<div class="between"><h2>Gear</h2>${btn('close', 'Close')}</div>
<p>People put on what is there by themselves, and whoever goes out gets the best of it. Tap a name to choose for them.</p>
<div class="stack">${g.w.people.map((p) => btn(`man:${p.id}`, `${esc(p.name)}<small>${esc(cap(kit(p) || 'nothing but their hands'))}</small>`, { cls: 'say' })).join('')}</div>
<h3>Make something</h3><p>You have ${bag({ boards: s.boards, ...Object.fromEntries(MATERIALS.map((i) => [i, count(s, i)])) })}.</p>
${RECIPES.map((r) => { const no = g.canMake(r.make); return `<div class="make"><span><b>${cap(worn(r.make))}</b><br>${effect(r.make)}.<br>Needs ${describe(r.needs)}.</span>${btn(`make:${r.make}`, 'Make', { off: !!no, label: `Make ${worn(r.make)}` })}</div>`; }).join('')}
${why ? `<p class="why">${esc(why)}</p>` : ''}
<h3>Not in use</h3>${spare.length ? spare.map((i) => `<p><b>${s[i]} ${nameOf(i, s[i])}</b><br>${effect(i)}.</p>`).join('') : '<p>Nothing. It is all on somebody.</p>'}`;
}

function personPanel(g: Game, p: Person): string {
  const away = p.trip !== null;
  const row = (s: Slot): string => {
    const now = p.gear[s], mine = p.fixed.includes(s), l = slot === s && !away ? g.choices(p.id, s) : null;
    return `<div class="slot"><div class="between"><span>${SLOTS[s]}<br><b>${now ? cap(worn(now)) : 'Nothing'}</b>${now ? `<br><small>${effect(now)}.</small>` : ''}${mine ? '<br><small>Your choice.</small>' : ''}</span>${away ? '' : btn(`slot:${s}`, l ? 'Done' : 'Change', { label: `${l ? 'Done with' : 'Change'} ${SLOTS[s].toLowerCase()}` })}</div>
${l ? `<div class="stack">${btn('wear:auto', 'Let them choose', { on: !mine })}${btn('wear:none', 'Nothing', { on: mine && !now })}${l.map((c) => btn(`wear:${c.item}`, `${cap(worn(c.item))}${c.free ? '' : `, from ${esc(c.on[0])}`}<small>${effect(c.item)}</small>`, { cls: 'say', on: mine && now === c.item })).join('')}</div>` : ''}</div>`;
  };
  return `<div class="between"><h2>${esc(p.name)}</h2>${btn('gear', 'Back')}</div>
<p>Health ${Math.round(p.hp)} of 100. Carries up to ${g.room(p)} things.${away ? ` Away: ${bag(p.bag)} in the bag.` : ''}</p>
${why ? `<p class="why">${esc(why)}</p>` : ''}${(Object.keys(SLOTS) as Slot[]).map(row).join('')}`;
}

/** What a kind of place is likely to hold: the plain goods by weight, then what else turns up there most often. */
function likely(kind: Kind): string {
  const most = KINDS[kind].loot[1], weight = { medicine: 3, food: 1, boards: 1 };
  const plain = (['medicine', 'food', 'boards'] as const).filter((i) => most[i] > 0).sort((x, y) => most[y] * weight[y] - most[x] * weight[x]).slice(0, 2);
  const more = FINDS[kind].filter(([, c]) => c >= 0.3).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([i]) => nameOf(i, 2).replace(/^(pairs|rolls|pieces) of /, ''));
  return [...plain, ...more].join(', ') || 'little';
}

function places(t: Town, g: Game | null): string {
  const c = g ? t.buildings[g.w.home].c : [0, 0];
  const l = t.buildings.filter((b) => b.id !== g?.w.home && (g ? !(g.w.sites[b.id].searched && units(g.w.sites[b.id].loot) === 0) : b.area > 90))
    .sort((a, b) => Math.hypot(a.c[0] - c[0], a.c[1] - c[1]) - Math.hypot(b.c[0] - c[0], b.c[1] - c[1])).slice(0, 14);
  return `<div class="stack">${l.map((b) => btn(`see:${b.id}`, `${KINDS[b.kind].label}${b.street ? `, ${esc(b.street)}` : ''}`)).join('')}</div>`;
}

function buildingPanel(g: Game, id: number): string {
  const b = g.town.buildings[id], s = g.w.sites[id], k = KINDS[b.kind], trip = g.w.trips.find((t) => t.to === id);
  const gives = describe(k.gives);
  const head = `<div class="between"><h2>${k.label}</h2>${btn('close', 'Close')}</div><p>${esc(b.street || 'No street name')}${b.guessed ? '. Guessed by the game.' : ''}</p>`;
  if (trip) {
    const { done, left } = g.progress(trip), load = stock();
    for (const i of trip.people) pour(g.person(i)!.bag, load);
    return `${head}<div class="trip">${wheel(done, true)}<span><b>${names(trip.people)}</b><br><span class="${trip.fighting ? 'bad' : ''}">${cap(doing(g, trip))}</span><br>Home in ${Math.ceil(left)} min</span></div>
<p>Carrying ${bag(load)}.</p>
${trip.phase !== 'work' ? paceRow(trip.pace, `tpace-${trip.id}`, g.hush(trip.people)) : ''}${trip.phase !== 'back' ? btn(`recall:${trip.id}`, 'Call them home') : ''}`;
  }
  if (s.mine) return `${head}<div class="facts"><div><span>Walls</span><b>${Math.round(s.wall)}</b></div><div><span>Gives each morning</span><b>${gives || 'Beds only'}</b></div></div>${id === g.w.home ? '' : btn('go:move', 'Make this home')}${tell(g, id, 'move')}`;
  const min = g.minutesTo(id, pace), done = s.searched && s.dead === 0, people = g.atHome(), ids = [...team].filter((i) => people.some((p) => p.id === i)), n = ids.length || 1;
  const empty = done && units(s.loot) === 0, missed = units(s.hidden) > 0, secure = `Secure it, back in ${g.tripMinutes(id, 'secure', n, pace)} min`;
  return `${head}<div class="facts"><div><span>${s.searched ? 'Left inside' : 'Likely inside'}</span><b>${s.searched ? cap(bag(s.loot)) : cap(likely(b.kind))}</b></div><div><span>Dead inside</span><b class="${s.visited && s.dead ? 'bad' : ''}">${g.deadGuess(id)}</b></div>
<div><span>Walk each way</span><b>${min} min</b></div><div><span>To secure it</span><b>${boardsFor(b.area)} boards</b></div>
<div><span>Gives each morning</span><b>${gives || 'Nothing'}</b></div><div><span>Beds</span><b>${k.beds}</b></div></div>
<div><h3>Who goes</h3><div class="row">${people.map((p) => btn(`who:${p.id}`, `${esc(p.name)}${p.bite !== null ? ' (bitten)' : p.hp < 60 ? ' (hurt)' : ''}`, { on: team.has(p.id) })).join('') || 'Nobody is home.'}</div>${ids.length ? `<p class="why">${g.kitFor(ids).map((p) => `${esc(p.name)}: ${esc(kit(p) || 'bare hands')}.`).join(' ')}</p>` : ''}</div>
${paceRow(pace, 'pace', g.hush(ids))}
${done && !empty ? btn('go:secure', secure, { off: !!g.canSend(id, 'secure', ids) }) : ''}
${done && !missed ? '' : `<div>${btn('go:rooms', done ? 'Look again yourself, room by room' : 'Go in yourself, room by room', { cls: 'link', off: !!g.canSend(id, 'rooms', ids) })}<br><span class="why">${done ? 'They missed something in there.' : 'You move them turn by turn. It takes longer and finds what they would miss, about a quarter of what is there.'}</span></div>`}
<div class="foot">${tell(g, id, empty ? 'secure' : 'search')}${empty ? btn('go:secure', secure, { go: true, off: !!g.canSend(id, 'secure', ids) }) : btn('go:search', `${done ? 'Fetch the rest' : 'Search it'}, back in ${g.tripMinutes(id, 'search', n, pace)} min`, { go: true, off: !!g.canSend(id, 'search', ids) })}</div>`;
}
const tell = (g: Game, id: number, job: Job): string => { const t = why || g.canSend(id, job, job === 'move' ? g.atHome().map((p) => p.id) : [...team]); return t && !(job === 'move' && id === g.w.home) ? `<span class="why">${esc(t)}</span>` : ''; };
const paceRow = (now: Pace, act: string, hush: number): string => `<div><div class="row" role="group" aria-label="Pace">${(Object.keys(PACE) as Pace[]).map((p) => btn(`${act}:${p}`, PACE[p].label, { on: now === p })).join('')}</div><span class="why">The dead notice them from ${Math.round(PACE[now].seen * hush)} m.</span></div>`;

function choosePanel(t: Town): string {
  const b = pick !== null ? t.buildings[pick] : null;
  if (!b) return `<h2>Choose your home</h2><p>Tap any building. Bigger ones have stronger walls. What it gives, it gives every morning.</p>${places(t, null)}`;
  const k = KINDS[b.kind];
  return `<div class="between"><h2>${k.label}</h2>${btn('close', 'Close')}</div><p>${esc(b.street || 'No street name')}</p>
<div class="facts"><div><span>Gives each morning</span><b>${describe(k.gives) || 'Nothing'}</b></div><div><span>Beds</span><b>${k.beds + 4}</b></div></div>${btn('settle', 'Live here', { go: true })}`;
}

function turnsPanel(q: Inside): string {
  const g = q.g, r = q.room, f = q.who(who), p = f && g.person(who), out = q.canLeave();
  const box = f && r.boxes.find((b) => q.beside(who, b.at) && q.useful(who, b.at)), z = f && r.dead.find((d) => q.beside(who, d.at));
  const off = !f || f.ap < 1, next = f && q.next(who);
  return `<div class="between"><h2>${KINDS[g.town.buildings[q.site].kind].label}</h2><span>${clock(g.w.t)}, turn ${r.turn}</span></div>
<div class="row" role="group" aria-label="Who acts">${r.folk.map((x) => { const y = g.person(x.id)!; return btn(`fol:${x.id}`, `${esc(y.name)}, ${x.ap}`, { on: x.id === who }); }).join('')}</div>
${p ? `<div class="meter${p.hp < 40 ? ' low' : ''}" role="img" aria-label="Health ${Math.round(p.hp)} of 100"><i style="width:${p.hp}%"></i></div><p>${p.bite !== null ? '<span class="bad">Bitten.</span> ' : ''}Bag ${units(p.bag)} of ${g.room(p)}: ${bag(p.bag)}</p><p class="why">${esc(cap(kit(p) || 'nothing but their hands'))}</p>` : ''}
<p aria-live="polite"><b>${esc(why || r.say)}</b></p>
<div><div class="between"><span>Noise</span><span>${r.noise} of ${NOISE_MAX}</span></div><div class="meter${r.noise >= 7 ? ' loud' : ''}"><i style="width:${r.noise * 10}%"></i></div></div>
<div class="row" role="group" aria-label="How to move">${btn('gait:quiet', 'Quiet steps', { on: !run })}${btn('gait:run', 'Run, noise +2', { on: run })}</div>
${z ? btn(`hit:${z.id}`, `Hit it, ${Math.round(q.odds(who, z.awake) * 100)}% chance, noise +${p!.gear.hand && GEAR[p!.gear.hand].loud ? 6 : 1}`, { go: true, off }) : ''}
${box ? btn(`box:${box.at}`, 'Search this, noise +1', { go: !z, off }) : next ? btn('near', next.box ? 'Go to the nearest shelf' : 'Go to the next door', { off }) : ''}
<div class="foot">${out ? `<span class="why">${esc(out)}</span>` : ''}<div class="row">${btn('wait', 'End turn', { go: off })}${btn('leave', 'Leave', { off: !!out })}</div></div>`;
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
  const p = g && tab === 'person' ? g.person(man) : undefined;
  const body = g ? (g.w.ask && !g.w.ended ? askPanel(g) : pick !== null && !g.w.ended ? buildingPanel(g, pick) : g.w.ended || tab === 'home' ? homePanel(g) : p ? personPanel(g, p) : gearPanel(g)) : choosing ? choosePanel(choosing) : '';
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
  if (a === 'menu') return leave();
  if (a === 'close') return select(null);
  if (a === 'fold') { open = !open; return draw(); }
  if (a === 'list') { list = !list; return draw(); }
  if (a === 'see') { const t = g?.town ?? choosing; if (t) view.focus(t.buildings[Number(b)].c); return select(Number(b)); }
  if (a === 'settle' && pick !== null) return settle(pick);
  if (!g) return;
  if (a === 'note' && b) { view.focus(g.town.buildings[Number(b)].c); return select(Number(b) === g.w.home ? null : Number(b)); }
  if (a === 'speed') setSpeed(Number(b));
  if (a === 'say') { g.answer(Number(b)); if (resumeAt && !speed) setSpeed(resumeAt); resumeAt = 0; }
  if (a === 'gear') { tab = tab === 'gear' && pick === null ? 'home' : 'gear'; pick = null; slot = null; open = true; }
  if (a === 'man') { tab = 'person'; man = Number(b); pick = null; slot = null; open = true; }
  if (a === 'slot') slot = slot === b ? null : b as Slot;
  if (a === 'wear' && slot) { why = g.wear(man, slot, b as GearId | 'none' | 'auto') ?? ''; if (!why) slot = null; }
  if (a === 'make') why = g.make(b as GearId) ?? '';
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
  const o = q.options(who, run), r = q.room, ends = q.ends(who, run), side = steps(r, at).filter((i) => ends.includes(i));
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
    if (a === 'near') return q.go(who, run);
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
// The same game open in two windows: the one played last keeps it, so neither overwrites the other.
window.addEventListener('storage', (e) => {
  if (game && place && e.key === key(place)) leave(e.newValue === null ? 'This game was deleted in another window.' : 'This game was just played in another window. Open it here to go on from there.', false);
  else start.refresh();
});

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
    const ask = g.w.ask && `${g.w.ask.id}:${g.w.ask.until}`;
    if (ask && ask !== asked) { asked = ask; resumeAt = speed; setSpeed(0); open = true; view.focus(g.town.buildings[g.w.ask!.site].c); save(); draw(); }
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
      plan.draw(q.room, q.room.folk.map((f) => g.person(f.id)!), who, new Set(q.ends(who, run)), `Noise ${q.room.noise} of ${NOISE_MAX}`);
    } else view.draw(g, pick, preview);
  }
  requestAnimationFrame(frame);
}
// Asks not to clear the games when storage runs low. Firefox would show a question for this, so only the Home Screen copy does it.
if (homeScreen() === 'on') void navigator.storage?.persist?.();
const last = lastSlot(), trouble = last ? resume(last) : null;
if (!game) start.open(trouble ?? '');
void document.fonts.ready.then(redraw);
draw();
requestAnimationFrame(frame);
if (import.meta.env.DEV) Object.assign(window, { jomb: { get game() { return game; }, view, draw } });
