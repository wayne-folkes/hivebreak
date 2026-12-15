import { describe, expect, it } from 'vitest';
import { ALIEN_SPECS, EGG_HATCH_SECONDS, EGG_HATCH_STAGGER, STING_FIRST_SECONDS, STING_STAGGER, createAlien, slotStagger } from './aliens';
import { slotPosition, spawnFormation } from './formation';
import { FIELD_WIDTH } from './playfield';
import { SHIP_HALF_WIDTH, SHIP_X_LIMIT, SHIP_Y, createPlayer, tryFire } from './player';
import { WAVE_INTRO_SECONDS, chooseSpecial, createRun, stepRun } from './run';
import {
  MAX_AIMING,
  REINFORCE_START_Y,
  STING_AIM_SECONDS,
  STING_INTERVAL,
  STING_MAX_TILT,
  STING_SPEED,
  stepSector4Aliens,
  stingAngle,
} from './sector4';
import { NO_INPUT } from './types';
import type { Alien, RunEvent, RunState } from './types';
import {
  WALL_BOTH_CHANCE,
  WALL_GROW_SECONDS,
  WALL_HOLD_SECONDS,
  WALL_REACH,
  WALL_SHRINK_SECONDS,
  WALL_WARN_SECONDS,
  pushShips,
  resetWalls,
  stepWalls,
  wallLane,
} from './walls';
import { WAVES, waveColumns } from './waves';

const DT = 1 / 120;
const WAVE_16 = 15;
const WAVE_17 = 16;
const WAVE_18 = 17;


/** A run on `wave` with its formation spawned and docked, ready to poke. */
function runOn(wave: number, seed = 5): RunState {
  const run = createRun(seed, 1, wave);
  const spawned = spawnFormation(WAVES[wave], () => run.nextId++);
  run.aliens = spawned.aliens;
  run.formation = spawned.formation;
  run.formation.entry = 0;
  for (const a of run.aliens) {
    const pos = slotPosition(run.formation, a.col, a.row, waveColumns(WAVES[wave]));
    a.x = pos.x;
    a.y = pos.y;
  }
  run.bunkers = [];
  return run;
}

function tick(run: RunState, seconds: number): RunEvent[] {
  const events: RunEvent[] = [];
  for (let t = 0; t < seconds - 1e-9; t += DT) stepSector4Aliens(run, DT, events).shots.forEach((s) => run.shots.push(s));
  return events;
}

const kinds = (run: RunState, kind: Alien['kind']) => run.aliens.filter((a) => a.kind === kind);

