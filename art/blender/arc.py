"""Arc: slice 5a ship, a slim electric-blue fighter with two tesla coils forward of its wings, so
every hit sparks on. ~19 x 21 pixels. The Breaker's rig (`hull`, `wing_L/R`, `tip_L/R`, `cockpit`,
`flame_L/R`) plus `coil_L/R` (glowing spheres at the prong tips, pivots at their centres)."""
import common as C

PALETTE = {
    "hull": 0xD3F1FF,      # pale ice
    "accent": 0x2D7FD9,    # electric blue
    "accent2": 0xFFE164,   # spark-yellow fins
    "dark": 0x1B3A4B,
    "glow": 0xFFF27A,      # coils, cockpit
    "glow2": 0x9DFAFD,     # engine flames
}


def hexa(hw, d):
    return [(0, -d), (hw, -0.45 * d), (hw, 0.45 * d), (0, d), (-hw, 0.45 * d), (-hw, -0.45 * d)]


def build():
    m = {k: C.material(k, v, emissive=k.startswith("glow")) for k, v in PALETTE.items()}
    root = C.new_root("arc")

    body = C.loft([(-5.5, hexa(2.8, 2.2)), (2.0, hexa(2.6, 2.4)), (7.5, hexa(1.0, 1.0))], tip_end=(0, 0, 10.5))
    pieces = [(body, m["hull"])]
    # A dark conductor spine down the nose.
    pieces.append((C.box(1.0, 1.0, 9.0, (0, -2.0, 2.2)), m["dark"]))
    for s in (-1, 1):
        pieces.append((C.box(2.2, 2.2, 1.4, (s * 2.4, 0, -6.2)), m["dark"]))
        # Prongs that carry the coils forward.
        pieces.append((C.box(1.2, 1.4, 8.0, (s * 6.2, 0, 1.0)), m["accent"]))
        pieces.append((C.box(1.8, 1.8, 1.0, (s * 6.2, 0, -2.0)), m["dark"]))
    C.add_part(root, "hull", pieces)

    for s, side in ((-1, "L"), (1, "R")):
        pivot = (s * 2.8, 0, -3.5)
        wing = C.extrude_poly([(s * 2.6, 1.0), (s * 7.0, -2.0), (s * 7.0, -5.0), (s * 2.6, -5.0)], 1.8, bevel=0.3)
        C.add_part(root, f"wing_{side}", [(wing, m["accent"])], pivot)
        tip = C.extrude_poly([(s * 7.0, -1.8), (s * 9.2, -3.6), (s * 9.2, -6.6), (s * 7.0, -5.4)], 1.4, bevel=0.2)
        C.add_part(root, f"tip_{side}", [(tip, m["accent2"])], pivot)
        coil = C.icosphere(1.5, 1.5, 1.5, (s * 6.2, 0, 5.8))
        C.add_part(root, f"coil_{side}", [(coil, m["glow"])], (s * 6.2, 0, 5.8))
        fx = s * 2.4
        flame = C.loft([(-7.0, C.ngon(5, 1.1, 1.1))], tip_end=(0, 0, -10.0))
        C.move(flame, (fx, 0, 0))
        C.add_part(root, f"flame_{side}", [(flame, m["glow2"])], (fx, 0, -7.0))

    cockpit = C.icosphere(1.4, 1.3, 2.4, (0, -2.0, 2.4))
    C.add_part(root, "cockpit", [(cockpit, m["glow"])], (0, -2.0, 2.4))

    C.recentre(root)
    return [root]
