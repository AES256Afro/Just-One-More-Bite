import type { MapData } from '../sim/mapdata.ts';
import type { World } from '../sim/world.ts';

const SAVE = 'jomb-save-1', PLACE = 'jomb-place-1';
export interface Place { name: string; lat: number; lon: number; file?: string }
export interface Save { map: MapData; world: World }

const read = <T>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; } catch { return null; } };
export const readSave = (): Save | null => { const s = read<Save>(SAVE); return s?.map?.buildings && s.world?.people ? s : null; };
export function writeSave(s: Save): boolean { try { localStorage.setItem(SAVE, JSON.stringify(s)); return true; } catch { return false; } }
export const readPlace = (): Place | null => { const p = read<Place>(PLACE); return p && typeof p.lat === 'number' && typeof p.lon === 'number' ? p : null; };
export const writePlace = (p: Place | null): void => { try { if (p) localStorage.setItem(PLACE, JSON.stringify(p)); else localStorage.removeItem(PLACE); } catch { /* private mode: the choice lasts for this visit only */ } };