describe('sector 4 aliens', () => {
  it('gives Eggs a hatch timer and Stingers a first aim, staggered by slot', () => {
    const egg = createAlien('egg', 1, 2, 1, 0, 0);
    expect(egg.hatch).toBeCloseTo(EGG_HATCH_SECONDS + slotStagger(2, 1) * EGG_HATCH_STAGGER, 9);
    const stinger = createAlien('stinger', 2, 3, 0, 0, 0);
    expect(stinger.stingTimer).toBeCloseTo(STING_FIRST_SECONDS + slotStagger(3, 0) * STING_STAGGER, 9);
    for (let c = 0; c < 6; c++) for (let r = 0; r < 5; r++) expect(slotStagger(c, r)).toBeGreaterThanOrEqual(0);
    expect(new Set([0, 1, 2, 3, 4].map((c) => slotStagger(c, 0))).size).toBe(5);
    expect(createAlien('drone', 3, 0, 0, 0, 0).hatch).toBeUndefined();
  });

  it('hatches an Egg into an armoured Diver that dives at the ship at once', () => {
    const run = runOn(WAVE_16);
    const egg = kinds(run, 'egg')[0];
    egg.hatch = 0.5;
    for (const other of kinds(run, 'egg')) if (other !== egg) other.hatch = 99;
    expect(tick(run, 0.4)).toEqual([]);
    const events = tick(run, 0.2);
    expect(events).toEqual([
      { type: 'eggHatched', alienId: egg.id, x: expect.any(Number), y: expect.any(Number) },
      { type: 'diveStart', alienId: egg.id },
    ]);
    expect(egg.kind).toBe('diver');
    expect(egg.hp).toBe(ALIEN_SPECS.diver.hp + (WAVES[WAVE_16].armour ?? 0));
    expect(egg.hatch).toBeUndefined();
    expect(egg.mode).toBe('diving');
  });

  it('keeps an Egg out of its slot from hatching until it is back', () => {
    const run = runOn(WAVE_16);
    const egg = kinds(run, 'egg')[0];
    egg.hatch = 0.1;
    egg.mode = 'returning';
    tick(run, 1);
    expect(egg.kind).toBe('egg');
    expect(egg.hatch).toBeCloseTo(0.1, 9);
  });

  it('never lets an Egg fire an ordinary shot', () => {
    const run = createRun(3, 1, WAVE_16);
    chooseSpecial(run, 'pulseBomb');
    for (let t = 0; t <= WAVE_INTRO_SECONDS + DT; t += DT) stepRun(run, [NO_INPUT], DT);
    expect(run.phase).toBe('playing');
    run.aliens = kinds(run, 'egg');
    for (const a of run.aliens) a.hatch = 999;
    for (let t = 0; t < 20; t += DT) stepRun(run, [NO_INPUT], DT);
    expect(run.shots.filter((s) => s.owner === 'alien')).toEqual([]);
  });

  it('a Stinger marks its line at the ship, then fires a fast bolt along it', () => {
    const run = runOn(WAVE_17);
    run.players[0].x = 30;
    const [stinger, ...rest] = kinds(run, 'stinger');
    for (const s of rest) s.stingTimer = 99;
    stinger.stingTimer = 0.05;
    const aimed = tick(run, 0.1);
    const angle = stingAngle(stinger.x, stinger.y, 30);
    expect(aimed).toEqual([{ type: 'stingerAim', alienId: stinger.id, x: stinger.x, y: stinger.y, angle }]);
    expect(stinger.aim?.angle).toBe(angle);
    expect(tick(run, STING_AIM_SECONDS - 0.2).filter((e) => e.type === 'stingerFired')).toEqual([]);
    const fired = tick(run, 0.2);
    expect(fired).toEqual([{ type: 'stingerFired', alienId: stinger.id, x: stinger.x, y: expect.any(Number), angle }]);
    expect(stinger.aim).toBeUndefined();
    expect(stinger.stingTimer).toBeGreaterThanOrEqual(STING_INTERVAL * 0.8 - DT);
    expect(stinger.stingTimer).toBeLessThanOrEqual(STING_INTERVAL * 1.2);
    const bolt = run.shots.at(-1)!;
    expect(bolt).toMatchObject({ owner: 'alien', kind: 'enemy', sting: true, damage: 1 });
    expect(Math.hypot(bolt.vx, bolt.vy)).toBeCloseTo(STING_SPEED, 6);
    expect(Math.atan2(bolt.vy, bolt.vx)).toBeCloseTo(angle, 9);
  });

  it('aims a Stinger no flatter than its tilt limit, straight down at a ship below it', () => {
    expect(stingAngle(0, 100, 0)).toBeCloseTo(-Math.PI / 2, 9);
    expect(stingAngle(0, SHIP_Y + 1, 500)).toBeCloseTo(-Math.PI / 2 + STING_MAX_TILT, 9);
    expect(stingAngle(0, SHIP_Y + 1, -500)).toBeCloseTo(-Math.PI / 2 - STING_MAX_TILT, 9);
  });

  it(`lets at most ${MAX_AIMING} Stingers aim at once; the rest wait their turn`, () => {
    const run = runOn(WAVE_17);
    const stingers = kinds(run, 'stinger');
    expect(stingers.length).toBeGreaterThan(MAX_AIMING);
    for (const s of stingers) s.stingTimer = 0.01;
    const events = tick(run, 0.05);
    expect(events.filter((e) => e.type === 'stingerAim')).toHaveLength(MAX_AIMING);
    expect(stingers.filter((s) => s.aim)).toHaveLength(MAX_AIMING);
    // Once those fire, the waiting ones get their turn.
    tick(run, STING_AIM_SECONDS + 0.5);
    expect(stingers.filter((s) => s.aim).length).toBeGreaterThan(0);
    expect(stingers.filter((s) => s.aim).length).toBeLessThanOrEqual(MAX_AIMING);
  });

  it('drops a Stinger\'s aim when it leaves its slot', () => {
    const run = runOn(WAVE_17);
    const stinger = kinds(run, 'stinger')[0];
    stinger.aim = { angle: -Math.PI / 2, timeLeft: 0.5 };
    stinger.mode = 'diving';
    const events = tick(run, 1);
    expect(stinger.aim).toBeUndefined();
    expect(events.filter((e) => e.type === 'stingerFired')).toEqual([]);
  });

  it('sends the reinforcements once, when the formation is down to half', () => {
    const run = runOn(WAVE_17);
    const start = run.aliens.length;
    expect(run.formation.startCount).toBe(start);
    const row = WAVES[WAVE_17].reinforce!;
    // One above half: not yet.
    run.aliens = run.aliens.slice(0, Math.floor(start / 2) + 1);
    expect(tick(run, DT)).toEqual([]);
    run.aliens.pop();
    const events = tick(run, DT);
    const count = [...row].filter((c) => c !== '.').length;
    expect(events).toEqual([{ type: 'reinforcements', count }]);
    const fresh = run.aliens.filter((a) => a.row === -1);
    expect(fresh).toHaveLength(count);
    for (const a of fresh) {
      expect(a.mode).toBe('returning');
      expect(a.y).toBe(REINFORCE_START_Y);
      expect(a.hp).toBe(ALIEN_SPECS[a.kind].hp + (WAVES[WAVE_17].armour ?? 0));
    }
    // Centred in the grid.
    const cols = fresh.map((a) => a.col);
    expect(Math.min(...cols) + Math.max(...cols)).toBe(waveColumns(WAVES[WAVE_17]) - 1);
    run.aliens = run.aliens.slice(0, 1);
    expect(tick(run, 1).filter((e) => e.type === 'reinforcements')).toEqual([]);
  });

  it('draws no randomness and does nothing on a wave without sector 4 aliens or reinforcements', () => {
    const run = runOn(3);
    const twin = runOn(3);
    run.aliens = run.aliens.slice(0, 2);
    expect(tick(run, 5)).toEqual([]);
    expect(run.rng.next()).toBe(twin.rng.next());
  });
});

