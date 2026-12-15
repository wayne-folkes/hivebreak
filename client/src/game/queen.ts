import { ALIEN_SPECS, HIT_FLASH_SECONDS, createAlien } from './aliens';
import { FIELD_HEIGHT, FIELD_WIDTH } from './playfield';
import { SHIP_Y, nearestPlayer } from './player';
import type { Rng } from './rng';
import type { BossHit, BossStep, BossStepContext, PartSpec } from './boss';
import type { Alien, BossPart, BossState, Box, Shot } from './types';

// The Hive Queen, the final boss (wave 20): the hive's ruler, guarded by two great wings.
// boss.ts dispatches to this module for the 'hiveQueen' kind, as it does for the other bosses.
//
// Parts: wing_L, wing_R, then the queen's body (the core, the last part). While either wing
// stands, a shot that reaches the body is stopped (`blocked`), as under the Brood Mother's plates.
//
// Phases (a change announced with a bossPhase event):
//   1 (wings stand)    She glides from side to side. The wings take turns firing a fan of three
//                      shots at the ship, and she lays an egg now and then: it drifts down and
//                      hatches into a Diver (mode 'free', which homes like a boss Drone) unless shot.
//   2 (both wings cut) The mirror court: she splits into three images on fixed spots, which trade
//                      places every QUEEN_SHUFFLE_SECONDS (a queenShuffle event). Only the real one
//                      (at boss.x) can be hurt; a shot meeting a false image (boss.queenDecoys)
//                      shimmers and is spent (`blocked` and `mirage`). Every image fires aimed shots
//                      in turn, and eggs come from any of them, so neither gives the real one away.
//   3 (body below      The images merge into the real one. She sinks QUEEN_SINK lower, sprays a
//      1/3 health)     fan of shots that sweeps back and forth, and lays eggs faster.
//
// Eggs: free aliens of kind 'egg' with a short `hatch`. queenEgg drifts them (run.ts calls it
// instead of stepFreeAlien for a free Egg); sector4.ts hatches them, a free Egg becoming a free Diver.

// Layout --------------------------------------------------------------------------------------

export const QUEEN_Y = 104;
export const QUEEN_START_Y = 195;
export const QUEEN_DESCENT_SPEED = 45;

/** Hit points: the body's sets the fight's length; each wing is a short job. */
export const QUEEN_HP = 420;
export const QUEEN_WING_HP = 45;
/** The body's health fraction where phase 3 begins. */
export const QUEEN_PHASE_3_AT = 1 / 3;

export const QUEEN_BODY_HALF_WIDTH = 12;
export const QUEEN_BODY_HALF_HEIGHT = 16;

/**
 * The Hive Queen's layout, for the renderer as well as the sim: wing_L, wing_R, then the body.
 * dx and dy are from the boss's centre and match art/blender/hive_queen.py. The whole boss spans
 * x +-50 and y -26 to +22 around its centre.
 */
export const QUEEN_PARTS: readonly PartSpec[] = [
  { kind: 'wing', dx: -32, dy: 4, halfWidth: 17, halfHeight: 14, hp: QUEEN_WING_HP },
  { kind: 'wing', dx: 32, dy: 4, halfWidth: 17, halfHeight: 14, hp: QUEEN_WING_HP },
  { kind: 'core', dx: 0, dy: -2, halfWidth: QUEEN_BODY_HALF_WIDTH, halfHeight: QUEEN_BODY_HALF_HEIGHT, hp: QUEEN_HP },
];

const REACH_X = 50;
const REACH_Y_LOW = -26;
const REACH_Y_HIGH = 22;

/** Where her eggs leave her: under the abdomen. */
export const QUEEN_EGG_DY = -20;

// Tuning --------------------------------------------------------------------------------------

/** How far her centre glides from the middle, and how fast, by phase (wings tips stay inside the field). */
export const QUEEN_X_LIMIT = 34;
export const QUEEN_SPEED = { 1: 20, 3: 30 } as const;

/** Phase 1: seconds between wing fans (the wings take turns), the shots in a fan, their spread and speed. */
export const QUEEN_FAN_INTERVAL = 1.1;
export const QUEEN_FAN_SHOTS = 3;
export const QUEEN_FAN_SPREAD = 0.24;
export const QUEEN_FAN_SPEED = 85;
/** The first fan comes this long after she lands. */
export const QUEEN_FIRST_FIRE_DELAY = 1.5;

