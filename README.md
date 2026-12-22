# Hivebreak

[![CI](https://github.com/wayne-folkes/hivebreak/actions/workflows/ci.yml/badge.svg)](https://github.com/wayne-folkes/hivebreak/actions/workflows/ci.yml)

A comic-book fixed shooter in your browser. Break the alien hive one wave at a time, and pick an
upgrade after each wave, so every run builds differently. Ships and aliens are real 3D models,
scripted in Blender and cel-shaded with bold ink outlines and halftone skies. Prefer it retro?
Settings → Graphics switches to crisp pixel art, even mid-run. TypeScript + Vite + Three.js, no
backend.

<img src="docs/screenshot.png" alt="Hivebreak: a cel-shaded formation of Wardens, Splitters, Drones and a Diver above the player's ship, with a comic starburst, a falling power-up and shots in flight" width="360">

**Play it at [hivebreak.folkes.dev](https://hivebreak.folkes.dev)**, or run it yourself below.

## How it plays

A run is twenty waves in four sectors, each ending in a boss: the Brood Mother, the Hive Mind, the
Hive Heart and the Hive Queen, whose wings shield her until she splits into a mirror court. Beat the
Hive Mind once and a rival can turn up: on some runs the Hive Wyrm, a diving segmented worm, takes its
place. Sector 3, the heart of the hive, brings armoured aliens, Warpers that
blink away when hit, Menders that heal their neighbours, drifting mines and acid rain. Sector 4, the
Queen's court, brings Eggs that hatch into diving Divers, Stingers that mark a line at your ship and
then fire a fast bolt down it, resin walls that close in on your row, and a fresh row of reinforcements
once the formation is down to half. Win once and Boss Rush opens:
all five bosses back to back against the clock, on its own records table. Clear a wave and you pick one of
three upgrades, which stack for the rest of the run, and a Special you chose at the start fills up
as you kill. Milestones unlock more ships, Specials and upgrades. Each hit in a row raises your combo, up to x8; a shot that misses resets it.
Lose your last life, or let the formation reach your row, and the run ends. Your top 10 runs are kept
in the browser.

## Controls

Keyboard, gamepad and touch all work, and you can switch between them mid-run.

| Action | Keyboard | Gamepad (Xbox / PlayStation) | Touch |
|---|---|---|---|
| Move | ← → or A / D | Left stick or d-pad | Drag anywhere in the lower half; the ship moves by your thumb's offset |
| Fire (hold to auto-fire) | Space, Z or ↑ | A / Cross or RT | Automatic while a thumb is down |
| Pause | Esc or P | Start | ⏸ in the corner |
| Mute | M | | 🔊 in the HUD |
| Menus and upgrade picks | Arrows and Enter | D-pad or stick, A | Tap |

The controller rumbles when you're hit.

## Run it

```bash
cd client
npm install
npm run dev
```

`npm test` runs the unit tests (simulation, waves, upgrades, scoring, input, rendering maths, sound
recipes, the music sequencer, and whole runs played by a bot). `npm run build` type-checks and builds to `client/dist`.

`npm run models` rebuilds the ship and alien models from the Blender scripts (needs Blender 4.5 LTS or
5.x on your PATH). The exported `.glb` files are committed, so you only need Blender to change a model.

### In a terminal

The same game also runs in a terminal, drawn with half-block characters (no sound):

```bash
cd client
npm install
npm run cli
```

It needs a window of at least 62×42 characters, and is wider with side panels from 108 columns.
Terminals with the kitty keyboard protocol (Ghostty, kitty, WezTerm, iTerm2, Alacritty) report key
releases, so movement is exact; in others (Apple's Terminal) movement follows key repeat, which
feels better with a short "Delay until repeat" in the keyboard settings. F turns on auto-fire.
Progress and records are saved to `~/.hivebreak/save.json`; Backup on the title moves unlocks
between the browser and the terminal with the same codes. `npm run cli -- --help` lists the
options.

## Layout

- `client/src/game/`: game logic, free of rendering and the DOM, unit-tested with Vitest. `run.ts`
  is the entry point (`createRun`, `stepRun`, `pickUpgrade`); `types.ts` holds the shared shapes.
  Input (`controls.ts`, `input.ts`, `gamepad.ts`, `touch.ts`) and synthesized sound (`audio.ts`)
  live here too.
- `client/src/music/`: the soundtrack, synthesized live: a small sequencer on Web Audio
  (`music.ts`), the song format (`song.ts`, `pattern.ts`) and the songs as data (`tracks/`). In dev,
  `/music.html` auditions the tracks and stingers.
- `client/src/render/`: the Three.js renderer: models, effects, starfield, and the two art styles
  (the cel sky and ink pass in `cel.ts`, the pixel art's palette pass in `post.ts`).
- `client/src/ui/`: menus, HUD and wave banner, as plain DOM, styled by `style.css`, with
  the comic look on top in `cel.css`.
- `client/cli/`: the terminal version: the same simulation, drawn into a cell grid (`frame.ts`,
  `draw.ts`), read from raw key input (`keys.ts`), with text menus (`menus.ts`) and the loop in
  `main.ts`. `npm run build:cli` bundles it into `client/dist-cli/hivebreak.mjs`.
- `client/src/main.ts` and `client/src/app/`: the game loop, screen flow and the music director
  (`director.ts`), which picks the track and its layers from the run.
- `art/blender/`: Blender Python scripts for the models; `art/previews/` has a render of each.
- `client/public/models/`: the exported `.glb` models.
- `client/design/`: sources for the favicon and the link-preview image; `render.sh` regenerates the
  PNGs in `client/public/` with headless Chrome, and `ship-icons.sh` the cel-shaded ship icons.
- `docs/`: requirements and the slice plans.

## Licence

[MIT](LICENSE)
