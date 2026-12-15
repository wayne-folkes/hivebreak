import { HIT_FLASH_SECONDS } from './aliens';
import { SHIP_Y, nearestPlayer } from './player';
import type { Rng } from './rng';
import type { BossHit, BossStep, BossStepContext, PartSpec } from './boss';
import type { BossPart, BossState, Box, Shot } from './types';

// The Hive Wyrm, a rival boss: once the Hive Mind has been beaten (the Mind breaker milestone),
// a run has an even chance of meeting the Wyrm at wave 10 instead. boss.ts dispatches to this
// module for the 'hiveWyrm' kind.
//
// A segmented worm: the head (the core, the boss's centre) leads and WYRM_COILS coils follow its
// trail at WYRM_SPACING apart. Only standing coils take a place in the line, so shooting coils off
// shortens it. The head is always open to shots; the coils are in the way as they swing past.
// Each step the coils' dx and dy are set from the trail, so the boxes follow the body.
//
// Phases (a change announced with a bossPhase event):
//   1 (full health)    It snakes in a figure eight across the top of the field; now and then a
//                      coil fires a shot at the ship.
//   2 (head below 1/2) It dives: the ship's spot is marked (a wyrmDive 'mark' event) for
//                      WYRM_MARK_SECONDS, then the head swoops down to the ship's row and back
//                      ('strike' as it turns), the coils sweeping after it. The head and coils
//                      hurt a ship they touch and chew the bunkers they pass (run.ts does both).
//   3 (head below 1/4) Faster, dives more often, and the coils fire spreads of three.

// Layout --------------------------------------------------------------------------------------

export const WYRM_COILS = 8;
/** Distance between neighbours along the trail, art pixels. */
export const WYRM_SPACING = 11;
export const WYRM_HEAD_HALF = 9;
export const WYRM_COIL_HALF = 6;

/** The figure eight: the head's centre line, its half width and half height, art pixels. */
export const WYRM_Y = 92;
export const WYRM_AX = 58;
export const WYRM_AY = 20;
/** Where it starts (above the field) and how fast it comes down. */
export const WYRM_START_Y = 210;
export const WYRM_DESCENT_SPEED = 55;

/** Hit points: the head's sets the fight's length; coils are quick. */
export const WYRM_HP = 300;
export const WYRM_COIL_HP = 12;

export const WYRM_PARTS: readonly PartSpec[] = [
  ...Array.from({ length: WYRM_COILS }, (): PartSpec => ({ kind: 'coil', dx: 0, dy: 0, halfWidth: WYRM_COIL_HALF, halfHeight: WYRM_COIL_HALF, hp: WYRM_COIL_HP })),
  { kind: 'core', dx: 0, dy: 0, halfWidth: WYRM_HEAD_HALF, halfHeight: WYRM_HEAD_HALF - 1, hp: WYRM_HP },
];

// Tuning --------------------------------------------------------------------------------------

/** How fast it runs the figure eight (radians of the path per second), by phase. */
export const WYRM_PATH_SPEED = { 1: 0.55, 2: 0.6, 3: 0.82 } as const;
/** Seconds between coil shots (+-15%), the first after it lands, and their speed. */
export const WYRM_FIRE_INTERVAL = { 1: 1.5, 2: 1.4, 3: 1.2 } as const;
export const WYRM_FIRST_FIRE_DELAY = 1.5;
export const WYRM_SHOT_SPEED = 92;
export const WYRM_SHOT_MAX_VX = 45;
export const WYRM_SPREAD_ANGLE = 0.26;
/** Dives: seconds between them by phase (+-15%), the mark's time, the swoop down and back up. */
export const WYRM_DIVE_INTERVAL = { 2: 5.5, 3: 3.4 } as const;
export const WYRM_FIRST_DIVE_DELAY = 1.5;
export const WYRM_MARK_SECONDS = 1;
export const WYRM_DOWN_SECONDS = 0.75;
export const WYRM_UP_SECONDS = 0.9;
/** How low the head's centre goes on a dive: just above the ship's row. */
export const WYRM_DIVE_Y = SHIP_Y + 6;
/** The coils' share of the boss bar. */
export const WYRM_COIL_BAR_SHARE = 0.25;

