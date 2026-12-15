"""Hive Wyrm: slice 5b rival boss (it may take the Hive Mind's wave 10 once the Mind is beaten):
a long, armoured hive worm of eight coils led by a horned, fanged head. Teal carapace with pale
bone bands and acid-green eyes.

Not recentred: the boss centre is the head. The parts match src/game/wyrm.ts's WYRM_PARTS: the
head (`head`, ~18 x 16, with `jaw_L/R` and `eye_L/R` under it) at the origin, and `coil_0` ..
`coil_7`, each ~12 x 12, which the game moves every frame to follow the head's trail. For the
preview they are laid out along a curve behind the head; each coil's origin is its own centre, so
the game only sets positions.

Parts and pivots: `jaw_L/R` hinge at the back of the jaw (x -+3, z -3) so the game can snap them;
each coil pivots at its centre."""
import math

import common as C

PALETTE = {
    "hull": 0x2E8A6A,      # teal carapace
    "accent": 0xD8E8B8,    # bone bands and horns
    "dark": 0x10302A,      # joints, fangs' shadow, spines
    "glow": 0x9CFF6A,      # acid eyes and the coils' vents
}

PREVIEW = {"size": 640}

COILS = 8
SPACING = 11.0


def coil_spot(i):
    """Where coil i sits in the preview: a lazy S curving away behind the head."""
    s = (i + 1) * SPACING
    return (-s * 0.95, 9.0 * math.sin(s / 14.0))


def build():
    m = {k: C.material(k, v, emissive=k.startswith("glow")) for k, v in PALETTE.items()}
    root = C.new_root("hive_wyrm")

    # The head: a heavy armoured skull with a bone crest and two swept horns.
    skull = C.icosphere(8.4, 6.4, 6.6, (0, 0, 0.6), subdiv=2)
    brow = C.icosphere(6.0, 2.2, 2.4, (0, -4.6, 3.4), subdiv=1)
    crest = C.extrude_poly([(-3.0, 5.6), (0.0, 9.4), (3.0, 5.6)], 1.6, y=-0.6)
    horns = [C.extrude_poly([(s * 4.6, 4.8), (s * 9.8, 9.0), (s * 9.0, 9.6), (s * 3.4, 6.4)], 1.4, y=-0.4) for s in (-1, 1)]
    plates = [C.box(1.0, 1.0, 5.0, (s * 7.6, -2.2, 0.0)) for s in (-1, 1)]
    C.add_part(root, "head", [(skull, m["hull"]), (brow, m["accent"]), (crest, m["accent"])]
               + [(h, m["accent"]) for h in horns] + [(p, m["dark"]) for p in plates], (0, 0, 0))

    for s, side in ((-1, "L"), (1, "R")):
        eye = C.icosphere(1.7, 1.0, 1.2, (s * 3.4, -5.8, 1.6), subdiv=1)
        C.add_part(root, f"eye_{side}", [(eye, m["glow"])], (s * 3.4, -5.8, 1.6))
        # A mandible and its fang, curving in under the head.
        jaw = C.extrude_poly([(s * 2.0, -3.0), (s * 6.4, -3.4), (s * 5.4, -7.8), (s * 2.6, -8.6), (s * 3.6, -5.6)], 1.6, y=-3.6)
        fang = C.extrude_poly([(s * 2.6, -8.0), (s * 3.8, -8.2), (s * 1.6, -10.4)], 1.0, y=-4.2)
        C.add_part(root, f"jaw_{side}", [(jaw, m["hull"]), (fang, m["accent"])], (s * 3.0, -3.6, -3.0))

    # The coils: round armoured segments, each with a bone band, a dark spine on top, a pair of
    # stubby legs and a glowing vent on its belly.
    for i in range(COILS):
        x, z = coil_spot(i)
        shrink = 1.0 - 0.04 * i
        r = 5.8 * shrink
        seg = C.icosphere(r, r * 0.8, r, (x, 0, z), subdiv=1)
        band = C.box(1.6, r * 1.7, r * 1.9, (x + 1.4, 0, z))
        spine = C.extrude_poly([(x - 1.6, z + r - 0.6), (x, z + r + 2.6), (x + 1.4, z + r - 0.6)], 1.2, y=-0.2)
        legs = [C.extrude_poly([(x + s * 1.8, z - r + 1.4), (x + s * 3.2, z - r - 1.8), (x + s * 2.2, z - r - 2.0), (x + s * 0.8, z - r + 1.0)], 1.0, y=-0.4)
                for s in (-1, 1)]
        vent = C.icosphere(1.4, 0.8, 1.0, (x, -r * 0.75, z - 1.2), subdiv=1)
        C.add_part(root, f"coil_{i}", [(seg, m["hull"]), (band, m["accent"]), (spine, m["dark"]), (vent, m["glow"])]
                   + [(leg, m["dark"]) for leg in legs], (x, 0, z))

    return [root]
