import type { Frame, Rgb } from './frame';
import type { KeyMode } from './keys';
import { ART_PER_PX_X, ART_PER_PX_Y, FIELD_COLS, FIELD_PX_H, FIELD_PX_W, FIELD_ROWS, PANEL_COLS, toArt, toPixel } from './layout';
import type { Layout } from './layout';
import { Effects, edgeGlow, washField } from './effects';
import {
  ALIEN_SPRITES,
  Canvas,
  HELPER_SPRITE,
  MINE_RED,
  MINE_SPRITE,
  MINE_SPRITE_OFF,
  MINE_STEEL,
  SHIP_COLOUR,
  SHIP_FLAMES,
  SHIP_SPRITES,
  STING_ROSE,
  WARPER_TEAL,
  WINGMAN_SPRITE,
  alienPalette,
  darken,
  drawSprite,
  drawSpriteCentred,
  lighten,
  mix,
  shipPalette,
  spriteWidth,
} from './sprites';
import { ALIEN_SPECS } from '../src/game/aliens';
import { beamStopY, bunkerPixelSolid } from '../src/game/bunkers';
import { BOSS_HALF_WIDTH, bossHealth, partBox, platesStanding } from '../src/game/boss';
import { beamBunkerContacts } from '../src/game/hivemind';
import {
  HIVE_CORE_RADIUS,
  HIVE_RING_INNER,
  HIVE_RING_OUTER,
  HIVE_SEGMENT_ARC,
  HIVE_SEGMENT_COUNT,
  HIVE_SEGMENT_SPACING,
  HIVE_SPIKE_RADIUS,
} from '../src/game/hivemind';
import { FIELD_HEIGHT, FIELD_WIDTH } from '../src/game/playfield';
import { SHIP_TOP, SHIP_Y, SHIP_BOX_OFFSET_Y, isAlive, wingmanXs } from '../src/game/player';
import { hasPowerUp, helperPosition } from '../src/game/powerups';
import { ACID_HALF_WIDTH } from '../src/game/hazards';
import { bossOf, WAVE_INTRO_SECONDS } from '../src/game/run';
import { MEND_INTERVAL, WARP_SECONDS } from '../src/game/sector3';
import { STING_AIM_SECONDS } from '../src/game/sector4';
import { WALL_WARN_SECONDS } from '../src/game/walls';
import { WYRM_DOWN_SECONDS, WYRM_MARK_SECONDS } from '../src/game/wyrm';
import { SHIPS } from '../src/game/ships';
import { isBursting } from '../src/game/special';
import { synergyDef } from '../src/game/synergies';
import { upgradeDef } from '../src/game/upgrades';
import { WELL_RADIUS, WELL_SECONDS } from '../src/game/well';
import type { Box, BossPart, BossState, PlayerState, PowerUpKind, RunEvent, RunState, Sector, Shot, SpecialId } from '../src/game/types';
import {
  BOSS_NAMES,
  bossBarLabel,
  bossBarVisible,
  bossPhaseLabel,
  comboLabel,
  formatClock,
  formatScore,
  meterCells,
  powerUpChips,
  rushBossLabel,
  sectorBanner,
  SPECIAL_SHORT,
  summarizeUpgrades,
  synergyToast,
  waveLabel,
  waveSector,
} from '../src/ui/format';
import { WAVE_COUNT } from '../src/game/waves';

// Draws a run into the terminal frame: the field (aliens, the ship, shots, bunkers, the bosses,
// pickups, beams, the gravity well, effects), the walls, the status lines and the side panels,
// plus the run's banners (wave, sector, boss phase, synergy unlocked).
//
// The field is 60 x 80 terminal pixels (3 x 4 art pixels each). Everything here works in those
// pixels, converting from the simulation's art-pixel coordinates with toPixel; every draw clips
// to the field, so nothing off the edge can spill onto the walls or status lines.

export interface HudInfo {
  /** The best score on record. */
  best: number;
  /** The title's demo run: no status lines or panels, just the field. */
  demo: boolean;
  /** Fire is on without holding a key. */
  autofire: boolean;
  keyMode: KeyMode;
}

// Colours ---------------------------------------------------------------------------------------

const INK = 0xece8ff;
const MUTED = 0x9a92c4;
const FAINT = 0x5b52a0;
const BAR_BG = 0x0c0918;
const ACCENT = 0xff4fd8;
const PILOT = 0x4ff0ff;
const WARM = 0xffb04f;
const DANGER = 0xff6b6b;
const GOLD = 0xffe14f;

/** The sky at the top and bottom of the field, by situation: a faint gradient gives it depth. */
const SKY = { normal: [0x07040f, 0x1a1030], red: [0x12040a, 0x2e0a16], acid: [0x040703, 0x131a06], royal: [0x0a0618, 0x221547], frozen: [0x06142a, 0x12405c], slow: [0x0c0820, 0x2c1a66] } as const;
const WALL = { normal: 0x2c2450, red: 0x4a0f24, acid: 0x3a4a12, royal: 0x4a2f72 } as const;

/** Sector 3's colours: acid green and gold. */
const ACID = 0xc6f23c;
const GOLD3 = 0xf5c542;
const MEND_GREEN = 0x4fff9b;

/** The Hive Wyrm's chips: teal, bone and acid green. */
const WYRM_COLOURS: readonly Rgb[] = [0x2e8a6a, 0xd8e8b8, 0x9cff6a, 0xffffff];

/**
 * One pixel of the Hive Queen at (rx, ry) art pixels from her centre, or null for none: crown,
 * head and eyes, thorax with its rose plate, the banded egg sac (glowing eggs while she is about
 * to lay), and the wings (pearl blades with dark veins; a cut wing is a short dark stump).
 */
function queenPixel(rx: number, ry: number, wings: readonly BossPart[], flap: number, laying: boolean, time: number): Rgb | null {
  const ax = Math.abs(rx);
  const VIOLET = 0x7a3fc0;
  const DARK = 0x2a1048;
  const PEARL = 0xeae0f5;
  const ROSE_BAND = 0xd98aae;
  // Crown: a gold band with points.
  if (ry >= 17 && ry < 23 && ax < 4.8) {
    if (ry < 18.6) return 0xffd36a;
    const tip = 23 - ax * 1.1;
    return ry < tip && Math.round(ax) % 2 === 0 ? 0xffd36a : null;
  }
  // Head and eyes.
  if ((rx / 5.6) ** 2 + ((ry - 13.4) / 4.6) ** 2 < 1) return Math.abs(ax - 2.4) < 1.4 && Math.abs(ry - 14) < 1.2 ? STING_ROSE : VIOLET;
  // Thorax and its plate.
  if ((rx / 9.6) ** 2 + ((ry - 3) / 8.6) ** 2 < 1) return (rx / 6) ** 2 + ((ry - 3.6) / 6) ** 2 < 1 ? ROSE_BAND : VIOLET;
  // The egg sac: tapering bands.
  if (ry < -5 && ry > -26) {
    const d = -5 - ry;
    const half = 7.4 * (1 - (d / 21) ** 1.6);
    if (ax < half) {
      if (laying && ax < half * 0.6 && Math.floor(d / 2.5) % 2 === 0 && Math.floor(time * 10) % 2 === 0) return 0xffffff;
      return Math.floor(d / 5) % 2 === 0 ? ROSE_BAND : VIOLET;
    }
  }
  // Wings.
  if (ax > 8 && ax < 50) {
    const wing = wings.find((w) => Math.sign(w.dx) === Math.sign(rx));
    if (!wing) return null;
    const along = ax - 8;
    if (wing.hp <= 0) return along < 10 && ry > -4 && ry < 6 - along * 0.3 ? DARK : null;
    const wy = ry - flap * (along / 40);
    const upperTop = 10 + 9 * Math.min(1, along / 22) - Math.max(0, ax - 40) * 0.9;
    const upperBottom = 6 + Math.max(0, ax - 38) * 0.3;
    if (wy < upperTop && wy > upperBottom) return Math.abs(wy - (8 + along * 0.11)) < 0.8 ? DARK : PEARL;
    if (ax < 43) {
      const lowerTop = 4 - along * 0.2;
      const lowerBottom = Math.max(-10, -along * 0.32);
      if (wy < lowerTop && wy > lowerBottom) return Math.abs(wy - (lowerTop + lowerBottom) / 2) < 0.7 ? DARK : PEARL;
    }
  }
  return null;
}

/** Sector 4's colours: the Queen's court, royal violet with rose and resin amber. */
const ROSE = STING_ROSE;
const RESIN = 0xd9973a;
const RESIN_DARK = 0x6e4216;
const RESIN_LIGHT = 0xffd36a;
/** An Egg cracks and rocks over its last this-many seconds (as on the web). */
const EGG_CRACK_SECONDS = 2;

export const POWER_UP_COLOUR: Record<PowerUpKind, Rgb> = { spread: 0xffb04f, laser: 0x4ff0ff, slow: 0x9b7bff, helper: 0x4fff9b };
const POWER_UP_LETTER: Record<PowerUpKind, string> = { spread: 'S', laser: 'L', slow: 'T', helper: 'H' };
const POWER_UP_WORD: Record<PowerUpKind, string> = { spread: 'SPR', laser: 'LSR', slow: 'SLW', helper: 'HLP' };

const BUNKER_BODY = 0x3fd6a0;
const BUNKER_TOP = 0x7af0c8;
const BUNKER_UNDER = 0x1f7a66;

const FIRE = [0xffffff, 0xfff27a, 0xffd36a, 0xff8a45, 0xc0392b];
const SHIP_BURST = [0xffffff, 0x9ffbff, 0x4ff0ff, 0xffd36a, 0xff6a3d];
const DEATH_BURST = [0xffffff, 0xfff27a, 0xffd36a, 0xff8a45, 0xff56da, 0xac55f7];
const WELL_SPARK = [0xffffff, 0xff56da, 0xac55f7, 0x9b7bff];
const ARC_COLOURS = [0xffffff, 0x9dfafd, 0x52ddeb];
/** Blood: the Hive Heart's veins and its death. */
const BLOOD = [0xffd0d8, 0xff5a7a, 0xd01c3c, 0x8a1230, 0x4a0818];
const HEART_DEATH = [0xffffff, 0xffd0d8, 0xff5a7a, 0xff8a45, 0xd01c3c, 0x8a1230];

/** A kill's sparks: white, then the alien's own hues. */
function killColours(kind: keyof typeof ALIEN_SPRITES): Rgb[] {
  const base = alienPalette(kind, 1, 1, false);
  return [0xffffff, lighten(base.b, 0.4), base.b, base.d];
}

/** The sky colours (top, bottom) for a sector's normal look. */
function skyFor(sector: Sector): readonly [Rgb, Rgb] {
  return sector === 4 ? SKY.royal : sector === 3 ? SKY.acid : sector === 2 ? SKY.red : SKY.normal;
}

// Starfield -------------------------------------------------------------------------------------

interface Star {
  x: number;
  y: number;
  layer: 0 | 1 | 2;
  phase: number;
}

/** Pixels per second each layer scrolls down, and its colours (cool for sector 1, warm for sector 2, acid for sector 3, royal for sector 4). */
const STAR_LAYERS = [
  { speed: 1.5, count: 28, cool: 0x342d66, warm: 0x6b2a3a, acid: 0x2c3a10, royal: 0x30205e },
  { speed: 3.2, count: 18, cool: 0x5b52a0, warm: 0xa8503f, acid: 0x5f7a1c, royal: 0x8a3f64 },
  { speed: 6.5, count: 9, cool: 0x8f86c9, warm: 0xd9826b, acid: 0xb9d94a, royal: 0xd98aae },
] as const;

/** Stars from a fixed seed, so the field looks the same every run. */
function makeStars(): Star[] {
  let seed = 0x2f6e2b1;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const stars: Star[] = [];
  STAR_LAYERS.forEach((layer, i) => {
    for (let n = 0; n < layer.count; n++) stars.push({ x: Math.floor(next() * FIELD_PX_W), y: next() * FIELD_PX_H, layer: i as 0 | 1 | 2, phase: next() * 6.28 });
  });
  return stars;
}

// Banners ---------------------------------------------------------------------------------------

interface Banner {
  title: string;
  sub: string | null;
  /** The title bar's background. */
  bar: Rgb;
  /** The field row (from the top) the banner is centred on. */
  row: number;
  age: number;
  life: number;
  /** Space the title's letters out (the short, loud banners). */
  letterSpaced: boolean;
}

