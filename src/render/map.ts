import { dist, inside, toLine, type Pt } from '../sim/geo.ts';
import { KINDS, type Building, type Town } from '../sim/town.ts';
import { isNight, type Game } from '../sim/world.ts';

export interface Camera { x: number; y: number; s: number }
export interface Insets { left: number; top: number; right: number; bottom: number }

const INK = '#1F2622', ROAD = '#F1F2EA', BLUE = '#1F5C99', RED = '#A8321F', YELLOW = '#F2B705';

const path = (p: Pt[], close: boolean): Path2D => {
  const o = new Path2D();
  p.forEach(([x, y], i) => (i ? o.lineTo(x, y) : o.moveTo(x, y)));
  if (close) o.closePath();
  return o;
};

export class MapView {
  cam: Camera = { x: 0, y: 0, s: 2 };
  insets: Insets = { left: 0, top: 0, right: 0, bottom: 0 };
  private c: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private town: Town | null = null;
  private shapes: { b: Building; p: Path2D; r: number }[] = [];
  private roads: { w: number; p: Path2D }[] = [];
  private water: { p: Path2D; closed: boolean }[] = [];
  private green = new Path2D();
  private trees = new Path2D();
  private rail = new Path2D();
  private hatch: CanvasPattern;

  constructor(c: HTMLCanvasElement) {
    this.c = c;
    this.g = c.getContext('2d')!;
    const h = document.createElement('canvas');
    h.width = h.height = 8;
    const q = h.getContext('2d')!;
    q.fillStyle = '#E6E8DC'; q.fillRect(0, 0, 8, 8);
    q.strokeStyle = '#7E8778'; q.lineWidth = 2;
    q.beginPath(); for (const d of [-8, 0, 8]) { q.moveTo(d, 8); q.lineTo(d + 8, 0); } q.stroke();
    this.hatch = this.g.createPattern(h, 'repeat')!;
  }

  show(t: Town | null): void {
    this.town = t;
    if (!t) return;
    this.shapes = t.buildings.map((b) => ({ b, p: path(b.p, true), r: Math.max(...b.p.map((q) => dist(q, b.c))) }));
    const byWidth = new Map<number, Path2D>();
    for (const r of t.roads) { const p = byWidth.get(r.w) ?? new Path2D(); p.addPath(path(r.p, false)); byWidth.set(r.w, p); }
    this.roads = [...byWidth].map(([w, p]) => ({ w, p }));
    this.water = t.map.water.map((w) => ({ p: path(w.p, w.closed), closed: w.closed }));
    this.green = new Path2D(); for (const p of t.map.green) this.green.addPath(path(p, true));
    this.rail = new Path2D(); for (const p of t.map.rail) this.rail.addPath(path(p, false));
    this.trees = new Path2D(); for (const [x, y, r] of t.trees) { this.trees.moveTo(x + r, y); this.trees.arc(x, y, r, 0, 7); }
  }

