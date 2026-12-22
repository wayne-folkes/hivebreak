import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  NearestFilter,
  Points,
  PointsMaterial,
  RGBAFormat,
  Scene,
  SRGBColorSpace,
} from 'three';
import { FIELD_HEIGHT, FIELD_WIDTH } from '../game/playfield';
import type { ArtStyle } from './artstyle';
import { CelSky, starDot } from './cel';
import { BLOBS3, BLOBS4, NEBULA3_LEVELS, NEBULA4_LEVELS, NEBULA_BLOCK, buildNebula } from './nebula';

// The starfield: single-pixel stars in three layers that drift down at different speeds, which
// reads as depth. It has its own flat (untilted) camera and is drawn first, behind everything,
// along with the background colour (a quad, since clearing a render target to a colour comes out
// wrong when the target stores sRGB).
//
// Cel-shaded swaps the flat sky and the pixel nebulae for one halftone cloud sky (CelSky), coloured
// from the same sector blend and tint, and draws the stars as round dots sized to the screen.

interface Layer {
  count: number;
  /** Art pixels per second. */
  speed: number;
  color: number;
  /** Chance that a star in this layer twinkles white now and then. */
  twinkle: number;
  /** The colour in sector 2's red sky. */
  warm: number;
  /** The colour in sector 3's acid sky. */
  acid: number;
  /** The colour in sector 4's royal sky. */
  royal: number;
}

const LAYERS: readonly Layer[] = [
  { count: 44, speed: 5, color: 0x342d66, twinkle: 0, warm: 0x6b2a3a, acid: 0x3a4a1e, royal: 0x30205e },
  { count: 28, speed: 11, color: 0x5b52a0, twinkle: 0.1, warm: 0xa8503f, acid: 0x76902c, royal: 0x9a7ac8 },
  { count: 14, speed: 22, color: 0x8f86c9, twinkle: 0.3, warm: 0xd9826b, acid: 0xc6f23c, royal: 0xeae0f5 },
];

/** The sky colour. Also the first palette colour. */
const SKY = 0x07040f;
/** Sector 2's sky: a touch of red in the black. */
export const SKY_RED = 0x12040a;
/** Sector 3's sky: a touch of green in the black. */
export const SKY_ACID = 0x090f05;
/** Sector 4's sky: deep indigo. */
export const SKY_ROYAL = 0x0a0618;
/** The sectors' looks: a sector blend runs from 0 (sector 1) to SECTOR_LOOKS - 1 (sector 4). */
export const SECTOR_LOOKS = 4;

/**
 * How much of each sector's look a sector blend holds: 0 is sector 1, 1 sector 2, 2 sector 3 and
 * 3 sector 4, and a value between two blends those two (so a change of sector fades from one look
 * to the next, never through a third). Written into `out` as [sector 1, sector 2, sector 3, sector 4].
 */
export function sectorWeights(blend: number, out: number[]): number[] {
  const b = Math.min(SECTOR_LOOKS - 1, Math.max(0, blend));
  for (let i = 0; i < SECTOR_LOOKS; i++) out[i] = Math.max(0, 1 - Math.abs(b - i));
  return out;
}

