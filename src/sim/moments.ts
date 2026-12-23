import { int, pick, rnd } from './geo.ts';
import { count, describe, findsIn, ITEMS, put, stock, units, type Stock } from './items.ts';
import type { Kind } from './town.ts';
import type { Game, Person, Trip } from './world.ts';

/**
 * Small things that happen on some trips and some evenings. Most are one line and ask nothing.
 * Rules: an answer never costs more than its hint says, nothing here creates or moves the dead except a sound that
 * follows the same hearing rule as every other sound, and the last answer always leaves things as they are.
 */
export interface Scene { g: Game; p: Person; q: Person | null; trip: Trip | null; site: number }
interface Answer { label: string; hint?: string; go: (s: Scene) => string }
export interface Moment {
  id: string; at: readonly Kind[] | 'any' | 'home';
  /** Needs a second person. */
  pair?: true;
  when?: (s: Scene) => boolean;
  text: (s: Scene) => string;
  pick?: Answer[];
}

/** Things kept at home for no reason but liking them. */
export const KEEPS = {
  guitar: 'a guitar with five strings', radio: 'a wind-up radio', cookbook: 'a cookbook', crime: 'a crime novel', birds: 'a book about birds',
  tomatoes: 'tomato plants on the windowsill', candles: 'a box of candles', money: '$412 from a register', chess: 'a chess set with one pawn missing', bluedoor: 'a blue front door', cat: 'a cat',
} as const;
export type Keep = keyof typeof KEEPS;
export const keepName = (k: Keep, cat: string): string => (k === 'cat' && cat ? `a cat called ${cat}` : KEEPS[k]);

const has = (s: Scene, k: Keep): boolean => s.g.w.story.keeps.includes(k);
const keep = (s: Scene, k: Keep): void => { if (!has(s, k)) s.g.w.story.keeps.push(k); };
const chance = (s: Scene, n: number): boolean => rnd(s.g.w) < n;
/** Into someone's bag, or on them if they need it. What does not fit stays in the building. */
function give(s: Scene, got: Partial<Stock>): string {
  const left = s.g.w.sites[s.site].loot;
  for (const i of ITEMS) for (let n = count(got, i); n > 0; n--) {
    if (!s.trip) { put(s.g.w.stock, i); continue; }
    const team = s.trip.people.map((x) => s.g.person(x)!);
    const p = team.find((x) => s.g.wants(x, i)) ?? team.find((x) => units(x.bag) < s.g.room(x));
    if (!p || !s.g.take(p, i, left)) put(left, i);
  }
  return describe(got);
}
const longer = (s: Scene, minutes: number): void => { if (s.trip) { s.trip.left = Math.max(1, s.trip.left + minutes); s.trip.total += Math.max(0, minutes); } };
const loud = (s: Scene, metres: number): void => s.g.noise(s.g.town.buildings[s.site].c, metres, s.site);
const lockerLoot = (s: Scene): string => { const got = stock(); findsIn(s.g.w, s.g.town.buildings[s.site].kind, got); if (!units(got)) put(got, 'tape'); return give(s, got); };
const leave = (label = 'Leave it', said: string | ((s: Scene) => string) = ''): Answer => ({ label, go: (s) => (typeof said === 'string' ? said : said(s)) });

