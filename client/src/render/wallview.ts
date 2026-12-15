import { Group, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import type { Scene } from 'three';
import { FIELD_HEIGHT, FIELD_WIDTH } from '../game/playfield';
import { SHIP_Y } from '../game/player';
import type { ResinWall } from '../game/types';
import { WALL_REACH, WALL_WARN_SECONDS } from '../game/walls';

// Sector 4's resin walls. While a wall is marked, its side of the ship's row shows a blinking
// amber edge with chevrons pointing in, so you see where it will grow. Grown, it is a slab of
// amber resin from the field's edge to its reach, with a bright inner lip, a darker honeycomb of
// cells across it and blobs oozing up along its top. One set of meshes per side (the sim has at most one
// wall a side).

/** The band of the field a wall covers: from the bottom edge up to just above the ship. */
export const WALL_BOTTOM = -FIELD_HEIGHT / 2;
export const WALL_TOP = SHIP_Y + 20;
const BODY = 0xd9973a;
const DARK = 0x6e4216;
const LIP = 0xf5c542;
/** Honeycomb cells across a full wall: columns (from the field's edge) by rows. */
const CELL_COLS = 4;
const CELL_ROWS = 5;
const CHEVRONS = 3;

/** How a wall's warning blinks: on for most of each beat, faster as it nears growing. */
export function wallWarnOn(timeLeft: number, time: number): boolean {
  const u = Math.min(1, Math.max(0, 1 - timeLeft / WALL_WARN_SECONDS));
  return (time * (3 + 9 * u)) % 1 < 0.6;
}

interface Side {
  group: Group;
  body: Mesh;
  lip: Mesh;
  cells: Mesh[];
  drips: Mesh[];
  edge: Mesh;
  chevrons: Mesh[];
}

export class WallView {
  private readonly sides: Record<-1 | 1, Side>;

  constructor(scene: Scene) {
    const plane = new PlaneGeometry(1, 1);
    const mat = (color: number) => new MeshBasicMaterial({ color });
    const make = (): Side => {
      const group = new Group();
      const body = new Mesh(plane, mat(BODY));
      body.position.z = 1;
      const lip = new Mesh(plane, mat(LIP));
      lip.position.z = 1.1;
      const darkMat = mat(DARK);
      const cells = Array.from({ length: CELL_COLS * CELL_ROWS }, () => {
        const c = new Mesh(plane, darkMat);
        c.position.z = 1.05;
        return c;
      });
      const drips = Array.from({ length: 3 }, () => {
        const d = new Mesh(plane, mat(BODY));
        d.position.z = 1;
        return d;
      });
      const edge = new Mesh(plane, mat(LIP));
      edge.position.z = 1.2;
      const chevrons = Array.from({ length: CHEVRONS }, () => {
        const c = new Mesh(plane, mat(LIP));
        c.position.z = 1.2;
        c.rotation.z = Math.PI / 4;
        return c;
      });
      group.add(body, lip, ...cells, ...drips, edge, ...chevrons);
      group.visible = false;
      scene.add(group);
      return { group, body, lip, cells, drips, edge, chevrons };
    };
    this.sides = { [-1]: make(), [1]: make() } as Record<-1 | 1, Side>;
  }

  /** Draws the walls as they are now (any side without one is hidden). `time` runs the blinking. */
  update(walls: readonly ResinWall[], time: number): void {
    let left: ResinWall | null = null;
    let right: ResinWall | null = null;
    for (const w of walls) {
      if (w.side < 0) left = w;
      else right = w;
    }
    this.drawSide(-1, left, time);
    this.drawSide(1, right, time);
  }

  private drawSide(side: -1 | 1, wall: ResinWall | null, time: number): void {
    const s = this.sides[side];
    if (!wall) {
      s.group.visible = false;
      return;
    }
    s.group.visible = true;
    const edgeX = (side * FIELD_WIDTH) / 2;
    const height = WALL_TOP - WALL_BOTTOM;
    const midY = (WALL_TOP + WALL_BOTTOM) / 2;
    const warning = wall.state === 'warn';
    const on = warning && wallWarnOn(wall.timeLeft, time);
    s.edge.visible = on;
    for (const c of s.chevrons) c.visible = on;
    if (warning) {
      s.edge.position.set(edgeX - side * 1, midY, 1.2);
      s.edge.scale.set(2, height, 1);
      s.chevrons.forEach((c, i) => {
        c.position.set(edgeX - side * (6 + i * 7), SHIP_Y + 2, 1.2);
        c.scale.set(3, 3, 1);
      });
    }
    const width = wall.width;
    const grown = width > 0.5;
    s.body.visible = s.lip.visible = grown;
    for (const c of s.cells) c.visible = false;
    for (const d of s.drips) d.visible = grown;
    if (!grown) return;
    const inner = edgeX - side * width;
    s.body.position.set((edgeX + inner) / 2, midY, 1);
    s.body.scale.set(width, height, 1);
    s.lip.position.set(inner + side * 1, midY, 1.1);
    s.lip.scale.set(2, height, 1);
    // The honeycomb: cells at fixed places from the field's edge, shown where the wall reaches.
    const cellW = WALL_REACH / CELL_COLS;
    const cellH = height / CELL_ROWS;
    for (let col = 0; col < CELL_COLS; col++) {
      const from = col * cellW + 2;
      if (from + cellW - 3 > width) continue;
      for (let row = 0; row < CELL_ROWS; row++) {
        const c = s.cells[col * CELL_ROWS + row];
        const stagger = col % 2 === 0 ? 0 : cellH / 2;
        const y = WALL_BOTTOM + row * cellH + cellH / 2 + stagger;
        if (y + cellH / 2 - 2 > WALL_TOP) continue;
        c.visible = true;
        c.position.set(edgeX - side * (from + (cellW - 3) / 2), y, 1.05);
        c.scale.set(cellW - 3, cellH - 3, 1);
      }
    }
    // Blobs ooze up along the top edge, slowly swelling and settling.
    s.drips.forEach((d, i) => {
      const along = ((i + 1) / 4) * width;
      const len = 2 + 2 * (0.5 + 0.5 * Math.sin(time * 1.3 + i * 2.1 + side));
      d.position.set(edgeX - side * along, WALL_TOP + len / 2, 1);
      d.scale.set(2, len, 1);
    });
  }

  clear(): void {
    this.sides[-1].group.visible = false;
    this.sides[1].group.visible = false;
  }
}
