import { ALIEN_SPECS, createAlien, startDive } from './aliens';
import { KINDS as KIND_OF, slotPosition } from './formation';
import { FIELD_HEIGHT } from './playfield';
import { SHIP_Y, nearestPlayer } from './player';
import type { Alien, RunEvent, RunState, Shot } from './types';
import { WAVES, waveColumns } from './waves';

// Sector 4's aliens and formation trick: the Egg, which hatches into a Diver that dives at once;
// the Stinger, which marks a line at the ship and then fires a fast bolt along it; and the
// reinforcements, a fresh row that flies in once the formation is down to half.
//
// Everything runs on enemy time (the run doesn't call in here while the formation is frozen or
// stunned), draws its randomness only from `run.rng`, and does nothing (drawing nothing) on a wave
// without Eggs, Stingers or a `reinforce` row, so the earlier waves play out as they did before.

/** Seconds a Stinger's line shows before it fires. */
export const STING_AIM_SECONDS = 0.9;
/** Seconds between a Stinger's shots (from one firing to its next aim), +-20%. */
export const STING_INTERVAL = 4.5;
const STING_JITTER = 0.2;
/** Speed of a Stinger's bolt, art pixels per second: much faster than an ordinary shot (90). */
export const STING_SPEED = 210;
/** Stingers aiming at once, at most; one that is due waits a moment for its turn. */
export const MAX_AIMING = 2;
/** A Stinger that is due but can't aim (too many aiming, nobody to aim at) tries again this soon, seconds. */
const STING_RETRY_SECONDS = 0.4;
/** The steepest a Stinger aims: never flatter than this far from straight down, radians, so the bolt reaches the ship's row. */
export const STING_MAX_TILT = 1.05;
/** Where reinforcements start: just above the field's top edge. */
export const REINFORCE_START_Y = FIELD_HEIGHT / 2 + 10;

/** What the sector 4 aliens did this step: Stinger bolts, for the run to scale and add. */
export interface Sector4Step {
  shots: Shot[];
}

const NO_SHOTS: Shot[] = [];

/**
 * Ticks Eggs and Stingers (in formation only) and sends the reinforcements when they are due.
 * Returns the Stinger bolts fired this step; the run scales them like any enemy shot.
 */
export function stepSector4Aliens(run: RunState, dt: number, events: RunEvent[]): Sector4Step {
  if (dt <= 0) return { shots: NO_SHOTS };
  let shots: Shot[] | null = null;
  let aiming = 0;
  for (const a of run.aliens) if (a.aim) aiming++;
  for (const a of run.aliens) {
    if (a.hp <= 0) continue;
    if (a.kind === 'egg') {
      // A slotted Egg, or one the Hive Queen laid (free); not one flying back to its slot.
      if (a.mode !== 'formation' && a.mode !== 'free') continue;
      a.hatch = (a.hatch ?? 0) - dt;
      if (a.hatch <= 0) hatch(run, a, events);
    } else if (a.kind === 'stinger') {
      if (a.mode !== 'formation') {
        // A Stinger knocked out of its slot (a well's pull) loses its aim.
        if (a.aim) {
          delete a.aim;
          aiming--;
        }
        continue;
      }
      if (a.aim) {
        a.aim.timeLeft -= dt;
        if (a.aim.timeLeft <= 0) {
          (shots ??= []).push(stingBolt(run, a, a.aim.angle));
          events.push({ type: 'stingerFired', alienId: a.id, x: a.x, y: a.y - ALIEN_SPECS.stinger.halfHeight, angle: a.aim.angle });
          delete a.aim;
          aiming--;
          a.stingTimer = STING_INTERVAL * run.rng.range(1 - STING_JITTER, 1 + STING_JITTER);
        }
        continue;
      }
      a.stingTimer = (a.stingTimer ?? 0) - dt;
      if (a.stingTimer > 0) continue;
      const target = nearestPlayer(run.players, a.x);
      if (!target || aiming >= MAX_AIMING) {
        a.stingTimer = STING_RETRY_SECONDS;
        continue;
      }
      const angle = stingAngle(a.x, a.y, target.x);
      a.aim = { angle, timeLeft: STING_AIM_SECONDS };
      aiming++;
      events.push({ type: 'stingerAim', alienId: a.id, x: a.x, y: a.y, angle });
    }
  }
  reinforce(run, events);
  return { shots: shots ?? NO_SHOTS };
}

/** The angle from a Stinger at (x, y) to a ship at `targetX` on the ship's row, kept within STING_MAX_TILT of straight down. */
export function stingAngle(x: number, y: number, targetX: number): number {
  const down = -Math.PI / 2;
  const raw = Math.atan2(SHIP_Y - y, targetX - x);
  return Math.max(down - STING_MAX_TILT, Math.min(down + STING_MAX_TILT, raw));
}

/** An Egg hatches: it becomes a Diver (with the wave's armour) in the same slot, diving at the nearest ship at once. */
function hatch(run: RunState, egg: Alien, events: RunEvent[]): void {
  const armour = WAVES[run.wave]?.armour ?? 0;
  egg.kind = 'diver';
  egg.hp = ALIEN_SPECS.diver.hp + armour;
  delete egg.hatch;
  egg.flash = 0;
  events.push({ type: 'eggHatched', alienId: egg.id, x: egg.x, y: egg.y });
  // A Queen's egg hatches into a free Diver, which homes on the ship like a boss Drone.
  if (egg.mode === 'free') return;
  const target = nearestPlayer(run.players, egg.x);
  startDive(egg, target ? target.x : egg.x);
  events.push({ type: 'diveStart', alienId: egg.id });
}

function stingBolt(run: RunState, stinger: Alien, angle: number): Shot {
  const id = run.nextId++;
  const y = stinger.y - ALIEN_SPECS.stinger.halfHeight;
  return {
    id,
    owner: 'alien',
    kind: 'enemy',
    playerId: null,
    x: stinger.x,
    y,
    vx: Math.cos(angle) * STING_SPEED,
    vy: Math.sin(angle) * STING_SPEED,
    pierceLeft: 0,
    damage: 1,
    homing: 0,
    bouncesLeft: 0,
    hits: 0,
    volley: id,
    sting: true,
  };
}

/**
 * The reinforcements: on a wave with a `reinforce` row, once the slotted aliens are down to half
 * the wave's start, that row flies in from above the field (mode 'returning', so stepAlien flies
 * each to its slot) and docks one row above the formation's top row (row -1), centred in the
 * grid. Once per wave.
 */
function reinforce(run: RunState, events: RunEvent[]): void {
  const def = WAVES[run.wave];
  const row = def?.reinforce;
  if (!row || run.formation.reinforced) return;
  let slotted = 0;
  for (const a of run.aliens) if (a.col >= 0) slotted++;
  if (slotted * 2 > run.formation.startCount) return;
  run.formation.reinforced = true;
  const cols = waveColumns(def);
  const first = Math.floor((cols - row.length) / 2);
  const armour = def.armour ?? 0;
  let count = 0;
  [...row].forEach((char, i) => {
    if (char === '.') return;
    const kind = KIND_OF[char];
    if (!kind) throw new Error(`Unknown alien '${char}' in reinforcement row '${row}'`);
    const col = first + i;
    const slot = slotPosition(run.formation, col, -1, cols);
    const alien = createAlien(kind, run.nextId++, col, -1, slot.x, REINFORCE_START_Y);
    alien.hp += armour;
    alien.mode = 'returning';
    run.aliens.push(alien);
    count++;
  });
  if (count > 0) events.push({ type: 'reinforcements', count });
}
