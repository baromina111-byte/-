# Sunset Downhill

A photoreal longboard game at golden hour, playable in the browser on phone and desktop.

- **Downhill run:** three kilometres from a backlit oak road, down to the open coast, into a sandstone canyon, with ramps to fly off and barriers to hop.
- **Open world:** the same hill without a course. A 6.2 km loop road, three dirt trails, the DAYMOV plaza, a beach, a lighthouse and wind turbines; 30 hidden pairs of socks and four challenges with medals.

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
| Pause / restart, back to the last safe spot | `Esc` / `R` | pause button |

A gamepad works too. The interface is Korean on Korean devices and English elsewhere.

## Scoring

Slides pay by the foot. Spins, grabs, long airs, hopped barriers and jumped cars pay by the trick and fill the boost bar.
Every car you pass within arm's reach and every good trick raises the multiplier (up to 12x) until you touch the dirt or fall.
Finishing the run fast adds a time bonus. The best score, collected socks and medals stay in the browser.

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
| `js/landmarks.js` | plaza, shop, ramps, lighthouse, turbines, balloons, beach |
| `js/meadow.js` `js/dust.js` | grass and trees that follow a rider off the road, dust under the wheels |
| `js/env.js` `js/post.js` | sun, cascaded shadows, haze, bloom, light shafts, motion blur, film grade |
| `js/hud.js` | texts, meters, small and big map |
| `js/main.js` | loading, chase camera, menus, adaptive resolution |

`?q=0`, `?q=1`, `?q=2` force low, medium or high graphics. `?test` stops the main loop and exposes `window.app` for screenshots.

`assets/tex/map.webp` was drawn from `terrain.height()` over the area `MAP` in `js/places.js`; it has to be drawn again when roads, trails or the land change.

## Brand

The rider wears DAYMOV with a pair of socks on the back of the shirt, on the neck label and on the helmet; those live in the textures of `assets/models/rider.glb`. The socks on the feet are part of `js/rider.js`.
Billboards, the shop and the collectibles use `assets/tex/socks.webp`. They and the finish banner read the name from `BRAND` in `js/util.js`.

## Credits

- [three.js](https://threejs.org) r187, MIT (see `vendor/LICENSE`)
- Sky, rock, ground and tree scans: [Poly Haven](https://polyhaven.com), CC0
- Rider base body and clothing: MakeHuman / MPFB assets, CC0
- Leaf, grass, bush, cliff, hillside and mountain textures, the two crag models and the first DAYMOV shirt print and label: generated for this project with Higgsfield
- Cars, board, helmet, signs, buildings, the sock drawing, the map, sounds and all code were made for this project
