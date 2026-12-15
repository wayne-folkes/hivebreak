"""Hive Queen: slice 5b sector 4 boss (wave 20), the hive's ruler: a violet, crowned insect queen
with a banded egg sac, guarded by two great pearl wings. ~100 x 48 pixels.

Not recentred: the boss centre is the origin, and the parts sit where src/game/queen.ts's
QUEEN_PARTS puts their hit boxes: `wing_L` / `wing_R` centred at x -+32, z +4 (each ~34 x 28),
the body (`body`, with `head`, `crown`, `eye_L/R` and `abdomen` under it) at x 0, z -2.

Parts and pivots: `wing_L/R` hinge at the shoulders (x -+9, z 8) so the game can beat them;
`abdomen` hangs from (0, -6) so it can sway; `crown` pivots at its base; `sac` is the glowing eggs
showing through the abdomen."""
import common as C

PALETTE = {
    "hull": 0x7A3FC0,      # violet carapace
    "accent": 0xEAE0F5,    # pearl wings
    "accent2": 0xD98AAE,   # rose bands
    "dark": 0x2A1048,      # joints, wing veins, mandibles
    "glow": 0xFFD36A,      # the crown
    "glow2": 0xFF7AB8,     # eyes
    "glow3": 0xEAE0F5,     # eggs glowing in the sac
}

PREVIEW = {"size": 640}


def build():
    m = {k: C.material(k, v, emissive=k.startswith("glow")) for k, v in PALETTE.items()}
    root = C.new_root("hive_queen")

    # Thorax and a dark waist; the body is the core part, so everything on it hangs under it.
    thorax = C.icosphere(9.6, 6.0, 8.6, (0, 0, 3.0), subdiv=2)
    plate = C.icosphere(6.4, 2.0, 6.0, (0, -5.2, 3.6), subdiv=1)
    waist = C.icosphere(4.0, 3.6, 2.6, (0, 0, -5.4), subdiv=1)
    legs = []
    for s in (-1, 1):
        for i, (z, reach) in enumerate(((1.0, 13.0), (-2.6, 12.0))):
            legs.append(C.extrude_poly([(s * 7.0, z + 1.0), (s * reach, z - 2.0 - i), (s * (reach - 1.4), z - 3.4 - i), (s * 6.4, z - 0.6)], 1.2, y=-1.0))
    C.add_part(root, "body", [(thorax, m["hull"]), (plate, m["accent2"]), (waist, m["dark"])]
               + [(leg, m["dark"]) for leg in legs], (0, 0, 0))

    head = C.icosphere(5.6, 4.6, 4.8, (0, -1.6, 14.4), subdiv=1)
    mandibles = [C.extrude_poly([(s * 1.2, 11.4), (s * 4.2, 10.4), (s * 2.6, 8.4)], 1.2, y=-4.6) for s in (-1, 1)]
    C.add_part(root, "head", [(head, m["hull"])] + [(md, m["dark"]) for md in mandibles], (0, 0, 12.0))

    for s, side in ((-1, "L"), (1, "R")):
        eye = C.icosphere(1.8, 1.2, 1.4, (s * 2.4, -5.6, 15.2), subdiv=1)
        C.add_part(root, f"eye_{side}", [(eye, m["glow2"])], (s * 2.4, -5.6, 15.2))

    # The crown: five gold points on a band.
    band = C.box(9.0, 3.0, 1.6, (0, -1.0, 18.6))
    points = []
    for i, (x, h) in enumerate(((-4.0, 2.4), (-2.0, 3.4), (0.0, 4.4), (2.0, 3.4), (4.0, 2.4))):
        points.append(C.extrude_poly([(x - 0.9, 19.2), (x + 0.9, 19.2), (x, 19.2 + h)], 1.4, y=-1.0))
    C.add_part(root, "crown", [(band, m["glow"])] + [(p, m["glow"]) for p in points], (0, 0, 18.0))

    # The egg sac: banded segments tapering down, with eggs glowing through the bands.
    segs = []
    for i, (z, rx, rz) in enumerate(((-9.6, 7.4, 4.4), (-15.0, 6.6, 4.0), (-20.0, 5.0, 3.4), (-24.0, 2.8, 2.2))):
        segs.append((C.icosphere(rx, rx * 0.8, rz, (0, 0.4, z), subdiv=1), m["accent2"] if i % 2 == 0 else m["hull"]))
    C.add_part(root, "abdomen", segs, (0, 0, -6.0))
    eggs = [C.icosphere(1.5, 1.0, 1.9, (x, -5.0, z), subdiv=1) for x, z in ((-2.6, -10.6), (2.6, -10.6), (0.0, -15.6), (-2.2, -15.0), (2.2, -15.4))]
    C.add_part(root, "sac", [(e, m["glow3"]) for e in eggs], (0, -5.0, -13.0))

    # Wings: two pearl blades each, the upper one long, the lower shorter, with dark veins, hinged
    # at the shoulders. They fill the hit boxes x -+15..-+49, z -10..18.
    for s, side in ((-1, "L"), (1, "R")):
        upper = C.extrude_poly([(s * 8.0, 10.0), (s * 30.0, 19.0), (s * 47.0, 16.0), (s * 49.0, 9.0), (s * 30.0, 6.0), (s * 9.0, 6.0)], 0.9, y=2.0)
        lower = C.extrude_poly([(s * 8.0, 4.0), (s * 26.0, 1.0), (s * 42.0, -6.0), (s * 38.0, -10.0), (s * 22.0, -7.0), (s * 8.0, 0.0)], 0.9, y=2.6)
        veins = [
            C.extrude_poly([(s * 10.0, 8.4), (s * 46.0, 13.0), (s * 46.0, 12.0), (s * 10.0, 7.6)], 1.0, y=1.4),
            C.extrude_poly([(s * 12.0, 7.6), (s * 34.0, 17.0), (s * 34.4, 16.2), (s * 12.0, 7.0)], 1.0, y=1.4),
            C.extrude_poly([(s * 10.0, 2.4), (s * 39.0, -7.0), (s * 38.4, -7.6), (s * 10.0, 1.6)], 1.0, y=2.0),
        ]
        rim = C.extrude_poly([(s * 46.0, 16.4), (s * 49.4, 9.0), (s * 48.4, 8.6), (s * 45.2, 15.6)], 1.0, y=1.4)
        C.add_part(root, f"wing_{side}", [(upper, m["accent"]), (lower, m["accent"]), (rim, m["accent2"])]
                   + [(v, m["dark"]) for v in veins], (s * 9.0, 2.0, 8.0))

    return [root]