describe('resin walls', () => {
  it('only come on a wave with a wall rate, after a short delay', () => {
    const quiet = createRun(1, 1, WAVE_17);
    resetWalls(quiet);
    expect(quiet.wallTimer).toBe(0);
    const events: RunEvent[] = [];
    for (let t = 0; t < 30; t += DT) stepWalls(quiet, DT, events);
    expect(events).toEqual([]);

    const run = createRun(1, 1, WAVE_18);
    resetWalls(run);
    expect(run.wallTimer).toBeGreaterThanOrEqual(2);
    expect(run.wallTimer).toBeLessThan(3.5);
    const first = run.wallTimer;
    for (let t = 0; t < first - 0.05; t += DT) stepWalls(run, DT, events);
    expect(run.walls).toEqual([]);
    for (let t = 0; t < 0.1; t += DT) stepWalls(run, DT, events);
    expect(run.walls.length).toBeGreaterThan(0);
    expect(events.every((e) => e.type === 'resinWall' && e.state === 'warn')).toBe(true);
  });

  it('warn, grow, hold and shrink in turn, pushing ships out while they have width', () => {
    const run = createRun(1, 1, WAVE_17);
    run.walls = [{ id: 7, side: 1, state: 'warn', timeLeft: WALL_WARN_SECONDS, width: 0 }];
    run.players[0].x = SHIP_X_LIMIT;
    const events: RunEvent[] = [];
    const advance = (seconds: number) => {
      for (let t = 0; t < seconds - 1e-9; t += DT) {
        stepWalls(run, DT, events);
        pushShips(run);
      }
    };
    advance(WALL_WARN_SECONDS - 0.05);
    expect(run.walls[0].width).toBe(0);
    expect(run.players[0].x).toBe(SHIP_X_LIMIT);
    advance(0.05 + WALL_GROW_SECONDS / 2);
    expect(run.walls[0].state).toBe('grow');
    expect(run.walls[0].width).toBeGreaterThan(WALL_REACH * 0.3);
    expect(run.walls[0].width).toBeLessThan(WALL_REACH * 0.7);
    advance(WALL_GROW_SECONDS);
    expect(run.walls[0]).toMatchObject({ state: 'hold', width: WALL_REACH });
    const edge = FIELD_WIDTH / 2 - WALL_REACH - SHIP_HALF_WIDTH;
    expect(wallLane(run)).toEqual({ min: -SHIP_X_LIMIT, max: edge });
    expect(run.players[0].x).toBeCloseTo(edge, 9);
    advance(WALL_HOLD_SECONDS);
    expect(run.walls[0].state).toBe('shrink');
    advance(WALL_SHRINK_SECONDS);
    expect(run.walls).toEqual([]);
    expect(wallLane(run)).toEqual({ min: -SHIP_X_LIMIT, max: SHIP_X_LIMIT });
    expect(events.map((e) => (e.type === 'resinWall' ? e.state : e.type))).toEqual(['grow', 'shrink', 'end']);
  });

  it('pushes a ship on the left out of a left wall, and stops it sliding back in', () => {
    const run = createRun(1);
    run.walls = [{ id: 1, side: -1, state: 'hold', timeLeft: 1, width: WALL_REACH }];
    const ship = run.players[0];
    ship.x = -SHIP_X_LIMIT;
    ship.vx = -50;
    ship.pendingDrag = -4;
    pushShips(run);
    expect(ship.x).toBeCloseTo(-(FIELD_WIDTH / 2 - WALL_REACH - SHIP_HALF_WIDTH), 9);
    expect(ship.vx).toBe(0);
    expect(ship.pendingDrag).toBe(0);
  });

  it('sometimes close in from both sides at once, never two on one side', () => {
    let both = 0;
    const trials = 200;
    for (let seed = 1; seed <= trials; seed++) {
      const run = createRun(seed, 1, WAVE_18);
      resetWalls(run);
      const events: RunEvent[] = [];
      const due = run.wallTimer;
      for (let t = 0; t < due + DT; t += DT) stepWalls(run, DT, events);
      if (run.walls.length === 2) both++;
      expect(new Set(run.walls.map((w) => w.side)).size).toBe(run.walls.length);
    }
    expect(both / trials).toBeGreaterThan(WALL_BOTH_CHANCE - 0.12);
    expect(both / trials).toBeLessThan(WALL_BOTH_CHANCE + 0.12);
  });

  it('are cleared when the wave is cleared and when the next starts', () => {
    const run = createRun(1, 1, WAVE_18);
    run.walls = [{ id: 1, side: -1, state: 'hold', timeLeft: 1, width: WALL_REACH }];
    run.wallTimer = 5;
    resetWalls(run);
    expect(run.walls).toEqual([]);
  });
});

describe('the Siege\'s bolts', () => {
  it('tunnel, and the other ships\' do not', () => {
    const siege = createPlayer(0, 0, 'siege');
    const shots = tryFire(siege, { ...NO_INPUT, fire: true }, (() => { let id = 1; return () => id++; })());
    expect(shots.length).toBeGreaterThan(0);
    for (const s of shots) expect(s).toMatchObject({ tunnel: true, damage: 2 });
    const breaker = createPlayer(0, 0, 'breaker');
    for (const s of tryFire(breaker, { ...NO_INPUT, fire: true }, () => 1)) expect(s.tunnel).toBeUndefined();
  });
});