/** Seconds between eggs by phase (+-15%), the first after landing, and how an egg falls and hatches. */
export const QUEEN_EGG_INTERVAL = { 1: 4.2, 2: 4.6, 3: 2.6 } as const;
export const QUEEN_FIRST_EGG_DELAY = 3;
export const QUEEN_EGG_FALL_SPEED = 24;
export const QUEEN_EGG_DRIFT = 10;
export const QUEEN_EGG_HATCH_SECONDS = 2.6;

/** Phase 2: the three spots the images stand on (x), seconds between shuffles, and between shots (the images take turns). */
export const QUEEN_COURT_XS = [-56, 0, 56] as const;
export const QUEEN_SHUFFLE_SECONDS = 3.5;
export const QUEEN_COURT_FIRE_INTERVAL = 0.55;
export const QUEEN_COURT_SHOT_SPEED = 90;
/** Phase 2: a shot flies at the ship with this much sideways speed at most. */
export const QUEEN_SHOT_MAX_VX = 50;

/** Phase 3: how far and how fast she sinks; the sweeping spray's interval, speed, sweep rate and the angles it sweeps between. */
export const QUEEN_SINK = 22;
export const QUEEN_SINK_SPEED = 10;
export const QUEEN_SPRAY_INTERVAL = 0.16;
export const QUEEN_SPRAY_SPEED = 78;
export const QUEEN_SPRAY_SWEEP = 1.5;
export const QUEEN_SPRAY_MIN = -Math.PI + 0.55;
export const QUEEN_SPRAY_MAX = -0.55;

/** The wings' share of the boss bar. */
export const QUEEN_WING_BAR_SHARE = 0.2;

const INTERVAL_JITTER = 0.15;
const nextInterval = (base: number, rng: Rng) => base * rng.range(1 - INTERVAL_JITTER, 1 + INTERVAL_JITTER);

// State ---------------------------------------------------------------------------------------

export function initQueen(boss: BossState): void {
  boss.y = QUEEN_START_Y;
  boss.vx = QUEEN_SPEED[1];
  boss.fireTimer = QUEEN_FIRST_FIRE_DELAY;
  boss.launchTimer = QUEEN_FIRST_EGG_DELAY;
  boss.queenWing = 0;
  boss.queenDecoys = [];
  boss.queenShuffle = 0;
  boss.queenImage = 0;
  boss.queenSpray = -Math.PI / 2;
  boss.queenSprayDir = 1;
}

export function queenEntering(boss: BossState): boolean {
  return boss.y > QUEEN_Y;
}

function bodyOf(boss: BossState): BossPart {
  return boss.parts[boss.parts.length - 1];
}

export function wingsStanding(boss: BossState): boolean {
  for (const p of boss.parts) if (p.kind === 'wing' && p.hp > 0) return true;
  return false;
}

/** What is left of the fight, 0 to 1: the wings' hit points as a fifth of it and the body's as the rest. */
export function queenHealth(boss: BossState): number {
  const body = bodyOf(boss);
  let wingHp = 0;
  let wingMax = 0;
  for (const p of boss.parts) {
    if (p.kind !== 'wing') continue;
    wingHp += Math.max(0, p.hp);
    wingMax += p.maxHp;
  }
  const wings = wingMax > 0 ? wingHp / wingMax : 0;
  const core = body.maxHp > 0 ? Math.max(0, body.hp) / body.maxHp : 0;
  return QUEEN_WING_BAR_SHARE * wings + (1 - QUEEN_WING_BAR_SHARE) * core;
}

// Hits ----------------------------------------------------------------------------------------

function hurt(part: BossPart, amount: number): BossHit {
  part.hp = Math.max(0, part.hp - amount);
  part.flash = HIT_FLASH_SECONDS;
  return { part, destroyed: part.hp <= 0 };
}

/** Does a box overlap the body's box were the body centred at (x, y)? */
function overBody(body: BossPart, x: number, y: number, box: Box): boolean {
  return Math.abs(box.x - (x + body.dx)) < box.halfWidth + body.halfWidth && Math.abs(box.y - (y + body.dy)) < box.halfHeight + body.halfHeight;
}