const INTERVAL_JITTER = 0.15;
const nextInterval = (base: number, rng: Rng) => base * rng.range(1 - INTERVAL_JITTER, 1 + INTERVAL_JITTER);
/** Trail points kept: enough for the whole body at its longest, and some. */
const TRAIL_MAX = 240;

// State ---------------------------------------------------------------------------------------

export function initWyrm(boss: BossState): void {
  boss.x = 0;
  boss.y = WYRM_START_Y;
  boss.vx = 0;
  boss.fireTimer = WYRM_FIRST_FIRE_DELAY;
  boss.launchTimer = 99;
  boss.wyrmT = 0;
  // The trail starts as a line straight up from the head, so the body follows it down.
  boss.wyrmTrail = [];
  for (let k = TRAIL_MAX / 2; k >= 0; k--) boss.wyrmTrail.push(0, WYRM_START_Y + k * 2);
  boss.wyrmDive = null;
  boss.wyrmDiveTimer = WYRM_FIRST_DIVE_DELAY;
  layCoils(boss);
}

/** Still coming down: it hasn't reached the figure eight yet (which then rises above WYRM_Y too). */
export function wyrmEntering(boss: BossState): boolean {
  return (boss.wyrmT ?? 0) === 0 && boss.y > WYRM_Y;
}

function headOf(boss: BossState): BossPart {
  return boss.parts[boss.parts.length - 1];
}

/** What is left of the fight, 0 to 1: the coils as a quarter of it, the head as the rest. */
export function wyrmHealth(boss: BossState): number {
  const head = headOf(boss);
  let coilHp = 0;
  let coilMax = 0;
  for (const p of boss.parts) {
    if (p.kind !== 'coil') continue;
    coilHp += Math.max(0, p.hp);
    coilMax += p.maxHp;
  }
  const coils = coilMax > 0 ? coilHp / coilMax : 0;
  const core = head.maxHp > 0 ? Math.max(0, head.hp) / head.maxHp : 0;
  return WYRM_COIL_BAR_SHARE * coils + (1 - WYRM_COIL_BAR_SHARE) * core;
}

/** Where the figure eight puts the head at path parameter t. */
export function wyrmPathAt(t: number): { x: number; y: number } {
  return { x: WYRM_AX * Math.sin(t), y: WYRM_Y + WYRM_AY * Math.sin(2 * t) };
}

// Hits ----------------------------------------------------------------------------------------

function hurt(part: BossPart, amount: number): BossHit {
  part.hp = Math.max(0, part.hp - amount);
  part.flash = HIT_FLASH_SECONDS;
  return { part, destroyed: part.hp <= 0 };
}

function overlaps(boss: BossState, p: BossPart, box: Box): boolean {
  return Math.abs(box.x - (boss.x + p.dx)) < box.halfWidth + p.halfWidth && Math.abs(box.y - (boss.y + p.dy)) < box.halfHeight + p.halfHeight;
}

/** A shot against the Wyrm: the lowest standing part it touches (the head never blocks). */
export function hitWyrm(boss: BossState, shotBox: Box, damage: number): BossHit | null {
  if (damage <= 0 || wyrmEntering(boss)) return null;
  let best: BossPart | null = null;
  for (const p of boss.parts) {
    if (p.hp <= 0 || !overlaps(boss, p, shotBox)) continue;
    if (best === null || p.dy - p.halfHeight < best.dy - best.halfHeight) best = p;
  }
  return best ? hurt(best, damage) : null;
}

/** A vertical beam against the Wyrm: the lowest standing part in its column. */
export function beamHitWyrm(boss: BossState, x: number, bottomY: number): { part: BossPart; blocked: boolean; y: number } | null {
  if (wyrmEntering(boss)) return null;
  let best: BossPart | null = null;
  let bestBottom = Infinity;
  for (const p of boss.parts) {
    if (p.hp <= 0 || Math.abs(x - (boss.x + p.dx)) >= p.halfWidth) continue;
    if (boss.y + p.dy + p.halfHeight <= bottomY) continue;
    const bottom = boss.y + p.dy - p.halfHeight;
    if (bottom < bestBottom) {
      best = p;
      bestBottom = bottom;
    }
  }
  return best ? { part: best, blocked: false, y: Math.max(bottomY, bestBottom) } : null;
}

