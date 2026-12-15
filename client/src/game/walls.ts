import { FIELD_WIDTH } from './playfield';
import { SHIP_HALF_WIDTH, SHIP_X_LIMIT } from './player';
import type { ResinWall, RunEvent, RunState } from './types';
import { WAVES } from './waves';

// Sector 4's resin walls: the hive closing in on the ship's row. A wall is marked at one side for
// WALL_WARN_SECONDS, grows in from that wall over WALL_GROW_SECONDS to WALL_REACH, holds for
// WALL_HOLD_SECONDS and shrinks back over WALL_SHRINK_SECONDS. Sometimes both sides close at once.
// A wall never hurts: while it has any width it pushes ships out of it (wallLane gives the run the
// room left), so the ship has less room to dodge.
//
// Walls run on enemy time (frozen by Time Stop, halved by Slow), draw their randomness only from
// `run.rng` and their ids from `run.nextId`, and do nothing (drawing nothing) on a wave without
// `wallRate`.

export const WALL_WARN_SECONDS = 1;
export const WALL_GROW_SECONDS = 0.4;
export const WALL_HOLD_SECONDS = 3;
export const WALL_SHRINK_SECONDS = 0.5;
/** How far a grown wall reaches in from its side of the field, art pixels. */
export const WALL_REACH = 36;
/** The chance a new wall comes with its twin from the other side, when that side is free. */
export const WALL_BOTH_CHANCE = 0.35;
/** The first wall is marked this long after the wave starts playing (a range, seconds). */
const WALL_FIRST_DELAY_MIN = 2;
const WALL_FIRST_DELAY_MAX = 3.5;
/** A wall that is due while both sides are taken tries again this soon, seconds. */
const WALL_RETRY_SECONDS = 0.5;

/** Clears the walls and sets the timer for the wave now starting (run.wave). */
export function resetWalls(run: RunState): void {
  run.walls = [];
  run.wallTimer = 0;
  if (WAVES[run.wave]?.wallRate) run.wallTimer = run.rng.range(WALL_FIRST_DELAY_MIN, WALL_FIRST_DELAY_MAX);
}

/** Starts, grows, holds, shrinks and ends the walls on enemy time `dt`, with resinWall events. */
export function stepWalls(run: RunState, dt: number, events: RunEvent[]): void {
  if (dt <= 0) return;
  const rate = WAVES[run.wave]?.wallRate;
  if (rate) {
    run.wallTimer -= dt;
    if (run.wallTimer <= 0) {
      run.wallTimer = startWalls(run, events) ? run.rng.range(0.6, 1.4) / rate : WALL_RETRY_SECONDS;
    }
  }
  if (run.walls.length === 0) return;
  let kept = 0;
  for (const wall of run.walls) {
    wall.timeLeft -= dt;
    if (wall.state === 'grow') wall.width = WALL_REACH * Math.min(1, 1 - wall.timeLeft / WALL_GROW_SECONDS);
    else if (wall.state === 'shrink') wall.width = WALL_REACH * Math.max(0, wall.timeLeft / WALL_SHRINK_SECONDS);
    if (wall.timeLeft <= 0 && !advance(wall, events)) continue;
    run.walls[kept++] = wall;
  }
  run.walls.length = kept;
}

/** Moves a wall on to its next state; false once it has shrunk away (the caller drops it). */
function advance(wall: ResinWall, events: RunEvent[]): boolean {
  const over = -wall.timeLeft;
  if (wall.state === 'warn') {
    wall.state = 'grow';
    wall.timeLeft = WALL_GROW_SECONDS - over;
    wall.width = WALL_REACH * Math.min(1, over / WALL_GROW_SECONDS);
    events.push({ type: 'resinWall', wallId: wall.id, side: wall.side, state: 'grow' });
  } else if (wall.state === 'grow') {
    wall.state = 'hold';
    wall.timeLeft = WALL_HOLD_SECONDS - over;
    wall.width = WALL_REACH;
  } else if (wall.state === 'hold') {
    wall.state = 'shrink';
    wall.timeLeft = WALL_SHRINK_SECONDS - over;
    events.push({ type: 'resinWall', wallId: wall.id, side: wall.side, state: 'shrink' });
  } else {
    events.push({ type: 'resinWall', wallId: wall.id, side: wall.side, state: 'end' });
    return false;
  }
  return true;
}

/** Marks a wall on a free side (sometimes both); false if both sides are taken. */
function startWalls(run: RunState, events: RunEvent[]): boolean {
  const taken = (side: -1 | 1) => run.walls.some((w) => w.side === side);
  const free = ([-1, 1] as const).filter((side) => !taken(side));
  if (free.length === 0) return false;
  const first = free.length === 1 ? free[0] : run.rng.pick(free);
  const sides: (-1 | 1)[] = [first];
  if (free.length === 2 && run.rng.next() < WALL_BOTH_CHANCE) sides.push(first === -1 ? 1 : -1);
  for (const side of sides) {
    const wall: ResinWall = { id: run.nextId++, side, state: 'warn', timeLeft: WALL_WARN_SECONDS, width: 0 };
    run.walls.push(wall);
    events.push({ type: 'resinWall', wallId: wall.id, side, state: 'warn' });
  }
  return true;
}

/** The range of x a ship's centre may have with the walls as they are now (SHIP_X_LIMIT either side when there are none). */
export function wallLane(run: RunState): { min: number; max: number } {
  let min = -SHIP_X_LIMIT;
  let max = SHIP_X_LIMIT;
  for (const wall of run.walls) {
    if (wall.width <= 0) continue;
    const edge = FIELD_WIDTH / 2 - wall.width - SHIP_HALF_WIDTH;
    if (wall.side < 0) min = Math.max(min, -edge);
    else max = Math.min(max, edge);
  }
  return { min, max };
}

/** Pushes every ship out of the walls (and drops a touch drag that would push it back in). */
export function pushShips(run: RunState): void {
  if (run.walls.length === 0) return;
  const { min, max } = wallLane(run);
  for (const p of run.players) {
    if (p.x < min) {
      p.x = min;
      if (p.pendingDrag < 0) p.pendingDrag = 0;
      if (p.vx < 0) p.vx = 0;
    } else if (p.x > max) {
      p.x = max;
      if (p.pendingDrag > 0) p.pendingDrag = 0;
      if (p.vx > 0) p.vx = 0;
    }
  }
}
