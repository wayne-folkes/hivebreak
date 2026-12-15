import { describe, expect, it } from 'vitest';
import { SHIP_X_LIMIT } from '../game/player';
import { createRun } from '../game/run';
import { STING_CLEARANCE, autopilot, autopilotLane } from './autopilot';
import { SHIP_Y } from '../game/player';
import { WALL_REACH } from '../game/walls';
import { FIELD_WIDTH } from '../game/playfield';

describe('autopilot', () => {
  it('always holds fire and never drags', () => {
    const input = autopilot(createRun(1));
    expect(input.fire).toBe(true);
    expect(input.drag).toBe(0);
    expect(Math.abs(input.move)).toBeLessThanOrEqual(1);
  });

  it('steers towards the lowest alien', () => {
    const run = createRun(1);
    run.players[0].x = 0;
    run.aliens = run.aliens.slice(0, 2);
    run.aliens[0].x = -50;
    run.aliens[0].y = 100;
    run.aliens[1].x = 40;
    run.aliens[1].y = 20;
    expect(autopilot(run).move).toBe(1);
    run.aliens[1].y = 120;
    expect(autopilot(run).move).toBe(-1);
  });

  it('ignores aliens flying back, and stays put with nothing to chase', () => {
    const run = createRun(1);
    run.players[0].x = 10;
    run.aliens = run.aliens.slice(0, 1);
    run.aliens[0].mode = 'returning';
    run.aliens[0].x = -80;
    expect(autopilot(run).move).toBe(0);
    run.aliens = [];
    expect(autopilot(run).move).toBe(0);
  });

  it('steps out of an acid column, towards the side its target is on', () => {
    const run = createRun(1);
    run.players[0].x = 0;
    run.aliens = run.aliens.slice(0, 1);
    run.aliens[0].x = 4;
    run.acid = [{ id: 1, x: 0, halfWidth: 7, state: 'rain', timeLeft: 1 }];
    expect(autopilot(run).move).toBe(1);
    run.aliens[0].x = -4;
    expect(autopilot(run).move).toBe(-1);
    // A column elsewhere changes nothing.
    run.acid[0].x = 60;
    run.aliens[0].x = 0;
    expect(autopilot(run).move).toBe(0);
  });

  it('leaves a column against a wall by its open side', () => {
    const run = createRun(1);
    run.players[0].x = SHIP_X_LIMIT;
    run.aliens = run.aliens.slice(0, 1);
    run.aliens[0].x = SHIP_X_LIMIT + 5;
    run.acid = [{ id: 1, x: SHIP_X_LIMIT - 4, halfWidth: 7, state: 'warn', timeLeft: 1 }];
    expect(autopilot(run).move).toBe(-1);
    run.players[0].x = -SHIP_X_LIMIT;
    run.aliens[0].x = -SHIP_X_LIMIT - 5;
    run.acid[0].x = -SHIP_X_LIMIT + 4;
    expect(autopilot(run).move).toBe(1);
  });

  it('leaves two columns side by side by the far side of both', () => {
    const run = createRun(1);
    run.players[0].x = 0;
    run.aliens = run.aliens.slice(0, 1);
    run.aliens[0].x = 2;
    run.acid = [
      { id: 1, x: 0, halfWidth: 7, state: 'rain', timeLeft: 1 },
      { id: 2, x: 20, halfWidth: 7, state: 'warn', timeLeft: 1 },
    ];
    // Right of the first column is inside the second, so it goes left.
    expect(autopilot(run).move).toBe(-1);
  });

  it('steps out of a Stinger\'s aim line where it crosses the ship\'s row', () => {
    const run = createRun(1);
    run.players[0].x = 0;
    run.aliens = run.aliens.slice(0, 2);
    run.aliens[0].x = 3;
    run.aliens[0].y = 60;
    // Straight down from x = 0.
    run.aliens[1].x = 0;
    run.aliens[1].y = 100;
    run.aliens[1].aim = { angle: -Math.PI / 2, timeLeft: 0.5 };
    expect(autopilot(run).move).toBe(1);
    // Tilted, it lands to the right of the stinger: the ship, at 0, is clear of it.
    const drop = 100 - SHIP_Y;
    run.aliens[1].aim.angle = -Math.atan2(drop, 3 * STING_CLEARANCE);
    run.aliens[0].x = 0;
    expect(autopilot(run).move).toBe(0);
  });

  it('keeps out of a resin wall\'s reach from its warning on, and chases inside the lane', () => {
    const run = createRun(1);
    run.aliens = run.aliens.slice(0, 1);
    run.aliens[0].x = SHIP_X_LIMIT;
    run.players[0].x = 0;
    expect(autopilotLane(run).max).toBe(SHIP_X_LIMIT);
    run.walls = [{ id: 1, side: 1, state: 'warn', timeLeft: 1, width: 0 }];
    const lane = autopilotLane(run);
    expect(lane.max).toBeCloseTo(FIELD_WIDTH / 2 - WALL_REACH - 8, 9);
    expect(lane.min).toBe(-SHIP_X_LIMIT);
    run.players[0].x = lane.max;
    expect(autopilot(run).move).toBe(0);
    run.players[0].x = lane.max + 10;
    expect(autopilot(run).move).toBe(-1);
    run.walls[0].state = 'shrink';
    run.walls[0].width = 0;
    expect(autopilotLane(run).max).toBe(SHIP_X_LIMIT);
  });
});