type BannerSlot = 'wave' | 'phase' | 'synergy';
const BANNER_ROWS: Record<BannerSlot, number> = { wave: 15, phase: 21, synergy: 27 };
/** How long the Hive Heart's swell after a beat lasts. */
const HEART_PULSE_SECONDS = 0.3;
const PHASE_SECONDS = 1.8;
const SYNERGY_SECONDS = 2.2;

// The view --------------------------------------------------------------------------------------

/** What the field is doing to the world right now: sector tint, Time Stop, slow field, stun. */
interface Mood {
  sector: Sector;
  frozen: boolean;
  slowed: boolean;
  stunned: boolean;
  /** Tints an enemy-side colour for the frozen / slowed / stunned looks. */
  tint: (c: Rgb) => Rgb;
  time: number;
}

export class FieldView {
  private fx = new Effects();
  private stars = makeStars();
  private starTime = 0;
  private banners = new Map<BannerSlot, Banner>();
  /** Seconds each player's ship flashes white after a hit. */
  private shipFlash = new Map<number, number>();
  private edge = { colour: 0xff2a2a, alpha: 0, age: 0, life: 0 };
  private wash = { colour: 0xffffff, alpha: 0, age: 0, life: 0 };
  /** Seconds left of the Hive Heart's pulse after a beat (it swells a pixel and eases back). */
  private heartPulse = 0;
  /** Seconds the Hive Queen's images flicker after a shuffle, and the shield's flare after a blocked shot. */
  private queenFlicker = 0;
  /** The Hive Wyrm's dive mark: seconds left (0: none) and where on the ships' row. */
  private wyrmMarkLeft = 0;
  private wyrmMarkX = 0;
  private bossShieldFlash = 0;

  /** Forgets effects and banners, for a new run. */
  reset(): void {
    this.fx.clear();
    this.banners.clear();
    this.shipFlash.clear();
    this.edge.alpha = 0;
    this.wash.alpha = 0;
    this.heartPulse = 0;
    this.queenFlicker = 0;
    this.wyrmMarkLeft = 0;
    this.bossShieldFlash = 0;
  }

  /** The effects, for tests. */
  get effectCount(): number {
    return this.fx.count;
  }

  /** The banners showing now, by slot, for tests. */
  get bannerTitles(): string[] {
    return [...this.banners.values()].map((b) => b.title);
  }

  /** One frame's events (explosions, hit flashes, banners). `run` is the run after them. */
  events(events: readonly RunEvent[], run: RunState): void {
    const fx = this.fx;
    const sectorStart = events.find((e) => e.type === 'sectorStart');
    for (const e of events) {
      switch (e.type) {
        case 'waveStart': {
          const sector = sectorStart && sectorStart.type === 'sectorStart' ? sectorBanner(sectorStart.sector) : null;
          if (run.rush) {
            // A Boss Rush has no sectors or wave numbers: just which boss of how many.
            const kind = bossOf(run, e.wave);
            const name = kind ? BOSS_NAMES[kind].toUpperCase() : null;
            this.banner('wave', `BOSS ${rushBossLabel(run.rush.stage, run.rush.stages.length)}`, name, 0xa8203c, WAVE_INTRO_SECONDS);
          } else if (sector) {
            const n = sectorStart?.type === 'sectorStart' ? sectorStart.sector : 2;
            this.banner('wave', sector.title, sector.sub, n === 4 ? 0x6a2a8a : n === 3 ? 0x4f6b12 : 0xa8203c, WAVE_INTRO_SECONDS);
            this.flashWash(n === 4 ? ROSE : n === 3 ? ACID : 0xff5a3c, 0.16, 0.7);
          } else {
            const kind = bossOf(run, e.wave);
            const boss = kind ? `BOSS: ${BOSS_NAMES[kind].toUpperCase()}` : null;
            this.banner('wave', `WAVE ${e.wave + 1}`, boss, kind ? 0xa8203c : 0x6a1a8a, WAVE_INTRO_SECONDS);
          }
          break;
        }
        case 'bossPhase': {
          const kind = run.boss?.kind;
          const label = kind ? bossPhaseLabel(kind, e.phase) : null;
          this.banner('phase', label ?? `PHASE ${e.phase}`, kind ? BOSS_NAMES[kind].toUpperCase() : null, 0xa8203c, PHASE_SECONDS);
          this.flashWash(0xff5a5a, 0.22, 0.4);
          break;
        }
        case 'synergyUnlocked': {
          const t = synergyToast(e.synergy);
          this.banner('synergy', t.text, t.sub, 0x8a6a10, SYNERGY_SECONDS);
          break;
        }
        case 'alienHit': {
          const p = toPixel(e.x, e.y);
          fx.burst({ x: p.px, y: p.py, count: 2, speed: 14, life: 0.18, colours: [0xffffff, 0xfff27a] });
          break;
        }
        case 'alienKilled': {
          const p = toPixel(e.x, e.y);
          const size = ALIEN_SPECS[e.kind].hp;
          fx.burst({ x: p.px, y: p.py, count: 7 + size * 3, speed: 22 + size * 3, life: 0.5, colours: killColours(e.kind), spreadX: 1.5, spreadY: 1 });
          fx.ring(p.px, p.py, 3, 10 + size * 2, 0.2, 0xfff27a);
          break;
        }
        case 'alienSplit': {
          const p = toPixel(e.x, e.y);
          fx.burst({ x: p.px, y: p.py, count: 8, speed: 20, life: 0.35, colours: [0xff8a3d, 0xffe14f, 0xc0392b, 0xffffff] });
          break;
        }
        case 'blast': {
          const p = toPixel(e.x, e.y);
          fx.ring(p.px, p.py, e.radius * 0.3, e.radius, 0.3, 0xffd36a);
          fx.burst({ x: p.px, y: p.py, count: 10, speed: 28, life: 0.4, colours: FIRE });
          break;
        }
        case 'chainSpark': {
          const a = toPixel(e.fromX, e.fromY);
          const b = toPixel(e.toX, e.toY);
          fx.arc(a.px, a.py, b.px, b.py, 0.16, ARC_COLOURS);
          break;
        }
        case 'queenShuffle':
          this.queenFlicker = 0.3;
          if (run.boss) for (const x of [e.x, ...e.decoys]) { const p = toPixel(x, run.boss.y); fx.burst({ x: p.px, y: p.py, count: 4, speed: 12, life: 0.3, colours: [0xffffff, 0xeae0f5, 0x9a7ac8] }); }
          break;
        case 'wyrmDive': {
          if (e.state === 'mark') {
            this.wyrmMarkLeft = WYRM_MARK_SECONDS + WYRM_DOWN_SECONDS;
            this.wyrmMarkX = e.x;
          } else {
            this.wyrmMarkLeft = 0;
            const p = toPixel(e.x, e.y);
            fx.burst({ x: p.px, y: p.py, count: 10, speed: 26, life: 0.4, colours: WYRM_COLOURS });
          }
          break;
        }
        case 'mirageHit': {
          const p = toPixel(e.x, e.y);
          fx.burst({ x: p.px, y: p.py, count: 4, speed: 14, life: 0.25, colours: [0xffffff, 0xeae0f5, 0x9a7ac8] });
          break;
        }
        case 'bossPartHit':
        case 'coreBlocked': {
          if (e.type === 'coreBlocked') this.bossShieldFlash = 0.2;
          const p = toPixel(e.x, e.y);
          const blocked = e.type === 'coreBlocked';
          fx.burst({ x: p.px, y: p.py, count: blocked ? 4 : 3, speed: 16, life: 0.2, colours: blocked ? [0xffffff, 0x9dfafd, 0x52ddeb] : [0xffffff, 0xfff27a, 0xffb04f] });
          break;
        }
        case 'bossPartDestroyed': {
          const p = toPixel(e.x, e.y);
          if (run.boss?.kind === 'hiveHeart') {
            // A vein bursts: blood sprays, then it drips.
            fx.burst({ x: p.px, y: p.py, count: 26, speed: 32, life: 0.7, colours: BLOOD, spreadX: 4, spreadY: 1 });
            fx.burst({ x: p.px, y: p.py, count: 10, speed: 12, life: 0.8, colours: BLOOD.slice(1), gravity: 26, spreadX: 4, spreadY: 1 });
            fx.ring(p.px, p.py, 6, 36, 0.35, 0xff3b5c);
            break;
          }
          fx.burst({ x: p.px, y: p.py, count: 26, speed: 34, life: 0.7, colours: FIRE, spreadX: 3, spreadY: 1.5 });
          fx.ring(p.px, p.py, 6, 40, 0.35, 0xff8a45);
          break;
        }
        case 'heartBeat': {
          // The heart swells and a faint ring goes out with the shots' ring.
          const p = toPixel(e.x, e.y);
          this.heartPulse = HEART_PULSE_SECONDS;
          fx.ring(p.px, p.py, 16, e.phase >= 3 ? 52 : 44, 0.45, e.phase >= 3 ? 0x8a2a1c : 0x7a1f3c);
          break;
        }
        case 'bossKilled': {
          const p = toPixel(e.x, e.y);
          if (run.boss?.kind === 'hiveHeart') {
            // The heart bursts: a spray of blood and gore, a double shock ring, a red flash.
            fx.burst({ x: p.px, y: p.py, count: 150, speed: 58, life: 1.4, colours: HEART_DEATH, spreadX: 10, spreadY: 4, drag: 1.0 });
            fx.burst({ x: p.px, y: p.py, count: 40, speed: 22, life: 1.2, colours: BLOOD, spreadX: 12, spreadY: 4, gravity: 22 });
            fx.ring(p.px, p.py, 8, 140, 0.6, 0xffffff);
            fx.ring(p.px, p.py, 4, 110, 0.7, 0xff3b5c, 0.1);
            fx.ring(p.px, p.py, 2, 80, 0.75, 0xff8a45, 0.22);
            fx.ring(p.px, p.py, 2, 50, 0.8, 0x8a1230, 0.34);
            this.flashWash(0xff3b5c, 0.5, 0.55);
            break;
          }
          fx.burst({ x: p.px, y: p.py, count: 110, speed: 52, life: 1.2, colours: DEATH_BURST, spreadX: 14, spreadY: 4, drag: 1.1 });
          fx.ring(p.px, p.py, 8, 130, 0.55, 0xffffff);
          fx.ring(p.px, p.py, 4, 100, 0.65, 0xff56da, 0.12);
          fx.ring(p.px, p.py, 2, 70, 0.7, 0xff8a45, 0.24);
          this.flashWash(0xffffff, 0.55, 0.45);
          break;
        }
        case 'playerHit': {
          const player = run.players[e.playerId];
          this.shipFlash.set(e.playerId, 0.45);
          this.edge = { colour: 0xff2a2a, alpha: 0.75, age: 0, life: 0.5 };
          if (player) {
            const p = toPixel(player.x, SHIP_Y + SHIP_BOX_OFFSET_Y);
            fx.burst({ x: p.px, y: p.py, count: e.livesLeft <= 0 ? 60 : 16, speed: e.livesLeft <= 0 ? 40 : 26, life: 0.8, colours: SHIP_BURST, spreadX: 2, spreadY: 1.5 });
            if (e.livesLeft <= 0) fx.ring(p.px, p.py, 6, 60, 0.5, 0xffffff);
          }
          break;
        }
        case 'shieldHit': {
          const player = run.players[e.playerId];
          if (!player) break;
          const p = toPixel(player.x, SHIP_Y + SHIP_BOX_OFFSET_Y);
          fx.burst({ x: p.px, y: p.py - 1, count: 10, speed: 22, life: 0.3, colours: [0xffffff, 0x9dfafd, 0x52ddeb] });
          fx.ring(p.px, p.py, 8, 20, 0.2, 0x9dfafd);
          break;
        }
        case 'bunkerHit': {
          const p = toPixel(e.x, e.y);
          fx.burst({ x: p.px, y: p.py, count: 3, speed: 9, life: 0.35, colours: [0x7af0c8, 0x3fd6a0, 0x1f7a66], gravity: 18 });
          break;
        }
        case 'shotReflected': {
          const p = toPixel(e.x, e.y);
          fx.burst({ x: p.px, y: p.py, count: 6, speed: 18, life: 0.25, colours: [0xffffff, 0x9dfafd, 0x52ddeb] });
          fx.ring(p.px, p.py, 3, 12, 0.18, 0x9dfafd);
          break;
        }
        case 'wellConsumed': {
          const p = toPixel(e.x, e.y);
          fx.burst({ x: p.px, y: p.py, count: 8, speed: 14, life: 0.4, colours: WELL_SPARK });
          break;
        }
        case 'pickupCollected': {
          const player = run.players[e.playerId];
          if (!player) break;
          const p = toPixel(player.x, SHIP_Y + SHIP_BOX_OFFSET_Y);
          const c = POWER_UP_COLOUR[e.kind];
          fx.burst({ x: p.px, y: p.py, count: 12, speed: 24, life: 0.45, colours: [0xffffff, c, darken(c, 0.4)] });
          fx.ring(p.px, p.py, 6, 26, 0.3, c);
          break;
        }
        case 'specialFired':
          this.specialEffect(e.special, e.x, e.y);
          break;
        case 'alienWarped': {
          const from = toPixel(e.fromX, e.fromY);
          const to = toPixel(e.toX, e.toY);
          const rows = ALIEN_SPRITES.warper[0];
          // A teal trail of afterimages from where it was to where it is, then a puff at each end.
          for (let g = 0; g < 4; g++) {
            const k = g / 4;
            fx.ghost(from.px + (to.px - from.px) * k, from.py + (to.py - from.py) * k, rows, WARPER_TEAL, 0.7 - g * 0.15, 0.3 + g * 0.04, g * 0.03);
          }
          fx.burst({ x: from.px, y: from.py, count: 8, speed: 18, life: 0.35, colours: [0xffffff, WARPER_TEAL, 0xa46bff, 0x4a2a8a] });
          fx.ring(from.px, from.py, 2, 12, 0.22, WARPER_TEAL);
          fx.ring(to.px, to.py, 18, 4, 0.25, WARPER_TEAL);
          break;
        }
        case 'mendPulse': {
          const m = toPixel(e.x, e.y);
          fx.ring(m.px, m.py, 4, 36, 0.45, MEND_GREEN);
          fx.ring(m.px, m.py, 2, 22, 0.35, 0xd8ffe8, 0.06);
          fx.burst({ x: m.px, y: m.py, count: 6, speed: 12, life: 0.4, colours: [0xffffff, MEND_GREEN, 0x1f9e63] });
          for (const h of e.healed) {
            const t = toPixel(h.x, h.y);
            fx.arc(m.px, m.py, t.px, t.py, 0.4, [0xffffff, 0xd8ffe8, MEND_GREEN, 0x1f9e63], 0.7);
            // Green sparks drifting up off the healed alien.
            fx.burst({ x: t.px, y: t.py, count: 4, speed: 8, life: 0.55, colours: [0xffffff, MEND_GREEN, 0x1f9e63], gravity: -14, spreadX: 1.5, spreadY: 0.5 });
          }
          break;
        }
        case 'eggHatched': {
          const p = toPixel(e.x, e.y);
          fx.burst({ x: p.px, y: p.py, count: 10, speed: 20, life: 0.4, colours: [0xffffff, 0xeae0f5, 0xd98aae, 0x8a3f64], gravity: 30 });
          fx.ring(p.px, p.py, 1, 7, 0.2, 0xeae0f5);
          break;
        }
        case 'stingerFired': {
          const p = toPixel(e.x, e.y);
          fx.burst({ x: p.px, y: p.py, count: 5, speed: 14, life: 0.25, colours: [0xffffff, ROSE] });
          break;
        }
        case 'resinWall': {
          if (e.state !== 'grow') break;
          const edge = e.side < 0 ? 1 : FIELD_PX_W - 2;
          const y = toPixel(0, SHIP_Y).py;
          fx.burst({ x: edge, y, count: 10, speed: 18, life: 0.4, colours: [RESIN_LIGHT, RESIN, RESIN_DARK], gravity: 20, spreadY: 3 });
          break;
        }
        case 'reinforcements': {
          // The new row arrives from the top: a curtain of rose sparks along the top edge.
          for (let i = 0; i < 6; i++) fx.burst({ x: (FIELD_PX_W * (i + 0.5)) / 6, y: 1, count: 3, speed: 10, life: 0.5, colours: [0xffffff, ROSE, 0x9a7ac8], gravity: 18 });
          break;
        }
        case 'mineBurst': {
          const p = toPixel(e.x, e.y);
          if (e.cause === 'shot') {
            fx.burst({ x: p.px, y: p.py, count: 24, speed: 36, life: 0.55, colours: FIRE, spreadX: 1.5, spreadY: 1 });
            fx.burst({ x: p.px, y: p.py, count: 8, speed: 30, life: 0.5, colours: [MINE_STEEL, 0x6c6a88], gravity: 30 });
            fx.ring(p.px, p.py, e.radius * 0.25, e.radius, 0.3, 0xffd36a);
            fx.ring(p.px, p.py, e.radius * 0.15, e.radius * 0.7, 0.25, 0xffffff, 0.04);
          } else if (e.cause === 'bunker') {
            fx.burst({ x: p.px, y: p.py, count: 10, speed: 16, life: 0.45, colours: [0xffffff, ACID, 0x7d8f2a], gravity: 22 });
            fx.ring(p.px, p.py, 2, e.radius * 1.2, 0.2, ACID);
          } else {
            fx.burst({ x: p.px, y: p.py, count: 20, speed: 32, life: 0.5, colours: FIRE, spreadX: 1.5, spreadY: 1 });
            fx.ring(p.px, p.py, e.radius * 0.3, e.radius * 1.3, 0.3, 0xff8a45);
            fx.ring(p.px, p.py, e.radius * 0.2, e.radius, 0.25, 0xffffff, 0.04);
          }
          break;
        }
        case 'acidColumn': {
          if (e.state !== 'rain') break;
          // The rain starts: a spatter along the top of the column.
          const p = toPixel(e.x, FIELD_HEIGHT / 2);
          fx.burst({ x: p.px, y: p.py + 1, count: 8, speed: 14, life: 0.3, colours: [0xffffff, ACID, 0x7d8f2a], gravity: 20, spreadX: (e.halfWidth / ART_PER_PX_X) * 0.9 });
          break;
        }
        default:
          break;
      }
    }
  }

