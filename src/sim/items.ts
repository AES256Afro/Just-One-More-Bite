import { int, rnd, type Rng } from './geo.ts';
import type { Kind } from './town.ts';

export type Slot = 'hand' | 'arms' | 'body' | 'head' | 'back' | 'extra';
export const SLOTS: Record<Slot, string> = { hand: 'Weapon', arms: 'Arms', body: 'Body', head: 'Head', back: 'Bag', extra: 'Extra' };
/** What a bite has to get through. */
export const ARMOR: Slot[] = ['arms', 'body', 'head'];

interface GearInfo {
  slot: Slot; one: string; many: string;
  /** Order in which people pick for themselves. 0 means they never take it unless told to. */
  rank: number;
  /** 0 is bare hands, 1 is a good club. */
  hit?: number;
  /** Share of bites stopped, and share of harm taken off. */
  stops?: number; soft?: number;
  /** Extra bag spaces, extra share found when searching alone, part of the distance at which the dead notice them, metres seen around them. */
  bag?: number; find?: number; hush?: number; sight?: number;
  /** Heard this far away each time it is used. */
  loud?: number;
  /** Chance of being used up: a weapon each time it puts one down, armor each time it stops a bite. */
  wear?: number;
}
const G = {
  knife: { slot: 'hand', one: 'kitchen knife', many: 'kitchen knives', rank: 1, hit: 0.55, wear: 0.05 },
  hammer: { slot: 'hand', one: 'hammer', many: 'hammers', rank: 2, hit: 0.75, wear: 0.02 },
  nailboard: { slot: 'hand', one: 'board with nails', many: 'boards with nails', rank: 3, hit: 0.8, wear: 0.15 },
  spade: { slot: 'hand', one: 'spade', many: 'spades', rank: 4, hit: 0.85, wear: 0.04 },
  bat: { slot: 'hand', one: 'baseball bat', many: 'baseball bats', rank: 5, hit: 0.95, wear: 0.04 },
  baton: { slot: 'hand', one: 'police baton', many: 'police batons', rank: 6, hit: 1, wear: 0.01 },
  crowbar: { slot: 'hand', one: 'crowbar', many: 'crowbars', rank: 7, hit: 1, find: 0.07, wear: 0.01 },
  spear: { slot: 'hand', one: 'kitchen spear', many: 'kitchen spears', rank: 8, hit: 1.1, soft: 0.2, wear: 0.08 },
  fireaxe: { slot: 'hand', one: 'fire axe', many: 'fire axes', rank: 9, hit: 1.25, wear: 0.02 },
  pistol: { slot: 'hand', one: 'pistol', many: 'pistols', rank: 0, hit: 1.6, loud: 60, wear: 0.1 },
  gloves: { slot: 'arms', one: 'pair of work gloves', many: 'pairs of work gloves', rank: 1, stops: 0.3, wear: 0.25 },
  paperguards: { slot: 'arms', one: 'pair of newspaper arm guards', many: 'pairs of newspaper arm guards', rank: 2, stops: 0.5, wear: 0.7 },
  pads: { slot: 'arms', one: 'pair of hockey pads', many: 'pairs of hockey pads', rank: 3, stops: 0.6, soft: 0.1, wear: 0.2 },
  quilt: { slot: 'body', one: 'padded vest', many: 'padded vests', rank: 1, stops: 0.15, soft: 0.2, wear: 0.4 },
  jacket: { slot: 'body', one: 'leather jacket', many: 'leather jackets', rank: 2, stops: 0.35, soft: 0.1, wear: 0.15 },
  vest: { slot: 'body', one: 'police vest', many: 'police vests', rank: 3, stops: 0.2, soft: 0.35, wear: 0.05 },
  firecoat: { slot: 'body', one: 'fire coat', many: 'fire coats', rank: 4, stops: 0.5, soft: 0.25, wear: 0.08 },
  bikehelmet: { slot: 'head', one: 'bike helmet', many: 'bike helmets', rank: 1, soft: 0.12 },
  hardhat: { slot: 'head', one: 'hard hat', many: 'hard hats', rank: 2, soft: 0.15 },
  riothelmet: { slot: 'head', one: 'riot helmet', many: 'riot helmets', rank: 3, stops: 0.1, soft: 0.25, wear: 0 },
  schoolbag: { slot: 'back', one: 'school bag', many: 'school bags', rank: 1, bag: 2 },
  hikingpack: { slot: 'back', one: 'hiking pack', many: 'hiking packs', rank: 2, bag: 4 },
  binoculars: { slot: 'extra', one: 'pair of binoculars', many: 'pairs of binoculars', rank: 1, sight: 140 },
  flashlight: { slot: 'extra', one: 'flashlight', many: 'flashlights', rank: 2, find: 0.08 },
  firstaid: { slot: 'extra', one: 'first aid kit', many: 'first aid kits', rank: 3 },
  shoes: { slot: 'extra', one: 'pair of wrapped shoes', many: 'pairs of wrapped shoes', rank: 4, hush: 0.75 },
} satisfies Record<string, GearInfo>;
export type GearId = keyof typeof G;
export const GEAR: Record<GearId, GearInfo> = G;
export type Gear = Partial<Record<Slot, GearId>>;

