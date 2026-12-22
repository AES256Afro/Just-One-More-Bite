# Just One More Bite

A zombie survival game for the browser, played top-down on the real streets around a place you choose. You search and secure the actual buildings on the map. Runs on phone, tablet and desktop.

Status: 0.1.0, first playable version. Single player.

![Map of Astoria, Oregon with the home building in blue and an office selected, showing what is likely inside and who can go](docs/screenshots/map.jpg)

| Choosing a place | Searching a building room by room | On a phone |
|---|---|---|
| ![Start screen with a preview of Astoria and its 244 buildings](docs/screenshots/start.jpg) | ![Floor plan with two people, three shelves and one sleeping dead](docs/screenshots/room.jpg) | <img src="docs/screenshots/phone.jpg" width="220" alt="The map on a phone, with the home panel below it"> |

## How it plays

- Pick a place: your current location, a town or street you type, or one of the built-in towns. You can keep a place as your default for new games.
- Pick any building as home. You start with 4 people.
- Send people to search buildings for food, medicine, boards and weapons. Search room by room yourself (turn-based, noise matters), or let them search alone, which finds about two thirds.
- Secure a searched building with boards. Each one you hold gives something every morning and adds beds.
- Everyone eats once a day at 18:00. A bite kills in 24 hours unless treated with medicine.

### Rules the simulation follows

- Nothing is scripted. There are no timed hordes, no story events and no forced fights.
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
docker run -p 8410:8410 -v jomb-data:/data just-one-more-bite
```

### Location on phones

Browsers share a location only with pages served over `https` (or `localhost`). To use "Use my location" from a phone, serve the game over https, for example with [Tailscale Serve](https://tailscale.com/kb/1312/serve) or a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/). Typing a place works over plain http.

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
- The game and the saved place are stored in the browser (`localStorage`), not on the server.

## Layout

- `src/sim/`: the simulation. No DOM, runs under plain `node`. `town.ts` turns map data into a playable town, `world.ts` is the game, `interior.ts` is the room-by-room search.
- `src/render/`: Canvas 2D drawing of the map and floor plans.
- `src/ui/`: start screen, saving, DOM helpers. `src/main.ts` joins the parts.
- `server/main.ts`: serves the built game and proxies map data and place search with a disk cache. No dependencies.
- `tests/`: `npm test`. `npm run balance` prints how careful and careless play turn out over many games.
- `scripts/build-towns.ts`: refetches the built-in towns in `public/towns/`.

No runtime dependencies. Build tools: TypeScript and Vite. Font: Overpass (SIL Open Font License).

## Map data

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, available under the Open Database License. Buildings drawn with a dashed outline are not in OpenStreetMap: the game adds them along streets where nothing is mapped.
