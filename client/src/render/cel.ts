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
  { sky: 0x110f33, shade: 0x1c1a52, light: 0x2c2a75 },
  { sky: 0x22081a, shade: 0x46102c, light: 0x741c40 },
  { sky: 0x0a170c, shade: 0x163012, light: 0x2c5418 },
  { sky: 0x140b30, shade: 0x2a1a5c, light: 0x46318c },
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
 * The cel sky: a full-field plane of posterised clouds (sky, shadow and lit bands with an ink line
 * between them) and halftone dots where one band fades into the next. Its colours are set from the
 * sector blend and the slow/freeze tint; the clouds drift down slowly behind the stars.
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
          // Halftone where a band fades into the next: shadow dots on the sky, light dots on the shadow.
          float tone = smoothstep(0.35, 0.47, n) * (1.0 - shade) + smoothstep(0.52, 0.6, n) * shade * (1.0 - light);
          vec2 cell = mod(gl_FragCoord.xy, uCell) - uCell * 0.5;
          float dotR = uCell * 0.5 * sqrt(tone);
          float dots = 1.0 - smoothstep(dotR - 0.7, dotR + 0.7, length(cell));
          col = mix(col, mix(uShade, uLight, shade), dots);
          // An ink line along each band edge, about uInk device pixels wide.
          float w = fwidth(n);
          float edge = min(abs(n - 0.47), abs(n - 0.6)) / max(w, 1e-5);
          float ink = 1.0 - smoothstep(uInk * 0.5, uInk * 0.5 + 1.0, edge);
          col = mix(col, uSky * 0.35, ink * 0.85);
          gl_FragColor = vec4(col, 1.0);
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
    this.material.uniforms.uCell.value = Math.max(5, deviceHeight / 150);
    this.material.uniforms.uInk.value = Math.max(1, deviceHeight / 700);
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

/** Halftone ink in the dark tones (on a rotated grid, like print), with the blacks crushed a little. */
const INK_SHADER = {
  uniforms: { tDiffuse: { value: null }, uRes: { value: new Vector2(1, 1) }, uCell: { value: 7 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uCell; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec2 px = vUv * uRes;
      mat2 rot = mat2(0.7071, -0.7071, 0.7071, 0.7071);
      vec2 cell = mod(rot * px, uCell) - uCell * 0.5;
      float shade = smoothstep(0.32, 0.05, l);
      float dotR = uCell * 0.5 * sqrt(shade);
      float ink = 1.0 - smoothstep(dotR - 0.8, dotR + 0.8, length(cell));
      vec3 col = c * 1.12;
      col = mix(col, col * 0.25, ink * 0.75 * step(0.004, l));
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

const BURSTS = 16;
/** Ink, yellow and cream: the three layers of a burst, back to front. */
const BURST_COLOURS = [0x050308, 0xffd23c, 0xfff7d6];

/** Comic starbursts: an ink star, a yellow star and a cream heart, popping out and fading. */
export class Starbursts {
  private readonly bursts: Burst[] = [];
  private cursor = 0;

  constructor(scene: Scene) {
    for (let i = 0; i < BURSTS; i++) {
      const group = new Group();
      const mats = BURST_COLOURS.map((color) => new MeshBasicMaterial({ color, transparent: true, depthWrite: false, depthTest: false }));
      const layers: [number, number][] = [
        [1.18, 0.62],
        [1, 0.52],
        [0.55, 0.3],
      ];
      layers.forEach(([outer, inner], k) => {
        const mesh = new Mesh(new ShapeGeometry(starShape(11, outer, inner, 0.45, 17 + i * 31 + k)), mats[k]);
        mesh.renderOrder = 20 + k;
        group.add(mesh);
      });
      group.visible = false;
      group.position.z = 8;
      scene.add(group);
      this.bursts.push({ group, mats, age: 1, life: 1, size: 1 });
    }
  }

  /** Pops a burst of radius `size` (world units) at (x, y), lasting `life` seconds. */
  pop(x: number, y: number, size: number, life = 0.32): void {
    const b = this.bursts[this.cursor];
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
      b.group.scale.setScalar(b.size * pop);
      const fade = u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4;
      for (const m of b.mats) m.opacity = fade;
    }
  }

  clear(): void {
    for (const b of this.bursts) b.group.visible = false;
  }
}
