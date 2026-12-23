# Just One More Bite

A zombie survival game for the browser, played top-down on the real streets around a place you choose. You search and secure the actual buildings on the map. Runs on phone, tablet and desktop.

Status: 0.1.0, first playable version. Single player.

![Map of Evans City, Pennsylvania with an office selected, showing what is likely inside, who goes, what they take along and the button that sends them](docs/screenshots/map.jpg)

| Choosing a place | Going in yourself, room by room | A small moment, on a phone |
|---|---|---|
| ![Start screen with a preview of Astoria and its 244 buildings](docs/screenshots/start.jpg) | ![Floor plan of an office with two people, three opened shelves and rooms nobody has seen yet](docs/screenshots/room.jpg) | <img src="docs/screenshots/phone.jpg" width="220" alt="The map on a phone with a progress wheel on a house, and a question about a note on the fridge with three answers"> |

## How it plays

- Pick a place: your current location, a town or street you type, or one of the built-in towns. You can keep a place as your default for new games.
- Pick any building as home. You start with 4 people.
- Send people to search buildings. They walk there, search and come home by themselves, and a wheel shows how far along they are. They miss about a quarter of what is there.
- You can also go in yourself, room by room (turn-based, noise matters). It takes longer and finds what they would miss.
- People put on the weapons, armor and bags they find, and whoever goes out gets the best of what is at home. You can set any slot by hand: weapon, arms, body, head, bag and one extra.
- Six things can be made at home in one step, such as arm guards from two newspapers and a roll of duct tape. They stop half of all bites and rarely survive one.
- About three trips in ten have a small moment in them, and so do some evenings. Most are one line in the log. A few ask something, at most once in ten game hours, and most of those are only a matter of taste.
- Secure a searched building with boards. Each one you hold gives something every morning and adds beds.
- Everyone eats once a day at 18:00. A bite kills in 24 hours unless treated with medicine.
- The game saves itself. Up to three games can be kept side by side under "Games", and opening the page goes on with the last one.

### Rules the simulation follows

- There are no timed hordes and no forced fights. Small moments never bring the dead, never cost more than the answer says, and sort themselves out after an hour if you ignore them.
- The dead react to two things only: seeing someone, or a sound that reaches them. They walk to where the sound was, and give up when they hear nothing more. Walls muffle sound.
- A quiet home is never attacked. A test runs 40 game days over 12 seeds and fails on any attack (`tests/sim.test.ts`).
- The number of dead comes from the buildings on the map. A hamlet has one or two. A downtown with apartments, a school and a clinic has many.
- Danger comes from the player's choices: pace, time of day, how far to go, how much noise to make.

## Run it

Needs [Node.js 24 or newer](https://nodejs.org/en/download).

```bash
npm install
npm run build
npm start
```

Then open http://localhost:8410.

For development, run `npm run server` in one terminal and `npm run dev` in another, then open http://localhost:5210.

### Docker

```bash
docker build -t just-one-more-bite .
docker run -d --name just-one-more-bite --restart unless-stopped -p 8410:8410 -v jomb-data:/data just-one-more-bite
```

Then open `http://localhost:8410`. The volume holds fetched map data only. Games are stored in the browser, so a new container does not touch them. The port is open to your whole network, which a phone needs; `-p 127.0.0.1:8410:8410` keeps it to this computer.

### Location on phones

Browsers share a location only with pages served over `https` (or `localhost`). To use "Use my location" from a phone, serve the game over https, for example with [Tailscale Serve](https://tailscale.com/kb/1312/serve) or a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/). Typing a place works over plain http.

### Keeping your games

Games are stored in the browser. Safari on iPhone and iPad [deletes a site's stored data](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/) after seven days of use without a visit, so put the game on the Home Screen there ([Apple's steps](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios)). The Home Screen copy has its own storage and starts out empty.

To move a game to that copy, or to another device or browser: "Games", then "Save to a file", and "Open a saved file" in the other place. The file holds the town and the whole game (60 to 160 KB of JSON for the built-in towns). It is checked before it is opened, and a damaged or altered one is refused.

## Settings

Environment variables for the server, all optional:

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8410` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to bind (`0.0.0.0` in Docker) |
| `DATA_DIR` | `data` | Where fetched map data is cached |
| `OVERPASS_URL` | `https://overpass-api.de/api/interpreter` | Map data service, comma-separated list |
| `GEOCODER_URL` | `https://nominatim.openstreetmap.org/search` | Place search service |
| `CONTACT` | none | Contact address added to the User-Agent sent to those services |

The public map services allow about one request per second and often fail for a few seconds at a time. The server sends one request at a time, retries, and caches every answer on disk, so each area is fetched once. For many players, run your own: [Overpass API installation](https://wiki.openstreetmap.org/wiki/Overpass_API/Installation) and [Nominatim installation](https://nominatim.org/release-docs/latest/admin/Installation/), then point the two URL variables at them. Usage rules: [Overpass](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html), [Nominatim](https://operations.osmfoundation.org/policies/nominatim/).

## Privacy

- No accounts, no analytics, no tracking.
- A shared location is rounded to a 0.005 degree grid (about 500 m) in the browser before anything is sent. The server only ever sees the rounded point, and does not log request URLs.
- Games and the saved place are stored in the browser (`localStorage`), not on the server. A saved file contains the map around the place you play in, so it shows where that is.

## Layout

- `src/sim/`: the simulation. No DOM, runs under plain `node`. `town.ts` turns map data into a playable town, `world.ts` is the game, `interior.ts` is the room-by-room search, `items.ts` holds every item, recipe and where it is found, `moments.ts` holds the small moments, `save.ts` checks and opens saved games.
- `src/render/`: Canvas 2D drawing of the map and floor plans.
- `src/ui/`: start screen with the list of games, save slots, DOM helpers. `src/main.ts` joins the parts.
- `server/main.ts`: serves the built game and proxies map data and place search with a disk cache. No dependencies.
- `tests/`: `npm test`. `npm run balance` plays many simulated games and prints three tables: how careful and careless play end, what a careful player has and does day by day, and the same trips by day and by night. `node scripts/balance.ts days 30 8` prints only one of them (`outcome`, `days` or `night`).
- `scripts/build-towns.ts`: refetches the built-in towns in `public/towns/`.

No runtime dependencies. Build tools: TypeScript and Vite. Font: Overpass (SIL Open Font License).

## Map data

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, available under the Open Database License. Buildings drawn with a dashed outline are not in OpenStreetMap: the game adds them along streets where nothing is mapped.