const PLAIN = { food: ['food', 'food'], medicine: ['medicine', 'medicine'], boards: ['board', 'boards'], tape: ['roll of duct tape', 'rolls of duct tape'], paper: ['newspaper', 'newspapers'], cloth: ['piece of cloth', 'pieces of cloth'] } as const;
export type Item = keyof typeof PLAIN | GearId;
export const MATERIALS = ['tape', 'paper', 'cloth'] as const;
export const ITEMS = [...Object.keys(PLAIN), ...Object.keys(G)] as Item[];

/** Counts of things. The first three are always there, the rest only when there is at least one, which keeps saves small. */
export type Stock = { food: number; medicine: number; boards: number } & Partial<Record<Item, number>>;
export const stock = (food = 0, medicine = 0, boards = 0, more: Partial<Stock> = {}): Stock => ({ food, medicine, boards, ...more });
export const count = (s: Partial<Stock>, i: Item): number => s[i] ?? 0;
export const units = (s: Partial<Stock>): number => { let n = 0; for (const k in s) n += s[k as Item] ?? 0; return n; };
export function put(s: Stock, i: Item, n = 1): void {
  const v = count(s, i) + n;
  if (v || i === 'food' || i === 'medicine' || i === 'boards') s[i] = v; else delete s[i];
}
export const pour = (from: Partial<Stock>, to: Stock): void => { for (const i of ITEMS) if (from[i]) put(to, i, from[i]); };

export const isGear = (i: Item): i is GearId => i in G;
export const nameOf = (i: Item, n = 1): string => (isGear(i) ? (n === 1 ? GEAR[i].one : GEAR[i].many) : PLAIN[i][n === 1 ? 0 : 1]);
export const describe = (s: Partial<Stock>): string => ITEMS.filter((i) => count(s, i) > 0).map((i) => `${s[i]} ${nameOf(i, s[i])}`).join(', ');
/** Short name for something a person is wearing: "newspaper arm guards", not "pair of newspaper arm guards". */
export const worn = (i: GearId): string => GEAR[i].one.replace('pair of ', '');

const pct = (v: number): string => `${Math.round(v * 100)}%`;
/** What a piece of gear does, read from the numbers above so the two cannot drift apart. */
export function effect(i: GearId): string {
  const g = GEAR[i], o: string[] = [];
  if (g.hit) o.push(g.hit < 0.6 ? 'Better than bare hands' : g.hit < 0.9 ? 'Decent' : g.hit < 1.05 ? 'Good' : 'Very good');
  if (g.stops) o.push(`Stops ${pct(g.stops)} of bites`);
  if (g.soft) o.push(`${pct(g.soft)} less harm`);
  if (g.bag) o.push(`${g.bag} more bag spaces`);
  if (g.find) o.push(`Finds ${pct(g.find)} more`);
  if (g.hush) o.push(`The dead notice them ${pct(1 - g.hush)} less far away, if the whole team wears them`);
  if (g.sight) o.push('Shows more of the street');
  if (i === 'firstaid') o.push('Used by itself when someone is badly hurt');
  if (g.loud) o.push(`Heard ${g.loud} m away, so nobody takes it unasked`);
  if (g.wear && g.wear >= 0.1) o.push(g.loud ? 'Runs empty' : g.wear >= 0.5 ? 'Rarely survives a bite' : 'Wears out');
  return o.join('. ');
}