  private specialEffect(special: SpecialId, x: number, y: number): void {
    const fx = this.fx;
    const p = toPixel(x, y);
    switch (special) {
      case 'pulseBomb':
        fx.ring(p.px, p.py, 6, 400, 0.6, 0xd3f1ff);
        fx.ring(p.px, p.py, 4, 300, 0.7, 0x52ddeb, 0.08);
        this.flashWash(0x9dfafd, 0.25, 0.35);
        break;
      case 'shieldBurst':
        fx.ring(p.px, p.py, 8, 36, 0.35, 0x9dfafd);
        fx.burst({ x: p.px, y: p.py, count: 16, speed: 22, life: 0.5, colours: [0xffffff, 0x9dfafd, 0x52ddeb] });
        break;
      case 'timeStop':
        fx.ring(p.px, p.py, 6, 380, 0.7, 0xffffff);
        this.flashWash(0xd3f1ff, 0.4, 0.45);
        break;
      case 'missileSwarm':
        fx.burst({ x: p.px, y: p.py - 3, count: 22, speed: 34, life: 0.5, colours: [0xffffff, 0xffe164, 0xff8a45], angle: Math.PI / 2, cone: Math.PI * 0.9 });
        fx.ring(p.px, p.py, 4, 24, 0.25, 0xffe164);
        break;
      case 'gravityWell':
        fx.ring(p.px, p.py, 50, 6, 0.45, 0xac55f7);
        fx.burst({ x: p.px, y: p.py, count: 16, speed: 24, life: 0.5, colours: WELL_SPARK });
        break;
    }
  }

  private banner(slot: BannerSlot, title: string, sub: string | null, bar: Rgb, life: number): void {
    this.banners.set(slot, { title, sub, bar, row: BANNER_ROWS[slot], age: 0, life, letterSpaced: slot !== 'synergy' });
  }

  private flashWash(colour: Rgb, alpha: number, life: number): void {
    this.wash = { colour, alpha, age: 0, life };
  }

  /** Draws everything for this run; `dt` is the seconds since the last draw (0 while paused). */
  draw(frame: Frame, layout: Layout, run: RunState, hud: HudInfo, dt: number): void {
    dt = Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 0;
    this.age(dt, run);

    const cv = new Canvas(frame, layout.fieldCol, layout.fieldRow * 2);
    const mood = this.mood(run);

    this.drawBackground(cv, mood);
    this.drawWell(cv, run);
    this.drawBossBeams(cv, run, mood);
    this.drawBunkers(cv, run);
    this.drawPickups(frame, layout, run, mood.time);
    this.drawLasers(cv, run);
    this.drawAliens(cv, run, mood);
    this.drawMines(cv, run);
    this.drawBoss(cv, run, mood);
    this.drawAcid(cv, run);
    this.drawResinWalls(cv, run);
    for (const player of run.players) this.drawShip(cv, run, player);
    this.drawShots(cv, run, mood);
    this.fx.draw(cv);
    this.drawFlashes(cv, mood);

    if (hud.demo) return;
    this.drawWalls(frame, layout, mood);
    this.drawTopLine(frame, layout, run, hud);
    this.drawBottomLine(frame, layout, run, hud);
    this.drawBossBar(frame, layout, run);
    this.drawLeftPanel(frame, layout, run);
    this.drawRightPanel(frame, layout, hud);
    this.drawBanners(frame, layout);
  }

  private age(dt: number, run: RunState): void {
    this.fx.update(dt);
    // Time Stop freezes the stars, the slow power-up halves them.
    this.starTime += dt * (run.freeze > 0 ? 0 : run.slow > 0 ? 0.5 : 1);
    for (const [slot, b] of this.banners) {
      b.age += dt;
      if (b.age >= b.life) this.banners.delete(slot);
    }
    for (const [id, t] of this.shipFlash) {
      if (t - dt <= 0) this.shipFlash.delete(id);
      else this.shipFlash.set(id, t - dt);
    }
    this.edge.age += dt;
    this.wash.age += dt;
    this.heartPulse = Math.max(0, this.heartPulse - dt);
    this.queenFlicker = Math.max(0, this.queenFlicker - dt);
    this.wyrmMarkLeft = Math.max(0, this.wyrmMarkLeft - dt);
    this.bossShieldFlash = Math.max(0, this.bossShieldFlash - dt);
  }

  private mood(run: RunState): Mood {
    const frozen = run.freeze > 0;
    const slowed = !frozen && run.slow > 0;
    const stunned = run.stun > 0 || (run.boss?.stun ?? 0) > 0;
    const flicker = Math.floor(run.time * 14) % 2 === 0;
    const tint = (c: Rgb): Rgb => {
      if (frozen) return mix(c, 0x9dfafd, 0.5);
      if (stunned && flicker) return mix(c, 0xffe164, 0.55);
      if (slowed) return mix(c, 0x9b7bff, 0.35);
      return c;
    };
    return { sector: waveSector(run.wave), frozen, slowed, stunned, tint, time: run.time };
  }

  // Field ---------------------------------------------------------------------------------------

  private drawBackground(cv: Canvas, m: Mood): void {
    const [top, bottom] = m.frozen ? SKY.frozen : m.slowed ? SKY.slow : skyFor(m.sector);
    for (let y = 0; y < FIELD_PX_H; y++) {
      const t = y / (FIELD_PX_H - 1);
      const c = mix(top, bottom, t * t * 0.7);
      for (let x = 0; x < FIELD_PX_W; x++) cv.set(x, y, c);
    }
    for (const s of this.stars) {
      const layer = STAR_LAYERS[s.layer];
      const y = (s.y + this.starTime * layer.speed) % FIELD_PX_H;
      const normal = !m.frozen && !m.slowed;
      let c: Rgb = normal && m.sector === 2 ? layer.warm : normal && m.sector === 3 ? layer.acid : normal && m.sector === 4 ? layer.royal : layer.cool;
      if (m.frozen) c = mix(c, 0xd3f1ff, 0.55);
      else if (m.slowed) c = mix(c, 0x52ddeb, 0.5);
      // The near stars twinkle.
      if (s.layer === 2) c = mix(darken(c, 0.35), c, 0.5 + 0.5 * Math.sin(m.time * 3 + s.phase));
      cv.set(s.x, y, c);
    }
  }

