import {
  Color,
  DataTexture,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PlaneGeometry,
  RedFormat,
  RGBAFormat,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
} from 'three';
import type { Scene } from 'three';
import type { Bunker } from '../game/types';
import type { ArtStyle } from './artstyle';

// Draws the bunkers: each one's pixel mask as a texture on a flat quad, one texture pixel to
// one art pixel. A texture is only rebuilt when its bunker's `version` changes (that is, when a
// shot or an alien has eaten into it), so a quiet frame costs nothing.
//
// Cel-shaded draws the same mask as an inked shape instead: the mask goes up with a one-cell empty
// border and is sampled smoothly, so a threshold gives a clean, slightly rounded edge, the mask grown
// by most of a cell gives the ink line round it, and samples above and below light the top edge and
// darken the underside.

/** Green-teal body, a lighter top edge, a darker underside, like the concept page. */
export const BUNKER_BODY = 0x3fd6a0;
export const BUNKER_TOP = 0x7af0c8;
export const BUNKER_UNDER = 0x1f7a66;

const MAX_BUNKERS = 8;
/** Cel-shaded: the ink line round the bunkers. */
const BUNKER_INK = 0x050308;

/**
 * The bunker's mask as RGBA bytes, row 0 at the bottom (the mask's own order, and a
 * texture's): solid pixels teal, the ones with open air above them lighter, the ones with open air
 * below them darker; gone pixels fully transparent. Fills `out` (width * height * 4 bytes).
 */
export function bunkerPixels(bunker: Bunker, out: Uint8Array): void {
  const { width, height, mask } = bunker;
  const solid = (col: number, row: number): boolean =>
    col >= 0 && col < width && row >= 0 && row < height && mask[row * width + col] === 1;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = (row * width + col) * 4;
      if (!solid(col, row)) {
        out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0;
        continue;
      }
      // The underside wins over the top edge in a one-pixel-thick wall.
      const hex = !solid(col, row - 1) ? BUNKER_UNDER : !solid(col, row + 1) ? BUNKER_TOP : BUNKER_BODY;
      out[i] = (hex >> 16) & 255;
      out[i + 1] = (hex >> 8) & 255;
      out[i + 2] = hex & 255;
      out[i + 3] = 255;
    }
  }
}

/**
 * The bunker's mask for the cel look: one byte a cell, 255 solid and 0 gone, with a one-cell empty
 * border all round (so the smooth sampling fades to nothing at the outer edge). Row 0 at the bottom.
 * Fills `out` ((width + 2) * (height + 2) bytes).
 */
export function bunkerMask(bunker: Bunker, out: Uint8Array): void {
  const { width, height, mask } = bunker;
  const w = width + 2;
  out.fill(0);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      if (mask[row * width + col] === 1) out[(row + 1) * w + col + 1] = 255;
    }
  }
}

const CEL_VERTEX = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const CEL_FRAGMENT = /* glsl */ `
  uniform sampler2D uMask; uniform vec2 uTexel;
  uniform vec3 uBody, uTop, uUnder, uInk;
  varying vec2 vUv;
  void main() {
    float a = texture2D(uMask, vUv).r;
    // The ink sits just outside the shape: where the mask, grown by most of a cell, is solid.
    vec2 d = uTexel * 0.8;
    float grown = max(max(texture2D(uMask, vUv + vec2(d.x, 0.0)).r, texture2D(uMask, vUv - vec2(d.x, 0.0)).r),
                      max(texture2D(uMask, vUv + vec2(0.0, d.y)).r, texture2D(uMask, vUv - vec2(0.0, d.y)).r));
    grown = max(grown, max(max(texture2D(uMask, vUv + d).r, texture2D(uMask, vUv - d).r),
                           max(texture2D(uMask, vUv + vec2(d.x, -d.y)).r, texture2D(uMask, vUv + vec2(-d.x, d.y)).r)) * 0.9);
    if (a < 0.5 && grown < 0.5) discard;
    float up = texture2D(uMask, vUv + vec2(0.0, uTexel.y * 1.1)).r;
    float down = texture2D(uMask, vUv - vec2(0.0, uTexel.y * 1.1)).r;
    // The underside wins over the top edge in a thin wall, as in the pixel art.
    vec3 col = down < 0.5 ? uUnder : up < 0.5 ? uTop : uBody;
    col = mix(col, uInk, 1.0 - smoothstep(0.45, 0.55, a));
    gl_FragColor = vec4(col, 1.0);
  }`;

