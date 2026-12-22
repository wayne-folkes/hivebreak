import {
  Color,
  DataTexture,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RGBAFormat,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  Vector2,
  WebGLRenderTarget,
} from 'three';
import type { Camera, Scene, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FIELD_HEIGHT, FIELD_WIDTH } from '../game/playfield';

// The cel-shaded look's own pieces: the halftone comic sky behind the field, the ink pass over the
// finished frame, and the starbursts that pop on kills and boss hits. The models' cel materials
// are in models.ts and the inked bunkers in bunkerview.ts.

// Sky -----------------------------------------------------------------------------------------

/** One sector's cel sky, as sRGB colours: the open sky, the cloud's shadow side and its lit side. */
export interface CelSkyColours {
  sky: number;
  shade: number;
  light: number;
}

/** The sectors' cel skies, in order: deep space, the red hive, the acid fields, the Queen's court. */
export const CEL_SKIES: readonly CelSkyColours[] = [
  { sky: 0x182668, shade: 0x263c94, light: 0x395cbc },
  { sky: 0x4a1030, shade: 0x741c3c, light: 0x9c3044 },
  { sky: 0x143f2a, shade: 0x205c32, light: 0x38803c },
  { sky: 0x2a1a64, shade: 0x443090, light: 0x664cb8 },
];

const NOISE = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}`;

/**
 * The cel sky: a full-field plane of posterised clouds (flat sky, shadow and lit bands with an ink
 * line between them) and a narrow fringe of halftone dots where one band meets the next. Its colours
 * are set from the sector blend and the slow/freeze tint; the clouds drift down slowly behind the
 * stars. It writes zero alpha, which is how the ink pass knows to leave it flat.
 */
export class CelSky {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly mix = { sky: new Color(), shade: new Color(), light: new Color() };
  private readonly scratch = new Color();
  private readonly tint = new Color();

  constructor() {
    this.material = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCell: { value: 8 },
        uInk: { value: 1.5 },
        uSky: { value: new Color() },
        uShade: { value: new Color() },
        uLight: { value: new Color() },
      },
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime, uCell, uInk;
        uniform vec3 uSky, uShade, uLight;
        ${NOISE}
        void main() {
          vec2 p = vUv * vec2(${(FIELD_WIDTH / FIELD_HEIGHT).toFixed(4)}, 1.0) * 2.3 + vec2(0.0, uTime * 0.01);
          float n = fbm(p);
          float shade = step(0.47, n);
          float light = step(0.6, n);
          vec3 col = mix(mix(uSky, uShade, shade), uLight, light);
          // Halftone just outside each band: shadow dots on the sky, light dots on the shadow.
          float tone = smoothstep(0.42, 0.47, n) * (1.0 - shade) + smoothstep(0.56, 0.6, n) * shade * (1.0 - light);
          tone *= 0.7;
          vec2 cell = mod(gl_FragCoord.xy, uCell) - uCell * 0.5;
          float dotR = uCell * 0.5 * sqrt(tone);
          float dots = 1.0 - smoothstep(dotR - 0.7, dotR + 0.7, length(cell));
          col = mix(col, mix(uShade, uLight, shade), dots);
          // An ink line along each band edge, about uInk device pixels wide.
          float w = fwidth(n);
          float edge = min(abs(n - 0.47), abs(n - 0.6)) / max(w, 1e-5);
          float ink = 1.0 - smoothstep(uInk * 0.5, uInk * 0.5 + 1.0, edge);
          col = mix(col, uSky * 0.2, ink);
          gl_FragColor = vec4(col, 0.0);
        }`,
    });
    this.mesh = new Mesh(new PlaneGeometry(FIELD_WIDTH, FIELD_HEIGHT), this.material);
    this.mesh.position.z = -5;
  }

  /**
   * Colours the sky for sector weights `w` (one per sector, adding up to 1), washed toward `tintSky`
   * by `tintAmount` (the slow field and Time Stop).
   */
  setColours(w: readonly number[], tintSky: number, tintAmount: number): void {
    const u = this.material.uniforms;
    this.tint.setHex(tintSky);
    for (const key of ['sky', 'shade', 'light'] as const) {
      const out = this.mix[key].setRGB(0, 0, 0);
      CEL_SKIES.forEach((s, i) => {
        if (w[i] > 0) out.add(this.scratch.setHex(s[key]).multiplyScalar(w[i]));
      });
      // The tint is a wash, not a repaint: the clouds keep their shape under it.
      out.lerp(this.tint, tintAmount * 0.55);
      (u[`u${key[0].toUpperCase()}${key.slice(1)}`].value as Color).copy(out);
    }
  }

  /** Halftone cell size and ink width in device pixels, from the canvas height. */
  setSize(deviceHeight: number): void {
    this.material.uniforms.uCell.value = Math.max(5, deviceHeight / 110);
    this.material.uniforms.uInk.value = Math.max(1, deviceHeight / 400);
  }

  update(time: number): void {
    this.material.uniforms.uTime.value = time;
  }
}

/** A round, soft-edged dot for the cel stars (the pixel stars are square on purpose). */
export function starDot(): DataTexture {
  const size = 16;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      const a = Math.max(0, Math.min(1, (1 - d) * 3));
      data.set([255, 255, 255, Math.round(a * 255)], (y * size + x) * 4);
    }
  }
  const tex = new DataTexture(data, size, size, RGBAFormat);
  tex.magFilter = tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Ink pass ------------------------------------------------------------------------------------

/** Draws several scenes into the composer's buffer in turn, clearing depth between them. */
class SceneStackPass extends Pass {
  constructor(private readonly layers: readonly { scene: Scene; camera: Camera }[]) {
    super();
    this.needsSwap = false;
  }

