# Sunset Downhill

A photoreal longboard downhill run at golden hour, playable in the browser on phone and desktop.
Three kilometres from a backlit oak road, down to the open coast, into a sandstone canyon.

Plain ES modules and three.js, no build step. Serve this folder over HTTP and open it:

```bash
npx serve sunset-longboard
```

## Controls

| | Keyboard | Touch |
|---|---|---|
| Carve | `←` `→` or `A` `D` | drag left and right anywhere |
| Tuck, go faster | `↑` or `W` | happens by itself on straights |
| Slide, slow down | `Space` | hold SLIDE |
| Pause / restart | `Esc` / `R` | pause button |

A gamepad works too. The interface is Korean on Korean devices and English elsewhere.

## Scoring

Slides pay by the foot. Every car you pass within arm's reach raises the multiplier (up to 12x) until you touch the dirt or fall.
Finishing fast adds a time bonus. The best score stays in the browser.

## How it is put together

| File | What it does |
|---|---|
| `js/track.js` | the course: bends, grades, sections, arc length lookups |
| `js/terrain.js` `js/road.js` `js/ocean.js` | land, asphalt, sea |
| `js/foliage.js` `js/props.js` | grass, oaks, thickets, poles, signs, rocks |
| `js/rider.js` | pose table, two bone IK, cloth flutter |
| `js/sim.js` | physics, traffic, other riders, scoring, the demo pilot |
| `js/env.js` `js/post.js` | sun, cascaded shadows, haze, bloom, light shafts, motion blur, film grade |
| `js/main.js` | loading, chase camera, menus, adaptive resolution |

`?q=0`, `?q=1`, `?q=2` force low, medium or high graphics. `?test` stops the main loop and exposes `window.app` for screenshots.

## Brand

The rider wears DAYMOV on the back of the shirt, on the neck label and on the helmet; those live in the textures of `assets/models/rider.glb`.
The finish banner reads the name from `BRAND` in `js/util.js`.

## Credits

- [three.js](https://threejs.org) r187, MIT (see `vendor/LICENSE`)
- Sky, rock, ground and tree scans: [Poly Haven](https://polyhaven.com), CC0
- Rider base body and clothing: MakeHuman / MPFB assets, CC0
- Leaf, grass, bush, cliff, hillside and mountain textures, the two crag models and the DAYMOV shirt print and label: generated for this project with Higgsfield
- Cars, board, helmet, signs, sounds and all code were made for this project
