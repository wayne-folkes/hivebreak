import { CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Shape, ShapeGeometry } from 'three';
import type { Scene } from 'three';
import { FIELD_WIDTH } from '../game/playfield';
import { snapOut } from './cel';

// The cel look's boss effects, on top of the starbursts in cel.ts: sound-effect lettering, the lines
// that radiate from a boss's last blast, and the speed lines a diving Wyrm leaves behind it.

const INK = 0x140b1e;
const CREAM = 0xfff7d6;

const flat = (color: number, depthTest = false): MeshBasicMaterial =>
  new MeshBasicMaterial({ color, transparent: true, depthTest, depthWrite: false, side: DoubleSide });

// Lettering -----------------------------------------------------------------------------------

/** What a boss part says as it breaks, in turn, and what the boss says as it goes. */
export const PART_WORDS = ['KRAK!', 'POW!', 'BAM!'] as const;
export const KILL_WORD = 'KA-BOOM!';

const LETTER_PX = 128;
const FONT = `${LETTER_PX}px Bangers, 'Comic Sans MS', sans-serif`;

/** Where to centre a word `width` wide so that it stays on the field. */
export function wordX(x: number, width: number): number {
  const room = Math.max(0, (FIELD_WIDTH - width) / 2 - 3);
  return Math.max(-room, Math.min(room, x));
}

interface Word {
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  /** Width over height. */
  aspect: number;
  age: number;
  life: number;
  height: number;
}

/** Sound effects in the menus' lettering, inked, popping in at a tilt and snapping away. */
export class SoundWords {
  private readonly words = new Map<string, Word>();
  private next = 0;

  /** Loads the lettering's font (the menus' own), then draws each word once. */
  async load(scene: Scene): Promise<void> {
    // Offline or blocked, the fallback font will do.
    await document.fonts.load(FONT).catch(() => undefined);
    for (const text of PART_WORDS) this.words.set(text, this.draw(scene, text, '#fffdf6'));
    this.words.set(KILL_WORD, this.draw(scene, KILL_WORD, '#ff5fcf'));
  }

  private draw(scene: Scene, text: string, fill: string): Word {
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d')!;
    g.font = FONT;
    canvas.width = Math.ceil(g.measureText(text).width) + 60;
    canvas.height = LETTER_PX + 40;
    // Resizing a canvas resets its state.
    g.font = FONT;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 22;
    g.strokeStyle = g.fillStyle = '#140b1e';
    const x = canvas.width / 2 - 4;
    const y = canvas.height / 2;
    // The hard shadow, the ink line, then the letters.
    g.strokeText(text, x + 9, y + 9);
    g.strokeText(text, x, y);
    g.fillStyle = fill;
    g.fillText(text, x, y);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const mesh = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false }));
    mesh.renderOrder = 40;
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, aspect: canvas.width / canvas.height, age: 0, life: 1, height: 1 };
  }

  /** The next of the part words, `height` world units tall, centred near (x, y). */
  part(x: number, y: number, height: number, life: number): void {
    this.say(PART_WORDS[this.next], x, y, height, life);
    this.next = (this.next + 1) % PART_WORDS.length;
  }

  say(text: string, x: number, y: number, height: number, life: number): void {
    const w = this.words.get(text);
    if (!w) return;
    w.mesh.position.set(wordX(x, height * w.aspect), y, 9);
    w.mesh.rotation.z = 0.12;
    w.mesh.scale.setScalar(0.001);
    w.mesh.visible = true;
    Object.assign(w, { age: 0, life, height });
  }

  update(dt: number): void {
    for (const w of this.words.values()) {
      if (!w.mesh.visible) continue;
      w.age += dt;
      const u = w.age / w.life;
      if (u >= 1) {
        w.mesh.visible = false;
        continue;
      }
      // Slams in a little too big, then settles.
      const size = w.height * (u < 0.12 ? (u / 0.12) * 1.25 : 1 + 0.25 * Math.max(0, 1 - (u - 0.12) / 0.1));
      w.mesh.scale.set(size * w.aspect * snapOut(u), size * snapOut(u), 1);
    }
  }

  clear(): void {
    for (const w of this.words.values()) w.mesh.visible = false;
  }
}

// Focus lines ---------------------------------------------------------------------------------

const FOCUS_LINES = 30;
const FOCUS_SECONDS = 0.7;

/** Cream wedges pointing in at a blast from all round it, out past the edges of the field. */
export class FocusLines {
  private readonly mesh: Mesh<ShapeGeometry, MeshBasicMaterial>;
  private age = FOCUS_SECONDS;