export class Starfield {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-FIELD_WIDTH / 2, FIELD_WIDTH / 2, FIELD_HEIGHT / 2, -FIELD_HEIGHT / 2, -10, 10);
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly baseColors: Float32Array;
  private readonly warmColors: Float32Array;
  private readonly acidColors: Float32Array;
  private readonly royalColors: Float32Array;
  private readonly column: Int16Array;
  private readonly startRow: Float32Array;
  private readonly speed: Float32Array;
  private readonly phase: Float32Array;
  private readonly twinkles: Uint8Array;
  private readonly total: number;
  private readonly geometry = new BufferGeometry();
  private readonly white = new Color(0xc1c3eb);
  private readonly skyMaterial: MeshBasicMaterial;
  private readonly skyColor = new Color(SKY);
  private readonly tintColor = new Color();
  private readonly skyRed = new Color(SKY_RED);
  private readonly skyAcid = new Color(SKY_ACID);
  private readonly skyRoyal = new Color(SKY_ROYAL);
  private readonly weights = [1, 0, 0, 0];
  private tintAmount = 0;
  private sectorBlend = 0;
  private readonly nebula: Mesh;
  private readonly nebula3: Mesh;
  private readonly nebula4: Mesh;
  private readonly skyBase = new Color(SKY);
  private tintSky = new Color(SKY);
  /** How much of sector 3's nebula shows (before its slow breathing). */
  private nebulaAcidOpacity = 0;
  private readonly pointsMaterial: PointsMaterial;
  private readonly celSky: CelSky | null;

  constructor(style: ArtStyle = 'pixel') {
    this.camera.position.z = 5;
    this.skyMaterial = new MeshBasicMaterial({ color: SKY, depthWrite: false });
    const sky = new Mesh(new PlaneGeometry(FIELD_WIDTH, FIELD_HEIGHT), this.skyMaterial);
    sky.position.z = -5;
    this.scene.add(sky);
    // Sector 2's nebula: a pixel-quantised texture over the sky, faded in by `setSector`.
    this.nebula = this.nebulaMesh(buildNebula());
    // Sector 3's is another texture, in front of sector 2's so a fade between them crosses over.
    this.nebula3 = this.nebulaMesh(buildNebula(FIELD_WIDTH, FIELD_HEIGHT, NEBULA_BLOCK, NEBULA3_LEVELS, BLOBS3));
    this.nebula3.position.z = -4.4;
    // Sector 4's, in front of sector 3's for the same reason.
    this.nebula4 = this.nebulaMesh(buildNebula(FIELD_WIDTH, FIELD_HEIGHT, NEBULA_BLOCK, NEBULA4_LEVELS, BLOBS4));
    this.nebula4.position.z = -4.3;
    this.total = LAYERS.reduce((n, l) => n + l.count, 0);
    this.positions = new Float32Array(this.total * 3);
    this.colors = new Float32Array(this.total * 3);
    this.baseColors = new Float32Array(this.total * 3);
    this.warmColors = new Float32Array(this.total * 3);
    this.acidColors = new Float32Array(this.total * 3);
    this.royalColors = new Float32Array(this.total * 3);
    this.column = new Int16Array(this.total);
    this.startRow = new Float32Array(this.total);
    this.speed = new Float32Array(this.total);
    this.phase = new Float32Array(this.total);
    this.twinkles = new Uint8Array(this.total);

    // A fixed seed, so the sky is the same every run.
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const c = new Color();
    const warm = new Color();
    const acid = new Color();
    const royal = new Color();
    let i = 0;
    for (const layer of LAYERS) {
      c.setHex(layer.color);
      for (let n = 0; n < layer.count; n++, i++) {
        this.column[i] = Math.floor(rnd() * FIELD_WIDTH);
        this.startRow[i] = rnd() * FIELD_HEIGHT;
        this.speed[i] = layer.speed;
        this.phase[i] = rnd() * 10;
        this.twinkles[i] = rnd() < layer.twinkle ? 1 : 0;
        this.baseColors.set([c.r, c.g, c.b], i * 3);
        this.colors.set([c.r, c.g, c.b], i * 3);
        this.warmColors.set(warm.setHex(layer.warm).toArray(), i * 3);
        this.acidColors.set(acid.setHex(layer.acid).toArray(), i * 3);
        this.royalColors.set(royal.setHex(layer.royal).toArray(), i * 3);
      }
    }
    this.geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new BufferAttribute(this.colors, 3));
    this.pointsMaterial = new PointsMaterial({ size: 1, sizeAttenuation: false, vertexColors: true });
    const points = new Points(this.geometry, this.pointsMaterial);
    points.frustumCulled = false;
    this.scene.add(points);
    this.celSky = style === 'cel' ? new CelSky() : null;
    if (this.celSky) {
      sky.visible = false;
      this.scene.add(this.celSky.mesh);
      this.pointsMaterial.map = starDot();
      this.pointsMaterial.alphaTest = 0.2;
      this.pointsMaterial.transparent = true;
      // Added to the sky, so the dimmest stars never come out darker than the brighter cel clouds.
      this.pointsMaterial.blending = AdditiveBlending;
    }
    this.setSector(0);
    this.update(0);
  }

  /** A full-field nebula quad from RGBA bytes, hidden until a sector blend shows it. */
  private nebulaMesh(bytes: Uint8Array): Mesh {
    const texture = new DataTexture(bytes, FIELD_WIDTH, FIELD_HEIGHT, RGBAFormat);
    texture.magFilter = texture.minFilter = NearestFilter;
    texture.colorSpace = SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    const mesh = new Mesh(
      new PlaneGeometry(FIELD_WIDTH, FIELD_HEIGHT),
      new MeshBasicMaterial({ map: texture, transparent: true, opacity: 0, depthWrite: false }),
    );
    mesh.position.z = -4.5;
    mesh.visible = false;
    this.scene.add(mesh);
    return mesh;
  }

  /**
   * Washes the sky toward `sky` and the stars toward `stars`: 0 leaves them as they are, 1 is
   * fully tinted. The slow field and Time Stop use it for a subtle screen tint behind everything.
   * The palette pass snaps the sky to a palette colour, so pick `sky` from the palette (and a
   * dark one: a bright sky would flood the screen).
   */
  setTint(sky: number, stars: number, amount: number): void {
    this.tintColor.setHex(stars);
    this.tintAmount = Math.min(1, Math.max(0, amount));
    this.tintSky.setHex(sky);
    this.applySky();
  }

  private applySky(): void {
    this.skyMaterial.color.copy(this.skyBase).lerp(this.tintSky, this.tintAmount);
    this.celSky?.setColours(sectorWeights(this.sectorBlend, this.weights), this.tintSky.getHex(), this.tintAmount);
  }

  /** Cel-shaded: the stars' size in CSS pixels, and the sky's halftone scale, for a canvas this tall in device pixels. */
  setScreenSize(starSize: number, deviceHeight: number): void {
    this.pointsMaterial.size = starSize;
    this.celSky?.setSize(deviceHeight);
  }

  /**
   * Blends the whole sky between the sectors' looks: 0 is sector 1, 1 is sector 2 (a red cast, the
   * red nebula, warm stars), 2 is sector 3 (a green cast, the acid nebula, acid-green stars) and 3
   * is sector 4 (an indigo cast, the violet nebula, lilac and pearl stars).
   */
  setSector(blend: number): void {
    this.sectorBlend = Math.min(SECTOR_LOOKS - 1, Math.max(0, blend));
    const w = sectorWeights(this.sectorBlend, this.weights);
    // Each sky colour added in by its weight (the weights add up to 1).
    this.skyBase.setRGB(
      this.skyColor.r * w[0] + this.skyRed.r * w[1] + this.skyAcid.r * w[2] + this.skyRoyal.r * w[3],
      this.skyColor.g * w[0] + this.skyRed.g * w[1] + this.skyAcid.g * w[2] + this.skyRoyal.g * w[3],
      this.skyColor.b * w[0] + this.skyRed.b * w[1] + this.skyAcid.b * w[2] + this.skyRoyal.b * w[3],
    );
    this.applySky();
    // The cel sky has clouds of its own, so the pixel nebulae stay hidden.
    const nebulae = this.celSky === null;
    (this.nebula.material as MeshBasicMaterial).opacity = w[1];
    this.nebula.visible = nebulae && w[1] > 0.01;
    this.nebulaAcidOpacity = w[2];
    this.nebula3.visible = nebulae && w[2] > 0.01;
    (this.nebula4.material as MeshBasicMaterial).opacity = w[3];
    this.nebula4.visible = nebulae && w[3] > 0.01;
  }

  /** Moves the stars to where they are `time` seconds into the run. */
  update(time: number): void {
    const pos = this.positions;
    const col = this.colors;
    const tint = this.tintAmount * 0.7;
    const w = sectorWeights(this.sectorBlend, this.weights);
    this.celSky?.update(time);
    // Sector 3's cloud breathes, slowly and only a little, so the acid sky feels alive.
    if (this.nebula3.visible) (this.nebula3.material as MeshBasicMaterial).opacity = this.nebulaAcidOpacity * (0.92 + 0.08 * Math.sin(time * 0.9));
    for (let i = 0; i < this.total; i++) {
      // Whole pixels only, centred on the pixel, so each star fills exactly one.
      const row = Math.floor((this.startRow[i] + time * this.speed[i]) % FIELD_HEIGHT);
      pos[i * 3] = this.column[i] - FIELD_WIDTH / 2 + 0.5;
      pos[i * 3 + 1] = FIELD_HEIGHT / 2 - row - 0.5;
      const on = this.twinkles[i] === 1 && Math.sin(time * 4 + this.phase[i]) > 0.92;
      const j = i * 3;
      const r = on ? this.white.r : this.baseColors[j] * w[0] + this.warmColors[j] * w[1] + this.acidColors[j] * w[2] + this.royalColors[j] * w[3];
      const g = on ? this.white.g : this.baseColors[j + 1] * w[0] + this.warmColors[j + 1] * w[1] + this.acidColors[j + 1] * w[2] + this.royalColors[j + 1] * w[3];
      const b = on ? this.white.b : this.baseColors[j + 2] * w[0] + this.warmColors[j + 2] * w[1] + this.acidColors[j + 2] * w[2] + this.royalColors[j + 2] * w[3];
      col[i * 3] = r + (this.tintColor.r - r) * tint;
      col[i * 3 + 1] = g + (this.tintColor.g - g) * tint;
      col[i * 3 + 2] = b + (this.tintColor.b - b) * tint;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }
}