// Stepping ------------------------------------------------------------------------------------

function enemyShot(id: number, x: number, y: number, vx: number, vy: number): Shot {
  return { id, owner: 'alien', kind: 'enemy', playerId: null, x, y, vx, vy, pierceLeft: 0, damage: 1, homing: 0, bouncesLeft: 0, hits: 0, volley: id };
}

/** Moves the head to (x, y), adding to the trail. */
function moveHead(boss: BossState, x: number, y: number): void {
  boss.x = x;
  boss.y = y;
  const trail = boss.wyrmTrail ?? (boss.wyrmTrail = []);
  const n = trail.length;
  if (n >= 2 && Math.hypot(trail[n - 2] - x, trail[n - 1] - y) < 1) return;
  trail.push(x, y);
  if (trail.length > TRAIL_MAX * 2) trail.splice(0, trail.length - TRAIL_MAX * 2);
}

/** Places the standing coils along the trail behind the head, WYRM_SPACING apart (destroyed coils keep their last spot). */
export function layCoils(boss: BossState): void {
  const trail = boss.wyrmTrail ?? [];
  let slot = 1;
  let i = trail.length - 2;
  let px = boss.x;
  let py = boss.y;
  let walked = 0;
  for (const coil of boss.parts) {
    if (coil.kind !== 'coil' || coil.hp <= 0) continue;
    const want = slot * WYRM_SPACING;
    // Walk back along the trail until `want` is covered.
    while (i >= 0) {
      const tx = trail[i];
      const ty = trail[i + 1];
      const d = Math.hypot(px - tx, py - ty);
      if (walked + d >= want) {
        const u = d > 0 ? (want - walked) / d : 0;
        px += (tx - px) * u;
        py += (ty - py) * u;
        walked = want;
        break;
      }
      walked += d;
      px = tx;
      py = ty;
      i -= 2;
    }
    coil.dx = px - boss.x;
    coil.dy = py - boss.y;
    slot++;
  }
}

function enterPhase(boss: BossState, phase: number, out: BossStep): void {
  boss.phase = phase;
  boss.phaseTime = 0;
  out.events.push({ type: 'bossPhase', phase });
  if (phase === 2) boss.wyrmDiveTimer = WYRM_FIRST_DIVE_DELAY;
  else boss.wyrmDiveTimer = Math.min(boss.wyrmDiveTimer ?? 0, WYRM_FIRST_DIVE_DELAY);
}