  render(renderer: WebGLRenderer, _write: WebGLRenderTarget, read: WebGLRenderTarget): void {
    renderer.setRenderTarget(this.renderToScreen ? null : read);
    renderer.clear(true, true, false);
    this.layers.forEach(({ scene, camera }, i) => {
      if (i > 0) renderer.clearDepth();
      renderer.render(scene, camera);
    });
  }
}

/**
 * Halftone ink in the shadow side of the models (on a rotated grid, like print). The sky, marked by
 * its zero alpha, has halftone of its own and is left alone: two grids over each other turn to mud.
 */
const INK_SHADER = {
  uniforms: { tDiffuse: { value: null }, uRes: { value: new Vector2(1, 1) }, uCell: { value: 7 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uCell; varying vec2 vUv;
    void main() {
      vec4 t = texture2D(tDiffuse, vUv);
      vec3 c = t.rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec2 px = vUv * uRes;
      mat2 rot = mat2(0.7071, -0.7071, 0.7071, 0.7071);
      vec2 cell = mod(rot * px, uCell) - uCell * 0.5;
      float shade = (1.0 - smoothstep(0.03, 0.2, l)) * 0.4;
      float dotR = uCell * 0.5 * sqrt(shade);
      float ink = 1.0 - smoothstep(dotR - 0.8, dotR + 0.8, length(cell));
      vec3 col = mix(c, c * 0.3, ink * step(0.004, l) * t.a);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/** The cel frame: starfield and field into one multisampled target, the ink pass, then output. */
export class CelPost {
  private readonly composer: EffectComposer;
  private readonly ink: ShaderPass;

  constructor(renderer: WebGLRenderer, layers: readonly { scene: Scene; camera: Camera }[]) {
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new SceneStackPass(layers));
    this.ink = new ShaderPass(INK_SHADER);
    this.composer.addPass(this.ink);
    this.composer.addPass(new OutputPass());
  }

  /** Matches the canvas: `width` and `height` in CSS pixels. */
  setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    const h = Math.round(height * pixelRatio);
    this.ink.uniforms.uRes.value.set(Math.round(width * pixelRatio), h);
    this.ink.uniforms.uCell.value = Math.max(5, h / 140);
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    this.composer.dispose();
  }
}

// Starbursts ----------------------------------------------------------------------------------

function starShape(points: number, outer: number, inner: number, jitter: number, seed: number): Shape {
  const shape = new Shape();
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2;
    const r = (i % 2 === 0 ? outer : inner) * (1 + (rnd() - 0.5) * jitter);
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  return shape;
}

interface Burst {
  group: Group;
  mats: MeshBasicMaterial[];
  age: number;
  life: number;
  size: number;
}

/** One star of a burst: its colour, and the radii of its points and of the notches between them. */
type BurstLayer = readonly [color: number, outer: number, inner: number];

/** Ink, yellow and cream: the three layers of a burst, back to front. */
const BURST_LAYERS: readonly BurstLayer[] = [
  [0x050308, 1.18, 0.62],
  [0xffd23c, 1, 0.52],
  [0xfff7d6, 0.55, 0.3],
];
/** A boss's bigger burst has a rim in the boss's own colour (given to `pop`) inside the ink. */
export const BOSS_BURST_LAYERS: readonly BurstLayer[] = [
  [0x050308, 1.12, 0.7],
  [0xff5fcf, 1.02, 0.64],
  [0xffd23c, 0.78, 0.46],
  [0xfff7d6, 0.44, 0.26],
];

/** Comic effects don't fade, which turns flat colours to mud: they shrink away over the end of their life (`u`, 0 to 1). */
export const snapOut = (u: number): number => (u < 0.75 ? 1 : 1 - ((u - 0.75) / 0.25) ** 2);

/** Comic starbursts: an ink star, a yellow star and a cream heart, popping out and snapping away. */
export class Starbursts {
  private readonly bursts: Burst[] = [];
  private cursor = 0;

  constructor(scene: Scene, count = 16, layers = BURST_LAYERS, points = 11, order = 20) {
    for (let i = 0; i < count; i++) {
      const group = new Group();
      const mats = layers.map(([color]) => new MeshBasicMaterial({ color, transparent: true, depthWrite: false, depthTest: false }));
      layers.forEach(([, outer, inner], k) => {
        const mesh = new Mesh(new ShapeGeometry(starShape(points, outer, inner, 0.45, 17 + i * 31 + k)), mats[k]);
        mesh.renderOrder = order + k;
        group.add(mesh);
      });
      group.visible = false;
      group.position.z = 8;
      scene.add(group);
      this.bursts.push({ group, mats, age: 1, life: 1, size: 1 });
    }
  }

  /** Pops a burst of radius `size` (world units) at (x, y), lasting `life` seconds; `rim` recolours its second layer. */
  pop(x: number, y: number, size: number, life = 0.32, rim?: number): void {
    const b = this.bursts[this.cursor];
    if (rim !== undefined) b.mats[1].color.setHex(rim);
    this.cursor = (this.cursor + 1) % this.bursts.length;
    b.group.position.set(x, y, 8);
    b.group.rotation.z = Math.random() * Math.PI;
    Object.assign(b, { age: 0, life, size });
    b.group.scale.setScalar(0.001);
    b.group.visible = true;
  }

  update(dt: number): void {
    for (const b of this.bursts) {
      if (!b.group.visible) continue;
      b.age += dt;
      const u = b.age / b.life;
      if (u >= 1) {
        b.group.visible = false;
        continue;
      }
      const pop = u < 0.2 ? u / 0.2 : 1 + (u - 0.2) * 0.15;
      b.group.scale.setScalar(b.size * pop * snapOut(u));
    }
  }

  clear(): void {
    for (const b of this.bursts) b.group.visible = false;
  }
}
