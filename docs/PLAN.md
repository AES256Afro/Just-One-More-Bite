# Plan

State: 0.1.0, with part of 0.2.0 built on top of it (2026-12-23), see milestone 1. Five milestones, in the order they should be built. Each one ends in a version that can be played.

## What stays true in every milestone

- Nothing is forced: no timed hordes, no fixed betrayals, no story that has to be followed.
- Sending people is one order. They go, work and come back by themselves behind a progress wheel. Playing a search by hand is a side choice that finds more.
- Small moments happen sometimes. Most ask nothing. Those that do ask are mostly mundane, never more than one in ten game hours, never bring the dead, and never cost more than the answer says.
- People see to their own gear. The player can override any slot and never has to.
- The dead react only to what they see or to a sound that reaches them.
- A careful player who stays quiet can stay safe. `a quiet home is never attacked` in `tests/sim.test.ts` must pass unchanged.
- Phone, tablet and desktop browser. No runtime dependencies.

So quality has to come from better choices for the player, never from more pressure on them.

## What 0.1.0 measures like

Measured on 2026-12-23 with the bot in `tests/bot.ts` (8 games per town and style), a separate probe script, and one played session at desktop size and at 375 x 812.

| Finding | Number |
|---|---|
| The game runs out of things to do | The careful bot sends 247 trips by day 21 in Evans City, then none up to day 60. In Astoria it sends 359 by day 30 and 3 more by day 60. In Marfa 320, then none. |
| Boards have no use later on | Day 30 stock with careful play: 356 (Evans City), 851 (Astoria), 720 (Marfa) |
| Night is safer than day | A sneaking team is spotted on 77% of night trips and 89% of day trips. A walking team loses 37 health per trip at night and 45 by day. The top bar counts down to dark as if it were the danger. |
| Room search takes many orders | 23 orders for a house, 37 for a shop, 39 for a grocery store. Searching alone takes 1 order and finds about two thirds. |
| Every building looks the same inside | One generator for all 17 building types: a rectangle with crates. The real outline is known and not used. |
| People are only names | No person differs from another in any rule |
| No sound | The main rule of the game is about sound, and the game has no audio and never shows how far a sound carried |
| Many buildings are guesses | 123 of 179 in Evans City, 114 of 227 in Marfa, 20 of 244 in Astoria |

The bot never holds more than about 7 buildings, so a real player may last somewhat longer than the first row says, with an even larger surplus.