/**
 * A shot against the queen: a wing before the body; the body is blocked while a wing stands; a
 * false image in the mirror court spends the shot (`blocked` and `mirage`, on the body, no damage).
 */
export function hitQueen(boss: BossState, shotBox: Box, damage: number): BossHit | null {
  if (damage <= 0 || queenEntering(boss)) return null;
  const body = bodyOf(boss);
  for (const x of boss.queenDecoys ?? []) {
    if (body.hp > 0 && overBody(body, x, boss.y, shotBox)) return { part: body, destroyed: false, blocked: true, mirage: true };
  }
  const rx = shotBox.x - boss.x;
  const ry = shotBox.y - boss.y;
  if (Math.abs(rx) >= REACH_X + shotBox.halfWidth || ry + shotBox.halfHeight <= REACH_Y_LOW || ry - shotBox.halfHeight >= REACH_Y_HIGH) return null;
  let wing: BossPart | null = null;
  for (const p of boss.parts) {
    if (p.hp <= 0 || p.kind !== 'wing') continue;
    if (Math.abs(rx - p.dx) < shotBox.halfWidth + p.halfWidth && Math.abs(ry - p.dy) < shotBox.halfHeight + p.halfHeight) wing = p;
  }
  if (wing) return hurt(wing, damage);
  if (body.hp <= 0 || !overBody(body, boss.x, boss.y, shotBox)) return null;
  if (wingsStanding(boss)) return { part: body, destroyed: false, blocked: true };
  return hurt(body, damage);
}

/**
 * A vertical beam against the queen: the lowest standing part in its column, or a false image's
 * body (which blocks it, like a shielded core).
 */
export function beamHitQueen(boss: BossState, x: number, bottomY: number): { part: BossPart; blocked: boolean; y: number } | null {
  if (queenEntering(boss)) return null;
  const body = bodyOf(boss);
  let best: { part: BossPart; blocked: boolean; y: number } | null = null;
  const consider = (part: BossPart, cx: number, blocked: boolean) => {
    if (part.hp <= 0 || Math.abs(x - (cx + part.dx)) >= part.halfWidth) return;
    if (boss.y + part.dy + part.halfHeight <= bottomY) return;
    const bottom = boss.y + part.dy - part.halfHeight;
    if (best === null || bottom < best.y) best = { part, blocked, y: Math.max(bottomY, bottom) };
  };
  for (const decoy of boss.queenDecoys ?? []) consider(body, decoy, true);
  for (const p of boss.parts) consider(p, boss.x, p.kind === 'core' && wingsStanding(boss));
  return best;
}

// Eggs ----------------------------------------------------------------------------------------

/** A free Egg (laid by the queen) drifts down and sideways, slowly. */
export function queenEgg(egg: Alien, dt: number): void {
  const vx = egg.vx ?? 0;
  egg.x += vx * dt;
  egg.y += (egg.vy ?? -QUEEN_EGG_FALL_SPEED) * dt;
  const limit = FIELD_WIDTH / 2 - ALIEN_SPECS.egg.halfWidth;
  if (Math.abs(egg.x) > limit) {
    egg.x = Math.sign(egg.x) * limit;
    egg.vx = -vx;
  }
}

/** Whether a free alien has fallen out of the field (for an Egg run.ts drifts itself). */
export function eggGone(egg: Alien): boolean {
  return egg.y < -FIELD_HEIGHT / 2 - 10;
}

function layEgg(boss: BossState, x: number, rng: Rng, newId: () => number, out: BossStep): void {
  const egg = createAlien('egg', newId(), -1, -1, x, boss.y + QUEEN_EGG_DY);
  egg.mode = 'free';
  egg.hatch = QUEEN_EGG_HATCH_SECONDS;
  egg.vx = rng.range(-QUEEN_EGG_DRIFT, QUEEN_EGG_DRIFT);
  egg.vy = -QUEEN_EGG_FALL_SPEED;
  out.launched.push(egg);
  out.events.push({ type: 'bossLaunched', alienId: egg.id });
}

// Stepping ------------------------------------------------------------------------------------

