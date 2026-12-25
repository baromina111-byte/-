# DAYMOV Downhill

A photoreal longboard game at golden hour, playable in the browser on phone and desktop.

**Play:** https://daymov-downhill.pages.dev

- **Downhill run:** three kilometres from a backlit oak road, down to the open coast, into a sandstone canyon, with ramps to fly off and barriers to hop.
- **Open world:** the same hill without a course. A 6.2 km loop road, three dirt trails, the DAYMOV plaza, a beach, a lighthouse and wind turbines; 40 hidden pairs of socks and six challenges with medals.
- **Sunset Village and the pier:** ride down eleven rooftops and leap across the road into the plaza, or shoot off the end of the pier onto a raft in the sea.
- **Wardrobe:** the four real DAYMOV grip socks to wear, and shirt, helmet and wheel colours to unlock with socks and medals.
- **The real shop:** a button in front of the shop on the plaza and one in the wardrobe open the [DAYMOV sock shop](https://baromina.cafe24.com).
- **Race a friend:** a finished run folds into a line of text for a chat message. Whoever pastes it rides against its ghost.

Plain ES modules and three.js, no build step. Serve this folder over HTTP and open it:

```bash
npx serve sunset-longboard
```

## Controls

| | Keyboard | Touch |
|---|---|---|
| Carve, spin in the air | `←` `→` or `A` `D` | drag left and right anywhere |
| Push, tuck, go faster | `↑` or `W` | happens by itself |
| Slide to slow down, grab in the air | `Space` | hold SLIDE |
| Jump, hold to go higher | `X` or `J` | JUMP |
| Boost | `Shift` or `C` | BOOST |
| Map and fast travel (open world) | `M` | tap the small map |
| Open the shop, in front of it on the plaza | `B` | tap the button |
| Pause / restart, back to the last safe spot | `Esc` / `R` | pause button |

A gamepad works too. The interface is Korean on Korean devices and English elsewhere.

## Scoring

Slides pay by the foot. Spins, grabs, long airs, hopped barriers and jumped cars pay by the trick and fill the boost bar.
Every car you pass within arm's reach and every good trick raises the multiplier (up to 12x) until you touch the dirt or fall.
Finishing the run fast adds a time bonus. The best score, the fastest run, collected socks, medals and clothes stay in the browser.

## How it is put together

| File | What it does |
|---|---|
| `js/track.js` | the course: bends, grades, sections, arc length lookups |
| `js/terrain.js` `js/road.js` `js/ocean.js` | land, asphalt, sea |
| `js/foliage.js` `js/props.js` | grass, oaks, thickets, poles, signs, rocks |
| `js/rider.js` | pose table, two bone IK, cloth flutter |
| `js/air.js` | jumping, flying, tricks, boost |
| `js/sim.js` | the race: physics, traffic, other riders, scoring, the demo pilot |
| `js/roam.js` | the open world: riding in any direction on any ground, collecting, challenges |
| `js/places.js` | where trails, ramps, socks, challenges and travel spots are |
| `js/town.js` `js/pads.js` | layout of the village, the pier and the levelled ground under them |
| `js/village.js` `js/kit.js` | houses, roofs, pier, boats and lights drawn from that layout |
| `js/look.js` `js/closet.js` | what can be worn and what opens it, the wardrobe |
| `js/ghost.js` | recording a run, the challenge text, the ghost |
| `js/socks.js` | soft 3D socks made out of the product photos |
| `js/landmarks.js` | plaza, shop, ramps, lighthouse, turbines, balloons, beach |
| `js/meadow.js` `js/dust.js` | grass and trees that follow a rider off the road, dust under the wheels |
| `js/env.js` `js/post.js` | sun, cascaded shadows, haze, bloom, light shafts, motion blur, film grade |
| `js/hud.js` | texts, meters, small and big map |
| `js/count.js` | anonymous counts of visits and clicks |
| `js/main.js` | loading, chase camera, menus, adaptive resolution |

`?q=0`, `?q=1`, `?q=2` force low, medium or high graphics. `?test` stops the main loop and exposes `window.app` for screenshots.

`assets/tex/map.webp` was drawn from `terrain.height()` over the area `MAP` in `js/places.js`; it has to be drawn again when roads, trails, houses or the land change.

## Brand

The rider wears DAYMOV with the real socks printed on the back of the shirt, on the neck label and on the helmet; those live in the textures of `assets/models/rider.glb`. The alpha of the shirt texture marks the print, so that a coloured shirt keeps it. The socks on the feet are part of `js/rider.js`.
`assets/tex/sock-*.webp` are cut out of DAYMOV product photos and used for the wardrobe, billboards, shop window and collectibles; `socks.webp` is the round mark made from them. The yellow one is the terracotta photo in the yellow measured on another product photo. The billboards and the finish banner read the name from `BRAND` in `js/util.js`.

## Hosting

The game runs on Cloudflare Pages (project `daymov-downhill`, free plan). The project takes direct uploads, it is not connected to Git. Copy what is in `cloudflare/` into an empty folder and the game itself into `site/` inside it (without `cloudflare/`, `README.md`, `vercel.json` and `.vercelignore`), then run `npx wrangler pages deploy --branch main` there. There is no build step; `_headers` and `404.html` are for that host.
The first address, `sunset-downhill.vercel.app`, is a Vercel project that only forwards to the new one (`redirects` in `vercel.json`). Browsers keep the part after `#`, so challenge links with the old address still work.
`assets/app/` has the icons and `share.jpg`, the picture shown when the link is shared. The address is written into the `og:` tags and the canonical link in `index.html`; change it there when the game moves to another domain.

## Shop link and visitor numbers

`SHOP` in `js/util.js` is the address behind both shop buttons; put a product page there once the socks have one. `utm_` tags are added, so the shop's own statistics show who came from the game.

`js/count.js` tells `/api/hit` when the page is opened, a ride starts, a race is finished, a challenge is sent or the shop is opened. The function in `cloudflare/functions/` adds one to a number per day, event, country and origin in the D1 database `daymov-downhill-stats` (`cloudflare/schema.sql`). It stores no address, no cookie and nothing else about a person. Only the public address counts, not copies, previews or automated browsers. A video or profile link can name where it stands: `?utm_source=youtube`, `tiktok`, `instagram` and so on.

`/stats` shows the numbers to whoever has a key: `/stats#k=<key>`. The table `keys` holds the SHA-256 of each key; delete the row to lock it out. Static files are free without a limit; the functions share 100,000 requests a day on the free plan, after that the counting pauses until midnight UTC and the game goes on.

## Credits

- [three.js](https://threejs.org) r187, MIT (see `vendor/LICENSE`)
- Sky, rock, ground and tree scans: [Poly Haven](https://polyhaven.com), CC0
- Rider base body and clothing: MakeHuman / MPFB assets, CC0
- Leaf, grass, bush, cliff, hillside and mountain textures, the two crag models and the first DAYMOV shirt label: generated for this project with Higgsfield
- Sock photos: DAYMOV
- Cars, board, helmet, signs, buildings, the map, sounds and all code were made for this project