export const RECIPES: { make: GearId; needs: Partial<Stock> }[] = [
  { make: 'paperguards', needs: { paper: 2, tape: 1 } },
  { make: 'nailboard', needs: { boards: 3 } },
  { make: 'spear', needs: { knife: 1, boards: 1, tape: 1 } },
  { make: 'quilt', needs: { cloth: 3, tape: 1 } },
  { make: 'shoes', needs: { cloth: 1, tape: 1 } },
  { make: 'firstaid', needs: { medicine: 1, cloth: 1 } },
];

/** Chance to be there at all, then between one and the highest number. */
export const FINDS: Record<Kind, [Item, number, number?][]> = {
  house: [['paper', 0.35, 2], ['cloth', 0.3, 2], ['tape', 0.15], ['knife', 0.18], ['flashlight', 0.07], ['jacket', 0.06], ['schoolbag', 0.06], ['bikehelmet', 0.05], ['hammer', 0.05], ['spade', 0.05], ['gloves', 0.04], ['bat', 0.04], ['hikingpack', 0.02], ['pistol', 0.01]],
  flats: [['paper', 0.7, 3], ['cloth', 0.6, 3], ['knife', 0.4, 2], ['tape', 0.35], ['flashlight', 0.2], ['schoolbag', 0.2], ['jacket', 0.18], ['bikehelmet', 0.12], ['hikingpack', 0.08], ['bat', 0.08], ['pistol', 0.03]],
  garage: [['tape', 0.3], ['hammer', 0.14], ['gloves', 0.14], ['spade', 0.12], ['bikehelmet', 0.12], ['flashlight', 0.08], ['crowbar', 0.07]],
  grocery: [['paper', 0.9, 3], ['tape', 0.5, 2], ['gloves', 0.3], ['knife', 0.3]],
  restaurant: [['knife', 0.8, 2], ['cloth', 0.6, 2], ['paper', 0.3, 2]],
  pharmacy: [['firstaid', 0.7], ['paper', 0.4, 2], ['tape', 0.3]],
  clinic: [['firstaid', 0.8, 2], ['cloth', 0.7, 3], ['tape', 0.5]],
  hardware: [['tape', 1, 4], ['hammer', 0.9, 2], ['gloves', 0.9, 2], ['hardhat', 0.8, 2], ['crowbar', 0.7], ['flashlight', 0.7], ['spade', 0.6], ['fireaxe', 0.2]],
  shop: [['cloth', 0.7, 3], ['paper', 0.4, 2], ['jacket', 0.3], ['flashlight', 0.3], ['hikingpack', 0.25], ['pads', 0.25], ['schoolbag', 0.25], ['bat', 0.2], ['binoculars', 0.15]],
  office: [['paper', 0.9, 4], ['tape', 0.5], ['schoolbag', 0.15], ['flashlight', 0.15], ['firstaid', 0.15]],
  church: [['cloth', 0.7, 3], ['paper', 0.5, 2], ['spade', 0.2], ['firstaid', 0.15]],
  school: [['paper', 1, 4], ['schoolbag', 0.8, 3], ['tape', 0.6, 2], ['bat', 0.5], ['pads', 0.5], ['bikehelmet', 0.3], ['firstaid', 0.3]],
  police: [['baton', 0.9, 2], ['flashlight', 0.8], ['vest', 0.7], ['riothelmet', 0.5], ['pistol', 0.5], ['firstaid', 0.4], ['binoculars', 0.3]],
  firehouse: [['fireaxe', 0.8], ['firecoat', 0.7, 2], ['crowbar', 0.6], ['gloves', 0.6], ['firstaid', 0.6], ['hardhat', 0.5], ['flashlight', 0.5]],
  warehouse: [['tape', 0.7, 3], ['gloves', 0.6, 2], ['hardhat', 0.6], ['cloth', 0.4, 3], ['crowbar', 0.4]],
  fuel: [['paper', 0.6, 3], ['tape', 0.4], ['flashlight', 0.3], ['crowbar', 0.15], ['knife', 0.15], ['binoculars', 0.05]],
  unknown: [['paper', 0.4, 2], ['cloth', 0.4, 2], ['tape', 0.3], ['hammer', 0.2], ['gloves', 0.2], ['flashlight', 0.2], ['hardhat', 0.1]],
};
export function findsIn(s: Rng, kind: Kind, into: Stock): void {
  for (const [i, chance, most = 1] of FINDS[kind]) if (rnd(s) < chance) put(into, i, int(s, 1, most));
}