  resize(): void {
    const d = Math.min(3, window.devicePixelRatio || 1), w = Math.round(this.c.clientWidth * d), h = Math.round(this.c.clientHeight * d);
    if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; }
  }
  private mid(): Pt {
    const i = this.insets;
    return [i.left + (this.c.clientWidth - i.left - i.right) / 2, i.top + (this.c.clientHeight - i.top - i.bottom) / 2];
  }
  focus(p: Pt, s?: number): void { this.cam.x = p[0]; this.cam.y = p[1]; if (s) this.cam.s = s; this.clamp(); }
  fit(radius: number): void {
    const i = this.insets;
    this.focus([0, 0], Math.min(this.c.clientWidth - i.left - i.right, this.c.clientHeight - i.top - i.bottom) / (radius * 2.1));
  }
  toWorld(x: number, y: number): Pt { const m = this.mid(); return [this.cam.x + (x - m[0]) / this.cam.s, this.cam.y + (y - m[1]) / this.cam.s]; }
  pan(dx: number, dy: number): void { this.cam.x -= dx / this.cam.s; this.cam.y -= dy / this.cam.s; this.clamp(); }
  zoom(f: number, x: number, y: number): void {
    const a = this.toWorld(x, y);
    this.cam.s = Math.max(0.6, Math.min(9, this.cam.s * f));
    const b = this.toWorld(x, y);
    this.cam.x += a[0] - b[0]; this.cam.y += a[1] - b[1];
    this.clamp();
  }
  private clamp(): void { this.cam.x = Math.max(-340, Math.min(340, this.cam.x)); this.cam.y = Math.max(-340, Math.min(340, this.cam.y)); }

  hit(x: number, y: number): number | null {
    const q = this.toWorld(x, y);
    let best: number | null = null, gap = 14 / this.cam.s;
    for (const { b, r } of this.shapes) {
      if (dist(q, b.c) > r + gap) continue;
      if (inside(q, b.p)) return b.id;
      const d = toLine(q, b.p, true);
      if (d < gap) { gap = d; best = b.id; }
    }
    return best;
  }

  draw(game: Game | null, pick: number | null, zone: boolean): void {
    const g = this.g, t = this.town, d = this.c.width / Math.max(1, this.c.clientWidth), { x, y, s } = this.cam, m = this.mid();
    g.setTransform(1, 0, 0, 1, 0, 0);
    const night = !!game && isNight(game.w.t);
    g.fillStyle = '#D3D8C6'; g.fillRect(0, 0, this.c.width, this.c.height);
    if (!t) return;
    const world = (): void => g.setTransform(d * s, 0, 0, d * s, d * (m[0] - x * s), d * (m[1] - y * s));
    world();
    const px = 1 / s;
    g.lineJoin = g.lineCap = 'round';
    g.fillStyle = '#BFCBA9'; g.fill(this.green);
    for (const w of this.water) if (w.closed) { g.fillStyle = '#7FA3B5'; g.fill(w.p); } else { g.strokeStyle = '#7FA3B5'; g.lineWidth = 5; g.stroke(w.p); }
    g.fillStyle = '#A9B795'; g.fill(this.trees);
    g.strokeStyle = '#A7AC9C'; for (const r of this.roads) { g.lineWidth = r.w + 1.2; g.stroke(r.p); }
    g.strokeStyle = ROAD; for (const r of this.roads) { g.lineWidth = r.w; g.stroke(r.p); }
    g.strokeStyle = '#5B6159'; g.lineWidth = 1.2; g.stroke(this.rail);
    g.lineCap = 'butt'; g.setLineDash([0.8, 3]); g.lineWidth = 4; g.stroke(this.rail); g.setLineDash([]);

    this.hatch.setTransform(new DOMMatrix().scale(px));
    const hw = this.c.clientWidth / s, hh = this.c.clientHeight / s;
    for (const { b, p, r } of this.shapes) {
      if (Math.abs(b.c[0] - x) > hw + r || Math.abs(b.c[1] - y) > hh + r) continue;
      const site = game?.w.sites[b.id];
      const strong = site?.mine || pick === b.id;
      g.fillStyle = site?.mine ? BLUE : site && site.visited && site.dead > 0 ? RED : site?.searched ? this.hatch : b.guessed ? '#B9BFB0' : '#98A08F';
      g.fill(p);
      g.strokeStyle = INK; g.lineWidth = (strong ? 2 : 1) * px;
      if (b.guessed && !site?.mine) g.setLineDash([4 * px, 3 * px]);
      g.stroke(p); g.setLineDash([]);
      if (pick === b.id) { g.strokeStyle = YELLOW; g.lineWidth = 5 * px; g.stroke(p); g.strokeStyle = INK; g.lineWidth = 1.2 * px; g.stroke(p); }
    }
    if (night) { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = 'rgba(22,30,52,.46)'; g.fillRect(0, 0, this.c.width, this.c.height); world(); }
    if (zone) { g.strokeStyle = RED; g.lineWidth = 3 * px; g.setLineDash([12 * px, 8 * px]); g.beginPath(); g.arc(0, 0, t.radius, 0, 7); g.stroke(); g.setLineDash([]); }

    if (game) {
      const w = game.w;
      for (const trip of w.trips) {
        if (trip.phase === 'work') continue;
        g.strokeStyle = night ? '#F7F7F0' : INK; g.lineWidth = 2.5 * px; g.setLineDash([8 * px, 6 * px]);
        g.beginPath(); g.moveTo(trip.x, trip.y);
        for (const q of trip.path.slice(trip.at + 1)) g.lineTo(q[0], q[1]);
        g.stroke(); g.setLineDash([]);
      }
      g.lineWidth = 1.2 * px;
      for (const z of w.dead) {
        if (!this.visible(game, z.x, z.y)) continue;
        // Spread those standing on the same corner so they can be counted.
        const a = z.id * 2.4, k = 1.1 + (z.id % 3) * 0.7;
        g.beginPath(); g.arc(z.x + Math.cos(a) * k, z.y + Math.sin(a) * k, Math.max(1.5, 4.5 * px), 0, 7);
        g.fillStyle = z.mode === 'drift' ? '#8A5A4E' : RED; g.fill(); g.strokeStyle = '#F7F7F0'; g.stroke();
      }
    }

    g.setTransform(d, 0, 0, d, 0, 0);
    const at = (p: Pt): Pt => [m[0] + (p[0] - x) * s, m[1] + (p[1] - y) * s];
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const used: [number, number, number][] = [];
    const tag = (p: Pt, text: string, bg: string | null, fg: string): void => {
      const [a, b] = at(p);
      g.font = `${bg ? 700 : 400} 13px Overpass, sans-serif`;
      const w = g.measureText(text).width + 12;
      if (a < -w || a > this.c.clientWidth + w || b < -20 || b > this.c.clientHeight + 20) return;
      if (used.some(([ua, ub, uw]) => Math.abs(ub - b) < 21 && Math.abs(ua - a) < (uw + w) / 2)) return;
      used.push([a, b, w]);
      g.fillStyle = bg ?? 'rgba(247,247,240,.88)'; g.fillRect(a - w / 2, b - 10, w, 20);
      if (bg) { g.strokeStyle = INK; g.lineWidth = 1; g.strokeRect(a - w / 2, b - 10, w, 20); }
      g.fillStyle = fg; g.fillText(text, a, b + 1);
    };
    const below = (b: Building): Pt => [b.c[0], Math.max(...b.p.map((q) => q[1])) + 12 * px];
    if (game) {
      for (const trip of game.w.trips) {
        const [a, b] = at([trip.x, trip.y]);
        g.beginPath(); g.arc(a, b, 11, 0, 7); g.fillStyle = trip.fighting ? RED : BLUE; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
        g.fillStyle = '#fff'; g.font = '900 13px Overpass, sans-serif'; g.fillText(String(trip.people.length), a, b + 1);
        // The wheel covers the whole trip, door to door.
        g.lineWidth = 7; g.strokeStyle = INK; g.beginPath(); g.arc(a, b, 16, 0, 7); g.stroke();
        g.lineWidth = 4; g.strokeStyle = '#F7F7F0'; g.beginPath(); g.arc(a, b, 16, 0, 7); g.stroke();
        g.strokeStyle = YELLOW; g.beginPath(); g.arc(a, b, 16, -Math.PI / 2, -Math.PI / 2 + game.progress(trip).done * Math.PI * 2); g.stroke();
      }
      const home = t.buildings[game.w.home], n = game.besieging(home.id);
      tag(below(home), n ? `Home: ${n} outside` : 'Home', n ? RED : BLUE, '#fff');
    }
    if (pick !== null && pick !== game?.w.home) tag(below(t.buildings[pick]), KINDS[t.buildings[pick].kind].label, YELLOW, INK);
    if (s > 1.5) for (const { b } of this.shapes) if (b.kind !== 'house' && b.kind !== 'garage' && b.kind !== 'unknown' && b.id !== pick && b.id !== game?.w.home) tag(b.c, KINDS[b.kind].label, null, INK);
  }

  /** You see the street near your own buildings and around people who are out. */
  visible(game: Game, x: number, y: number): boolean {
    const t = this.town!;
    return game.w.trips.some((k) => dist([k.x, k.y], [x, y]) < game.sight(k)) || game.w.sites.some((k, i) => k.mine && dist(t.buildings[i].c, [x, y]) < (i === game.w.home ? 110 : 55));
  }
}