[Review summaries of Infection Free Zone](https://vaporlens.app/app/1465460/infection_free_zone), the largest game of this kind, name the same weak spot: a repetitive late game without long-term goals. That is the place to be better than it.

## What would improve the game most

1. **A reason to keep going after week 2**: goals the player picks, streets to clear by name, and moving on to the next real place (milestone 3).
2. **People who differ**, so that "who goes" is a decision and a loss is felt (milestone 3).
3. **Sound that can be heard and seen** (milestone 2).
4. **Night as a real trade** (milestone 2).
5. **Real buildings in place of guesses** (milestone 4).
6. **A better room search**: real floor shapes and a layout per building type. Lower than before, because it is now the side choice (milestone 2).

## Milestone 1: 0.2.0, fix and put online

Small, and first because the rest needs it: later milestones change the save format, and the game has to be played on a real phone to judge it.

Built on 2026-12-23, not released:

- [x] Sending people is the default for every search. One wheel covers the trip from door to door, on the map and in the panel. "Go in yourself, room by room" is a link below it.
- [x] People alone miss about 28% of what is there. Only a search by hand, or securing the building, brings it out.
- [x] 26 pieces of gear in six slots (weapon, arms, body, head, bag, extra) replace the weapons count. People equip themselves, on the road too. A pistol is loud, so nobody takes it unasked.
- [x] Six one-step recipes from boards, duct tape, newspapers and cloth.
- [x] 73 small moments: 48 single lines and 25 questions, on trips and in the evening. Some leave a thing at home (a guitar, a cat) that later evenings refer to.
- [x] Save format has a version number and an upgrade step (`upgrade` in `src/sim/world.ts`). A test opens a real 0.1.0 save.
- [x] The five bugs below.
- [x] In a search by hand, teammates can squeeze past each other. Two people meeting in a doorway used to block each other.
- [x] Three save slots, "Save to a file" and "Open a saved file" (`src/ui/store.ts`, `src/sim/save.ts`). A new game takes an empty slot, then the oldest game in which everyone is gone, and never one that is still going or cannot be read. The same game open in two windows belongs to the one that saved last.
- [x] A hint on iPhone and iPad about the Home Screen, with a link to Apple's steps. Safari deletes stored data after [seven days of use without a visit](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/). The Home Screen copy has its own storage and starts empty, so the hint comes before the first game and says how to take a game along by file.

Still to do:

- [x] Bug: the health bar in a room search is empty on phones. It shrinks to 2 px with a 0 px fill (`.meter` in `src/style.css`).
- [x] Bug: "End turn" and "Leave" end at 819 px on an 812 px screen. Keep that row in view.
- [x] Bug: survivors can be farmed. Leave one item in an empty house, go back, and each visit rolls for a new person: 77 people in 800 visits. One roll per building (`maybeJoin` in `src/sim/world.ts`).
- [x] Bug: a second team sent to search room by room while another is inside switches to searching alone, without a word (`arrive` in `src/sim/world.ts`). It should wait at the door and say so.
- [x] Bug: "Go to the nearest shelf" stays active when no shelf in sight is left. It should walk to the nearest unopened door.
- [x] `npm run balance` prints how games end, a day-by-day table and the day and night comparison, so later milestones can be measured the same way. All three take about 25 seconds.
- [x] The Docker image builds and runs: 240 MB, about 45 MB of memory, not as root, also with a read-only file system. Tried on ARM and on Intel/AMD.
- [ ] Serve the game over https.

Done when: a 0.1.0 save opens in 0.2.0, each bug above has a test or a measured check, and the game has been played on a real iPhone and iPad over https with "Use my location".

How it measures against 0.1.0, 14 days, 20 games per town for 0.1.0 and 30 for now. In 84 days of careful play in Evans City, 22% of trips had a line and 7% a question, about one question a day.

| | 0.1.0 | Now |
|---|---|---|
| People lost, careless play (Evans City, Astoria, Marfa) | 9.7, 5.2, 4.3 | 6.8, 3.2, 3.1 |
| People lost, careful play | 0 to 0.1 | 0 to 0.1 |
| Things brought home from a house, by hand and sent (Astoria, two people) | not measured | 5.7 and 3.9 of 5.8 |
| The same for a shop | not measured | 11.3 and 9.0 of 12.5 |
| The same for a grocery store, where two bags are full either way | not measured | 12.3 and 12.2 of 23.1 |

Open from this: in Marfa food runs out a little sooner than before (by day 45, careful bot), because people alone leave some behind. The bot never goes in by hand. The garden in milestone 3 is the lasting answer.

What the tables of `npm run balance` say (2026-12-23):

| Finding | Number |
|---|---|
| Things to do still run out | The careful bot sends its last trip between day 14 and day 21 in Evans City, and between day 21 and day 30 in Astoria and Marfa |
| Then food only goes down | From day 30 to day 60: 145 to 25 (Evans City), 475 to 295 (Astoria), 204 to 36 (Marfa) |
| Boards are still in surplus | Day 30: 299, 643, 598 |
| Sneaking and running are a real choice | Running loses 7 to 14 health per trip against 12 to 24 for sneaking, but the dead follow the team home on 33 to 66% of trips against 0 to 1% |
| Walking is the weak choice | 15 to 44 health per trip, more than sneaking in every town, and followed home on 12 to 46% of trips |
| Night is still a little safer | A sneaking team is spotted on 78 to 86% of night trips and 88 to 91% of day trips. Health lost is the same or slightly lower. |

## Milestone 2: 0.3.0, the first hour

- [ ] Floor plans follow the building's real outline (`Building.p`), not its bounding box.
- [ ] Layouts by type, six to start: house, apartments, grocery store, church, school, office. The other types use the nearest of these.
- [ ] Named places to look in (fridge, medicine cabinet, tool rack, office drawer), each with a likely content the player can read before spending a move.
- [ ] Doors that can be shut. A shut door holds the dead for a few turns, and breaking it is loud.
- [ ] Throwing something: a sound at a tile of the player's choice. It uses the hearing rule that exists.
- [ ] Walking further than one turn: tap any tile that has been seen, and the person walks until something changes.
- [ ] People and the dead move from tile to tile instead of jumping, and stand still for anyone who has reduced motion switched on.
- [ ] Sound effects made in code with Web Audio (no files to load): steps, boards, doors, the dead with left and right position. A mute button that is remembered.
- [ ] A ring on the map for each sound, as wide as it carried. Loud orders show the ring before they are given.
- [ ] Night: people outside see about 40 m where they see 85 m by day, and need a light indoors that the dead can see. Being noticed less stays as it is, so night is a choice with two sides.
- [ ] Walking gets a use of its own, or goes. Today it loses more health than sneaking and still brings the dead home.
- [ ] One-line hints the first time something comes up (noise, the meal at 18:00, a bite, the dead at the wall). No separate tutorial. Three suggested homes on the first screen: a strong one, a central one, a quiet one.

Done when: a house takes 12 orders or fewer (now 23) and a shop 20 or fewer (now 37), every layout passes the existing 400-seed walk test, and the balance table shows neither day nor night ahead on every measure.

## Milestone 3: 0.4.0, people and a reason to go on

- [ ] Two traits per person, each tied to a number that exists: quiet (noticed from 6 m, not 9), strong (8 bag spaces, not 6), nurse (medicine heals twice as much), carpenter (secures in half the time), steady (hits more often), lookout (sees further).
- [ ] People get better at what they do. Each has a short history, and those who are lost stay on a list with their days and how they died.
- [ ] Home upgrades bought with boards: lookout post, workshop, sickroom, garden, quiet door. A home holds three, so the choice and the size of the building matter.
- [ ] Streets by their real names. A street is clear when every building on it has been searched and emptied of the dead. Holding a building at each end keeps new ones from wandering in.
- [ ] Goals the player picks and can drop at any time: clear a street, hold the clinic, fill twelve beds, get ready to leave. No timer and no penalty.
- [ ] Moving on: a group walks off the edge of the map into the next real area with what it can carry. The old town is kept as it was left.
- [ ] An ending the player chooses, "Stay here for good", when the town is clear and food holds. It closes with the map, the days and the people, as a picture to keep.

Done when: the careful bot still sends trips between day 30 and day 45 by following goals, boards on day 30 are under 100 (now 356 to 851), and careful play still loses almost nobody by day 60 (now 0 to 0.1 people per game).

## Milestone 4: 0.5.0, real buildings

- [ ] Count first: fetch [Overture Maps buildings](https://docs.overturemaps.org/guides/buildings) for the three built-in towns and compare with the 123, 114 and 20 guesses. Overture merges OpenStreetMap with footprints found in aerial images by Microsoft and Google, under the same license (ODbL). Go on only if the guesses drop by at least half.
- [ ] Serve areas from the game's own copy of the data. The public Overpass service failed on most tries on 2026-12-22, so a new player's first screen depends on it today. The [Overture download tool](https://docs.overturemaps.org/getting-data/overturemaps-py/) takes a bounding box, but it is Python and the server is plain Node, so it needs its own container or a prepared extract.
- [ ] More built-in towns of different sizes: a hamlet, a suburb, a dense downtown, and Whitby, which failed to download for 0.1.0.

Done when: Evans City has fewer than 60 guesses (now 123), and a new place opens within 5 seconds without a public map service.

## Milestone 5: 0.6.0, playing together

Needs a written design before any code, because it brings saves on the server and some kind of identity.

- [ ] Same town for a friend: a link that starts a new game in the same place with the same seed.
- [ ] Two to four players in one town over WebSocket. `src/sim` already runs without a browser, so the server can run the game.
- [ ] Discord Activity (a web page inside Discord). Location is not documented there, so it starts from a typed place or a built-in town.

Done when: two people on different networks finish one game day together without a lost order.

## Open decisions

| Decision | Needed before | Suggestion |
|---|---|---|
| Web address and host | Milestone 1 | The container that is already written, behind https |
| License for a public repo that has none | Milestone 1 | MIT for the code. Map data stays under ODbL either way. |
| Weather, such as rain that covers sound | After milestone 3 | Fits the rules if it is visible a day ahead and only changes the odds. Left out until decided. |

## Left out on purpose

Timed attacks, a fixed story, thirst and other meters to refill, ammunition counts, crafting trees (the six one-step recipes are the whole list), 3D, and a Discord client mod (against Discord's terms).
