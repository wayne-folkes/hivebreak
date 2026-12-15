"""Egg: slice 5a sector 4 alien, a pearl ovoid with rose-gold ribs, held in a dark resin cup. It
hatches into a Diver, cracking first. ~12 x 15 pixels. Parts: `shell` (pearl, ribs), `crack`
(glow zigzag on the front, shown as it is about to hatch), `cup` (dark resin cradle under it)."""
import common as C

PALETTE = {
    "hull": 0xEAE0F5,      # pearl shell
    "accent": 0xD98AAE,    # rose-gold ribs
    "dark": 0x3A1F4A,      # resin cup
    "glow": 0xFFD36A,      # the light inside, through the crack
}


def build():
    m = {k: C.material(k, v, emissive=k.startswith("glow")) for k, v in PALETTE.items()}
    root = C.new_root("egg")

    to_xyz = lambda a, b, w: (a, b, w)  # rings stacked up Z
    # An ovoid: wider low, a rounded point on top.
    shell = C.loft([(-6.0, C.ngon(10, 3.2, 2.6)), (-4.0, C.ngon(10, 5.0, 4.0)), (-1.0, C.ngon(10, 5.6, 4.4)),
                    (2.5, C.ngon(10, 4.8, 3.8)), (5.0, C.ngon(10, 3.0, 2.4))],
                   tip_end=(0, 0, 7.0), tip_start=(0, 0, -6.6), mapf=to_xyz)
    ribs = []
    for x in (-2.6, 0.0, 2.6):
        # Thin raised ribs over the front of the shell, following its curve.
        rib = C.loft([(-4.6, [(x - 0.45, -4.3), (x + 0.45, -4.3), (x + 0.45, -3.4), (x - 0.45, -3.4)]),
                      (-0.8, [(x - 0.5, -4.75), (x + 0.5, -4.75), (x + 0.5, -3.8), (x - 0.5, -3.8)]),
                      (3.2, [(x - 0.4, -3.95), (x + 0.4, -3.95), (x + 0.4, -3.1), (x - 0.4, -3.1)])],
                     mapf=to_xyz)
        if x != 0.0:
            C.move(rib, (-0.6 * (x / abs(x)) * 0.0, 0.25 * abs(x) / 2.6, 0))
        ribs.append(rib)
    C.add_part(root, "shell", [(shell, m["hull"])] + [(r, m["accent"]) for r in ribs])

    crack = C.extrude_poly([(-3.2, 1.6), (-1.6, 0.4), (-0.6, 1.8), (0.8, 0.2), (1.8, 1.6), (3.2, 0.6),
                            (3.2, 0.0), (1.8, 0.9), (0.8, -0.6), (-0.6, 1.0), (-1.6, -0.4), (-3.2, 0.9)],
                           0.6, y=-4.85)
    C.add_part(root, "crack", [(crack, m["glow"])], (0, -4.85, 0.7))

    cup = C.loft([(-7.6, C.ngon(10, 4.2, 3.4)), (-5.6, C.ngon(10, 5.6, 4.5)), (-4.4, C.ngon(10, 5.2, 4.2))],
                 tip_start=(0, 0, -8.2), mapf=to_xyz)
    C.add_part(root, "cup", [(cup, m["dark"])], (0, 0, -6.0))

    C.recentre(root)
    return [root]
