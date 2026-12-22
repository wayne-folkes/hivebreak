# Slice 6 plan: the cel-shaded look

Started on 2026-12-15.

Goal: a second art style, cel-shaded, that becomes the default look. It draws the same models at
the screen's full resolution with bold ink outlines, two-tone hard shading, halftone skies and
comic starbursts. The pixel-art look stays, one setting away. The game itself does not change:
this slice is rendering, settings and CSS only.

Decided with you on 2026-12-15:
- **Direction: cel-shaded**, picked from four concepts rendered from the game (neon, low-poly,
  cel, painterly), which were built on the local `visual-concepts` branch.
- **An additional style, and the default.** New players see cel. Settings has a Graphics switch
  between Cel-shaded and Pixel art, saved with the other settings. It applies at once, mid-run too.
- **A fresh branch from main**, carrying over only the cel parts of the concept.

It ships as **five releases**:

- **6a, the look:** the art-style setting and live switch; the full-resolution cel renderer (two-
  step toon ramp, heavier ink outlines, a halftone ink pass); a halftone sky with posterised clouds
  in each sector's colours, fading between sectors like the pixel nebulae; inked bunkers that
  crack cleanly as they are eaten; starbursts on kills and boss hits.
- **6a.1, a bolder look:** brighter, flatter skies with clean halftone fringes; a toon ramp that puts
  a real shadow side on every model; heavier ink outlines, round the shots too; no second halftone
  over the sky.
- **6a.2, comic menus and HUD:** cream paper cards with ink borders, Bangers lettering, caption-box
  prompts, sound-effect wave banners and cel ship icons.
- **6a.3, boss effects:** boss-coloured bursts and sound-effect lettering when a boss part breaks; a
  boss's death ends in one big blast with focus lines and a KA-BOOM!, and the next card waits for
  it; speed lines on the Wyrm's dives.
- **6b, polish:** outline weight tuned per model, and a phone performance pass (dropping the
  multisampling or the pixel ratio when frames run slow).

Not in this slice: the other concept styles; new models.

## Done means

- 6a: a first visit renders cel; Settings switches between Cel-shaded and Pixel art at once,
  including mid-run with no lost state, and the choice survives a reload; the pixel-art look is
  unchanged; each sector has its own cel sky; bunkers read as inked shapes and still show damage
  cell by cell.
- 6a.2: every menu and the HUD match the look, and still fit a 320px-wide phone.
- 6a.3: boss hits and kills read as comic panels, and a boss's death is seen before the next card.
- 6b: cel holds a steady frame rate on a mid-range phone.
- Both: tests, typecheck and build pass; CI is green.

## How it works

- `render/artstyle.ts`: the `ArtStyle` type (`'cel' | 'pixel'`), the default (`'cel'`), and loading
  and saving it under the settings key. A dev-only `?style=pixel|cel` overrides it for screenshots.
- `GameView` takes the style when it is built. The pixel art draws at 180×320 with the palette
  pass, as now. Cel draws at the fitted size × device pixel ratio with antialiasing, through an
  effect composer: the starfield and the field into one multisampled target, then the halftone ink
  pass, then the output pass.
- Switching style rebuilds the view in place: a new `GameView` loads (the models come from the
  browser cache), takes over the run's state with `reset` and `stepped`, and the old one releases
  its WebGL context. Effects already in flight are dropped; nothing in the run changes.
- Models: cel swaps the three-step toon ramp for a two-step one, split toward the light so the side
  we see has both tones, lifts saturation a little and thickens the ink outline; glowing parts stay
  unlit and unoutlined, except the shots, which are inked so they show on the brighter skies.
- Sky: one shader plane in the starfield's scene replaces the flat sky and pixel nebulae. Each
  sector has a cel palette (sky, cloud shadow, cloud light); the starfield's sector blend and the
  slow/freeze tint drive its uniforms. It writes zero alpha, which tells the ink pass to leave it flat.
- Bunkers: the mask is uploaded with a one-cell border and sampled smoothly; a threshold gives a
  clean edge, a band around it gives the ink line, and a sample above and below gives the light
  top and dark underside.
- Menus and HUD: `src/cel.css`, loaded after `style.css` and all under `[data-art='cel']` (set on the
  page's root element with the style), so it switches with the canvas and the pixel art's CSS is
  untouched. The ship icons are drawn from the game's models by `client/design/ship-icons.sh`.
- Boss effects: `render/comic.ts` (lettering, focus lines, speed lines) and a second, rimmed set of
  starbursts in `cel.ts`. `Effects` reports each burst of a boss's death as it goes off, so the
  comic bursts keep its timing. `main.ts` holds the upgrade or result card until the blast has
  played (`BOSS_FINALE`), in both styles; only the phase clock runs meanwhile.
