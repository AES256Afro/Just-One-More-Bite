import { snap, type MapData } from '../sim/mapdata.ts';
import { FILE_LIMIT, fileName, openFile, packFile } from '../sim/save.ts';
import { buildTown, type Town } from '../sim/town.ts';
import { $, btn, esc, onAct, setHtml } from './dom.ts';
import { giveFile, homeScreen } from './device.ts';
import { cards, dropSave, hintOff, nextSlot, rawSave, readPlace, readSave, turnHintOff, writePlace, writeSave, type Card, type Place, type SaveSlot } from './store.ts';

interface Found { lat: number; lon: number; name: string }

/** The stored games, and choosing where a new one starts: the kept place, the current location, a search, or a built-in town. */
export class Start {
  private el = $('start');
  private busy = '';
  private error = '';
  private found: Found[] | null = null;
  private picked: { place: Place; map: MapData; town: Town } | null = null;
  private keep = false;
  private help = false;
  private builtIn: { file: string; name: string }[] = [];
  private query = '';
  private turn = 0;
  /** The game whose Delete button was tapped once. */
  private doomed: SaveSlot | null = null;
  private o: { preview: (t: Town | null) => void; begin: (map: MapData, t: Town) => void; play: (n: SaveSlot) => string | null };

  constructor(o: Start['o']) {
    this.o = o;
    onAct(this.el, (a, b) => void this.act(a, b));
    this.el.addEventListener('submit', (e) => { e.preventDefault(); void this.search(); });
    this.el.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.id === 'place') this.query = t.value; });
    this.el.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.id === 'keep') this.keep = t.checked; });
    $<HTMLInputElement>('file').addEventListener('change', (e) => { const f = e.target as HTMLInputElement, one = f.files?.[0]; f.value = ''; if (one) void this.take(one); });
    void fetch('./towns/index.json').then((r) => r.json()).then((l) => { this.builtIn = l as typeof this.builtIn; });
  }

  open(error = ''): void {
    this.picked = null; this.found = null; this.error = error; this.busy = ''; this.doomed = null;
    this.el.hidden = false; this.el.scrollTop = 0;
    this.draw();
  }
  /** Another window changed the stored games. */
  refresh(): void { if (!this.el.hidden && !this.picked && document.activeElement?.id !== 'place') this.draw(); }
  close(): void { this.turn++; this.el.hidden = true; }

  private draw(): void {
    const p = readPlace(), k = this.picked;
    this.el.classList.toggle('picked', !!k);
    if (k) {
      const n = k.town.buildings.length, g = k.town.buildings.filter((b) => b.guessed).length;
      setHtml(this.el, `<h1>${esc(k.place.name)}</h1>
<p>${n} buildings in your zone.${g ? ` ${g} of them (dashed) are guesses, because nobody has mapped them yet.` : ''}</p>
<label class="check"><input type="checkbox" id="keep"${this.keep ? ' checked' : ''}> Keep this as my place</label>
${btn('begin', 'Start here', { go: true })}${btn('other', 'Choose somewhere else')}`);
      return;
    }
    const next = nextSlot(), all = cards();
    const choice = (act: string, title: string, text: string): string => `<button class="choice" data-act="${act}"${this.busy ? ' disabled' : ''}><b>${title}</b>${text}</button>`;
    const fresh = `<h2>${all.length ? 'Start another' : 'Where does your outbreak start?'}</h2>
${next?.over ? `<p>All three places are taken. The next game replaces ${esc(next.over.town)}, where everyone is gone.</p>` : ''}
${p ? choice('saved', `My place: ${esc(p.name)}`, 'The place you kept last time.') : ''}
${choice('here', 'Use my location', 'The browser asks you first. Your position is rounded to about 500 m on this device before it is used.')}
<form><input type="text" id="place" value="${esc(this.query)}" placeholder="Town, street or postcode" aria-label="Town, street or postcode" autocomplete="off" maxlength="120" enterkeyhint="search">${`<button class="go"${this.busy ? ' disabled' : ''}>Find</button>`}</form>
${this.found ? `<div class="stack">${this.found.length ? this.found.map((f, i) => btn(`found:${i}`, esc(f.name), { cls: 'choice', off: !!this.busy })).join('') : '<p>Nothing found. Try the town and country, such as "Whitby, England".</p>'}</div>` : ''}
${choice('random', 'Give me a town', 'One of the towns built into the game. These work without the map service.')}
${this.help ? `<div class="box"><b>Turning location on</b><span>iPhone or iPad: <a href="https://support.apple.com/en-us/102647" target="_blank" rel="noreferrer">Location Services settings</a>, then allow it for your browser.</span><span>Chrome: <a href="https://support.google.com/chrome/answer/142065" target="_blank" rel="noreferrer">site location settings</a>.</span><span>Or type a place above. The game plays the same.</span></div>` : ''}
${p ? btn('forget', `Forget ${esc(p.name)}`, { cls: 'link' }) : ''}
${choice('file', 'Open a saved file', 'A game you saved to a file, on this device or another one.')}`;
    setHtml(this.el, `<h1>Just One<br>More Bite</h1>
<div role="status">${this.busy ? `<p>${this.busy}</p>` : ''}${this.error ? `<p class="bad">${esc(this.error)}</p>` : ''}</div>
${homeScreen() === 'missing' && !hintOff() ? this.hint(all.length) : ''}
${all.length ? `<h2>Your games</h2>${all.map((c) => this.card(c)).join('')}` : ''}
${next ? fresh : '<p>All three places for games are taken. Delete one to start another or to open a file. Save it to a file first if you want to keep it.</p>'}`);
    if (this.busy || this.error) this.el.querySelector('[role="status"]')!.scrollIntoView({ block: 'nearest' });
  }

  private card(c: Card): string {
    const when = c.at ? ` Last played ${new Date(c.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.` : '';
    const state = c.broken ? 'It is damaged, or this browser has only part of it.' : c.ended ? `Everyone is gone. You lasted ${c.day} ${c.day === 1 ? 'day' : 'days'}.` : `Day ${c.day}, ${c.people} ${c.people === 1 ? 'person' : 'people'}.${when}`;
    const end = this.doomed === c.slot
      ? `<p>Delete this game? It cannot be brought back.</p><div class="row">${btn(`drop:${c.slot}`, 'Delete it')}${btn('spare', 'Keep it')}</div>`
      : `<div class="links">${btn(`export:${c.slot}`, 'Save to a file', { cls: 'link', label: `Save ${c.town} to a file` })}${btn(`doom:${c.slot}`, 'Delete', { cls: 'link', label: `Delete ${c.town}` })}</div>`;
    return `<div class="game"><button class="choice" data-act="play:${c.slot}"${c.broken ? ' disabled' : ''}><b>${esc(c.town)}</b>${state}</button>${end}</div>`;
  }

  /** The Home Screen copy has its own storage, so this is best read before the first game. */
  private hint(games: number): string {
    return `<div class="box"><b>Put the game on your Home Screen</b><span>This browser deletes your games once you have used it for seven days without opening this page. The Home Screen copy keeps them, and has the whole screen.</span>
<ol><li>Tap Share. On an iPhone it is in the menu next to the address.</li><li>Tap Add to Home Screen. If it is missing, look under View More or Edit Actions.</li><li>Leave Open as Web App on and tap Add.</li></ol>
${games ? `<span>The copy starts out empty. To take ${games === 1 ? 'your game' : 'your games'} along, use "Save to a file" here and "Open a saved file" there.</span>` : ''}
<div class="links"><a href="https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios" target="_blank" rel="noreferrer">Apple's steps</a>${btn('hint', 'Do not show this again', { cls: 'link' })}</div></div>`;
  }

  private async act(a: string, b: string): Promise<void> {
    if (a === 'play') { const no = this.o.play(Number(b) as SaveSlot); if (no) this.fail(no); return; }
    if (a === 'hint') { turnHintOff(); this.draw(); return; }
    if (a === 'doom') { this.doomed = Number(b) as SaveSlot; this.draw(); this.el.querySelector<HTMLElement>('[data-act="spare"]')?.focus(); return; }
    if (a === 'spare' || a === 'drop') { if (a === 'drop') dropSave(Number(b) as SaveSlot); this.doomed = null; this.error = ''; this.draw(); return; }
    if (a === 'export') { await this.give(Number(b) as SaveSlot); return; }
    if (a === 'file') { $('file').click(); return; }
    if (a === 'forget') { writePlace(null); this.draw(); return; }
    if (a === 'other') { this.picked = null; this.o.preview(null); this.draw(); return; }
    if (a === 'begin' && this.picked) {
      const { place, map, town } = this.picked;
      if (this.keep) writePlace(place);
      this.close(); this.o.begin(map, town);
      return;
    }
    if (a === 'saved') { const p = readPlace(); if (p) { this.keep = true; await this.load(p); } }
    if (a === 'found' && this.found) { const f = this.found[Number(b)]; this.keep = false; await this.load({ lat: f.lat, lon: f.lon, name: f.name.split(',').slice(0, 2).join(',') }); }
    if (a === 'random') {
      const l = this.builtIn.filter((x) => x.name !== this.picked?.place.name);
      if (!l.length) { this.fail('The built-in towns could not be loaded. Check your connection.'); return; }
      const t = l[Math.floor(Math.random() * l.length)];
      this.keep = false;
      await this.load({ lat: 0, lon: 0, name: t.name, file: t.file });
    }
    if (a === 'here') this.locate();
  }

  private async give(n: SaveSlot): Promise<void> {
    const s = readSave(n);
    try { await giveFile(s ? fileName(s) : `just-one-more-bite-damaged-${n}.json`, s ? packFile(s) : rawSave(n)); }
    catch { this.fail('This browser would not save the file.'); }
  }
  private async take(f: File): Promise<void> {
    this.wait('Opening the file.');
    const turn = this.turn, to = nextSlot();
    try {
      if (!to) throw new Error('All three places for games are taken. Delete one first.');
      if (f.size > FILE_LIMIT) throw new Error('This file is too large to be a saved game.');
      const { map, world } = openFile(await f.text());
      if (turn !== this.turn) return;
      if (!writeSave(to.slot, { map, world })) throw new Error('This browser has no room left for another game.');
      const no = this.o.play(to.slot);
      if (no) throw new Error(no);
    } catch (e) { if (turn === this.turn) this.fail((e as Error).message); }
  }

  private locate(): void {
    this.help = false;
    if (!window.isSecureContext || !navigator.geolocation) { this.fail('This browser only shares a location with an https address. Open the game through its https address, or type a place instead.'); return; }
    this.wait('Waiting for your location.');
    const turn = this.turn;
    navigator.geolocation.getCurrentPosition(
      (p) => { if (turn === this.turn) { this.keep = false; void this.load({ lat: snap(p.coords.latitude), lon: snap(p.coords.longitude), name: '' }); } },
      (e) => { if (turn === this.turn) { this.help = true; this.fail(e.code === 1 ? 'Location is turned off for this page.' : 'Your device could not find its location.'); } },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
    );
  }

  private wait(text: string): void { this.turn++; this.busy = text; this.error = ''; this.draw(); }
  private fail(text: string): void { this.busy = ''; this.error = text; this.draw(); }

  private async get<T>(url: string): Promise<T> {
    const r = await fetch(url).catch(() => null);
    if (!r) throw new Error('No connection to the game server.');
    const isJson = r.headers.get('content-type')?.includes('json');
    if (!r.ok) throw new Error((isJson && ((await r.json()) as { error?: string }).error) || 'The game server is not answering.');
    if (!isJson) throw new Error('This copy of the game has no map server, so only the built-in towns work.');
    return await r.json() as T;
  }

  private async search(): Promise<void> {
    const q = this.query.trim();
    if (q.length < 2 || this.busy) return;
    this.found = null; this.wait('Looking for that place.');
    const turn = this.turn;
    try { const f = await this.get<Found[]>(`./api/find?q=${encodeURIComponent(q)}`); if (turn !== this.turn) return; this.found = f; this.busy = ''; this.draw(); }
    catch (e) { if (turn === this.turn) this.fail((e as Error).message); }
  }

  private async load(p: Place): Promise<void> {
    this.wait('Drawing the streets. A new place can take half a minute.');
    const turn = this.turn;
    try {
      const map = await this.get<MapData>(p.file ? `./towns/${p.file}.json` : `./api/town?lat=${snap(p.lat).toFixed(3)}&lon=${snap(p.lon).toFixed(3)}`);
      if (turn !== this.turn) return;
      const town = buildTown(map);
      if (!p.name) {
        const by = new Map<string, number>();
        for (const b of town.buildings) if (b.street) by.set(b.street, (by.get(b.street) ?? 0) + 1);
        const top = [...by].sort((a, b) => b[1] - a[1])[0]?.[0];
        p.name = top ? `Around ${top}` : 'My area';
      }
      map.name = town.name = p.name;
      this.picked = { place: p.file ? p : { ...p, lat: snap(p.lat), lon: snap(p.lon) }, map, town };
      this.busy = '';
      this.draw();
      this.o.preview(town);
    } catch (e) { if (turn === this.turn) this.fail((e as Error).message); }
  }
}