  private drawWell(cv: Canvas, run: RunState): void {
    const well = run.well;
    if (!well) return;
    const { px, py } = toPixel(well.x, well.y);
    const age = WELL_SECONDS - well.timeLeft;
    const grow = Math.min(1, Math.max(0, age / 0.25));
    const collapse = Math.min(1, Math.max(0, well.timeLeft / 0.3));
    const scale = grow * collapse * collapse;
    if (scale <= 0) return;
    const t = run.time;
    const put = (ax: number, ay: number, c: Rgb, alpha = 1) => cv.blend(px + ax / ART_PER_PX_X, py - ay / ART_PER_PX_Y, c, alpha);

    // The pull's reach: a faint ring of dashes turning slowly.
    const reach = WELL_RADIUS * scale;
    for (let i = 0; i < 48; i++) {
      if ((i + Math.floor(t * 6)) % 3 !== 0) continue;
      const a = (i / 48) * Math.PI * 2;
      put(Math.cos(a) * reach, Math.sin(a) * reach, 0x5b3fd0, 0.7);
    }
    // Four spiral arms winding into the core, bright near the middle.
    for (let arm = 0; arm < 4; arm++) {
      for (let r = 7; r < 46; r += 0.9) {
        const a = arm * (Math.PI / 2) + t * 2.6 - r * 0.11;
        const u = (r - 7) / 39;
        const c = u < 0.25 ? 0xffffff : u < 0.55 ? 0xff56da : u < 0.8 ? 0xac55f7 : 0x5b3fd0;
        put(Math.cos(a) * r * scale, Math.sin(a) * r * scale, c, 1 - u * 0.55);
      }
    }
    // The core: a dark disc with a bright rim that throbs.
    const rim = (7 + Math.sin(t * 9) * 1.2) * scale;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      put(Math.cos(a) * rim, Math.sin(a) * rim, 0xffffff);
    }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cv.set(px + dx, py + dy, 0x07040f);
  }

  private drawBunkers(cv: Canvas, run: RunState): void {
    for (const b of run.bunkers) {
      // The bunker snaps to the pixel grid (20 x 10 art pixels become 7 x 3 terminal pixels), so
      // it keeps one shape wherever it sits. Each terminal pixel is how much of its patch of the
      // mask is left: solid while most of it stands, rubble when little does, gone when almost nothing.
      const w = Math.max(1, Math.round(b.width / ART_PER_PX_X));
      const h = Math.max(1, Math.round(b.height / ART_PER_PX_Y));
      const left = Math.round(toPixel(b.x, 0).px + (b.width / ART_PER_PX_X - w) / 2);
      const top = Math.round(toPixel(0, b.y + b.height).py + (b.height / ART_PER_PX_Y - h) / 2);
      const solid = new Float32Array(w * h);
      const total = new Float32Array(w * h);
      for (let row = 0; row < b.height; row++) {
        const cy = h - 1 - Math.min(h - 1, Math.floor((row * h) / b.height));
        for (let col = 0; col < b.width; col++) {
          const i = cy * w + Math.min(w - 1, Math.floor((col * w) / b.width));
          total[i]++;
          if (bunkerPixelSolid(b, col, row)) solid[i]++;
        }
      }
      const cover = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : solid[y * w + x] / Math.max(1, total[y * w + x]));
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const c = cover(x, y);
          if (c < 0.3) continue;
          const exposed = cover(x, y - 1) < 0.3;
          const colour = c >= 0.85 ? (exposed ? BUNKER_TOP : BUNKER_BODY) : c >= 0.6 ? BUNKER_UNDER : darken(BUNKER_UNDER, 0.4);
          cv.set(left + x, top + y, colour);
        }
      }
    }
  }

  private drawPickups(frame: Frame, layout: Layout, run: RunState, time: number): void {
    for (const p of run.pickups) {
      const { px, py } = toPixel(p.x, p.y);
      // A pickup is three cells wide and one cell tall: the letter sits in the middle cell.
      const col = Math.round(px - 1.5);
      const row = Math.floor(py / 2);
      if (col < 0 || col + 2 >= FIELD_COLS || row < 0 || row >= FIELD_ROWS) continue;
      const base = POWER_UP_COLOUR[p.kind];
      const bright = mix(base, 0xffffff, 0.35 + 0.3 * Math.sin(time * 8 + p.id));
      const fc = layout.fieldCol + col;
      const fr = layout.fieldRow * 2 + row * 2;
      for (const dx of [0, 2]) {
        frame.pixel(fc + dx, fr, bright);
        frame.pixel(fc + dx, fr + 1, darken(base, 0.35));
      }
      frame.text(fc + 1, layout.fieldRow + row, POWER_UP_LETTER[p.kind], 0x07040f, bright, true);
    }
  }

  private drawLasers(cv: Canvas, run: RunState): void {
    for (const beam of run.beams) {
      const x = toPixel(beam.x, 0).px;
      const top = toPixel(0, beam.topY).py;
      const bottom = toPixel(0, SHIP_TOP).py;
      const flow = Math.floor(run.time * 40);
      for (let py = Math.floor(top); py < bottom; py++) {
        const k = (py + flow) % 3;
        cv.set(x, py, k === 0 ? 0xffffff : k === 1 ? 0x9dfafd : 0x52ddeb);
        if ((py + flow) % 2 === 0) {
          cv.blend(x - 1, py, 0x52ddeb, 0.55);
          cv.blend(x + 1, py, 0x52ddeb, 0.55);
        }
      }
      // Where it lands.
      cv.set(x, top, 0xffffff);
      cv.blend(x - 1, top, 0x9dfafd, 0.8);
      cv.blend(x + 1, top, 0x9dfafd, 0.8);
    }
  }

  private drawAliens(cv: Canvas, run: RunState, m: Mood): void {
    for (const a of run.aliens) {
      const spec = ALIEN_SPECS[a.kind];
      const frames = ALIEN_SPRITES[a.kind];
      const { px, py } = toPixel(a.x, a.y);
      const frameIndex = Math.floor(run.time * 3) % 2;
      if (a.warp !== undefined && a.warp > 0) {
        this.drawWarpingIn(cv, a.warp, frames[frameIndex], px, py, run.time);
        continue;
      }
      let pal = alienPalette(a.kind, a.hp, spec.hp, a.flash > 0, m.tint);
      // A Mender about to pulse brightens.
      if (a.kind === 'mender' && a.flash <= 0 && (a.mendTimer ?? MEND_INTERVAL) < 0.45 && Math.floor(run.time * 16) % 2 === 0) {
        pal = { ...pal, b: m.tint(lighten(MEND_GREEN, 0.35)), h: m.tint(0xffffff), d: m.tint(MEND_GREEN) };
      }
      let x = px;
      // An Egg in its last two seconds cracks rose and rocks from side to side, faster as it goes.
      if (a.kind === 'egg' && a.hatch !== undefined && a.hatch < EGG_CRACK_SECONDS && a.flash <= 0) {
        pal = { ...pal, d: m.tint(ROSE) };
        x += Math.floor(run.time * (6 + (EGG_CRACK_SECONDS - a.hatch) * 6)) % 2 === 0 ? -1 : 1;
      }
      if (a.kind === 'stinger' && a.aim) this.drawStingLine(cv, px, py, a.aim.angle, a.aim.timeLeft, run.time);
      drawSpriteCentred(cv, frames[frameIndex], x, py, pal);
    }
  }

  /**
   * A Stinger's aim: a dashed rose line from its tail down to the field's bottom along the angle it
   * will fire at, blinking faster as the shot nears.
   */
  private drawStingLine(cv: Canvas, px: number, py: number, angle: number, timeLeft: number, time: number): void {
    const u = Math.min(1, Math.max(0, 1 - timeLeft / STING_AIM_SECONDS));
    const on = (time * (3 + 9 * u)) % 1 < 0.6;
    const alpha = on ? 0.45 + 0.5 * u : 0.15;
    const ux = Math.cos(angle) / ART_PER_PX_X;
    const uy = -Math.sin(angle) / ART_PER_PX_Y;
    const step = 1 / Math.max(Math.abs(ux), Math.abs(uy));
    const crawl = Math.floor(time * 12);
    for (let i = 2; i < 200; i++) {
      const x = Math.round(px + ux * step * i);
      const y = Math.round(py + 2 + uy * step * i);
      if (y >= FIELD_PX_H || x < 0 || x >= FIELD_PX_W) break;
      if (Math.floor((i - crawl) / 2) % 2 === 0) cv.blend(x, y, ROSE, alpha);
    }
  }

  /** Resin walls: an amber slab from the side over the ship's rows, with a light lip; a blinking edge marker while 'warn'. */
  private drawResinWalls(cv: Canvas, run: RunState): void {
    const top = Math.round(toPixel(0, SHIP_Y + 20).py);
    for (const wall of run.walls) {
      if (wall.state === 'warn') {
        const u = Math.min(1, Math.max(0, 1 - wall.timeLeft / WALL_WARN_SECONDS));
        if ((run.time * (3 + 9 * u)) % 1 >= 0.6) continue;
        const x = wall.side < 0 ? 0 : FIELD_PX_W - 1;
        for (let y = top; y < FIELD_PX_H; y++) cv.blend(x, y, RESIN_LIGHT, y % 2 === 0 ? 0.9 : 0.4);
        continue;
      }
      const cols = Math.round(wall.width / ART_PER_PX_X);
      if (cols <= 0) continue;
      for (let i = 0; i < cols; i++) {
        const x = wall.side < 0 ? i : FIELD_PX_W - 1 - i;
        const lip = i === cols - 1;
        for (let y = top; y < FIELD_PX_H; y++) {
          // Honeycomb: darker cells in a staggered pattern.
          const cell = (Math.floor(y / 2) + (i % 2)) % 3 === 0;
          cv.set(x, y, lip ? RESIN_LIGHT : cell ? RESIN_DARK : RESIN);
        }
        cv.set(x, top - 1, lip ? RESIN : RESIN_LIGHT);
      }
    }
  }

  /** A Warper arriving at its new slot: it flickers between teal and white while four specks close in on it. */
  private drawWarpingIn(cv: Canvas, warp: number, rows: readonly string[], px: number, py: number, time: number): void {
    const u = Math.min(1, Math.max(0, warp / WARP_SECONDS)); // 1 as it lands, 0 when done
    const on = Math.floor(time * 30) % 2 === 0;
    const body = on ? WARPER_TEAL : mix(WARPER_TEAL, 0xffffff, 0.7);
    const pal = { h: 0xffffff, b: mix(0xa46bff, body, 0.35 + 0.65 * u), d: darken(body, 0.35), e: 0xffffff, t: 0xffffff, w: 0xffffff };
    // It solidifies: the last third of the warp-in shows it every frame.
    if (on || u < 0.35) drawSpriteCentred(cv, rows, px, py, pal);
    else for (let j = 0; j < rows.length; j++) cv.blend(px + (j % 2 ? 2 : -2), py - 1 + j, WARPER_TEAL, 0.6);
    const r = u * 5;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) cv.blend(px + dx * (r + 3), py + dy * (r * 0.7 + 2), WARPER_TEAL, 0.5 + 0.5 * u);
  }

  private drawMines(cv: Canvas, run: RunState): void {
    for (const mine of run.mines) {
      const { px, py } = toPixel(mine.x, mine.y);
      const lit = Math.floor(run.time * 3 + mine.id) % 2 === 0;
      const pal = { h: lighten(MINE_STEEL, 0.4), s: MINE_STEEL, d: darken(MINE_STEEL, 0.5), r: MINE_RED, R: darken(MINE_RED, 0.62) };
      // The light's glow.
      if (lit) {
        cv.blend(px - 2, py - 1, MINE_RED, 0.18);
        cv.blend(px + 2, py - 1, MINE_RED, 0.18);
        cv.blend(px, py - 2, MINE_RED, 0.3);
      }
      drawSpriteCentred(cv, lit ? MINE_SPRITE : MINE_SPRITE_OFF, px, py, pal);
    }
  }

  /** Acid columns: a dashed gold marker (and faint guide) while 'warn', falling green streaks in a dim curtain while 'rain'. */
  private drawAcid(cv: Canvas, run: RunState): void {
    for (const col of run.acid) {
      const half = col.halfWidth || ACID_HALF_WIDTH;
      const left = Math.round(toPixel(col.x - half, 0).px);
      const right = Math.max(left + 1, Math.round(toPixel(col.x + half, 0).px));
      // Down to the ship's row, or to the top of a bunker in the column's middle, which shelters
      // what's under it (as the sim does).
      const shelter = run.bunkers.length > 0 ? beamStopY(run.bunkers, col.x, FIELD_HEIGHT / 2, 'down') : null;
      const bottom = Math.round(toPixel(0, shelter ?? SHIP_Y).py);
      const t = run.time;
      if (col.state === 'warn') {
        const blink = 0.55 + 0.45 * Math.sin(t * 24);
        // The marker: a dashed bar on the top two rows, marching.
        for (let x = left; x < right; x++) {
          const on = Math.floor((x + Math.floor(t * 10)) / 2) % 2 === 0;
          cv.blend(x, 0, GOLD3, on ? blink : 0.25);
          cv.blend(x, 1, GOLD3, on ? 0.35 * blink : 0.1);
        }
        // Brackets at the ends, and a faint guide down both edges and a tint between.
        cv.blend(left, 2, GOLD3, 0.7);
        cv.blend(right - 1, 2, GOLD3, 0.7);
        for (let y = 3; y <= bottom; y++) {
          if (y % 3 === 0) {
            cv.blend(left, y, GOLD3, 0.22);
            cv.blend(right - 1, y, GOLD3, 0.22);
          }
        }
        for (let y = 2; y <= bottom; y++) for (let x = left + 1; x < right - 1; x++) cv.blend(x, y, GOLD3, 0.025);
      } else {
        // Fade in over the first 0.1 s and out over the last 0.2 s.
        const alpha = Math.min(1, col.timeLeft / 0.2);
        for (let y = 0; y <= bottom; y++) {
          for (let x = left; x < right; x++) cv.blend(x, y, ACID, 0.1 * alpha);
          if (y % 2 === 0) {
            cv.blend(left, y, ACID, 0.3 * alpha);
            cv.blend(right - 1, y, ACID, 0.3 * alpha);
          }
        }
        // Streaks: each column of pixels has one or two falling at their own speeds.
        for (let x = left; x < right; x++) {
          for (let k = 0; k < 3; k++) {
            const seed = (x * 7 + k * 13 + col.id * 5) % 11;
            const speed = 70 + seed * 9;
            const length = 4 + (seed % 4);
            const head = (t * speed + seed * 17 + k * 40) % (bottom + length);
            for (let i = 0; i < length; i++) {
              const y = head - i;
              if (y < 0 || y > bottom) continue;
              cv.blend(x, y, i === 0 ? 0xeaff9a : ACID, (i === 0 ? 1 : 0.9 - i * 0.16) * alpha);
            }
          }
        }
        // Splash where the rain lands.
        for (let x = left; x < right; x++) {
          if (Math.floor(t * 20 + x) % 3 === 0) cv.blend(x, bottom + 1, ACID, 0.7 * alpha);
        }
      }
    }
  }

  private drawShip(cv: Canvas, run: RunState, player: PlayerState): void {
    if (!isAlive(player)) return;
    const { px, py } = toPixel(player.x, SHIP_Y + SHIP_BOX_OFFSET_Y);
    const bursting = isBursting(player);
    const colour = SHIP_COLOUR[player.ship];

    // A Shield Burst: a bright, pulsing bubble. Spare shield hits: a faint dotted one.
    if (bursting) {
      const pulse = 0.5 + 0.5 * Math.sin(run.time * 14);
      for (let y = -5; y <= 5; y++) {
        for (let x = -6; x <= 6; x++) {
          const d = Math.hypot(x / 5.2, y / 4);
          if (d <= 1) cv.blend(px + x, py + y, 0x52ddeb, 0.14);
          if (d > 0.82 && d <= 1.05) cv.blend(px + x, py + y, mix(0x52ddeb, 0xffffff, pulse), 0.9);
        }
      }
    } else if (player.shield > 0) {
      for (let i = 0; i < 20; i++) {
        if (i % 2 === 1) continue;
        const a = (i / 20) * Math.PI * 2;
        cv.blend(px + Math.cos(a) * 4.8, py + Math.sin(a) * 3.6, 0x52ddeb, 0.6);
      }
    }

    // Wingmen and the helper drone.
    for (const wx of wingmanXs(player)) {
      const w = toPixel(wx, SHIP_Y + SHIP_BOX_OFFSET_Y);
      drawSpriteCentred(cv, WINGMAN_SPRITE, w.px, w.py + 0.5, { h: lighten(colour, 0.4), b: darken(colour, 0.15), d: darken(colour, 0.5) });
    }
    if (hasPowerUp(player, 'helper')) {
      const h = helperPosition(player, run.time);
      const hp = toPixel(h.x, h.y);
      drawSpriteCentred(cv, HELPER_SPRITE, hp.px, hp.py, { h: 0xd3f1ff, b: 0x4fff9b, d: 0x1f9e63 });
    }

    const rows = SHIP_SPRITES[player.ship];
    const w = spriteWidth(rows);
    const left = Math.round(px - w / 2);
    const top = Math.round(py - rows.length / 2);
    const flashing = (this.shipFlash.get(player.id) ?? 0) > 0;
    // After a hit the ship blinks between full and dim while it can't be hurt.
    const blink = player.invulnerable > 0 && !bursting && Math.floor(run.time * 12) % 2 === 0;
    let pal = shipPalette(player.ship, blink ? (c) => darken(c, 0.65) : undefined);
    if (flashing && Math.floor(run.time * 20) % 2 === 0) pal = { h: 0xffffff, b: 0xffffff, d: 0xffffff, e: 0xffffff };
    drawSprite(cv, rows, left, top, pal);

    // Engine flames flicker below the hull.
    const flame = Math.floor(run.time * 24) % 2 === 0 ? 0xffd36a : 0xff6a3d;
    for (const col of SHIP_FLAMES[player.ship]) {
      cv.set(left + col, top + rows.length, blink ? darken(flame, 0.6) : flame);
      if (Math.floor(run.time * 24) % 3 === 0) cv.blend(left + col, top + rows.length + 1, 0xff6a3d, 0.5);
    }
  }

  private drawShots(cv: Canvas, run: RunState, m: Mood): void {
    for (const s of run.shots) this.drawShot(cv, s, m);
  }

  /**
   * One shot: a head pixel and a tail trailing back along its velocity, so even a fast shot is a
   * few pixels long and never vanishes between two frames.
   */
  private drawShot(cv: Canvas, s: Shot, m: Mood): void {
    const { px, py } = toPixel(s.x, s.y);
    if (!(px > -3 && px < FIELD_PX_W + 3 && py > -5 && py < FIELD_PX_H + 5)) return;
    const vx = s.vx / ART_PER_PX_X;
    const vy = -s.vy / ART_PER_PX_Y;
    const speed = Math.hypot(vx, vy);
    // The direction it travels in; a still shot points the way its side fires.
    const ux = speed > 1e-6 ? vx / speed : 0;
    const uy = speed > 1e-6 ? vy / speed : s.owner === 'player' ? -1 : 1;
    // Sideways, for the wide shots.
    const sx = Math.round(-uy);
    const sy = Math.round(ux);
    const hx = Math.floor(px);
    const hy = Math.floor(py);
    const put = (i: number, c: Rgb, side = 0) => cv.set(hx - Math.round(ux * i) + sx * side, hy - Math.round(uy * i) + sy * side, c);

    switch (s.kind) {
      case 'normal':
        if (s.tunnel) {
          // A Siege's heavy bolt: wide and orange.
          put(0, 0xffffff);
          put(1, 0xffd36a);
          put(2, 0xff8a45);
          put(0, 0xff8a45, -1);
          put(0, 0xff8a45, 1);
          break;
        }
        put(0, 0xffffff);
        put(1, 0x9dfafd);
        break;
      case 'overcharge':
        put(0, 0xffffff);
        put(1, 0xffe164);
        put(2, 0xffb04f);
        for (let i = 0; i < 3; i++) {
          put(i, 0xff8a45, -1);
          put(i, 0xff8a45, 1);
        }
        put(0, 0xffe164, -1);
        put(0, 0xffe164, 1);
        break;
      case 'lance':
        put(0, 0xffffff);
        put(1, 0xffffff);
        put(2, 0xffe164);
        put(3, 0xffb04f);
        put(1, 0x52ddeb, -1);
        put(1, 0x52ddeb, 1);
        break;
      case 'missile':
        put(0, 0xffffff);
        put(1, 0xffe164);
        put(2, 0xff8a45);
        put(3, 0x9391b9);
        put(4, 0x7869aa);
        break;
      case 'reflected':
        put(0, 0xffffff);
        put(1, 0x9dfafd);
        put(2, 0x52ddeb);
        put(1, 0x2a5b80, -1);
        put(1, 0x2a5b80, 1);
        break;
      case 'enemy':
        if (s.sting) {
          // A Stinger's bolt: longer, rose, with a white head.
          put(0, m.tint(0xffffff));
          put(1, m.tint(ROSE));
          put(2, m.tint(darken(ROSE, 0.4)));
          break;
        }
        put(0, m.tint(0xffb04f));
        put(1, m.tint(0xff4a3a));
        break;
    }
  }

  private drawFlashes(cv: Canvas, m: Mood): void {
    if (this.wash.life > 0 && this.wash.age < this.wash.life) {
      washField(cv, this.wash.colour, this.wash.alpha * (1 - this.wash.age / this.wash.life));
    }
    if (this.edge.life > 0 && this.edge.age < this.edge.life) {
      edgeGlow(cv, this.edge.colour, this.edge.alpha * (1 - this.edge.age / this.edge.life), 4);
    }
    // Time Stop and the slow field keep a steady icy or violet glow at the field's edge.
    if (m.frozen) edgeGlow(cv, 0x9dfafd, 0.2 + 0.06 * Math.sin(m.time * 6), 2);
    else if (m.slowed) edgeGlow(cv, 0x9b7bff, 0.2, 2);
  }

  // Bosses --------------------------------------------------------------------------------------

  private drawBoss(cv: Canvas, run: RunState, m: Mood): void {
    const boss = run.boss;
    if (!boss) return;
    if (boss.kind === 'hiveMind') this.drawHive(cv, run, boss, m);
    else if (boss.kind === 'hiveHeart') this.drawHeart(cv, run, boss, m);
    else if (boss.kind === 'hiveQueen') this.drawQueen(cv, run, boss, m);
    else if (boss.kind === 'hiveWyrm') this.drawWyrm(cv, run, boss, m);
    else this.drawBrood(cv, run, boss, m);
  }

  /**
   * The Hive Wyrm: round teal coils with bone bands and green vents strung behind a horned head
   * with acid eyes (a shot-off coil is gone), and a blinking red mark on the ships' row while a
   * dive is coming.
   */
  private drawWyrm(cv: Canvas, run: RunState, boss: BossState, m: Mood): void {
    const enraged = boss.phase >= 3;
    const tint = (c: Rgb) => m.tint(enraged ? mix(c, 0xff5a5a, 0.2) : c);
    const disc = (cx: number, cy: number, r: number, fn: (rx: number, ry: number) => Rgb | null) => {
      const tl = toPixel(cx - r - 4, cy + r + 4);
      const br = toPixel(cx + r + 4, cy - r - 4);
      for (let y = Math.floor(tl.py); y < Math.ceil(br.py); y++) {
        for (let x = Math.floor(tl.px); x < Math.ceil(br.px); x++) {
          const a = toArt(x, y);
          const c = fn(a.x - cx, a.y - cy);
          if (c !== null) cv.set(x, y, c);
        }
      }
    };
    // Tail first, so each coil overlaps the one behind it and the head is on top.
    const coils = boss.parts.filter((p) => p.kind === 'coil' && p.hp > 0);
    for (let i = coils.length - 1; i >= 0; i--) {
      const coil = coils[i];
      const r = coil.halfWidth * (1 - 0.03 * i);
      const white = coil.flash > 0;
      disc(boss.x + coil.dx, boss.y + coil.dy, r, (rx, ry) => {
        const d = Math.hypot(rx, ry);
        if (d > r) return Math.abs(rx) < 0.8 && ry > r - 0.5 && ry < r + 2.5 ? tint(0x10302a) : null; // its spine
        if (white) return 0xffffff;
        if (Math.abs(rx) < 1.2) return tint(0xd8e8b8);
        if (ry < -r * 0.4 && Math.abs(rx) < 2.4 && Math.floor(run.time * 3 + i) % 3 !== 0) return 0x9cff6a;
        return tint(d > r - 1.5 ? 0x1e5c48 : 0x2e8a6a);
      });
    }
    const head = boss.parts[boss.parts.length - 1];
    if (head.hp > 0) {
      const white = head.flash > 0;
      const blink = enraged && Math.floor(run.time * 4) % 2 === 0;
      const first = coils[0];
      // It looks the way it's going: away from the first coil.
      const facing = first && first.dx > 0 ? -1 : 1;
      disc(boss.x, boss.y, head.halfWidth, (rx0, ry) => {
        const rx = rx0 * facing;
        const inHead = (rx / 9) ** 2 + ((ry - 0.6) / 7) ** 2 <= 1;
        const horn = ry > 4 && ry < 10 && Math.abs(rx + 1 - (ry - 4) * 1.2) < 1.2;
        const jaw = ry < -4 && ry > -10 && rx > 2 && rx < 8 && Math.abs(rx - 5 + (ry + 4) * 0.3) < 1.6;
        if (!inHead && !horn && !jaw) return null;
        if (white) return 0xffffff;
        if (horn) return tint(0xd8e8b8);
        if (jaw) return tint(ry < -8 ? 0xd8e8b8 : 0x2e8a6a);
        if (Math.abs(ry - 1.6) < 1.3 && (Math.abs(rx - 4.4) < 1.5 || Math.abs(rx - 0.8) < 1.3)) return blink ? 0xffffff : 0x9cff6a;
        if (ry > 2.6 && ry < 4.4 && rx > -2 && rx < 6) return tint(0xd8e8b8);
        return tint(Math.hypot(rx / 9, (ry - 0.6) / 7) > 0.8 ? 0x1e5c48 : 0x2e8a6a);
      });
    }
    if (this.wyrmMarkLeft > 0 && Math.floor(run.time * 12) % 2 === 0) {
      // The dive mark: a red ring and cross where the head will come down.
      for (let k = 0; k < 20; k++) {
        const ang = (k / 20) * Math.PI * 2 + run.time * 3;
        const p = toPixel(this.wyrmMarkX + Math.cos(ang) * 8, SHIP_Y + Math.sin(ang) * 8);
        cv.set(Math.round(p.px), Math.round(p.py), 0xff5a5a);
      }
      for (let d = -11; d <= 11; d += 1) {
        const p = toPixel(this.wyrmMarkX, SHIP_Y + d);
        cv.blend(Math.round(p.px), Math.round(p.py), 0xff5a5a, 0.7);
      }
    }
  }

  /**
   * The Hive Queen: a crowned violet body with a banded egg sac and two pearl wings (a cut wing is
   * a dark stump), a dotted shield round her while a wing stands; in the mirror court her false
   * images stand on the other spots, and all three flicker after a shuffle.
   */
  private drawQueen(cv: Canvas, run: RunState, boss: BossState, m: Mood): void {
    const flicker = this.queenFlicker > 0 && Math.floor(run.time * 30) % 2 === 0;
    if (flicker) return;
    const body = boss.parts[boss.parts.length - 1];
    const wings = boss.parts.filter((p) => p.kind === 'wing');
    const shielded = wings.some((w) => w.hp > 0);
    const laying = boss.launchTimer < 0.8 && boss.stun <= 0;
    const enraged = boss.phase >= 3;
    const flap = Math.sin(run.time * (enraged ? 9 : 6)) * 1.5;
    const images = [boss.x, ...(boss.queenDecoys ?? [])];
    images.forEach((cx, index) => {
      const real = index === 0;
      const tint = (c: Rgb) => m.tint(enraged ? mix(c, 0xff5a5a, 0.18) : c);
      const white = real && body.flash > 0 && body.hp > 0;
      const tl = toPixel(cx - 50, boss.y + 22);
      const br = toPixel(cx + 50, boss.y - 27);
      for (let y = Math.floor(tl.py); y < Math.ceil(br.py); y++) {
        for (let x = Math.floor(tl.px); x < Math.ceil(br.px); x++) {
          const a = toArt(x, y);
          const rx = a.x - cx;
          const ry = a.y - boss.y;
          const c = queenPixel(rx, ry, wings, flap, laying, run.time);
          if (c === null) continue;
          const isBody = Math.abs(rx) < 13;
          const wing = !isBody ? wings.find((w) => Math.sign(w.dx) === Math.sign(rx)) : undefined;
          if (real && wing && wing.flash > 0 && wing.hp > 0) cv.set(x, y, 0xffffff);
          else cv.set(x, y, white && isBody ? 0xffffff : tint(c));
        }
      }
      if (real && shielded) {
        // The wings' shield: a dotted ring round the body.
        for (let k = 0; k < 24; k++) {
          const ang = (k / 24) * Math.PI * 2 + run.time * 0.9;
          if (k % 2 === 1) continue;
          const p = toPixel(cx + Math.cos(ang) * 17, boss.y - 2 + Math.sin(ang) * 20);
          cv.blend(Math.round(p.px), Math.round(p.py), 0x9dfafd, this.bossShieldFlash > 0 ? 0.9 : 0.5);
        }
      }
    });
  }

  private drawBrood(cv: Canvas, run: RunState, boss: BossState, m: Mood): void {
    const enraged = boss.phase >= 2;
    const tint = (c: Rgb) => m.tint(enraged ? mix(c, 0xff5a5a, 0.22) : c);
    // The hull behind the parts: a dark spine with swept tips.
    forBox({ x: boss.x, y: boss.y, halfWidth: BOSS_HALF_WIDTH - 4, halfHeight: 3.5 }, (x, y, _u, v) => {
      cv.set(x, y, tint(v < 0.4 ? 0x5f28a0 : 0x3d2475));
    });
    forBox({ x: boss.x, y: boss.y - 6, halfWidth: 30, halfHeight: 4 }, (x, y) => cv.set(x, y, tint(0x2a1a55)));

    const order: BossPart[] = [...boss.parts].sort((a, b) => partRank(a) - partRank(b));
    const shielded = platesStanding(boss);
    for (const part of order) {
      const box = partBox(boss, part);
      const flash = part.flash > 0;
      const dead = part.hp <= 0;
      const dmg = part.maxHp > 0 ? 1 - Math.max(0, part.hp) / part.maxHp : 0;
      forBox(box, (x, y, u, v) => {
        if (dead) {
          // A wreck: scorched, with a few embers.
          const k = (x * 7 + y * 13) % 5;
          cv.set(x, y, k === 0 ? 0x3d2475 : k === 1 && Math.floor(run.time * 4 + x) % 3 === 0 ? 0xff6a3d : 0x1b1330);
          return;
        }
        if (flash) {
          cv.set(x, y, 0xffffff);
          return;
        }
        let c: Rgb;
        if (part.kind === 'plate') {
          c = v < 0.34 ? 0xc1c3eb : v < 0.67 ? 0x9391b9 : 0x604da8;
          if (u < 0.12 || u > 0.88) c = 0x604da8;
          if (dmg > 0.3 && (x * 5 + y * 3) % 4 === 0) c = 0x2a1a55;
        } else if (part.kind === 'bay') {
          const about = boss.launchTimer < 0.8;
          c = v < 0.5 ? 0xff8a45 : about ? 0xffe164 : 0xc0392b;
          if (u > 0.3 && u < 0.7 && v >= 0.5) c = about ? 0xffffff : 0x6e1830;
        } else {
          const pulse = 0.5 + 0.5 * Math.sin(run.time * (shielded ? 3 : 8));
          c = shielded ? mix(0x6a2a8a, 0x8f2a8a, pulse) : mix(0xff56da, 0xffffff, pulse * 0.45);
          if (u > 0.3 && u < 0.7 && v > 0.2 && v < 0.8) c = shielded ? 0xac55f7 : mix(0xffffff, 0xff8ae8, 1 - pulse);
        }
        cv.set(x, y, tint(c));
      });
    }
  }

  private drawHive(cv: Canvas, run: RunState, boss: BossState, m: Mood): void {
    const { px: cx, py: cy } = toPixel(boss.x, boss.y);
    const reach = HIVE_SPIKE_RADIUS + 2;
    const core = boss.parts[HIVE_SEGMENT_COUNT];
    const ring = boss.parts.slice(0, HIVE_SEGMENT_COUNT);
    const ringAngle = boss.ringAngle ?? 0;
    const phase3 = boss.phase >= 3;
    const tint = m.tint;
    const halfArc = HIVE_SEGMENT_ARC / 2;
    const flashCore = core?.flash > 0;
    const pulse = 0.5 + 0.5 * Math.sin(run.time * (phase3 ? 12 : boss.phase === 2 ? 8 : 5));

    for (let py = Math.floor(cy - reach / ART_PER_PX_Y) - 1; py <= Math.ceil(cy + reach / ART_PER_PX_Y) + 1; py++) {
      for (let px = Math.floor(cx - reach / ART_PER_PX_X) - 1; px <= Math.ceil(cx + reach / ART_PER_PX_X) + 1; px++) {
        const ax = (px + 0.5 - cx) * ART_PER_PX_X;
        const ay = -(py + 0.5 - cy) * ART_PER_PX_Y;
        const r = Math.hypot(ax, ay);
        if (r > reach) continue;
        const ang = Math.atan2(ay, ax);
        const rel = ang - ringAngle;
        const k = Math.round(rel / HIVE_SEGMENT_SPACING);
        const off = rel - k * HIVE_SEGMENT_SPACING;

        if (r <= HIVE_CORE_RADIUS) {
          let c: Rgb = r < 4.5 ? mix(0xffffff, 0xff8ae8, 1 - pulse) : r < 8 ? mix(0xff56da, 0xffffff, pulse * 0.4) : 0xc0399f;
          if (phase3) c = mix(c, 0xff5a5a, 0.35);
          cv.set(px, py, flashCore ? 0xffffff : tint(c));
        } else if (r < HIVE_RING_INNER - 1.2) {
          cv.set(px, py, tint(r < HIVE_CORE_RADIUS + 3 ? 0x6e1830 : 0x3a0c1c));
        } else if (r <= HIVE_RING_OUTER + 1.2) {
          const idx = (((k % HIVE_SEGMENT_COUNT) + HIVE_SEGMENT_COUNT) % HIVE_SEGMENT_COUNT) | 0;
          const seg = ring[idx];
          if (Math.abs(off) <= halfArc && seg && seg.hp > 0) {
            if (seg.flash > 0) cv.set(px, py, 0xffffff);
            else {
              const hurt = 1 - seg.hp / seg.maxHp;
              let c = r > (HIVE_RING_INNER + HIVE_RING_OUTER) / 2 ? 0xd04a64 : 0x8e2a3c;
              if (Math.abs(off) > halfArc * 0.72) c = darken(c, 0.35);
              cv.set(px, py, tint(darken(c, hurt * 0.4)));
            }
          } else if (!phase3) {
            // The ring's empty track: a gap or a lost segment.
            cv.set(px, py, tint(0x24081a));
          }
        } else {
          // The decorative spikes stand out from the gaps between segments.
          const spikeOff = rel - (Math.round(rel / HIVE_SEGMENT_SPACING - 0.5) + 0.5) * HIVE_SEGMENT_SPACING;
          const taper = 1 - (r - HIVE_RING_OUTER - 1.2) / (HIVE_SPIKE_RADIUS - HIVE_RING_OUTER - 1.2);
          if (!phase3 && taper > 0 && Math.abs(spikeOff) * r <= 1.2 + 2.6 * taper) cv.set(px, py, tint(taper > 0.7 ? 0xc0392b : taper > 0.3 ? 0x8e2a3c : 0x6e1830));
        }
      }
    }
  }

  /**
   * The Hive Heart: four veins from the heart out to nodes (drawn first, so the heart sits on top),
   * then the heart. Parts follow HEART_PARTS: the veins first (upper left, upper right, lower left,
   * lower right), the heart last. Blood flows along a standing vein towards the heart; a cut vein is
   * a dark, broken wreck. While any vein stands the heart is dull (shielded); once they are cut it
   * is bright, and below a third of its health (phase 3) it burns angrier.
   */
  private drawHeart(cv: Canvas, run: RunState, boss: BossState, m: Mood): void {
    const core = boss.parts[boss.parts.length - 1];
    if (!core) return;
    const veins = boss.parts.filter((p) => p.kind === 'vein');
    const shielded = veins.some((v) => v.hp > 0);
    const angry = boss.phase >= 3;
    const tint = m.tint;
    const swell = this.heartPulse > 0 ? Math.sin((this.heartPulse / HEART_PULSE_SECONDS) * Math.PI * 0.5) : 0;
    const centre = toPixel(boss.x + core.dx, boss.y + core.dy);

    // The tissue the heart hangs in: a dark red haze that thickens on a beat.
    const hazeX = 21;
    const hazeY = 11;
    for (let y = Math.floor(centre.py - hazeY); y <= Math.ceil(centre.py + hazeY); y++) {
      for (let x = Math.floor(centre.px - hazeX); x <= Math.ceil(centre.px + hazeX); x++) {
        const d = Math.hypot((x + 0.5 - centre.px) / hazeX, (y + 0.5 - centre.py) / hazeY);
        if (d >= 1) continue;
        cv.blend(x, y, angry ? 0x6a1010 : 0x5a0c2c, (1 - d) * (0.3 + 0.2 * swell));
      }
    }

    for (const vein of veins) this.drawVein(cv, run, boss, vein, shielded, angry, tint);

    // The heart: a pixel heart over its part box, a size bigger at a beat.
    const mask = swell > 0.25 ? HEART_MASK_BIG : HEART_MASK;
    const w = mask[0].length;
    const h = mask.length;
    const rx = w / 2;
    const ry = h / 2;
    const flash = core.flash > 0;
    const dead = core.hp <= 0;
    const solid = (i: number, j: number): boolean => mask[j]?.[i] === 'X';
    const throb = 0.5 + 0.5 * Math.sin(run.time * (angry ? 14 : shielded ? 5 : 9));
    const left = Math.round(centre.px - w / 2);
    const top = Math.round(centre.py - h / 2);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        if (!solid(i, j)) continue;
        const x = left + i;
        const y = top + j;
        if (dead) {
          // Burst: a scorched husk with a few embers.
          const k = (x * 7 + y * 13) % 5;
          if (k !== 2) cv.set(x, y, k === 0 ? 0x7a3048 : k === 1 && Math.floor(run.time * 6 + x) % 3 === 0 ? 0xff6a3d : 0x3a1424);
          continue;
        }
        if (flash) {
          cv.set(x, y, 0xffffff);
          continue;
        }
        const u = (i + 0.5 - rx) / rx;
        const v = (j + 0.5 - ry) / ry;
        // The rim: a pixel with an empty neighbour is the outline.
        const rim = !solid(i - 1, j) || !solid(i + 1, j) || !solid(i, j - 1) || !solid(i, j + 1);
        let c: Rgb;
        if (rim) c = shielded ? 0x7a1838 : angry ? 0x8a0c1c : 0x9a1438;
        else {
          // Lit from the upper left, darker towards the tip.
          const light = Math.min(1, Math.max(0, 0.55 - u * 0.25 - v * 0.35));
          const base = shielded ? mix(0xa21e48, 0xe03a70, light) : angry ? mix(0xc8101e, 0xff4a40, light) : mix(0xe01c48, 0xff5a84, light);
          c = mix(base, shielded ? 0xd84a76 : angry ? 0xffd0c0 : 0xffa0b4, throb * 0.18 + swell * 0.3);
          if (i >= 1 && i <= 2 && j >= 2 && j <= 3 && !rim) c = lighten(c, 0.45);
        }
        cv.set(x, y, tint(c));
      }
    }
    // Angry: an ember glow over the outline.
    if (angry && !dead) {
      for (let a = 0; a < 14; a++) {
        const t = (a / 14 + run.time * 0.6) % 1;
        const ang = t * Math.PI * 2;
        if (Math.sin(run.time * 9 + a * 2.1) < 0.2) continue;
        cv.blend(centre.px + Math.cos(ang) * (rx + 1.4), centre.py + Math.sin(ang) * (ry + 1.2), 0xff8a45, 0.7);
      }
    }
    // Shielded: a faint membrane over the heart, so it reads as protected until the veins go.
    if (shielded && !flash && !dead) {
      const blink = 0.18 + 0.1 * Math.sin(run.time * 3);
      for (let i = 0; i < 40; i++) {
        const ang = (i / 40) * Math.PI * 2;
        cv.blend(centre.px + Math.cos(ang) * (rx + 2.2), centre.py + Math.sin(ang) * (ry + 2.2), 0xc7a6ff, blink);
      }
    }
  }

  /** One vein: a curved tube from the heart to a glowing node, inside its part box. */
  private drawVein(cv: Canvas, run: RunState, boss: BossState, vein: BossPart, shielded: boolean, angry: boolean, tint: (c: Rgb) => Rgb): void {
    const box = partBox(boss, vein);
    const tl = toPixel(box.x - box.halfWidth, box.y + box.halfHeight);
    const br = toPixel(box.x + box.halfWidth, box.y - box.halfHeight);
    const toLeft = vein.dx < 0;
    const upper = vein.dy > 0;
    // From the heart end (inner, at the box's heart-side edge) to the node (outer end).
    const innerX = toLeft ? br.px : tl.px;
    const outerX = toLeft ? tl.px + 1.6 : br.px - 1.6;
    const nearY = upper ? br.py - 1.0 : tl.py + 1.0;
    const farY = upper ? tl.py + 1.0 : br.py - 1.0;
    const p0 = { x: innerX, y: nearY };
    const p2 = { x: outerX, y: farY };
    // The control point leaves the heart level, then the tube bends away: a curve, not a ramp.
    const p1 = { x: (p0.x + p2.x) / 2 + (toLeft ? 2 : -2), y: nearY };
    const dead = vein.hp <= 0;
    const flash = vein.flash > 0;
    const hurt = 1 - Math.max(0, vein.hp) / Math.max(1, vein.maxHp);
    const radius = 1.15;
    const N = 48;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const a = (1 - t) * (1 - t);
      const b = 2 * (1 - t) * t;
      const c = t * t;
      const x = a * p0.x + b * p1.x + c * p2.x;
      const y = a * p0.y + b * p1.y + c * p2.y;
      if (dead && i % 8 >= 5) continue; // a broken tube: gaps along it
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const px = Math.floor(x) + dx;
          const py = Math.floor(y) + dy;
          const d = Math.hypot(px + 0.5 - x, py + 0.5 - y);
          if (d > radius) continue;
          let col: Rgb;
          if (dead) {
            const k = (px * 7 + py * 13) % 5;
            col = k === 0 ? 0x7a3048 : k === 1 && Math.floor(run.time * 4 + px) % 3 === 0 ? 0xff6a3d : 0x3a1424;
          } else if (flash) col = 0xffffff;
          else {
            // Blood runs towards the heart: a bright band travelling inwards along the tube.
            const flow = ((1 - t) * 1.6 - run.time * (angry ? 1.4 : 0.9)) % 1;
            const band = flow < 0 ? flow + 1 : flow;
            const rim = d > radius * 0.62;
            let base = rim ? 0x7a1030 : 0xc8183a;
            if (band < 0.18 && !rim) base = lighten(base, 0.45);
            col = mix(base, 0x2a0818, hurt * 0.45);
            if (angry && !rim) col = mix(col, 0xff6a2a, 0.25);
            if (!shielded) col = darken(col, 0.1);
          }
          cv.set(px, py, tint(col));
        }
      }
    }
    // The node at the far end: a bulb with a bright core, or a scorched stump when cut.
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const px = Math.floor(p2.x) + dx;
        const py = Math.floor(p2.y) + dy;
        const d = Math.hypot(px + 0.5 - p2.x, py + 0.5 - p2.y);
        if (d > 1.9) continue;
        let col: Rgb;
        if (dead) col = d < 1 && Math.floor(run.time * 5 + px) % 3 === 0 ? 0xff6a3d : (px * 3 + py) % 3 === 0 ? 0x7a3048 : 0x3a1424;
        else if (flash) col = 0xffffff;
        else {
          const beat = 0.5 + 0.5 * Math.sin(run.time * (angry ? 12 : 6) + vein.dx);
          col = d < 0.9 ? mix(0xffd36a, 0xffffff, beat * 0.5) : d < 1.5 ? 0xff7a3a : 0x9a1a34;
        }
        cv.set(px, py, tint(col));
      }
    }
  }

  private drawBossBeams(cv: Canvas, run: RunState, m: Mood): void {
    const boss = run.boss;
    if (!boss || boss.kind !== 'hiveMind' || !boss.beams || boss.beams.length === 0) return;
    const contacts = boss.stun > 0 ? [] : beamBunkerContacts(boss, run.bunkers);
    boss.beams.forEach((beam, i) => {
      const dirX = Math.cos(beam.angle);
      const dirY = Math.sin(beam.angle);
      // Out of the field and a little beyond.
      let reach = rayToEdge(boss.x, boss.y, beam.angle);
      const contact = contacts.find((c) => c.beam === i);
      if (contact) reach = Math.min(reach, Math.hypot(contact.x - boss.x, contact.y - boss.y));
      if (beam.state === 'warn') {
        // A dotted line, blinking faster as it nears firing.
        const hz = 3 + 15 * Math.pow(Math.min(1, Math.max(0, 1 - beam.timeLeft / 1.2)), 2);
        if ((run.time * hz) % 1 > 0.6) return;
        for (let t = HIVE_CORE_RADIUS; t < reach; t += 1) {
          if (Math.floor(t / 4) % 2 !== 0) continue;
          const p = toPixel(boss.x + dirX * t, boss.y + dirY * t);
          cv.set(p.px, p.py, m.tint(0xff5a5a));
        }
        return;
      }
      // Firing: a thick bar, white-hot in the middle.
      const nx = -dirY;
      const ny = dirX;
      for (let t = HIVE_CORE_RADIUS; t <= reach; t += 0.8) {
        for (const [off, c] of [[-2, 0xc0392b], [2, 0xc0392b], [-1, 0xff5a5a], [1, 0xff5a5a], [0, 0xffffff]] as const) {
          const p = toPixel(boss.x + dirX * t + nx * off, boss.y + dirY * t + ny * off);
          cv.set(p.px, p.py, c);
        }
      }
      if (contact) {
        const p = toPixel(contact.x, contact.y);
        cv.set(p.px, p.py, 0xffffff);
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) cv.blend(p.px + dx, p.py + dy, 0xff8a45, 0.8);
      }
    });
  }

  // Walls, status lines and panels ----------------------------------------------------------------

  private drawWalls(frame: Frame, layout: Layout, m: Mood): void {
    const wall = m.sector === 4 ? WALL.royal : m.sector === 3 ? WALL.acid : m.sector === 2 ? WALL.red : WALL.normal;
    const sky = skyFor(m.sector)[0];
    for (let r = 0; r < FIELD_ROWS; r++) {
      frame.text(layout.fieldCol - 1, layout.fieldRow + r, '│', wall, sky);
      frame.text(layout.fieldCol + FIELD_COLS, layout.fieldRow + r, '│', wall, sky);
    }
  }

  private drawTopLine(frame: Frame, layout: Layout, run: RunState, hud: HudInfo): void {
    const col = layout.fieldCol - 1;
    const width = FIELD_COLS + 2;
    frame.text(col, layout.topRow, ' '.repeat(width), INK, BAR_BG);
    const comboColour = run.combo >= 8 ? ACCENT : run.combo >= 4 ? WARM : run.combo >= 2 ? GOLD : MUTED;
    const left: Seg[] = [
      [' SCORE ', MUTED],
      [formatScore(run.score), INK, true],
      ['  ', MUTED],
      [comboLabel(run.combo), comboColour, true],
      ...this.progressSegs(run),
    ];
    const right: Seg[] = [['BEST ', MUTED], [formatScore(hud.best), GOLD, true], [' ', MUTED]];
    const rw = segsWidth(right);
    writeSegs(frame, col, layout.topRow, width - rw, left, BAR_BG);
    writeSegs(frame, col + width - rw, layout.topRow, rw, right, BAR_BG);
  }

  /** Where the run is: "WAVE 3/15", or in a Boss Rush "BOSS 2/3" and the clear timer (m:ss) instead. */
  private progressSegs(run: RunState): Seg[] {
    const rush = run.rush;
    if (!rush) return [['  WAVE ', MUTED], [waveLabel(Math.min(WAVE_COUNT, run.wave + 1), WAVE_COUNT), INK, true]];
    return [
      ['  BOSS ', MUTED],
      [rushBossLabel(rush.stage, rush.stages.length), INK, true],
      ['  TIME ', MUTED],
      [formatClock(rush.time), GOLD, true],
    ];
  }

  private drawBottomLine(frame: Frame, layout: Layout, run: RunState, hud: HudInfo): void {
    const col = layout.fieldCol - 1;
    const width = FIELD_COLS + 2;
    const row = layout.bottomRow;
    frame.text(col, row, ' '.repeat(width), INK, BAR_BG);
    const player = run.players[0];
    if (!player) return;

    const auto: Seg[] = hud.autofire ? [[' AUTO ', 0x07040f, true, PILOT]] : [];
    const build = (compact: boolean): Seg[] => {
      const segs: Seg[] = [[' ', MUTED]];
      segs.push([player.lives > 0 ? '♥'.repeat(Math.min(8, player.lives)) : '-', DANGER, true]);
      if (player.shield > 0) segs.push([`  SHIELD x${player.shield}`, 0x52ddeb, true]);
      if (player.special) {
        const ready = player.specialCharge >= 1;
        segs.push(['  ' + SPECIAL_SHORT[player.special].toUpperCase() + ' ', ready ? GOLD : MUTED, ready]);
        const cells = meterCells(player.specialCharge);
        segs.push([cells.map(meterChar).join(''), ready ? GOLD : 0xac55f7, ready]);
        if (ready) {
          const blink = Math.floor(run.time * 4) % 2 === 0;
          segs.push([' READY ', 0x07040f, true, blink ? GOLD : ACCENT]);
        }
      }
      for (const chip of powerUpChips(player.powerUps)) {
        const hidden = chip.low && Math.floor(run.time * 4) % 2 === 0;
        const c = hidden ? MUTED : POWER_UP_COLOUR[chip.kind];
        segs.push([compact ? ` ${POWER_UP_WORD[chip.kind]}${chip.seconds}` : ` ${chip.label}`, c, true]);
      }
      return segs;
    };
    const room = width - segsWidth(auto);
    let segs = build(false);
    if (segsWidth(segs) > room) segs = build(true);
    writeSegs(frame, col, row, room, segs, BAR_BG);
    if (auto.length > 0) writeSegs(frame, col + width - segsWidth(auto), row, segsWidth(auto), auto, BAR_BG);
  }

  private drawBossBar(frame: Frame, layout: Layout, run: RunState): void {
    const boss = run.boss;
    if (!boss || !bossBarVisible(run.phase)) return;
    const health = Math.min(1, Math.max(0, bossHealth(boss)));
    const label = ` ${bossBarLabel(boss.kind, boss.phase)} `;
    const labelLen = [...label].length;
    const col = layout.fieldCol;
    const row = layout.fieldRow;
    frame.text(col, row, ' '.repeat(FIELD_COLS), INK, 0x120a24);
    frame.text(col, row, label, INK, 0x120a24, true);
    const barCol = col + labelLen;
    const barWidth = FIELD_COLS - labelLen - 1;
    if (barWidth <= 0) return;
    const filled = health * barWidth;
    const hot = health < 0.34 ? 0xff5a5a : health < 0.67 ? 0xffb04f : 0xff56da;
    for (let i = 0; i < barWidth; i++) {
      const f = Math.min(1, Math.max(0, filled - i));
      if (f >= 0.999) frame.text(barCol + i, row, '█', hot, 0x120a24);
      else if (f >= 0.5) frame.text(barCol + i, row, '▌', hot, 0x120a24);
      else frame.text(barCol + i, row, '▏', 0x3d2475, 0x120a24);
    }
  }

  private drawLeftPanel(frame: Frame, layout: Layout, run: RunState): void {
    if (layout.leftPanelCol === null) return;
    const player = run.players[0];
    if (!player) return;
    const lines: Seg[][] = [];
    lines.push([[SHIPS[player.ship].name.toUpperCase(), SHIP_COLOUR[player.ship], true]]);
    lines.push([]);
    lines.push([['UPGRADES', FAINT, true]]);
    const taken = summarizeUpgrades(player.upgrades);
    if (taken.length === 0) lines.push([['none yet', FAINT]]);
    const max = 15;
    taken.slice(0, max).forEach((u) => {
      const rarity = upgradeDef(u.id).rarity;
      const c = rarity === 'rare' ? GOLD : rarity === 'uncommon' ? 0x9dfafd : 0xc1c3eb;
      lines.push([[u.count > 1 ? `${u.name} x${u.count}` : u.name, c]]);
    });
    if (taken.length > max) lines.push([[`+${taken.length - max} more`, FAINT]]);
    if (player.synergies.length > 0) {
      lines.push([]);
      lines.push([['SYNERGIES', FAINT, true]]);
      for (const s of player.synergies) lines.push([['* ', GOLD, true], [synergyDef(s).name, GOLD]]);
    }
    this.drawPanel(frame, layout.leftPanelCol, layout.fieldRow, lines, 'right');
  }

  private drawRightPanel(frame: Frame, layout: Layout, hud: HudInfo): void {
    if (layout.rightPanelCol === null) return;
    const lines: Seg[][] = [[['CONTROLS', FAINT, true]]];
    const keys: [string, string][] = [
      ['<-/-> A/D', 'move'],
      ['Space Z', 'fire'],
      ['X', 'special'],
      ['F', 'auto-fire'],
      ['Esc', 'pause'],
    ];
    for (const [k, what] of keys) lines.push([[k.padEnd(10), INK, true], [what, MUTED]]);
    if (hud.keyMode === 'repeat') {
      lines.push([]);
      for (const l of wrap("This terminal doesn't report key releases, so a key stays held a moment after each press.", PANEL_COLS)) lines.push([[l, FAINT]]);
    }
    this.drawPanel(frame, layout.rightPanelCol, layout.fieldRow, lines, 'left');
  }

  private drawPanel(frame: Frame, col: number, row: number, lines: Seg[][], align: 'left' | 'right'): void {
    lines.forEach((segs, i) => {
      const w = segsWidth(segs);
      const at = align === 'right' ? col + Math.max(0, PANEL_COLS - w) : col;
      writeSegs(frame, at, row + i, PANEL_COLS, segs, null);
    });
  }

  private drawBanners(frame: Frame, layout: Layout): void {
    for (const b of this.banners.values()) {
      const row = layout.fieldRow + b.row;
      const title = ` ${b.letterSpaced ? spaced(b.title) : b.title} `;
      const sub = b.sub ? ` ${b.sub} ` : '';
      const width = Math.min(FIELD_COLS, Math.max([...title].length, [...sub].length) + 8);
      const col = layout.fieldCol + Math.floor((FIELD_COLS - width) / 2);
      const fade = b.age > b.life - 0.25 ? 0.5 : 1;
      const bar = mix(0x07040f, b.bar, fade);
      const edge = mix(0x07040f, b.bar, fade * 0.55);
      // A three-row title block (dimmer rows above and below), and the subtitle on a dark strip.
      frame.text(col, row - 1, ' '.repeat(width), INK, edge);
      frame.text(col, row, ' '.repeat(width), INK, bar);
      frame.textCentered(col, row, width, title, 0xffffff, bar, true);
      frame.text(col, row + 1, ' '.repeat(width), INK, edge);
      if (b.sub) {
        frame.text(col, row + 2, ' '.repeat(width), INK, 0x120a24);
        frame.textCentered(col, row + 2, width, sub, 0xd9d2ff, 0x120a24, false);
      }
    }
  }
}

