"""Stinger: slice 5a sector 4 alien, a violet wasp with a rose tail that curls down to a glowing
sting. It marks a line at the ship, then fires along it. ~15 x 13 pixels. Parts: `body` (thorax and
head), `wing_L/R` (pale blades hinged at the shoulders), `tail` (abdomen hinged under the body),
`tip` (the glowing sting), `eye_L/R`."""
import common as C

PALETTE = {
    "hull": 0x7A3FC0,      # violet carapace
    "accent": 0xE9B2D0,    # pale rose wings
    "accent2": 0xC0507E,   # rose tail bands
    "dark": 0x2A1048,
    "glow": 0xFF7AB8,      # sting
    "glow2": 0xFFE9F6,     # eyes
}


def build():
    m = {k: C.material(k, v, emissive=k.startswith("glow")) for k, v in PALETTE.items()}
    root = C.new_root("stinger")

    thorax = C.icosphere(4.4, 3.0, 3.2, (0, 0, 1.6))
    head = C.icosphere(2.6, 2.3, 2.2, (0, -1.6, 4.6))
    collar = C.box(5.6, 2.2, 1.0, (0, -1.2, 3.0))
    mandibles = [C.extrude_poly([(s * 0.6, 3.2), (s * 1.9, 3.0), (s * 1.3, 1.9)], 1.0, y=-3.2) for s in (-1, 1)]
    C.add_part(root, "body", [(thorax, m["hull"]), (head, m["hull"]), (collar, m["dark"])]
               + [(md, m["dark"]) for md in mandibles])

    for s, side in ((-1, "L"), (1, "R")):
        pivot = (s * 3.4, 0.6, 3.0)
        wing = C.extrude_poly([(s * 3.4, 3.0), (s * 7.6, 5.6), (s * 8.0, 3.4), (s * 4.0, 1.6)], 0.6, y=0.8)
        C.add_part(root, f"wing_{side}", [(wing, m["accent"])], pivot)
        eye = C.octa(0.9, 0.6, 0.8, (s * 1.2, -3.7, 5.0))
        C.add_part(root, f"eye_{side}", [(eye, m["glow2"])], (s * 1.2, -3.7, 5.0))

    # The abdomen: banded segments curling down and toward the camera.
    segs = []
    for i, (z, y, r) in enumerate(((-1.4, -0.4, 2.6), (-3.4, -1.0, 2.1), (-5.0, -1.8, 1.6))):
        segs.append((C.icosphere(r, r * 0.9, r * 0.85, (0, y, z)), m["accent2"] if i % 2 == 0 else m["hull"]))
    C.add_part(root, "tail", segs, (0, 0, -0.6))
    sting = C.loft([(-6.0, C.ngon(5, 1.0, 1.0))], tip_end=(0, 0, -8.6))
    C.move(sting, (0, -2.2, 0))
    C.add_part(root, "tip", [(sting, m["glow"])], (0, -2.2, -6.0))

    C.recentre(root)
    return [root]
