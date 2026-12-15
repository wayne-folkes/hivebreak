import { Color, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial } from 'three';
import type { Scene } from 'three';
import { STING_AIM_SECONDS } from '../game/sector4';
import { rayToFieldEdge, warnBlinkHz } from './bossbeams';

// The Stingers' aim lines (sector 4): a thin dashed rose line from a Stinger along the line it
// will fire on, to the edge of the field. It blinks faster as the shot nears, and the dashes crawl
// toward the ship so the line reads as "coming this way". A small diamond at the Stinger's sting
// swells as it charges. Pooled: one line per Stinger that can be aiming at once (the sim allows
// two; a few spare cover a frame where one ends as another starts).

const MAX_LINES = 4;
/** Art pixels per dash cycle, and how much of each is lit. */
export const STING_DASH_PERIOD = 6;
export const STING_DASH_LIT = 3;
/** How fast the dashes crawl along the line, art pixels per second. */
export const STING_DASH_SPEED = 40;
export const STING_LINE_COLOR = 0xff7ab8;
const CHARGE_COLOR = 0xffe9f6;

/** How far through its aim a Stinger is, 0 (the line just appeared) to 1 (firing now). */
export function stingCharge(timeLeft: number): number {
  return Math.min(1, Math.max(0, 1 - timeLeft / STING_AIM_SECONDS));
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uLength;
uniform float uOn;
uniform float uCrawl;
varying vec2 vUv;
void main() {
  float d = vUv.x * uLength - uCrawl;
  if (uOn < 0.5 || mod(d, ${STING_DASH_PERIOD.toFixed(1)}) > ${STING_DASH_LIT.toFixed(1)}) discard;
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
}
`;

interface Line {
  line: Mesh;
  charge: Mesh;
  phase: number;
}

export class StingLines {
  private readonly pool: Line[] = [];
  private shown = 0;

  constructor(scene: Scene) {
    const plane = new PlaneGeometry(1, 1);
    for (let i = 0; i < MAX_LINES; i++) {
      const line = new Mesh(
        plane,
        new ShaderMaterial({
          uniforms: { uColor: { value: new Color(STING_LINE_COLOR) }, uLength: { value: 1 }, uOn: { value: 1 }, uCrawl: { value: 0 } },
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
        }),
      );
      line.position.z = 0.6;
      line.visible = false;
      const charge = new Mesh(plane, new MeshBasicMaterial({ color: CHARGE_COLOR }));
      charge.position.z = 2;
      charge.rotation.z = Math.PI / 4;
      charge.visible = false;
      scene.add(line, charge);
      this.pool.push({ line, charge, phase: 0 });
    }
  }

  begin(): void {
    this.shown = 0;
  }

  /** One aiming Stinger: its sting is at (x, y), its line runs at `angle`, and it fires in `timeLeft` seconds. */
  draw(x: number, y: number, angle: number, timeLeft: number, time: number, dt: number): void {
    if (this.shown >= MAX_LINES) return;
    const l = this.pool[this.shown++];
    l.phase += warnBlinkHz(timeLeft, STING_AIM_SECONDS) * dt;
    const length = rayToFieldEdge(x, y, angle);
    const mid = length / 2;
    l.line.visible = true;
    l.line.position.x = x + Math.cos(angle) * mid;
    l.line.position.y = y + Math.sin(angle) * mid;
    l.line.rotation.z = angle;
    l.line.scale.set(length, 1, 1);
    const u = (l.line.material as ShaderMaterial).uniforms;
    u.uLength.value = length;
    // Solid for the first blinks so the line is seen at once, then blinking faster and faster.
    u.uOn.value = l.phase % 1 < 0.65 ? 1 : 0;
    u.uCrawl.value = time * STING_DASH_SPEED;
    const size = 1.5 + 2.5 * stingCharge(timeLeft);
    l.charge.visible = true;
    l.charge.position.x = x;
    l.charge.position.y = y;
    l.charge.scale.set(size, size, 1);
  }

  end(): void {
    for (let i = this.shown; i < MAX_LINES; i++) {
      const l = this.pool[i];
      l.line.visible = false;
      l.charge.visible = false;
      l.phase = 0;
    }
  }

  clear(): void {
    this.shown = 0;
    this.end();
  }
}