const HOMES = ['house', 'flats'] as const;
export const MOMENTS: readonly Moment[] = [
  // ---- one line, nothing to answer
  { id: 'calendar', at: HOMES, text: () => 'The calendar in the kitchen stops on a Tuesday.' },
  { id: 'cake', at: HOMES, text: (s) => `${s.p.name} found a birthday cake under a glass cover. Nobody tried it.` },
  { id: 'heights', at: HOMES, text: () => 'Pencil marks on a door frame show how tall somebody got.' },
  { id: 'list', at: HOMES, text: () => 'A shopping list on the counter: milk, stamps, call Mom.' },
  { id: 'bed', at: HOMES, text: (s) => `Every bed in the place was made. ${s.p.name} straightened a pillow anyway.` },
  { id: 'plants', at: ['flats', 'office'], text: () => 'Somebody\'s plants by the window are doing fine without them.' },
  { id: 'buzzer', at: ['flats'], text: (s) => `${s.p.name} pressed all the buzzers on the way out. Old habit.` },
  { id: 'canoe', at: ['garage'], text: () => 'A half-built canoe hangs from the garage ceiling.' },
  { id: 'jars', at: ['garage', 'hardware'], text: () => 'Forty jars of screws, sorted by size, labeled by hand.' },
  { id: 'cards', at: ['grocery'], text: () => 'The bread aisle is bare. The greeting cards are all still there.' },
  { id: 'music', at: ['grocery', 'shop'], text: (s) => `${s.p.name} hummed the song this store always used to play.` },
  { id: 'table', at: ['restaurant'], text: () => 'One table is still set for four.' },
  { id: 'tips', at: ['restaurant'], text: (s) => `${s.p.name} left a tip. It seemed right.` },
  { id: 'shades', at: ['pharmacy', 'fuel'], text: (s) => `Nobody ever took the sunglasses. ${s.p.name} did.` },
  { id: 'magazines', at: ['clinic'], text: () => 'The magazines in the waiting room are from three summers ago. They always were.' },
  { id: 'paint', at: ['hardware'], text: (s) => `The paint samples are sorted by color. ${s.p.name} pocketed a blue one.` },
  { id: 'mannequin', at: ['shop'], text: (s) => `A mannequin gave ${s.p.name} a fright. It is being discussed.` },
  { id: 'chairs', at: ['office'], text: () => 'Every chair in the office is neatly pushed in.' },
  { id: 'mug', at: ['office', 'police'], text: () => 'A mug on the desk says "Almost Friday".' },
  { id: 'dust', at: ['church'], text: () => 'Someone has been dusting the pews. Not lately, but after.' },
  { id: 'stars', at: ['school'], text: () => 'Paper stars still hang in the hallway.' },
  { id: 'lost', at: ['school'], text: () => 'The lost and found box has eleven left gloves in it.' },
  { id: 'coffee', at: ['police'], text: () => 'The coffee in the station pot has turned to something like glass.' },
  { id: 'boots', at: ['firehouse'], text: () => 'The boots are still lined up by the pole.' },
  { id: 'pole', at: ['firehouse'], text: (s) => `${s.p.name} went down the pole. Twice.` },
  { id: 'shoes', at: ['warehouse'], text: () => 'Sixty boxes of the same left shoe.' },
  { id: 'price', at: ['fuel'], text: () => 'Going by the sign, gas was a good price that day.' },
  { id: 'quiet', at: 'any', pair: true, text: (s) => `${s.p.name} and ${s.q!.name} have not said a word for twenty minutes. It is a good quiet.` },
  { id: 'joke', at: 'any', pair: true, text: (s) => `${s.p.name} told ${s.q!.name} the one about the horse again.` },
  { id: 'moth', at: 'any', text: (s) => `A moth has been riding on ${s.p.name}'s sleeve since the front door.` },
  { id: 'rain', at: 'any', text: (s) => `${s.p.name} stopped to listen. It was only the wind in the gutters.` },
  { id: 'clockstop', at: 'any', text: (s) => `The clock on the wall is wrong. ${s.p.name} set it right.` },

  // ---- a question, most of them small
  { id: 'photo', at: HOMES, text: () => 'A wedding photo lies face down on the floor. The glass is whole.', pick: [
    { label: 'Hang it up again', go: (s) => `${s.p.name} hung the photo back on its nail and got it nearly straight.` },
    leave('Leave it as it is', 'They stepped around the photo.') ] },
  { id: 'fridge', at: HOMES, text: () => 'A note on the fridge says: "Gone to Karen\'s. Take what you need. Please shut the gate."', pick: [
    { label: 'Take the food and shut the gate', hint: '2 food', go: (s) => { give(s, { food: 2 }); return `${s.p.name} shut the gate behind them.`; } },
    { label: 'Take it and write a thank you', hint: '2 food', go: (s) => { give(s, { food: 2 }); return `${s.p.name} wrote "Thank you. Hope Karen is well." under the note.`; } },
    leave('Leave it for the next ones', 'They left the food where it was, and the note too.') ] },
  { id: 'guitar', at: ['house', 'flats', 'school', 'church'], when: (s) => !has(s, 'guitar'), text: () => 'There is a guitar behind the door. It has five strings.', pick: [
    { label: 'Take it home', go: (s) => { keep(s, 'guitar'); return `${s.p.name} is carrying a guitar home. Nobody can play it yet.`; } }, leave() ] },
  { id: 'books', at: ['house', 'flats', 'school', 'office'], when: (s) => !has(s, 'cookbook') && !has(s, 'crime') && !has(s, 'birds'), text: (s) => `A wall of books. ${s.p.name} has a free hand for one.`, pick: [
    { label: 'A cookbook', go: (s) => { keep(s, 'cookbook'); return `${s.p.name} took the cookbook. It is mostly about lamb.`; } },
    { label: 'A crime novel', go: (s) => { keep(s, 'crime'); return `${s.p.name} took the crime novel and has promised not to skip to the end.`; } },
    { label: 'A book about birds', go: (s) => { keep(s, 'birds'); return `${s.p.name} took the book about birds. There are more of them now, so why not.`; } },
    leave('None of them') ] },
  { id: 'chess', at: ['house', 'flats', 'school', 'office'], when: (s) => !has(s, 'chess'), text: () => 'A chess set is laid out in the middle of a game. White is winning.', pick: [
    { label: 'Pack it up and take it', go: (s) => { keep(s, 'chess'); return `${s.p.name} packed up the chess set. One pawn is missing.`; } },
    { label: 'Make a move and leave it', go: (s) => `${s.p.name} moved the black bishop. Your turn, whoever you are.` }, leave() ] },
  { id: 'cat', at: ['house', 'garage', 'warehouse', 'shop', 'restaurant'], when: (s) => !has(s, 'cat') && s.g.w.sites[s.site].loot.food > 0, text: (s) => `A thin gray cat is watching ${s.p.name} from the top shelf.`, pick: [
    { label: 'Share some food with it', hint: '1 food from here', go: (s) => { put(s.g.w.sites[s.site].loot, 'food', -1); if (chance(s, 0.7)) { keep(s, 'cat'); return 'The cat ate, thought about it, and is walking home behind them.'; } return 'The cat ate all of it and left through a gap no cat should fit through.'; } },
    leave('Let it be', 'The cat went back to sleep.') ] },
  { id: 'radio', at: ['house', 'garage', 'shop', 'office', 'fuel'], when: (s) => !has(s, 'radio'), text: () => 'A wind-up radio. Static, then for a moment a voice reading out numbers, then static.', pick: [
    { label: 'Take it home', go: (s) => { keep(s, 'radio'); return `${s.p.name} took the radio. It might say more some evening.`; } }, leave('Leave it', 'They left the radio talking to itself.') ] },
  { id: 'tomatoes', at: ['house'], when: (s) => !has(s, 'tomatoes'), text: () => 'The tomatoes out back have gone wild. Half of them are ripe.', pick: [
    { label: 'Pick the ripe ones', hint: '10 minutes longer, 2 food', go: (s) => { longer(s, 10); give(s, { food: 2 }); return 'They picked the ripe tomatoes and ate the first two on the spot.'; } },
    { label: 'Dig up two plants for home', go: (s) => { keep(s, 'tomatoes'); return `${s.p.name} is carrying two tomato plants as if they were glass.`; } }, leave() ] },
  { id: 'wardrobe', at: HOMES, text: () => 'A wardrobe full of clean shirts, ironed and in order.', pick: [
    { label: 'Everyone gets a clean shirt', go: () => 'Clean shirts all around. It helped more than anyone will admit.' },
    { label: 'Tear them up for cloth', hint: '2 cloth', go: (s) => { give(s, { cloth: 2 }); return 'The shirts tore easily.'; } }, leave() ] },
  { id: 'money', at: ['shop', 'grocery', 'restaurant', 'fuel'], when: (s) => !has(s, 'money'), text: () => 'The register is open and nobody ever took the money.', pick: [
    { label: 'Take it', go: (s) => { keep(s, 'money'); return `${s.p.name} counted it on the way out: $412. First robbery.`; } },
    { label: 'Pay for what you took', go: (s) => `${s.p.name} put a five in the register and closed it.` }, leave() ] },
  { id: 'candles', at: ['church'], when: (s) => !has(s, 'candles'), text: () => 'There is a full box of candles by the side altar.', pick: [
    { label: 'Light one', go: (s) => `${s.p.name} lit a candle and did not say who for.` },
    { label: 'Take the box home', go: (s) => { keep(s, 'candles'); return `${s.p.name} took the candles and said thank you to the empty room.`; } }, leave() ] },
  { id: 'piano', at: ['church', 'school'], text: () => 'The piano is only a little out of tune.', pick: [
    { label: 'Play one song', hint: 'Can be heard outside', go: (s) => { loud(s, 50); return `${s.p.name} played one song, start to finish.`; } },
    leave('Close the lid', (s) => `${s.p.name} closed the lid very gently.`) ] },
  { id: 'board', at: ['school'], text: () => 'Thursday\'s homework is still on the board: "What would you do with one more day?"', pick: [
    { label: 'Write an answer', go: (s) => `${s.p.name} wrote "Sleep in" under the question.` },
    { label: 'Wipe the board', go: (s) => `${s.p.name} wiped the board clean and put the eraser back.` }, leave() ] },
  { id: 'car', at: ['fuel', 'garage'], text: () => 'A car with the keys in it. The battery is dead. The trunk is not empty.', pick: [
    { label: 'Empty the trunk', hint: '10 minutes longer', go: (s) => { longer(s, 10); return `In the trunk: ${give(s, chance(s, 0.5) ? { tape: 1, cloth: 1 } : { tape: 1, food: 1 })}.`; } },
    { label: 'Sit in it for a minute', go: (s) => `${s.p.name} sat behind the wheel until it was time to go.` }, leave() ] },
  { id: 'hurry', at: 'any', pair: true, when: (s) => (s.trip?.left ?? 0) > 14, text: (s) => `${s.p.name} wants to look through the closets properly. ${s.q!.name} would like to be home already.`, pick: [
    { label: 'Take the time', hint: '15 minutes longer, some cloth', go: (s) => { longer(s, 15); return `The closets had ${give(s, { cloth: int(s.g.w, 1, 3) })}. ${s.p.name} is being quiet about having been right.`; } },
    { label: 'Get going', hint: '10 minutes sooner', go: (s) => { longer(s, -10); return `${s.q!.name} was already at the door.`; } }, leave('Let them sort it out', 'They split the closets and argued about it the whole time.') ] },
  { id: 'locker', at: ['school', 'police', 'firehouse', 'office', 'warehouse', 'clinic'], text: () => 'A steel locker, still locked. Something shifts inside when it is tilted.', pick: [
    { label: 'Break it open', hint: 'Can be heard outside', go: (s) => { loud(s, 60); return `In the locker: ${lockerLoot(s)}.`; } },
    { label: 'Try the keys on the hook', hint: '20 minutes longer, works half the time', go: (s) => { longer(s, 20); return chance(s, 0.5) ? `The ninth key fit. In the locker: ${lockerLoot(s)}.` : 'None of the keys fit.'; } }, leave() ] },
  { id: 'vending', at: ['office', 'school', 'clinic', 'fuel'], text: () => 'The vending machine still has one row of chocolate.', pick: [
    { label: 'Break the glass', hint: 'Can be heard outside, 3 food', go: (s) => { loud(s, 60); give(s, { food: 3 }); return 'Glass everywhere, and chocolate.'; } },
    { label: 'Reach up through the flap', hint: '10 minutes longer, 1 food', go: (s) => { longer(s, 10); give(s, { food: 1 }); return `${s.p.name} got one bar out and nearly left an arm in there.`; } }, leave() ] },
  { id: 'pills', at: ['clinic', 'pharmacy'], text: () => 'A bottle with the label rubbed off. It is either painkillers or something for dogs.', pick: [
    { label: 'Take it', hint: 'Medicine, half the time', go: (s) => { if (chance(s, 0.5)) { give(s, { medicine: 1 }); return 'It was painkillers.'; } return 'It was for dogs. Large ones.'; } }, leave() ] },
  { id: 'attic', at: ['house', 'church', 'unknown'], text: () => 'The attic ladder is missing two rungs.', pick: [
    { label: 'Climb up', hint: 'One in four falls, 10 health', go: (s) => { if (chance(s, 0.25)) { s.p.hp = Math.max(1, s.p.hp - 10); return `${s.p.name} fell off the ladder and would rather not talk about it.`; } return `In the attic: ${lockerLoot(s)}.`; } }, leave() ] },
  { id: 'sleeper', at: ['house', 'flats', 'church', 'school', 'unknown'], when: (s) => !s.g.w.sites[s.site].met, text: () => 'Someone is asleep in the back room under a coat, with a full bag next to them. Alive.', pick: [
    { label: 'Wake them gently', hint: 'They may want to come along', go: (s) => {
      s.g.w.sites[s.site].met = true;
      if (s.g.w.people.length >= s.g.beds()) return 'They talked for a while. There is no bed free at home, so they shook hands and went their own way.';
      if (!chance(s, 0.5)) return 'They talked for a while. They are heading to a sister two towns over, and wished everyone luck.';
      return `${s.g.addPerson().name} has gone ahead to your home, bag and all.`;
    } },
    { label: 'Take the bag', hint: '3 food', go: (s) => { s.g.w.sites[s.site].met = true; give(s, { food: 3 }); return 'They took the bag. Nobody talked about it on the way out.'; } },
    leave('Let them sleep', 'They pulled the door shut as softly as it would go.') ] },

  // ---- evenings at home, one line
  { id: 'empty', at: 'home', when: (s) => s.g.w.t - s.g.w.story.lostAt < 1440, text: () => 'There was one plate too many on the table tonight.' },
  { id: 'haircut', at: 'home', pair: true, text: (s) => `${s.p.name} cut ${s.q!.name}'s hair. It will grow back.` },
  { id: 'trick', at: 'home', pair: true, text: (s) => `${s.p.name} taught ${s.q!.name} a card trick that did not work.` },
  { id: 'snore', at: 'home', text: (s) => `It has been agreed that ${s.p.name} snores.` },
  { id: 'dishes', at: 'home', text: (s) => `${s.p.name} did all the dishes without being asked. People are suspicious.` },
  { id: 'soup', at: 'home', text: (s) => `${s.p.name} called it soup. Everyone was polite.` },
  { id: 'chords', at: 'home', when: (s) => has(s, 'guitar'), text: (s) => `${s.p.name} learned a third chord on the guitar. The others were kind about it.` },
  { id: 'static', at: 'home', when: (s) => has(s, 'radio'), text: () => 'The radio played a minute of dance music, then went back to static.' },
  { id: 'lamb', at: 'home', when: (s) => has(s, 'cookbook'), text: (s) => `${s.p.name} read a recipe for roast lamb aloud. It was cruel.` },
  { id: 'gardener', at: 'home', when: (s) => has(s, 'crime'), text: (s) => `${s.p.name} read another chapter of the crime novel aloud. Everyone suspects the gardener.` },
  { id: 'eleven', at: 'home', when: (s) => has(s, 'birds'), text: (s) => `${s.p.name} counted eleven kinds of bird from the window today.` },
  { id: 'flowers', at: 'home', when: (s) => has(s, 'tomatoes'), text: () => 'The tomato plants on the windowsill have flowers.' },
  { id: 'poker', at: 'home', pair: true, when: (s) => has(s, 'money'), text: (s) => `They played cards for the money from the register. ${s.p.name} owes ${s.q!.name} $190.` },
  { id: 'pawn', at: 'home', pair: true, when: (s) => has(s, 'chess'), text: (s) => `${s.p.name} beat ${s.q!.name} at chess, with a bottle cap for the missing pawn.` },
  { id: 'candlelight', at: 'home', when: (s) => has(s, 'candles'), text: () => 'They ate by candlelight with the curtains shut.' },
  { id: 'lap', at: 'home', when: (s) => has(s, 'cat'), text: (s) => `${s.g.w.story.cat || 'The cat'} slept on ${s.p.name}'s coat all evening.` },

  // ---- evenings at home, a question
  { id: 'catname', at: 'home', when: (s) => has(s, 'cat') && !s.g.w.story.cat, text: () => 'The cat still has no name.', pick: [
    ...['Biscuit', 'Sergeant', 'Mouse'].map((n): Answer => ({ label: n, go: (s) => { s.g.w.story.cat = n; return `The cat is called ${n} now. ${n} has not been told.`; } })),
    leave('It is a cat', 'The cat remains the cat.') ] },
  { id: 'window', at: 'home', pair: true, text: (s) => `${s.p.name} and ${s.q!.name} both want the bed by the window.`, pick: [
    { label: 'First one', go: (s) => `${s.p.name} got the bed by the window.` },
    { label: 'Second one', go: (s) => `${s.q!.name} got the bed by the window.` },
    leave('Toss a coin', (s) => `The coin said ${pick(s.g.w, [s.p, s.q!]).name}. There were calls for best of three.`) ] },
  { id: 'birthday', at: 'home', when: (s) => s.g.w.stock.food > s.g.w.people.length * 2, text: (s) => `${s.p.name} says it is their birthday today, give or take a week.`, pick: [
    { label: 'Make a proper dinner', hint: '2 food, 5 health for everyone at home', go: (s) => { put(s.g.w.stock, 'food', -2); for (const p of s.g.atHome()) p.hp = Math.min(100, p.hp + 5); return `${s.p.name} got a second helping and a candle stuck in it.`; } },
    leave('Sing, quietly', (s) => `They sang to ${s.p.name} in a whisper. It sounded like a threat.`) ] },
  { id: 'door', at: 'home', when: (s) => !has(s, 'bluedoor'), text: (s) => `${s.p.name} found half a can of blue paint and is looking at the front door.`, pick: [
    { label: 'Paint it', go: (s) => { keep(s, 'bluedoor'); return 'The front door is blue now. From the inside, anyway.'; } }, leave('Save the paint') ] },
  { id: 'diary', at: 'home', text: (s) => `${s.p.name} has started writing the days down and asks what to put for today.`, pick: [
    { label: 'What happened', go: (s) => `${s.p.name} wrote down what happened, and how much food there is.` },
    { label: 'Something kind', go: (s) => `${s.p.name} wrote: "Good light this afternoon. Everyone ate."` },
    leave('Leave the page blank', (s) => `${s.p.name} wrote the date and nothing else.`) ] },
];

/** Picks something that fits the place and has not been used yet. Once all that fit have been used, they come around again. */
export function draw(s: Scene, asks: boolean): Moment | null {
  const w = s.g.w, kind = s.g.town.buildings[s.site].kind;
  const fits = MOMENTS.filter((m) => !!m.pick === asks && (s.trip ? m.at === 'any' || (m.at !== 'home' && m.at.includes(kind)) : m.at === 'home') && (!m.pair || s.q) && (!m.when || m.when(s)));
  if (!fits.length) return null;
  let fresh = fits.filter((m) => !w.story.seen.includes(m.id));
  if (!fresh.length) { w.story.seen = w.story.seen.filter((id) => !fits.some((m) => m.id === id)); fresh = fits; }
  const m = pick(w, fresh);
  w.story.seen.push(m.id);
  return m;
}