function celMaterial(texture: DataTexture, width: number, height: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uMask: { value: texture },
      uTexel: { value: new Vector2(1 / width, 1 / height) },
      uBody: { value: new Color(BUNKER_BODY) },
      uTop: { value: new Color(BUNKER_TOP) },
      uUnder: { value: new Color(BUNKER_UNDER) },
      uInk: { value: new Color(BUNKER_INK) },
    },
    vertexShader: CEL_VERTEX,
    fragmentShader: CEL_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
}

interface Entry {
  mesh: Mesh;
  texture: DataTexture;
  data: Uint8Array;
  id: number;
  version: number;
}

export class BunkerView {
  private readonly entries: Entry[] = [];
  /** How many texture uploads have happened (for tests, and for checking a quiet frame costs nothing). */
  uploads = 0;

  private readonly cel: boolean;

  constructor(
    private readonly scene: Scene,
    style: ArtStyle = 'pixel',
  ) {
    this.cel = style === 'cel';
  }

  private entryFor(index: number, bunker: Bunker): Entry {
    // Cel textures carry a one-cell border on every side.
    const pad = this.cel ? 2 : 0;
    const width = bunker.width + pad;
    const height = bunker.height + pad;
    let entry = this.entries[index];
    if (entry && entry.texture.image.width === width && entry.texture.image.height === height) return entry;
    if (entry) {
      entry.texture.dispose();
      entry.mesh.removeFromParent();
    }
    let data: Uint8Array;
    let texture: DataTexture;
    let mesh: Mesh;
    if (this.cel) {
      data = new Uint8Array(width * height);
      texture = new DataTexture(data, width, height, RedFormat);
      texture.unpackAlignment = 1;
      texture.magFilter = texture.minFilter = LinearFilter;
      texture.generateMipmaps = false;
      mesh = new Mesh(new PlaneGeometry(width, height), celMaterial(texture, width, height));
    } else {
      data = new Uint8Array(width * height * 4);
      texture = new DataTexture(data, width, height, RGBAFormat);
      texture.magFilter = texture.minFilter = NearestFilter;
      texture.colorSpace = SRGBColorSpace;
      texture.generateMipmaps = false;
      mesh = new Mesh(
        new PlaneGeometry(width, height),
        new MeshBasicMaterial({ map: texture, alphaTest: 0.5, depthTest: false, depthWrite: false }),
      );
    }
    // Drawn first, so aliens, shots and the ship pass in front of the bunkers.
    mesh.renderOrder = -10;
    mesh.visible = false;
    this.scene.add(mesh);
    entry = this.entries[index] = { mesh, texture, data, id: -1, version: -1 };
    return entry;
  }

  /** Brings the drawn bunkers up to date with the run's. Call every frame. */
  update(bunkers: readonly Bunker[]): void {
    const n = Math.min(bunkers.length, MAX_BUNKERS);
    for (let i = 0; i < n; i++) {
      const bunker = bunkers[i];
      const entry = this.entryFor(i, bunker);
      if (entry.id !== bunker.id || entry.version !== bunker.version) {
        if (this.cel) bunkerMask(bunker, entry.data);
        else bunkerPixels(bunker, entry.data);
        entry.texture.needsUpdate = true;
        entry.id = bunker.id;
        entry.version = bunker.version;
        this.uploads++;
      }
      entry.mesh.position.set(bunker.x + bunker.width / 2, bunker.y + bunker.height / 2, 0);
      entry.mesh.visible = true;
    }
    for (let i = n; i < this.entries.length; i++) {
      this.entries[i].mesh.visible = false;
      this.entries[i].id = -1;
    }
  }

  clear(): void {
    this.update([]);
  }
}
