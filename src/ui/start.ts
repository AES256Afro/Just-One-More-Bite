import { snap, type MapData } from '../sim/mapdata.ts';
import { buildTown, type Town } from '../sim/town.ts';
import { $, btn, esc, onAct, setHtml } from './dom.ts';
import { readPlace, writePlace, type Place } from './store.ts';

interface Found { lat: number; lon: number; name: string }

/** Choosing where to play: the saved place, the current location, a search, or a built-in town. */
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
  private o: { preview: (t: Town | null) => void; begin: (map: MapData, t: Town) => void; back: (() => void) | null };

  constructor(o: Start['o']) {
    this.o = o;
    onAct(this.el, (a, b) => void this.act(a, b));
    this.el.addEventListener('submit', (e) => { e.preventDefault(); void this.search(); });
    this.el.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.id === 'place') this.query = t.value; });
    this.el.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.id === 'keep') this.keep = t.checked; });
    void fetch('./towns/index.json').then((r) => r.json()).then((l) => { this.builtIn = l as typeof this.builtIn; });
  }

  open(back: (() => void) | null): void {
    this.o.back = back;
    this.picked = null; this.found = null; this.error = ''; this.busy = '';
    this.el.hidden = false;
    this.draw();
  }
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
    const choice = (act: string, title: string, text: string): string => `<button class="choice" data-act="${act}"${this.busy ? ' disabled' : ''}><b>${title}</b>${text}</button>`;
    setHtml(this.el, `<h1>Just One<br>More Bite</h1><p>Where does your outbreak start?</p>
${p ? choice('saved', `My place: ${esc(p.name)}`, 'The place you kept last time.') : ''}
${choice('here', 'Use my location', 'The browser asks you first. Your position is rounded to about 500 m on this device before it is used.')}
<form><input type="text" id="place" value="${esc(this.query)}" placeholder="Town, street or postcode" aria-label="Town, street or postcode" autocomplete="off" maxlength="120" enterkeyhint="search">${`<button class="go"${this.busy ? ' disabled' : ''}>Find</button>`}</form>
${this.found ? `<div class="stack">${this.found.length ? this.found.map((f, i) => btn(`found:${i}`, esc(f.name), { cls: 'choice', off: !!this.busy })).join('') : '<p>Nothing found. Try the town and country, such as "Whitby, England".</p>'}</div>` : ''}
${choice('random', 'Give me a town', 'One of the towns built into the game. These work without the map service.')}
<div role="status">${this.busy ? `<p>${this.busy}</p>` : ''}${this.error ? `<p class="bad">${esc(this.error)}</p>` : ''}</div>
${this.help ? `<div class="box"><b>Turning location on</b><span>iPhone or iPad: <a href="https://support.apple.com/en-us/102647" target="_blank" rel="noreferrer">Location Services settings</a>, then allow it for your browser.</span><span>Chrome: <a href="https://support.google.com/chrome/answer/142065" target="_blank" rel="noreferrer">site location settings</a>.</span><span>Or type a place above. The game plays the same.</span></div>` : ''}
${this.o.back ? btn('back', 'Back to my game') : ''}${p ? btn('forget', `Forget ${esc(p.name)}`, { cls: 'link' }) : ''}`);
  }

  private async act(a: string, b: string): Promise<void> {
    if (a === 'back') { this.o.back?.(); return; }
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