// Helpers -----------------------------------------------------------------------------------------

type Seg = [text: string, fg: Rgb, bold?: boolean, bg?: Rgb];

function segsWidth(segs: readonly Seg[]): number {
  let w = 0;
  for (const s of segs) w += [...s[0]].length;
  return w;
}

/** Writes coloured runs of text from `col`, clipped to `width` cells. */
function writeSegs(frame: Frame, col: number, row: number, width: number, segs: readonly Seg[], bg: Rgb | null): void {
  let c = col;
  const end = col + width;
  for (const [text, fg, bold, segBg] of segs) {
    const chars = [...text];
    const room = end - c;
    if (room <= 0) break;
    const s = chars.length > room ? chars.slice(0, room).join('') : text;
    frame.text(c, row, s, fg, segBg ?? bg, bold ?? false);
    c += Math.min(chars.length, room);
  }
}

/** A Special meter cell: full, or a shade for a part-filled one. */
function meterChar(fill: number): string {
  if (fill >= 0.999) return '█';
  if (fill >= 0.66) return '▓';
  if (fill >= 0.33) return '▒';
  if (fill > 0.02) return '░';
  return '·';
}

/** "WAVE 3" as "W A V E   3". */
function spaced(s: string): string {
  return [...s].join(' ');
}

/** Words wrapped to lines no longer than `width`. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (word === '') continue;
    if (line === '') line = word;
    else if ([...line].length + 1 + [...word].length <= width) line += ' ' + word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line !== '') lines.push(line);
  return lines;
}

/** Calls `fn` for every terminal pixel whose centre lies in an art-pixel box, with its place in the box (u across, v down, each 0 to 1). */
function forBox(box: Box, fn: (x: number, y: number, u: number, v: number) => void): void {
  const tl = toPixel(box.x - box.halfWidth, box.y + box.halfHeight);
  const br = toPixel(box.x + box.halfWidth, box.y - box.halfHeight);
  // A pixel counts when its centre is within half a pixel's worth of art of the box, so thin boxes keep a row.
  const x0 = Math.floor(tl.px);
  const x1 = Math.ceil(br.px);
  const y0 = Math.floor(tl.py);
  const y1 = Math.ceil(br.py);
  const w = Math.max(1e-6, br.px - tl.px);
  const h = Math.max(1e-6, br.py - tl.py);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const a = toArt(x, y);
      if (Math.abs(a.x - box.x) > box.halfWidth + 1 || Math.abs(a.y - box.y) > box.halfHeight + 1) continue;
      fn(x, y, Math.min(1, Math.max(0, (x + 0.5 - tl.px) / w)), Math.min(1, Math.max(0, (y + 0.5 - tl.py) / h)));
    }
  }
}