  constructor(scene: Scene) {
    const wedges = Array.from({ length: FOCUS_LINES }, (_, i) => {
      // Uneven on purpose, from a fixed pattern: angle, half-width and how far in the tip reaches.
      const a = ((i + ((i * 7) % 5) * 0.12) / FOCUS_LINES) * Math.PI * 2;
      const half = 0.012 + ((i * 11) % 7) * 0.004;
      const tip = 72 + ((i * 13) % 6) * 9;
      const wedge = new Shape();
      wedge.moveTo(Math.cos(a) * tip, Math.sin(a) * tip);
      wedge.lineTo(Math.cos(a - half) * 420, Math.sin(a - half) * 420);
      wedge.lineTo(Math.cos(a + half) * 420, Math.sin(a + half) * 420);
      return wedge;
    });
    this.mesh = new Mesh(new ShapeGeometry(wedges), flat(CREAM));
    this.mesh.renderOrder = 19;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  start(x: number, y: number): void {
    this.mesh.position.set(x, y, 7);
    this.age = 0;
    this.mesh.visible = true;
  }

  update(dt: number): void {
    if (!this.mesh.visible) return;
    this.age += dt;
    const u = this.age / FOCUS_SECONDS;
    this.mesh.visible = u < 1;
    // They rush outward as they fade.
    this.mesh.scale.setScalar(0.85 + 0.5 * u);
    this.mesh.material.opacity = 0.85 * (1 - u * u);
  }

  clear(): void {
    this.mesh.visible = false;
  }
}

// Speed lines ---------------------------------------------------------------------------------

const STREAKS = 24;
const STREAK_SECONDS = 0.3;
/** A streak is dropped every this many world units the head travels. */
const STREAK_GAP = 7;
/** Slower than this (world units per second), nothing is left behind. */
const STREAK_MIN_SPEED = 90;

interface Streak {
  group: Group;
  age: number;
}

/** Cream streaks with an ink edge, left hanging along the path of something fast, behind the models. */
export class SpeedLines {
  private readonly streaks: Streak[] = [];
  private cursor = 0;
  private travelled = 0;

  constructor(scene: Scene) {
    // A sliver one unit long, from its blunt end at the origin back to a point.
    const sliver = new Shape();
    sliver.moveTo(0, -0.5);
    sliver.lineTo(0.12, 0);
    sliver.lineTo(0, 0.5);
    sliver.lineTo(-1, 0);
    const geometry = new ShapeGeometry(sliver);
    const mats = [flat(INK, true), flat(CREAM, true)];
    for (let i = 0; i < STREAKS; i++) {
      const group = new Group();
      mats.forEach((mat, k) => {
        const mesh = new Mesh(geometry, mat);
        mesh.scale.y = k === 0 ? 7 : 3.4;
        mesh.renderOrder = 10 + k;
        group.add(mesh);
      });
      group.visible = false;
      scene.add(group);
      this.streaks.push({ group, age: 0 });
    }
  }

  /** Call each frame with where the thing is and its velocity (world units per second). */
  trail(x: number, y: number, vx: number, vy: number, dt: number): void {
    const speed = Math.hypot(vx, vy);
    if (speed < STREAK_MIN_SPEED) return;
    this.travelled += speed * dt;
    while (this.travelled >= STREAK_GAP) {
      this.travelled -= STREAK_GAP;
      const i = this.cursor;
      const s = this.streaks[i];
      this.cursor = (i + 1) % STREAKS;
      // Either side of the path in turn, at uneven distances.
      const side = (i % 2 === 0 ? 1 : -1) * (7 + ((i * 5) % 4) * 3.5);
      const back = this.travelled + ((i * 7) % 5) * 3;
      s.group.position.set(x - (vx * back + vy * side) / speed, y - (vy * back - vx * side) / speed, -9);
      s.group.rotation.z = Math.atan2(vy, vx);
      s.group.scale.set(24 + ((i * 3) % 5) * 6, 1, 1);
      s.group.visible = true;
      s.age = 0;
    }
  }

  update(dt: number): void {
    for (const s of this.streaks) {
      if (!s.group.visible) continue;
      s.age += dt;
      const u = s.age / STREAK_SECONDS;
      s.group.visible = u < 1;
      s.group.scale.y = 1 - u;
    }
  }

  clear(): void {
    for (const s of this.streaks) s.group.visible = false;
    this.travelled = 0;
  }
}
