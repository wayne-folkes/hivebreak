"""Siege: slice 5a ship, a broad armoured gunship built round one heavy cannon, whose bolts hit
twice as hard and tunnel through bunkers. ~21 x 20 pixels. The Breaker's rig (`hull`, `wing_L/R`
as armour sponsons, `tip_L/R`, `cockpit`, `flame_L/R`) plus `muzzle` (the cannon's glowing bore,
pivot at its centre)."""
import common as C

PALETTE = {
    "hull": 0xB8BCD8,      # steel
    "accent": 0xCD6037,    # burnt orange armour
    "accent2": 0xFFE164,   # hazard stripes
    "dark": 0x181226,
    "glow": 0xFF8A45,      # muzzle, cockpit
    "glow2": 0xFFD36A,     # engine flames
}


def build():
    m = {k: C.material(k, v, emissive=k.startswith("glow")) for k, v in PALETTE.items()}
    root = C.new_root("siege")

    # A wide, low armoured body, chamfered at the front corners.
    body = C.extrude_poly([(-5.0, -6.0), (5.0, -6.0), (6.0, -3.5), (6.0, 1.5), (4.0, 3.5), (-4.0, 3.5),
                           (-6.0, 1.5), (-6.0, -3.5)], 5.0, bevel=0.5)
    # The heavy cannon: a thick barrel with a breech block and a muzzle collar.
    barrel = C.loft([(2.0, C.ngon(8, 1.9, 1.9)), (10.0, C.ngon(8, 1.6, 1.6))], mapf=lambda a, b, w: (a, b, w))
    breech = C.box(5.0, 4.4, 2.6, (0, -0.4, 2.6))
    collar = C.loft([(8.6, C.ngon(8, 2.3, 2.3)), (10.4, C.ngon(8, 2.3, 2.3))], mapf=lambda a, b, w: (a, b, w))
    pieces = [(body, m["hull"]), (barrel, m["hull"]), (breech, m["accent"]), (collar, m["dark"])]
    for s in (-1, 1):
        pieces.append((C.box(3.0, 2.8, 1.6, (s * 3.2, 0, -6.6)), m["dark"]))
        # Hazard stripes on the breech.
        pieces.append((C.box(0.8, 0.6, 2.2, (s * 1.4, -2.75, 2.6)), m["accent2"]))
    C.add_part(root, "hull", pieces)

    for s, side in ((-1, "L"), (1, "R")):
        pivot = (s * 6.0, 0, -2.0)
        sponson = C.extrude_poly([(s * 6.0, 1.0), (s * 9.6, -0.6), (s * 9.6, -5.6), (s * 6.0, -6.4)], 4.0, bevel=0.4)
        C.add_part(root, f"wing_{side}", [(sponson, m["accent"])], pivot)
        tip = C.box(1.4, 3.0, 3.6, (s * 10.2, 0, -3.0))
        C.add_part(root, f"tip_{side}", [(tip, m["dark"])], pivot)
        fx = s * 3.2
        flame = C.loft([(-7.4, C.ngon(5, 1.4, 1.4))], tip_end=(0, 0, -10.0))
        C.move(flame, (fx, 0, 0))
        C.add_part(root, f"flame_{side}", [(flame, m["glow2"])], (fx, 0, -7.4))

    muzzle = C.octa(1.3, 1.0, 1.3, (0, 0, 10.6))
    C.add_part(root, "muzzle", [(muzzle, m["glow"])], (0, 0, 10.6))
    cockpit = C.icosphere(1.6, 1.2, 1.4, (0, -2.6, -1.4))
    C.add_part(root, "cockpit", [(cockpit, m["glow"])], (0, -2.6, -1.4))

    C.recentre(root)
    return [root]