/** The Hive Heart's pixel heart, 11 x 8 (the part box is about 9 x 6 pixels), and a size bigger for the beat's swell. */
const HEART_MASK = [
  '.XXX...XXX.',
  'XXXXX.XXXXX',
  'XXXXXXXXXXX',
  'XXXXXXXXXXX',
  '.XXXXXXXXX.',
  '..XXXXXXX..',
  '...XXXXX...',
  '....XXX....',
] as const;
const HEART_MASK_BIG = [
  '.XXXX...XXXX.',
  'XXXXXX.XXXXXX',
  'XXXXXXXXXXXXX',
  'XXXXXXXXXXXXX',
  'XXXXXXXXXXXXX',
  '.XXXXXXXXXXX.',
  '..XXXXXXXXX..',
  '...XXXXXXX...',
  '....XXXXX....',
  '.....XXX.....',
] as const;

/** Parts draw back to front: hull pieces, then plates and bays, the core last. */
function partRank(p: BossPart): number {
  return p.kind === 'core' ? 2 : p.kind === 'bay' ? 1 : 0;
}

/** How far a ray from (x, y) at `angle` runs before it leaves the field, art pixels. */
function rayToEdge(x: number, y: number, angle: number): number {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const halfW = FIELD_WIDTH / 2 + 6;
  const halfH = FIELD_HEIGHT / 2 + 6;
  let t = Infinity;
  if (dx > 1e-6) t = Math.min(t, (halfW - x) / dx);
  else if (dx < -1e-6) t = Math.min(t, (-halfW - x) / dx);
  if (dy > 1e-6) t = Math.min(t, (halfH - y) / dy);
  else if (dy < -1e-6) t = Math.min(t, (-halfH - y) / dy);
  return Number.isFinite(t) ? Math.max(0, t) : 0;
}