function enemyShot(id: number, x: number, y: number, vx: number, vy: number): Shot {
  return { id, owner: 'alien', kind: 'enemy', playerId: null, x, y, vx, vy, pierceLeft: 0, damage: 1, homing: 0, bouncesLeft: 0, hits: 0, volley: id };
}

function enterPhase(boss: BossState, phase: number, rng: Rng, out: BossStep): void {
  boss.phase = phase;
  boss.phaseTime = 0;
  out.events.push({ type: 'bossPhase', phase });
  if (phase === 2) {
    // The court: she takes a random spot and the images the other two.
    const real = rng.int(QUEEN_COURT_XS.length);
    boss.x = QUEEN_COURT_XS[real];
    boss.vx = 0;
    boss.queenDecoys = QUEEN_COURT_XS.filter((_, i) => i !== real);
    boss.queenShuffle = QUEEN_SHUFFLE_SECONDS;
    boss.fireTimer = Math.min(boss.fireTimer, 1);
    out.events.push({ type: 'queenShuffle', x: boss.x, decoys: [...boss.queenDecoys] });
  } else if (phase === 3) {
    boss.queenDecoys = [];
    boss.vx = boss.x > 0 ? -QUEEN_SPEED[3] : QUEEN_SPEED[3];
    boss.fireTimer = Math.min(boss.fireTimer, 0.6);
    boss.launchTimer = Math.min(boss.launchTimer, 1.5);
    out.events.push({ type: 'queenShuffle', x: boss.x, decoys: [] });
  }
}

/** Advances the Hive Queen by one step. A stunned queen only counts its stun down. */
export function stepQueen(boss: BossState, ctx: BossStepContext, out: BossStep): void {
  const { players, rng, dt, newId } = ctx;
  const body = bodyOf(boss);
  if (body.hp <= 0) return;

  const want = body.hp * 3 <= body.maxHp ? 3 : wingsStanding(boss) ? 1 : 2;
  if (want > boss.phase) enterPhase(boss, boss.phase + 1, rng, out);
  boss.phaseTime += dt;

  if (boss.stun > 0) {
    boss.stun = Math.max(0, boss.stun - dt);
    return;
  }
  if (queenEntering(boss)) {
    boss.y = Math.max(QUEEN_Y, boss.y - QUEEN_DESCENT_SPEED * dt);
    return;
  }
  const phase = boss.phase >= 3 ? 3 : boss.phase >= 2 ? 2 : 1;
  const target = nearestPlayer(players, boss.x);

  if (phase === 2) {
    boss.queenShuffle = (boss.queenShuffle ?? 0) - dt;
    if (boss.queenShuffle <= 0) {
      boss.queenShuffle = QUEEN_SHUFFLE_SECONDS;
      shuffle(boss, rng, out);
    }
  } else {
    // Glide, turning at the limits.
    if (phase === 3) boss.y = Math.max(QUEEN_Y - QUEEN_SINK, boss.y - QUEEN_SINK_SPEED * dt);
    const speed = QUEEN_SPEED[phase];
    boss.vx = (boss.vx >= 0 ? 1 : -1) * speed;
    boss.x += boss.vx * dt;
    if (boss.x > QUEEN_X_LIMIT) {
      boss.x = QUEEN_X_LIMIT;
      boss.vx = -speed;
    } else if (boss.x < -QUEEN_X_LIMIT) {
      boss.x = -QUEEN_X_LIMIT;
      boss.vx = speed;
    }
  }

  // Shots.
  if (phase === 3) {
    // The sweep turns at its ends; shots go out at a steady rate whatever the ship does.
    let a = (boss.queenSpray ?? -Math.PI / 2) + (boss.queenSprayDir ?? 1) * QUEEN_SPRAY_SWEEP * dt;
    if (a > QUEEN_SPRAY_MAX) {
      a = QUEEN_SPRAY_MAX;
      boss.queenSprayDir = -1;
    } else if (a < QUEEN_SPRAY_MIN) {
      a = QUEEN_SPRAY_MIN;
      boss.queenSprayDir = 1;
    }
    boss.queenSpray = a;
    boss.fireTimer -= dt;
    if (boss.fireTimer <= 0) {
      boss.fireTimer += QUEEN_SPRAY_INTERVAL;
      if (boss.fireTimer <= 0) boss.fireTimer = QUEEN_SPRAY_INTERVAL;
      if (target) {
        const ox = boss.x + Math.cos(a) * 14;
        const oy = boss.y - 6 + Math.sin(a) * 14;
        out.shots.push(enemyShot(newId(), ox, oy, Math.cos(a) * QUEEN_SPRAY_SPEED, Math.sin(a) * QUEEN_SPRAY_SPEED));
        out.events.push({ type: 'bossFired', x: ox, y: oy });
      }
    }
  } else {
    boss.fireTimer -= dt;
    if (boss.fireTimer <= 0 && target) {
      if (phase === 1) {
        boss.fireTimer = QUEEN_FAN_INTERVAL;
        wingFan(boss, target.x, newId, out);
      } else {
        boss.fireTimer = QUEEN_COURT_FIRE_INTERVAL;
        courtShot(boss, target.x, newId, out);
      }
    } else if (boss.fireTimer <= 0) {
      boss.fireTimer = 0.4;
    }
  }

  // Eggs.
  boss.launchTimer -= dt;
  if (boss.launchTimer <= 0) {
    boss.launchTimer = nextInterval(QUEEN_EGG_INTERVAL[phase], rng);
    const images = phase === 2 ? [boss.x, ...(boss.queenDecoys ?? [])] : [boss.x];
    layEgg(boss, images[rng.int(images.length)], rng, newId, out);
  }
}

