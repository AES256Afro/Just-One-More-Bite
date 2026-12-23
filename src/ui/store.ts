import type { Save } from '../sim/save.ts';
import { day } from '../sim/world.ts';

/** The first name is the one 0.1.0 used, so a game from then is simply the one in slot 1. */
export const SAVE_SLOTS = [1, 2, 3] as const;
export type SaveSlot = (typeof SAVE_SLOTS)[number];
export const key = (n: SaveSlot): string => `jomb-save-${n}`;
const PLACE = 'jomb-place-1', LAST = 'jomb-last', HINT = 'jomb-hint-off';

export interface Place { name: string; lat: number; lon: number; file?: string }
/** What the list of games shows. `broken` is a game that is there and cannot be read: it is never overwritten without asking. */
export interface Card { slot: SaveSlot; town: string; day: number; people: number; ended: boolean; at: number | null; broken: boolean }

const text = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const read = <T>(k: string): T | null => { try { return JSON.parse(text(k) ?? 'null') as T | null; } catch { return null; } };
const write = (k: string, v: string | null): boolean => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch { return false; } };

export const readSave = (n: SaveSlot): Save | null => { const s = read<Save>(key(n)); return s?.map?.buildings && s.world?.people ? s : null; };
export const writeSave = (n: SaveSlot, s: Save): boolean => write(key(n), JSON.stringify({ ...s, at: Date.now() })) && write(LAST, String(n));
export const dropSave = (n: SaveSlot): void => { write(key(n), null); };

export function cards(): Card[] {
  return SAVE_SLOTS.flatMap((slot): Card[] => {
    if (text(key(slot)) === null) return [];
    const s = readSave(slot);
    if (!s) return [{ slot, town: 'A game that cannot be read', day: 0, people: 0, ended: false, at: null, broken: true }];
    return [{ slot, town: String(s.map.name), day: day(Number(s.world.t)), people: s.world.people.length, ended: s.world.ended === true, at: typeof s.at === 'number' ? s.at : null, broken: false }];
  });
}
/** Where the next game goes: an empty slot, or else the oldest game in which everyone is gone. */
export function nextSlot(): { slot: SaveSlot; over: Card | null } | null {
  const all = cards(), empty = SAVE_SLOTS.find((n) => !all.some((c) => c.slot === n));
  if (empty) return { slot: empty, over: null };
  const over = all.filter((c) => c.ended).sort((a, b) => (a.at ?? 0) - (b.at ?? 0))[0];
  return over ? { slot: over.slot, over } : null;
}
/** The stored text as it is, so that a game that cannot be read can still be taken out of the browser. */
export const rawSave = (n: SaveSlot): string => text(key(n)) ?? '';
/** The game to go on with when the page opens. */
export const lastSlot = (): SaveSlot | null => {
  const there = cards().filter((c) => !c.broken).map((c) => c.slot), n = SAVE_SLOTS.find((x) => String(x) === text(LAST));
  return n && there.includes(n) ? n : there[0] ?? null;
};

export const readPlace = (): Place | null => { const p = read<Place>(PLACE); return p && typeof p.lat === 'number' && typeof p.lon === 'number' ? p : null; };
export const writePlace = (p: Place | null): void => { write(PLACE, p && JSON.stringify(p)); };
export const hintOff = (): boolean => text(HINT) !== null;
export const turnHintOff = (): void => { write(HINT, '1'); };