/** Advances the Hive Wyrm by one step. A stunned Wyrm only counts its stun down. */
export function stepWyrm(boss: BossState, ctx: BossStepContext, out: BossStep): void {
  const { players, rng, dt, newId } = ctx;
  const head = headOf(boss);
  if (head.hp <= 0) return;

  const want = head.hp * 4 <= head.maxHp ? 3 : head.hp * 2 <= head.maxHp ? 2 : 1;
  if (want > boss.phase) enterPhase(boss, boss.phase + 1, out);
  boss.phaseTime += dt;

  if (boss.stun > 0) {
    boss.stun = Math.max(0, boss.stun - dt);
    return;
  }
  if (wyrmEntering(boss)) {
    moveHead(boss, 0, Math.max(WYRM_Y, boss.y - WYRM_DESCENT_SPEED * dt));
    layCoils(boss);
    return;
  }
  const phase = boss.phase >= 3 ? 3 : boss.phase >= 2 ? 2 : 1;
  const target = nearestPlayer(players, boss.x);

  const dive = boss.wyrmDive;
  if (dive) {
    dive.timeLeft -= dt;
    if (dive.state === 'mark') {
      // Holding its course on the figure eight while the spot is marked.
      boss.wyrmT = (boss.wyrmT ?? 0) + WYRM_PATH_SPEED[phase] * dt;
      const p = wyrmPathAt(boss.wyrmT);
      moveHead(boss, p.x, p.y);
      if (dive.timeLeft <= 0) {
        dive.state = 'down';
        dive.timeLeft += WYRM_DOWN_SECONDS;
        dive.fromX = boss.x;
        dive.fromY = boss.y;
      }
    } else if (dive.state === 'down') {
      const u = 1 - Math.max(0, dive.timeLeft) / WYRM_DOWN_SECONDS;
      const e = u * u * (3 - 2 * u);
      moveHead(boss, dive.fromX + (dive.x - dive.fromX) * e, dive.fromY + (WYRM_DIVE_Y - dive.fromY) * e);
      if (dive.timeLeft <= 0) {
        dive.state = 'up';
        dive.timeLeft += WYRM_UP_SECONDS;
        out.events.push({ type: 'wyrmDive', state: 'strike', x: boss.x, y: boss.y });
      }
    } else {
      // Back up to where the figure eight goes on from.
      const u = 1 - Math.max(0, dive.timeLeft) / WYRM_UP_SECONDS;
      const e = u * u * (3 - 2 * u);
      const p = wyrmPathAt(boss.wyrmT ?? 0);
      moveHead(boss, dive.x + (p.x - dive.x) * e, WYRM_DIVE_Y + (p.y - WYRM_DIVE_Y) * e);
      if (dive.timeLeft <= 0) {
        boss.wyrmDive = null;
        boss.wyrmDiveTimer = nextInterval(WYRM_DIVE_INTERVAL[phase === 3 ? 3 : 2], rng);
      }
    }
  } else {
    boss.wyrmT = (boss.wyrmT ?? 0) + WYRM_PATH_SPEED[phase] * dt;
    const p = wyrmPathAt(boss.wyrmT);
    moveHead(boss, p.x, p.y);
    if (phase >= 2) {
      boss.wyrmDiveTimer = (boss.wyrmDiveTimer ?? 0) - dt;
      if (boss.wyrmDiveTimer <= 0 && target) {
        boss.wyrmDive = { state: 'mark', timeLeft: WYRM_MARK_SECONDS, x: target.x, fromX: boss.x, fromY: boss.y };
        out.events.push({ type: 'wyrmDive', state: 'mark', x: target.x, y: SHIP_Y });
      } else if (boss.wyrmDiveTimer <= 0) {
        boss.wyrmDiveTimer = 0.5;
      }
    }
  }
  layCoils(boss);

  // Coil shots (none while it swoops).
  boss.fireTimer -= dt;
  if (boss.fireTimer <= 0) {
    boss.fireTimer = nextInterval(WYRM_FIRE_INTERVAL[phase], rng);
    const coils = boss.parts.filter((p) => p.kind === 'coil' && p.hp > 0);
    const swooping = boss.wyrmDive !== null && boss.wyrmDive?.state !== 'mark';
    if (target && coils.length > 0 && !swooping) {
      const coil = coils[rng.int(coils.length)];
      const ox = boss.x + coil.dx;
      const oy = boss.y + coil.dy - coil.halfHeight;
      const t = Math.max(0.5, (oy - SHIP_Y) / WYRM_SHOT_SPEED);
      const vx = Math.max(-WYRM_SHOT_MAX_VX, Math.min(WYRM_SHOT_MAX_VX, (target.x - ox) / t));
      const aim = Math.atan2(-WYRM_SHOT_SPEED, vx);
      const count = phase === 3 ? 3 : 1;
      for (let k = 0; k < count; k++) {
        const a = aim + (k - (count - 1) / 2) * WYRM_SPREAD_ANGLE;
        const speed = Math.hypot(vx, WYRM_SHOT_SPEED);
        out.shots.push(enemyShot(newId(), ox, oy, Math.cos(a) * speed, Math.sin(a) * speed));
      }
      out.events.push({ type: 'bossFired', x: ox, y: oy });
    }
  }
}
