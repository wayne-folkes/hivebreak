import { FIELD_WIDTH } from '../game/playfield';
import { SHIP_HALF_WIDTH, SHIP_X_LIMIT, SHIP_Y } from '../game/player';
import { WALL_REACH } from '../game/walls';
import type { RunState, ShipInput } from '../game/types';

// Plays the demo run behind the title screen: chases the lowest alien's column and holds fire,
// stepping out of an acid column (sector 3) that is marked or raining and out of a Stinger's aim
// line (sector 4), and keeping clear of a resin wall that is about to grow or has grown.

/** Art pixels of distance at which the autopilot steers at full speed. */
const FULL_STEER_DISTANCE = 6;
/** How far beyond an acid column's edge the autopilot keeps the ship's centre, art pixels (the ship is 16 wide). */
const ACID_CLEARANCE = 10;
/** How far either side of where a Stinger's aim line crosses the ship's row the autopilot keeps clear, art pixels. */
export const STING_CLEARANCE = 12;

/** A stretch of the ship's row to stay out of: centre and half-width, clearance included. */
interface Zone {
  x: number;
  half: number;
}

export function autopilot(run: RunState): ShipInput {
  const ship = run.players[0];
  if (!ship) return { move: 0, drag: 0, fire: false, special: false };
  let target = ship.x;
  let lowest = Infinity;
  for (const a of run.aliens) {
    // An alien flying back to its slot is no threat, so it isn't chased.
    if (a.mode === 'returning') continue;
    // The lowest alien is the most urgent one.
    if (a.y < lowest) {
      lowest = a.y;
      target = a.x;
    }
  }
  const { min, max } = autopilotLane(run);
  target = Math.max(min, Math.min(max, target));
  const zones = dangerZones(run);
  if (zones.length > 0) target = clearOf(zones, ship.x, target, min, max);
  const move = Math.max(-1, Math.min(1, (target - ship.x) / FULL_STEER_DISTANCE));
  return { move, drag: 0, fire: true, special: false };
}

/** Where the ship may go: inside the walls, counting a wall still in its warning as fully grown. */
export function autopilotLane(run: RunState): { min: number; max: number } {
  let min = -SHIP_X_LIMIT;
  let max = SHIP_X_LIMIT;
  for (const wall of run.walls) {
    const width = wall.state === 'warn' || wall.state === 'grow' ? WALL_REACH : wall.width;
    if (width <= 0) continue;
    const edge = FIELD_WIDTH / 2 - width - SHIP_HALF_WIDTH;
    if (wall.side < 0) min = Math.max(min, -edge);
    else max = Math.min(max, edge);
  }
  return { min, max: Math.max(min, max) };
}

/** Acid columns that are marked or raining, and where each aiming Stinger's line crosses the ship's row. */
export function dangerZones(run: RunState): Zone[] {
  const zones: Zone[] = run.acid.map((c) => ({ x: c.x, half: c.halfWidth + ACID_CLEARANCE }));
  for (const a of run.aliens) {
    if (!a.aim) continue;
    const sin = Math.sin(a.aim.angle);
    if (sin > -1e-3) continue;
    zones.push({ x: a.x + ((SHIP_Y - a.y) * Math.cos(a.aim.angle)) / sin, half: STING_CLEARANCE });
  }
  return zones;
}

/**
 * With the ship or its target in a zone, aims at the nearest spot to the target that is clear of
 * every zone and inside the lane: a zone against a wall is left by its open side, and two zones
 * close together are left by the far side of both.
 */
function clearOf(zones: readonly Zone[], shipX: number, target: number, min: number, max: number): number {
  const inside = (x: number) => zones.some((z) => Math.abs(x - z.x) < z.half);
  if (!inside(target) && !inside(shipX)) return target;
  const spots = [target];
  for (const z of zones) spots.push(z.x - z.half, z.x + z.half);
  let best: number | null = null;
  for (const raw of spots) {
    const x = Math.max(min, Math.min(max, raw));
    if (inside(x)) continue;
    if (best === null || Math.abs(x - target) < Math.abs(best - target)) best = x;
  }
  // Nowhere is clear: keep chasing.
  return best ?? target;
}