/** The images trade places: the real one goes to a spot it is not on now (so it always moves). */
function shuffle(boss: BossState, rng: Rng, out: BossStep): void {
  const here = QUEEN_COURT_XS.findIndex((x) => x === boss.x);
  const others = QUEEN_COURT_XS.map((_, i) => i).filter((i) => i !== here);
  const real = others[rng.int(others.length)];
  boss.x = QUEEN_COURT_XS[real];
  boss.queenDecoys = QUEEN_COURT_XS.filter((_, i) => i !== real);
  out.events.push({ type: 'queenShuffle', x: boss.x, decoys: [...boss.queenDecoys] });
}

/** A fan of shots from the next standing wing's tip, aimed at the ship; with both wings down, none. */
function wingFan(boss: BossState, targetX: number, newId: () => number, out: BossStep): void {
  const wings = boss.parts.filter((p) => p.kind === 'wing');
  let wing: BossPart | undefined;
  for (let k = 0; k < wings.length; k++) {
    const i = ((boss.queenWing ?? 0) + k) % wings.length;
    if (wings[i].hp > 0) {
      wing = wings[i];
      boss.queenWing = (i + 1) % wings.length;
      break;
    }
  }
  if (!wing) return;
  const ox = boss.x + wing.dx + Math.sign(wing.dx) * 6;
  const oy = boss.y + wing.dy - wing.halfHeight;
  const aim = Math.atan2(SHIP_Y - oy, targetX - ox);
  for (let k = 0; k < QUEEN_FAN_SHOTS; k++) {
    const a = aim + (k - (QUEEN_FAN_SHOTS - 1) / 2) * QUEEN_FAN_SPREAD;
    out.shots.push(enemyShot(newId(), ox, oy, Math.cos(a) * QUEEN_FAN_SPEED, Math.sin(a) * QUEEN_FAN_SPEED));
  }
  out.events.push({ type: 'bossFired', x: ox, y: oy });
}

/** The mirror court: the images take turns firing a shot at the ship, so the real one doesn't stand out. */
function courtShot(boss: BossState, targetX: number, newId: () => number, out: BossStep): void {
  const images = [...QUEEN_COURT_XS];
  const i = (boss.queenImage ?? 0) % images.length;
  boss.queenImage = (i + 1) % images.length;
  const ox = images[i];
  const oy = boss.y + QUEEN_EGG_DY + 4;
  const t = (oy - SHIP_Y) / QUEEN_COURT_SHOT_SPEED;
  const vx = Math.max(-QUEEN_SHOT_MAX_VX, Math.min(QUEEN_SHOT_MAX_VX, (targetX - ox) / t));
  out.shots.push(enemyShot(newId(), ox, oy, vx, -QUEEN_COURT_SHOT_SPEED));
  out.events.push({ type: 'bossFired', x: ox, y: oy });
}
