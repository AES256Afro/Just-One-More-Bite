import { BOX, DOOR, EXIT, WALL, type Room } from '../sim/interior.ts';
import { units } from '../sim/items.ts';

export class PlanView {
  private c: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private size = 20; private ox = 0; private oy = 0; private turned = false; private w = 1;
  constructor(c: HTMLCanvasElement) { this.c = c; this.g = c.getContext('2d')!; }

  tileAt(x: number, y: number): number | null {
    let a = Math.floor((x - this.ox) / this.size), b = Math.floor((y - this.oy) / this.size);
    if (this.turned) [a, b] = [b, a];
    return a < 0 || b < 0 || a >= this.w ? null : b * this.w + a;
  }

  draw(r: Room, folk: { id: number; name: string; hp: number }[], who: number, options: Set<number>, noise: string): void {
    const g = this.g, d = Math.min(3, devicePixelRatio || 1), W = this.c.clientWidth, H = this.c.clientHeight;
    if (this.c.width !== Math.round(W * d) || this.c.height !== Math.round(H * d)) { this.c.width = Math.round(W * d); this.c.height = Math.round(H * d); }
    this.w = r.w;
    // A long room is turned on its side on an upright phone so that tiles stay big enough to tap.
    this.turned = W / H < 1 !== r.w / r.h < 1;
    const cols = this.turned ? r.h : r.w, rows = this.turned ? r.w : r.h;
    const s = this.size = Math.floor(Math.min((W - 16) / cols, (H - 24) / rows, 56));
    this.ox = Math.round((W - cols * s) / 2); this.oy = Math.round((H - rows * s) / 2);
    const xy = (i: number): [number, number] => { const a = i % r.w, b = Math.floor(i / r.w); return this.turned ? [this.ox + b * s, this.oy + a * s] : [this.ox + a * s, this.oy + b * s]; };
    g.setTransform(d, 0, 0, d, 0, 0);
    g.fillStyle = '#2A312D'; g.fillRect(0, 0, W, H);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const near = (i: number): boolean => [i - 1, i + 1, i - r.w, i + r.w].some((j) => r.zone[j] >= 0 && r.seen[r.zone[j]]);
    r.tile.forEach((t, i) => {
      const [x, y] = xy(i), known = r.zone[i] >= 0 ? r.seen[r.zone[i]] : near(i);
      if (t === WALL) { g.fillStyle = '#161B18'; g.fillRect(x, y, s, s); return; }
      if (!known) { g.fillStyle = '#3B433F'; g.fillRect(x, y, s, s); return; }
      g.fillStyle = t === DOOR ? '#B08A54' : t === EXIT ? '#F2B705' : '#DDD9C8'; g.fillRect(x, y, s, s);
      g.strokeStyle = '#BDB8A4'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
      if (options.has(i)) { g.fillStyle = 'rgba(31,92,153,.24)'; g.fillRect(x + 2, y + 2, s - 4, s - 4); }
      if (t === EXIT) { g.fillStyle = '#1F2622'; g.font = `700 ${Math.max(10, s * 0.32)}px Overpass, sans-serif`; g.fillText('OUT', x + s / 2, y + s / 2 + 1); }
      if (t === BOX) {
        const b = r.boxes.find((q) => q.at === i), left = b?.open && units(b.loot) > 0;
        g.fillStyle = b?.open ? (left ? '#D9B36E' : '#D9CDB6') : '#8C6B47'; g.fillRect(x + s * 0.12, y + s * 0.12, s * 0.76, s * 0.76);
        g.strokeStyle = '#4A3824'; g.lineWidth = 2; g.strokeRect(x + s * 0.12, y + s * 0.12, s * 0.76, s * 0.76);
        if (!b?.open) { g.beginPath(); g.moveTo(x + s * 0.12, y + s / 2); g.lineTo(x + s * 0.88, y + s / 2); g.stroke(); }
      }
    });
    const token = (i: number, text: string, fill: string, ring: string, wide: number): void => {
      const [x, y] = xy(i);
      g.beginPath(); g.arc(x + s / 2, y + s / 2, s * 0.38, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = ring; g.lineWidth = wide; g.stroke();
      g.fillStyle = '#fff'; g.font = `900 ${Math.round(s * 0.42)}px Overpass, sans-serif`; g.fillText(text, x + s / 2, y + s / 2 + 1);
    };
    for (const z of r.dead) if (r.zone[z.at] < 0 ? near(z.at) : r.seen[r.zone[z.at]]) token(z.at, z.awake ? '!' : 'z', z.awake ? '#A8321F' : '#6F5A50', '#fff', 1.5);
    for (const f of r.folk) token(f.at, folk.find((p) => p.id === f.id)?.name[0] ?? '?', f.ap ? '#1F5C99' : '#5F7386', f.id === who ? '#F2B705' : '#fff', f.id === who ? 4 : 1.5);
    this.c.setAttribute('aria-description', noise);
  }
}
